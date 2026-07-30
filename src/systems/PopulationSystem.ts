import { ResourceKind } from '../types';
import { QUEEN_EGG_INTERVAL, QUEEN_EGG_COST, EGG_HATCH_TIME, MAX_POP, FOOD_KINDS } from '../config';
import { hasMetaUpgrade } from '../data';
import { foodDrainIncrement } from './economy';
import { GameState } from './GameState';

/** 人口系统：虫后产卵 + 被动食物消耗 */
export class PopulationSystem {
  updateQueen(gs: GameState, dt: number): void {
    gs.eggTimer -= dt;
    if (gs.eggTimer <= 0) {
      const eggBuff = gs.buffs.filter(b => b.type === 'egg').reduce((m, b) => m * b.mult, 1);
      gs.eggTimer = QUEEN_EGG_INTERVAL * (gs.techs.has('bio1') ? 0.85 : 1) * eggBuff * gs.achieveBuff('egg') * (hasMetaUpgrade('egg1') ? 0.8 : 1);
      if (gs.totalFood() >= QUEEN_EGG_COST && gs.ants.length + gs.eggs.length < MAX_POP + (gs.techs.has('bio6') ? 100 : 0)) {
        let need = QUEEN_EGG_COST;
        for (const k of ['fungus', 'nectar', 'seeds', 'organic'] as ResourceKind[]) {
          const take = Math.min(gs.res[k], need); gs.res[k] -= take; need -= take;
          if (need <= 0) break;
        }
        gs.foodEggAccum += QUEEN_EGG_COST - need;
        const q = gs.world.queenPos;
        gs.eggs.push({ x: q.x - 2 + Math.floor(Math.random() * 5), y: q.y + 1 + Math.floor(Math.random() * 2), timer: EGG_HATCH_TIME });
      }
    }
  }

  updateFoodConsumption(gs: GameState, dt: number): void {
    const pop = gs.ants.length + gs.eggs.length;
    if (pop <= 0) return;
    const eco4Mult = gs.techs.has('eco4') ? 0.8 : 1;
    gs.foodDrainAccum += foodDrainIncrement(pop, eco4Mult, dt);
    if (gs.foodDrainAccum >= 1) {
      let drain = Math.floor(gs.foodDrainAccum);
      gs.foodDrainAccum -= drain;
      const intended = drain;
      for (const k of FOOD_KINDS) {
        const take = Math.min(gs.res[k], drain);
        gs.res[k] -= take;
        drain -= take;
        if (drain <= 0) break;
      }
      gs.foodPassiveAccum += intended - drain;
    }
  }
}
