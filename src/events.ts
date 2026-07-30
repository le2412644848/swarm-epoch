import { ResourceKind } from './types';

/* ── 事件系统数据结构 ── */

export interface EventEffect {
  res?: Partial<Record<ResourceKind, number>>;
  rp?: number;
  happiness?: number;
  pop?: number;        // 正=新增虫口, 负=损失
  food?: number;       // 直接加减食物(随机食物种类)
  /** 临时 buff: speed=虫速 prod=产出 egg=产卵 */
  buff?: { type: 'speed' | 'prod' | 'egg'; mult: number; duration: number };
}

export interface EventChoice {
  text: string;
  effects: EventEffect;
  result: string;      // 选择后显示的结果文本
  /** 选择后写入的记忆 flag（供后续事件 requireFlag/excludeFlag 引用） */
  setFlag?: string;
}

export interface EventChain {
  nextId: string;      // 后续事件 ID
  delay: number;       // 延迟秒数
  choiceIndex?: number; // 仅当选择了指定选项时触发（不填=任何选择都触发）
}

export interface GameEventDef {
  id: string;
  title: string;
  desc: string;
  weight: number;
  minPhase: number;    // 最低阶段要求
  minPop?: number;
  maxPop?: number;
  cooldown: number;    // 秒
  choices: EventChoice[];
  chain?: EventChain;  // 事件链：选择后触发后续事件
  chainOnly?: boolean; // 仅通过事件链触发，不进入随机池
  /** 需要已拥有这些 flag 才会进入随机池（事件记忆） */
  requireFlag?: string[];
  /** 拥有任一 flag 则不会触发 */
  excludeFlag?: string[];
}

/* ── 事件定义（55个） ── */

export const GAME_EVENTS: GameEventDef[] = [
  // ═══════════════════════════════════════════
  // Phase 0 — 早期事件（10个）
  // ═══════════════════════════════════════════
  {
    id: 'wanderer', title: '流浪虫', weight: 10, minPhase: 0, cooldown: 90,
    desc: '一只疲惫的流浪虫出现在巢穴入口，请求加入你的虫群。它看起来身经百战。',
    choices: [
      { text: '接纳它', effects: { pop: 1, food: -3, buff: { type: 'speed', mult: 1.15, duration: 60 } }, result: '流浪虫加入了虫群，它的经验让全体工虫行动更果断。虫速 +15%（60秒）', setFlag: 'wanderer_ally' },
      { text: '拒绝', effects: { happiness: -2 }, result: '流浪虫失望地离开了。一些工虫投去同情的目光。' },
    ],
    chain: { nextId: 'wanderer_return', delay: 120, choiceIndex: 0 },
  },
  {
    id: 'sweet_nectar', title: '甜蜜发现', weight: 12, minPhase: 0, cooldown: 60,
    desc: '侦察虫在附近发现了一大片花丛，浓郁的花蜜香气弥漫整个巢穴。',
    choices: [
      { text: '全力采集', effects: { res: { nectar: 15 }, buff: { type: 'prod', mult: 1.5, duration: 45 } }, result: '工虫们被花蜜激励，采集效率大增！花蜜 +15，产出 +50%（45秒）' },
      { text: '可持续采集', effects: { res: { nectar: 8 }, happiness: 3 }, result: '适度采集，花蜜 +8。虫群对这片花田心存感激。' },
    ],
  },
  {
    id: 'mite_raid', title: '螨虫骚扰', weight: 10, minPhase: 0, cooldown: 80,
    desc: '一小群螨虫试图侵入储粮区！兵虫已经就位，等待你的指令。',
    choices: [
      { text: '全力驱赶', effects: { happiness: 3, buff: { type: 'speed', mult: 1.2, duration: 40 } }, result: '兵虫英勇出击！战斗热情感染了所有工虫。虫速 +20%（40秒）' },
      { text: '放弃外围粮仓', effects: { food: -8, happiness: -3 }, result: '螨虫抢走了一些食物。虫群士气低落。' },
    ],
    chain: { nextId: 'mite_revenge', delay: 100, choiceIndex: 0 },
  },
  {
    id: 'rain', title: '暴雨来临', weight: 8, minPhase: 0, cooldown: 100,
    desc: '地表突降暴雨，水流顺着裂缝渗入巢穴通道。工虫们忙碌地跑来跑去。',
    choices: [
      { text: '储水并动员', effects: { res: { water: 10 }, buff: { type: 'speed', mult: 1.25, duration: 50 } }, result: '紧急动员让全体工虫进入了高效状态！水 +10，虫速 +25%（50秒）' },
      { text: '紧急排水', effects: { happiness: 1 }, result: '工虫协力排水，巢穴保持干燥。' },
    ],
  },
  {
    id: 'fungus_bloom', title: '真菌爆发', weight: 9, minPhase: 0, cooldown: 75,
    desc: '地下菌丝突然大量繁殖，到处冒出了蘑菇。空气中弥漫着孢子的甜香。',
    choices: [
      { text: '大量收割', effects: { res: { fungus: 12 }, buff: { type: 'prod', mult: 1.4, duration: 60 } }, result: '丰收！真菌 +12。菌丝网络被激活，产出 +40%（60秒）' },
      { text: '保留菌种', effects: { res: { fungus: 5 }, happiness: 2, buff: { type: 'egg', mult: 0.7, duration: 45 } }, result: '适度收割。菌丝释放的信息素刺激了虫后。产卵间隔 -30%（45秒）' },
    ],
  },
  {
    id: 'larva_sick', title: '幼虫生病', weight: 7, minPhase: 0, minPop: 8, cooldown: 120,
    desc: '几只幼虫出现了感染症状，如果不处理可能会传染。工虫们焦虑地围在育婴室旁。',
    choices: [
      { text: '隔离治疗', effects: { res: { fungus: -5 }, happiness: 5, buff: { type: 'egg', mult: 0.75, duration: 60 } }, result: '消耗真菌制作药物，幼虫康复了。虫后感受到虫群的团结，产卵加速。产卵 -25%（60秒）' },
      { text: '放任不管', effects: { pop: -2, happiness: -5 }, result: '感染蔓延，失去了2只幼虫。虫群笼罩着悲伤。' },
    ],
    chain: { nextId: 'larva_recovery', delay: 90, choiceIndex: 0 },
  },
  {
    id: 'mineral_vein', title: '矿脉露头', weight: 8, minPhase: 0, cooldown: 90,
    desc: '挖掘工虫发现了一条浅层矿脉，沙石和泥土中夹杂着有用的矿物。',
    choices: [
      { text: '集中开采', effects: { res: { sand: 10, soil: 5 }, buff: { type: 'prod', mult: 1.3, duration: 40 } }, result: '沙石 +10，泥土 +5！矿脉激发了工虫的挖掘热情。产出 +30%（40秒）' },
      { text: '标记备用', effects: { rp: 5 }, result: '记录了矿脉位置，获得了一些研究灵感。RP +5。' },
    ],
  },
  {
    id: 'seed_cache', title: '种子库', weight: 9, minPhase: 0, cooldown: 70,
    desc: '工虫在挖掘时发现了一个被遗忘的种子库，各种植物的种子保存完好。',
    choices: [
      { text: '全部搬回', effects: { res: { seeds: 15 }, buff: { type: 'prod', mult: 1.25, duration: 50 } }, result: '种子 +15！丰富的食物储备让虫群干劲十足。产出 +25%（50秒）' },
      { text: '分批次搬运', effects: { res: { seeds: 8, soil: 4 }, happiness: 2 }, result: '稳妥地搬回了种子 +8，泥土 +4。' },
    ],
  },
  {
    id: 'tunnel_collapse', title: '隧道塌陷', weight: 7, minPhase: 0, cooldown: 110,
    desc: '一段老旧隧道发出危险的嘎吱声，随时可能完全坍塌。里面有工虫留下的工具。',
    choices: [
      { text: '加固隧道', effects: { res: { soil: -6 }, happiness: 3, buff: { type: 'speed', mult: 1.15, duration: 45 } }, result: '消耗泥土加固了隧道。工虫们感到安全，行动更果断。虫速 +15%（45秒）' },
      { text: '放弃该区域', effects: { happiness: -3 }, result: '封锁了危险区域。一些工虫对失去工作空间感到遗憾。' },
    ],
  },
  {
    id: 'glowworm', title: '萤火虫来访', weight: 8, minPhase: 0, cooldown: 85,
    desc: '一群萤火虫误入了巢穴浅层，它们的光芒照亮了黑暗的通道。工虫们好奇地围观。',
    choices: [
      { text: '引导它们留下', effects: { happiness: 6, buff: { type: 'prod', mult: 1.3, duration: 55 } }, result: '萤火虫在巢穴中安家，柔和的光芒让工虫心情愉悦。幸福 +6，产出 +30%（55秒）' },
      { text: '护送它们离开', effects: { happiness: 2, rp: 3 }, result: '工虫们列队护送萤火虫回到地表。这次经历启发了对光的研究。RP +3。' },
    ],
  },

  // ═══════════════════════════════════════════
  // Phase 1+ — 中期事件（25个）
  // ═══════════════════════════════════════════
  {
    id: 'rival_scout', title: '敌对侦察兵', weight: 8, minPhase: 1, cooldown: 120,
    desc: '巡逻兵虫在巢穴附近发现了一只敌对虫群的侦察兵，它正在用信息素标记你的领地。',
    choices: [
      { text: '消灭它', effects: { happiness: 3, res: { organic: 5 }, buff: { type: 'speed', mult: 1.2, duration: 50 } }, result: '侦察兵被击杀！战斗信息素让全体工虫进入警戒状态。虫速 +20%（50秒）' },
      { text: '跟踪它', effects: { rp: 10 }, result: '跟踪侦察兵发现了敌巢方位！获得重要情报，RP +10。' },
      { text: '放任不管', effects: { happiness: -4 }, result: '侦察兵安全离开。虫群感到不安...' },
    ],
  },
  {
    id: 'queen_memory', title: '虫后的记忆', weight: 5, minPhase: 1, cooldown: 180,
    desc: '虫后陷入了沉思，信息素中浮现出远古虫群的记忆碎片。整个巢穴都感受到了这股波动。',
    choices: [
      { text: '仔细聆听', effects: { rp: 12, buff: { type: 'prod', mult: 1.5, duration: 90 } }, result: '远古知识涌入！虫后的信息素辐射增强，全体工虫效率提升。RP +12，产出 +50%（90秒）' },
      { text: '让虫后休息', effects: { happiness: 5, buff: { type: 'egg', mult: 0.6, duration: 60 } }, result: '虫后安心休息，醒来后精力充沛。产卵间隔 -40%（60秒）' },
    ],
  },
  {
    id: 'trade_caravan', title: '商队来访', weight: 7, minPhase: 1, cooldown: 100,
    desc: '一群蜜虫商队路过你的领地，提出用花蜜交换矿物。它们还携带了一种奇怪的催化剂。',
    choices: [
      { text: '用沙石换花蜜', effects: { res: { sand: -8, nectar: 12 } }, result: '交易达成！沙石 -8，花蜜 +12。' },
      { text: '购买催化剂', effects: { res: { organic: -8 }, buff: { type: 'prod', mult: 1.6, duration: 75 } }, result: '催化剂投入菌圃后效果惊人！产出 +60%（75秒）' },
      { text: '婉拒', effects: {}, result: '商队理解地离开了。' },
    ],
  },
  {
    id: 'cave_in', title: '塌方事故', weight: 6, minPhase: 1, minPop: 15, cooldown: 150,
    desc: '一段隧道突然塌方！几只工虫被困在了里面。其余工虫焦急地等待指令。',
    choices: [
      { text: '全力救援', effects: { res: { soil: -8 }, happiness: 6, buff: { type: 'speed', mult: 1.3, duration: 60 } }, result: '成功救出所有工虫！虫群士气大振，行动更加迅速。虫速 +30%（60秒）' },
      { text: '放弃该区域', effects: { pop: -2, happiness: -6 }, result: '来不及救援...失去了2只工虫。虫群沉浸在悲痛中。' },
    ],
  },
  {
    id: 'mutation', title: '基因突变', weight: 5, minPhase: 1, minPop: 20, cooldown: 200,
    desc: '一只刚羽化的工虫出现了异常特征——它的甲壳闪烁着金属光泽，行动异常敏捷。',
    choices: [
      { text: '提取基因', effects: { rp: 15, buff: { type: 'speed', mult: 1.25, duration: 90 } }, result: '突变基因被整合进虫群！全体工虫速度提升。RP +15，虫速 +25%（90秒）' },
      { text: '让它带领工虫', effects: { pop: 1, happiness: 2, buff: { type: 'prod', mult: 1.3, duration: 60 } }, result: '突变体成为了工虫领袖，带动整体效率。产出 +30%（60秒）' },
    ],
    chain: { nextId: 'mutation_spread', delay: 150, choiceIndex: 0 },
  },
  {
    id: 'spore_cloud', title: '孢子迷雾', weight: 7, minPhase: 1, cooldown: 110,
    desc: '地下深处飘来一片发光孢子雾，笼罩了部分巢穴。孢子中蕴含着奇特的生物能量。',
    choices: [
      { text: '吸收孢子', effects: { res: { fungus: 8, organic: 5 }, buff: { type: 'prod', mult: 1.45, duration: 55 } }, result: '孢子能量被菌圃吸收！真菌 +8，有机质 +5，产出 +45%（55秒）' },
      { text: '通风驱散', effects: { happiness: 2 }, result: '打开通风口，孢子散去。空气清新了。' },
    ],
  },
  {
    id: 'ancient_relic', title: '远古遗物', weight: 4, minPhase: 1, cooldown: 240,
    desc: '深层挖掘中发现了一块刻有奇异纹路的甲壳碎片，散发着微弱的灵能波动。虫后对它产生了强烈反应。',
    choices: [
      { text: '深入研究', effects: { rp: 20, res: { sand: -5 } }, result: '遗物中解读出了远古虫族的技术！RP +20。', setFlag: 'relic_studied' },
      { text: '供奉在虫后室', effects: { happiness: 8, buff: { type: 'egg', mult: 0.5, duration: 90 } }, result: '虫后与遗物产生共鸣，信息素辐射大幅增强！产卵间隔 -50%（90秒）' },
    ],
    chain: { nextId: 'relic_activation', delay: 180 },
  },
  {
    id: 'population_boom', title: '繁殖高峰', weight: 6, minPhase: 1, minPop: 10, maxPop: 80, cooldown: 130,
    desc: '信息素浓度异常升高，虫后的产卵速度突然加快了！整个巢穴充满了新生的气息。',
    choices: [
      { text: '顺应自然', effects: { pop: 5, food: -10, buff: { type: 'egg', mult: 0.65, duration: 60 } }, result: '5只新卵孵化了！繁殖热潮持续。产卵间隔 -35%（60秒）' },
      { text: '控制节奏', effects: { happiness: 3, rp: 5 }, result: '调节信息素浓度，虫群保持稳定。RP +5。' },
    ],
  },
  {
    id: 'underground_river', title: '地下暗河', weight: 5, minPhase: 1, cooldown: 160,
    desc: '挖掘时打通了一条地下暗河，清澈的水流涌入隧道。水中富含矿物质。',
    choices: [
      { text: '引水入巢', effects: { res: { water: 20 }, buff: { type: 'prod', mult: 1.35, duration: 70 } }, result: '开辟了稳定水源！矿物质滋润了菌圃。水 +20，产出 +35%（70秒）' },
      { text: '封堵防水', effects: { res: { soil: -5 } }, result: '消耗泥土封堵了缺口。安全第一。' },
    ],
  },
  {
    id: 'deserter', title: '逃兵', weight: 5, minPhase: 1, minPop: 25, cooldown: 180,
    desc: '几只工虫对繁重的劳作不满，试图离开虫群。它们的信息素中充满了疲惫和怨气。',
    choices: [
      { text: '改善待遇', effects: { happiness: 6, food: -5, buff: { type: 'speed', mult: 1.15, duration: 50 } }, result: '增加食物配给后，工虫们重新振作。虫速 +15%（50秒）' },
      { text: '放任离去', effects: { pop: -3, happiness: -3 }, result: '3只工虫离开了虫群。留下的工虫有些动摇。' },
      { text: '强制留下', effects: { happiness: -8 }, result: '逃兵被追回，但强制手段让虫群心生怨恨。' },
    ],
  },
  {
    id: 'lab_breakthrough', title: '实验突破', weight: 6, minPhase: 1, cooldown: 150,
    desc: '实验室中传来兴奋的信息素波动——研究员在基因序列中发现了关键片段！',
    choices: [
      { text: '加速研究', effects: { rp: 25, res: { fungus: -8 }, buff: { type: 'prod', mult: 1.4, duration: 60 } }, result: '投入真菌样本后，研究进度大幅推进！RP +25，产出 +40%（60秒）' },
      { text: '谨慎验证', effects: { rp: 12, happiness: 3 }, result: '反复验证确保了数据的可靠性。RP +12，虫群对严谨态度感到安心。' },
    ],
  },
  {
    id: 'barracks_drill', title: '兵营演习', weight: 7, minPhase: 1, cooldown: 120,
    desc: '兵虫们自发组织了一场战斗演习，整齐的队列在巢室中回荡着信息素战吼。',
    choices: [
      { text: '全军观摩', effects: { happiness: 4, buff: { type: 'speed', mult: 1.2, duration: 55 } }, result: '演习激发了全体工虫的斗志！虫速 +20%（55秒）' },
      { text: '实战训练', effects: { res: { organic: -6 }, rp: 8, buff: { type: 'prod', mult: 1.25, duration: 45 } }, result: '消耗有机质作为训练奖励。战术素养提升！RP +8，产出 +25%（45秒）' },
    ],
  },
  {
    id: 'deep_vein', title: '深层矿脉', weight: 5, minPhase: 1, cooldown: 200,
    desc: '挖掘队在地底深处发现了一条闪烁着奇异光泽的矿脉，其中蕴含着远古虫族文明的痕迹。',
    choices: [
      { text: '全力开采', effects: { res: { sand: 20, soil: 10 }, buff: { type: 'prod', mult: 1.5, duration: 80 } }, result: '沙石 +20，泥土 +10！矿脉中的微量元素激活了工虫的活力。产出 +50%（80秒）' },
      { text: '考古研究', effects: { rp: 30, res: { sand: -5 } }, result: '从矿脉中提取出了远古文明的技术碎片！RP +30。' },
    ],
    chain: { nextId: 'deep_discovery', delay: 160, choiceIndex: 1 },
  },
  {
    id: 'queen_vision', title: '虫后幻象', weight: 4, minPhase: 1, minPop: 30, cooldown: 240,
    desc: '虫后突然陷入恍惚，信息素中涌入了大量混乱的画面——那是虫群未来的无数可能性。',
    choices: [
      { text: '引导幻象', effects: { rp: 20, buff: { type: 'egg', mult: 0.6, duration: 75 } }, result: '虫后从幻象中获取了繁殖的奥秘。RP +20，产卵间隔 -40%（75秒）' },
      { text: '安抚虫后', effects: { happiness: 8, buff: { type: 'speed', mult: 1.15, duration: 60 } }, result: '工虫们用温暖的信息素包裹虫后。虫群凝聚力增强。幸福 +8，虫速 +15%（60秒）' },
    ],
    chain: { nextId: 'queen_ascension', delay: 200, choiceIndex: 0 },
  },
  {
    id: 'scout_report', title: '侦察报告', weight: 8, minPhase: 1, cooldown: 100,
    desc: '侦察虫带回了地表的情报：远处有一片未被开发的资源富集区，但路径上有敌对虫群活动。',
    choices: [
      { text: '派远征队', effects: { res: { nectar: 12, leaves: 8 }, happiness: -2, buff: { type: 'speed', mult: 1.2, duration: 50 } }, result: '远征队冒险突进，带回了丰富资源！花蜜 +12，叶片 +8。虫速 +20%（50秒）' },
      { text: '标记等待', effects: { rp: 10 }, result: '记录了资源点坐标，等待更好时机。RP +10。' },
    ],
  },
  {
    id: 'fungus_mutation', title: '菌圃异变', weight: 6, minPhase: 1, cooldown: 140,
    desc: '菌圃中的一部分真菌突然发生了变异，长出了发出幽光的子实体，散发着强烈的信息素。',
    choices: [
      { text: '培育变异株', effects: { res: { fungus: 15 }, buff: { type: 'prod', mult: 1.6, duration: 70 } }, result: '变异真菌产量惊人！真菌 +15，产出 +60%（70秒）' },
      { text: '提取灵能物质', effects: { rp: 18, res: { fungus: -5 }, buff: { type: 'egg', mult: 0.7, duration: 55 } }, result: '从发光真菌中提取出了灵能前体。RP +18，产卵 -30%（55秒）' },
    ],
  },
  {
    id: 'colony_celebration', title: '虫群庆典', weight: 5, minPhase: 1, minPop: 40, cooldown: 200,
    desc: '信息素浓度达到了临界点，整个虫群陷入了一种集体欢愉状态。工虫们自发地跳起了"8字舞"。',
    choices: [
      { text: '全民狂欢', effects: { happiness: 12, food: -8, buff: { type: 'speed', mult: 1.3, duration: 65 } }, result: '虫群沉浸在欢乐中！幸福 +12，虫速 +30%（65秒）' },
      { text: '趁机动员', effects: { happiness: 5, buff: { type: 'prod', mult: 1.45, duration: 80 } }, result: '将庆典的热情转化为劳动动力。产出 +45%（80秒）' },
    ],
  },
  {
    id: 'void_whisper', title: '虚空低语', weight: 3, minPhase: 1, minPop: 50, cooldown: 300,
    desc: '深夜，巢穴最深处传来了不属于这个世界的低语。一些工虫声称在梦中看到了无尽的虚空和闪烁的星图。',
    choices: [
      { text: '研究低语', effects: { rp: 35, happiness: -5, buff: { type: 'prod', mult: 1.3, duration: 90 } }, result: '低语中蕴含着超越当前认知的知识。RP +35，但虫群有些不安。产出 +30%（90秒）' },
      { text: '封锁深处', effects: { happiness: 6, res: { soil: -10 } }, result: '用泥土封堵了深处的通道。虫群恢复了安宁。幸福 +6。' },
    ],
    chain: { nextId: 'void_contact', delay: 240, choiceIndex: 0 },
  },
  // ─── Phase 1 新增事件 ───
  {
    id: 'pheromone_storm', title: '信息素风暴', weight: 6, minPhase: 1, minPop: 20, cooldown: 130,
    desc: '巢穴内信息素浓度突然失控，各种信号混杂在一起。工虫们陷入了短暂的混乱，有的开始无目的地转圈。',
    choices: [
      { text: '虫后镇压', effects: { happiness: 4, buff: { type: 'egg', mult: 0.7, duration: 50 } }, result: '虫后释放强势信息素覆盖了混乱信号。虫群恢复秩序，虫后权威增强。产卵 -30%（50秒）' },
      { text: '任其消散', effects: { happiness: -4, rp: 8 }, result: '混乱持续了一阵后自然消散。一些工虫从中领悟到了新的信息素编码方式。RP +8。' },
    ],
  },
  {
    id: 'predator_nest', title: '天敌巢穴', weight: 5, minPhase: 1, minPop: 15, cooldown: 170,
    desc: '侦察虫发现巢穴附近有一个大型捕食者的巢穴。它目前还在沉睡，但随时可能醒来。',
    choices: [
      { text: '趁它沉睡偷袭', effects: { res: { organic: 15 }, happiness: 4, buff: { type: 'speed', mult: 1.25, duration: 60 } }, result: '突袭成功！获得了大量有机质。战斗的胜利让虫群信心倍增。虫速 +25%（60秒）' },
      { text: '加固防御', effects: { res: { soil: -10 }, happiness: 2 }, result: '在巢穴入口修建了防御工事。安全感提升了。' },
      { text: '悄悄搬迁入口', effects: { res: { soil: -6 }, rp: 5 }, result: '开辟了新的隐蔽入口。这次经历启发了对巢穴结构的研究。RP +5。' },
    ],
  },
  {
    id: 'resource_drought', title: '资源枯竭', weight: 6, minPhase: 1, cooldown: 140,
    desc: '附近的资源点被过度采集，工虫需要走更远的路才能找到食物。采集效率明显下降。',
    choices: [
      { text: '组织远征采集', effects: { food: 12, buff: { type: 'speed', mult: 1.2, duration: 45 } }, result: '远征队带回了食物！紧急动员让工虫们更加高效。虫速 +20%（45秒）' },
      { text: '开发替代资源', effects: { rp: 12, res: { fungus: 5 } }, result: '开始研究菌圃替代方案。RP +12，真菌 +5。' },
    ],
  },
  {
    id: 'worker_strike', title: '工虫罢工', weight: 4, minPhase: 1, minPop: 30, cooldown: 200,
    desc: '大量工虫停止了工作，聚集在虫后室前释放不满的信息素。它们要求更多的休息时间和食物配给。',
    choices: [
      { text: '满足要求', effects: { happiness: 10, food: -12, buff: { type: 'prod', mult: 1.5, duration: 80 } }, result: '增加配给后工虫们爆发出惊人的工作热情！产出 +50%（80秒）' },
      { text: '分化瓦解', effects: { happiness: -6, pop: -2 }, result: '强硬手段让部分工虫心寒离去。留下的工虫不敢再反抗。' },
      { text: '协商折中', effects: { happiness: 3, food: -5 }, result: '双方各退一步，虫群恢复了勉强和谐的状态。' },
    ],
  },
  {
    id: 'royal_jelly', title: '王浆分泌', weight: 4, minPhase: 1, minPop: 20, cooldown: 220,
    desc: '虫后开始分泌一种金色的特殊物质——王浆。这种物质散发着强烈的信息素，所有靠近的工虫都变得异常活跃。',
    choices: [
      { text: '分配给工虫', effects: { buff: { type: 'speed', mult: 1.4, duration: 90 }, happiness: 5 }, result: '王浆让全体工虫进入了超级状态！虫速 +40%（90秒）' },
      { text: '用于研究', effects: { rp: 22, buff: { type: 'egg', mult: 0.55, duration: 70 } }, result: '从王浆中解析出了繁殖激素的配方。RP +22，产卵 -45%（70秒）' },
    ],
  },
  {
    id: 'symbiotic_plant', title: '共生植物', weight: 6, minPhase: 1, cooldown: 130,
    desc: '巢穴浅层长出了一株奇特的植物，它的根系与菌丝网络形成了共生关系，不断分泌甜味汁液。',
    choices: [
      { text: '培育共生', effects: { res: { nectar: 10, fungus: 5 }, buff: { type: 'prod', mult: 1.35, duration: 65 } }, result: '植物与菌圃形成了良性循环！花蜜 +10，真菌 +5，产出 +35%（65秒）' },
      { text: '研究根系网络', effects: { rp: 15, res: { leaves: 5 } }, result: '根系网络的通信方式启发了信息素研究。RP +15，叶片 +5。' },
    ],
  },
  {
    id: 'earthquake', title: '地震', weight: 4, minPhase: 1, minPop: 25, cooldown: 250,
    desc: '大地突然剧烈震动！巢穴通道出现裂缝，储粮室的容器翻倒。工虫们惊慌失措地四处奔逃。',
    choices: [
      { text: '紧急抢修', effects: { res: { soil: -12 }, happiness: 3, buff: { type: 'speed', mult: 1.2, duration: 50 } }, result: '工虫们齐心协力修复了巢穴。危机中的团结让行动更迅速。虫速 +20%（50秒）' },
      { text: '趁乱扩张', effects: { res: { sand: 15, soil: 8 }, happiness: -3 }, result: '地震震开了新的矿层！沙石 +15，泥土 +8。但混乱让一些工虫受伤。' },
    ],
  },

  // ═══════════════════════════════════════════
  // Phase 2+ — 后期事件（12个）
  // ═══════════════════════════════════════════
  {
    id: 'void_signal', title: '虚空信号', weight: 5, minPhase: 2, minPop: 60, cooldown: 200,
    desc: '灵能研究员截获了一段来自虚空的结构化信号。它不是自然产生的——有什么东西在试图通信。',
    choices: [
      { text: '解码信号', effects: { rp: 40, happiness: -6, buff: { type: 'prod', mult: 1.4, duration: 80 } }, result: '信号中包含着超越维度的技术蓝图！RP +40，但解码过程让虫群不安。产出 +40%（80秒）' },
      { text: '屏蔽信号', effects: { happiness: 5, res: { water: -8 } }, result: '用水幕屏蔽了信号源。虫群恢复了平静。' },
    ],
  },
  {
    id: 'ancient_gateway', title: '远古传送门', weight: 3, minPhase: 2, minPop: 50, cooldown: 300,
    desc: '深层挖掘队发现了一座巨大的环形结构，表面刻满了发光的符文。它显然不是自然形成的——这是一座传送门。',
    choices: [
      { text: '激活传送门', effects: { rp: 50, res: { sand: -15, water: -10 }, buff: { type: 'speed', mult: 1.35, duration: 100 } }, result: '传送门短暂激活！从中涌出的能量改造了工虫的身体。RP +50，虫速 +35%（100秒）' },
      { text: '研究符文', effects: { rp: 35, happiness: 3 }, result: '符文中记载着远古虫族的星际航行技术。RP +35。' },
    ],
  },
  {
    id: 'hive_mind_awaken', title: '蜂群意识觉醒', weight: 4, minPhase: 2, minPop: 70, cooldown: 250,
    desc: '所有工虫突然同时停下了动作，复眼中闪烁着统一的光芒。一个超越个体的集体意识正在形成。',
    choices: [
      { text: '拥抱集体意识', effects: { buff: { type: 'prod', mult: 2.0, duration: 90 }, happiness: 8 }, result: '蜂群意识让所有工虫完美协调！产出翻倍（90秒）。虫群感受到了前所未有的统一。' },
      { text: '保持个体性', effects: { rp: 30, happiness: 3 }, result: '抑制了过度融合，保留了个体思考能力。这次经历深化了对意识的理解。RP +30。' },
    ],
  },
  {
    id: 'dimensional_rift', title: '次元裂隙', weight: 3, minPhase: 2, minPop: 60, cooldown: 280,
    desc: '巢穴深处出现了一道闪烁着紫光的裂隙。从中飘出的物质不遵循已知的物理法则。',
    choices: [
      { text: '采集异物质', effects: { rp: 45, res: { organic: 10 }, happiness: -4 }, result: '异物质中蕴含着颠覆性的科学原理！RP +45。但接触它的工虫变得有些...不同。' },
      { text: '封印裂隙', effects: { res: { soil: -15 }, happiness: 6, buff: { type: 'egg', mult: 0.6, duration: 80 } }, result: '安全封印了裂隙。虫后对封印材料产生了好感。产卵 -40%（80秒）' },
    ],
  },
  {
    id: 'tech_singularity', title: '技术奇点', weight: 3, minPhase: 2, minPop: 80, cooldown: 300,
    desc: '实验室中所有研究项目同时取得了突破！知识的增长速度超过了理解速度，研究员们陷入了狂喜。',
    choices: [
      { text: '全力冲刺', effects: { rp: 60, res: { fungus: -15, sand: -10 }, buff: { type: 'prod', mult: 1.5, duration: 100 } }, result: '投入所有资源后，技术树全面开花！RP +60，产出 +50%（100秒）' },
      { text: '稳步整合', effects: { rp: 30, happiness: 5 }, result: '有序整合各项突破，确保每项技术都能落地。RP +30。' },
    ],
  },
  {
    id: 'galactic_council', title: '银河议会邀请', weight: 3, minPhase: 2, minPop: 70, cooldown: 320,
    desc: '一只来自遥远星系的使者虫抵达了你的巢穴。它代表银河虫族议会，邀请你参加下一次文明评估。',
    choices: [
      { text: '接受邀请', effects: { rp: 35, happiness: 6, buff: { type: 'prod', mult: 1.3, duration: 90 } }, result: '议会分享了银河级文明的经验。RP +35，虫群为被认可而振奋。产出 +30%（90秒）' },
      { text: '展示武力', effects: { happiness: 4, buff: { type: 'speed', mult: 1.3, duration: 70 } }, result: '以军事实力回应。使者表示尊重，虫群士气高涨。虫速 +30%（70秒）' },
    ],
  },
  {
    id: 'swarm_evolution', title: '虫群进化', weight: 4, minPhase: 2, minPop: 60, cooldown: 240,
    desc: '大量工虫同时开始了蜕皮。它们的身体正在发生根本性的改变——更大、更快、更聪明。',
    choices: [
      { text: '引导进化方向', effects: { pop: 3, buff: { type: 'speed', mult: 1.3, duration: 80 }, rp: 15 }, result: '进化完成！3只精英工虫诞生。全体速度提升。虫速 +30%（80秒）' },
      { text: '自然选择', effects: { pop: -2, happiness: 4, buff: { type: 'prod', mult: 1.6, duration: 90 } }, result: '适者生存。2只未能适应的工虫被淘汰，但存活者效率惊人。产出 +60%（90秒）' },
    ],
  },
  {
    id: 'psychic_echo', title: '灵能回响', weight: 4, minPhase: 2, minPop: 50, cooldown: 220,
    desc: '巢穴中回荡着一股强大的灵能波动。它不是来自外部——而是虫群自身积累的精神力量达到了临界点。',
    choices: [
      { text: '聚焦灵能', effects: { rp: 40, buff: { type: 'egg', mult: 0.5, duration: 85 } }, result: '灵能被聚焦为虫后的繁殖动力！RP +40，产卵 -50%（85秒）' },
      { text: '释放灵能', effects: { happiness: 10, buff: { type: 'speed', mult: 1.35, duration: 75 } }, result: '灵能释放为全体工虫注入了活力！幸福 +10，虫速 +35%（75秒）' },
    ],
  },
  {
    id: 'cosmic_spore', title: '宇宙孢子', weight: 3, minPhase: 2, minPop: 55, cooldown: 280,
    desc: '一颗微小的孢子从虚空裂隙中飘入巢穴。它开始以不可思议的速度生长，释放出金色的孢子雾。',
    choices: [
      { text: '培育宇宙菌', effects: { res: { fungus: 25 }, buff: { type: 'prod', mult: 1.7, duration: 90 } }, result: '宇宙菌与本地真菌融合，产量暴增！真菌 +25，产出 +70%（90秒）' },
      { text: '提取宇宙基因', effects: { rp: 50, res: { fungus: -10 } }, result: '从宇宙孢子中提取出了跨维度的基因片段！RP +50。' },
    ],
  },
  {
    id: 'war_council', title: '战争议会', weight: 5, minPhase: 2, minPop: 50, cooldown: 180,
    desc: '多个虫族文明同时向你发出了信号——一场关乎所有虫族命运的大战即将爆发。你必须选择立场。',
    choices: [
      { text: '组建联盟', effects: { happiness: 6, res: { organic: -10 }, buff: { type: 'speed', mult: 1.25, duration: 70 } }, result: '联盟成立！共同的敌人让虫群更加团结。虫速 +25%（70秒）' },
      { text: '独善其身', effects: { rp: 20, res: { soil: 10 } }, result: '选择中立，趁机发展。RP +20，泥土 +10。' },
      { text: '趁火打劫', effects: { res: { organic: 15, sand: 10 }, happiness: -5 }, result: '在混战中掠夺了大量资源！但虫群对这种行径有些不安。' },
    ],
  },
  {
    id: 'ascension_rite', title: '飞升仪式', weight: 2, minPhase: 2, minPop: 90, cooldown: 350,
    desc: '虫后开始执行一种古老的仪式。整个巢穴被金色的信息素光芒笼罩，所有虫族都感受到了召唤。',
    choices: [
      { text: '全力辅助', effects: { rp: 55, buff: { type: 'egg', mult: 0.4, duration: 100 }, happiness: 8 }, result: '仪式完成！虫后获得了超越凡俗的力量。RP +55，产卵 -60%（100秒）' },
      { text: '记录仪式', effects: { rp: 70, happiness: -3 }, result: '详细记录了仪式的每一个步骤。这些知识价值连城。RP +70。' },
    ],
  },
  {
    id: 'final_harvest', title: '最终丰收', weight: 5, minPhase: 2, minPop: 40, cooldown: 200,
    desc: '所有菌圃、花田和矿脉同时进入了爆发期。资源如潮水般涌来，工虫们忙得不可开交。',
    choices: [
      { text: '全面收割', effects: { res: { nectar: 15, fungus: 15, sand: 10, soil: 10 }, buff: { type: 'prod', mult: 1.5, duration: 60 } }, result: '大丰收！所有资源大幅增长。产出 +50%（60秒）' },
      { text: '战略储备', effects: { res: { nectar: 8, fungus: 8, water: 8 }, happiness: 5 }, result: '有序收割并建立战略储备。虫群对未来充满信心。' },
    ],
  },

  // ═══════════════════════════════════════════
  // 事件记忆 — 依赖 flag 的后续事件（2个）
  // ═══════════════════════════════════════════
  {
    id: 'wanderer_leader', title: '流浪虫的请求', weight: 6, minPhase: 1, cooldown: 200,
    requireFlag: ['wanderer_ally'],
    desc: '你曾接纳的流浪虫如今已是侦察队长。它请求带领一支小队去远方执行一项秘密任务。',
    choices: [
      { text: '批准任务', effects: { rp: 25, pop: -1, buff: { type: 'prod', mult: 1.5, duration: 90 } }, result: '小队带回了对虫群至关重要的情报。RP +25，产出 +50%（90秒）' },
      { text: '让它留守', effects: { happiness: 4 }, result: '流浪虫留在了巢穴，虫群因它的忠诚而安心。' },
    ],
  },
  {
    id: 'relic_echo', title: '遗物的回响', weight: 5, minPhase: 1, cooldown: 220,
    requireFlag: ['relic_studied'],
    desc: '你研究的远古遗物开始在深夜发出规律的光脉冲，仿佛在回应深空中的某种呼唤。',
    choices: [
      { text: '追踪信号源', effects: { rp: 30, happiness: -3 }, result: '信号指向银河深处。RP +30，但虫群对未知感到不安。' },
      { text: '屏蔽脉冲', effects: { happiness: 5, res: { soil: -5 } }, result: '遗物安静下来。巢穴恢复了平静。' },
    ],
  },

  // ═══════════════════════════════════════════
  // 事件链 — 后续事件（8个，chainOnly）
  // ═══════════════════════════════════════════
  {
    id: 'wanderer_return', title: '流浪虫的回报', weight: 0, minPhase: 0, cooldown: 999, chainOnly: true,
    desc: '当初接纳的流浪虫回来了——它带来了一群同伴！"你的善良在荒野中传开了，"它说，"我们都想加入。"',
    choices: [
      { text: '欢迎所有来者', effects: { pop: 3, food: -8, happiness: 6 }, result: '3只新虫加入了虫群！流浪虫成为了忠实的侦察队长。' },
      { text: '只接纳精英', effects: { pop: 1, rp: 10, happiness: 3 }, result: '筛选后留下了1只精英。流浪虫分享了旅途中的见闻。RP +10。' },
    ],
  },
  {
    id: 'mite_revenge', title: '螨虫复仇', weight: 0, minPhase: 0, cooldown: 999, chainOnly: true,
    desc: '被驱赶的螨虫带着大军回来了！它们的数量是上次的十倍，从四面八方涌向巢穴。',
    choices: [
      { text: '全面迎战', effects: { happiness: 5, res: { organic: 8 }, buff: { type: 'speed', mult: 1.3, duration: 60 } }, result: '虫群英勇抵抗，大获全胜！缴获了大量有机质。战斗热情高涨。虫速 +30%（60秒）' },
      { text: '谈判求和', effects: { food: -10, happiness: -2 }, result: '付出食物代价换来了和平。螨虫答应不再侵犯。' },
    ],
  },
  {
    id: 'larva_recovery', title: '幼虫的感恩', weight: 0, minPhase: 0, cooldown: 999, chainOnly: true,
    desc: '被治愈的幼虫们全部健康羽化了！它们比正常工虫更加强壮，对虫群充满了感恩。',
    choices: [
      { text: '编入精英队', effects: { pop: 2, buff: { type: 'prod', mult: 1.4, duration: 70 } }, result: '2只精英工虫加入！它们不知疲倦地工作。产出 +40%（70秒）' },
      { text: '让它们休息', effects: { happiness: 8, buff: { type: 'egg', mult: 0.65, duration: 60 } }, result: '充分休息后，它们的信息素感染了虫后。幸福 +8，产卵 -35%（60秒）' },
    ],
  },
  {
    id: 'mutation_spread', title: '突变扩散', weight: 0, minPhase: 1, cooldown: 999, chainOnly: true,
    desc: '之前提取的突变基因在虫群中自然扩散了！越来越多的工虫展现出金属光泽的甲壳和超凡的速度。',
    choices: [
      { text: '加速扩散', effects: { buff: { type: 'speed', mult: 1.4, duration: 100 }, res: { organic: -8 } }, result: '突变基因全面整合！全体工虫进入了超级状态。虫速 +40%（100秒）' },
      { text: '控制范围', effects: { rp: 20, happiness: 3 }, result: '精确控制突变范围，确保稳定性。研究价值巨大。RP +20。' },
    ],
  },
  {
    id: 'relic_activation', title: '遗物觉醒', weight: 0, minPhase: 1, cooldown: 999, chainOnly: true,
    desc: '远古遗物突然自行激活了！它释放出强烈的灵能脉冲，整个巢穴都被紫色的光芒笼罩。虫后发出了共鸣的嘶鸣。',
    choices: [
      { text: '接受灵能灌注', effects: { rp: 40, buff: { type: 'prod', mult: 1.6, duration: 90 }, happiness: -3 }, result: '灵能灌注改造了巢穴结构！RP +40，产出 +60%（90秒）。但一些工虫对灵能感到不适。' },
      { text: '引导能量入虫后', effects: { buff: { type: 'egg', mult: 0.4, duration: 100 }, happiness: 6 }, result: '虫后吸收了遗物能量，繁殖能力暴增！产卵 -60%（100秒）' },
    ],
  },
  {
    id: 'void_contact', title: '虚空接触', weight: 0, minPhase: 1, cooldown: 999, chainOnly: true,
    desc: '研究虚空低语后，虫群终于建立了双向通信。虚空中传来一个古老而庞大的意识："终于……有虫族……听到了……"',
    choices: [
      { text: '深入交流', effects: { rp: 55, happiness: -8, buff: { type: 'prod', mult: 1.5, duration: 100 } }, result: '虚空意识分享了亿万年的知识。RP +55，产出 +50%（100秒）。但虫群对虚空的恐惧加深了。' },
      { text: '切断连接', effects: { happiness: 8, rp: 15 }, result: '紧急切断了连接。虫群松了一口气，但保留了一部分知识。RP +15。' },
    ],
  },
  {
    id: 'queen_ascension', title: '虫后蜕变', weight: 0, minPhase: 1, cooldown: 999, chainOnly: true,
    desc: '虫后从幻象中获得了远古虫后的基因记忆。她的身体开始发光，信息素强度提升了数倍。她正在进化。',
    choices: [
      { text: '全力支持进化', effects: { food: -15, buff: { type: 'egg', mult: 0.35, duration: 120 }, happiness: 10 }, result: '虫后完成了蜕变！她的繁殖能力达到了前所未有的水平。产卵 -65%（120秒）' },
      { text: '稳定进化过程', effects: { rp: 30, buff: { type: 'prod', mult: 1.4, duration: 80 } }, result: '控制进化节奏，确保虫后安全。她的信息素辐射增强了全体效率。RP +30，产出 +40%（80秒）' },
    ],
  },
  {
    id: 'deep_discovery', title: '深渊发现', weight: 0, minPhase: 1, cooldown: 999, chainOnly: true,
    desc: '对深层矿脉的考古研究有了惊人发现——矿脉深处埋藏着一座远古虫族城市的遗迹！其中保存着完整的科技档案。',
    choices: [
      { text: '全面发掘', effects: { rp: 50, res: { sand: -10, soil: -8 }, buff: { type: 'prod', mult: 1.5, duration: 90 } }, result: '远古城市的科技档案被完整提取！RP +50，产出 +50%（90秒）' },
      { text: '保护性研究', effects: { rp: 35, happiness: 5 }, result: '小心翼翼地研究遗迹，确保不破坏任何文物。RP +35，虫群为发现历史而自豪。' },
    ],
  },
];
