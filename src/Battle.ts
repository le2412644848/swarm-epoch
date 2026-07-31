import { BattleUnitDef, BossSkill, DamageType, EquipDef } from './types';

/* 克制环: slash > shell(=def高) > pierce > soft(=hp低) > slash
   简化为 dmgType 对特定目标的倍率 */
const COUNTER: Record<DamageType, Partial<Record<DamageType, number>>> = {
  slash:  { pierce: 1.3 },
  pierce: { slash: 1.3 },
  acid:   { slash: 1.3, pierce: 1.2 },
  fire:   { acid: 1.3 },
  ice:    { fire: 1.3 },
  psionic:{},
};

/** enrage 加成倍率（统一收敛到这一处，避免数值与战斗结算双份加成） */
const ENRAGE_MULT = 1.5;
/** web 减速倍率（缠住时速度减半） */
const WEB_MULT = 0.5;

/** 有效攻击力：enrage 加成统一在这里算，任何攻击路径（普攻/技能/召唤）都走它 */
function effAtk(u: BattleUnit): number {
  return u.atk * (u.enraged ? ENRAGE_MULT : 1);
}
/** 有效速度：enrage 提速 + web 减速，统一在这里算，供出手排序使用 */
function effSpd(u: BattleUnit): number {
  return u.spd * (u.enraged ? ENRAGE_MULT : 1) * (u.webTurns > 0 ? WEB_MULT : 1);
}

export interface BattleUnit {
  name: string;
  maxHp: number;
  hp: number;
  atk: number;
  def: number;
  spd: number;
  dmgType: DamageType;
  color: number;
  size: number;
  side: 'player' | 'enemy';
  skills: BossSkill[];
  alive: boolean;
  // 状态
  poisonTurns: number;
  webTurns: number;
  enraged: boolean;
  shield: number;      // 护盾层数（吸收首次伤害）
  critBonus: number;   // 额外暴击率
  // 动画
  flashTimer: number;
  attackAnim: number;
}

export interface BattleLog {
  round: number;
  text: string;
  type: 'attack' | 'skill' | 'death' | 'info' | 'loot';
  /** 结构化数据，供渲染层生成浮动数字/技能横幅/震屏 */
  targetIdx?: number;
  damage?: number;
  isCrit?: boolean;
  /** 克制命中（与暴击区分，供渲染层显示“克制!”） */
  isCounter?: boolean;
  /** 攻击者索引（供渲染层前冲动画/震屏参考） */
  attackerIdx?: number;
  skillName?: string;
  /** 技能释放方（供横幅着色） */
  skillSide?: 'player' | 'enemy';
  /** 是否 Boss 技能（供全屏闪色）——只有 Boss 拥有技能 */
  isBoss?: boolean;
}

export interface BattleResult {
  win: boolean;
  rounds: number;
  loot: string[];
  survivors: number;
}

export function makeUnit(def: BattleUnitDef, side: 'player' | 'enemy', equips: EquipDef[] = []): BattleUnit {
  let atk = def.atk, defv = def.def, hp = def.hp, spd = def.spd;
  let dmgType = def.dmgType;
  for (const e of equips) {
    atk += e.atk ?? 0;
    defv += e.def ?? 0;
    hp += e.hp ?? 0;
    spd += e.spd ?? 0;
    if (e.dmgType) dmgType = e.dmgType;
  }
  return {
    name: def.name, maxHp: hp, hp, atk, def: defv, spd,
    dmgType, color: def.color, size: def.size, side,
    skills: def.skills ?? [], alive: true,
    poisonTurns: 0, webTurns: 0, enraged: false,
    shield: 0, critBonus: 0,
    flashTimer: 0, attackAnim: 0,
  };
}

export class Battle {
  units: BattleUnit[] = [];
  round = 0;
  logs: BattleLog[] = [];
  finished = false;
  result: BattleResult | null = null;
  private lootTable: string[];
  private roundAccum = 0;
  /** 每回合真实秒数 */
  roundTime = 2.5;
  speedMult = 1;
  onEvent: ((log: BattleLog) => void) | null = null;

  constructor(
    playerUnits: BattleUnit[],
    enemyUnits: BattleUnit[],
    lootTable: string[] = [],
  ) {
    this.units = [...playerUnits, ...enemyUnits];
    this.lootTable = lootTable;
    this.log('info', '战斗开始！');
  }

  private log(type: BattleLog['type'], text: string, extra?: Partial<BattleLog>): void {
    const entry: BattleLog = { round: this.round, text, type, ...extra };
    this.logs.push(entry);
    this.onEvent?.(entry);
  }

  /** 每帧调用，累积时间推进回合 */
  update(dt: number): void {
    if (this.finished) return;
    this.roundAccum += dt * this.speedMult;
    // 更新动画计时器
    for (const u of this.units) {
      if (u.flashTimer > 0) u.flashTimer -= dt;
      if (u.attackAnim > 0) u.attackAnim -= dt;
    }
    if (this.roundAccum >= this.roundTime) {
      this.roundAccum -= this.roundTime;
      this.doRound();
    }
  }

  private aliveUnits(side: 'player' | 'enemy'): BattleUnit[] {
    return this.units.filter(u => u.alive && u.side === side);
  }

  private doRound(): void {
    this.round++;
    const all = [...this.units].filter(u => u.alive)
      .sort((a, b) => effSpd(b) - effSpd(a));

    for (const u of all) {
      if (!u.alive) continue;

      // 中毒伤害
      if (u.poisonTurns > 0) {
        const dmg = Math.ceil(u.maxHp * 0.05);
        u.hp -= dmg;
        u.poisonTurns--;
        this.log('attack', `${u.name} 受到中毒伤害 ${dmg}`);
        if (u.hp <= 0) { this.kill(u); continue; }
      }

      // Boss 技能
      this.trySkills(u);
      if (!u.alive) continue;

      // 普通攻击
      const enemies = this.aliveUnits(u.side === 'player' ? 'enemy' : 'player');
      if (enemies.length === 0) continue;
      const target = this.pickTarget(u, enemies);
      this.doAttack(u, target);
    }

    // 检查胜负
    if (this.aliveUnits('player').length === 0) this.end(false);
    else if (this.aliveUnits('enemy').length === 0) this.end(true);
  }

  private pickTarget(attacker: BattleUnit, enemies: BattleUnit[]): BattleUnit {
    // 优先克制目标，其次最低HP
    let best = enemies[0];
    let bestScore = -1;
    for (const e of enemies) {
      const counter = COUNTER[attacker.dmgType]?.[e.dmgType] ?? 1;
      const hpScore = 1 - e.hp / e.maxHp;
      const score = counter * 2 + hpScore;
      if (score > bestScore) { bestScore = score; best = e; }
    }
    return best;
  }

  private doAttack(attacker: BattleUnit, target: BattleUnit): void {
    const counter = COUNTER[attacker.dmgType]?.[target.dmgType] ?? 1;
    const atkPower = effAtk(attacker);
    const isCounter = counter > 1;
    const isCrit = isCounter || Math.random() < attacker.critBonus;
    const critMult = isCrit ? 1.5 : 1;
    const raw = atkPower * counter * critMult * (0.85 + Math.random() * 0.3);
    const mitigation = target.def / (target.def + 50);
    let dmg = Math.max(1, Math.round(raw * (1 - mitigation)));

    // 护盾吸收
    if (target.shield > 0) {
      target.shield--;
      this.log('info', `${target.name} 的灵能护盾吸收了攻击！`, { targetIdx: this.units.indexOf(target), damage: 0 });
      return;
    }

    target.hp -= dmg;
    target.flashTimer = 0.3;
    attacker.attackAnim = 0.3;

    const critText = isCounter ? ' (克制!)' : isCrit ? ' (暴击!)' : '';
    const targetIdx = this.units.indexOf(target);
    this.log('attack', `${attacker.name} → ${target.name} ${dmg}伤害${critText}`, {
      targetIdx, damage: dmg, isCrit, isCounter, attackerIdx: this.units.indexOf(attacker),
    });

    if (target.hp <= 0) this.kill(target);
  }

  private trySkills(u: BattleUnit): void {
    for (const sk of u.skills) {
      let trigger = false;
      if (sk.triggerHp !== undefined && u.hp / u.maxHp <= sk.triggerHp && !u.enraged) {
        trigger = true;
      }
      if (sk.triggerEvery && this.round % sk.triggerEvery === 0) {
        trigger = true;
      }
      if (!trigger) continue;

      this.log('skill', `${u.name} 使用 【${sk.name}】！${sk.desc}`, { skillName: sk.name, skillSide: u.side, isBoss: u.skills.length > 0 });

      switch (sk.effect) {
        case 'summon': {
          const minions = u.side === 'enemy'
            ? this.makeMinions(u, 2)
            : [];
          this.units.push(...minions);
          break;
        }
        case 'enrage':
          // 只打标记，数值加成统一在 effAtk/effSpd 计算——重复触发是幂等的，不会无限叠攻
          u.enraged = true;
          break;
        case 'web': {
          const targets = this.aliveUnits(u.side === 'player' ? 'enemy' : 'player');
          for (const t of targets) t.webTurns = 2;
          break;
        }
        case 'poison': {
          const targets = this.aliveUnits(u.side === 'player' ? 'enemy' : 'player');
          if (targets.length > 0) {
            const t = targets[Math.floor(Math.random() * targets.length)];
            t.poisonTurns = 3;
          }
          break;
        }
        default: {
          // 纯伤害技能
          const targets = this.aliveUnits(u.side === 'player' ? 'enemy' : 'player');
          if (sk.aoe) {
            for (const t of targets) {
              const dmg = Math.max(1, Math.round(effAtk(u) * sk.mult * (1 - t.def / (t.def + 50))));
              t.hp -= dmg;
              t.flashTimer = 0.3;
              if (t.hp <= 0) this.kill(t);
            }
          } else if (targets.length > 0) {
            const t = targets[0];
            const dmg = Math.max(1, Math.round(effAtk(u) * sk.mult * (1 - t.def / (t.def + 50))));
            t.hp -= dmg;
            t.flashTimer = 0.3;
            if (t.hp <= 0) this.kill(t);
          }
        }
      }
    }
    // web 减速衰减
    if (u.webTurns > 0) u.webTurns--;
  }

  private makeMinions(summoner: BattleUnit, count: number): BattleUnit[] {
    const minions: BattleUnit[] = [];
    for (let i = 0; i < count; i++) {
      minions.push({
        name: '幼虫兵', maxHp: 30, hp: 30,
        atk: Math.round(effAtk(summoner) * 0.4),
        def: Math.round(summoner.def * 0.3),
        spd: 1.0, dmgType: 'pierce',
        color: 0x90a070, size: 5,
        side: summoner.side, skills: [], alive: true,
        poisonTurns: 0, webTurns: 0, enraged: false,
        shield: 0, critBonus: 0,
        flashTimer: 0, attackAnim: 0,
      });
    }
    return minions;
  }

  private kill(u: BattleUnit): void {
    u.alive = false;
    u.hp = 0;
    this.log('death', `${u.name} 被消灭了！`);
  }

  private end(win: boolean): void {
    this.finished = true;
    const survivors = this.aliveUnits('player').length;
    const loot = win ? this.rollLoot() : [];
    this.result = { win, rounds: this.round, loot, survivors };
    this.log('info', win ? `胜利！存活 ${survivors} 只虫。` : '远征队撤退了...');
    if (loot.length > 0) this.log('loot', `获得装备: ${loot.join(', ')}`);
  }

  private rollLoot(): string[] {
    const drops: string[] = [];
    for (const id of this.lootTable) {
      if (Math.random() < 0.6) drops.push(id);
    }
    return drops;
  }

  /** 预测胜率（钳制到 5%~95%，不依赖 Phaser） */
  static predictWinRate(player: BattleUnit[], enemy: BattleUnit[]): number {
    const pPower = player.reduce((s, u) => s + u.hp * u.atk * u.spd, 0);
    const ePower = enemy.reduce((s, u) => s + u.hp * u.atk * u.spd, 0);
    const pct = Math.round(pPower / (pPower + ePower) * 100);
    return Math.min(95, Math.max(5, pct));
  }
}
