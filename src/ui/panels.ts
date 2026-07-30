import { RoomType, ResourceKind, EquipInstance, Biome, TechBranch } from '../types';
import { ROOM_DEFS, RESOURCE_NAMES, FOOD_KINDS, BIOME_NAMES } from '../config';
import { TECHS, EQUIPS, BOSSES, RECIPES, BRANCH_NAMES, BRANCH_COLORS } from '../data';

/**
 * UI 面板纯渲染函数：只接收数据、返回 HTML 字符串，无副作用、不依赖场景实例。
 * 从 ColonyScene 抽出以便维护与测试（重构阶段 1）。
 */

const QUALITY_COLOR = ['#a0a0a0', '#60c060', '#6080e0', '#c060e0', '#f0a030'];

/* ── 建造面板 ── */

export interface BuildPanelCtx {
  selectedRoom: RoomType;
  demolishMode: boolean;
  res: Record<ResourceKind, number>;
  techs: Set<string>;
}

export function buildBuildPanelHTML(ctx: BuildPanelCtx): string {
  const { selectedRoom, demolishMode, res, techs } = ctx;
  let html = '<div style="color:#e8e0d0;font-size:12px;margin-bottom:8px;text-align:center;letter-spacing:2px">建 造 模 式 (B关)</div>';
  html += `<div data-demolish="1" style="padding:7px 8px;margin-bottom:8px;border-radius:5px;cursor:pointer;text-align:center;font-size:11px;` +
    `border:1px solid ${demolishMode ? '#e05040' : '#4a4560'};background:${demolishMode ? 'rgba(120,40,30,0.7)' : 'rgba(30,28,40,0.6)'};` +
    `color:${demolishMode ? '#ffb0a0' : '#c8c0b0'}">${demolishMode ? '▶ 拆除模式（点建筑拆除，返还半价）' : '🔨 拆除建筑'}</div>`;
  const cats: ('功能' | '生产' | '转化' | '银河')[] = ['功能', '生产', '转化', '银河'];
  for (const cat of cats) {
    const rooms = (Object.keys(ROOM_DEFS) as RoomType[]).filter(rt => (ROOM_DEFS[rt].category ?? '功能') === cat);
    if (rooms.length === 0) continue;
    html += `<div style="color:#f0c040;font-size:10px;margin:9px 0 4px;letter-spacing:1px">— ${cat} —</div>`;
    for (const rt of rooms) {
      const d = ROOM_DEFS[rt];
      const sel = rt === selectedRoom;
      const afford = Object.entries(d.cost).every(([k, v]) => res[k as ResourceKind] >= (v ?? 0));
      const techOk = !d.tech || techs.has(d.tech);
      const buildable = afford && techOk;
      const techName = d.tech ? TECHS.find(t => t.id === d.tech)?.name ?? d.tech : '';
      const costParts = Object.entries(d.cost).map(([k, v]) => {
        const have = res[k as ResourceKind] >= (v ?? 0);
        return `<span style="color:${have ? '#80a080' : '#e07060'}">${RESOURCE_NAMES[k as ResourceKind]}${v}</span>`;
      }).join(' ');
      const border = sel ? '#f0c040' : buildable ? '#3a5a3a' : '#3a2a2a';
      const bg = sel ? 'rgba(70,58,32,0.6)' : buildable ? 'rgba(34,44,32,0.55)' : 'rgba(28,24,24,0.5)';
      const nameColor = sel ? '#f0c040' : buildable ? '#e0d8c8' : '#908080';
      html += `<div data-rt="${rt}" style="padding:6px 8px;margin-bottom:5px;border-radius:5px;cursor:pointer;border:1px solid ${border};background:${bg};opacity:${buildable ? 1 : 0.62}">` +
        `<div style="font-size:11px;color:${nameColor}">${sel ? '▶ ' : ''}<span style="color:${buildable ? '#70c070' : '#a06050'}">${buildable ? '✓' : '✗'}</span> ${d.name} <span style="font-size:9px;color:#808090">${d.w}×${d.h}</span></div>` +
        `<div style="font-size:9px;color:#9090a0;margin-top:1px">${d.desc}</div>` +
        `<div style="font-size:9px;margin-top:1px">${costParts}${!techOk ? ` · <span style="color:#c08060">需${techName}</span>` : ''}</div>` +
        `</div>`;
    }
  }
  return html;
}

/* ── 锻造面板 ── */

export interface ForgePanelCtx {
  hasWorkshop: boolean;
  techs: Set<string>;
  res: Record<ResourceKind, number>;
  inventory: EquipInstance[];
}

export function buildForgeHTML(ctx: ForgePanelCtx): string {
  const { hasWorkshop, techs, res, inventory } = ctx;
  let html = `<div style="font-size:15px;color:#e8e0d0;letter-spacing:4px;text-align:center;margin-bottom:6px">装 备 锻 造</div>`;
  html += `<div style="font-size:10px;color:#707080;text-align:center;margin-bottom:12px">${hasWorkshop ? '点击配方锻造装备 · F 关闭' : '⚠ 需先建造工坊（建造模式选 4）'}</div>`;
  RECIPES.forEach((r, i) => {
    const eq = EQUIPS[r.equipId];
    if (!eq) return;
    const techOk = !r.tech || techs.has(r.tech);
    const afford = Object.entries(r.cost).every(([k, v]) => res[k as ResourceKind] >= (v ?? 0));
    const craftable = hasWorkshop && techOk && afford;
    const cost = Object.entries(r.cost).map(([k, v]) => `${RESOURCE_NAMES[k as ResourceKind]}${v}`).join(' ');
    const qc = QUALITY_COLOR[eq.quality] ?? '#a0a0a0';
    const slotName = eq.slot === 'weapon' ? '武器' : eq.slot === 'armor' ? '护甲' : '饰品';
    const techName = r.tech ? TECHS.find(t => t.id === r.tech)?.name ?? r.tech : '';
    html += `<div data-idx="${i}" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;margin-bottom:6px;border-radius:4px;pointer-events:auto;cursor:${craftable ? 'pointer' : 'not-allowed'};` +
      `background:${craftable ? 'rgba(50,45,65,0.9)' : 'rgba(28,26,38,0.7)'};border:1px solid ${craftable ? qc : '#2a2a34'}">` +
      `<span style="font-size:11px;color:${craftable ? qc : '#505060'};white-space:nowrap">${eq.name} <span style="font-size:9px">[${slotName}]</span></span>` +
      `<span style="font-size:9px;color:${afford ? '#a0a0b0' : '#805050'};text-align:right">${cost}${!techOk ? `<br>需${techName}` : ''}</span></div>`;
  });
  if (inventory.length > 0) {
    html += `<div style="font-size:12px;color:#a0c0e0;margin:12px 0 8px">— 背包装备 (${inventory.length}) —</div>`;
    for (const inst of inventory) {
      const eq = EQUIPS[inst.id];
      if (!eq) continue;
      const qc = QUALITY_COLOR[eq.quality] ?? '#a0a0a0';
      const affixStr = inst.affixes.map(a => {
        const p: string[] = [];
        if (a.atk) p.push(`攻${a.atk > 0 ? '+' : ''}${a.atk}`);
        if (a.def) p.push(`防${a.def > 0 ? '+' : ''}${a.def}`);
        if (a.hp) p.push(`血${a.hp > 0 ? '+' : ''}${a.hp}`);
        if (a.spd) p.push(`速${a.spd > 0 ? '+' : ''}${a.spd}`);
        return `${a.name}(${p.join(' ')})`;
      }).join(' · ');
      html += `<div style="padding:6px 10px;margin-bottom:5px;background:rgba(35,32,48,0.7);border-left:3px solid ${qc};border-radius:3px">` +
        `<div style="font-size:11px;color:${qc}">${eq.name}</div>` +
        `<div style="font-size:9px;color:${affixStr ? '#90b0a0' : '#606068'};margin-top:2px">${affixStr || '无词条'}</div></div>`;
    }
  }
  return html;
}

/* ── 图鉴面板 ── */

export interface CodexPanelCtx {
  bossesKilled: Set<string>;
  inventory: EquipInstance[];
}

export function buildCodexHTML(ctx: CodexPanelCtx): string {
  const { bossesKilled, inventory } = ctx;
  let html = `<div style="font-size:15px;color:#e8e0d0;letter-spacing:4px;text-align:center;margin-bottom:6px">虫 群 图 鉴</div>`;
  html += `<div style="font-size:10px;color:#707080;text-align:center;margin-bottom:14px">击败 Boss 解锁其背景故事 · 已解锁 ${bossesKilled.size}/${Object.keys(BOSSES).length} · C 关闭</div>`;
  html += `<div style="font-size:12px;color:#f0c040;margin-bottom:8px">— 霸主 —</div>`;
  for (const id of Object.keys(BOSSES)) {
    const b = BOSSES[id];
    if (bossesKilled.has(id)) {
      html += `<div style="margin-bottom:10px;padding:8px 10px;background:rgba(40,36,52,0.6);border-left:3px solid #f0c040;border-radius:3px">` +
        `<div style="font-size:12px;color:#f0c040">${b.name} <span style="font-size:9px;color:#808090">${b.biome}</span></div>` +
        `<div style="font-size:10px;color:#b0a898;line-height:1.6;margin-top:3px">${b.lore ?? b.prepTip}</div></div>`;
    } else {
      html += `<div style="margin-bottom:6px;padding:6px 10px;background:rgba(30,28,40,0.5);border-left:3px solid #3a3a48;border-radius:3px">` +
        `<div style="font-size:11px;color:#505060">？？？ <span style="font-size:9px">（击败后解锁）</span></div></div>`;
    }
  }
  const owned = new Set(inventory.map(inst => inst.id));
  const equipWithLore = Object.values(EQUIPS).filter(e => e.lore);
  if (equipWithLore.length > 0) {
    html += `<div style="font-size:12px;color:#a0c0e0;margin:12px 0 8px">— 造物 —</div>`;
    for (const e of equipWithLore) {
      const has = owned.has(e.id);
      html += `<div style="margin-bottom:6px;font-size:10px;line-height:1.5">` +
        `<span style="color:${has ? '#a0c0e0' : '#505060'}">${has ? e.name : '？？？'}</span> ` +
        `<span style="color:#808090">${has && e.lore ? '— ' + e.lore : ''}</span></div>`;
    }
  }
  return html;
}

/* ── 收支明细面板 ── */

export interface BudgetPanelCtx {
  resRates: Record<ResourceKind, number>;
  resNetRates: Record<ResourceKind, number>;
  foodEggRate: number;
  foodPassiveRate: number;
  totalFood: number;
  foodCapacity: number;
}

export function buildBudgetPanelHTML(ctx: BudgetPanelCtx): string {
  let foodGross = 0, foodNet = 0;
  for (const k of FOOD_KINDS) { foodGross += ctx.resRates[k] * 60; foodNet += ctx.resNetRates[k] * 60; }
  const fmtN = (n: number) => (n >= 0 ? '+' : '') + n.toFixed(0);
  return `<div style="color:#f0c040;margin-bottom:4px">食物收支 /分 <span style="color:#606878;font-size:9px">(I 关)</span></div>` +
    `<div>采集 <span style="color:#70c080">+${foodGross.toFixed(0)}</span></div>` +
    `<div>产卵 <span style="color:#e07060">-${ctx.foodEggRate.toFixed(0)}</span></div>` +
    `<div>吃饭 <span style="color:#e07060">-${ctx.foodPassiveRate.toFixed(0)}</span></div>` +
    `<div style="border-top:1px solid #3a3550;margin-top:4px;padding-top:4px">净增 <span style="color:${foodNet >= 0 ? '#70c080' : '#e07060'}">${fmtN(foodNet)}</span></div>` +
    `<div style="color:#8a8a9a;font-size:10px;margin-top:2px">储粮 ${Math.floor(ctx.totalFood)}/${ctx.foodCapacity}</div>`;
}

/* ── 探索面板 ── */

export interface ExplorePanelCtx {
  exploreBiome: Biome;
  abyssSelected: boolean;
  phase: number;
  abyssBest: number;
}

const EXPLORE_BIOMES: { key: string; id: Biome; name: string; desc: string; color: string; sel: string }[] = [
  { key: '1', id: 'grassland', name: '草原', desc: '弱小虫群 · 基础资源', color: '#60a040', sel: '#a0e870' },
  { key: '2', id: 'forest', name: '森林', desc: '强力虫群 · 稀有资源', color: '#40a060', sel: '#70e8a0' },
  { key: '3', id: 'desert', name: '沙漠', desc: '蝎子沙虫 · 硅砂盐晶', color: '#c0a040', sel: '#e8d070' },
  { key: '4', id: 'swamp', name: '沼泽', desc: '水蛭蚊群 · 泥炭孢子', color: '#70a060', sel: '#a0d890' },
  { key: '5', id: 'tundra', name: '冻原', desc: '冰螨白蛛 · 冰晶冻脂', color: '#70a0c0', sel: '#a0d0f0' },
  { key: '6', id: 'volcano', name: '火山', desc: '火虫熔岩 · 硫磺黑曜', color: '#e06030', sel: '#f09060' },
];

export function buildExplorePanelHTML(ctx: ExplorePanelCtx): string {
  const { exploreBiome, abyssSelected, phase, abyssBest } = ctx;
  const biomes = [...EXPLORE_BIOMES];
  if (phase >= 2) biomes.push({ key: '7', id: 'void', name: '虚空深渊', desc: '终局挑战 · 虚空行者', color: '#a060e0', sel: '#c090f0' });
  let grid = '';
  for (const b of biomes) {
    const s = exploreBiome === b.id && !abyssSelected;
    grid += `<div data-biome="${b.id}" style="width:120px;padding:10px 0;border-radius:5px;font-size:11px;line-height:1.6;cursor:pointer;pointer-events:auto;` +
      `background:${s ? 'rgba(50,70,40,0.9)' : 'rgba(26,32,26,0.9)'};` +
      `border:1.5px solid ${s ? b.color : '#3a4a3a'};color:${s ? b.sel : '#706858'}">[${b.key}] ${b.name}<br>${b.desc}</div>`;
  }
  return `<div style="position:fixed;left:0;top:0;width:100%;height:100%;background:rgba(10,10,20,0.85)"></div>` +
    `<div style="position:relative;background:rgba(26,26,42,0.95);border:1px solid #4a4a6a;border-radius:8px;padding:22px 26px;text-align:center;font-family:'Microsoft YaHei','PingFang SC',sans-serif">` +
    `<div style="font-size:14px;color:#e8e0d0;margin-bottom:16px">选择探索区域（点击或按数字键）</div>` +
    `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;justify-content:center;margin-bottom:12px">${grid}</div>` +
    (phase >= 1 ? `<div data-abyss="1" style="width:100%;padding:8px 0;margin-bottom:12px;border-radius:5px;font-size:11px;line-height:1.5;cursor:pointer;pointer-events:auto;background:${abyssSelected ? 'rgba(70,40,80,0.9)' : 'rgba(30,22,38,0.9)'};border:1.5px solid ${abyssSelected ? '#c060e0' : '#4a3a5a'};color:${abyssSelected ? '#e0a0f0' : '#9080a0'}">[8] 深渊远征 · 无尽逐层（Roguelite）<br><span style="font-size:9px">历史最佳 ${abyssBest} 层</span></div>` : '') +
    `<div data-start="1" style="font-size:12px;color:#90b0e0;background:rgba(42,58,90,0.9);display:inline-block;padding:8px 28px;border-radius:5px;border:1px solid #5070b0;cursor:pointer;pointer-events:auto">出发（Enter）</div>` +
    `</div>`;
}

/* ── 科技树面板 ── */

export interface TechPanelCtx {
  scaleWidth: number;
  techs: Set<string>;
  rp: number;
  essences: Partial<Record<Biome, number>>;
  techFlash: { id: string; ok: boolean } | null;
  techHoverId: string;
}

export function buildTechPanelHTML(ctx: TechPanelCtx): string {
  const { scaleWidth: w, techs, rp, essences, techFlash, techHoverId } = ctx;
  const branches: TechBranch[] = ['bio', 'eng', 'mil', 'eco', 'psi'];
  const colW = 108, rowH = 52, gapX = 6, gapY = 4;
  const totalW = branches.length * (colW + gapX) - gapX;
  const startX = (w - totalW) / 2;
  let html = `<div style="position:fixed;left:0;top:0;width:100%;height:100%;background:rgba(10,10,20,0.92)"></div>`;
  html += `<div style="position:absolute;left:${w / 2}px;top:32px;transform:translateX(-50%);font-size:14px;color:#e8e0d0;letter-spacing:4px">科 技 树</div>`;
  for (let bi = 0; bi < branches.length; bi++) {
    const bx = startX + bi * (colW + gapX);
    const bc = BRANCH_COLORS[branches[bi]];
    const hex = '#' + bc.toString(16).padStart(6, '0');
    html += `<div style="position:absolute;left:${bx}px;top:52px;width:${colW}px;text-align:center;font-size:10px;color:#e0d8c8;background:${hex}b0;border-radius:3px;padding:2px 0">${BRANCH_NAMES[branches[bi]]}</div>`;
    for (let li = 0; li < 6; li++) {
      const tech = TECHS.find(t => t.branch === branches[bi] && t.layer === li + 1);
      if (!tech) continue;
      const unlocked = techs.has(tech.id);
      const available = !unlocked && (!tech.prereq || techs.has(tech.prereq));
      const ty = 74 + li * (rowH + gapY);
      let color: string, bg: string, border: string, label: string;
      if (unlocked) { color = '#70c070'; bg = 'rgba(42,74,42,0.92)'; border = '#50a050'; label = `${tech.name}<br><span style="font-size:8px;color:#90d090">已研究</span>`; }
      else if (available) { color = rp >= tech.cost ? '#e0d0a0' : '#a08060'; bg = 'rgba(42,42,58,0.92)'; border = hex; label = `${tech.name}<br><span style="font-size:8px">RP ${tech.cost}</span>`; }
      else { color = '#505058'; bg = 'rgba(22,22,30,0.92)'; border = '#2a2a34'; label = `${tech.name}<br><span style="font-size:8px">需前置</span>`; }
      let extra = '';
      if (techFlash && techFlash.id === tech.id) {
        border = techFlash.ok ? '#70e070' : '#f05050';
        extra = `box-shadow:0 0 10px ${techFlash.ok ? '#70e070' : '#f05050'};`;
      } else if (techHoverId === tech.id && !unlocked) {
        border = '#f0c040';
        extra = 'box-shadow:0 0 8px rgba(240,192,64,0.5);';
      }
      html += `<div style="position:absolute;left:${bx}px;top:${ty}px;width:${colW}px;height:${rowH}px;text-align:center;font-size:9px;line-height:1.4;color:${color};background:${bg};border:1.5px solid ${border};border-radius:4px;padding-top:6px;box-sizing:border-box;overflow:hidden;${extra}">${label}</div>`;
    }
  }
  const essParts = (Object.keys(essences) as Biome[]).filter(b => (essences[b] ?? 0) > 0).map(b => `${BIOME_NAMES[b]}精华 ×${essences[b]}`);
  html += `<div style="position:absolute;left:50%;bottom:16px;transform:translateX(-50%);font-size:10px;color:#a0d0c0;text-align:center;white-space:nowrap;">✦ ${essParts.length > 0 ? essParts.join('   ') : '暂无精华 — 击败地表群落 Boss 获得，第6层科技需要'}</div>`;
  return html;
}
