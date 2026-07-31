import { Tile, Vec2, Room, RoomType, isResource } from './types';
import { COLS, ROWS, SURFACE_ROW, ROOM_DEFS } from './config';
import type { ResourceKind } from './types';
import { TILE_TO_RESOURCE } from './config';

/** mulberry32 种子随机数（可复现的世界生成） */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 工作搜索 BFS 最大扩展步数：蚁巢不断扩展，工作点总在附近，
 *  限制搜索范围避免每只蚂蚁 idle 时扫描全图（4800 格）造成性能瓶颈 */
const WORK_SEARCH_STEPS = 500;
/** 寻路 BFS 最大扩展步数（路径需要全图可达性，放宽但仍有上限防死循环） */
const PATH_SEARCH_STEPS = 3000;

/** 世界网格：瓦片地图 + 程序化生成 + BFS 寻路 + 巢室管理 */
export class World {
  grid: Tile[][] = [];
  queenPos: Vec2 = { x: 0, y: 0 };
  depositPos: Vec2 = { x: 0, y: 0 };
  /** 黑洞巢穴入口位置 */
  nestPos: Vec2 = { x: 0, y: 0 };
  rooms: Room[] = [];
  dirty = true;
  /** 世界种子（同种子生成同样的地图，供每日挑战） */
  seed = 0;
  /** 生成用随机数源（种子化或 Math.random） */
  private rng: () => number = Math.random;
  /** 已认领的目标格（防止虫子全部涌向同一资源） */
  private claimed = new Set<number>();
  /** 生成期间剩余可放置资源格数（硬上限，防止资源铺满地图） */
  private resourceBudget = 0;
  /** 采集优先资源（null=自动采最近任意资源） */
  private gatherPriority: ResourceKind | null = null;
  /** 全局干活耗时倍率（<1 提速，来自深渊元进阶「信息素网络」） */
  gatherMult = 1;

  setGatherPriority(kind: ResourceKind | null): void { this.gatherPriority = kind; }

  claimTile(x: number, y: number): void { this.claimed.add(y * COLS + x); }
  unclaimTile(x: number, y: number): void { this.claimed.delete(y * COLS + x); }
  isClaimed(x: number, y: number): boolean { return this.claimed.has(y * COLS + x); }

  generate(seed?: number): void {
    this.seed = seed ?? Math.floor(Math.random() * 1e9);
    this.rng = seed !== undefined ? mulberry32(seed) : Math.random;
    this.grid = [];
    for (let y = 0; y < ROWS; y++) {
      this.grid[y] = [];
      for (let x = 0; x < COLS; x++) {
        this.grid[y][x] = y < SURFACE_ROW ? Tile.Empty : Tile.Soil;
      }
    }

    // 基岩边界
    for (let x = 0; x < COLS; x++) {
      this.grid[ROWS - 1][x] = Tile.Wall;
      this.grid[ROWS - 2][x] = Tile.Wall;
    }
    for (let y = SURFACE_ROW; y < ROWS; y++) {
      this.grid[y][0] = Tile.Wall;
      this.grid[y][COLS - 1] = Tile.Wall;
    }

    // 虫后室
    const cx = Math.floor(COLS / 2);
    const cy = SURFACE_ROW + 7;
    this.queenPos = { x: cx, y: cy };
    this.depositPos = { x: cx, y: cy };
    this.nestPos = { x: cx, y: cy };
    this.carveRoom(cx - 3, cy - 2, 7, 5);

    // 初始隧道（5格高，方便建造）
    this.carveTunnelH(cx - 14, cx - 3, cy - 2, cy + 2);
    this.carveTunnelH(cx + 3, cx + 14, cy - 2, cy + 2);
    // 纵向通道（3格宽）+ 底部大厅
    for (let y = cy + 2; y <= cy + 8; y++)
      for (let dx = -1; dx <= 1; dx++)
        if (this.inBounds(cx + dx, y) && this.grid[y][cx + dx] !== Tile.Wall)
          this.grid[y][cx + dx] = Tile.Empty;
    this.carveRoom(cx - 3, cy + 8, 7, 4);

    // 资源总量硬上限：不超过地下地块的 35%（留出挖掘/建造空间，远低于 40%）
    const undergroundTiles = (ROWS - SURFACE_ROW) * COLS;
    this.resourceBudget = Math.floor(undergroundTiles * 0.35);

    // 分类资源矿脉（count=矿脉数, minR/maxR=单脉尺寸, minDepth=最早出现深度）
    this.scatterResource(Tile.Nectar, 10, 4, 8, 8);   // 花蜜（浅层食物，充足）
    this.scatterResource(Tile.Leaves, 10, 4, 8, 8);    // 叶片（浅层食物，充足）
    this.scatterResource(Tile.Seeds, 8, 3, 6, 10);     // 种子
    this.scatterResource(Tile.Fungus, 10, 4, 8, 14);   // 真菌（中深层食物）
    this.scatterResource(Tile.Sand, 8, 4, 7, 18);      // 沙石（深层，建造用）
    this.scatterResource(Tile.Water, 6, 3, 6, 20);     // 水（深层）
    this.scatterResource(Tile.Organic, 8, 3, 6, 12);   // 有机质

    this.dirty = true;
  }

  /** 从存档恢复世界状态 */
  restore(gridStr: string, rooms: Room[], queenPos: Vec2, depositPos: Vec2): void {
    this.grid = [];
    for (let y = 0; y < ROWS; y++) {
      this.grid[y] = [];
      for (let x = 0; x < COLS; x++)
        this.grid[y][x] = parseInt(gridStr[y * COLS + x] ?? '1', 16) as Tile;
    }
    this.rooms = rooms;
    this.queenPos = queenPos;
    this.depositPos = { x: queenPos.x, y: queenPos.y };
    this.nestPos = { x: queenPos.x, y: queenPos.y };
    this.dirty = true;
  }

  /* ── 地形雕刻 ── */

  private carveRoom(x0: number, y0: number, w: number, h: number): void {
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++)
        if (this.inBounds(x, y) && this.grid[y][x] !== Tile.Wall)
          this.grid[y][x] = Tile.Empty;
  }

  private carveTunnelH(x0: number, x1: number, y0: number, y1: number): void {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        if (this.inBounds(x, y) && this.grid[y][x] !== Tile.Wall)
          this.grid[y][x] = Tile.Empty;
  }

  private carveTunnelV(x: number, y0: number, y1: number): void {
    for (let y = y0; y <= y1; y++)
      if (this.inBounds(x, y) && this.grid[y][x] !== Tile.Wall)
        this.grid[y][x] = Tile.Empty;
    this.carveRoom(x - 2, y1, 5, 3);
  }

  /** 在指定深度范围散布资源矿脉 */
  private scatterResource(
    tile: Tile, count: number, minR: number, maxR: number, minDepth: number,
  ): void {
    let placed = 0, attempts = 0;
    while (placed < count && attempts < 500 && this.resourceBudget > 0) {
      attempts++;
      const x = 3 + Math.floor(this.rng() * (COLS - 6));
      const y = SURFACE_ROW + Math.max(2, minDepth - 6) +
        Math.floor(this.rng() * (ROWS - SURFACE_ROW - minDepth - 4));
      if (y >= ROWS - 3 || this.grid[y][x] !== Tile.Soil) continue;
      const dx = x - this.queenPos.x, dy = y - this.queenPos.y;
      if (Math.sqrt(dx * dx + dy * dy) < 6) continue;

      const r = Math.min(minR + Math.floor(this.rng() * (maxR - minR)), this.resourceBudget);
      let added = 0;
      for (let i = 0; i < r; i++) {
        const fx = x + Math.floor(this.rng() * 3) - 1;
        const fy = y + Math.floor(this.rng() * 3) - 1;
        if (this.inBounds(fx, fy) && this.grid[fy][fx] === Tile.Soil) {
          this.grid[fy][fx] = tile;
          this.resourceBudget--;
          added++;
        }
      }
      if (added > 0) placed++;
    }
  }

  /* ── 查询 ── */

  inBounds(x: number, y: number): boolean {
    return x >= 0 && x < COLS && y >= 0 && y < ROWS;
  }

  get(x: number, y: number): Tile {
    return this.inBounds(x, y) ? this.grid[y][x] : Tile.Wall;
  }

  walkable(x: number, y: number): boolean {
    return this.inBounds(x, y) && this.grid[y][x] === Tile.Empty;
  }

  diggable(x: number, y: number): boolean {
    if (!this.inBounds(x, y) || this.grid[y][x] !== Tile.Soil) return false;
    return (
      this.walkable(x - 1, y) || this.walkable(x + 1, y) ||
      this.walkable(x, y - 1) || this.walkable(x, y + 1)
    );
  }

  dig(x: number, y: number): boolean {
    if (!this.diggable(x, y)) return false;
    this.grid[y][x] = Tile.Empty;
    this.dirty = true;
    return true;
  }

  /** 采集资源瓦片，返回资源类型 */
  harvest(x: number, y: number): ResourceKind | null {
    if (!this.inBounds(x, y)) return null;
    const t = this.grid[y][x];
    if (!isResource(t)) return null;
    const kind = TILE_TO_RESOURCE[t];
    this.grid[y][x] = Tile.Empty;
    this.dirty = true;
    return kind ?? 'organic';
  }

  /* ── 巢室 ── */

  /** 检查是否可放置巢室，返回失败原因（null = 可以放置） */
  canPlaceRoomReason(type: RoomType, x: number, y: number): string | null {
    const def = ROOM_DEFS[type];
    for (let dy = 0; dy < def.h; dy++)
      for (let dx = 0; dx < def.w; dx++) {
        const tx = x + dx, ty = y + dy;
        if (!this.inBounds(tx, ty)) return '超出边界';
        if (this.grid[ty][tx] === Tile.Wall) return '不能建在基岩上';
        if (this.grid[ty][tx] !== Tile.Empty) return '需要先挖掘此区域';
      }
    for (const r of this.rooms) {
      if (x < r.x + r.w && x + def.w > r.x && y < r.y + r.h && y + def.h > r.y)
        return '与已有巢室重叠';
    }
    // 不能覆盖虫后室（实际 7×5 区域）
    const qx0 = this.queenPos.x - 3, qy0 = this.queenPos.y - 2;
    if (x < qx0 + 7 && x + def.w > qx0 && y < qy0 + 5 && y + def.h > qy0)
      return '不能覆盖虫后室';
    return null;
  }

  canPlaceRoom(type: RoomType, x: number, y: number): boolean {
    return this.canPlaceRoomReason(type, x, y) === null;
  }

  placeRoom(type: RoomType, x: number, y: number): boolean {
    if (!this.canPlaceRoom(type, x, y)) return false;
    const def = ROOM_DEFS[type];
    this.rooms.push({ type, x, y, w: def.w, h: def.h });
    this.dirty = true;
    return true;
  }

  countRooms(type?: RoomType): number {
    return type ? this.rooms.filter(r => r.type === type).length : this.rooms.length;
  }

  /** 查找包含某瓦片的巢室（拆除用） */
  roomAt(x: number, y: number): Room | null {
    for (const r of this.rooms)
      if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return r;
    return null;
  }

  /** 拆除巢室 */
  removeRoom(room: Room): void {
    const i = this.rooms.indexOf(room);
    if (i >= 0) { this.rooms.splice(i, 1); this.dirty = true; }
  }

  /** 找一个巢室内的可走格（供虫子休息），无巢室则回虫后附近 */
  findRestSpot(): Vec2 {
    return { x: this.nestPos.x, y: this.nestPos.y };
  }

  /* ── 搜索 ── */

  /** 是否有未认领的采集/挖掘空位（从巢穴出发BFS） */
  hasUnclaimedWork(): boolean {
    return !!(this.findNearestResource(this.nestPos) || this.findNearestDigSite(this.nestPos));
  }

  findNearestDigSite(from: Vec2): Vec2 | null {
    return this.bfsFind(from, (x, y) => this.diggable(x, y) && !this.isClaimed(x, y), WORK_SEARCH_STEPS);
  }

  /** 找最近资源旁的可行走格（跳过已认领）；设了采集优先时优先找该资源 */
  findNearestResource(from: Vec2): Vec2 | null {
    if (this.gatherPriority) {
      const pref = this.bfsFind(from, (x, y) => this.isResourceSpot(x, y, this.gatherPriority), WORK_SEARCH_STEPS);
      if (pref) return pref;
    }
    return this.bfsFind(from, (x, y) => this.isResourceSpot(x, y, null), WORK_SEARCH_STEPS);
  }

  /** (x,y) 是否为可行走且相邻资源格；kind 非空时只认该种资源 */
  private isResourceSpot(x: number, y: number, kind: ResourceKind | null): boolean {
    if (this.grid[y][x] !== Tile.Empty || this.isClaimed(x, y)) return false;
    const ns = [this.get(x - 1, y), this.get(x + 1, y), this.get(x, y - 1), this.get(x, y + 1)];
    for (const t of ns)
      if (isResource(t) && (kind === null || TILE_TO_RESOURCE[t] === kind)) return true;
    return false;
  }

  /** 从当前位置找相邻的资源瓦片 */
  adjacentResourceTile(x: number, y: number): Vec2 | null {
    const dirs = [
      { x: -1, y: 0 }, { x: 1, y: 0 },
      { x: 0, y: -1 }, { x: 0, y: 1 },
    ];
    for (const d of dirs) {
      if (isResource(this.get(x + d.x, y + d.y)))
        return { x: x + d.x, y: y + d.y };
    }
    return null;
  }

  private bfsFind(from: Vec2, pred: (x: number, y: number) => boolean, maxSteps = WORK_SEARCH_STEPS): Vec2 | null {
    const startKey = from.y * COLS + from.x;
    const queue: number[] = [startKey];
    const visited = new Set<number>([startKey]);
    const dirs = [
      { x: 0, y: -1 }, { x: 0, y: 1 },
      { x: -1, y: 0 }, { x: 1, y: 0 },
    ];
    let head = 0, steps = 0;
    while (head < queue.length && steps < maxSteps) {
      const cur = queue[head++];
      steps++;
      const cx = cur % COLS, cy = (cur - cx) / COLS;
      if (pred(cx, cy)) return { x: cx, y: cy };
      for (const d of dirs) {
        const nx = cx + d.x, ny = cy + d.y;
        const key = ny * COLS + nx;
        if (!visited.has(key) && this.walkable(nx, ny)) {
          visited.add(key);
          queue.push(key);
        }
      }
    }
    return null;
  }

  findPath(from: Vec2, to: Vec2): Vec2[] | null {
    if (!this.walkable(to.x, to.y)) return null;
    const startKey = from.y * COLS + from.x;
    const goalKey = to.y * COLS + to.x;
    const queue: number[] = [startKey];
    const visited = new Set<number>([startKey]);
    const parent = new Map<number, number>();
    const dirs = [
      { x: 0, y: -1 }, { x: 0, y: 1 },
      { x: -1, y: 0 }, { x: 1, y: 0 },
    ];
    let head = 0, steps = 0;
    while (head < queue.length && steps < PATH_SEARCH_STEPS) {
      const cur = queue[head++];
      steps++;
      if (cur === goalKey) {
        const path: Vec2[] = [];
        let node: number | undefined = cur;
        while (node !== undefined && node !== startKey) {
          const nx = node % COLS, ny = (node - nx) / COLS;
          path.unshift({ x: nx, y: ny });
          node = parent.get(node);
        }
        return path;
      }
      const cx = cur % COLS, cy = (cur - cx) / COLS;
      for (const d of dirs) {
        const nx = cx + d.x, ny = cy + d.y;
        const key = ny * COLS + nx;
        if (!visited.has(key) && this.walkable(nx, ny)) {
          visited.add(key);
          parent.set(key, cur);
          queue.push(key);
        }
      }
    }
    return null;
  }
}
