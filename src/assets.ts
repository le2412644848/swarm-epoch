/**
 * 素材映射配置 —— Kenney "Tiny" 系列（CC0，作者 Clint Bellanger）
 *
 * 两张图集均以 spritesheet 形式加载（16×16 帧）：
 *   - 'creatures' : public/assets/creatures.png  (10列 × 18行 = 180帧)
 *   - 'dungeon'   : public/assets/dungeon.png    (12列 × 11行 = 132帧)
 *
 * 帧索引 = row * 列数 + col。下方常量直接给出游戏概念→帧号的映射，
 * 改素材只需调这里。
 */

export const TEX = {
  creatures: 'creatures',
  dungeon: 'dungeon',
} as const;

export const CREATURES_COLS = 10;
export const DUNGEON_COLS = 12;

/** 生物图集帧（creatures.png） */
export const SPR = {
  // ── 玩家单位 ──
  workerAnt: 141, // 棕色甲虫（大颚+翅）→ 工虫
  soldierAnt: 140, // 蜜蜂 → 兵虫/冒险队
  queen: 33, // 橙色龙 → 虫后（威严）

  // ── 普通敌人（按群落） ──
  scorpion: 141, // 沙漠
  bee: 140, // 草原
  frog: 147, // 沼泽
  turtle: 149, // 沼泽/冻原
  snakeGreen: 40, // 森林
  snakeBrown: 41, // 沙漠
  lizard: 146, // 火山
  wolf: 24, // 冻原/森林
  spider: 120, // 洞穴（dungeon 包，见 DUN.spider）

  // ── Boss ──
  dragonGreen: 8,
  dragonBlue: 31,
  dragonOrange: 33,
  demon: 38,
  imp: 39,
  eye: 120,
  slime: 99,
  ghost: 86,

  // ── 巢室装饰 ──
  chest: 80,
  door: 81,
  book: 82,
  star: 85,
  crystal: 89,
  mushroom: 13,
  rock: 88,
} as const;

/** 地下瓦片帧（dungeon.png） */
export const DUN = {
  soil: 0, // 未挖掘泥土（结实深棕）
  soilAlt: 24, // 碎石土（资源节点底衬，区分用）
  floor: 48, // 已挖掘隧道地板（干净棕黄）
  floorAlt1: 49, // 地板变体（浅斑点）
  floorAlt2: 50,
  floorAlt3: 51,
  wall: 40, // 基岩/砖墙
  wallAlt: 59,
  nestDoor: 10, // 巢穴入口（暗门）
  doorWood: 21, // 木门
  torch: 29, // 火把/盾饰
  ladder: 67, // 梯子
  crate: 63, // 木箱
  barrel: 66, // 桶
  mushroom: 64, // 蘑菇
  book: 65, // 书
  chest: 41, // 石箱
  table: 54, // 桌
  chair: 55, // 椅
  // 角色/物品（dungeon 包内）
  spider: 120, // 蜘蛛敌人
  crab: 110, // 螃蟹怪
  pickaxe: 126, // 镐
  hammer: 127, // 锤
} as const;

/** 资源矿脉在泥土上叠加的小图标（用 creatures 包里的物件） */
export const RESOURCE_SPRITE: Record<string, number> = {
  nectar: 122, // 花
  leaves: 113, // 树/叶
  seeds: 57, // 石/颗粒
  fungus: 13, // 蘑菇
  sand: 88, // 小石
  water: 56, // 水滴
  organic: 88, // 碎石
};

/** 战斗单位名 → creatures 帧。玩家"战士N"由前缀匹配兜底（见 ExploreScene）。 */
export const UNIT_FRAME: Record<string, number> = {
  // ── 玩家 ──
  '战争巨兽': 8, // 绿龙（mil5 巨兽）
  // ── 普通敌人 ──
  '螨虫': 99,   // 史莱姆（微小）
  '小蜘蛛': 120, // 蜘蛛
  '甲虫': 141,  // 甲虫
  '蜈蚣': 146,  // 蜥蜴（多足爬行感）
  '黄蜂': 140,  // 蜜蜂
  '蝎子': 141,  // 甲虫（大颚）
  '沙虫': 41,   // 棕蛇（长虫）
  '水蛭': 40,   // 绿蛇
  '蚊群': 140,  // 蜜蜂（飞虫）
  '冰螨': 86,   // 幽灵（冰寒）
  '白毛蛛': 120, // 蜘蛛
  '火虫': 39,   // 小恶魔
  '熔岩虫': 38, // 恶魔
  // ── Boss ──
  '螳螂女王': 8,  // 绿龙
  '蛛后': 120,    // 蜘蛛
  '沙虫王': 41,   // 棕蛇
  '水蛭母体': 40, // 绿蛇
  '冰螨长老': 86, // 幽灵
  '熔岩甲虫': 33, // 橙龙（熔岩）
};
