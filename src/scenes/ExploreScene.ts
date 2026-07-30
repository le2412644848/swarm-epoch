import Phaser from 'phaser';
import { Battle, BattleUnit, makeUnit, BattleLog } from '../Battle';
import { ENEMY_GROUPS, BOSSES, EQUIPS, BIOME_ENEMIES, addAbyssShards } from '../data';
import { Encounter, BattleUnitDef, EquipDef, ResourceKind, Biome } from '../types';
import { COLORS, RESOURCE_NAMES, RESOURCE_COLORS } from '../config';
import { TEX, UNIT_FRAME } from '../assets';
import { SFX } from '../Audio';

interface SquadMember {
  def: BattleUnitDef;
  equips: EquipDef[];
}

interface ExploreData {
  squad: SquadMember[];
  biome: Biome;
  techAtkBonus: number;
  techHpBonus: number;
  critBonus?: number;
  resBonus?: number;
  hasShield?: boolean;
  bossDmgBonus?: number;
  /** 深渊远征（Roguelite 逐层模式） */
  abyss?: boolean;
}

type Phase = 'intro' | 'walking' | 'battle' | 'loot' | 'victory' | 'defeat';

const BIOME_NAMES: Record<string, string> = {
  grassland: '草原', forest: '森林', desert: '沙漠',
  swamp: '沼泽', tundra: '冻原', volcano: '火山',
};

export class ExploreScene extends Phaser.Scene {
  private squad: SquadMember[] = [];
  private biome: Biome = 'grassland';
  private techAtk = 0;
  private techHp = 0;
  private critBonus = 0;
  private resBonus = 0;
  private hasShield = false;
  private bossDmgBonus = 0;
  /** 本次远征累计阵亡数（每场战斗叠加，上限=出击虫数），回巢时扣虫口 */
  private casualties = 0;
  /** 本次远征胜利场数（回巢时换算为 RP） */
  private battlesWon = 0;
  /* 深渊远征（Roguelite） */
  private abyssMode = false;
  private abyssFloor = 1;
  private abyssRewarded = false;

  private encounters: Encounter[] = [];
  private encIdx = 0;
  private phase: Phase = 'intro';

  private battle: Battle | null = null;
  private battleLogs: BattleLog[] = [];
  private pendingLoot: string[] = [];
  private collectedRes: { kind: ResourceKind; amount: number }[] = [];

  private gfx!: Phaser.GameObjects.Graphics;
  private fgGfx!: Phaser.GameObjects.Graphics;
  private walkX = 0;
  private walkTarget = 0;
  private introTimer = 0;

  /* 像素精灵：行走队伍 + 战斗单位 */
  private squadSprites: Phaser.GameObjects.Sprite[] = [];
  private battleSprites = new Map<BattleUnit, Phaser.GameObjects.Sprite>();

  /* 单位屏幕位置缓存（供浮动数字用） */
  private unitPos = new Map<BattleUnit, { x: number; y: number }>();
  private skillBannerTimer = 0;

  /* DOM UI */
  private uiLayer!: HTMLElement;
  private elInfo!: HTMLElement;
  private elLog!: HTMLElement;
  private elCtrl!: HTMLElement;
  private elDmg!: HTMLElement;
  private elSkill!: HTMLElement;
  private elLoot!: HTMLElement;
  private elFlash!: HTMLElement;
  private lootData: { type: 'resource'; kind: ResourceKind; amount: number } | { type: 'equip'; ids: string[] } | null = null;

  /* 原生键盘 */
  private _onKeyDown = (ev: KeyboardEvent) => {
    switch (ev.code) {
      case 'Escape': this.retreat(); break;
      case 'Digit1': case 'Numpad1': if (this.battle) this.battle.speedMult = 1; break;
      case 'Digit2': case 'Numpad2': if (this.battle) this.battle.speedMult = 2; break;
      case 'Digit3': case 'Numpad3': if (this.battle) this.battle.speedMult = 4; break;
    }
  };

  constructor() { super({ key: 'ExploreScene' }); }

  init(data: ExploreData): void {
    this.squad = data.squad ?? [];
    this.biome = data.biome ?? 'grassland';
    this.techAtk = data.techAtkBonus ?? 0;
    this.techHp = data.techHpBonus ?? 0;
    this.critBonus = data.critBonus ?? 0;
    this.resBonus = data.resBonus ?? 0;
    this.hasShield = data.hasShield ?? false;
    this.bossDmgBonus = data.bossDmgBonus ?? 0;
    this.casualties = 0;
    this.battlesWon = 0;
    this.pendingLoot = [];
    this.collectedRes = [];
    this.abyssMode = data.abyss ?? false;
    this.abyssFloor = 1;
    this.abyssRewarded = false;
  }

  preload(): void {
    if (!this.textures.exists(TEX.creatures))
      this.load.spritesheet(TEX.creatures, 'assets/creatures.png', { frameWidth: 16, frameHeight: 16 });
  }

  create(): void {
    this.gfx = this.add.graphics().setDepth(0);
    this.fgGfx = this.add.graphics().setDepth(10);
    this.createDOM();
    if (this.abyssMode) this.generateAbyssFloor(); else this.generateLevel();
    this.phase = 'intro';
    this.introTimer = 2;

    // 行走队伍精灵
    for (const s of this.squad) {
      const sp = this.add.sprite(0, 0, TEX.creatures, this.unitFrame(s.def.name));
      sp.setDepth(5);
      this.squadSprites.push(sp);
    }

    this.input.on('pointerdown', () => this.onClick());
    window.addEventListener('keydown', this._onKeyDown);
    this.events.once('shutdown', () => {
      window.removeEventListener('keydown', this._onKeyDown);
      this.clearBattleSprites();
      for (const sp of this.squadSprites) sp.destroy();
      this.squadSprites = [];
      const layer = document.getElementById('ui-layer');
      if (layer) layer.innerHTML = '';
    });
  }

  private createDOM(): void {
    this.uiLayer = document.getElementById('ui-layer')!;
    this.uiLayer.innerHTML = '';
    const F = '"Microsoft YaHei","PingFang SC",sans-serif';
    const mk = (css: string): HTMLElement => {
      const d = document.createElement('div');
      d.style.cssText = `position:absolute;pointer-events:none;font-family:${F};${css}`;
      this.uiLayer.appendChild(d);
      return d;
    };
    this.elInfo = mk('left:50%;top:12px;transform:translateX(-50%);font-size:14px;color:#e8e0d0;text-align:center;text-shadow:0 1px 4px rgba(0,0,0,0.8);');
    this.elLog = mk('left:50%;bottom:42px;transform:translateX(-50%);width:440px;font-size:11px;color:#c8c0b0;line-height:1.7;text-shadow:0 1px 2px rgba(0,0,0,0.9);text-align:center;');
    this.elCtrl = mk('left:50%;bottom:12px;transform:translateX(-50%);font-size:12px;color:#a0a0b0;text-align:center;text-shadow:0 1px 3px rgba(0,0,0,0.8);');
    this.elDmg = mk('left:0;top:0;width:100%;height:100%;overflow:hidden;');
    this.elSkill = mk('left:50%;top:38%;transform:translate(-50%,-50%);font-size:18px;color:#f0c040;text-align:center;display:none;text-shadow:0 0 12px rgba(240,192,64,0.5);transition:opacity 0.3s;');
    this.elLoot = mk('left:0;top:0;width:100%;height:100%;display:none;align-items:center;justify-content:center;');
    // Boss 技能全屏闪色层
    this.elFlash = mk('left:0;top:0;width:100%;height:100%;opacity:0;z-index:15;');
  }

  private generateLevel(): void {
    this.encounters = [];
    const groups = BIOME_ENEMIES[this.biome] ?? ENEMY_GROUPS;
    const n = 4 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      if (Math.random() < 0.3) {
        const kinds: ResourceKind[] = ['nectar', 'leaves', 'seeds', 'fungus', 'organic'];
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        this.encounters.push({
          type: 'resource', done: false,
          resource: { kind, amount: 5 + Math.floor(Math.random() * 10) },
        });
      } else {
        const grp = groups[Math.floor(Math.random() * groups.length)];
        this.encounters.push({ type: 'enemy', enemy: grp, done: false });
      }
    }
    const bossMap: Record<string, string> = {
      grassland: 'mantis_queen', forest: 'spider_queen',
      desert: 'sand_worm_king', swamp: 'leech_mother',
      tundra: 'ice_mite_elder', volcano: 'lava_beetle',
      void: 'voidwalker',
    };
    const bossId = bossMap[this.biome] ?? 'mantis_queen';
    const boss = BOSSES[bossId];
    this.encounters.push({ type: 'boss', boss, done: false });
  }

  update(_t: number, delta: number): void {
    const dt = delta / 1000;
    this.gfx.clear();
    this.drawBackground();

    switch (this.phase) {
      case 'intro':
        this.introTimer -= dt;
        this.elInfo.textContent = this.abyssMode ? `深渊远征 · 第 ${this.abyssFloor} 层` : `${BIOME_NAMES[this.biome] ?? '未知'}探索`;
        this.elCtrl.textContent = this.abyssMode ? `点击下潜（历史最佳 ${localStorage.getItem('swarm-abyss-best') ?? 0} 层）` : '点击开始前进';
        this.drawSquad(80);
        break;

      case 'walking':
        this.walkX += 120 * dt;
        this.drawSquad(this.walkX);
        this.elInfo.textContent = `前进中... (${this.encIdx + 1}/${this.encounters.length})`;
        this.elCtrl.textContent = '';
        if (this.walkX >= this.walkTarget) this.startEncounter();
        break;

      case 'battle':
        if (this.battle) {
          this.battle.update(dt);
          this.drawBattle();
          if (this.battle.finished) this.onBattleEnd();
        }
        break;

      case 'loot':
        this.drawSquad(this.walkX);
        this.elCtrl.textContent = '点击继续前进 · ESC撤退';
        break;

      case 'victory':
        this.drawSquad(this.walkX);
        this.elInfo.textContent = this.abyssMode ? `第 ${this.abyssFloor} 层已清理！` : '探索完成！';
        this.elCtrl.textContent = this.abyssMode ? `点击进入第 ${this.abyssFloor + 1} 层` : '点击返回巢穴';
        break;

      case 'defeat':
        this.elInfo.textContent = this.abyssMode ? `远征结束：抵达第 ${this.abyssFloor} 层` : '远征队撤退了...';
        this.elCtrl.textContent = '点击返回巢穴';
        break;
    }
  }

  private onClick(): void {
    switch (this.phase) {
      case 'intro':
        this.phase = 'walking';
        this.walkX = 80;
        this.walkTarget = 250;
        break;
      case 'loot':
        this.hideLoot();
        this.encIdx++;
        if (this.encIdx >= this.encounters.length) {
          this.phase = 'victory';
        } else {
          this.phase = 'walking';
          this.walkTarget = this.walkX + 170;
        }
        break;
      case 'victory':
        if (this.abyssMode) this.nextAbyssFloor(); else this.returnToColony();
        break;
      case 'defeat':
        if (this.abyssMode) { this.recordAbyssBest(); this.awardAbyssShards(); }
        this.returnToColony();
        break;
    }
  }

  /** 生成深渊楼层遭遇（随层数增强，每3层出 Boss） */
  private generateAbyssFloor(): void {
    this.encounters = [];
    const floor = this.abyssFloor;
    const n = 2 + Math.min(3, Math.floor(floor / 2));
    for (let i = 0; i < n; i++) {
      const grp = ENEMY_GROUPS[Math.floor(Math.random() * ENEMY_GROUPS.length)];
      this.encounters.push({ type: 'enemy', enemy: grp, done: false });
    }
    if (floor % 3 === 0) {
      const bossId = floor >= 9 ? 'ancient_guardian' : floor >= 6 ? 'voidwalker' : 'mantis_queen';
      this.encounters.push({ type: 'boss', boss: BOSSES[bossId], done: false });
    }
  }

  /** 进入下一层 */
  private nextAbyssFloor(): void {
    this.abyssFloor++;
    this.recordAbyssBest();
    this.generateAbyssFloor();
    this.encIdx = 0;
    this.battleLogs = [];
    this.phase = 'walking';
    this.walkX = 80;
    this.walkTarget = 250;
  }

  /** 记录深渊最佳层数 */
  private recordAbyssBest(): void {
    const prev = parseInt(localStorage.getItem('swarm-abyss-best') ?? '0', 10);
    if (this.abyssFloor > prev) localStorage.setItem('swarm-abyss-best', String(this.abyssFloor));
  }

  /** 深渊结算：按抵达层数发放深渊碎片（每局一次） */
  private awardAbyssShards(): void {
    if (this.abyssRewarded) return;
    this.abyssRewarded = true;
    const shards = this.abyssFloor;
    addAbyssShards(shards);
    this.battleLogs.push({ round: 0, type: 'info', text: `远征结束：抵达第 ${this.abyssFloor} 层，获得 ${shards} 深渊碎片` });
    this.updateLog();
  }

  private startEncounter(): void {
    const enc = this.encounters[this.encIdx];
    if (enc.type === 'resource' && enc.resource) {
      const bonusAmt = Math.round(enc.resource.amount * (1 + this.resBonus));
      const res = { kind: enc.resource.kind, amount: bonusAmt };
      this.collectedRes.push(res);
      enc.done = true;
      this.battleLogs = [{
        round: 0, type: 'info',
        text: `发现了 ${RESOURCE_NAMES[res.kind]} ×${res.amount}！`,
      }];
      this.updateLog();
      this.showResourceLoot(res.kind, res.amount);
      this.phase = 'loot';
      return;
    }

    const playerUnits = this.makePlayerUnits();
    let enemyUnits: BattleUnit[];
    let loot: string[] = [];

    if (enc.type === 'boss' && enc.boss) {
      enemyUnits = [makeUnit(enc.boss.unit, 'enemy')];
      loot = enc.boss.loot;
      this.elInfo.textContent = `BOSS: ${enc.boss.name}`;
      // psi5: Boss 弱点揭示
      if (this.bossDmgBonus > 0) {
        for (const u of playerUnits) u.atk = Math.round(u.atk * (1 + this.bossDmgBonus));
      }
    } else if (enc.enemy) {
      enemyUnits = [];
      for (const g of enc.enemy.units)
        for (let i = 0; i < g.count; i++)
          enemyUnits.push(makeUnit(g.def, 'enemy'));
      this.elInfo.textContent = enc.enemy.name;
    } else {
      this.phase = 'loot';
      return;
    }

    // 深渊远征：敌人属性随层数提升
    if (this.abyssMode) {
      const scale = 1 + (this.abyssFloor - 1) * 0.35;
      for (const u of enemyUnits) {
        u.maxHp = Math.round(u.maxHp * scale);
        u.hp = u.maxHp;
        u.atk = Math.round(u.atk * scale);
      }
    }

    this.battleLogs = [];
    this.battle = new Battle(playerUnits, enemyUnits, loot);
    this.battle.onEvent = (log) => {
      this.battleLogs.push(log);
      if (this.battleLogs.length > 8) this.battleLogs.shift();
      this.updateLog();
      // 浮动伤害数字
      if (log.damage !== undefined && log.targetIdx !== undefined && this.battle) {
        const target = this.battle.units[log.targetIdx];
        if (target) {
          const pos = this.unitPos.get(target);
          if (pos) this.spawnDamageNumber(pos.x, pos.y, log.damage, log.isCrit ?? false, log.isCounter ?? false);
        }
      }
      // 攻击：震屏 + 打击音效（克制/暴击更重）
      if (log.type === 'attack' && log.damage !== undefined && log.damage > 0) {
        const strong = (log.isCrit || log.isCounter) ?? false;
        this.cameras.main.shake(strong ? 130 : 70, strong ? 0.007 : 0.0035);
        if (log.isCounter) SFX.crit(); else if (log.isCrit) SFX.crit(); else SFX.hit();
      }
      // 技能横幅 + Boss 全屏闪色 + 音效
      if (log.skillName) {
        const enemySide = log.skillSide === 'enemy';
        this.showSkillBanner(log.skillName, enemySide, log.isBoss ?? false);
        if (log.isBoss) {
          this.flashScreen(enemySide ? 'rgb(224,64,48)' : 'rgb(96,160,224)');
          this.cameras.main.shake(200, 0.01);
        }
        if (enemySide) SFX.crisis(); else SFX.tech();
      }
      // 死亡音效
      if (log.type === 'death') SFX.error();
    };
    this.phase = 'battle';
    for (const sp of this.squadSprites) sp.setVisible(false);
  }

  private makePlayerUnits(): BattleUnit[] {
    return this.squad.map(s => {
      const u = makeUnit(s.def, 'player', s.equips);
      u.atk = Math.round(u.atk * (1 + this.techAtk));
      u.maxHp = Math.round(u.maxHp * (1 + this.techHp));
      u.hp = u.maxHp;
      u.critBonus = this.critBonus;
      if (this.hasShield) u.shield = 1;
      return u;
    });
  }

  private onBattleEnd(): void {
    if (!this.battle?.result) return;
    const r = this.battle.result;
    this.encounters[this.encIdx].done = true;

    // 累计本场阵亡（胜败都算），上限=出击虫数
    const killed = this.squad.length - r.survivors;
    if (killed > 0)
      this.casualties = Math.min(this.squad.length, this.casualties + killed);

    if (r.win) {
      this.battlesWon++;
      this.pendingLoot.push(...r.loot);
      if (r.loot.length > 0) {
        this.battleLogs.push({
          round: 0, type: 'loot',
          text: `获得: ${r.loot.map(id => EQUIPS[id]?.name ?? id).join(', ')}`,
        });
        this.showEquipLoot(r.loot);
      }
      this.updateLog();
      this.phase = 'loot';
    } else {
      this.phase = 'defeat';
    }
    this.battle = null;
    this.unitPos.clear();
    this.clearBattleSprites();
    this.fgGfx.clear();
    for (const sp of this.squadSprites) sp.setVisible(true);
  }

  private retreat(): void {
    if (this.phase === 'battle' || this.phase === 'walking' || this.phase === 'loot') {
      this.hideLoot();
      if (this.abyssMode) { this.recordAbyssBest(); this.awardAbyssShards(); }
      this.returnToColony();
    }
  }

  private returnToColony(): void {
    const bossEnc = this.encounters.find(e => e.type === 'boss' && e.done);
    this.scene.start('ColonyScene', {
      continue: true,
      loot: this.pendingLoot,
      resources: this.collectedRes,
      bossKilledId: bossEnc?.boss?.id ?? null,
      explored: true,
      casualties: this.casualties,
      rpEarned: this.battlesWon * 15,
    });
  }

  private updateLog(): void {
    this.elLog.innerHTML = this.battleLogs.map(l => {
      const prefix = l.type === 'skill' ? '<span style="color:#f0c040">★</span> '
        : l.type === 'death' ? '<span style="color:#e05040">✕</span> '
        : l.type === 'loot' ? '<span style="color:#60c0e0">◆</span> '
        : '';
      const color = l.type === 'skill' ? '#e0c890' : l.type === 'death' ? '#c08080' : '#c8c0b0';
      return `<div style="color:${color}">${prefix}${l.text}</div>`;
    }).join('');
  }

  /* ── 浮动数字 & 技能横幅 ── */

  private spawnDamageNumber(x: number, y: number, dmg: number, crit: boolean, counter: boolean): void {
    const big = crit || counter;
    const color = counter ? '#ffd040' : crit ? '#ff6040' : '#ffffff';
    const tag = counter ? ' 克制!' : crit ? ' 暴击!' : '';
    const el = document.createElement('div');
    el.style.cssText = `position:absolute;left:${x}px;top:${y - 20}px;font-size:${big ? '18px' : '13px'};` +
      `color:${color};font-weight:bold;font-family:'Microsoft YaHei',sans-serif;` +
      `text-shadow:0 1px 3px rgba(0,0,0,0.9);pointer-events:none;transition:all 0.8s ease-out;opacity:1;z-index:20;`;
    el.textContent = `-${dmg}${tag}`;
    this.elDmg.appendChild(el);
    requestAnimationFrame(() => {
      el.style.top = `${y - 55}px`;
      el.style.opacity = '0';
    });
    setTimeout(() => el.remove(), 900);
  }

  private showSkillBanner(name: string, enemySide: boolean, isBoss: boolean): void {
    this.elSkill.textContent = isBoss ? `— ${name} —` : name;
    this.elSkill.style.color = enemySide ? '#ff8060' : '#80c0f0';
    this.elSkill.style.fontSize = isBoss ? '22px' : '15px';
    this.elSkill.style.display = 'block';
    this.elSkill.style.opacity = '1';
    clearTimeout(this.skillBannerTimer);
    this.skillBannerTimer = window.setTimeout(() => {
      this.elSkill.style.opacity = '0';
      setTimeout(() => { this.elSkill.style.display = 'none'; }, 300);
    }, 1200);
  }

  /** Boss 技能全屏闪色（快速亮起后淡出） */
  private flashScreen(rgb: string): void {
    const el = this.elFlash;
    el.style.transition = 'none';
    el.style.backgroundColor = rgb;
    el.style.opacity = '0.3';
    void el.offsetWidth; // 强制重绘，使上面的瞬时生效
    el.style.transition = 'opacity 0.45s ease-out';
    el.style.opacity = '0';
  }

  /* ── 拾取实物渲染 ── */

  private showResourceLoot(kind: ResourceKind, amount: number): void {
    this.lootData = { type: 'resource', kind, amount };
    this.elLoot.innerHTML = '';
    this.elLoot.style.display = 'flex';
    const F = '"Microsoft YaHei","PingFang SC",sans-serif';
    const panel = document.createElement('div');
    panel.style.cssText = `position:relative;background:rgba(16,14,24,0.95);border:1px solid #5a5070;border-radius:8px;padding:22px 32px;text-align:center;font-family:${F};box-shadow:0 4px 24px rgba(0,0,0,0.5)`;
    const title = document.createElement('div');
    title.style.cssText = 'font-size:13px;color:#a0b0a0;margin-bottom:14px;letter-spacing:2px';
    title.textContent = '发 现 资 源';
    panel.appendChild(title);
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:14px';
    row.appendChild(this.makeResourceIcon(kind));
    const label = document.createElement('div');
    label.style.cssText = 'font-size:16px;color:#f0c040';
    label.textContent = `${RESOURCE_NAMES[kind]} ×${amount}`;
    row.appendChild(label);
    panel.appendChild(row);
    this.elLoot.appendChild(panel);
  }

  private showEquipLoot(ids: string[]): void {
    this.lootData = { type: 'equip', ids };
    this.elLoot.innerHTML = '';
    this.elLoot.style.display = 'flex';
    const F = '"Microsoft YaHei","PingFang SC",sans-serif';
    const panel = document.createElement('div');
    panel.style.cssText = `position:relative;background:rgba(16,14,24,0.95);border:1px solid #5a5070;border-radius:8px;padding:22px 32px;text-align:center;font-family:${F};box-shadow:0 4px 24px rgba(0,0,0,0.5)`;
    const title = document.createElement('div');
    title.style.cssText = 'font-size:13px;color:#a0b0c0;margin-bottom:14px;letter-spacing:2px';
    title.textContent = '获 得 装 备';
    panel.appendChild(title);
    for (const id of ids) {
      const eq = EQUIPS[id];
      if (!eq) continue;
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:12px;padding:6px 0';
      row.appendChild(this.makeEquipIcon(eq.slot, eq.quality));
      const qc = ['#a0a0a0', '#60c060', '#6080e0', '#c060e0', '#f0a030'][eq.quality] ?? '#a0a0a0';
      const label = document.createElement('div');
      label.style.cssText = `font-size:14px;color:${qc}`;
      const slotName = eq.slot === 'weapon' ? '武器' : eq.slot === 'armor' ? '护甲' : '饰品';
      label.textContent = `${eq.name} [${slotName}]`;
      row.appendChild(label);
      panel.appendChild(row);
    }
    this.elLoot.appendChild(panel);
  }

  private hideLoot(): void {
    this.lootData = null;
    this.elLoot.style.display = 'none';
    this.elLoot.innerHTML = '';
  }

  private makeResourceIcon(kind: ResourceKind): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = 44; c.height = 44;
    c.style.cssText = 'width:44px;height:44px;';
    const ctx = c.getContext('2d')!;
    const colors: Record<string, [string, string]> = {
      nectar: ['#f0c040', '#b08020'], leaves: ['#60b040', '#307020'],
      seeds: ['#c0a060', '#806030'], fungus: ['#a060c0', '#603080'],
      organic: ['#608040', '#304018'],
    };
    const [c1, c2] = colors[kind] ?? ['#888', '#666'];
    const grad = ctx.createRadialGradient(19, 17, 3, 22, 22, 19);
    grad.addColorStop(0, c1); grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(22, 22, 17, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(22, 22, 17, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath(); ctx.arc(16, 15, 5, 0, Math.PI * 2); ctx.fill();
    // 类型细节
    ctx.save();
    if (kind === 'nectar') {
      ctx.fillStyle = 'rgba(255,240,180,0.45)';
      ctx.beginPath(); ctx.moveTo(22, 9); ctx.quadraticCurveTo(30, 22, 22, 31);
      ctx.quadraticCurveTo(14, 22, 22, 9); ctx.fill();
    } else if (kind === 'leaves') {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(13, 31); ctx.quadraticCurveTo(22, 20, 31, 13); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(18, 26); ctx.quadraticCurveTo(22, 22, 27, 18); ctx.stroke();
    } else if (kind === 'seeds') {
      ctx.fillStyle = 'rgba(70,50,20,0.55)';
      for (const [sx, sy] of [[17, 17], [26, 19], [19, 26], [24, 28], [22, 22]]) {
        ctx.beginPath(); ctx.ellipse(sx, sy, 3.5, 2.5, 0.4, 0, Math.PI * 2); ctx.fill();
      }
    } else if (kind === 'fungus') {
      ctx.fillStyle = 'rgba(210,170,240,0.45)';
      ctx.beginPath(); ctx.ellipse(22, 17, 11, 8, 0, Math.PI, 0); ctx.fill();
      ctx.fillStyle = 'rgba(230,210,250,0.35)';
      ctx.fillRect(19, 17, 6, 12);
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.beginPath(); ctx.arc(18, 14, 2, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(26, 13, 1.5, 0, Math.PI * 2); ctx.fill();
    } else if (kind === 'organic') {
      ctx.fillStyle = 'rgba(35,55,18,0.5)';
      for (const [ox, oy] of [[15, 19], [24, 15], [28, 24], [17, 28], [22, 22]]) {
        ctx.beginPath(); ctx.arc(ox, oy, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
    return c;
  }

  private makeEquipIcon(slot: string, quality: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = 44; c.height = 44;
    c.style.cssText = 'width:44px;height:44px;';
    const ctx = c.getContext('2d')!;
    const qc = ['#a0a0a0', '#60c060', '#6080e0', '#c060e0', '#f0a030'][quality] ?? '#a0a0a0';
    ctx.shadowColor = qc; ctx.shadowBlur = 5;
    if (slot === 'weapon') {
      // 刀刃
      ctx.fillStyle = '#c0c8d8';
      ctx.beginPath(); ctx.moveTo(22, 3); ctx.lineTo(27, 22); ctx.lineTo(22, 27);
      ctx.lineTo(17, 22); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(22, 3); ctx.lineTo(17, 22); ctx.stroke();
      // 护手
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#8a7a50'; ctx.fillRect(14, 26, 16, 3);
      // 柄
      ctx.fillStyle = '#6a5a3a'; ctx.fillRect(19, 29, 5, 10);
      ctx.fillStyle = qc; ctx.fillRect(19, 38, 5, 2);
    } else if (slot === 'armor') {
      // 盾
      ctx.fillStyle = '#6878a0';
      ctx.beginPath(); ctx.moveTo(10, 7); ctx.lineTo(34, 7); ctx.lineTo(34, 22);
      ctx.quadraticCurveTo(22, 38, 10, 22); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = qc; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(10, 7); ctx.lineTo(34, 7); ctx.lineTo(34, 22);
      ctx.quadraticCurveTo(22, 38, 10, 22); ctx.closePath(); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = qc; ctx.globalAlpha = 0.6;
      ctx.beginPath(); ctx.arc(22, 19, 5, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    } else {
      // 指环
      ctx.strokeStyle = qc; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.arc(22, 25, 10, 0, Math.PI * 2); ctx.stroke();
      // 宝石
      ctx.fillStyle = qc;
      ctx.beginPath(); ctx.moveTo(22, 6); ctx.lineTo(28, 13); ctx.lineTo(22, 18);
      ctx.lineTo(16, 13); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath(); ctx.moveTo(22, 6); ctx.lineTo(16, 13); ctx.lineTo(22, 13);
      ctx.closePath(); ctx.fill();
    }
    return c;
  }

  /* ── 渲染 ── */

  /** 伪随机（帧间稳定） */
  private srand(seed: number): number {
    const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  private drawBackground(): void {
    const g = this.gfx;
    const w = this.scale.width, h = this.scale.height;
    const palette: Record<string, [number, number, number, number]> = {
      grassland: [0x87ceeb, 0xc8e6c8, 0x5a8a3c, 0x4a7a2c],
      forest:    [0x4a7a5a, 0x2a4a2a, 0x3a5a2c, 0x2a4a1c],
      desert:    [0xe8c870, 0xf0e0a0, 0xd0b060, 0xc0a050],
      swamp:     [0x5a6a50, 0x3a4a30, 0x4a5a3a, 0x3a4a2a],
      tundra:    [0xa0c0e0, 0xd0e0f0, 0xc0d0e0, 0xb0c0d0],
      volcano:   [0x4a2020, 0x2a1010, 0x3a2020, 0x2a1515],
      void:      [0x1a0a2e, 0x0a0518, 0x2a1a3e, 0x1a0a2e],
    };
    const [skyTop, skyBot, ground, groundEdge] = palette[this.biome] ?? palette.grassland;
    for (let i = 0; i < 10; i++) {
      const t = i / 10;
      const r = Math.round(Phaser.Math.Linear((skyTop >> 16) & 0xff, (skyBot >> 16) & 0xff, t));
      const gv = Math.round(Phaser.Math.Linear((skyTop >> 8) & 0xff, (skyBot >> 8) & 0xff, t));
      const b = Math.round(Phaser.Math.Linear(skyTop & 0xff, skyBot & 0xff, t));
      g.fillStyle((r << 16) | (gv << 8) | b, 1);
      g.fillRect(0, t * h * 0.7, w, h * 0.07 + 1);
    }
    g.fillStyle(ground, 1);
    g.fillRect(0, h * 0.7, w, h * 0.3);
    g.fillStyle(groundEdge, 1);
    g.fillRect(0, h * 0.7, w, 4);

    this.drawBiomeDecorations();
  }

  private drawBiomeDecorations(): void {
    const g = this.gfx;
    const w = this.scale.width, h = this.scale.height;
    const groundY = h * 0.7;
    const t = this.time.now / 1000;

    switch (this.biome) {
      case 'grassland': {
        // 太阳
        g.fillStyle(0xf0e060, 0.9); g.fillCircle(w * 0.85, h * 0.12, 22);
        g.fillStyle(0xf0e060, 0.12); g.fillCircle(w * 0.85, h * 0.12, 38);
        // 云
        g.fillStyle(0xffffff, 0.55);
        const cx1 = ((t * 8) % (w + 200)) - 100;
        g.fillEllipse(cx1, h * 0.1, 55, 18);
        g.fillEllipse(cx1 + 22, h * 0.08, 35, 14);
        g.fillStyle(0xffffff, 0.35);
        const cx2 = ((t * 5 + 300) % (w + 200)) - 100;
        g.fillEllipse(cx2, h * 0.18, 45, 14);
        // 远丘
        g.fillStyle(0x6a9a4c, 0.45); g.fillEllipse(w * 0.2, groundY, 200, 45);
        g.fillStyle(0x5a8a3c, 0.35); g.fillEllipse(w * 0.7, groundY, 240, 35);
        // 草丛
        g.lineStyle(1.5, 0x5a9a3c, 0.65);
        for (let i = 0; i < 18; i++) {
          const gx = this.srand(i * 3 + 1) * w;
          const gy = groundY + 5 + this.srand(i * 3 + 2) * (h * 0.25);
          const gh = 6 + this.srand(i * 3 + 3) * 8;
          const sw = Math.sin(t * 2 + i) * 2;
          g.lineBetween(gx, gy, gx - 2 + sw, gy - gh);
          g.lineBetween(gx, gy, gx + 3 + sw, gy - gh + 2);
        }
        // 花
        for (let i = 0; i < 7; i++) {
          const fx = this.srand(i * 7 + 100) * w;
          const fy = groundY + 8 + this.srand(i * 7 + 101) * (h * 0.2);
          const fc = [0xe06080, 0xe0c040, 0xd070e0, 0xe08050][i % 4];
          g.lineStyle(1, 0x4a8a2c, 0.5); g.lineBetween(fx, fy, fx, fy - 8);
          g.fillStyle(fc, 0.75); g.fillCircle(fx, fy - 10, 3);
        }
        break;
      }
      case 'forest': {
        // 树冠（顶部）
        g.fillStyle(0x2a5a2a, 0.55);
        for (let i = 0; i < 7; i++) {
          const cx = this.srand(i * 5 + 200) * w;
          const cy = h * 0.04 + this.srand(i * 5 + 201) * h * 0.14;
          const cr = 28 + this.srand(i * 5 + 202) * 38;
          g.fillEllipse(cx, cy, cr * 2, cr);
        }
        // 树干
        for (let i = 0; i < 4; i++) {
          const tx = this.srand(i * 11 + 300) * w;
          const tw = 8 + this.srand(i * 11 + 301) * 10;
          g.fillStyle(0x5a3a20, 0.75);
          g.fillRect(tx - tw / 2, h * 0.08, tw, groundY - h * 0.08);
          g.fillStyle(0x4a2a15, 0.25);
          g.fillRect(tx - tw / 4, h * 0.12, tw / 3, (groundY - h * 0.12) * 0.8);
        }
        // 蘑菇
        for (let i = 0; i < 5; i++) {
          const mx = this.srand(i * 13 + 400) * w;
          const my = groundY + 5 + this.srand(i * 13 + 401) * (h * 0.2);
          g.fillStyle(0xe0d0b0, 0.7); g.fillRect(mx - 1.5, my - 5, 3, 5);
          g.fillStyle(i % 2 === 0 ? 0xc04030 : 0xb08040, 0.7);
          g.fillEllipse(mx, my - 6, 8, 5);
        }
        // 藤蔓
        g.lineStyle(1, 0x3a6a2a, 0.45);
        for (let i = 0; i < 5; i++) {
          const vx = this.srand(i * 17 + 500) * w;
          const vl = 18 + this.srand(i * 17 + 501) * 28;
          const sw = Math.sin(t * 1.5 + i) * 3;
          g.lineBetween(vx, 0, vx + sw, vl);
        }
        // 光斑
        g.fillStyle(0xf0e080, 0.05);
        for (let i = 0; i < 4; i++) {
          const lx = this.srand(i * 19 + 600) * w;
          const ly = groundY + this.srand(i * 19 + 601) * (h * 0.25);
          g.fillEllipse(lx, ly, 18 + this.srand(i) * 14, 9);
        }
        break;
      }
      case 'desert': {
        // 烈日
        g.fillStyle(0xf0d040, 0.9); g.fillCircle(w * 0.8, h * 0.1, 28);
        g.fillStyle(0xf0d040, 0.1); g.fillCircle(w * 0.8, h * 0.1, 50);
        // 沙丘
        g.fillStyle(0xd8c070, 0.45); g.fillEllipse(w * 0.3, groundY, 240, 32);
        g.fillStyle(0xc8b060, 0.35); g.fillEllipse(w * 0.75, groundY, 190, 22);
        // 仙人掌
        for (let i = 0; i < 3; i++) {
          const cx = this.srand(i * 23 + 700) * w;
          const cy = groundY + 5 + this.srand(i * 23 + 701) * (h * 0.12);
          const ch = 20 + this.srand(i * 23 + 702) * 14;
          g.fillStyle(0x4a8a3a, 0.75);
          g.fillRect(cx - 3, cy - ch, 6, ch);
          g.fillRect(cx - 10, cy - ch * 0.6, 7, 4);
          g.fillRect(cx - 10, cy - ch * 0.6 - 8, 4, 12);
          g.fillRect(cx + 3, cy - ch * 0.4, 7, 4);
          g.fillRect(cx + 6, cy - ch * 0.4 - 6, 4, 10);
        }
        // 岩石
        for (let i = 0; i < 4; i++) {
          const rx = this.srand(i * 29 + 800) * w;
          const ry = groundY + 10 + this.srand(i * 29 + 801) * (h * 0.2);
          const rs = 4 + this.srand(i * 29 + 802) * 7;
          g.fillStyle(0x8a7a60, 0.6); g.fillEllipse(rx, ry, rs * 1.5, rs);
        }
        break;
      }
      case 'swamp': {
        // 水塘
        for (let i = 0; i < 3; i++) {
          const px = this.srand(i * 31 + 900) * w;
          const py = groundY + 15 + this.srand(i * 31 + 901) * (h * 0.2);
          const pr = 18 + this.srand(i * 31 + 902) * 28;
          g.fillStyle(0x2a3a2a, 0.45); g.fillEllipse(px, py, pr * 2, pr * 0.5);
          const bt = (t * 0.5 + i) % 3;
          if (bt < 1) { g.fillStyle(0x5a7a5a, 0.3); g.fillCircle(px + Math.sin(i * 7) * 10, py - bt * 8, 2); }
        }
        // 芦苇
        g.lineStyle(1.5, 0x5a6a3a, 0.55);
        for (let i = 0; i < 10; i++) {
          const rx = this.srand(i * 37 + 1000) * w;
          const ry = groundY + 3 + this.srand(i * 37 + 1001) * (h * 0.1);
          const rh = 14 + this.srand(i * 37 + 1002) * 14;
          const sw = Math.sin(t * 1.5 + i * 0.7) * 3;
          g.lineBetween(rx, ry, rx + sw, ry - rh);
          g.fillStyle(0x6a5a3a, 0.5); g.fillEllipse(rx + sw, ry - rh - 3, 3, 5);
        }
        // 枯树
        for (let i = 0; i < 2; i++) {
          const tx = this.srand(i * 41 + 1100) * w;
          const th = 28 + this.srand(i * 41 + 1101) * 18;
          g.lineStyle(2, 0x4a4a3a, 0.55);
          g.lineBetween(tx, groundY, tx, groundY - th);
          g.lineBetween(tx, groundY - th * 0.7, tx - 10, groundY - th * 0.9);
          g.lineBetween(tx, groundY - th * 0.5, tx + 8, groundY - th * 0.75);
        }
        // 雾气
        g.fillStyle(0x8a9a8a, 0.05);
        for (let i = 0; i < 3; i++) {
          const mx = ((t * 6 + i * 200) % (w + 200)) - 100;
          g.fillEllipse(mx, groundY + 10 + i * 15, 75, 14);
        }
        break;
      }
      case 'tundra': {
        // 雪地覆盖
        g.fillStyle(0xe0e8f0, 0.25); g.fillRect(0, groundY, w, h * 0.3);
        // 极光
        for (let i = 0; i < 3; i++) {
          const ay = h * 0.07 + i * h * 0.055;
          const ac = [0x40e080, 0x6080e0, 0xa060d0][i];
          g.fillStyle(ac, 0.05 + Math.sin(t * 0.5 + i) * 0.02);
          g.fillRect(0, ay + Math.sin(t * 0.3 + i * 2) * 5, w, h * 0.035);
        }
        // 松树
        for (let i = 0; i < 4; i++) {
          const px = this.srand(i * 43 + 1200) * w;
          const py = groundY + 3;
          const ph = 22 + this.srand(i * 43 + 1201) * 18;
          g.fillStyle(0x4a3a2a, 0.65); g.fillRect(px - 2, py - ph * 0.3, 4, ph * 0.3);
          g.fillStyle(0x2a4a3a, 0.75);
          for (let j = 0; j < 3; j++) {
            const ty = py - ph * 0.3 - j * ph * 0.22;
            const tw = 11 - j * 3;
            g.fillTriangle(px - tw, ty, px, ty - ph * 0.25, px + tw, ty);
          }
          g.fillStyle(0xe0e8f0, 0.4);
          g.fillTriangle(px - 4, py - ph * 0.74, px, py - ph * 0.85, px + 4, py - ph * 0.74);
        }
        // 冰晶
        for (let i = 0; i < 5; i++) {
          const ix = this.srand(i * 47 + 1300) * w;
          const iy = groundY + 8 + this.srand(i * 47 + 1301) * (h * 0.2);
          const is = 3 + this.srand(i * 47 + 1302) * 5;
          g.fillStyle(0xa0d0f0, 0.35);
          g.fillTriangle(ix, iy - is, ix - is * 0.6, iy + is * 0.5, ix + is * 0.6, iy + is * 0.5);
        }
        // 飘雪
        g.fillStyle(0xffffff, 0.45);
        for (let i = 0; i < 12; i++) {
          const sx = (this.srand(i * 53 + 1400) * w + t * 10 * (1 + this.srand(i) * 0.5)) % w;
          const sy = (this.srand(i * 53 + 1401) * h + t * 15 * (1 + this.srand(i + 50) * 0.5)) % h;
          g.fillCircle(sx, sy, 1.5);
        }
        break;
      }
      case 'volcano': {
        // 地平线熔岩光
        g.fillStyle(0xe04010, 0.07); g.fillRect(0, groundY - 18, w, 22);
        // 熔岩池
        for (let i = 0; i < 3; i++) {
          const lx = this.srand(i * 59 + 1500) * w;
          const ly = groundY + 15 + this.srand(i * 59 + 1501) * (h * 0.2);
          const lr = 14 + this.srand(i * 59 + 1502) * 18;
          g.fillStyle(0xe06020, 0.12); g.fillEllipse(lx, ly, lr * 2.5, lr);
          g.fillStyle(0xe04010, 0.65); g.fillEllipse(lx, ly, lr * 1.5, lr * 0.4);
          g.fillStyle(0xf0a030, 0.45 + Math.sin(t * 2 + i) * 0.12);
          g.fillEllipse(lx, ly, lr * 0.8, lr * 0.2);
        }
        // 黑岩
        for (let i = 0; i < 5; i++) {
          const rx = this.srand(i * 61 + 1600) * w;
          const ry = groundY + 5 + this.srand(i * 61 + 1601) * (h * 0.25);
          const rs = 5 + this.srand(i * 61 + 1602) * 9;
          g.fillStyle(0x2a2a2a, 0.7);
          g.fillTriangle(rx - rs, ry + rs * 0.5, rx, ry - rs, rx + rs, ry + rs * 0.5);
        }
        // 火星
        for (let i = 0; i < 10; i++) {
          const ex = this.srand(i * 67 + 1700) * w;
          const speed = 10 + this.srand(i * 67 + 1701) * 20;
          const ey = groundY - ((t * speed + this.srand(i * 67 + 1702) * h) % groundY);
          const ec = [0xf0a030, 0xe06020, 0xf0c040][i % 3];
          g.fillStyle(ec, 0.35 + Math.sin(t * 3 + i) * 0.15);
          g.fillCircle(ex + Math.sin(t + i) * 5, ey, 1.5);
        }
        // 烟
        g.fillStyle(0x4a4a4a, 0.05);
        for (let i = 0; i < 3; i++) {
          const sx = this.srand(i * 71 + 1800) * w;
          const sy = h * 0.1 + Math.sin(t * 0.3 + i * 2) * 10;
          g.fillEllipse(sx, sy, 38, 18);
        }
        // 地裂
        g.lineStyle(1, 0xe04010, 0.18);
        for (let i = 0; i < 3; i++) {
          const cx = this.srand(i * 73 + 1900) * w;
          const cy = groundY + 10 + this.srand(i * 73 + 1901) * (h * 0.2);
          g.lineBetween(cx, cy, cx + 15, cy + 5);
          g.lineBetween(cx + 15, cy + 5, cx + 25, cy - 3);
        }
        break;
      }
    }
  }

  private drawSquad(baseX: number): void {
    const g = this.gfx;
    const groundY = this.scale.height * 0.7 - 8;
    const t = this.time.now / 1000;

    for (let i = 0; i < this.squad.length; i++) {
      const x = baseX - i * 22;
      const y = groundY + Math.sin(t * 4 + i) * 2;
      // 阴影
      g.fillStyle(0x000000, 0.15);
      g.fillEllipse(x, y + 6, 12, 4);
      const sp = this.squadSprites[i];
      if (!sp) continue;
      const sc = this.unitScale(this.squad[i].def.size);
      sp.setVisible(true);
      sp.setScale(sc);
      sp.setFlipX(false);
      sp.setPosition(x, y - 6 * sc + 4);
    }
  }

  /* ── 战斗渲染 ── */

  private drawBattle(): void {
    if (!this.battle) return;
    const g = this.gfx;
    const w = this.scale.width, h = this.scale.height;
    const groundY = h * 0.65;

    // 战场暗化
    g.fillStyle(0x000000, 0.3);
    g.fillRect(0, 0, w, h);

    // 战场地面的群落色带
    const biomeGround: Record<string, number> = {
      grassland: 0x4a7a2c, forest: 0x2a4a1c, desert: 0xc0a050,
      swamp: 0x3a4a2a, tundra: 0xb0c0d0, volcano: 0x2a1515, void: 0x2a1a3e,
    };
    g.fillStyle(biomeGround[this.biome] ?? 0x4a7a2c, 0.4);
    g.fillRect(0, groundY + 15, w, h - groundY - 15);
    g.fillStyle(0xffffff, 0.06);
    g.fillRect(0, groundY + 15, w, 2);

    this.fgGfx.clear();

    const players = this.battle.units.filter(u => u.side === 'player');
    const enemies = this.battle.units.filter(u => u.side === 'enemy');
    this.unitPos.clear();

    // 玩家单位（左侧，朝右）
    players.forEach((u, i) => {
      const x = 80 + i * 55;
      const y = groundY - 15;
      this.unitPos.set(u, { x, y });
      this.drawBattleUnit(u, x, y, 1);
    });

    // 敌方单位（右侧，朝左）
    enemies.forEach((u, i) => {
      const x = w - 80 - i * 55;
      const y = groundY - 15;
      this.unitPos.set(u, { x, y });
      this.drawBattleUnit(u, x, y, -1);
    });

    // 回合 + 速度
    const spdTxt = this.battle.speedMult === 1 ? '1×' : this.battle.speedMult === 2 ? '2×' : '4×';
    this.elInfo.textContent = `回合 ${this.battle.round}  速度 ${spdTxt}  (1/2/3切换)`;
    this.elCtrl.textContent = 'ESC撤退';
  }

  private drawBattleUnit(u: BattleUnit, x: number, y: number, dir: number): void {
    const g = this.gfx, fg = this.fgGfx;
    const s = u.size;
    const sc = this.unitScale(s);
    const t = this.time.now / 1000;
    const sp = this.getBattleSprite(u);

    if (!u.alive) {
      sp.setVisible(false);
      g.fillStyle(0x444444, 0.3);
      g.fillEllipse(x, y + s * 0.3, s * 1.2, s * 0.3);
      return;
    }

    const lunge = u.attackAnim > 0 ? dir * 10 * (u.attackAnim / 0.3) : 0;
    const dx = x + lunge;
    const bob = Math.sin(t * 4 + x) * 1.5;
    const cy = y - 8 * sc + s * 0.4 + bob; // 精灵中心（脚落在 y 附近）

    // 阴影
    g.fillStyle(0x000000, 0.18);
    g.fillEllipse(dx, y + s * 0.4, sc * 13, sc * 4);

    // 精灵本体
    sp.setVisible(true);
    sp.setFrame(this.unitFrame(u.name));
    sp.setScale(sc);
    sp.setFlipX(dir < 0);
    sp.setPosition(dx, cy);
    if (u.flashTimer > 0 && Math.floor(u.flashTimer * 20) % 2 === 0) sp.setTint(0xffffff);
    else sp.clearTint();

    // 狂暴光环
    if (u.enraged) {
      fg.lineStyle(1.5, 0xff4040, 0.45 + Math.sin(t * 5) * 0.15);
      fg.strokeCircle(dx, cy, sc * 9);
    }
    // 中毒
    if (u.poisonTurns > 0) {
      fg.fillStyle(0x80ff40, 0.35 + Math.sin(t * 4) * 0.12);
      fg.fillCircle(dx - sc * 4, cy - sc * 6, 3);
      fg.fillCircle(dx + sc * 2, cy - sc * 8, 2);
    }
    // 缠网
    if (u.webTurns > 0) {
      fg.lineStyle(0.7, 0xcccccc, 0.35);
      for (let i = 0; i < 3; i++)
        fg.lineBetween(dx - sc * 7, cy - sc * 4 + i * sc * 4, dx + sc * 7, cy - sc * 4 + i * sc * 4);
    }

    // HP 条（精灵上方）
    const barW = Math.max(sc * 16, 26), barH = 4;
    const bx = dx - barW / 2, by = cy - 8 * sc - 8;
    fg.fillStyle(0x000000, 0.55);
    fg.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
    const hpPct = Math.max(0, u.hp / u.maxHp);
    const hpColor = hpPct > 0.5 ? 0x50c050 : hpPct > 0.25 ? 0xd0c040 : 0xe04040;
    fg.fillStyle(hpColor, 1);
    fg.fillRect(bx, by, barW * hpPct, barH);
  }

  /* ── 精灵辅助 ── */

  private unitFrame(name: string): number {
    if (UNIT_FRAME[name] !== undefined) return UNIT_FRAME[name];
    if (name.startsWith('战士')) return 140; // 蜜蜂兵虫
    return 141; // 兜底甲虫
  }

  private unitScale(size: number): number {
    return Phaser.Math.Clamp(size * 0.25, 1.4, 4.5);
  }

  private getBattleSprite(u: BattleUnit): Phaser.GameObjects.Sprite {
    let sp = this.battleSprites.get(u);
    if (!sp) {
      sp = this.add.sprite(0, 0, TEX.creatures, this.unitFrame(u.name));
      sp.setDepth(5);
      this.battleSprites.set(u, sp);
    }
    return sp;
  }

  private clearBattleSprites(): void {
    for (const sp of this.battleSprites.values()) sp.destroy();
    this.battleSprites.clear();
  }
}
