import Phaser from 'phaser';
import { AntState, Vec2, ResourceKind, Caste } from './types';
import { TILE, ANT_SPEED, DIG_TIME, FORAGE_TIME, DEPOSIT_AMOUNT, COLORS, RESOURCE_COLORS } from './config';
import { World } from './World';
import { SFX } from './Audio';
import { TEX, SPR } from './assets';

let nextId = 0;

/** 特质池（2 级时随机获得一个，给小幅加成） */
const TRAITS = ['勤劳', '强壮', '敏捷', '坚韧'];
/** 老兵名字池（3 级时获得名字） */
const ANT_NAMES = ['铁颚', '疾足', '老墨', '斑壳', '独角', '赤背', '银须', '硬甲', '夜行', '裂土', '拾穗', '守巢'];
/** 走路中状态集合（模块常量，避免每帧每只蚂蚁重复创建 Set） */
const WALKING_STATES = new Set<AntState>(['toDig', 'toFood', 'toDeposit']);

/** 工虫实体：状态机 AI + BFS 寻路 + 矢量绘制 */
export class Ant {
  id: number;
  x: number;
  y: number;
  state: AntState = 'idle';
  /** 职业：worker=通用 digger=挖掘专精 forager=采集专精 soldier=兵虫（防御/不冒险） */
  caste: Caste = 'worker';
  /** 成长：干活攒经验升级，2 级得特质，3 级成老兵有名字 */
  xp = 0;
  level = 1;
  name = '';
  trait = '';
  path: Vec2[] = [];
  target: Vec2 | null = null;
  carrying: ResourceKind | null = null;
  carryAmount = 0;
  digTimer = 0;
  forageTimer = 0;
  depositTimer = 0;
  idleTimer = 0;
  facing = 1;
  walkPhase = 0;
  /** 像素精灵（甲虫贴图） */
  spr: Phaser.GameObjects.Sprite;
  /** 覆盖层：搬运色点 + 挖掘进度条 */
  gfx: Phaser.GameObjects.Graphics;
  /** 速度倍率（受幸福度影响） */
  speedMult = 1;
  /** 当前认领的目标格（防止多虫抢同一资源） */
  private claimedTarget: Vec2 | null = null;
  /** 卡住检测：长时间不动→散开 */
  private stuckTimer = 0;
  private lastX = 0;
  private lastY = 0;

  constructor(
    private scene: Phaser.Scene,
    private world: World,
    tileX: number,
    tileY: number,
  ) {
    this.id = nextId++;
    this.x = tileX * TILE + TILE / 2;
    this.y = tileY * TILE + TILE / 2;
    this.spr = scene.add.sprite(this.x, this.y, TEX.creatures, SPR.workerAnt);
    this.spr.setDepth(10);
    this.gfx = scene.add.graphics();
    this.gfx.setDepth(11);
  }

  get tileX(): number { return Math.floor(this.x / TILE); }
  get tileY(): number { return Math.floor(this.y / TILE); }
  get isResting(): boolean { return this.state === 'resting'; }
  get isOnAdventure(): boolean { return this.state === 'adventure'; }
  /** 冒险冷却：>0 时不能再次冒险 */
  adventureCooldown = 0;
  /** 冒险剩余时间（外出探索+返程） */
  adventureTimer = 0;
  get canAdventure(): boolean { return this.caste !== 'soldier' && this.state === 'resting' && this.adventureCooldown <= 0; }

  /** 干活攒经验：升级提速，2 级得特质，3 级成老兵有名字 */
  gainXp(n: number): void {
    this.xp += n;
    while (this.xp >= this.level * 12) {
      this.xp -= this.level * 12;
      this.level++;
      if (this.level === 2 && !this.trait) this.trait = TRAITS[Math.floor(Math.random() * TRAITS.length)];
      if (this.level === 3 && !this.name) this.name = ANT_NAMES[Math.floor(Math.random() * ANT_NAMES.length)];
    }
  }
  /** 干活耗时倍率：等级越高越快（最多 -40%），勤劳特质再 -15% */
  taskSpeedMult(): number {
    let m = 1 - Math.min(0.4, (this.level - 1) * 0.04);
    if (this.trait === '勤劳') m *= 0.85;
    m *= this.world.gatherMult;
    return m;
  }
  /** 搬运量加成：强壮特质 +2 */
  get carryBonus(): number { return this.trait === '强壮' ? 2 : 0; }
  /** 移速加成：敏捷特质 +15% */
  get moveMult(): number { return this.trait === '敏捷' ? 1.15 : 1; }

  /** 外部唤醒：休息/回巢虫立刻找任务 */
  wake(): void {
    if (this.state === 'resting') this.idleTimer = 0;
    else if (this.state === 'toRest') { this.path = []; this.state = 'idle'; this.idleTimer = 0; }
  }

  /** 派遣冒险 */
  startAdventure(duration: number): void {
    this.state = 'adventure';
    this.adventureTimer = duration;
  }

  update(dt: number): void {
    if (this.adventureCooldown > 0) this.adventureCooldown -= dt;
    switch (this.state) {
      case 'idle':
        this.idleTimer -= dt;
        if (this.idleTimer <= 0) this.pickTask();
        break;
      case 'toDig':
      case 'toFood':
      case 'toDeposit':
      case 'toRest':
        this.followPath(dt);
        break;
      case 'digging':
        this.digTimer -= dt;
        if (this.digTimer <= 0) this.finishDig();
        break;
      case 'foraging':
        this.forageTimer -= dt;
        if (this.forageTimer <= 0) this.finishForage();
        break;
      case 'depositing':
        this.depositTimer -= dt;
        if (this.depositTimer <= 0) this.finishDeposit();
        break;
      case 'resting':
        this.idleTimer -= dt;
        if (this.idleTimer <= 0) this.pickTask();
        break;
      case 'adventure':
        this.adventureTimer -= dt;
        if (this.adventureTimer <= 0) this.finishAdventure();
        break;
    }
    if (this.state === 'toDig' || this.state === 'toFood' || this.state === 'toDeposit' || this.state === 'toRest')
      this.walkPhase += dt * 10;

    // 卡住检测：走路时挤在一起太久→强制散开（挖掘/采集是原地干活，不算卡）
    if (WALKING_STATES.has(this.state)) {
      const dx = this.x - this.lastX, dy = this.y - this.lastY;
      if (dx * dx + dy * dy < 0.5) {
        this.stuckTimer += dt;
        if (this.stuckTimer > 1.5) {
          this.stuckTimer = 0;
          this.releaseClaim();
          this.carrying = null;
          this.carryAmount = 0;
          this.state = 'idle';
          this.idleTimer = 0.05;
        }
      } else {
        this.stuckTimer = 0;
      }
    } else {
      this.stuckTimer = 0;
    }
    this.lastX = this.x;
    this.lastY = this.y;
  }

  /* ── 任务选择 ── */

  private releaseClaim(): void {
    if (this.claimedTarget) {
      this.world.unclaimTile(this.claimedTarget.x, this.claimedTarget.y);
      this.claimedTarget = null;
    }
  }

  private pickTask(): void {
    const wasResting = this.state === 'resting';
    const pos = { x: this.tileX, y: this.tileY };

    // 优先觅食（跳过已认领的格）
    const res = this.world.findNearestResource(pos);
    if (res) {
      if (wasResting) this.emerge();
      this.world.claimTile(res.x, res.y);
      this.claimedTarget = res;
      this.target = res;
      this.goTo(res, 'toFood');
      return;
    }

    // 其次挖掘
    const dig = this.world.findNearestDigSite(pos);
    if (dig) {
      if (wasResting) this.emerge();
      this.world.claimTile(dig.x, dig.y);
      this.claimedTarget = dig;
      this.target = dig;
      this.goTo(dig, 'toDig');
      return;
    }

    // 无事可做 → 进洞
    this.goToRest();
  }

  /** 从黑洞出来：在洞口格内加小偏移（不超出该格，保证可走） */
  private emerge(): void {
    const np = this.world.nestPos;
    this.x = np.x * TILE + TILE / 2 + (Math.random() - 0.5) * (TILE * 0.6);
    this.y = np.y * TILE + TILE / 2 + (Math.random() - 0.5) * (TILE * 0.6);
    // 兜底：出洞一定不带东西
    this.carrying = null;
    this.carryAmount = 0;
  }

  private goToRest(): void {
    // 进洞前丢弃搬运物（进洞=不可见，不能带着资源进去）
    this.carrying = null;
    this.carryAmount = 0;
    const spot = this.world.findRestSpot();
    const path = this.world.findPath({ x: this.tileX, y: this.tileY }, spot);
    if (path && path.length > 0) {
      this.path = path;
      this.state = 'toRest';
    } else {
      // 走不到就直接原地休息
      this.state = 'resting';
      this.idleTimer = 1 + Math.random() * 1.5;
    }
  }

  private goTo(dest: Vec2, state: AntState): void {
    const path = this.world.findPath({ x: this.tileX, y: this.tileY }, dest);
    if (path && path.length > 0) {
      this.path = path;
      this.state = state;
    } else {
      // 走不到 → 直接进洞，不原地傻站
      this.releaseClaim();
      this.goToRest();
    }
  }

  /* ── 路径跟随 ── */

  private followPath(dt: number): void {
    if (this.path.length === 0) { this.arrive(); return; }
    const wp = this.path[0];
    const tx = wp.x * TILE + TILE / 2;
    const ty = wp.y * TILE + TILE / 2;
    const dx = tx - this.x, dy = ty - this.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const step = ANT_SPEED * this.speedMult * this.moveMult * dt;

    if (dist <= step) {
      this.x = tx; this.y = ty;
      this.path.shift();
      if (this.path.length === 0) this.arrive();
    } else {
      this.x += (dx / dist) * step;
      this.y += (dy / dist) * step;
      if (Math.abs(dx) > 1) this.facing = dx > 0 ? 1 : -1;
    }
  }

  private arrive(): void {
    switch (this.state) {
      case 'toDig':
        if (this.target && this.world.diggable(this.target.x, this.target.y)) {
          this.state = 'digging';
          this.digTimer = DIG_TIME * (this.caste === 'digger' ? 0.6 : 1) * this.taskSpeedMult();
        } else {
          this.releaseClaim();
          this.state = 'idle'; this.idleTimer = 0.1;
          this.pickTask();
        }
        break;
      case 'toFood': {
        const ft = this.world.adjacentResourceTile(this.tileX, this.tileY);
        if (ft) {
          this.target = ft;
          this.state = 'foraging';
          this.forageTimer = FORAGE_TIME * (this.caste === 'forager' ? 0.6 : 1) * this.taskSpeedMult();
        } else {
          this.releaseClaim();
          this.state = 'idle'; this.idleTimer = 0.1;
          this.pickTask();
        }
        break;
      }
      case 'toDeposit':
        // 瞬间卸货：资源立刻入账，搬运视觉立刻消失
        if (this.carrying && this.carryAmount > 0) {
          this.scene.events.emit('resourceGained', this.carrying, this.carryAmount);
          SFX.deposit();
        }
        this.carrying = null;
        this.carryAmount = 0;
        this.state = 'depositing';
        this.depositTimer = 0.15;
        break;
      case 'toRest':
        this.state = 'resting';
        this.idleTimer = 1 + Math.random() * 1.5;
        break;
      default:
        this.state = 'idle'; this.idleTimer = 0.3;
    }
  }

  /* ── 动作完成 ── */

  private finishDig(): void {
    if (this.target) {
      this.world.dig(this.target.x, this.target.y);
      this.scene.events.emit('resourceGained', 'soil', 1);
      SFX.dig();
      this.gainXp(2);
    }
    this.releaseClaim();
    this.target = null;
    this.state = 'idle';
    this.idleTimer = 0.1 + Math.random() * 0.2;
  }

  private finishForage(): void {
    if (this.target) {
      const kind = this.world.harvest(this.target.x, this.target.y);
      if (kind) {
        this.carrying = kind;
        this.carryAmount = DEPOSIT_AMOUNT + this.carryBonus;
        SFX.forage();
        this.gainXp(2);
      }
    }
    this.releaseClaim();
    this.target = null;
    if (this.carrying) {
      this.goTo({ x: this.world.depositPos.x, y: this.world.depositPos.y }, 'toDeposit');
    } else {
      this.state = 'idle'; this.idleTimer = 0.1;
      this.pickTask();
    }
  }

  private finishDeposit(): void {
    // 资源已在 arrive() 中入账，这里只是短暂停顿后继续
    this.state = 'idle';
    this.idleTimer = 0.1 + Math.random() * 0.2;
  }

  private finishAdventure(): void {
    // 回到洞口
    const np = this.world.nestPos;
    this.x = np.x * TILE + TILE / 2;
    this.y = np.y * TILE + TILE / 2;
    this.carrying = null;
    this.carryAmount = 0;
    this.scene.events.emit('adventureReturn', this.id);
    this.adventureCooldown = 40;
    this.state = 'resting';
    this.idleTimer = 0.5;
  }

  /* ── 渲染 ── */

  render(): void {
    const g = this.gfx;
    g.clear();
    // 休息/空闲/冒险中 = 不可见
    if (this.state === 'resting' || this.state === 'idle' || this.state === 'adventure') {
      this.spr.setVisible(false);
      return;
    }
    this.spr.setVisible(true);

    const f = this.facing;
    const moving = this.state === 'toDig' || this.state === 'toFood' || this.state === 'toDeposit' || this.state === 'toRest';
    const bob = moving ? Math.sin(this.walkPhase) * 1.5 : 0;
    const digWiggle = this.state === 'digging' ? Math.sin(this.digTimer * 12) * 0.15 : 0;

    this.spr.x = this.x;
    this.spr.y = this.y + bob;
    this.spr.setFlipX(f < 0);
    this.spr.rotation = digWiggle;

    // 搬运资源（颜色对应资源类型）
    if (this.carrying) {
      g.fillStyle(RESOURCE_COLORS[this.carrying], 1);
      g.fillCircle(this.x + 6 * f, this.y - 6, 3);
    }

    // 职业标记点（橙=挖掘 绿=采集 红=兵虫）
    if (this.caste !== 'worker') {
      const cc = this.caste === 'digger' ? 0xe0a040 : this.caste === 'forager' ? 0x60c060 : 0xe06050;
      g.fillStyle(cc, 0.95);
      g.fillCircle(this.x, this.y - 10, 2);
    }

    // 老兵标记（3 级有名字）：头顶金色菱形（两个三角形合成，避免每帧分配 Point 对象）
    if (this.name) {
      g.fillStyle(0xf0c040, 0.95);
      g.fillTriangle(this.x, this.y - 16, this.x + 2.5, this.y - 13, this.x - 2.5, this.y - 13);
      g.fillTriangle(this.x, this.y - 10, this.x + 2.5, this.y - 13, this.x - 2.5, this.y - 13);
    }

    // 挖掘进度条
    if (this.state === 'digging') {
      const pct = 1 - this.digTimer / DIG_TIME;
      g.fillStyle(0x000000, 0.5);
      g.fillRect(this.x - 8, this.y - 12, 16, 3);
      g.fillStyle(0xf0c040, 1);
      g.fillRect(this.x - 8, this.y - 12, 16 * pct, 3);
    }
  }

  destroy(): void {
    this.spr.destroy();
    this.gfx.destroy();
  }
}
