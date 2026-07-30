export enum Tile {
  Empty = 0,
  Soil = 1,
  Wall = 3,
  Nectar = 10, Leaves = 11, Seeds = 12, Fungus = 13,
  Sand = 14, Water = 15, Organic = 16,
}

export function isResource(t: Tile): boolean { return t >= 10; }

export enum RoomType {
  Nursery = 'nursery', Storage = 'storage',
  FungusGarden = 'fungus', Workshop = 'workshop',
  Barracks = 'barracks', Lab = 'lab',
  // 基础资源生产
  NectarGarden = 'nectarGarden', LeafGreenhouse = 'leafGreenhouse',
  SeedFarm = 'seedFarm', SandExtractor = 'sandExtractor',
  WaterCollector = 'waterCollector', OrganicPool = 'organicPool',
  // 转化链
  Refinery = 'refinery', Decomposer = 'decomposer',
  // 银河级巨型建筑
  StarHarvester = 'starHarvester', WormholeWell = 'wormholeWell', DysonHive = 'dysonHive',
}

export interface Room { type: RoomType; x: number; y: number; w: number; h: number; }
export interface Vec2 { x: number; y: number; }

export type AntState =
  | 'idle' | 'toDig' | 'digging' | 'toFood' | 'foraging' | 'toDeposit' | 'depositing'
  | 'toRest' | 'resting' | 'adventure';

/** 工虫职业：点击工虫循环切换，各有专精加成 */
export type Caste = 'worker' | 'digger' | 'forager' | 'soldier';

export type ResourceKind =
  | 'nectar' | 'leaves' | 'seeds' | 'soil'
  | 'sand' | 'water' | 'fungus' | 'organic';

/* ── 群落 ── */

export type Biome = 'grassland' | 'forest' | 'desert' | 'swamp' | 'tundra' | 'volcano' | 'void';

/* ── 战斗 ── */

export type DamageType = 'slash' | 'pierce' | 'acid' | 'fire' | 'ice' | 'psionic';

export interface EquipDef {
  id: string;
  name: string;
  slot: 'weapon' | 'armor' | 'accessory';
  atk?: number;
  def?: number;
  hp?: number;
  spd?: number;
  dmgType?: DamageType;
  quality: number; // 1粗糙 2精良 3优越 4完美
  /** 图鉴风味文本 */
  lore?: string;
}

/** 装备随机词条（锻造/掉落时按品质roll出） */
export interface Affix {
  id: string;
  name: string;
  atk?: number;
  def?: number;
  hp?: number;
  spd?: number;
}

/** 背包里的装备实例：基础装备 + 随机词条 */
export interface EquipInstance {
  uid: number;
  id: string;
  affixes: Affix[];
}

/** 锻造配方：资源 → 装备 */
export interface RecipeDef {
  equipId: string;
  cost: Partial<Record<ResourceKind, number>>;
  /** 需要科技（缺省=无需） */
  tech?: string;
}

export interface BattleUnitDef {
  name: string;
  hp: number;
  atk: number;
  def: number;
  spd: number;
  dmgType: DamageType;
  color: number;
  size: number;
  skills?: BossSkill[];
}

export interface BossSkill {
  name: string;
  /** 触发 HP 百分比阈值 (0~1)，或每 N 回合 */
  triggerHp?: number;
  triggerEvery?: number;
  mult: number;       // 伤害倍率
  aoe: boolean;       // 是否群体
  effect?: 'summon' | 'enrage' | 'web' | 'poison' | 'freeze';
  desc: string;
}

export interface BossDef {
  id: string;
  name: string;
  unit: BattleUnitDef;
  biome: Biome;
  prepTip: string;
  loot: string[];   // EquipDef ids
  unlockDesc: string;
  /** 图鉴背景故事（击败后解锁） */
  lore?: string;
}

export interface EnemyGroupDef {
  name: string;
  units: { def: BattleUnitDef; count: number }[];
}

/* ── 科技 ── */

export type TechBranch = 'bio' | 'eng' | 'mil' | 'eco' | 'psi';

export interface TechDef {
  id: string;
  name: string;
  branch: TechBranch;
  layer: number;
  cost: number; // 研究点
  resCost?: Partial<Record<ResourceKind, number>>;
  /** 群落精华消耗（击败对应群落 Boss 获得）——将探索与科技挂钩 */
  essenceCost?: Partial<Record<Biome, number>>;
  desc: string;
  prereq?: string;
}

/* ── 探索 ── */

export type EncounterType = 'enemy' | 'resource' | 'boss' | 'rest';

export interface Encounter {
  type: EncounterType;
  enemy?: EnemyGroupDef;
  boss?: BossDef;
  resource?: { kind: ResourceKind; amount: number };
  done: boolean;
}

/* ── 战略地图 ── */

export interface MapSector {
  x: number;
  y: number;
  biome: Biome;
  explored: boolean;
  /** 前哨站等级 0=无 */
  outpost: number;
  /** 资源产出类型 */
  resKind: ResourceKind;
  /** 是否有 rival 领地 */
  faction?: string;
  /** 探索进度 0~1（正在侦察中） */
  scoutProgress: number;
}

export interface OutpostDef {
  level: number;
  name: string;
  cost: Partial<Record<ResourceKind, number>>;
  /** 每分钟产出量 */
  yield: number;
  /** 虫口消耗 */
  popCost: number;
}

export interface FactionDef {
  id: string;
  name: string;
  species: string;
  color: number;
  personality: string;
  /** 初始关系 -100~100 */
  relation: number;
}

/* ── 外交 ── */

export type Treaty = 'nap' | 'trade' | 'alliance' | 'war';

/** 阵营运行时状态（跨场景持久化） */
export interface FactionState {
  relation: number;
  contacted: boolean;
  treaties: Treaty[];
  /** 贸易累积产出 */
  tradeAccum: number;
}

export interface DiplomacyAction {
  id: string;
  name: string;
  desc: string;
  /** 最低关系要求 */
  minRelation: number;
  cost: Partial<Record<ResourceKind, number>>;
  relationChange: number;
  /** 需要已有条约 */
  requires?: Treaty;
  /** 执行后添加的条约 */
  adds?: Treaty;
  /** 执行后移除的条约 */
  removes?: Treaty;
}

/* ── 军团 ── */

export interface Army {
  id: number;
  owner: 'player' | string;   // 'player' 或 faction id
  x: number; y: number;       // 战略地图坐标
  strength: number;            // 战斗力
  hp: number;
  maxHp: number;
  moveCooldown: number;        // 移动冷却（秒）
}

/* ── 多殖民地 ── */

export interface Colony {
  id: number;
  name: string;
  x: number; y: number;       // 战略地图坐标
  level: number;               // 1~3
  res: Record<ResourceKind, number>;
  antCount: number;
  /** 每分钟基础产出 */
  prodRate: number;
}

export interface TradeRoute {
  fromId: number;              // 殖民地 id（-1 = 主巢）
  toId: number;
  resource: ResourceKind;
  amount: number;              // 每分钟传输量
}

/* ── 银河危机 ── */

export type CrisisType = 'void' | 'stellar' | 'rebellion' | 'ancient';

export interface CrisisStage {
  title: string;
  text: string;
  /** 阶段持续秒数 */
  duration: number;
  /** 选项 */
  choices: { label: string; effect: string }[];
}

export interface CrisisDef {
  type: CrisisType;
  name: string;
  desc: string;
  color: number;
  stages: CrisisStage[];
}

export interface CrisisState {
  active: boolean;
  type: CrisisType;
  stage: number;
  stageTimer: number;
  resolved: boolean;
  victory: boolean;
  /** 玩家在各阶段的选择 */
  choices: number[];
}
