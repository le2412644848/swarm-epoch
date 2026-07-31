import { describe, it, expect, beforeEach } from 'vitest';
import { SaveManager } from '../src/SaveManager';
import type { SaveData } from '../src/SaveManager';

// 测试前清空数据库（fake-indexeddb 每个测试文件独立，但同一文件内可能复用）
beforeEach(async () => {
  SaveManager.setCurrentSlot(1);
  // 清掉所有槽位
  for (let s = 1; s <= 3; s++) {
    try { await SaveManager.deleteSave(s); } catch {}
  }
});

/** 构造一个最小合法的当前版本存档（包含所有可选字段） */
function makeFullSave(overrides: Partial<SaveData> = {}): SaveData {
  return {
    version: 2,
    timestamp: Date.now(),
    gridStr: '0'.repeat(80 * 60),
    rooms: [],
    queenPos: { x: 40, y: 13 },
    depositPos: { x: 40, y: 13 },
    res: { nectar: 0, leaves: 0, seeds: 0, soil: 0, sand: 0, water: 0, fungus: 0, organic: 0 },
    antCount: 0,
    eggs: [],
    gameTime: 0,
    happiness: 50,
    phase: 0,
    phaseShown: false,
    rp: 0,
    techs: [],
    inventory: [],
    bossesKilled: [],
    eggTimer: 18,
    fungusAccum: 0,
    rpAccum: 0,
    lastRaidTime: -999,
    raidTimer: 90,
    ...overrides,
  } as SaveData;
}

/** 构造旧版本（version=1）存档，只有必填字段，没有可选的 castes/techs/factionStates 等 */
function makeLegacySave(): any {
  return {
    version: 1,
    timestamp: Date.now(),
    gridStr: '0'.repeat(80 * 60),
    rooms: [],
    queenPos: { x: 40, y: 13 },
    depositPos: { x: 40, y: 13 },
    res: { nectar: 10, leaves: 5, seeds: 0, soil: 0, sand: 0, water: 0, fungus: 0, organic: 0 },
    antCount: 3,
    eggs: [{ x: 40, y: 13, timer: 5 }],
    gameTime: 120,
    happiness: 60,
    phase: 0,
    phaseShown: false,
    rp: 0,
    techs: [],
    inventory: [],
    bossesKilled: [],
    eggTimer: 18,
    fungusAccum: 0,
    rpAccum: 0,
    lastRaidTime: -999,
    raidTimer: 90,
    // 注意：故意没有 castes/antLevels/antXp/factionStates/activeQuest/seed 等所有可选字段
  };
}

describe('SaveManager — 基础存取', () => {
  it('save 后 load 数据完整一致', async () => {
    const data = makeFullSave({ gameTime: 123, rp: 45 });
    await SaveManager.save(data);
    const loaded = await SaveManager.load();
    expect(loaded).not.toBeNull();
    expect(loaded!.version).toBe(2);
    expect(loaded!.gameTime).toBe(123);
    expect(loaded!.rp).toBe(45);
    expect(loaded!.queenPos).toEqual({ x: 40, y: 13 });
  });

  it('save 后 data 字段被深拷贝保护（修改原对象不影响存档）', async () => {
    const data = makeFullSave();
    await SaveManager.save(data);
    data.gameTime = 999999;
    const loaded = await SaveManager.load();
    expect(loaded!.gameTime).toBe(0); // 应该是初始值，不是改后的
  });

  it('空槽位 load 返回 null', async () => {
    const loaded = await SaveManager.load();
    expect(loaded).toBeNull();
  });

  it('hasSave 在 save 前后状态正确', async () => {
    expect(await SaveManager.hasSave()).toBe(false);
    await SaveManager.save(makeFullSave());
    expect(await SaveManager.hasSave()).toBe(true);
  });

  it('覆盖存档：旧数据被新数据替换', async () => {
    await SaveManager.save(makeFullSave({ rp: 10 }));
    let loaded = await SaveManager.load();
    expect(loaded!.rp).toBe(10);
    await SaveManager.save(makeFullSave({ rp: 999 }));
    loaded = await SaveManager.load();
    expect(loaded!.rp).toBe(999);
  });
});

describe('SaveManager — 多槽位', () => {
  it('三个槽位独立存取', async () => {
    await SaveManager.save(makeFullSave({ gameTime: 100 }), 1);
    await SaveManager.save(makeFullSave({ gameTime: 200 }), 2);
    await SaveManager.save(makeFullSave({ gameTime: 300 }), 3);
    expect((await SaveManager.load(1))!.gameTime).toBe(100);
    expect((await SaveManager.load(2))!.gameTime).toBe(200);
    expect((await SaveManager.load(3))!.gameTime).toBe(300);
  });

  it('deleteSave 只删除指定槽位', async () => {
    await SaveManager.save(makeFullSave(), 1);
    await SaveManager.save(makeFullSave(), 2);
    await SaveManager.deleteSave(1);
    expect(await SaveManager.hasSave(1)).toBe(false);
    expect(await SaveManager.hasSave(2)).toBe(true);
  });

  it('listSlots 返回所有槽位（含空槽 null）', async () => {
    await SaveManager.save(makeFullSave({ rp: 50 }), 1);
    await SaveManager.save(makeFullSave({ rp: 80 }), 3);
    const slots = await SaveManager.listSlots();
    expect(slots.length).toBe(3);
    expect(slots[0].data).not.toBeNull();
    expect(slots[0].data!.rp).toBe(50);
    expect(slots[1].data).toBeNull();
    expect(slots[2].data).not.toBeNull();
    expect(slots[2].data!.rp).toBe(80);
  });

  it('setCurrentSlot / getCurrentSlot 切换当前槽位', () => {
    expect(SaveManager.getCurrentSlot()).toBe(1);
    SaveManager.setCurrentSlot(2);
    expect(SaveManager.getCurrentSlot()).toBe(2);
  });
});

describe('SaveManager — 向后兼容（核心目标）', () => {
  it('旧版本（version=1）存档可正常 load，缺失字段为 undefined', async () => {
    const legacy = makeLegacySave();
    // 直接通过底层的 object store 写入（模拟存档迁移前的旧数据）
    const dbReq = indexedDB.open('swarm-epoch', 1);
    await new Promise<void>((res, rej) => {
      dbReq.onupgradeneeded = () => dbReq.result.createObjectStore('saves');
      dbReq.onsuccess = () => res();
      dbReq.onerror = () => rej(dbReq.error);
    });
    const db = dbReq.result;
    await new Promise<void>((res, rej) => {
      const tx = db.transaction('saves', 'readwrite');
      tx.objectStore('saves').put(legacy, 'slot1');
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    db.close();

    const loaded = await SaveManager.load();
    expect(loaded).not.toBeNull();
    expect(loaded!.version).toBe(1);
    // 必填字段存在
    expect(loaded!.antCount).toBe(3);
    expect(loaded!.gameTime).toBe(120);
    expect(loaded!.eggs.length).toBe(1);
    // 可选字段缺失（undefined），但 load 不抛错
    expect(loaded!.castes).toBeUndefined();
    expect(loaded!.antLevels).toBeUndefined();
    expect(loaded!.antXp).toBeUndefined();
    expect(loaded!.antNames).toBeUndefined();
    expect(loaded!.antTraits).toBeUndefined();
    expect(loaded!.mapSectors).toBeUndefined();
    expect(loaded!.factionStates).toBeUndefined();
    expect(loaded!.armies).toBeUndefined();
    expect(loaded!.crisisState).toBeUndefined();
    expect(loaded!.activeQuest).toBeUndefined();
    expect(loaded!.eventFlags).toBeUndefined();
    expect(loaded!.seed).toBeUndefined();
    expect(loaded!.isDaily).toBeUndefined();
  });

  it('v1 存档中 antCount=3 的 castes 字段缺失（消费方应能安全降级）', async () => {
    const legacy = makeLegacySave();
    const dbReq = indexedDB.open('swarm-epoch', 1);
    await new Promise<void>((res, rej) => {
      dbReq.onupgradeneeded = () => dbReq.result.createObjectStore('saves');
      dbReq.onsuccess = () => res();
      dbReq.onerror = () => rej(dbReq.error);
    });
    const db = dbReq.result;
    await new Promise<void>((res, rej) => {
      const tx = db.transaction('saves', 'readwrite');
      tx.objectStore('saves').put(legacy, 'slot1');
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
    db.close();

    const loaded = await SaveManager.load();
    // 模拟消费方代码：castes && castes[i] —— 旧存档 castes undefined 时短路 false
    const castes = loaded!.castes;
    expect(castes && castes[0]).toBeUndefined();
  });
});

describe('SaveManager — 数据形状校验', () => {
  it('save 不会丢失 rooms 数组引用', async () => {
    const rooms = [{ type: 'nursery' as any, x: 50, y: 20, w: 4, h: 3 }];
    await SaveManager.save(makeFullSave({ rooms }));
    const loaded = await SaveManager.load();
    expect(loaded!.rooms.length).toBe(1);
    expect(loaded!.rooms[0].x).toBe(50);
  });

  it('save 能处理空 inventory / bossesKilled', async () => {
    await SaveManager.save(makeFullSave({ inventory: [], bossesKilled: [] }));
    const loaded = await SaveManager.load();
    expect(loaded!.inventory).toEqual([]);
    expect(loaded!.bossesKilled).toEqual([]);
  });

  it('save 能处理大型 inventory（50 件装备）', async () => {
    const inv = Array.from({ length: 50 }, (_, i) => ({ uid: i + 1, id: 'mandible1', affixes: [] }));
    await SaveManager.save(makeFullSave({ inventory: inv as any }));
    const loaded = await SaveManager.load();
    expect(loaded!.inventory.length).toBe(50);
    expect((loaded!.inventory[0] as any).uid).toBe(1);
  });
});