import { RoomType, ResourceKind, Tile, Biome } from './types';

/** 全局配置常量 */
export const TILE = 16;
export const COLS = 80;
export const ROWS = 60;
export const SURFACE_ROW = 6;

export const ANT_SPEED = 55;
export const DIG_TIME = 3.5;
export const FORAGE_TIME = 2.2;
export const DEPOSIT_AMOUNT = 4;

export const QUEEN_EGG_INTERVAL = 18;
export const QUEEN_EGG_COST = 3;
export const EGG_HATCH_TIME = 12;
export const START_WORKERS = 3;
export const MAX_POP = 200;

/* ── 资源 ── */

export const RESOURCE_NAMES: Record<ResourceKind, string> = {
  nectar: '花蜜', leaves: '叶片', seeds: '种子', soil: '泥土',
  sand: '沙石', water: '水', fungus: '真菌', organic: '有机质',
};

export const RESOURCE_COLORS: Record<ResourceKind, number> = {
  nectar: 0xf0a030, leaves: 0x5cb848, seeds: 0xd4b840, soil: 0xc09060,
  sand: 0xf0e0a0, water: 0x50a0e0, fungus: 0xd0a0f0, organic: 0xd06030,
};

/** Tile 枚举 → ResourceKind 映射 */
export const TILE_TO_RESOURCE: Partial<Record<Tile, ResourceKind>> = {
  [Tile.Nectar]: 'nectar',
  [Tile.Leaves]: 'leaves',
  [Tile.Seeds]: 'seeds',
  [Tile.Fungus]: 'fungus',
  [Tile.Sand]: 'sand',
  [Tile.Water]: 'water',
  [Tile.Organic]: 'organic',
};

/** 食物类资源（虫后消耗） */
export const FOOD_KINDS: ResourceKind[] = ['nectar', 'seeds', 'fungus', 'organic'];

/** 群落名称（中文） */
export const BIOME_NAMES: Record<Biome, string> = {
  grassland: '草原', forest: '森林', desert: '沙漠',
  swamp: '沼泽', tundra: '冻原', volcano: '火山', void: '虚空',
};

/* ── 巢室 ── */

export interface RoomDef {
  name: string;
  key: string;
  w: number;
  h: number;
  cost: Partial<Record<ResourceKind, number>>;
  desc: string;
  color: number;
  /** 建造菜单分组 */
  category?: '功能' | '生产' | '转化' | '银河';
  /** 资源产出/转化（每分钟）：output 产出，input 消耗（转化链） */
  prod?: {
    output?: Partial<Record<ResourceKind, number>>;
    input?: Partial<Record<ResourceKind, number>>;
  };
  /** 解锁所需科技 */
  tech?: string;
}

export const ROOM_DEFS: Record<RoomType, RoomDef> = {
  [RoomType.Nursery]: {
    name: '育婴室', key: '1', w: 4, h: 3, category: '功能',
    cost: { soil: 15, leaves: 8 },
    desc: '孵化速度 +30%',
    color: 0xf0c8d8,
  },
  [RoomType.Storage]: {
    name: '储粮室', key: '2', w: 4, h: 3, category: '功能',
    cost: { soil: 20, sand: 5 },
    desc: '食物上限 +50',
    color: 0xd8e8c0,
  },
  [RoomType.FungusGarden]: {
    name: '菌圃', key: '3', w: 3, h: 3, category: '生产',
    cost: { soil: 10, organic: 10 },
    desc: '自动产出真菌 +2/分钟',
    color: 0xd0c0e8,
  },
  [RoomType.Workshop]: {
    name: '工坊', key: '4', w: 4, h: 3, category: '功能',
    cost: { soil: 20, sand: 10 },
    desc: 'RP产出 +5/分钟 · 解锁锻造',
    color: 0xe0d0b0,
  },
  [RoomType.Barracks]: {
    name: '兵营', key: '5', w: 4, h: 3, category: '功能',
    cost: { soil: 25, organic: 12 },
    desc: '训练兵虫，巢穴防御+2/座',
    color: 0xe0a0a0,
  },
  [RoomType.Lab]: {
    name: '实验室', key: '6', w: 3, h: 3, category: '功能',
    cost: { soil: 15, sand: 15, fungus: 8 },
    desc: 'RP产出 +9/分钟',
    color: 0xa0c0e0,
  },

  /* ── 基础资源生产 ── */
  [RoomType.NectarGarden]: {
    name: '花蜜园', key: 'Q', w: 3, h: 3, category: '生产',
    cost: { soil: 12, leaves: 6 },
    desc: '自动产出花蜜 +2/分钟',
    color: 0xf0a030,
    prod: { output: { nectar: 2 } },
  },
  [RoomType.LeafGreenhouse]: {
    name: '叶片温室', key: 'W', w: 3, h: 3, category: '生产',
    cost: { soil: 12, seeds: 6 },
    desc: '自动产出叶片 +2/分钟',
    color: 0x5cb848,
    prod: { output: { leaves: 2 } },
  },
  [RoomType.SeedFarm]: {
    name: '种子田', key: 'E', w: 3, h: 3, category: '生产',
    cost: { soil: 12, organic: 6 },
    desc: '自动产出种子 +2/分钟',
    color: 0xd4b840,
    prod: { output: { seeds: 2 } },
  },
  [RoomType.SandExtractor]: {
    name: '沙石场', key: 'R', w: 3, h: 3, category: '生产',
    cost: { soil: 15, organic: 8 },
    desc: '自动产出沙石 +2/分钟',
    color: 0xf0e0a0,
    prod: { output: { sand: 2 } },
  },
  [RoomType.WaterCollector]: {
    name: '水收集器', key: 'T', w: 3, h: 3, category: '生产',
    cost: { soil: 15, sand: 6 },
    desc: '自动产出水 +2/分钟',
    color: 0x50a0e0,
    prod: { output: { water: 2 } },
  },
  [RoomType.OrganicPool]: {
    name: '有机质池', key: 'Y', w: 3, h: 3, category: '生产',
    cost: { soil: 12, water: 6 },
    desc: '自动产出有机质 +2/分钟',
    color: 0xd06030,
    prod: { output: { organic: 2 } },
  },

  /* ── 转化链 ── */
  [RoomType.Refinery]: {
    name: '精炼厂', key: 'A', w: 4, h: 3, category: '转化',
    cost: { soil: 25, sand: 10 },
    desc: '转化：泥土 3/分 → 沙石 2/分',
    color: 0xc0a080,
    prod: { input: { soil: 3 }, output: { sand: 2 } },
  },
  [RoomType.Decomposer]: {
    name: '分解池', key: 'S', w: 4, h: 3, category: '转化',
    cost: { soil: 25, organic: 12 },
    desc: '转化：有机质 2/分 → 花蜜1+种子1/分',
    color: 0xa08060,
    prod: { input: { organic: 2 }, output: { nectar: 1, seeds: 1 } },
  },

  /* ── 银河级巨型建筑（需第6层科技） ── */
  [RoomType.StarHarvester]: {
    name: '恒星采集器', key: 'Z', w: 5, h: 4, category: '银河',
    cost: { sand: 50, water: 30, organic: 20 },
    desc: '汲取恒星能量：花蜜+12 种子+8/分钟',
    color: 0xf0d060,
    prod: { output: { nectar: 12, seeds: 8 } },
    tech: 'eco6',
  },
  [RoomType.WormholeWell]: {
    name: '虫洞萃取井', key: 'X', w: 5, h: 4, category: '银河',
    cost: { sand: 60, organic: 40, water: 30 },
    desc: '穿越虫洞萃取：沙石+10 水+10 有机质+10/分钟',
    color: 0xa060e0,
    prod: { output: { sand: 10, water: 10, organic: 10 } },
    tech: 'psi6',
  },
  [RoomType.DysonHive]: {
    name: '戴森蜂巢', key: 'C', w: 6, h: 5, category: '银河',
    cost: { sand: 100, organic: 60, water: 50, fungus: 30 },
    desc: '包裹恒星的巨构：全资源 +6/分钟',
    color: 0xf0c040,
    prod: { output: { nectar: 6, leaves: 6, seeds: 6, soil: 6, sand: 6, water: 6, fungus: 6, organic: 6 } },
    tech: 'eng6',
  },
};

/* ── 幸福度 ── */

export const HAPPINESS = {
  base: 50,
  foodWeight: 20,
  spaceWeight: 15,
  safetyWeight: 10,
  crowdingPenalty: 25,
  min: 5,
  max: 100,
};

/** 每只虫每分钟食物消耗 */
export const FOOD_CONSUME_PER_MIN = 0.06;
/** 1 游戏日 = 600 秒真实时间 */
export const DAY_LENGTH = 600;

/* ── 事件 ── */

export const RAID = {
  minInterval: 60,
  maxInterval: 120,
  chance: 0.25,
  baseStrength: 3,
  strengthGrowth: 0.5,
};

/* ── 阶段过渡 ── */

export const PHASE1_POP_GOAL = 30;
export const PHASE1_ROOM_GOAL = 2;

/* ── 颜色 ── */

export const COLORS = {
  sky: 0x6aafe8,
  skyHorizon: 0xc8e6f8,
  soilLight: 0x9b7b52,
  soilDark: 0x6e5433,
  tunnel: 0x1c130b,
  tunnelEdge: 0x2e2010,
  wall: 0x4a4a52,
  antBody: 0xc0583a,
  antHead: 0xa04428,
  antLeg: 0x8a3a22,
  queenBody: 0x9b2d5e,
  queenCrown: 0xf0c040,
  egg: 0xf2ead8,
  eggSpot: 0xe0d4b8,
  carryFood: 0x6ecf58,
  uiBg: 0x12101a,
  uiBorder: 0x3a3550,
  uiText: 0xe8e0d0,
  uiDim: 0x8a8478,
  uiFood: 0x6ecf58,
  uiSoil: 0xc8a870,
  uiPop: 0xe8a060,
  buildValid: 0x40ff80,
  buildInvalid: 0xff4040,
  raid: 0xff3030,
};
