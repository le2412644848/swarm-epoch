import { Room, ResourceKind } from '../types';
import { ROOM_DEFS } from '../config';

/**
 * 生产/转化纯逻辑（重构阶段 2）：根据巢室配置计算每帧资源增量，不修改外部状态。
 * 转化链建筑在原料不足时停产（用工作副本顺序判定，忠实复刻原逻辑）。
 */

const ALL_RES: ResourceKind[] = ['nectar', 'leaves', 'seeds', 'soil', 'sand', 'water', 'fungus', 'organic'];

export function emptyResRecord(): Record<ResourceKind, number> {
  const r = {} as Record<ResourceKind, number>;
  for (const k of ALL_RES) r[k] = 0;
  return r;
}

/**
 * 计算一帧内所有生产/转化建筑带来的资源增量。
 * @param rooms   当前巢室列表
 * @param res     当前资源库存（用于判定转化链原料是否足够，不会被修改）
 * @param rateMult 帧速率倍率（dt/60 × 产出buff × eco6 × 成就buff）
 * @returns 各资源的增量（可正可负），由调用方加到库存上
 */
export function computeProductionDeltas(
  rooms: Room[],
  res: Record<ResourceKind, number>,
  rateMult: number,
): Record<ResourceKind, number> {
  const work = { ...res };
  const delta = emptyResRecord();
  for (const room of rooms) {
    const prod = ROOM_DEFS[room.type].prod;
    if (!prod) continue;
    if (prod.input) {
      let ok = true;
      for (const [k, v] of Object.entries(prod.input))
        if (work[k as ResourceKind] < (v ?? 0) * rateMult) { ok = false; break; }
      if (!ok) continue; // 原料不足，本帧停产
      for (const [k, v] of Object.entries(prod.input)) {
        work[k as ResourceKind] -= (v ?? 0) * rateMult;
        delta[k as ResourceKind] -= (v ?? 0) * rateMult;
      }
    }
    if (prod.output)
      for (const [k, v] of Object.entries(prod.output)) {
        work[k as ResourceKind] += (v ?? 0) * rateMult;
        delta[k as ResourceKind] += (v ?? 0) * rateMult;
      }
  }
  return delta;
}
