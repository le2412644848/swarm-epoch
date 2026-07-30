import Phaser from 'phaser';
import {
  MapSector, ResourceKind, Biome, FactionState, Treaty, DiplomacyAction,
  Army, Colony, TradeRoute, CrisisState, CrisisDef,
} from '../types';
import {
  MAP_W, MAP_H, MAP_BIOMES, BIOME_MAP_COLORS, BIOME_RES,
  OUTPOSTS, FACTIONS, FACTION_TERRITORIES,
  TREATY_NAMES, DIPLOMACY_ACTIONS, FIRST_CONTACT,
  ARMY_COST, ARMY_POP_COST, ARMY_BASE_HP, ARMY_BASE_STR, ARMY_MOVE_CD,
  FACTION_DEFENSE, COLONY_NAMES, COLONY_COST, COLONY_UPGRADE_COST,
  COLONY_BASE_PROD, COLONY_BASE_POP,
  CRISIS_DEFS, CRISIS_TRIGGER_OUTPOSTS, CRISIS_TRIGGER_PHASE,
} from '../data';
import { RESOURCE_NAMES } from '../config';
import { TEX } from '../assets';

/** 战略地图每个群落格的 representative 像素图标帧（creatures.png） */
const BIOME_ICON: Record<Biome, number> = {
  grassland: 140, // 蜜蜂
  forest: 120,    // 蜘蛛
  desert: 141,    // 蝎/甲虫
  swamp: 147,     // 蛙
  tundra: 24,     // 狼
  volcano: 38,    // 恶魔
  void: 100,      // 虚空
};

/* ── 持久化状态（跨场景保持） ── */
let mapSectors: MapSector[] | null = null;
let outpostAccum: Record<ResourceKind, number> = {
  nectar: 0, leaves: 0, seeds: 0, soil: 0, sand: 0, water: 0, fungus: 0, organic: 0,
};
let factionStates: Record<string, FactionState> | null = null;
let armies: Army[] = [];
let nextArmyId = 1;
let colonies: Colony[] = [];
let nextColonyId = 1;
let tradeRoutes: TradeRoute[] = [];
let crisisState: CrisisState = { active: false, type: 'void', stage: 0, stageTimer: 0, resolved: false, victory: false, choices: [] };
let crisisCheckAccum = 0;
/** 征服的敌方领地数（军事胜利条件） */
let conquestCount = 0;
/** 传给 ColonyScene 的虫口增量（殖民地/战争） */
let popDelta = 0;

function initMap(): MapSector[] {
  const sectors: MapSector[] = [];
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const biome = MAP_BIOMES[y * MAP_W + x];
      sectors.push({ x, y, biome, explored: false, outpost: 0, resKind: BIOME_RES[biome], scoutProgress: 0 });
    }
  }
  const cx = 5, cy = 4;
  for (const s of sectors) {
    if (Math.abs(s.x - cx) <= 1 && Math.abs(s.y - cy) <= 1) s.explored = true;
  }
  for (const f of FACTIONS) {
    const terrs = FACTION_TERRITORIES[f.id];
    if (!terrs) continue;
    for (const t of terrs) {
      const s = sectors[t.y * MAP_W + t.x];
      if (s) s.faction = f.id;
    }
  }
  return sectors;
}

function initFactionStates(): Record<string, FactionState> {
  const states: Record<string, FactionState> = {};
  for (const f of FACTIONS) {
    states[f.id] = { relation: f.relation, contacted: false, treaties: [], tradeAccum: 0 };
  }
  return states;
}

function getSector(x: number, y: number): MapSector | null {
  if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) return null;
  return mapSectors![y * MAP_W + x];
}

function hasTradeTreaty(): boolean {
  if (!factionStates) return false;
  return Object.values(factionStates).some(s => s.treaties.includes('trade'));
}

function atWarWith(): string[] {
  if (!factionStates) return [];
  return Object.entries(factionStates).filter(([, s]) => s.treaties.includes('war')).map(([id]) => id);
}

function emptyRes(): Record<ResourceKind, number> {
  return { nectar: 0, leaves: 0, seeds: 0, soil: 0, sand: 0, water: 0, fungus: 0, organic: 0 };
}

function canAfford(res: Record<ResourceKind, number>, cost: Partial<Record<ResourceKind, number>>): boolean {
  for (const [k, v] of Object.entries(cost)) { if ((res[k as ResourceKind] ?? 0) < (v ?? 0)) return false; }
  return true;
}

function payCost(res: Record<ResourceKind, number>, cost: Partial<Record<ResourceKind, number>>): void {
  for (const [k, v] of Object.entries(cost)) { res[k as ResourceKind] -= v ?? 0; }
}

function costStr(cost: Partial<Record<ResourceKind, number>>): string {
  return Object.entries(cost).map(([k, v]) => `${RESOURCE_NAMES[k as ResourceKind]}${v}`).join(' ');
}

/** 战略地图场景 */
export class StrategyScene extends Phaser.Scene {
  private gfx!: Phaser.GameObjects.Graphics;
  private mapIcons: Phaser.GameObjects.Sprite[] = [];
  private uiLayer!: HTMLElement;
  private elInfo!: HTMLElement;
  private elDetail!: HTMLElement;
  private elHint!: HTMLElement;
  private gameTime = 0;
  private prodAccum = 0;
  private res: Record<ResourceKind, number> | null = null;
  private antCount = 0;
  private selectedX = -1;
  private selectedY = -1;
  private diplomacyTarget: string | null = null;
  private elDiplomacy: HTMLElement | null = null;
  private elContact: HTMLElement | null = null;
  /** 选中的军团 */
  private selectedArmy: number | null = null;
  /** 危机弹窗 */
  private elCrisis: HTMLElement | null = null;
  private crisisPopupActive = false;
  /* 殖民地管理面板 */
  private showColonies = false;
  private elColonies!: HTMLElement;

  private _onKeyDown = (ev: KeyboardEvent) => {
    if (ev.code === 'Escape') {
      if (this.crisisPopupActive) return; // 危机弹窗不可跳过
      if (this.diplomacyTarget) { this.closeDiplomacy(); return; }
      if (this.elContact) { this.elContact.remove(); this.elContact = null; return; }
      if (this.selectedArmy !== null) { this.selectedArmy = null; return; }
      this.returnToColony();
    }
    if (ev.code === 'KeyM') this.returnToColony();
    if (ev.code === 'KeyC') this.showColonies = !this.showColonies;
  };

  constructor() { super({ key: 'StrategyScene' }); }

  init(data: { res: Record<ResourceKind, number>; antCount: number }): void {
    this.res = data.res;
    this.antCount = data.antCount;
    if (!mapSectors) mapSectors = initMap();
    if (!factionStates) factionStates = initFactionStates();
  }

  preload(): void {
    if (!this.textures.exists(TEX.creatures))
      this.load.spritesheet(TEX.creatures, 'assets/creatures.png', { frameWidth: 16, frameHeight: 16 });
  }

  create(): void {
    try {
      this.gfx = this.add.graphics().setDepth(1);
      window.addEventListener('keydown', this._onKeyDown);
      this.uiLayer = document.getElementById('ui-layer')!;
      this.uiLayer.innerHTML = '';
      const F = '"Microsoft YaHei","PingFang SC",sans-serif';
      const mk = (css: string): HTMLElement => {
        const d = document.createElement('div');
        d.style.cssText = `position:absolute;pointer-events:none;font-family:${F};white-space:pre;${css}`;
        this.uiLayer.appendChild(d);
        return d;
      };
      const title = mk('left:50%;top:12px;transform:translateX(-50%);font-size:16px;color:#e8e0d0;letter-spacing:6px;');
      title.textContent = '战 略 地 图';
      this.elInfo = mk('left:12px;top:12px;font-size:11px;color:#c8c0b0;background:rgba(18,16,26,0.88);border:1px solid rgba(58,53,80,0.6);border-radius:6px;padding:10px 14px;line-height:1.7;');
      this.elInfo.style.pointerEvents = 'auto';
      this.elDetail = mk('right:12px;top:12px;font-size:11px;color:#c8c0b0;background:rgba(18,16,26,0.88);border:1px solid rgba(58,53,80,0.6);border-radius:6px;padding:10px 14px;line-height:1.7;min-width:180px;display:none;');
      this.elDetail.style.pointerEvents = 'auto';
      this.elHint = mk('left:50%;bottom:12px;transform:translateX(-50%);font-size:14px;color:#e0d8c8;background:rgba(18,16,26,0.9);border:1px solid rgba(90,80,112,0.6);padding:7px 18px;border-radius:6px;max-width:80%;text-align:center;');
      this.elHint.textContent = '点击邻格侦察 · 点击领地外交 · 点击军团移动 · C 殖民地 · ESC/M 返回';
      this.elColonies = mk('left:50%;top:50%;transform:translate(-50%,-50%);width:420px;max-height:70vh;overflow-y:auto;display:none;background:rgba(16,14,24,0.97);border:1px solid #5a5070;border-radius:8px;padding:18px 22px;z-index:40;line-height:1.6;');
      this.elColonies.style.pointerEvents = 'auto';
      this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.onClick(p));
      this.events.once('shutdown', () => {
        window.removeEventListener('keydown', this._onKeyDown);
        for (const sp of this.mapIcons) sp.destroy();
        this.mapIcons = [];
        this.uiLayer.innerHTML = '';
      });
    } catch (e) {
      const d = document.getElementById('dbg');
      if (d) { d.textContent = 'STRATEGY CREATE ERROR: ' + e; d.style.color = '#f44'; }
    }
  }

  update(_t: number, delta: number): void {
    const dt = delta / 1000;
    this.gameTime += dt;

    // 侦察
    for (const s of mapSectors!) {
      if (s.scoutProgress > 0 && s.scoutProgress < 1) {
        s.scoutProgress += dt / 8;
        if (s.scoutProgress >= 1) { s.scoutProgress = 0; s.explored = true; if (s.faction) this.tryFirstContact(s.faction); }
      }
    }

    // 军团冷却
    for (const a of armies) { if (a.moveCooldown > 0) a.moveCooldown -= dt; }
    // 阵营AI军团（每60s在领地生成巡逻军）
    this.factionArmyAI(dt);

    // 前哨站 + 殖民地产出（每分钟）
    this.prodAccum += dt;
    if (this.prodAccum >= 60) {
      this.prodAccum -= 60;
      const tradeMult = hasTradeTreaty() ? 1.4 : 1;
      for (const s of mapSectors!) {
        if (s.outpost > 0 && s.explored) {
          const def = OUTPOSTS[s.outpost - 1];
          outpostAccum[s.resKind] += Math.floor(def.yield * tradeMult);
        }
      }
      // 殖民地产出
      for (const c of colonies) {
        const prod = c.prodRate * c.level;
        const kind = getSector(c.x, c.y)?.resKind ?? 'soil';
        outpostAccum[kind] += Math.floor(prod * tradeMult);
        c.antCount += Math.floor(COLONY_BASE_POP * 0.1 * c.level); // 殖民地虫口增长
      }
      // 贸易赠礼
      if (factionStates) {
        for (const [, st] of Object.entries(factionStates)) {
          if (st.treaties.includes('trade')) {
            const kinds: ResourceKind[] = ['nectar', 'leaves', 'seeds', 'fungus'];
            outpostAccum[kinds[Math.floor(Math.random() * kinds.length)]] += 2;
          }
        }
      }
    }

    // 危机检测
    this.updateCrisis(dt);

    this.render();
    this.updateUI();
  }

  /* ══════════ 渲染 ══════════ */

  private render(): void {
    const g = this.gfx;
    g.clear();
    const w = this.scale.width, h = this.scale.height;
    const cellW = Math.min(80, (w - 40) / MAP_W);
    const cellH = Math.min(64, (h - 100) / MAP_H);
    const ox = (w - cellW * MAP_W) / 2;
    const oy = (h - cellH * MAP_H) / 2 + 16;

    // 群落像素图标（建在标记层之下， lazily 创建）
    if (this.mapIcons.length === 0 && mapSectors) {
      for (const s of mapSectors) {
        const sp = this.add.sprite(0, 0, TEX.creatures, BIOME_ICON[s.biome]);
        sp.setDepth(0).setAlpha(0.4).setVisible(false);
        this.mapIcons.push(sp);
      }
    }
    for (let i = 0; i < (mapSectors?.length ?? 0); i++) {
      const s = mapSectors![i];
      const sp = this.mapIcons[i];
      if (!sp) continue;
      const scouting = s.scoutProgress > 0 && s.scoutProgress < 1;
      if (!s.explored && !scouting) { sp.setVisible(false); continue; }
      const sc = Math.min(cellW, cellH) / 16 * 0.72;
      sp.setVisible(true).setScale(sc);
      sp.setPosition(ox + s.x * cellW + cellW / 2, oy + s.y * cellH + cellH / 2);
      sp.setAlpha(s.explored ? 0.4 : 0.2);
    }

    for (const s of mapSectors!) {
      const px = ox + s.x * cellW, py = oy + s.y * cellH;
      const scouting = s.scoutProgress > 0 && s.scoutProgress < 1;

      if (!s.explored && !scouting) {
        g.fillStyle(0x0a0a14, 0.95);
        g.fillRect(px + 1, py + 1, cellW - 2, cellH - 2);
        if (this.adjacentToExplored(s.x, s.y)) {
          g.fillStyle(0x3a3a4a, 0.6);
          g.fillRect(px + 1, py + 1, cellW - 2, cellH - 2);
          g.fillStyle(0x808098, 0.7);
          g.fillCircle(px + cellW / 2, py + cellH / 2, 3);
        }
        continue;
      }

      const bc = BIOME_MAP_COLORS[s.biome];
      const alpha = scouting ? 0.3 + s.scoutProgress * 0.5 : 0.5;
      g.fillStyle(bc, alpha);
      g.fillRect(px + 1, py + 1, cellW - 2, cellH - 2);
      g.lineStyle(1, 0x2a2a3a, 0.5);
      g.strokeRect(px + 1, py + 1, cellW - 2, cellH - 2);

      // 巢穴
      if (s.x === 5 && s.y === 4) {
        g.fillStyle(0xf0c040, 0.9);
        g.fillCircle(px + cellW / 2, py + cellH / 2, 6);
        g.lineStyle(1.5, 0xf0c040, 0.4);
        g.strokeCircle(px + cellW / 2, py + cellH / 2, 10 + Math.sin(this.gameTime * 2) * 2);
      }

      // 前哨站
      if (s.outpost > 0) {
        const cx = px + cellW / 2, cy = py + cellH / 2;
        const sz = 4 + s.outpost * 2;
        g.fillStyle(0xe0d0a0, 0.9);
        g.fillTriangle(cx, cy - sz, cx - sz, cy + sz * 0.6, cx + sz, cy + sz * 0.6);
      }

      // 殖民地标记
      const col = colonies.find(c => c.x === s.x && c.y === s.y);
      if (col) {
        const cx = px + cellW / 2, cy = py + cellH / 2;
        g.fillStyle(0xf0c040, 0.9);
        g.fillCircle(cx, cy, 5);
        g.lineStyle(1.5, 0xf0e080, 0.7);
        g.strokeCircle(cx, cy, 8);
        // 等级点
        for (let i = 0; i < col.level; i++) {
          g.fillStyle(0xf0e080, 0.9);
          g.fillCircle(cx - 4 + i * 4, cy + 11, 1.5);
        }
      }

      // 阵营领地
      if (s.faction && s.explored) {
        const f = FACTIONS.find(f => f.id === s.faction);
        if (f) {
          const cx = px + cellW / 2, cy = py + cellH / 2;
          const fs = factionStates?.[s.faction];
          const isWar = fs?.treaties.includes('war');
          g.lineStyle(2, isWar ? 0xff3030 : f.color, isWar ? 0.5 + Math.sin(this.gameTime * 4) * 0.3 : 0.6);
          g.strokeRect(px + 3, py + 3, cellW - 6, cellH - 6);
          g.fillStyle(f.color, 0.12);
          g.fillRect(px + 3, py + 3, cellW - 6, cellH - 6);
          this.drawFactionIcon(g, s.faction, f.color, cx, cy);
        }
      }

      // 侦察进度
      if (scouting) {
        g.fillStyle(0x000000, 0.5);
        g.fillRect(px + 4, py + cellH - 8, cellW - 8, 4);
        g.fillStyle(0x60c0f0, 0.9);
        g.fillRect(px + 4, py + cellH - 8, (cellW - 8) * s.scoutProgress, 4);
      }

      // 选中高亮
      if (s.x === this.selectedX && s.y === this.selectedY) {
        g.lineStyle(2, 0xf0c040, 0.9);
        g.strokeRect(px + 1, py + 1, cellW - 2, cellH - 2);
      }
    }

    // 军团渲染
    for (const a of armies) {
      const px = ox + a.x * cellW + cellW / 2;
      const py = oy + a.y * cellH + cellH / 2;
      const isPlayer = a.owner === 'player';
      const color = isPlayer ? 0xf0c040 : (FACTIONS.find(f => f.id === a.owner)?.color ?? 0x808080);
      const selected = this.selectedArmy === a.id;
      // 军旗：三角旗+杆
      g.lineStyle(1.5, color, 0.9);
      g.lineBetween(px, py + 6, px, py - 6);
      g.fillStyle(color, selected ? 1 : 0.8);
      g.fillTriangle(px, py - 6, px + 7, py - 3, px, py);
      // HP 条
      if (a.hp < a.maxHp) {
        g.fillStyle(0x000000, 0.5);
        g.fillRect(px - 6, py + 8, 12, 2);
        g.fillStyle(0x40c040, 0.9);
        g.fillRect(px - 6, py + 8, 12 * (a.hp / a.maxHp), 2);
      }
      if (selected) {
        g.lineStyle(1, 0xf0c040, 0.5 + Math.sin(this.gameTime * 5) * 0.3);
        g.strokeCircle(px, py, 10);
      }
    }

    // 危机视觉：边缘紫色脉冲
    if (crisisState.active && !crisisState.resolved) {
      const cdef = CRISIS_DEFS.find(c => c.type === crisisState.type);
      if (cdef) {
        const pulse = 0.1 + Math.sin(this.gameTime * 3) * 0.06;
        g.lineStyle(3, cdef.color, pulse);
        g.strokeRect(2, 2, w - 4, h - 4);
      }
    }
  }

  private drawFactionIcon(g: Phaser.GameObjects.Graphics, id: string, color: number, cx: number, cy: number): void {
    g.fillStyle(color, 0.85);
    g.lineStyle(1.5, color, 0.9);
    switch (id) {
      case 'ironclad':
        g.fillEllipse(cx, cy, 12, 8);
        g.lineStyle(1, 0x000000, 0.4);
        g.lineBetween(cx, cy - 4, cx, cy + 4);
        break;
      case 'silkweb':
        g.fillCircle(cx, cy, 4);
        for (let li = 0; li < 4; li++) {
          const ang = (li / 4) * Math.PI - Math.PI * 0.4;
          g.lineBetween(cx - 3, cy, cx - 3 - Math.cos(ang) * 7, cy - Math.sin(ang) * 7);
          g.lineBetween(cx + 3, cy, cx + 3 + Math.cos(ang) * 7, cy - Math.sin(ang) * 7);
        }
        break;
      case 'sporeclad':
        g.fillRect(cx - 1.5, cy, 3, 6);
        g.fillEllipse(cx, cy, 12, 6);
        break;
      case 'voidcult':
        g.fillTriangle(cx, cy - 2, cx - 8, cy + 5, cx - 1, cy + 3);
        g.fillTriangle(cx, cy - 2, cx + 8, cy + 5, cx + 1, cy + 3);
        break;
    }
  }

  private adjacentToExplored(x: number, y: number): boolean {
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const s = getSector(x + dx, y + dy);
      if (s && s.explored) return true;
    }
    return false;
  }

  /* ══════════ 交互 ══════════ */

  private onClick(p: Phaser.Input.Pointer): void {
    if (this.diplomacyTarget || this.elContact || this.crisisPopupActive) return;
    const w = this.scale.width, h = this.scale.height;
    const cellW = Math.min(80, (w - 40) / MAP_W);
    const cellH = Math.min(64, (h - 100) / MAP_H);
    const ox = (w - cellW * MAP_W) / 2;
    const oy = (h - cellH * MAP_H) / 2 + 16;
    const tx = Math.floor((p.x - ox) / cellW);
    const ty = Math.floor((p.y - oy) / cellH);

    // 先检查是否点击了军团
    const clickedArmy = armies.find(a => a.x === tx && a.y === ty && a.owner === 'player');
    if (clickedArmy) {
      this.selectedArmy = this.selectedArmy === clickedArmy.id ? null : clickedArmy.id;
      this.selectedX = tx; this.selectedY = ty;
      return;
    }

    // 选中军团时 → 移动
    if (this.selectedArmy !== null) {
      const army = armies.find(a => a.id === this.selectedArmy);
      if (army) {
        const dx = Math.abs(tx - army.x), dy = Math.abs(ty - army.y);
        if (dx + dy === 1) { this.moveArmy(army, tx, ty); return; }
      }
      this.selectedArmy = null;
    }

    const s = getSector(tx, ty);
    if (!s) return;
    this.selectedX = tx; this.selectedY = ty;

    const scouting = s.scoutProgress > 0 && s.scoutProgress < 1;
    if (!s.explored && !scouting && this.adjacentToExplored(tx, ty)) {
      s.scoutProgress = 0.01;
    } else if (s.explored && s.faction) {
      this.openDiplomacy(s.faction);
    } else if (s.explored && !(s.x === 5 && s.y === 4)) {
      // 殖民地检查
      const col = colonies.find(c => c.x === tx && c.y === ty);
      if (col) { this.elHint.textContent = `${col.name} Lv${col.level} · 虫口${col.antCount} · 产出${col.prodRate * col.level}/分`; return; }
      const before = s.outpost;
      if (this.buildOutpost(tx, ty)) {
        this.elHint.textContent = before === 0 ? `建成 ${OUTPOSTS[s.outpost - 1].name}！` : `升级为 ${OUTPOSTS[s.outpost - 1].name}！`;
      } else if (s.outpost < 3) {
        this.elHint.textContent = '资源不足';
      }
    }
  }

  /* ══════════ 军团系统 ══════════ */

  createArmy(): boolean {
    if (!this.res) return false;
    if (!canAfford(this.res, ARMY_COST)) { this.elHint.textContent = `资源不足：需 ${costStr(ARMY_COST)}`; return false; }
    if (this.antCount < ARMY_POP_COST) { this.elHint.textContent = `虫口不足：需 ${ARMY_POP_COST}（当前 ${this.antCount}）`; return false; }
    payCost(this.res, ARMY_COST);
    this.antCount -= ARMY_POP_COST;
    popDelta -= ARMY_POP_COST;
    const army: Army = {
      id: nextArmyId++, owner: 'player', x: 5, y: 4,
      strength: ARMY_BASE_STR, hp: ARMY_BASE_HP, maxHp: ARMY_BASE_HP, moveCooldown: 0,
    };
    armies.push(army);
    this.elHint.textContent = `组建军团！(${costStr(ARMY_COST)} + ${ARMY_POP_COST}虫口)`;
    return true;
  }

  private moveArmy(army: Army, tx: number, ty: number): void {
    if (army.moveCooldown > 0) { this.elHint.textContent = `移动冷却 ${Math.ceil(army.moveCooldown)}s`; return; }
    const s = getSector(tx, ty);
    if (!s || !s.explored) { this.elHint.textContent = '目标未探索'; return; }

    // 敌方领地 → 战斗
    if (s.faction && s.faction !== 'player') {
      this.resolveBattle(army, s.faction, tx, ty);
      return;
    }

    army.x = tx; army.y = ty;
    army.moveCooldown = ARMY_MOVE_CD;
    this.selectedArmy = null;
  }

  private resolveBattle(army: Army, factionId: string, tx: number, ty: number): void {
    const fdef = FACTIONS.find(f => f.id === factionId);
    const fs = factionStates?.[factionId];
    const defStr = FACTION_DEFENSE[factionId] ?? 20;
    const atkRoll = army.strength * (0.8 + Math.random() * 0.4);
    const defRoll = defStr * (0.8 + Math.random() * 0.4);

    if (atkRoll > defRoll) {
      // 胜利
      const dmg = Math.floor(army.maxHp * (0.2 + Math.random() * 0.3));
      army.hp = Math.max(1, army.hp - dmg);
      army.x = tx; army.y = ty;
      army.moveCooldown = ARMY_MOVE_CD;
      // 夺取领地
      const s = getSector(tx, ty)!;
      if (s.faction) conquestCount++;
      s.faction = undefined;
      if (fs) { fs.relation = Math.max(-100, fs.relation - 20); fs.treaties = fs.treaties.filter(t => t !== 'nap' && t !== 'trade' && t !== 'alliance'); }
      // 战利品
      const loot: ResourceKind[] = ['soil', 'sand', 'organic'];
      const kind = loot[Math.floor(Math.random() * loot.length)];
      const amount = 10 + Math.floor(Math.random() * 15);
      outpostAccum[kind] += amount;
      this.elHint.textContent = `胜利！占领${fdef?.name}领地，缴获${RESOURCE_NAMES[kind]}×${amount}（损HP${dmg}）`;
    } else {
      // 失败
      const dmg = Math.floor(army.maxHp * (0.4 + Math.random() * 0.3));
      army.hp -= dmg;
      if (army.hp <= 0) {
        armies = armies.filter(a => a.id !== army.id);
        this.selectedArmy = null;
        this.elHint.textContent = `军团被${fdef?.name}歼灭！`;
      } else {
        this.elHint.textContent = `进攻失败！军团受损HP${dmg}，撤退`;
      }
      if (fs) fs.relation = Math.max(-100, fs.relation - 10);
    }
  }

  private factionArmyAIAccum = 0;
  private factionArmyAI(dt: number): void {
    this.factionArmyAIAccum += dt;
    if (this.factionArmyAIAccum < 60) return;
    this.factionArmyAIAccum = 0;
    // 每个交战中/敌对阵营有30%概率生成巡逻军
    if (!factionStates) return;
    for (const [fid, fs] of Object.entries(factionStates)) {
      if (fs.relation >= 0 && !fs.treaties.includes('war')) continue;
      if (Math.random() > 0.3) continue;
      const terrs = FACTION_TERRITORIES[fid];
      if (!terrs || terrs.length === 0) continue;
      const t = terrs[Math.floor(Math.random() * terrs.length)];
      // 限制每阵营最多2个军团
      const count = armies.filter(a => a.owner === fid).length;
      if (count >= 2) continue;
      armies.push({
        id: nextArmyId++, owner: fid, x: t.x, y: t.y,
        strength: (FACTION_DEFENSE[fid] ?? 20) * 0.6,
        hp: 60, maxHp: 60, moveCooldown: 0,
      });
    }
    // AI军团随机移动
    for (const a of armies) {
      if (a.owner === 'player') continue;
      const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
      const [dx, dy] = dirs[Math.floor(Math.random() * dirs.length)];
      const nx = a.x + dx, ny = a.y + dy;
      const s = getSector(nx, ny);
      if (s && s.explored && !s.faction && !(nx === 5 && ny === 4)) { a.x = nx; a.y = ny; }
    }
  }

  /* ══════════ 殖民地系统 ══════════ */

  foundColony(x: number, y: number): boolean {
    if (!this.res) return false;
    const s = getSector(x, y);
    if (!s || s.outpost < 3 || s.faction) return false;
    if (colonies.find(c => c.x === x && c.y === y)) return false;
    if (!canAfford(this.res, COLONY_COST)) return false;
    payCost(this.res, COLONY_COST);
    const name = COLONY_NAMES[colonies.length % COLONY_NAMES.length];
    const col: Colony = {
      id: nextColonyId++, name, x, y, level: 1,
      res: emptyRes(), antCount: COLONY_BASE_POP,
      prodRate: COLONY_BASE_PROD,
    };
    colonies.push(col);
    s.outpost = 0; // 前哨站升级为殖民地
    // 自动建立贸易路线
    tradeRoutes.push({ fromId: -1, toId: col.id, resource: s.resKind, amount: 2 });
    this.elHint.textContent = `${name}建立！贸易路线已开通`;
    return true;
  }

  upgradeColony(col: Colony): boolean {
    if (!this.res || col.level >= 3) return false;
    const cost = COLONY_UPGRADE_COST[col.level];
    if (!canAfford(this.res, cost)) return false;
    payCost(this.res, cost);
    col.level++;
    this.elHint.textContent = `${col.name}升级为Lv${col.level}！`;
    return true;
  }

  /* ══════════ 银河危机 ══════════ */

  private updateCrisis(dt: number): void {
    const modalOpen = !!this.elContact || !!this.diplomacyTarget || this.crisisPopupActive;
    // 触发检测
    if (!crisisState.active && !crisisState.resolved) {
      crisisCheckAccum += dt;
      if (crisisCheckAccum >= 60) {
        const outpostCount = mapSectors!.filter(s => s.outpost > 0).length + colonies.length;
        if (outpostCount >= CRISIS_TRIGGER_OUTPOSTS && !modalOpen) {
          crisisCheckAccum = 0;
          this.triggerCrisis();
        }
      }
    }
    // 阶段推进（有弹窗时暂停计时，避免危机弹窗叠在接触/外交弹窗上）
    if (crisisState.active && !crisisState.resolved && !modalOpen) {
      crisisState.stageTimer -= dt;
      if (crisisState.stageTimer <= 0) {
        this.advanceCrisisStage();
      }
    }
  }

  private triggerCrisis(): void {
    const def = CRISIS_DEFS[Math.floor(Math.random() * CRISIS_DEFS.length)];
    crisisState = {
      active: true, type: def.type, stage: 0,
      stageTimer: def.stages[0].duration,
      resolved: false, victory: false, choices: [],
    };
    this.showCrisisPopup(def, 0);
  }

  private advanceCrisisStage(): void {
    const def = CRISIS_DEFS.find(c => c.type === crisisState.type);
    if (!def) return;
    crisisState.stage++;
    if (crisisState.stage >= def.stages.length) {
      // 危机结束（未做最终选择 → 默认失败）
      crisisState.resolved = true;
      crisisState.victory = false;
      crisisState.active = false;
      this.elHint.textContent = `${def.name}危机结束...虫群付出了惨重代价`;
      return;
    }
    crisisState.stageTimer = def.stages[crisisState.stage].duration;
    this.showCrisisPopup(def, crisisState.stage);
  }

  private showCrisisPopup(def: CrisisDef, stageIdx: number): void {
    const stage = def.stages[stageIdx];
    this.crisisPopupActive = true;
    const colorHex = '#' + def.color.toString(16).padStart(6, '0');

    const overlay = document.createElement('div');
    overlay.style.cssText =
      'position:absolute;left:0;top:0;width:100%;height:100%;display:flex;' +
      'align-items:center;justify-content:center;background:rgba(0,0,0,0.7);pointer-events:auto;z-index:200;';

    const panel = document.createElement('div');
    panel.style.cssText =
      `width:440px;background:rgba(16,14,24,0.97);border:2px solid ${colorHex};` +
      'border-radius:10px;padding:24px 28px;font-family:"Microsoft YaHei","PingFang SC",sans-serif;';

    let choicesHtml = stage.choices.map((c, i) =>
      `<div class="crisis-choice" data-idx="${i}" style="padding:10px 16px;margin-top:8px;font-size:12px;color:#e8e0d0;cursor:pointer;` +
      `background:rgba(40,38,56,0.9);border:1px solid ${colorHex};border-radius:6px;transition:all 0.15s;text-align:center">${c.label}</div>`
    ).join('');

    panel.innerHTML =
      `<div style="font-size:10px;color:${colorHex};letter-spacing:4px;margin-bottom:4px">银 河 危 机</div>` +
      `<div style="font-size:16px;color:${colorHex};margin-bottom:6px">${def.name} · ${stage.title}</div>` +
      `<div style="font-size:12px;color:#c8c0b0;line-height:1.8;margin-bottom:16px">${stage.text}</div>` +
      `<div style="font-size:10px;color:#6a6a7a;margin-bottom:8px">阶段 ${stageIdx + 1}/${def.stages.length}</div>` +
      choicesHtml;

    overlay.appendChild(panel);
    this.uiLayer.appendChild(overlay);
    this.elCrisis = overlay;

    panel.querySelectorAll('.crisis-choice').forEach(el => {
      const htmlEl = el as HTMLElement;
      htmlEl.onmouseenter = () => { htmlEl.style.borderColor = '#f0c040'; htmlEl.style.color = '#f0c040'; };
      htmlEl.onmouseleave = () => { htmlEl.style.borderColor = colorHex; htmlEl.style.color = '#e8e0d0'; };
      htmlEl.onclick = () => {
        const idx = parseInt(htmlEl.dataset.idx ?? '0');
        this.resolveCrisisChoice(def, stageIdx, idx);
        overlay.remove();
        this.elCrisis = null;
        this.crisisPopupActive = false;
      };
    });
  }

  private resolveCrisisChoice(def: CrisisDef, stageIdx: number, choiceIdx: number): void {
    const stage = def.stages[stageIdx];
    const effect = stage.choices[choiceIdx]?.effect ?? '';
    crisisState.choices.push(choiceIdx);

    // 终局阶段
    if (effect === 'victory' || effect === 'ascend') {
      crisisState.resolved = true;
      crisisState.victory = true;
      crisisState.active = false;
      this.elHint.textContent = `${def.name}危机解除！虫群迎来了新纪元！`;
      // 胜利奖励
      if (this.res) {
        for (const k of Object.keys(this.res) as ResourceKind[]) this.res[k] += 50;
      }
      return;
    }

    // 非终局选择的效果
    switch (effect) {
      case 'resist': case 'army': case 'strike': case 'battle': case 'challenge':
        // 战斗选项：消耗资源但推进更快
        if (this.res) { this.res.soil = Math.max(0, this.res.soil - 15); this.res.sand = Math.max(0, this.res.sand - 10); }
        crisisState.stageTimer = Math.max(10, crisisState.stageTimer * 0.5);
        break;
      case 'ally': case 'negotiate': case 'peace': case 'talk':
        // 外交选项：关系改善
        if (factionStates) { for (const fs of Object.values(factionStates)) fs.relation = Math.min(100, fs.relation + 10); }
        break;
      case 'ignore':
        // 无视：下阶段更快到来
        crisisState.stageTimer = Math.max(10, crisisState.stageTimer * 0.6);
        break;
      default:
        break;
    }
    this.elHint.textContent = `${def.name}: ${stage.choices[choiceIdx].label}`;
  }

  /* ══════════ 第一次接触 ══════════ */

  private tryFirstContact(factionId: string): void {
    const fs = factionStates?.[factionId];
    if (!fs || fs.contacted) return;
    fs.contacted = true;
    const fc = FIRST_CONTACT[factionId];
    const fdef = FACTIONS.find(f => f.id === factionId);
    if (!fc || !fdef) return;

    const colorHex = '#' + fdef.color.toString(16).padStart(6, '0');
    const overlay = document.createElement('div');
    overlay.style.cssText =
      'position:absolute;left:0;top:0;width:100%;height:100%;display:flex;' +
      'align-items:center;justify-content:center;background:rgba(0,0,0,0.6);pointer-events:auto;z-index:100;';
    const panel = document.createElement('div');
    panel.style.cssText =
      `width:420px;background:rgba(22,20,34,0.97);border:1px solid ${colorHex};border-radius:10px;padding:24px 28px;font-family:"Microsoft YaHei","PingFang SC",sans-serif;`;
    panel.innerHTML =
      `<div style="font-size:16px;color:${colorHex};margin-bottom:12px;letter-spacing:2px">${fc.title}</div>` +
      `<div style="font-size:12px;color:#c8c0b0;line-height:1.8;margin-bottom:20px">${fc.text}</div>` +
      `<div style="display:flex;gap:12px;justify-content:center">` +
      `<div id="fc-accept" style="padding:8px 20px;font-size:12px;color:#e8e0d0;cursor:pointer;background:rgba(40,38,56,0.9);border:1px solid ${colorHex};border-radius:5px">${fc.accept}</div>` +
      `<div id="fc-reject" style="padding:8px 20px;font-size:12px;color:#a0a0a0;cursor:pointer;background:rgba(30,28,42,0.9);border:1px solid #4a4560;border-radius:5px">${fc.reject}</div>` +
      `</div>`;
    overlay.appendChild(panel);
    this.uiLayer.appendChild(overlay);
    this.elContact = overlay;

    (panel.querySelector('#fc-accept') as HTMLElement).onclick = () => {
      fs.relation = Math.min(100, fs.relation + 30);
      this.elHint.textContent = `${fdef.name}好感+30 → ${fs.relation}`;
      overlay.remove(); this.elContact = null;
    };
    (panel.querySelector('#fc-reject') as HTMLElement).onclick = () => {
      const pen = factionId === 'silkweb' ? -10 : factionId === 'voidcult' ? -15 : -20;
      fs.relation = Math.max(-100, fs.relation + pen);
      this.elHint.textContent = `${fdef.name}好感${pen} → ${fs.relation}`;
      overlay.remove(); this.elContact = null;
    };
  }

  /* ══════════ 外交面板 ══════════ */

  private openDiplomacy(factionId: string): void {
    const fs = factionStates?.[factionId];
    const fdef = FACTIONS.find(f => f.id === factionId);
    if (!fs || !fdef) return;
    this.diplomacyTarget = factionId;
    const colorHex = '#' + fdef.color.toString(16).padStart(6, '0');
    const overlay = document.createElement('div');
    overlay.style.cssText =
      'position:absolute;left:0;top:0;width:100%;height:100%;display:flex;' +
      'align-items:center;justify-content:center;background:rgba(0,0,0,0.5);pointer-events:auto;z-index:90;';
    const panel = document.createElement('div');
    panel.style.cssText =
      `width:400px;max-height:80vh;overflow-y:auto;background:rgba(22,20,34,0.97);border:1px solid ${colorHex};border-radius:10px;padding:22px 26px;font-family:"Microsoft YaHei","PingFang SC",sans-serif;`;
    overlay.appendChild(panel);
    this.uiLayer.appendChild(overlay);
    this.elDiplomacy = overlay;
    this.renderDiplomacyPanel(panel, factionId, fdef, fs, colorHex);
    overlay.onclick = (e) => { if (e.target === overlay) this.closeDiplomacy(); };
  }

  private renderDiplomacyPanel(panel: HTMLElement, factionId: string, fdef: typeof FACTIONS[0], fs: FactionState, colorHex: string): void {
    const relColor = fs.relation >= 30 ? '#60c060' : fs.relation >= 0 ? '#c0c060' : fs.relation >= -30 ? '#c08040' : '#c04040';
    const relPct = ((fs.relation + 100) / 200) * 100;
    const treatyStr = fs.treaties.length > 0
      ? fs.treaties.map(t => `<span style="color:${t === 'war' ? '#f04040' : '#70c8d8'};margin-right:8px">${TREATY_NAMES[t] || t}</span>`).join('')
      : '<span style="color:#6a6a7a">无</span>';

    panel.innerHTML =
      `<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px">` +
      `<div style="width:10px;height:10px;border-radius:50%;background:${colorHex}"></div>` +
      `<div style="font-size:16px;color:${colorHex};letter-spacing:2px">${fdef.name}</div>` +
      `<div style="font-size:10px;color:#7a7a8a;margin-left:auto">${fdef.species} · ${fdef.personality}</div></div>` +
      `<div style="margin-bottom:6px;font-size:11px;color:#a0a0b0">关系: <span style="color:${relColor}">${fs.relation}</span></div>` +
      `<div style="width:100%;height:6px;background:rgba(40,38,56,0.9);border-radius:3px;margin-bottom:14px;overflow:hidden">` +
      `<div style="width:${relPct}%;height:100%;background:${relColor};border-radius:3px"></div></div>` +
      `<div style="font-size:11px;color:#a0a0b0;margin-bottom:14px">条约: ${treatyStr}</div>` +
      `<div id="diplo-actions" style="display:flex;flex-direction:column;gap:8px"></div>` +
      `<div id="diplo-close" style="margin-top:16px;text-align:center;font-size:11px;color:#6a6a7a;cursor:pointer">ESC 关闭</div>`;

    const actionsEl = panel.querySelector('#diplo-actions') as HTMLElement;
    (panel.querySelector('#diplo-close') as HTMLElement).onclick = () => this.closeDiplomacy();

    for (const action of DIPLOMACY_ACTIONS) {
      if (action.id === 'war' && fs.treaties.includes('war')) continue;
      if (action.id === 'peace' && !fs.treaties.includes('war')) continue;
      if (action.id === 'nap' && fs.treaties.includes('nap')) continue;
      if (action.id === 'trade' && fs.treaties.includes('trade')) continue;
      if (action.id === 'alliance' && fs.treaties.includes('alliance')) continue;

      const available = this.canDoAction(action, fs);
      const btn = document.createElement('div');
      btn.style.cssText =
        `padding:10px 14px;font-size:12px;border-radius:6px;cursor:${available ? 'pointer' : 'default'};` +
        `background:rgba(${available ? '40,38,56' : '25,23,35'},0.9);border:1px solid ${available ? colorHex : '#2a2a3a'};` +
        `color:${available ? '#e8e0d0' : '#4a4a5a'};transition:all 0.15s;`;
      const cs = Object.keys(action.cost).length > 0 ? costStr(action.cost) : '免费';
      btn.innerHTML =
        `<div style="display:flex;justify-content:space-between"><span>${action.name}</span><span style="font-size:10px;color:${available ? '#a0a0b0' : '#3a3a4a'}">${cs}</span></div>` +
        `<div style="font-size:10px;color:${available ? '#8a8a9a' : '#3a3a4a'};margin-top:3px">${action.desc}</div>` +
        (!available && fs.relation < action.minRelation ? `<div style="font-size:9px;color:#c06040;margin-top:2px">需要关系≥${action.minRelation}</div>` : '') +
        (!available && action.requires && !fs.treaties.includes(action.requires) ? `<div style="font-size:9px;color:#c06040;margin-top:2px">需要先: ${TREATY_NAMES[action.requires]}</div>` : '');

      if (available) {
        btn.onmouseenter = () => { btn.style.borderColor = '#f0c040'; };
        btn.onmouseleave = () => { btn.style.borderColor = colorHex; };
        btn.onclick = () => { this.executeAction(action, factionId, fs); this.renderDiplomacyPanel(panel, factionId, fdef, fs, colorHex); };
      }
      actionsEl.appendChild(btn);
    }
  }

  private canDoAction(action: DiplomacyAction, fs: FactionState): boolean {
    if (fs.relation < action.minRelation) return false;
    if (action.requires && !fs.treaties.includes(action.requires)) return false;
    if (this.res && !canAfford(this.res, action.cost)) return false;
    return true;
  }

  private executeAction(action: DiplomacyAction, factionId: string, fs: FactionState): void {
    if (this.res) payCost(this.res, action.cost);
    fs.relation = Math.max(-100, Math.min(100, fs.relation + action.relationChange));
    const fdef = FACTIONS.find(f => f.id === factionId);
    if (action.id === 'war') { fs.treaties = ['war']; this.elHint.textContent = `向${fdef?.name}宣战！`; }
    else if (action.id === 'peace') { fs.treaties = fs.treaties.filter(t => t !== 'war'); this.elHint.textContent = `与${fdef?.name}达成和平！`; }
    else { if (action.adds && !fs.treaties.includes(action.adds)) fs.treaties.push(action.adds); this.elHint.textContent = `与${fdef?.name}签订${action.name}！`; }
  }

  private closeDiplomacy(): void {
    if (this.elDiplomacy) { this.elDiplomacy.remove(); this.elDiplomacy = null; }
    this.diplomacyTarget = null;
  }

  /* ══════════ UI ══════════ */

  private updateUI(): void {
    let outpostCount = 0, totalYield = 0;
    for (const s of mapSectors!) {
      if (s.outpost > 0) { outpostCount++; totalYield += OUTPOSTS[s.outpost - 1].yield; }
    }
    const tradeMult = hasTradeTreaty() ? 1.4 : 1;
    const colonyProd = colonies.reduce((sum, c) => sum + c.prodRate * c.level, 0);
    const pending = Object.entries(outpostAccum).filter(([, v]) => v > 0).map(([k, v]) => `${RESOURCE_NAMES[k as ResourceKind]}+${Math.floor(v)}`).join(' ');
    const wars = atWarWith();
    const warStr = wars.length > 0 ? `\n<span style="color:#f04040">战争: ${wars.map(id => FACTIONS.find(f => f.id === id)?.name).join(' ')}</span>` : '';
    const armyCount = armies.filter(a => a.owner === 'player').length;
    const crisisStr = crisisState.active && !crisisState.resolved
      ? `\n<span style="color:#${(CRISIS_DEFS.find(c => c.type === crisisState.type)?.color ?? 0xff0000).toString(16).padStart(6, '0')}">危机: ${CRISIS_DEFS.find(c => c.type === crisisState.type)?.name} [${crisisState.stage + 1}/${CRISIS_DEFS.find(c => c.type === crisisState.type)?.stages.length ?? 5}]</span>`
      : crisisState.resolved
        ? `\n<span style="color:${crisisState.victory ? '#60c060' : '#c04040'}">危机${crisisState.victory ? '胜利' : '失败'}</span>`
        : '';

    this.elInfo.innerHTML =
      `前哨站 ${outpostCount}  殖民地 ${colonies.length}  军团 ${armyCount}\n` +
      `产出 ${Math.floor((totalYield + colonyProd) * tradeMult)}/分${hasTradeTreaty() ? '(贸易+40%)' : ''}\n` +
      (pending ? `待收取: ${pending}\n` : '') +
      `虫口 ${this.antCount}` +
      warStr + crisisStr +
      `\n<span style="color:#70c8d8;font-size:10px">点击下方按钮组建军团</span>`;

    // 军团按钮（只在info面板里加一个）
    if (!this.elInfo.querySelector('#btn-army')) {
      const btn = document.createElement('div');
      btn.id = 'btn-army';
      btn.style.cssText = 'margin-top:8px;padding:6px 12px;font-size:11px;color:#e8e0d0;cursor:pointer;background:rgba(40,38,56,0.9);border:1px solid #5a5070;border-radius:5px;text-align:center;pointer-events:auto;';
      btn.textContent = `组建军团 (${costStr(ARMY_COST)} + ${ARMY_POP_COST}虫口)`;
      btn.onclick = () => { this.createArmy(); };
      this.elInfo.appendChild(btn);
    }

    // 殖民地管理按钮
    if (!this.elInfo.querySelector('#btn-colonies')) {
      const btn2 = document.createElement('div');
      btn2.id = 'btn-colonies';
      btn2.style.cssText = 'margin-top:6px;padding:6px 12px;font-size:11px;color:#e8e0d0;cursor:pointer;background:rgba(40,38,56,0.9);border:1px solid #5a5070;border-radius:5px;text-align:center;pointer-events:auto;';
      btn2.onclick = () => { this.showColonies = !this.showColonies; };
      this.elInfo.appendChild(btn2);
    }
    const btnCol = this.elInfo.querySelector('#btn-colonies') as HTMLElement;
    if (btnCol) btnCol.textContent = `殖民地管理 (C) · ${colonies.length} 个`;

    // 选中格详情
    const s = getSector(this.selectedX, this.selectedY);
    if (s && s.explored) {
      this.elDetail.style.display = 'block';
      const biomeNames: Record<Biome, string> = { grassland: '草原', forest: '森林', desert: '沙漠', swamp: '沼泽', tundra: '冻原', volcano: '火山', void: '虚空' };
      let html = `<b>${biomeNames[s.biome]}</b> (${s.x},${s.y})\n产出: ${RESOURCE_NAMES[s.resKind]}\n`;
      const col = colonies.find(c => c.x === s.x && c.y === s.y);
      if (col) {
        html += `<span style="color:#f0c040">${col.name} Lv${col.level}</span>\n虫口 ${col.antCount}  产出 ${col.prodRate * col.level}/分\n`;
        if (col.level < 3) {
          const cost = COLONY_UPGRADE_COST[col.level];
          html += `<span id="btn-colup" style="color:#70c8d8;cursor:pointer;text-decoration:underline">升级: ${costStr(cost)}</span>`;
        }
      } else if (s.faction) {
        const f = FACTIONS.find(f => f.id === s.faction);
        const fs = factionStates?.[s.faction];
        if (f) {
          html += `<span style="color:#${f.color.toString(16).padStart(6, '0')}">${f.name}领地</span>\n`;
          if (fs) html += `关系: <span style="color:${fs.relation >= 0 ? '#60c060' : '#c04040'}">${fs.relation}</span>\n<span style="color:#70c8d8;font-size:10px">点击打开外交</span>`;
        }
      } else if (s.x === 5 && s.y === 4) {
        html += `<span style="color:#f0c040">主巢穴</span>`;
      } else if (s.outpost > 0) {
        const def = OUTPOSTS[s.outpost - 1];
        html += `${def.name} Lv${s.outpost}  产出 ${def.yield}/分\n`;
        if (s.outpost < 3) {
          html += `<span style="color:#70c8d8">升级: ${costStr(OUTPOSTS[s.outpost].cost)}</span>\n`;
        }
        if (s.outpost === 3) {
          html += `<span id="btn-colony" style="color:#f0c040;cursor:pointer;text-decoration:underline">建立殖民地: ${costStr(COLONY_COST)}</span>`;
        }
      } else {
        html += `<span style="color:#70c8d8">建前哨站: ${costStr(OUTPOSTS[0].cost)}</span>`;
      }
      this.elDetail.innerHTML = html;

      // 绑定按钮
      const btnColony = this.elDetail.querySelector('#btn-colony') as HTMLElement;
      if (btnColony) btnColony.onclick = () => { this.foundColony(s.x, s.y); };
      const btnColUp = this.elDetail.querySelector('#btn-colup') as HTMLElement;
      if (btnColUp && col) btnColUp.onclick = () => { this.upgradeColony(col); };
    } else if (s && s.scoutProgress > 0) {
      this.elDetail.style.display = 'block';
      this.elDetail.innerHTML = `侦察中... ${Math.floor(s.scoutProgress * 100)}%`;
    } else {
      this.elDetail.style.display = 'none';
    }

    // 殖民地管理面板
    if (this.showColonies) {
      this.elColonies.style.display = 'block';
      this.elColonies.innerHTML = this.buildColoniesHTML();
      const back = this.elColonies.querySelector('#btn-back') as HTMLElement;
      if (back) back.onclick = () => { this.showColonies = false; this.returnToColony(); };
      this.elColonies.querySelectorAll('[data-up]').forEach(el => {
        (el as HTMLElement).onclick = () => {
          const idx = parseInt(el.getAttribute('data-up')!, 10);
          if (colonies[idx]) this.upgradeColony(colonies[idx]);
        };
      });
    } else {
      this.elColonies.style.display = 'none';
    }
  }

  /** 殖民地管理面板内容：总览所有殖民地 + 升级 + 收取返回 */
  private buildColoniesHTML(): string {
    const tradeMult = hasTradeTreaty() ? 1.4 : 1;
    let html = `<div style="font-size:15px;color:#e8e0d0;letter-spacing:4px;text-align:center;margin-bottom:6px">殖 民 地 管 理</div>`;
    const pending = Object.entries(outpostAccum).filter(([, v]) => v > 0).map(([k, v]) => `${RESOURCE_NAMES[k as ResourceKind]}+${Math.floor(v)}`).join(' ');
    html += `<div style="font-size:10px;color:#a0d0a0;text-align:center;margin-bottom:12px">${pending ? '待收取: ' + pending : '暂无待收取产出'}</div>`;
    if (colonies.length === 0) {
      html += `<div style="font-size:11px;color:#808090;text-align:center;padding:16px 0">尚无殖民地<br><span style="font-size:9px">将前哨站升至 Lv3 后即可建立</span></div>`;
    }
    colonies.forEach((c, i) => {
      const kind = getSector(c.x, c.y)?.resKind ?? 'soil';
      const prod = Math.floor(c.prodRate * c.level * tradeMult);
      html += `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;margin-bottom:7px;background:rgba(40,36,52,0.7);border:1px solid #4a4560;border-radius:5px">` +
        `<div><div style="font-size:12px;color:#f0c040">${c.name} <span style="color:#a0a0b0;font-size:10px">Lv${c.level}</span></div>` +
        `<div style="font-size:9px;color:#b0a898;margin-top:2px">虫口 ${c.antCount} · ${RESOURCE_NAMES[kind]} +${prod}/分</div></div>` +
        (c.level < 3 ? `<div data-up="${i}" style="font-size:10px;color:#70c8d8;cursor:pointer;border:1px solid #507080;border-radius:4px;padding:4px 8px;white-space:nowrap">升级 ${costStr(COLONY_UPGRADE_COST[c.level])}</div>` : `<div style="font-size:9px;color:#60c060">已满级</div>`) +
        `</div>`;
    });
    html += `<div id="btn-back" style="margin-top:10px;padding:8px 12px;font-size:11px;color:#e8e0d0;cursor:pointer;background:rgba(50,70,50,0.9);border:1px solid #60a060;border-radius:5px;text-align:center">收取产出并返回主巢</div>`;
    html += `<div style="font-size:9px;color:#707080;text-align:center;margin-top:8px">C 键关闭面板</div>`;
    return html;
  }

  /* ══════════ 前哨站建造 ══════════ */

  buildOutpost(x: number, y: number): boolean {
    const s = getSector(x, y);
    if (!s || !s.explored || (s.x === 5 && s.y === 4) || s.faction) return false;
    if (colonies.find(c => c.x === x && c.y === y)) return false;
    const nextLv = s.outpost + 1;
    if (nextLv > 3) return false;
    const def = OUTPOSTS[nextLv - 1];
    if (!this.res || !canAfford(this.res, def.cost)) return false;
    payCost(this.res, def.cost);
    s.outpost = nextLv;
    return true;
  }

  private returnToColony(): void {
    const gained = { ...outpostAccum };
    for (const k of Object.keys(outpostAccum) as ResourceKind[]) outpostAccum[k] = 0;
    const wars = atWarWith();
    const delta = popDelta;
    popDelta = 0;
    this.scene.start('ColonyScene', {
      continue: true, mapReturn: gained, atWar: wars,
      popDelta: delta,
      crisisActive: crisisState.active && !crisisState.resolved,
      crisisType: crisisState.type,
    });
  }
}

/* ── 存档导出/导入（供 ColonyScene 调用） ── */

export function exportStrategicState() {
  return {
    mapSectors: mapSectors ? mapSectors.map(s => ({ ...s })) : undefined,
    factionStates: factionStates ? JSON.parse(JSON.stringify(factionStates)) : undefined,
    armies: armies.map(a => ({ ...a })),
    colonies: colonies.map(c => ({ ...c, res: { ...c.res } })),
    tradeRoutes: tradeRoutes.map(t => ({ ...t })),
    crisisState: { ...crisisState, choices: [...crisisState.choices] },
    conquestCount,
    outpostAccum: { ...outpostAccum },
  };
}

export function importStrategicState(data: {
  mapSectors?: MapSector[];
  factionStates?: Record<string, FactionState>;
  armies?: Army[];
  colonies?: Colony[];
  tradeRoutes?: TradeRoute[];
  crisisState?: CrisisState;
  conquestCount?: number;
  outpostAccum?: Record<ResourceKind, number>;
}): void {
  if (data.mapSectors) mapSectors = data.mapSectors;
  if (data.factionStates) factionStates = data.factionStates;
  if (data.armies) { armies = data.armies; nextArmyId = Math.max(1, ...armies.map(a => a.id + 1)); }
  if (data.colonies) { colonies = data.colonies; nextColonyId = Math.max(1, ...colonies.map(c => c.id + 1)); }
  if (data.tradeRoutes) tradeRoutes = data.tradeRoutes;
  if (data.crisisState) crisisState = data.crisisState;
  if (data.conquestCount !== undefined) conquestCount = data.conquestCount;
  if (data.outpostAccum) outpostAccum = data.outpostAccum;
}

/** 重置战略状态（新游戏时调用，避免残留上一局的探索/军团/殖民地/危机） */
export function resetStrategicState(): void {
  mapSectors = null;
  factionStates = null;
  outpostAccum = { nectar: 0, leaves: 0, seeds: 0, soil: 0, sand: 0, water: 0, fungus: 0, organic: 0 };
  armies = [];
  nextArmyId = 1;
  colonies = [];
  nextColonyId = 1;
  tradeRoutes = [];
  crisisState = { active: false, type: 'void', stage: 0, stageTimer: 0, resolved: false, victory: false, choices: [] };
  crisisCheckAccum = 0;
  conquestCount = 0;
  popDelta = 0;
}

/* ── 胜利条件用的战略状态读取 ── */
export function getFactionStates(): Record<string, FactionState> | null { return factionStates; }
export function getColonyCount(): number { return colonies.length; }
export function getConquestCount(): number { return conquestCount; }
export function getCrisisVictory(): boolean { return crisisState.resolved && crisisState.victory; }
