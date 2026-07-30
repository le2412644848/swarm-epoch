import { ResourceKind } from '../types';
import { World } from '../World';
import { Ant } from '../Ant';

/**
 * 核心模拟系统共享的殖民状态契约（重构阶段 3）。
 * ColonyScene 实现此接口并持有状态；各系统类基于它做模拟，从而与场景解耦。
 * 注：蚂蚁渲染、事件/任务/成就仍留在场景里（依赖 Phaser/DOM）。
 */

export interface Buff { type: 'speed' | 'prod' | 'egg'; mult: number; remaining: number; }
export interface Egg { x: number; y: number; timer: number; }

export interface GameState {
  /* 核心状态 */
  res: Record<ResourceKind, number>;
  ants: Ant[];
  eggs: Egg[];
  world: World;
  techs: Set<string>;
  rp: number;
  buffs: Buff[];
  happiness: number;

  /* 累积器 */
  eggTimer: number;
  foodDrainAccum: number;
  foodEggAccum: number;
  foodPassiveAccum: number;
  fungusAccum: number;
  rpAccum: number;

  /* 速率统计 */
  resRates: Record<ResourceKind, number>;
  resNetRates: Record<ResourceKind, number>;
  resGathered: Record<ResourceKind, number>;
  resSnapshot: Record<ResourceKind, number>;
  resGatherSnapshot: Record<ResourceKind, number>;
  resRateTimer: number;
  foodEggRate: number;
  foodPassiveRate: number;

  /* 其它 */
  lastRaidTime: number;
  gameTime: number;

  /* 派生方法 */
  totalFood(): number;
  foodCapacity(): number;
  achieveBuff(type: 'speed' | 'prod' | 'egg'): number;
}
