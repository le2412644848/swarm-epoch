import { ResourceKind } from './types';

/* ── 主线任务系统：三幕叙事骨架 ── */

export interface QuestDef {
  id: string;
  act: 1 | 2 | 3;
  title: string;
  /** 叙事描述（任务完成时展示） */
  desc: string;
  /** 目标提示（HUD 常驻显示） */
  objective: string;
  reward: { rp?: number; res?: Partial<Record<ResourceKind, number>> };
  /** 下一个任务 id（缺省 = 主线终点） */
  next?: string;
}

/** 用于判定任务完成的游戏状态快照 */
export interface QuestContext {
  gathered: number;       // 累计采集资源总量
  pop: number;            // 虫口（含卵）
  rooms: number;          // 巢室数量
  phase: number;
  bossesKilled: number;
  explored: boolean;      // 是否完成过至少一次探索
  crisisTriggered: boolean; // 是否触发过银河危机
}

export const QUESTS: Record<string, QuestDef> = {
  q_awaken: {
    id: 'q_awaken', act: 1, title: '苏醒',
    desc: '虫后从漫长的冬眠中苏醒，记忆残缺不全。她只记得一件事——虫群必须活下去。',
    objective: '累计采集 15 单位资源',
    reward: { rp: 10 }, next: 'q_grow',
  },
  q_grow: {
    id: 'q_grow', act: 1, title: '星星之火',
    desc: '工虫日夜劳作，巢穴渐渐有了生气。虫后从信息素中感受到了久违的希望。',
    objective: '虫口达到 10',
    reward: { rp: 15, res: { fungus: 10 } }, next: 'q_home',
  },
  q_home: {
    id: 'q_home', act: 1, title: '家园',
    desc: '一个真正的家需要的不只是隧道。建造第一间巢室，让虫群安居乐业。',
    objective: '建造 1 间巢室',
    reward: { rp: 20 }, next: 'q_surface',
  },
  q_surface: {
    id: 'q_surface', act: 2, title: '仰望地表',
    desc: '虫后的记忆碎片指向地表——那里埋藏着虫群失落的过去。派出第一支远征队吧。',
    objective: '完成 1 次探索（按 E）',
    reward: { rp: 30 }, next: 'q_boss1',
  },
  q_boss1: {
    id: 'q_boss1', act: 2, title: '初战告捷',
    desc: '地表的霸主挡在远征的路上。击败它，向整片大地宣告虫群的归来。',
    objective: '击败 1 个 Boss',
    reward: { rp: 50, res: { organic: 20 } }, next: 'q_signal',
  },
  q_signal: {
    id: 'q_signal', act: 2, title: '远古信号',
    desc: '每击败一位霸主，虫后就拾回一块记忆碎片。当两块碎片共鸣时，一个来自深空的信号被唤醒了……',
    objective: '击败 2 个 Boss',
    reward: { rp: 80 }, next: 'q_empire',
  },
  q_empire: {
    id: 'q_empire', act: 3, title: '银河纪元',
    desc: '信号解码完成——那是一份来自银河虫族议会的邀请。虫群的目光，从此投向星海。',
    objective: '进入银河纪元（5 项科技 + 虫口 60）',
    reward: { rp: 100 }, next: 'q_crisis',
  },
  q_crisis: {
    id: 'q_crisis', act: 3, title: '终焉回响',
    desc: '星海深处传来了不祥的回响。当危机降临，虫群的命运将由你的抉择书写。',
    objective: '触发 1 次银河危机（建 3 个前哨站）',
    reward: { rp: 200 },
  },
};

export const FIRST_QUEST = 'q_awaken';

export const ACT_NAMES: Record<number, string> = {
  1: '第一幕 · 苏醒', 2: '第二幕 · 远征', 3: '第三幕 · 飞升',
};

/** 判定某任务是否完成 */
export function isQuestComplete(id: string, ctx: QuestContext): boolean {
  switch (id) {
    case 'q_awaken': return ctx.gathered >= 15;
    case 'q_grow': return ctx.pop >= 10;
    case 'q_home': return ctx.rooms >= 1;
    case 'q_surface': return ctx.explored;
    case 'q_boss1': return ctx.bossesKilled >= 1;
    case 'q_signal': return ctx.bossesKilled >= 2;
    case 'q_empire': return ctx.phase >= 2;
    case 'q_crisis': return ctx.crisisTriggered;
    default: return false;
  }
}
