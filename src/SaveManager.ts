import { Room, Vec2, ResourceKind, MapSector, FactionState, Army, Colony, TradeRoute, CrisisState, Caste, EquipInstance } from './types';
import { COLS, ROWS } from './config';

export interface EggData { x: number; y: number; timer: number; }

export interface SaveData {
  version: number;
  timestamp: number;
  gridStr: string;
  rooms: Room[];
  queenPos: Vec2;
  depositPos: Vec2;
  res: Record<ResourceKind, number>;
  antCount: number;
  /** 每只虫的职业（与 antCount 按下标对应，旧存档无此字段时默认 worker） */
  castes?: Caste[];
  /** 每只虫的成长数据（按下标对应） */
  antLevels?: number[];
  antXp?: number[];
  antNames?: string[];
  antTraits?: string[];
  eggs: EggData[];
  gameTime: number;
  happiness: number;
  phase: number;
  phaseShown: boolean;
  rp: number;
  techs: string[];
  inventory: (EquipInstance | string)[];
  bossesKilled: string[];
  eggTimer: number;
  fungusAccum: number;
  rpAccum: number;
  lastRaidTime: number;
  raidTimer: number;
  /* ── Phase 4 战略状态（可选，兼容旧存档） ── */
  mapSectors?: MapSector[];
  factionStates?: Record<string, FactionState>;
  armies?: Army[];
  colonies?: Colony[];
  tradeRoutes?: TradeRoute[];
  crisisState?: CrisisState;
  adventureMax?: number;
  atWar?: string[];
  pendingChain?: { id: string; timer: number } | null;
  unlockedAchievements?: string[];
  conquestCount?: number;
  outpostAccum?: Record<ResourceKind, number>;
  /* ── Sprint 3 叙事系统（可选，兼容旧存档） ── */
  activeQuest?: string;
  completedQuests?: string[];
  eventFlags?: string[];
  exploredOnce?: boolean;
  crisisSeenOnce?: boolean;
  essences?: Record<string, number>;
  seed?: number;
  isDaily?: boolean;
}

const DB_NAME = 'swarm-epoch';
const STORE = 'saves';

/** 存档槽位数量 */
export const SLOT_COUNT = 3;

/** 当前正在游玩的槽位（跨场景保持，探索/战略归来仍存回原槽） */
let currentSlot = 1;

/** 槽位号 → IndexedDB 键。slot1 沿用旧键名，兼容已有存档 */
function keyFor(slot: number): string { return `slot${slot}`; }

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const SaveManager = {
  setCurrentSlot(slot: number): void { currentSlot = slot; },
  getCurrentSlot(): number { return currentSlot; },

  async save(data: SaveData, slot: number = currentSlot): Promise<void> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(data, keyFor(slot));
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  },

  async load(slot: number = currentSlot): Promise<SaveData | null> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(keyFor(slot));
      req.onsuccess = () => { db.close(); resolve(req.result ?? null); };
      req.onerror = () => { db.close(); reject(req.error); };
    });
  },

  async hasSave(slot: number = currentSlot): Promise<boolean> {
    return (await this.load(slot)) !== null;
  },

  async deleteSave(slot: number = currentSlot): Promise<void> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(keyFor(slot));
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  },

  /** 列出所有槽位及其存档（空槽 data 为 null） */
  async listSlots(): Promise<{ slot: number; data: SaveData | null }[]> {
    const db = await openDB();
    const result: { slot: number; data: SaveData | null }[] = [];
    for (let i = 1; i <= SLOT_COUNT; i++) {
      const data = await new Promise<SaveData | null>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(keyFor(i));
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error);
      });
      result.push({ slot: i, data });
    }
    db.close();
    return result;
  },
};
