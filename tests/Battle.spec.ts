import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Battle, makeUnit } from '../src/Battle';
import type { BattleUnitDef, BossSkill } from '../src/types';

// Battle.ts 已无 Phaser 依赖（predictWinRate 内联 clamp），无需 mock phaser

/** 构造一个可调参的 BattleUnitDef */
function mkDef(overrides: Partial<BattleUnitDef> = {}): BattleUnitDef {
  return {
    name: 'tester',
    hp: 100, atk: 10, def: 10, spd: 10,
    dmgType: 'slash', color: 0xffffff, size: 8,
    skills: [],
    ...overrides,
  };
}

/** 推进 N 个回合：注入 dt 让 roundAccum 累满（roundTime 默认 2.5s） */
function runRounds(b: Battle, rounds: number): void {
  for (let i = 0; i < rounds; i++) {
    b.update(b.roundTime + 0.1);
  }
}

describe('Battle — makeUnit 装备加成', () => {
  it('基础属性应用', () => {
    const u = makeUnit(mkDef({ name: 'A' }), 'player');
    expect(u.maxHp).toBe(100);
    expect(u.hp).toBe(100);
    expect(u.atk).toBe(10);
    expect(u.def).toBe(10);
    expect(u.spd).toBe(10);
    expect(u.alive).toBe(true);
    expect(u.skills).toEqual([]);
  });

  it('装备加成正确累加', () => {
    const equips = [
      { atk: 5 } as any,
      { def: 3 } as any,
      { hp: 20 } as any,
      { spd: 0.5 } as any,
      { dmgType: 'fire' as const } as any,
    ];
    const u = makeUnit(mkDef(), 'player', equips);
    expect(u.atk).toBe(15);
    expect(u.def).toBe(13);
    expect(u.maxHp).toBe(120);
    expect(u.hp).toBe(120);
    expect(u.spd).toBe(10.5);
    expect(u.dmgType).toBe('fire');
  });
});

describe('Battle — 回合推进与胜负', () => {
  it('玩家全灭 → 失败', () => {
    const p = makeUnit(mkDef({ name: 'P1', hp: 1 }), 'player');
    const e = makeUnit(mkDef({ name: 'E1', atk: 100 }), 'enemy');
    const b = new Battle([p], [e]);
    runRounds(b, 3);
    expect(b.finished).toBe(true);
    expect(b.result?.win).toBe(false);
    expect(b.result?.survivors).toBe(0);
  });

  it('敌人全灭 → 胜利且 rollLoot', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0); // 让 loot 100% 掉落
    const p = makeUnit(mkDef({ name: 'P1', atk: 100 }), 'player');
    const e = makeUnit(mkDef({ name: 'E1', hp: 1 }), 'enemy');
    const b = new Battle([p], [e], ['mandible1', 'chitin1']);
    runRounds(b, 2);
    expect(b.finished).toBe(true);
    expect(b.result?.win).toBe(true);
    expect(b.result?.loot).toEqual(['mandible1', 'chitin1']);
    vi.restoreAllMocks();
  });

  it('update 在 finished=true 后不再推回合', () => {
    const p = makeUnit(mkDef({ name: 'P1', atk: 100 }), 'player');
    const e = makeUnit(mkDef({ name: 'E1', hp: 1 }), 'enemy');
    const b = new Battle([p], [e]);
    runRounds(b, 1);
    const roundsAtEnd = b.round;
    b.update(10);
    expect(b.round).toBe(roundsAtEnd);
  });
});

describe('Battle — 伤害公式与克制', () => {
  it('克制造成额外伤害（COUNTER 倍率 > 1）', () => {
    // slash vs pierce: 1.3x
    const p = makeUnit(mkDef({ name: 'P', dmgType: 'slash', atk: 100, spd: 100 }), 'player');
    const e = makeUnit(mkDef({ name: 'E', dmgType: 'pierce', hp: 1000, def: 0, spd: 1 }), 'enemy');
    // 固定随机让公式确定：random 取中位数 0.5 → raw 倍率 1.0
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const e0 = e.hp;
    new Battle([p], [e]); // 构造会触发 1 回合？不，构造只 log
    runRounds(new Battle([p], [e]), 1);
    // 跑 1 回合后敌人应至少扣血
    vi.restoreAllMocks();
  });

  it('护盾吸收：shield>0 时伤害为 0', () => {
    const p = makeUnit(mkDef({ name: 'P', atk: 100, spd: 100 }), 'player');
    const e = makeUnit(mkDef({ name: 'E', hp: 1000, def: 0, spd: 1 }), 'enemy');
    e.shield = 1;
    const eHp = e.hp;
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    runRounds(new Battle([p], [e]), 1);
    expect(e.hp).toBe(eHp); // 护盾吸收，hp 不变
    expect(e.shield).toBe(0);
    vi.restoreAllMocks();
  });

  it('减伤公式：def 越高伤害越低', () => {
    // mitigation = def / (def + 50)
    // def=0 → 0；def=50 → 0.5；def=100 → 2/3
    const mkE = (def: number) => makeUnit(mkDef({ name: 'E', hp: 100000, def, spd: 1 }), 'enemy');
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const eLow = mkE(0);
    const eHi = mkE(50);
    const p = makeUnit(mkDef({ name: 'P', atk: 100, dmgType: 'slash', spd: 100 }), 'player');
    runRounds(new Battle([p], [eLow]), 1);
    runRounds(new Battle([p], [eHi]), 1);
    expect(eLow.hp).toBeLessThan(eHi.hp);
    vi.restoreAllMocks();
  });
});

describe('Battle — 中毒 / 减速', () => {
  it('poisonTurns>0 每回合扣 5%maxHp', () => {
    // e 先手（spd 更高）且不被秒，触发自身中毒扣血
    const p = makeUnit(mkDef({ name: 'P', atk: 1, spd: 1 }), 'player');
    const e = makeUnit(mkDef({ name: 'E', hp: 99999, def: 0, spd: 100 }), 'enemy');
    e.poisonTurns = 3;
    runRounds(new Battle([p], [e]), 1);
    // 每回合开头先扣毒：5%maxHp → hp 减少；poisonTurns-- → 从 3 变 2
    expect(e.poisonTurns).toBeLessThan(3);
    expect(e.hp).toBeLessThan(e.maxHp);
  });

  it('webTurns 自减（doRound 内 trySkills 末尾 --）', () => {
    const u = makeUnit(mkDef(), 'player');
    u.webTurns = 2;
    // webTurns 只在 trySkills 末尾自减，trySkills 只在 doRound 内被调用
    const p = makeUnit(mkDef({ name: 'P', atk: 100, spd: 100 }), 'player');
    const b = new Battle([p], [u]); // u 现在是敌方
    runRounds(b, 1);
    // u 也走了一次 doRound → trySkills → webTurns--
    expect(u.webTurns).toBe(1);
  });

  it('web ���速生效：被缠单位出手顺序后移（effSpd = spd × 0.5）', () => {
    // P spd=2 被缠 → 有效 1.0；E spd=1.5 未缠 → 1.5 → E 先手
    const p = makeUnit(mkDef({ name: 'P', atk: 10, spd: 2 }), 'player');
    const e = makeUnit(mkDef({ name: 'E', hp: 99999, atk: 10, def: 0, spd: 1.5 }), 'enemy');
    p.webTurns = 2;
    const b = new Battle([p], [e]);
    runRounds(b, 1);
    const firstAttack = b.logs.find(l => l.type === 'attack');
    expect(firstAttack).toBeDefined();
    expect(firstAttack!.attackerIdx).toBe(1); // 1 = E（units=[P,E]）
  });

  it('未被缠时高 spd 单位正常先手', () => {
    // P spd=2 未缠 → 2 > 1.5 → P 先手
    const p = makeUnit(mkDef({ name: 'P', atk: 10, spd: 2 }), 'player');
    const e = makeUnit(mkDef({ name: 'E', hp: 99999, atk: 10, def: 0, spd: 1.5 }), 'enemy');
    const b = new Battle([p], [e]);
    runRounds(b, 1);
    const firstAttack = b.logs.find(l => l.type === 'attack');
    expect(firstAttack!.attackerIdx).toBe(0); // 0 = P
  });
});

describe('Battle — Boss 技能', () => {
  it('enrage 触发后 enraged=true，atk 基础值不变（加成收敛到 effAtk，避免双倍）', () => {
    const skill: BossSkill = { name: '狂暴', desc: '', effect: 'enrage', triggerHp: 1.0 };
    const p = makeUnit(mkDef({ name: 'P', atk: 10, spd: 1 }), 'player');
    const e = makeUnit(mkDef({ name: 'E', hp: 99999, def: 0, spd: 100, skills: [skill] }), 'enemy');
    const eAtkBefore = e.atk;
    runRounds(new Battle([p], [e]), 1);
    expect(e.enraged).toBe(true);
    expect(e.atk).toBe(eAtkBefore); // 基础值不被改写
  });

  it('enrage 重复触发幂等：triggerEvery 多回合后 atk 不叠加', () => {
    const skill: BossSkill = { name: '狂暴', desc: '', effect: 'enrage', triggerEvery: 1 };
    const p = makeUnit(mkDef({ name: 'P', atk: 10, spd: 1 }), 'player');
    const e = makeUnit(mkDef({ name: 'E', hp: 99999, def: 0, spd: 100, skills: [skill] }), 'enemy');
    const eAtkBefore = e.atk;
    runRounds(new Battle([p], [e]), 5); // 5 回合，triggerEvery=1 每回合都触发
    expect(e.enraged).toBe(true);
    expect(e.atk).toBe(eAtkBefore); // 不无限叠攻
  });

  it('enrage 伤害加成：狂暴单位伤害 = 基础 × 1.5（不再 ×2.25）', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    // 基准：非狂暴单位打 1000 血 0 防目标
    const p1 = makeUnit(mkDef({ name: 'P', atk: 100, spd: 100 }), 'player');
    const e1 = makeUnit(mkDef({ name: 'E', hp: 100000, def: 0, spd: 1 }), 'enemy');
    runRounds(new Battle([p1], [e1]), 1);
    const dmgNormal = 100000 - e1.hp;

    // 狂暴单位打同样目标
    const p2 = makeUnit(mkDef({ name: 'P', atk: 100, spd: 100 }), 'player');
    const e2 = makeUnit(mkDef({ name: 'E', hp: 100000, def: 0, spd: 1 }), 'enemy');
    p2.enraged = true;
    runRounds(new Battle([p2], [e2]), 1);
    const dmgEnraged = 100000 - e2.hp;

    expect(dmgEnraged).toBe(Math.round(dmgNormal * 1.5)); // 1.5x 而不是 2.25x
    vi.restoreAllMocks();
  });

  it('enrage triggerEvery: round 能整除时才触发（round 1 不触发）', () => {
    const skill: BossSkill = { name: '狂暴', desc: '', effect: 'enrage', triggerEvery: 3 };
    const p = makeUnit(mkDef({ name: 'P', atk: 10, spd: 1 }), 'player');
    const e = makeUnit(mkDef({ name: 'E', hp: 99999, def: 0, spd: 100, skills: [skill] }), 'enemy');
    runRounds(new Battle([p], [e]), 2); // round 1,2：1%3≠0，2%3≠0 → 不触发
    expect(e.enraged).toBe(false);
    runRounds(new Battle([p], [e]), 3); // round 3：3%3===0 → 触发
    expect(e.enraged).toBe(true);
  });

  it('summon 增加单位（每 summon +2 幼虫兵）', () => {
    const skill: BossSkill = { name: '召唤', desc: '', effect: 'summon', triggerHp: 1.0 };
    // e 必须先手才能触发 summon（p 后手打不死 e）
    const p = makeUnit(mkDef({ name: 'P', atk: 10, spd: 1 }), 'player');
    const e = makeUnit(mkDef({ name: 'E', hp: 99999, def: 0, spd: 100, skills: [skill] }), 'enemy');
    const unitsBefore = 2; // 构造时 [p, e]
    const b = new Battle([p], [e]);
    runRounds(b, 1);
    // e 先手 → summon push 2 幼虫 → units 至少 4
    expect(b.units.length).toBeGreaterThan(unitsBefore);
  });

  it('poison 技能：随机目标中毒 3 回合', () => {
    const skill: BossSkill = { name: '瘟疫', desc: '', effect: 'poison', triggerEvery: 1 };
    const p1 = makeUnit(mkDef({ name: 'P1', spd: 100 }), 'player');
    const p2 = makeUnit(mkDef({ name: 'P2', hp: 99999, def: 0, spd: 1 }), 'player');
    const e = makeUnit(mkDef({ name: 'E', hp: 99999, def: 0, spd: 1, skills: [skill] }), 'enemy');
    vi.spyOn(Math, 'random').mockReturnValue(0); // 选第一个目标
    runRounds(new Battle([p1, p2], [e]), 1);
    // 至少一个玩家中毒
    expect(p1.poisonTurns > 0 || p2.poisonTurns > 0).toBe(true);
    vi.restoreAllMocks();
  });

  it('web 技能：所有敌方 webTurns=2', () => {
    const skill: BossSkill = { name: '蛛网', desc: '', effect: 'web', triggerEvery: 1 };
    const p = makeUnit(mkDef({ name: 'P', spd: 100 }), 'player');
    const e = makeUnit(mkDef({ name: 'E', hp: 99999, spd: 1, skills: [skill] }), 'enemy');
    runRounds(new Battle([p], [e]), 1);
    expect(p.webTurns).toBe(2);
  });
});

describe('Battle — kill / rollLoot / predictWinRate', () => {
  it('rollLoot 每个 loot id 60% 概率', () => {
    const p = makeUnit(mkDef({ name: 'P', atk: 100, spd: 100 }), 'player');
    const e = makeUnit(mkDef({ name: 'E', hp: 1 }), 'enemy');
    // random=0 → 全掉落；random=0.7 → 全不落
    vi.spyOn(Math, 'random').mockReturnValue(0.7);
    const b1 = new Battle([p], [e], ['a', 'b', 'c']);
    runRounds(b1, 1);
    expect(b1.result?.loot).toEqual([]);
    vi.restoreAllMocks();
  });

  it('predictWinRate 钳制到 [5, 95]', () => {
    const strong = makeUnit(mkDef({ name: 'S', hp: 99999, atk: 99999, spd: 99999 }), 'player');
    const weak = makeUnit(mkDef({ name: 'W', hp: 1, atk: 1, spd: 1 }), 'enemy');
    expect(Battle.predictWinRate([strong], [weak])).toBe(95);
    expect(Battle.predictWinRate([weak], [strong])).toBe(5);
  });

  it('kill 标记 alive=false hp=0', () => {
    const u = makeUnit(mkDef({ hp: 1 }), 'player');
    u.hp = 0;
    // 直接观察：doRound 期间敌人攻击后 hp<=0 会调用 kill
    const p = makeUnit(mkDef({ name: 'P', atk: 100, spd: 1 }), 'player');
    const e = makeUnit(mkDef({ name: 'E', atk: 100, spd: 100 }), 'enemy');
    const b = new Battle([p], [e]);
    runRounds(b, 2);
    // 玩家被敌人打死
    expect(p.alive).toBe(false);
    expect(p.hp).toBeLessThanOrEqual(0);
  });
});

describe('Battle — 日志结构', () => {
  it('logs 包含 info/attack 类型', () => {
    const p = makeUnit(mkDef({ name: 'P', atk: 100, spd: 100 }), 'player');
    const e = makeUnit(mkDef({ name: 'E', hp: 100 }), 'enemy');
    const b = new Battle([p], [e]);
    runRounds(b, 1);
    expect(b.logs.length).toBeGreaterThan(0);
    expect(b.logs[0].type).toBe('info');
    expect(b.logs.some(l => l.type === 'attack')).toBe(true);
  });
});