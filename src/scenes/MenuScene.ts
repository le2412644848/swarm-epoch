import Phaser from 'phaser';
import { SaveManager, SaveData } from '../SaveManager';
import { getAbyssShards, META_UPGRADES, buyMetaUpgrade, getMetaUpgrades } from '../data';

/** 主菜单场景 —— 纯 DOM 渲染（绕过 Phaser Text 兼容问题） */
export class MenuScene extends Phaser.Scene {
  private menuEl: HTMLElement | null = null;

  constructor() { super({ key: 'MenuScene' }); }

  create(): void {
    const layer = document.getElementById('ui-layer')!;
    layer.innerHTML = '';

    const wrap = document.createElement('div');
    wrap.style.cssText =
      'position:absolute;left:0;top:0;width:100%;height:100%;display:flex;flex-direction:column;' +
      'align-items:center;justify-content:center;font-family:"Microsoft YaHei","PingFang SC",sans-serif;';

    wrap.innerHTML =
      '<div style="font-size:42px;color:#e8e0d0;letter-spacing:12px;margin-bottom:6px;text-shadow:0 0 30px rgba(240,192,64,0.3)">虫 群 纪 元</div>' +
      '<div style="font-size:12px;color:#6a6458;margin-bottom:36px;letter-spacing:4px">SWARM EPOCH</div>' +
      '<div id="slot-list" style="display:flex;flex-direction:column;gap:10px;width:360px"></div>' +
      '<div id="menu-btns" style="margin-top:22px;display:flex;flex-direction:column;gap:14px;align-items:center"></div>' +
      '<div id="menu-info" style="margin-top:24px;font-size:11px;color:#5a5a6a"></div>';

    layer.appendChild(wrap);
    this.menuEl = wrap;

    const btns = wrap.querySelector('#menu-btns') as HTMLElement;
    const seed = this.dailySeed();
    const best = parseInt(localStorage.getItem(`swarm-daily-${seed}`) ?? '0', 10);
    this.mkBtn(btns, '每 日 挑 战', `种子 ${seed} · 今日最佳虫口 ${best > 0 ? best : '—'}`, () => {
      this.cleanup();
      this.scene.start('ColonyScene', { continue: false, slot: 9, seed, daily: true });
    });
    this.mkBtn(btns, '操 作 说 明', '按键 · 新手教程', () => this.showHelp(wrap));
    this.mkBtn(btns, '深 渊 进 阶', `深渊碎片 ${getAbyssShards()} · 永久强化`, () => this.openMetaPanel(wrap));

    this.renderSlots(wrap.querySelector('#slot-list') as HTMLElement);
  }

  /** 今日种子：由日期生成（同一天全球玩家同地图） */
  private dailySeed(): number {
    const d = new Date();
    return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  }

  /** 渲染存档槽位列表（多槽位：继续 / 新建 / 删除） */
  private renderSlots(container: HTMLElement): void {
    container.innerHTML = '<div style="text-align:center;font-size:11px;color:#6a6458;padding:6px 0">读取存档中…</div>';
    SaveManager.listSlots().then(slots => {
      container.innerHTML = '';
      for (const { slot, data } of slots)
        container.appendChild(this.buildSlotCard(slot, data, container));
    }).catch(() => {
      container.innerHTML = '<div style="text-align:center;font-size:11px;color:#c06060;padding:6px 0">存档读取失败</div>';
    });
  }

  private buildSlotCard(slot: number, data: SaveData | null, container: HTMLElement): HTMLElement {
    const card = document.createElement('div');
    card.style.cssText =
      'display:flex;align-items:center;gap:12px;width:100%;padding:12px 16px;box-sizing:border-box;' +
      'background:rgba(30,28,42,0.9);border:1px solid #4a4560;border-radius:6px;';

    const info = document.createElement('div');
    info.style.cssText = 'flex:1;min-width:0;pointer-events:none;';
    info.innerHTML =
      `<div style="font-size:14px;color:#e8e0d0;letter-spacing:1px">存档 ${slot}</div>` +
      (data
        ? `<div style="font-size:10px;color:#8a8a9a;margin-top:3px;line-height:1.5">` +
          `${new Date(data.timestamp).toLocaleString('zh-CN')}<br>` +
          `虫口 ${data.antCount} · Phase ${data.phase} · RP ${Math.floor(data.rp)} · ${Math.floor(data.gameTime / 60)}分钟</div>`
        : `<div style="font-size:10px;color:#5a5a6a;margin-top:3px">空存档</div>`);
    card.appendChild(info);

    const btns = document.createElement('div');
    btns.style.cssText = 'display:flex;gap:8px;';
    card.appendChild(btns);

    const mkSmall = (label: string, color: string): HTMLElement => {
      const b = document.createElement('div');
      b.style.cssText =
        `padding:7px 14px;font-size:12px;color:${color};cursor:pointer;pointer-events:auto;user-select:none;` +
        'background:rgba(20,18,30,0.9);border:1px solid #4a4560;border-radius:5px;transition:all 0.12s;white-space:nowrap;';
      b.textContent = label;
      b.onmouseenter = () => { b.style.borderColor = color; };
      b.onmouseleave = () => { b.style.borderColor = '#4a4560'; };
      btns.appendChild(b);
      return b;
    };

    if (data) {
      const cont = mkSmall('继续', '#e8e0d0');
      cont.onclick = () => {
        SaveManager.setCurrentSlot(slot);
        this.cleanup();
        this.scene.start('ColonyScene', { continue: true, slot });
      };
      const del = mkSmall('删除', '#e07060');
      let armed = false; let timer = 0;
      del.onclick = () => {
        if (!armed) {
          armed = true;
          del.textContent = '确认?';
          del.style.borderColor = '#e07060';
          timer = window.setTimeout(() => { armed = false; del.textContent = '删除'; del.style.borderColor = '#4a4560'; }, 3000);
          return;
        }
        window.clearTimeout(timer);
        SaveManager.deleteSave(slot).then(() => this.renderSlots(container));
      };
    } else {
      const neu = mkSmall('开始新游戏', '#70c080');
      neu.onclick = () => {
        SaveManager.setCurrentSlot(slot);
        this.cleanup();
        this.scene.start('ColonyScene', { continue: false, slot });
      };
    }

    return card;
  }

  private mkBtn(parent: HTMLElement, label: string, sub: string, cb: () => void): HTMLElement {
    const b = document.createElement('div');
    b.style.cssText =
      'width:220px;padding:12px 0;text-align:center;font-size:15px;color:#e8e0d0;cursor:pointer;' +
      'pointer-events:auto;background:rgba(30,28,42,0.9);border:1px solid #4a4560;border-radius:6px;' +
      'transition:all 0.15s;user-select:none;';
    b.innerHTML = label + '<div style="font-size:10px;color:#7a7a8a;margin-top:3px">' + sub + '</div>';
    b.onmouseenter = () => { b.style.borderColor = '#f0c040'; b.style.color = '#f0c040'; };
    b.onmouseleave = () => { b.style.borderColor = '#4a4560'; b.style.color = '#e8e0d0'; };
    b.onclick = cb;
    parent.appendChild(b);
    return b;
  }

  private showHelp(parent: HTMLElement): void {
    const overlay = document.createElement('div');
    overlay.style.cssText =
      'position:absolute;left:0;top:0;width:100%;height:100%;background:rgba(10,10,18,0.92);' +
      'display:flex;align-items:center;justify-content:center;z-index:999;pointer-events:auto;';

    const sec = (title: string, rows: [string, string][]) =>
      `<div style="margin-bottom:18px"><div style="font-size:13px;color:#f0c040;margin-bottom:6px;letter-spacing:2px">${title}</div>` +
      rows.map(([k, v]) =>
        `<div style="display:flex;gap:10px;margin-bottom:4px;font-size:12px;line-height:1.6">` +
        `<span style="min-width:110px;text-align:right;color:#a0d8f0;font-family:monospace">${k}</span>` +
        `<span style="color:#c8c0b8">${v}</span></div>`
      ).join('') + '</div>';

    const tutorial = (steps: string[]) =>
      `<div style="margin-bottom:18px"><div style="font-size:13px;color:#70c080;margin-bottom:8px;letter-spacing:2px">新 手 教 程</div>` +
      steps.map((s, i) =>
        `<div style="display:flex;gap:10px;margin-bottom:7px;font-size:12px;line-height:1.6">` +
        `<span style="min-width:20px;text-align:right;color:#70c080;font-family:monospace">${i + 1}.</span>` +
        `<span style="color:#c8c0b8">${s}</span></div>`
      ).join('') + '</div>';

    overlay.innerHTML =
      `<div style="max-width:600px;max-height:86vh;overflow-y:auto;padding:28px 34px;background:rgba(24,22,36,0.97);` +
      `border:1px solid #4a4560;border-radius:10px;font-family:'Microsoft YaHei','PingFang SC',sans-serif">` +
      `<div style="font-size:18px;color:#e8e0d0;margin-bottom:18px;letter-spacing:4px;text-align:center">操 作 说 明</div>` +
      tutorial([
        '开局 3 只工虫 + 1 只虫后。虫后每 18 秒耗 5 食物产卵；工虫自动采集最近资源、挖掘泥土。点泥土可手动挖（+1 泥土）。',
        '看左上角面板：资源库存 / 虫口 / 储粮 / 采集速率。先保食物（花蜜·叶片·种子·真菌）不断，虫后才能持续产卵扩群。',
        '职业：点击任意工虫循环切换 通用 → 挖掘虫(挖+40%) → 采集虫(采+40%) → 兵虫(防御/不冒险)。职业会随存档保存。',
        '建造(B)：育婴室(孵化+)、储粮室(食物上限+)、菌圃(自动产真菌)、工坊(产RP+解锁锻造)、实验室(产RP+)、兵营(防御)。',
        '锻造(F)：建好工坊后用资源打造装备（部分配方需科技），装备给远征队穿戴提升战力。',
        '科技(T)：用研究点(RP)点科技，悬浮可查看研究路径。击败地表群落 Boss 掉「群落精华」，用于研究第 6 层终极科技。',
        '探索(E)：按 1-7 选群落派小队战斗，刷装备和资源；按 8 进入深渊远征（无尽逐层 Roguelite，越深敌人越强）。阵亡会真实扣除虫口。',
        '图鉴(C)：击败 Boss 解锁其背景故事，并可查看装备的风味文本。',
        '战略地图(M，Phase2 开放)：侦察地块、前哨站升至 Lv3 建殖民地、外交（结盟/贸易/宣战）、组建军团征战。宣战后敌方会突袭你的巢穴。',
        '终局：拥有 ≥3 个前哨站/殖民地会触发银河危机，连续抉择决定虫群命运，走向胜利或飞升。',
        '其它：主菜单「每日挑战」同种子全球同图、比拼虫口；F5/F9 快速存读档；3 个存档槽可新建/继续/删除；支持 MOD（见 public/mods）。',
      ]) +
      sec('巢穴视图', [
        ['W A S D / 方向键', '移动镜头'],
        ['B', '建造模式（再按关闭）'],
        ['T', '科技树（再按关闭）'],
        ['E', '探索面板（再按关闭）'],
        ['F', '锻造面板（需工坊）'],
        ['C', '图鉴（Boss/装备）'],
        ['M', '打开战略地图'],
        ['1 - 6', '建造模式下选择巢室'],
        ['点击泥土', '手动挖掘 (+1 泥土)'],
        ['点击工虫', '循环切换职业'],
        ['F5 / F9', '快速存档 / 快速读档'],
        ['ESC', '游戏内菜单'],
      ]) +
      sec('探索面板', [
        ['1 - 7', '选择群落（草原…虚空）'],
        ['8', '深渊远征（Phase1+，无尽逐层）'],
        ['Enter', '派出远征队'],
      ]) +
      sec('战略地图', [
        ['M', '返回巢穴'],
        ['点击邻格', '侦察（耗时揭开）'],
        ['点击领地', '打开外交面板'],
        ['点击军团', '选中后点相邻格移动/进攻'],
        ['C', '殖民地管理面板'],
      ]) +
      sec('探索 / 战斗', [
        ['ESC', '撤退'],
        ['1 / 2 / 3', '战斗速度 1× / 2× / 4×'],
        ['鼠标左键', '确认 / 继续 / 下潜'],
      ]) +
      sec('玩法提示', [
        ['目标', '发展虫群 → 科技 → 探索 → 外交 → 银河危机'],
        ['职业', '点虫切换，挖掘/采集专精 +40%，兵虫守家'],
        ['锻造', '工坊 + 资源造装备，部分需科技解锁'],
        ['精华', '击杀群落 Boss 掉落，研究第 6 层科技必需'],
        ['Boss', '群落 Boss 会放技能（召唤/狂暴/毒/冻结）'],
        ['深渊', '无尽逐层，敌人随层变强，每 3 层出 Boss'],
        ['每日', '同一天同种子同地图，比拼最高虫口'],
        ['存档', '3 个槽位可新建/继续/删除，F5/F9 快存读'],
        ['MOD', 'public/mods 放 JSON，可加科技/装备/Boss/事件'],
      ]) +
      `<div style="text-align:center"><div id="help-close" style="margin-top:8px;text-align:center;padding:10px 32px;display:inline-block;` +
      `cursor:pointer;color:#e8e0d0;border:1px solid #4a4560;border-radius:6px;font-size:13px;` +
      `transition:all 0.15s;user-select:none">关 闭</div></div>` +
      '</div>';

    parent.appendChild(overlay);
    const closeBtn = overlay.querySelector('#help-close') as HTMLElement;
    closeBtn.onmouseenter = () => { closeBtn.style.borderColor = '#f0c040'; closeBtn.style.color = '#f0c040'; };
    closeBtn.onmouseleave = () => { closeBtn.style.borderColor = '#4a4560'; closeBtn.style.color = '#e8e0d0'; };
    closeBtn.onclick = () => overlay.remove();
    overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  }

  private openMetaPanel(parent: HTMLElement): void {
    const overlay = document.createElement('div');
    overlay.style.cssText =
      'position:absolute;left:0;top:0;width:100%;height:100%;background:rgba(10,10,18,0.92);' +
      'display:flex;align-items:center;justify-content:center;z-index:999;pointer-events:auto;';

    const render = () => {
      const shards = getAbyssShards();
      const owned = getMetaUpgrades();
      let html =
        `<div style="width:440px;max-width:90%;max-height:84vh;overflow-y:auto;box-sizing:border-box;background:rgba(20,16,30,0.97);` +
        `border:1px solid #6a5090;border-radius:10px;padding:22px 26px;font-family:'Microsoft YaHei','PingFang SC',sans-serif;overflow-wrap:break-word">` +
        `<div style="font-size:17px;color:#e0a0f0;letter-spacing:4px;text-align:center;margin-bottom:6px">深 渊 进 阶</div>` +
        `<div style="font-size:12px;color:#c0a0e0;text-align:center;margin-bottom:16px">深渊碎片：<span style="color:#f0c040;font-weight:bold">${shards}</span>（深渊远征按抵达层数获得）</div>`;
      for (const up of META_UPGRADES) {
        const has = owned.includes(up.id);
        const afford = shards >= up.cost;
        const btnLabel = has ? '已解锁' : `购买 (${up.cost})`;
        const btnColor = has ? '#60c060' : afford ? '#f0c040' : '#606068';
        html +=
          `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;margin-bottom:8px;` +
          `background:rgba(40,32,56,0.7);border:1px solid ${has ? '#50a050' : '#4a3a60'};border-radius:6px">` +
          `<div style="flex:1"><div style="font-size:12px;color:#e0d0f0">${up.name}</div>` +
          `<div style="font-size:10px;color:#9080a8;margin-top:2px">${up.desc}</div></div>` +
          `<div data-buy="${up.id}" style="padding:6px 12px;font-size:11px;white-space:nowrap;cursor:${has ? 'default' : afford ? 'pointer' : 'not-allowed'};` +
          `color:${has ? '#1a1410' : btnColor};background:${has ? '#60c060' : 'rgba(30,26,42,0.9)'};border:1px solid ${btnColor};border-radius:5px;user-select:none">${btnLabel}</div></div>`;
      }
      html += `<div id="meta-close" style="margin-top:8px;text-align:center;padding:9px 0;font-size:13px;color:#e8e0d0;cursor:pointer;` +
        `background:rgba(40,38,56,0.9);border:1px solid #4a4560;border-radius:6px">关 闭</div></div>`;
      overlay.innerHTML = html;

      overlay.querySelectorAll('[data-buy]').forEach(el => {
        const id = (el as HTMLElement).dataset.buy!;
        (el as HTMLElement).onclick = () => {
          if (buyMetaUpgrade(id)) render();
        };
      });
      (overlay.querySelector('#meta-close') as HTMLElement).onclick = () => overlay.remove();
    };

    render();
    overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
    parent.appendChild(overlay);
  }

  private cleanup(): void {
    if (this.menuEl) { this.menuEl.remove(); this.menuEl = null; }
  }

  shutdown(): void {
    this.cleanup();
  }
}
