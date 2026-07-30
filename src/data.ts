import {
  EquipDef, BossDef, EnemyGroupDef, TechDef, BattleUnitDef, Biome,
  OutpostDef, FactionDef, ResourceKind, DiplomacyAction, CrisisDef, RecipeDef,
  Affix, EquipInstance,
} from './types';

/* ── 装备 ── */

export const EQUIPS: Record<string, EquipDef> = {
  mandible1: { id: 'mandible1', name: '几丁质巨颚', slot: 'weapon', atk: 5, dmgType: 'slash', quality: 1 },
  mandible2: { id: 'mandible2', name: '强化巨颚', slot: 'weapon', atk: 12, dmgType: 'slash', quality: 2 },
  venom1:    { id: 'venom1', name: '毒腺注射器', slot: 'weapon', atk: 8, dmgType: 'acid', quality: 2 },
  acid1:     { id: 'acid1', name: '酸液喷射器', slot: 'weapon', atk: 10, dmgType: 'acid', quality: 2 },
  chitin1:   { id: 'chitin1', name: '几丁质甲', slot: 'armor', def: 5, hp: 10, quality: 1 },
  chitin2:   { id: 'chitin2', name: '强化几丁质甲', slot: 'armor', def: 12, hp: 25, quality: 2 },
  alloy1:    { id: 'alloy1', name: '合金甲', slot: 'armor', def: 20, hp: 40, quality: 3 },
  pheromone1:{ id: 'pheromone1', name: '信息素发射器', slot: 'accessory', atk: 3, def: 3, spd: 0.2, quality: 2 },
  // Boss 掉落
  mantis_blade: { id: 'mantis_blade', name: '螳螂巨镰', slot: 'weapon', atk: 18, dmgType: 'slash', quality: 3, lore: '她双镰上最锋利的一段。挥舞时能听见风声里藏着一句叹息。' },
  spider_silk:  { id: 'spider_silk', name: '蛛丝发射器', slot: 'accessory', def: 8, spd: 0.3, quality: 3, lore: '以“永恒”为原料纺成的丝。坚韧，而且微微发亮，像被缚住的时间。' },
  spider_venom: { id: 'spider_venom', name: '蛛后毒腺', slot: 'weapon', atk: 15, dmgType: 'acid', quality: 3, lore: '里面装的不是毒，是她的孤独。被咬中的猎物会做一个很长很长的梦。' },
  // 新 Boss 掉落
  sand_jaw:     { id: 'sand_jaw', name: '沙虫巨颚', slot: 'weapon', atk: 22, dmgType: 'pierce', quality: 3, lore: '咬碎过整支商队的巨颚，齿缝间还留着千年前的驼铃碎片。' },
  leech_core:   { id: 'leech_core', name: '水蛭核心', slot: 'accessory', hp: 30, def: 5, quality: 3, lore: '她唯一不会呼吸的部分。握着它，能听见整片沼泽的心跳。' },
  ice_armor:    { id: 'ice_armor', name: '冰晶护甲', slot: 'armor', def: 25, hp: 35, quality: 3, lore: '由它封存的雪花铸成。每一片冰晶里，都住着一个不再迷路的灵魂。' },
  lava_shell:   { id: 'lava_shell', name: '熔岩壳甲', slot: 'armor', def: 30, hp: 50, quality: 4, lore: '它心脏冷却后剩下的壳。穿上它的人，会梦见万年前的那场怒火。' },
  centi_fang:   { id: 'centi_fang', name: '蜈蚣毒牙', slot: 'weapon', atk: 25, dmgType: 'acid', quality: 4, lore: '一百节身体里最古老的一节化成的牙。咬下去，能尝到一个纪元的味道。' },
  fungus_heart: { id: 'fungus_heart', name: '菌丝之心', slot: 'accessory', hp: 40, def: 10, quality: 4, lore: '整片森林的记忆凝成的一颗心。贴近耳朵，能听见每一棵树的名字。' },
};

/* ── 锻造配方（工坊：资源 → 装备） ── */

export const RECIPES: RecipeDef[] = [
  { equipId: 'mandible1', cost: { organic: 8 } },
  { equipId: 'chitin1', cost: { organic: 6, sand: 4 } },
  { equipId: 'mandible2', cost: { organic: 15, sand: 8 }, tech: 'mil1' },
  { equipId: 'chitin2', cost: { organic: 15, sand: 10 }, tech: 'mil1' },
  { equipId: 'pheromone1', cost: { nectar: 10, fungus: 8 }, tech: 'mil1' },
  { equipId: 'venom1', cost: { organic: 12, fungus: 6 }, tech: 'mil3' },
  { equipId: 'acid1', cost: { organic: 12, water: 6 }, tech: 'mil3' },
  { equipId: 'alloy1', cost: { sand: 25, organic: 15 }, tech: 'eng3' },
];

/* ── 装备词条 & 套装 ── */

export const AFFIXES: Affix[] = [
  { id: 'sharp', name: '锋利', atk: 3 },
  { id: 'sturdy', name: '坚固', def: 3 },
  { id: 'vital', name: '强健', hp: 12 },
  { id: 'swift', name: '迅捷', spd: 0.15 },
  { id: 'feral', name: '狂暴', atk: 6, def: -2 },
  { id: 'bulwark', name: '壁垒', def: 5, hp: 8 },
];

let equipUid = 1;
/** 生成一件带词条的装备实例：品质越高词条越多（q1≈0 q2≈1 q3≈2 q4≈3） */
export function makeEquipInstance(id: string): EquipInstance {
  const q = EQUIPS[id]?.quality ?? 1;
  const count = Math.min(AFFIXES.length, Math.max(0, q - 1) + (Math.random() < 0.35 ? 1 : 0));
  const pool = [...AFFIXES];
  const affixes: Affix[] = [];
  for (let i = 0; i < count && pool.length > 0; i++) {
    const idx = Math.floor(Math.random() * pool.length);
    affixes.push(pool.splice(idx, 1)[0]);
  }
  return { uid: equipUid++, id, affixes };
}

/** 把装备实例的基础属性+词条合并成单个 EquipDef（供战斗计算） */
export function flattenEquip(inst: EquipInstance): EquipDef | null {
  const base = EQUIPS[inst.id];
  if (!base) return null;
  const eq: EquipDef = { ...base };
  for (const a of inst.affixes) {
    if (a.atk) eq.atk = (eq.atk ?? 0) + a.atk;
    if (a.def) eq.def = (eq.def ?? 0) + a.def;
    if (a.hp) eq.hp = (eq.hp ?? 0) + a.hp;
    if (a.spd) eq.spd = (eq.spd ?? 0) + a.spd;
  }
  return eq;
}

export interface EquipSet { id: string; name: string; items: string[]; need: number; bonus: { atk?: number; def?: number; hp?: number }; }
/** 套装：队伍集齐 need 件触发全队加成 */
export const EQUIP_SETS: EquipSet[] = [
  { id: 'chitin', name: '几丁质套装', items: ['chitin1', 'chitin2', 'alloy1'], need: 2, bonus: { def: 4, hp: 15 } },
  { id: 'predator', name: '掠食者套装', items: ['mandible1', 'mandible2', 'venom1', 'acid1'], need: 2, bonus: { atk: 5 } },
];

/* ── 深渊元进阶（永久解锁，跨存档） ── */

export interface MetaUpgrade { id: string; name: string; desc: string; cost: number; }
export const META_UPGRADES: MetaUpgrade[] = [
  { id: 'worker1', name: '工虫储备 I', desc: '新游戏起始 +2 工虫', cost: 20 },
  { id: 'worker2', name: '工虫储备 II', desc: '新游戏起始再 +3 工虫', cost: 60 },
  { id: 'res1', name: '储备物资', desc: '新游戏起始 +40 各项资源', cost: 30 },
  { id: 'equip1', name: '军械库', desc: '新游戏起始 +2 件随机装备', cost: 40 },
  { id: 'gather1', name: '信息素网络', desc: '全局采集/挖掘速度 +15%', cost: 80 },
  { id: 'egg1', name: '虫后活力', desc: '产卵间隔 -20%', cost: 100 },
];

const SHARD_KEY = 'swarm-abyss-shards';
const META_KEY = 'swarm-meta-upgrades';
export function getAbyssShards(): number { return parseInt(localStorage.getItem(SHARD_KEY) ?? '0', 10); }
export function addAbyssShards(n: number): void { localStorage.setItem(SHARD_KEY, String(getAbyssShards() + n)); }
export function getMetaUpgrades(): string[] { try { return JSON.parse(localStorage.getItem(META_KEY) ?? '[]'); } catch { return []; } }
export function hasMetaUpgrade(id: string): boolean { return getMetaUpgrades().includes(id); }
/** 购买元进阶：碎片足够且未购买则扣除并记录，返回是否成功 */
export function buyMetaUpgrade(id: string): boolean {
  const up = META_UPGRADES.find(u => u.id === id);
  if (!up) return false;
  const owned = getMetaUpgrades();
  if (owned.includes(id)) return false;
  if (getAbyssShards() < up.cost) return false;
  localStorage.setItem(SHARD_KEY, String(getAbyssShards() - up.cost));
  owned.push(id);
  localStorage.setItem(META_KEY, JSON.stringify(owned));
  return true;
}

/* ── 小型敌人 ── */

const mite: BattleUnitDef = { name: '螨虫', hp: 15, atk: 4, def: 1, spd: 1.2, dmgType: 'pierce', color: 0xb08050, size: 5 };
const spider_small: BattleUnitDef = { name: '小蜘蛛', hp: 25, atk: 6, def: 3, spd: 1.0, dmgType: 'pierce', color: 0x606060, size: 7 };
const beetle: BattleUnitDef = { name: '甲虫', hp: 35, atk: 8, def: 8, spd: 0.7, dmgType: 'slash', color: 0x405020, size: 8 };
const centipede: BattleUnitDef = { name: '蜈蚣', hp: 30, atk: 10, def: 4, spd: 1.4, dmgType: 'pierce', color: 0x804020, size: 9 };
const wasp: BattleUnitDef = { name: '黄蜂', hp: 20, atk: 12, def: 2, spd: 1.8, dmgType: 'pierce', color: 0xd0a020, size: 7 };

export const ENEMY_GROUPS: EnemyGroupDef[] = [
  { name: '螨虫群', units: [{ def: mite, count: 4 }] },
  { name: '蜘蛛巢', units: [{ def: spider_small, count: 3 }] },
  { name: '甲虫巡逻队', units: [{ def: beetle, count: 2 }, { def: mite, count: 2 }] },
  { name: '蜈蚣伏击', units: [{ def: centipede, count: 2 }, { def: spider_small, count: 1 }] },
  { name: '黄蜂群', units: [{ def: wasp, count: 3 }] },
  { name: '混合虫群', units: [{ def: beetle, count: 1 }, { def: wasp, count: 2 }, { def: mite, count: 3 }] },
];

/* ── 新群落敌人 ── */

const scorpion: BattleUnitDef = { name: '蝎子', hp: 40, atk: 14, def: 10, spd: 0.8, dmgType: 'pierce', color: 0xc09040, size: 9 };
const sand_worm_s: BattleUnitDef = { name: '沙虫', hp: 50, atk: 16, def: 6, spd: 1.1, dmgType: 'slash', color: 0xd0b070, size: 11 };
const leech: BattleUnitDef = { name: '水蛭', hp: 35, atk: 10, def: 4, spd: 1.3, dmgType: 'acid', color: 0x607050, size: 7 };
const mosquito: BattleUnitDef = { name: '蚊群', hp: 12, atk: 8, def: 1, spd: 2.0, dmgType: 'pierce', color: 0x808070, size: 4 };
const ice_mite: BattleUnitDef = { name: '冰螨', hp: 30, atk: 11, def: 8, spd: 1.0, dmgType: 'ice', color: 0xa0c0e0, size: 6 };
const frost_spider: BattleUnitDef = { name: '白毛蛛', hp: 45, atk: 13, def: 7, spd: 0.9, dmgType: 'ice', color: 0xd0d8e0, size: 9 };
const fire_ant: BattleUnitDef = { name: '火虫', hp: 25, atk: 15, def: 5, spd: 1.5, dmgType: 'fire', color: 0xe04020, size: 6 };
const lava_bug: BattleUnitDef = { name: '熔岩虫', hp: 60, atk: 18, def: 14, spd: 0.6, dmgType: 'fire', color: 0xf08030, size: 10 };

export const BIOME_ENEMIES: Record<string, EnemyGroupDef[]> = {
  grassland: [
    { name: '螨虫群', units: [{ def: mite, count: 4 }] },
    { name: '螳螂猎手', units: [{ def: wasp, count: 2 }, { def: mite, count: 2 }] },
    { name: '甲虫巡逻队', units: [{ def: beetle, count: 2 }, { def: mite, count: 2 }] },
  ],
  forest: [
    { name: '蜘蛛巢', units: [{ def: spider_small, count: 3 }] },
    { name: '蜈蚣伏击', units: [{ def: centipede, count: 2 }, { def: spider_small, count: 1 }] },
    { name: '混合虫群', units: [{ def: beetle, count: 1 }, { def: wasp, count: 2 }, { def: mite, count: 3 }] },
  ],
  desert: [
    { name: '蝎子窝', units: [{ def: scorpion, count: 3 }] },
    { name: '沙虫出没', units: [{ def: sand_worm_s, count: 2 }] },
    { name: '沙漠伏击', units: [{ def: scorpion, count: 2 }, { def: sand_worm_s, count: 1 }] },
  ],
  swamp: [
    { name: '水蛭池', units: [{ def: leech, count: 4 }] },
    { name: '蚊群风暴', units: [{ def: mosquito, count: 6 }] },
    { name: '沼泽混合', units: [{ def: leech, count: 2 }, { def: mosquito, count: 3 }] },
  ],
  tundra: [
    { name: '冰螨群', units: [{ def: ice_mite, count: 4 }] },
    { name: '白毛蛛巢', units: [{ def: frost_spider, count: 2 }, { def: ice_mite, count: 2 }] },
    { name: '冻原巡逻', units: [{ def: frost_spider, count: 3 }] },
  ],
  volcano: [
    { name: '火虫群', units: [{ def: fire_ant, count: 5 }] },
    { name: '熔岩虫', units: [{ def: lava_bug, count: 2 }] },
    { name: '火山精英', units: [{ def: lava_bug, count: 1 }, { def: fire_ant, count: 3 }] },
  ],
  void: [
    { name: '虚空爪牙', units: [{ def: lava_bug, count: 2 }, { def: frost_spider, count: 2 }] },
    { name: '次元猎手', units: [{ def: fire_ant, count: 3 }, { def: ice_mite, count: 3 }] },
  ],
};

/* ── Boss ── */

export const BOSSES: Record<string, BossDef> = {
  mantis_queen: {
    id: 'mantis_queen',
    name: '螳螂女王',
    biome: 'grassland',
    prepTip: '穿刺攻击对其腹部有效，斩击被前臂格挡。建议携带酸液武器。',
    unlockDesc: '草原前哨站权限',
    lore: '她曾是草原上最优雅的猎手，双镰收割过无数生命。直到某天，她在猎物的眼中看到了自己——一只被本能驱使的囚徒。从此她只猎杀“强者”，渴望从一场真正的败北中获得解脱。',
    loot: ['mantis_blade', 'chitin2'],
    unit: {
      name: '螳螂女王', hp: 800, atk: 15, def: 8, spd: 1.3,
      dmgType: 'slash', color: 0x60a040, size: 18,
      skills: [
        { name: '巨镰横扫', triggerEvery: 3, mult: 1.5, aoe: true, desc: '对全体造成1.5倍伤害' },
        { name: '召唤小螳螂', triggerEvery: 5, mult: 0, aoe: false, effect: 'summon', desc: '召唤2只小螳螂' },
        { name: '狂暴', triggerHp: 0.3, mult: 1.5, aoe: false, effect: 'enrage', desc: 'ATK×1.5 攻速×1.5' },
      ],
    },
  },
  spider_queen: {
    id: 'spider_queen',
    name: '蛛后',
    biome: 'forest',
    prepTip: '丝网会降低速度，火焰/酸液武器有效。穿刺攻击被外骨骼弹开。',
    unlockDesc: '工蛛驯化',
    lore: '森林深处的织网者，她的丝网曾缚住整片树林的时光。她不吃猎物，只是看着它们在网中慢慢老去——她说，那是她唯一能留住的“永恒”。',
    loot: ['spider_silk', 'spider_venom'],
    unit: {
      name: '蛛后', hp: 1200, atk: 12, def: 12, spd: 0.9,
      dmgType: 'pierce', color: 0x504050, size: 20,
      skills: [
        { name: '织网', triggerEvery: 4, mult: 0.3, aoe: true, effect: 'web', desc: '全体速度-30%' },
        { name: '产卵增援', triggerEvery: 6, mult: 0, aoe: false, effect: 'summon', desc: '召唤4只幼蛛' },
        { name: '毒牙注入', triggerEvery: 3, mult: 1.2, aoe: false, effect: 'poison', desc: '单体+中毒3回合' },
      ],
    },
  },
  sand_worm_king: {
    id: 'sand_worm_king', name: '沙虫王', biome: 'desert',
    prepTip: '沙虫王会钻入地下躲避攻击，地震攻击无法闪避。建议高DEF阵容。',
    unlockDesc: '沙漠前哨站权限',
    lore: '沙漠之下沉睡的古老存在，它的身体横贯整片沙海。商队的驼铃是它的安眠曲，而地震，只是它翻了个身。',
    loot: ['sand_jaw', 'chitin2'],
    unit: {
      name: '沙虫王', hp: 1500, atk: 20, def: 10, spd: 1.0,
      dmgType: 'slash', color: 0xd0b070, size: 22,
      skills: [
        { name: '地震', triggerEvery: 3, mult: 1.3, aoe: true, desc: '全体1.3倍伤害' },
        { name: '地下穿行', triggerEvery: 5, mult: 0, aoe: false, effect: 'enrage', desc: '钻入地下，下次攻击×2' },
        { name: '吞噬', triggerHp: 0.25, mult: 2.0, aoe: false, desc: '单体2倍伤害' },
      ],
    },
  },
  leech_mother: {
    id: 'leech_mother', name: '水蛭母体', biome: 'swamp',
    prepTip: '水蛭母体会吸血回复，必须速战速决。酸液武器可抑制再生。',
    unlockDesc: '沼泽前哨站权限',
    lore: '她不是生物，而是一场“活着”的瘟疫。每一只水蛭都是她伸出的一根手指，每一次吸血都是她的一次呼吸。杀死她，沼泽会安静很多年。',
    loot: ['leech_core', 'venom1'],
    unit: {
      name: '水蛭母体', hp: 1800, atk: 14, def: 8, spd: 1.1,
      dmgType: 'acid', color: 0x607050, size: 20,
      skills: [
        { name: '吸血', triggerEvery: 2, mult: 1.0, aoe: false, desc: '单体伤害并回复等量HP' },
        { name: '产卵', triggerEvery: 5, mult: 0, aoe: false, effect: 'summon', desc: '召唤3只水蛭' },
        { name: '水域加速', triggerHp: 0.4, mult: 1.3, aoe: false, effect: 'enrage', desc: 'SPD×1.5 ATK×1.3' },
      ],
    },
  },
  ice_mite_elder: {
    id: 'ice_mite_elder', name: '冰螨长老', biome: 'tundra',
    prepTip: '冰冻光环会持续减速，火系武器有奇效。注意保暖（高HP）。',
    unlockDesc: '冻原前哨站权限',
    lore: '冻原上最年长的生命，见证过三次冰河期。它记得每一片雪花的形状，也记得每一个在风雪中迷失的灵魂。它用冰封住它们，说这样就不会再迷路了。',
    loot: ['ice_armor', 'mandible2'],
    unit: {
      name: '冰螨长老', hp: 2000, atk: 16, def: 15, spd: 0.8,
      dmgType: 'ice', color: 0xa0c0e0, size: 18,
      skills: [
        { name: '冰冻光环', triggerEvery: 3, mult: 0.5, aoe: true, effect: 'freeze', desc: '全体减速+0.5倍伤害' },
        { name: '冰暴', triggerEvery: 5, mult: 1.4, aoe: true, desc: '全体1.4倍冰霜伤害' },
        { name: '绝对零度', triggerHp: 0.2, mult: 2.5, aoe: false, effect: 'freeze', desc: '单体冻结+2.5倍伤害' },
      ],
    },
  },
  lava_beetle: {
    id: 'lava_beetle', name: '熔岩甲虫', biome: 'volcano',
    prepTip: '火焰免疫！必须用穿刺/斩击/酸液。高DEF必备，岩浆喷射极痛。',
    unlockDesc: '火山前哨站权限',
    lore: '它的心脏是一块凝固的熔岩核心，每跳动一次，火山就喷发一次。它不是在守护火山——它本身就是火山压抑了万年的怒火。',
    loot: ['lava_shell', 'alloy1'],
    unit: {
      name: '熔岩甲虫', hp: 2500, atk: 22, def: 20, spd: 0.7,
      dmgType: 'fire', color: 0xf08030, size: 24,
      skills: [
        { name: '岩浆喷射', triggerEvery: 3, mult: 1.6, aoe: true, desc: '全体1.6倍火焰伤害' },
        { name: '熔岩护甲', triggerEvery: 6, mult: 0, aoe: false, effect: 'enrage', desc: 'DEF×1.5 持续3回合' },
        { name: '自爆', triggerHp: 0.15, mult: 3.0, aoe: true, desc: '全体3倍伤害（自损）' },
      ],
    },
  },
  ancient_centipede: {
    id: 'ancient_centipede', name: '远古蜈蚣', biome: 'desert',
    prepTip: '多节身体，逐节破坏。每节独立HP，切断后攻击力下降。',
    unlockDesc: '深穴探索权限',
    lore: '它的身体有一百节，每一节都记录着一个纪元的记忆。传说吃掉它的一节身体，就能看见那个纪元发生的事。没人知道它到底活了多少年——它自己也不记得了。',
    loot: ['centi_fang', 'acid1'],
    unit: {
      name: '远古蜈蚣', hp: 3000, atk: 25, def: 12, spd: 1.2,
      dmgType: 'pierce', color: 0x804020, size: 26,
      skills: [
        { name: '多节鞭击', triggerEvery: 2, mult: 1.2, aoe: true, desc: '全体1.2倍伤害' },
        { name: '毒雾', triggerEvery: 4, mult: 0.8, aoe: true, effect: 'poison', desc: '全体中毒+0.8倍伤害' },
        { name: '狂暴撕咬', triggerHp: 0.3, mult: 2.0, aoe: false, effect: 'enrage', desc: 'ATK×1.5 SPD×1.5' },
      ],
    },
  },
  fungus_colossus: {
    id: 'fungus_colossus', name: '菌丝巨像', biome: 'forest',
    prepTip: '再生能力极强，必须持续高输出压制。孢子云会削弱全队。',
    unlockDesc: '菌丝网络探索权限',
    lore: '它曾是一片森林，在一场大火后以菌丝的形态重生。整片森林的记忆都储存在它的菌丝网络里——包括那场大火，以及大火之前，每一棵树的名字。',
    loot: ['fungus_heart', 'pheromone1'],
    unit: {
      name: '菌丝巨像', hp: 3500, atk: 18, def: 16, spd: 0.6,
      dmgType: 'acid', color: 0xc8b8d8, size: 28,
      skills: [
        { name: '孢子云', triggerEvery: 3, mult: 0.6, aoe: true, effect: 'poison', desc: '全体中毒+ATK-20%' },
        { name: '菌丝再生', triggerEvery: 4, mult: 0, aoe: false, effect: 'enrage', desc: '回复10%最大HP' },
        { name: '巨像践踏', triggerHp: 0.25, mult: 2.2, aoe: true, desc: '全体2.2倍伤害' },
      ],
    },
  },
  voidwalker: {
    id: 'voidwalker', name: '虚空行者', biome: 'void',
    prepTip: '终局挑战。虚空行者免疫多数物理手段，灵能攻击无克制加成。建议全属性拉满后再战。',
    unlockDesc: '银河纪元（Phase 2）',
    lore: '它不属于任何一个世界，而是在世界与世界之间的缝隙里行走。它是银河虫族议会派出的“评估者”——如果你的虫群不够格，它会把你们从存在中抹去。',
    loot: ['lava_shell', 'alloy1', 'fungus_heart'],
    unit: {
      name: '虚空行者', hp: 5000, atk: 30, def: 20, spd: 1.4,
      dmgType: 'psionic', color: 0x8040c0, size: 26,
      skills: [
        { name: '虚空裂隙', triggerEvery: 3, mult: 1.8, aoe: true, desc: '全体1.8倍伤害' },
        { name: '灵魂吞噬', triggerEvery: 4, mult: 2.2, aoe: false, effect: 'poison', desc: '单体2.2倍+中毒' },
        { name: '维度偏移', triggerHp: 0.4, mult: 1.5, aoe: false, effect: 'enrage', desc: 'ATK×1.5 SPD×1.5' },
      ],
    },
  },
  ancient_guardian: {
    id: 'ancient_guardian', name: '远古守卫', biome: 'void',
    prepTip: '深渊的终极守护者。血量极厚、攻击极高，只有最强的虫群才能挑战。',
    unlockDesc: '深渊远征尽头',
    lore: '在虫群文明诞生之前，它就已经存在。它是第一个虫群留下的最后造物，守护着通往飞升的最后一道门。亿万年来，没有任何挑战者走到过它面前。',
    loot: ['fungus_heart', 'centi_fang', 'lava_shell'],
    unit: {
      name: '远古守卫', hp: 8000, atk: 35, def: 25, spd: 0.9,
      dmgType: 'psionic', color: 0xc0a040, size: 30,
      skills: [
        { name: '远古震怒', triggerEvery: 3, mult: 2.0, aoe: true, desc: '全体2倍伤害' },
        { name: '湮灭射线', triggerEvery: 5, mult: 3.0, aoe: false, desc: '单体3倍伤害' },
        { name: '觉醒', triggerHp: 0.5, mult: 1.5, aoe: false, effect: 'enrage', desc: 'ATK×1.5 DEF×1.5' },
      ],
    },
  },
};

/* ── 科技树（5分支×6层 = 30科技） ── */

export const TECHS: TechDef[] = [
  // ─── 生物分支（绿色）───
  { id: 'bio1', name: '基础育种', branch: 'bio', layer: 1, cost: 100, desc: '虫后产卵间隔-15%', resCost: { fungus: 5 } },
  { id: 'bio2', name: '种姓分化', branch: 'bio', layer: 2, cost: 250, prereq: 'bio1', desc: '解锁兵虫种姓（战斗+30%ATK）', resCost: { fungus: 10, organic: 5 } },
  { id: 'bio3', name: '基因剪接', branch: 'bio', layer: 3, cost: 600, prereq: 'bio2', desc: '全虫HP+20%', resCost: { fungus: 15, organic: 10 } },
  { id: 'bio4', name: '嵌合体工程', branch: 'bio', layer: 4, cost: 1200, prereq: 'bio3', desc: '远征队+1名额，解锁精英兵虫', resCost: { fungus: 20, organic: 15, water: 10 } },
  { id: 'bio5', name: '种族设计', branch: 'bio', layer: 5, cost: 2500, prereq: 'bio4', desc: '全虫ATK+HP额外+30%', resCost: { fungus: 30, organic: 25, nectar: 15 } },
  { id: 'bio6', name: '基因飞升', branch: 'bio', layer: 6, cost: 4000, prereq: 'bio5', desc: '全属性永久+50%，虫口上限+100', resCost: { fungus: 50, organic: 40, water: 25 }, essenceCost: { forest: 2, swamp: 1 } },

  // ─── 工程分支（橙色）───
  { id: 'eng1', name: '挖掘强化', branch: 'eng', layer: 1, cost: 100, desc: '挖掘速度+50%', resCost: { soil: 10 } },
  { id: 'eng2', name: '结构力学', branch: 'eng', layer: 2, cost: 250, prereq: 'eng1', desc: '巢室效果+25%', resCost: { soil: 15, sand: 8 } },
  { id: 'eng3', name: '合金冶炼', branch: 'eng', layer: 3, cost: 600, prereq: 'eng2', desc: '解锁合金装备', resCost: { sand: 15, soil: 10 } },
  { id: 'eng4', name: '自动化', branch: 'eng', layer: 4, cost: 1200, prereq: 'eng3', desc: '工虫移速+30%，采集时间-25%', resCost: { sand: 20, soil: 15, water: 8 } },
  { id: 'eng5', name: '纳米建造', branch: 'eng', layer: 5, cost: 2500, prereq: 'eng4', desc: '建造成本-30%，巢室上限+5', resCost: { sand: 30, soil: 25, organic: 10 } },
  { id: 'eng6', name: '巨构工程', branch: 'eng', layer: 6, cost: 4000, prereq: 'eng5', desc: '解锁巨型巢室(6×4)，效果翻倍', resCost: { sand: 50, soil: 40, water: 20 }, essenceCost: { desert: 2, tundra: 1 } },

  // ─── 军事分支（红色）───
  { id: 'mil1', name: '几丁质武装', branch: 'mil', layer: 1, cost: 100, desc: '解锁基础装备锻造', resCost: { organic: 5 } },
  { id: 'mil2', name: '战术信息素', branch: 'mil', layer: 2, cost: 250, prereq: 'mil1', desc: '远征队全体ATK+15%', resCost: { organic: 10, nectar: 5 } },
  { id: 'mil3', name: '毒理学', branch: 'mil', layer: 3, cost: 600, prereq: 'mil2', desc: '解锁酸液/毒系武器', resCost: { organic: 15, water: 8 } },
  { id: 'mil4', name: '生物武器', branch: 'mil', layer: 4, cost: 1200, prereq: 'mil3', desc: '远征队暴击率+20%', resCost: { organic: 20, water: 12, fungus: 8 } },
  { id: 'mil5', name: '战争巨兽', branch: 'mil', layer: 5, cost: 2500, prereq: 'mil4', desc: '解锁巨兽单位(HP×3 ATK×2)', resCost: { organic: 30, sand: 20, water: 15 } },
  { id: 'mil6', name: '虫群风暴', branch: 'mil', layer: 6, cost: 4000, prereq: 'mil5', desc: '远征队全属性+40%，无伤通关奖励', resCost: { organic: 50, sand: 30, nectar: 20 }, essenceCost: { grassland: 2, volcano: 1 } },

  // ─── 生态分支（蓝色）───
  { id: 'eco1', name: '菌类共生', branch: 'eco', layer: 1, cost: 100, desc: '菌圃产出+50%', resCost: { fungus: 8 } },
  { id: 'eco2', name: '环境适应', branch: 'eco', layer: 2, cost: 250, prereq: 'eco1', desc: '螨虫突袭损失减半', resCost: { fungus: 10, water: 5 } },
  { id: 'eco3', name: '生态改造', branch: 'eco', layer: 3, cost: 600, prereq: 'eco2', desc: '资源格采集后30%概率再生', resCost: { fungus: 15, leaves: 10, water: 8 } },
  { id: 'eco4', name: '气候控制', branch: 'eco', layer: 4, cost: 1200, prereq: 'eco3', desc: '幸福度基础+15，食物消耗-20%', resCost: { water: 15, fungus: 12, nectar: 10 } },
  { id: 'eco5', name: '群落融合', branch: 'eco', layer: 5, cost: 2500, prereq: 'eco4', desc: '探索时额外获得50%资源', resCost: { water: 25, fungus: 20, leaves: 15 } },
  { id: 'eco6', name: '盖亚意识', branch: 'eco', layer: 6, cost: 4000, prereq: 'eco5', desc: '所有产出×2，幸福度锁定80+', resCost: { water: 40, fungus: 30, organic: 20 }, essenceCost: { swamp: 2, tundra: 1 } },

  // ─── 灵能分支（紫色）───
  { id: 'psi1', name: '信息素共鸣', branch: 'psi', layer: 1, cost: 120, desc: '事件buff持续时间+50%', resCost: { nectar: 8, fungus: 5 } },
  { id: 'psi2', name: '蜂群思维', branch: 'psi', layer: 2, cost: 300, prereq: 'psi1', desc: '工虫不再互相阻挡，寻路优化', resCost: { nectar: 10, organic: 8 } },
  { id: 'psi3', name: '灵能投射', branch: 'psi', layer: 3, cost: 700, prereq: 'psi2', desc: '远征队获得护盾(吸收首次伤害)', resCost: { nectar: 15, water: 10, fungus: 8 } },
  { id: 'psi4', name: '心灵控制', branch: 'psi', layer: 4, cost: 1400, prereq: 'psi3', desc: '战斗中15%概率转化敌虫', resCost: { nectar: 20, organic: 15, water: 10 } },
  { id: 'psi5', name: '虚空感知', branch: 'psi', layer: 5, cost: 2800, prereq: 'psi4', desc: 'Boss战前揭示弱点(伤害+25%)', resCost: { nectar: 30, fungus: 20, organic: 15 } },
  { id: 'psi6', name: '灵能飞升', branch: 'psi', layer: 6, cost: 5000, prereq: 'psi5', desc: '解锁虚空探索，全虫灵能化', resCost: { nectar: 50, fungus: 40, water: 30 }, essenceCost: { volcano: 2, forest: 1 } },
];

export const BRANCH_NAMES: Record<string, string> = { bio: '生物', eng: '工程', mil: '军事', eco: '生态', psi: '灵能' };
export const BRANCH_COLORS: Record<string, number> = { bio: 0x60c060, eng: 0xe0a040, mil: 0xe06050, eco: 0x50a0e0, psi: 0xb060e0 };

/* ── 战略地图 ── */

export const MAP_W = 10;
export const MAP_H = 8;

/** 每个格子的群落布局（y*MAP_W+x），中心(5,4)=巢穴草原 */
const B: Record<string, Biome> = {
  grassland: 'grassland', forest: 'forest', desert: 'desert',
  swamp: 'swamp', tundra: 'tundra', volcano: 'volcano',
};
// prettier-ignore
export const MAP_BIOMES: Biome[] = [
  'tundra','tundra','forest','forest','grassland','grassland','desert','desert','volcano','volcano',
  'tundra','tundra','forest','forest','grassland','grassland','desert','desert','volcano','volcano',
  'tundra','forest','forest','grassland','grassland','grassland','desert','desert','volcano','volcano',
  'swamp','forest','forest','grassland','grassland','grassland','desert','swamp','swamp','volcano',
  'swamp','swamp','forest','grassland','grassland','grassland','desert','swamp','swamp','desert',
  'swamp','swamp','forest','grassland','grassland','grassland','desert','desert','swamp','desert',
  'swamp','swamp','swamp','forest','grassland','grassland','desert','desert','desert','desert',
  'swamp','swamp','swamp','forest','forest','desert','desert','desert','volcano','volcano',
];

/** 群落→地图颜色 */
export const BIOME_MAP_COLORS: Record<Biome, number> = {
  grassland: 0x4a7a3a, forest: 0x2a5a2a, desert: 0xc8a850,
  swamp: 0x4a6a50, tundra: 0x8ab8c8, volcano: 0x8a3a2a, void: 0x3a2a5a,
};

/** 群落→产出资源 */
export const BIOME_RES: Record<Biome, ResourceKind> = {
  grassland: 'nectar', forest: 'leaves', desert: 'sand',
  swamp: 'fungus', tundra: 'water', volcano: 'organic', void: 'organic',
};

/** 前哨站等级定义 */
export const OUTPOSTS: OutpostDef[] = [
  { level: 1, name: '前哨站', cost: { soil: 30, leaves: 15, seeds: 10 }, yield: 2, popCost: 3 },
  { level: 2, name: '据点', cost: { soil: 60, sand: 30, fungus: 20 }, yield: 5, popCost: 5 },
  { level: 3, name: '殖民地', cost: { soil: 120, sand: 60, fungus: 40, organic: 20 }, yield: 12, popCost: 10 },
];

/** 4 个 rival 文明 */
export const FACTIONS: FactionDef[] = [
  { id: 'ironclad', name: '铁甲帝国', species: '甲虫', color: 0xc07030, personality: '军国主义', relation: -20 },
  { id: 'silkweb', name: '丝织联邦', species: '蜘蛛', color: 0xa080c0, personality: '商业外交', relation: 30 },
  { id: 'sporeclad', name: '孢群', species: '真菌虫', color: 0x60a060, personality: '扩张同化', relation: -10 },
  { id: 'voidcult', name: '虚空教团', species: '蛾类', color: 0x7060b0, personality: '灵能神秘', relation: 0 },
];

/** rival 在地图上的领地位置（x,y） */
export const FACTION_TERRITORIES: Record<string, { x: number; y: number }[]> = {
  ironclad:  [{ x: 8, y: 0 }, { x: 9, y: 0 }, { x: 8, y: 1 }, { x: 9, y: 1 }],
  silkweb:   [{ x: 0, y: 3 }, { x: 0, y: 4 }, { x: 1, y: 3 }, { x: 1, y: 4 }],
  sporeclad: [{ x: 0, y: 6 }, { x: 1, y: 6 }, { x: 0, y: 7 }, { x: 1, y: 7 }],
  voidcult:  [{ x: 8, y: 6 }, { x: 9, y: 6 }, { x: 8, y: 7 }, { x: 9, y: 7 }],
};

/* ── 外交 ── */

export const TREATY_NAMES: Record<string, string> = {
  nap: '互不侵犯', trade: '贸易协定', alliance: '联盟', war: '战争中',
};

export const DIPLOMACY_ACTIONS: DiplomacyAction[] = [
  {
    id: 'nap', name: '互不侵犯条约', desc: '双方承诺不主动侵犯对方领地',
    minRelation: -30, cost: {}, relationChange: 15, adds: 'nap',
  },
  {
    id: 'trade', name: '贸易协定', desc: '开通贸易路线，前哨站产出+40%',
    minRelation: 0, cost: { nectar: 15, leaves: 10 }, relationChange: 20,
    requires: 'nap', adds: 'trade',
  },
  {
    id: 'alliance', name: '军事联盟', desc: '结为盟友，共享防御',
    minRelation: 40, cost: { soil: 25, sand: 15 }, relationChange: 25,
    requires: 'trade', adds: 'alliance',
  },
  {
    id: 'war', name: '宣战', desc: '撕毁一切条约，进入战争状态',
    minRelation: -100, cost: {}, relationChange: -60,
    removes: 'war', // 特殊：标记为战争
  },
  {
    id: 'peace', name: '求和', desc: '结束战争状态，恢复和平',
    minRelation: -50, cost: { organic: 30 }, relationChange: 30,
    removes: 'war',
  },
];

/** 第一次接触文案（按阵营性格） */
export const FIRST_CONTACT: Record<string, { title: string; text: string; accept: string; reject: string }> = {
  ironclad: {
    title: '铁甲帝国使者',
    text: '一只浑身铁甲的甲虫降落在你的领地边缘。它没有带武器——这本身就是极大的诚意。它用生硬的信息素说："帝国……提议……互不侵犯。"',
    accept: '接受（好感+30）',
    reject: '拒绝（好感-20）',
  },
  silkweb: {
    title: '丝织联邦贸易代表',
    text: '一只优雅的蜘蛛带着精美的丝织品来访。"亲爱的邻居，"它的信息素甜蜜而精确，"我们有很多可以交换的东西。"',
    accept: '友好回应（好感+30）',
    reject: '冷淡回应（好感-10）',
  },
  sporeclad: {
    title: '孢群扩张者',
    text: '一团真菌孢子随风飘来，在你领地边缘扎下了根。一个模糊的意识通过菌丝网络传来："加入……共同生长……"',
    accept: '接纳孢子（好感+25）',
    reject: '清除孢子（好感-25）',
  },
  voidcult: {
    title: '虚空教团先知',
    text: '一只苍白的蛾类无声无息地出现在你面前。它的复眼映射着不属于这个世界的星光。"虚空在注视，"它说，"你选择被注视的方式。"',
    accept: '凝视虚空（好感+20，随机事件）',
    reject: '驱散幻象（好感-15）',
  },
};

/* ── 军团 ── */

export const ARMY_COST: Partial<Record<ResourceKind, number>> = { soil: 20, sand: 10, organic: 5 };
export const ARMY_POP_COST = 5;
export const ARMY_BASE_HP = 100;
export const ARMY_BASE_STR = 15;
export const ARMY_MOVE_CD = 10; // 秒

/** 阵营防御力（守卫领地的基础战力） */
export const FACTION_DEFENSE: Record<string, number> = {
  ironclad: 40,   // 军国：最强防御
  silkweb: 20,    // 商业：弱防御
  sporeclad: 30,  // 扩张：中等
  voidcult: 25,   // 灵能： unpredictability
};

/* ── 殖民地 ── */

export const COLONY_NAMES = ['分巢·甲', '分巢·乙', '分巢·丙', '分巢·丁'];
export const COLONY_COST: Partial<Record<ResourceKind, number>> = { organic: 50, fungus: 30, soil: 40 };
export const COLONY_UPGRADE_COST: Partial<Record<ResourceKind, number>>[] = [
  {},
  { soil: 60, sand: 30, organic: 20 },
  { soil: 100, sand: 60, fungus: 40, organic: 30 },
];
/** 殖民地每分钟产出 = prodRate * level */
export const COLONY_BASE_PROD = 3;
export const COLONY_BASE_POP = 10;

/* ── 银河危机 ── */

export const CRISIS_DEFS: CrisisDef[] = [
  {
    type: 'void', name: '虚空入侵', color: 0x8040c0,
    desc: '虚空裂隙全面爆发，虚空生物从次元裂缝中涌出。所有文明必须联合或独自对抗。',
    stages: [
      { title: '裂隙初现', text: '战略地图边缘出现紫色裂隙，侦察队报告看到不属于这个世界的生物轮廓。', duration: 90, choices: [{ label: '加强侦察', effect: 'scout' }, { label: '无视', effect: 'ignore' }] },
      { title: '虚空涌出', text: '裂隙扩大，虚空生物开始入侵边缘领地。前哨站报告遭受攻击。', duration: 90, choices: [{ label: '派军团拦截', effect: 'army' }, { label: '收缩防线', effect: 'defend' }] },
      { title: '全面入侵', text: '虚空生物铺天盖地。所有前哨站同时遭受攻击，资源产出大幅下降。', duration: 120, choices: [{ label: '全力抵抗（消耗资源）', effect: 'resist' }, { label: '联合其他文明', effect: 'ally' }] },
      { title: '虚空之心', text: '侦察队发现裂隙源头——一颗跳动的虚空之心。摧毁它才能关闭裂隙。', duration: 120, choices: [{ label: '精锐突袭', effect: 'strike' }, { label: '灵能封印', effect: 'seal' }] },
      { title: '终局', text: '虚空之心暴露在你面前。它的每一次跳动都在撕裂现实的 fabric。', duration: 60, choices: [{ label: '摧毁（胜利）', effect: 'victory' }, { label: '同化（飞升）', effect: 'ascend' }] },
    ],
  },
  {
    type: 'stellar', name: '恒星衰亡', color: 0xf08030,
    desc: '太阳进入衰亡期，地表温度急剧变化。必须发展星际航行或找到替代能源。',
    stages: [
      { title: '异变', text: '地表温度开始异常波动。浅层资源采集效率下降。', duration: 90, choices: [{ label: '研究对策', effect: 'research' }, { label: '加速采集', effect: 'rush' }] },
      { title: '灼烧', text: '太阳辐射增强，地表群落逐渐不可居住。草原和森林产出减半。', duration: 90, choices: [{ label: '转入地下', effect: 'underground' }, { label: '建造遮阳', effect: 'shield' }] },
      { title: '衰亡', text: '太阳进入红巨星阶段。地表完全不可居住，所有地表前哨站失效。', duration: 120, choices: [{ label: '全面地下化', effect: 'deep' }, { label: '星际逃亡', effect: 'escape' }] },
      { title: '最后的光', text: '太阳即将坍缩。你必须在它爆炸前做出最终选择。', duration: 120, choices: [{ label: '点燃新太阳（消耗全部资源）', effect: 'ignite' }, { label: '星际迁徙', effect: 'migrate' }] },
      { title: '终局', text: '恒星的最后光芒映照在你的虫群上。', duration: 60, choices: [{ label: '新纪元（胜利）', effect: 'victory' }, { label: '星海漂流', effect: 'drift' }] },
    ],
  },
  {
    type: 'rebellion', name: '虫群叛乱', color: 0xc04040,
    desc: '低幸福度殖民地集体叛变，形成敌对势力。你必须镇压或安抚。',
    stages: [
      { title: '不满', text: '部分工虫停止工作，信息素中弥漫着不满情绪。幸福度持续下降。', duration: 90, choices: [{ label: '改善待遇（消耗资源）', effect: 'appease' }, { label: '无视', effect: 'ignore' }] },
      { title: '暴动', text: '一群工虫占领了一个前哨站，宣布独立。他们拒绝上缴资源。', duration: 90, choices: [{ label: '谈判', effect: 'negotiate' }, { label: '镇压', effect: 'suppress' }] },
      { title: '分裂', text: '叛乱蔓延。多个前哨站易帜，叛军组建了自己的虫后。', duration: 120, choices: [{ label: '全面战争', effect: 'war' }, { label: '联邦制改革', effect: 'reform' }] },
      { title: '对峙', text: '叛军与你的主力在战略地图中央对峙。一场决定性的冲突不可避免。', duration: 120, choices: [{ label: '决战', effect: 'battle' }, { label: '和谈', effect: 'peace' }] },
      { title: '终局', text: '虫群的命运在此一刻决定。', duration: 60, choices: [{ label: '统一（胜利）', effect: 'victory' }, { label: '共存', effect: 'coexist' }] },
    ],
  },
  {
    type: 'ancient', name: '远古觉醒', color: 0x40a0a0,
    desc: '深渊层的远古虫族苏醒，拥有碾压级科技。它们要 reclaim 这片大地。',
    stages: [
      { title: '地震', text: '地下深处传来有节奏的震动。挖掘工虫报告在深层发现了不属于任何已知文明的隧道。', duration: 90, choices: [{ label: '深入调查', effect: 'investigate' }, { label: '封闭隧道', effect: 'seal' }] },
      { title: '先驱', text: '一只巨大的远古虫族从深层爬出。它的甲壳上刻着发光的符文，科技水平远超你的文明。', duration: 90, choices: [{ label: '尝试交流', effect: 'talk' }, { label: '攻击', effect: 'attack' }] },
      { title: '觉醒', text: '远古虫族全面苏醒。它们从地下涌出，轻易击溃了你的前线防御。', duration: 120, choices: [{ label: '全力防御', effect: 'defend' }, { label: '偷取科技', effect: 'steal' }] },
      { title: '远古之王', text: '远古虫族的王出现了。它的存在本身就是一种压迫。所有虫族都感受到了它的信息素。', duration: 120, choices: [{ label: '挑战王', effect: 'challenge' }, { label: '臣服', effect: 'submit' }] },
      { title: '终局', text: '远古之王注视着你的虫群。', duration: 60, choices: [{ label: '超越（胜利）', effect: 'victory' }, { label: '融合', effect: 'merge' }] },
    ],
  },
];

/** 危机触发条件 */
export const CRISIS_TRIGGER_OUTPOSTS = 3;  // 至少3个前哨站/殖民地
export const CRISIS_TRIGGER_PHASE = 1;     // 至少Phase 1
