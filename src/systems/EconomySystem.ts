import { ResourceKind, RoomType } from '../types';
import { computeProductionDeltas } from './production';
import { computeRates } from './economy';
import { GameState } from './GameState';

const ALL_RES: ResourceKind[] = ['nectar', 'leaves', 'seeds', 'soil', 'sand', 'water', 'fungus', 'organic'];

/** 经济系统：菌圃、资源生产/转化、研究点、速率统计 */
export class EconomySystem {
  updateFungusGardens(gs: GameState, dt: number): void {
    const n = gs.world.countRooms(RoomType.FungusGarden);
    if (n > 0) {
      const prodBuff = gs.buffs.filter(b => b.type === 'prod').reduce((m, b) => m * b.mult, 1);
      const eco1Mult = gs.techs.has('eco1') ? 1.5 : 1;
      const eng2Mult = gs.techs.has('eng2') ? 1.25 : 1;
      const eco6Mult = gs.techs.has('eco6') ? 2 : 1;
      gs.fungusAccum += n * 2 * prodBuff * eco1Mult * eng2Mult * eco6Mult * gs.achieveBuff('prod') * (dt / 60);
      if (gs.fungusAccum >= 1) { const a = Math.floor(gs.fungusAccum); gs.res.fungus += a; gs.fungusAccum -= a; }
    }
  }

  updateProduction(gs: GameState, dt: number): void {
    const prodBuff = gs.buffs.filter(b => b.type === 'prod').reduce((m, b) => m * b.mult, 1);
    const eco6Mult = gs.techs.has('eco6') ? 2 : 1;
    const rate = (dt / 60) * prodBuff * eco6Mult * gs.achieveBuff('prod');
    const deltas = computeProductionDeltas(gs.world.rooms, gs.res, rate);
    for (const k of Object.keys(deltas) as ResourceKind[]) gs.res[k] += deltas[k];
  }

  updateResearch(gs: GameState, dt: number): void {
    const workshops = gs.world.countRooms(RoomType.Workshop);
    const labs = gs.world.countRooms(RoomType.Lab);
    if (workshops > 0 || labs > 0) {
      const prodBuff = gs.buffs.filter(b => b.type === 'prod').reduce((m, b) => m * b.mult, 1);
      const eng2Mult = gs.techs.has('eng2') ? 1.25 : 1;
      const eco6Mult = gs.techs.has('eco6') ? 2 : 1;
      const rate = (workshops * 8 + labs * 15) * eng2Mult * eco6Mult;
      gs.rpAccum += rate * prodBuff * gs.achieveBuff('prod') * (dt / 60);
      if (gs.rpAccum >= 1) { const a = Math.floor(gs.rpAccum); gs.rp += a; gs.rpAccum -= a; }
    }
  }

  updateResRates(gs: GameState, dt: number): void {
    gs.resRateTimer += dt;
    if (gs.resRateTimer < 10) return; // 每10秒采样
    const rates = computeRates(gs.res, gs.resGathered, gs.resSnapshot, gs.resGatherSnapshot, gs.resRateTimer);
    gs.resRates = rates.resRates;
    gs.resNetRates = rates.resNetRates;
    for (const k of ALL_RES) {
      gs.resGatherSnapshot[k] = gs.resGathered[k];
      gs.resSnapshot[k] = gs.res[k];
    }
    gs.foodEggRate = gs.foodEggAccum / gs.resRateTimer * 60;
    gs.foodPassiveRate = gs.foodPassiveAccum / gs.resRateTimer * 60;
    gs.foodEggAccum = 0;
    gs.foodPassiveAccum = 0;
    gs.resRateTimer = 0;
  }
}
