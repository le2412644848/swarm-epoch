import { HAPPINESS, FOOD_CONSUME_PER_MIN } from '../config';
import { GameState } from './GameState';

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** 幸福度系统 */
export class HappinessSystem {
  update(gs: GameState, _dt: number): void {
    const pop = gs.ants.length + gs.eggs.length;
    const cap = gs.foodCapacity();
    let h = HAPPINESS.base + (gs.techs.has('eco4') ? 15 : 0);
    // 食物因子：可撑天数 = 存量 / 每日消耗
    const dailyDrain = pop * FOOD_CONSUME_PER_MIN * 60 * (gs.techs.has('eco4') ? 0.8 : 1);
    const daysOfFood = dailyDrain > 0 ? gs.totalFood() / dailyDrain : 99;
    // >=2天满加成, 1~2天线性, <1天惩罚
    const foodFactor = clamp(daysOfFood - 1, -1, 1);
    h += foodFactor * HAPPINESS.foodWeight;
    h += clamp((pop > 0 ? cap / pop : 2) - 1, 0, 1) * HAPPINESS.spaceWeight;
    if (gs.gameTime - gs.lastRaidTime > 60) h += HAPPINESS.safetyWeight;
    if (pop > cap * 0.8) h -= HAPPINESS.crowdingPenalty;
    const minH = gs.techs.has('eco6') ? 80 : HAPPINESS.min;
    gs.happiness = clamp(Math.round(h), minH, HAPPINESS.max);
  }
}
