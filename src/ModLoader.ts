import { TechDef, EquipDef, BossDef, RecipeDef } from './types';
import { GameEventDef } from './events';
import { TECHS, EQUIPS, BOSSES, RECIPES } from './data';
import { GAME_EVENTS } from './events';

/**
 * MOD 数据驱动加载器
 * 从 public/mods/ 目录读取 JSON，按 id 去重后合并进内置数据表。
 * modlist.json 列出要加载的 mod 文件名；缺失时静默跳过（不影响正常游戏）。
 */

export interface ModManifest {
  name?: string;
  techs?: TechDef[];
  equips?: EquipDef[];
  bosses?: BossDef[];
  recipes?: RecipeDef[];
  events?: GameEventDef[];
}

let loadedMods: string[] = [];

/** 加载所有 mod（在游戏启动前调用） */
export async function loadMods(): Promise<void> {
  try {
    const res = await fetch('./mods/modlist.json');
    if (!res.ok) return; // 无 mod 列表，正常跳过
    const list: string[] = await res.json();
    if (!Array.isArray(list)) return;
    for (const file of list) {
      try {
        const r = await fetch(`./mods/${file}`);
        if (!r.ok) { console.warn('[Mod] 找不到文件:', file); continue; }
        const mod: ModManifest = await r.json();
        applyMod(mod);
        loadedMods.push(mod.name ?? file);
      } catch (e) {
        console.warn('[Mod] 加载失败:', file, e);
      }
    }
    if (loadedMods.length) console.log('[Mod] 已加载:', loadedMods.join(', '));
  } catch {
    // 无 mods 目录或网络错误 —— 静默忽略
  }
}

/** 将单个 mod 的内容合并进内置数据（按 id 去重，不覆盖内置项） */
function applyMod(mod: ModManifest): void {
  if (mod.techs) for (const t of mod.techs) if (!TECHS.some(x => x.id === t.id)) TECHS.push(t);
  if (mod.equips) for (const e of mod.equips) if (!EQUIPS[e.id]) EQUIPS[e.id] = e;
  if (mod.bosses) for (const b of mod.bosses) if (!BOSSES[b.id]) BOSSES[b.id] = b;
  if (mod.recipes) for (const r of mod.recipes) if (!RECIPES.some(x => x.equipId === r.equipId)) RECIPES.push(r);
  if (mod.events) for (const ev of mod.events) if (!GAME_EVENTS.some(x => x.id === ev.id)) GAME_EVENTS.push(ev);
}

/** 已加载的 mod 名称列表（供 UI 展示） */
export function getLoadedMods(): string[] { return loadedMods; }
