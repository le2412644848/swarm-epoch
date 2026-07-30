import { FactionState } from '../types';

/**
 * 胜利判定纯逻辑（重构阶段 2）：只接收数据、返回触发的胜利定义，无副作用。
 */

export interface VictoryDef { type: string; desc: string; }

export const VICTORIES: Record<'tech' | 'diplomatic' | 'military' | 'economic' | 'crisis', VictoryDef> = {
  tech: { type: '科技胜利', desc: '虫群掌握了银河最尖端的科技，意识升维，超越了物质的束缚。' },
  diplomatic: { type: '外交胜利', desc: '虫群以智慧与诚意团结了所有种族，建立起前所未有的银河联邦。' },
  military: { type: '军事胜利', desc: '虫群的铁蹄踏遍银河，所有抵抗者都已臣服，宇宙在虫群阴影下颤抖。' },
  economic: { type: '经济胜利', desc: '虫群的殖民网络遍布星河，无尽的资源汇聚成不可撼动的经济霸权。' },
  crisis: { type: '危机胜利', desc: '虫群化解了银河危机，在毁灭的边缘开辟了崭新的纪元。' },
};

const T6_TECHS = ['bio6', 'eng6', 'mil6', 'eco6', 'psi6'];
export const MILITARY_CONQUEST_GOAL = 6;
export const ECONOMIC_COLONY_GOAL = 4;

export interface VictoryCtx {
  techs: Set<string>;
  factionStates: Record<string, FactionState> | null;
  factionIds: string[];
  conquestCount: number;
  colonyCount: number;
  crisisVictory: boolean;
}

/** 按优先级返回首个达成的胜利，未达成返回 null */
export function checkVictory(ctx: VictoryCtx): VictoryDef | null {
  if (T6_TECHS.every(t => ctx.techs.has(t))) return VICTORIES.tech;
  if (ctx.factionStates && ctx.factionIds.length > 0 &&
    ctx.factionIds.every(id => ctx.factionStates![id]?.treaties.includes('alliance'))) return VICTORIES.diplomatic;
  if (ctx.conquestCount >= MILITARY_CONQUEST_GOAL) return VICTORIES.military;
  if (ctx.colonyCount >= ECONOMIC_COLONY_GOAL) return VICTORIES.economic;
  if (ctx.crisisVictory) return VICTORIES.crisis;
  return null;
}
