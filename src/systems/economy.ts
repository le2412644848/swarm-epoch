import { ResourceKind } from '../types';
import { FOOD_CONSUME_PER_MIN } from '../config';

/**
 * 经济速率纯逻辑（重构阶段 2）：采集/净增速率与食物消耗计算，无副作用。
 */

const ALL_RES: ResourceKind[] = ['nectar', 'leaves', 'seeds', 'soil', 'sand', 'water', 'fungus', 'organic'];

export interface RateResult {
  resRates: Record<ResourceKind, number>;
  resNetRates: Record<ResourceKind, number>;
}

/**
 * 由累计采集量与库存快照计算毛采集速率与净增速率（每秒）。
 * @param timer 采样窗口累计时长（秒）
 */
export function computeRates(
  res: Record<ResourceKind, number>,
  resGathered: Record<ResourceKind, number>,
  resSnapshot: Record<ResourceKind, number>,
  resGatherSnapshot: Record<ResourceKind, number>,
  timer: number,
): RateResult {
  const resRates = {} as Record<ResourceKind, number>;
  const resNetRates = {} as Record<ResourceKind, number>;
  for (const k of ALL_RES) {
    resRates[k] = (resGathered[k] - resGatherSnapshot[k]) / timer;
    resNetRates[k] = (res[k] - resSnapshot[k]) / timer;
  }
  return { resRates, resNetRates };
}

/** 本帧应累加的食物消耗量（未取整，由调用方累计后取整扣减） */
export function foodDrainIncrement(pop: number, eco4Mult: number, dt: number): number {
  if (pop <= 0) return 0;
  return pop * FOOD_CONSUME_PER_MIN * eco4Mult * (dt / 60);
}
