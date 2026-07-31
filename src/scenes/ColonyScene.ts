import Phaser from 'phaser';
import { World } from '../World';
import { Ant } from '../Ant';
import { Tile, RoomType, ResourceKind, isResource, TechBranch, TechDef, EquipDef, BattleUnitDef, Biome, Vec2, Caste, EquipInstance } from '../types';
import {
  TILE, COLS, ROWS, SURFACE_ROW, COLORS, RESOURCE_COLORS, RESOURCE_NAMES,
  QUEEN_EGG_INTERVAL, QUEEN_EGG_COST, EGG_HATCH_TIME,
  START_WORKERS, MAX_POP, ROOM_DEFS, FOOD_KINDS,
  HAPPINESS, FOOD_CONSUME_PER_MIN, DAY_LENGTH,
  RAID, PHASE1_POP_GOAL, PHASE1_ROOM_GOAL, TILE_TO_RESOURCE, BIOME_NAMES,
} from '../config';
import { TECHS, BRANCH_NAMES, BRANCH_COLORS, EQUIPS, FACTIONS, BOSSES, RECIPES, makeEquipInstance, flattenEquip, EQUIP_SETS, hasMetaUpgrade } from '../data';
import { buildBuildPanelHTML, buildForgeHTML as forgePanelHTML, buildCodexHTML as codexPanelHTML, buildBudgetPanelHTML, buildExplorePanelHTML, buildTechPanelHTML } from '../ui/panels';
import { checkVictory } from '../systems/victory';
import { GameState } from '../systems/GameState';
import { PopulationSystem } from '../systems/PopulationSystem';
import { EconomySystem } from '../systems/EconomySystem';
import { HappinessSystem } from '../systems/HappinessSystem';
import { SaveManager, SaveData } from '../SaveManager';
import { GAME_EVENTS, GameEventDef, EventEffect } from '../events';
import { ACHIEVEMENTS, ACHIEVEMENT_MAP, AchievementDef } from '../achievements';
import { QUESTS, FIRST_QUEST, ACT_NAMES, isQuestComplete, QuestContext } from '../quests';
import { exportStrategicState, importStrategicState, resetStrategicState, getFactionStates, getColonyCount, getConquestCount, getCrisisVictory } from './StrategyScene';
import { SFX, BGM } from '../Audio';
import { TEX, SPR, DUN, RESOURCE_SPRITE } from '../assets';

interface Egg { x: number; y: number; timer: number; }
/** 巢穴防御战入侵者 */
interface Invader { x: number; y: number; hp: number; maxHp: number; focused: boolean; }
const ALL_RES: ResourceKind[] = ['nectar', 'leaves', 'seeds', 'soil', 'sand', 'water', 'fungus', 'organic'];
const MINIMAP_SCALE = 2;
/** 工作中状态集合（模块常量，避免每帧重复创建 Set） */
const WORK_STATES = new Set<string>(['toDig', 'digging', 'toFood', 'foraging', 'toDeposit', 'depositing']);

export class ColonyScene extends Phaser.Scene implements GameState {
  world!: World;
  ants: Ant[] = [];
  eggs: Egg[] = [];
  res: Record<ResourceKind, number> = {
    nectar: 10, leaves: 0, seeds: 5, soil: 0, sand: 0, water: 0, fungus: 0, organic: 0,
  };
  eggTimer = QUEEN_EGG_INTERVAL;
  gameTime = 0;
  happiness = HAPPINESS.base;
  lastRaidTime = -999;

  /* 核心模拟系统（解耦自场景，操作 GameState） */
  private populationSys = new PopulationSystem();
  private economySys = new EconomySystem();
  private happinessSys = new HappinessSystem();

  /* 建造 */
  private buildMode = false;
  private demolishMode = false;
  private selectedRoom: RoomType = RoomType.Nursery;
  private buildRenderAt = -1;
  private buildRenderSel: RoomType | '' = '';
  private exploreRenderAt = -1;
  private exploreRenderKey = '';
  private debugKey = 'none';

  /* 事件 */
  private raidTimer = RAID.minInterval + Math.random() * (RAID.maxInterval - RAID.minInterval);
  private eventMsg = ''; private eventTimer = 0;
  private phase = 0; private phaseShown = false;
  private shouldLoad = false;
  private saveSlot = 1;
  private autoSaveTimer = 120;

  /* 全局变速：1=正常 0=暂停 2/3=加速 */
  private gameSpeed = 1;
  private lastSpeed = 1;
  private elSpeed!: HTMLElement;
  private speedBtns: { v: number; el: HTMLElement }[] = [];

  /* 帧节流：UI 数字 5 次/秒，渲染 30fps，避免每帧全量重绘 DOM 和 Graphics */
  private uiTimer = 0;
  private renderTimer = 0;

  /* 设置 */
  private autoSaveInterval = parseInt(localStorage.getItem('swarm-autosave') ?? '120', 10);
  private elSettings!: HTMLElement;

  /* 从其它场景（探索/战略）带回、需在读档后应用的数据 */
  private pendingLoot: string[] = [];
  private pendingResources: { kind: ResourceKind; amount: number }[] = [];
  private pendingMapReturn: Record<ResourceKind, number> | null = null;
  private pendingAtWar: string[] | null = null;
  private pendingCasualties = 0;
  private pendingCrisis: { active: boolean; type?: string } | null = null;

  /* 事件系统 */
  private eventCountdown = 30 + Math.random() * 40;
  private eventCooldowns = new Map<string, number>();
  private eventActive = false;
  private currentEvent: GameEventDef | null = null;
  private eventChoiceMade = false;
  private elEventPopup!: HTMLElement;
  private pendingChain: { id: string; timer: number } | null = null;

  /* Buff 系统 */
  buffs: { type: 'speed' | 'prod' | 'egg'; mult: number; remaining: number }[] = [];

  /* 冒险系统：休息虫子慢速产出资源 */
  private adventureAccum = 0;
  private adventureMax = 3;
  /** 被动食物消耗累积器 */
  foodDrainAccum = 0;

  /* 外交战争 */
  private atWar: string[] = [];
  private warRaidTimer = 45 + Math.random() * 30;
  /** 战争消耗计时 */
  private warAttritionTimer = 60;

  /* 银河危机 */
  private crisisActive = false;
  private crisisType = '';
  private crisisDrainTimer = 30;

  /* 成就系统 */
  private unlockedAchievements = new Set<string>();
  private achieveCheckTimer = 5;

  /* 事件日志 */
  private eventLog: string[] = [];
  private showLog = false;
  private elLog!: HTMLElement;

  /* 情境式新手引导 */
  private tutorialDone = new Set<string>();
  private tutorialTimer = 0;
  private elTutorial!: HTMLElement;
  /** 资源飘字节流（避免多蚁同时入库时刷屏） */
  private lastResFloat = -99;

  /* 主线任务系统 */
  private activeQuest: string = FIRST_QUEST;
  private completedQuests = new Set<string>();
  private elQuest!: HTMLElement;
  /* 事件记忆 flag */
  private eventFlags = new Set<string>();
  /* 图鉴 */
  private showCodex = false;
  private elCodex!: HTMLElement;
  /* 装备锻造 */
  private showForge = false;
  private elForge!: HTMLElement;
  /* 探索/危机标记（供任务判定） */
  private exploredOnce = false;
  private crisisSeenOnce = false;
  private pendingBossKilledId: string | null = null;
  private pendingExplored = false;
  /* 群落精华（击败群落 Boss 获得，用于顶层科技） */
  private essences: Partial<Record<Biome, number>> = {};
  private pendingRpEarned = 0;
  /* 每日挑战 */
  private gameSeed = 0;
  private isDaily = false;
  /* 巢穴防御战 */
  private raidActive = false;
  private invaders: Invader[] = [];
  private raidTotal = 0;
  private raidKilled = 0;

  /* 自动建造队列 */
  private buildQueue: RoomType[] = [];
  private buildQueueTimer = 0;

  /* 资源产出追踪 */
  resSnapshot: Record<ResourceKind, number> = { nectar: 0, leaves: 0, seeds: 0, soil: 0, sand: 0, water: 0, fungus: 0, organic: 0 };
  resRateTimer = 0;
  resRates: Record<ResourceKind, number> = { nectar: 0, leaves: 0, seeds: 0, soil: 0, sand: 0, water: 0, fungus: 0, organic: 0 };
  /** 净增速率（库存实际变化，采-吃之后的结余，可为负） */
  resNetRates: Record<ResourceKind, number> = { nectar: 0, leaves: 0, seeds: 0, soil: 0, sand: 0, water: 0, fungus: 0, organic: 0 };
  /** 累计采集量（只增不减，用于统计真实采集速率，不受消耗影响） */
  resGathered: Record<ResourceKind, number> = { nectar: 0, leaves: 0, seeds: 0, soil: 0, sand: 0, water: 0, fungus: 0, organic: 0 };
  resGatherSnapshot: Record<ResourceKind, number> = { nectar: 0, leaves: 0, seeds: 0, soil: 0, sand: 0, water: 0, fungus: 0, organic: 0 };

  /* 食物消耗来源追踪（供收支明细面板） */
  foodEggAccum = 0;
  foodPassiveAccum = 0;
  foodEggRate = 0;     // 产卵耗粮/分钟
  foodPassiveRate = 0; // 虫口吃饭/分钟
  private showBudget = false;
  private elBudget!: HTMLElement;

  /* 采集优先（信息素引导） */
  private gatherPriority: ResourceKind | 'auto' = 'auto';
  private elGatherPri!: HTMLElement;

  /* 多路线胜利 */
  private victoryType = '';
  private elVictory!: HTMLElement;
  private victoryCheckTimer = 0;

  /* 悬停提示 */
  private elTooltip!: HTMLElement;
  private hoverRoomIdx = -1;

  /* Phase 2: 科技 / 装备 / 探索 */
  rp = 0;
  techs = new Set<string>();
  private inventory: EquipInstance[] = [];
  private showExplore = false;
  private showTech = false;
  private abyssSelected = false;
  private techHoverId = '';
  private techFlash: { id: string; ok: boolean; timer: number } | null = null;
  private showMenu = false;
  private exploreBiome: Biome = 'grassland';
  private bossesKilled = new Set<string>();

  /* 渲染层 */
  private tileGfx!: Phaser.GameObjects.Graphics;
  private entityGfx!: Phaser.GameObjects.Graphics;
  private skyGfx!: Phaser.GameObjects.Graphics;
  private buildGfx!: Phaser.GameObjects.Graphics;
  private overlayGfx!: Phaser.GameObjects.Graphics;
  private queenSprite!: Phaser.GameObjects.Sprite;
  private terrainRT!: Phaser.GameObjects.RenderTexture;
  private roomRT!: Phaser.GameObjects.RenderTexture;
  private minimapRT!: Phaser.GameObjects.RenderTexture;
  private minimapGfx!: Phaser.GameObjects.Graphics;
  private roomSig = '';
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: Record<string, Phaser.Input.Keyboard.Key>;
  private keysDown = new Set<string>();
  private _onKeyDown = (ev: KeyboardEvent) => {
    this.keysDown.add(ev.code);
    this.debugKey = ev.code;
    if (ev.code === 'Escape') { this.toggleMenu(); return; }
    if (this.eventActive) { this.handleEventPopupKey(ev.code); return; } // 事件弹窗打开时仅响应选择键
    if (this.showMenu) return; // 菜单打开时屏蔽按键
    switch (ev.code) {
      case 'KeyB': this.buildMode = !this.buildMode; if (!this.buildMode) this.demolishMode = false; this.showTech = false; this.showExplore = false; break;
      case 'KeyE': this.showExplore = !this.showExplore; this.buildMode = false; this.showTech = false; break;
      case 'KeyM': if (this.phase >= 1) this.openStrategyMap(); else this.showEvent('完成第一阶段后开放战略地图'); break;
      case 'KeyT': this.showTech = !this.showTech; this.buildMode = false; this.showExplore = false; break;
      case 'KeyL': this.showLog = !this.showLog; break;
      case 'KeyI': this.showBudget = !this.showBudget; break;
      case 'KeyC': this.showCodex = !this.showCodex; break;
      case 'KeyF': this.showForge = !this.showForge; break;
      case 'Space': ev.preventDefault(); this.togglePause(); break;
      case 'Digit1': case 'Numpad1':
        if (this.buildMode) { this.selectedRoom = RoomType.Nursery; this.showEvent('选择: 育婴室'); }
        if (this.showExplore) { this.exploreBiome = 'grassland'; this.abyssSelected = false; }
        break;
      case 'Digit2': case 'Numpad2':
        if (this.buildMode) { this.selectedRoom = RoomType.Storage; this.showEvent('选择: 储粮室'); }
        if (this.showExplore) { this.exploreBiome = 'forest'; this.abyssSelected = false; }
        break;
      case 'Digit3': case 'Numpad3':
        if (this.buildMode) { this.selectedRoom = RoomType.FungusGarden; this.showEvent('选择: 菌圃'); }
        if (this.showExplore) { this.exploreBiome = 'desert'; this.abyssSelected = false; }
        break;
      case 'Digit4': case 'Numpad4':
        if (this.buildMode) { this.selectedRoom = RoomType.Workshop; this.showEvent('选择: 工坊'); }
        if (this.showExplore) { this.exploreBiome = 'swamp'; this.abyssSelected = false; }
        break;
      case 'Digit5': case 'Numpad5':
        if (this.buildMode) { this.selectedRoom = RoomType.Barracks; this.showEvent('选择: 兵营'); }
        if (this.showExplore) { this.exploreBiome = 'tundra'; this.abyssSelected = false; }
        break;
      case 'Digit6': case 'Numpad6':
        if (this.buildMode) { this.selectedRoom = RoomType.Lab; this.showEvent('选择: 实验室'); }
        if (this.showExplore) { this.exploreBiome = 'volcano'; this.abyssSelected = false; }
        break;
      case 'Digit7': case 'Numpad7':
        if (this.showExplore && this.phase >= 2) { this.exploreBiome = 'void'; this.abyssSelected = false; }
        break;
      case 'Digit8': case 'Numpad8':
        if (this.showExplore && this.phase >= 1) this.abyssSelected = true;
        break;
      case 'Enter': case 'NumpadEnter':
        if (this.showExplore) this.startExploration(this.abyssSelected);
        break;
      case 'BracketLeft':
        this.adventureMax = Math.max(0, this.adventureMax - 1);
        this.showEvent(`冒险上限: ${this.adventureMax}`);
        break;
      case 'BracketRight':
        this.adventureMax = Math.min(30, this.adventureMax + 1);
        this.showEvent(`冒险上限: ${this.adventureMax}`);
        break;
      case 'F5':
        ev.preventDefault();
        this.saveGame().then(() => this.showEvent('已保存'));
        break;
      case 'F9':
        ev.preventDefault();
        SaveManager.load(this.saveSlot).then(d => { if (d) { this.applySave(d); this.showEvent('已加载存档'); } });
        break;
    }
  };
  private _onKeyUp = (ev: KeyboardEvent) => { this.keysDown.delete(ev.code); };

  /* UI (DOM 覆盖层) */
  private uiLayer!: HTMLElement;
  private uiBg!: HTMLElement;
  private elTitle!: HTMLElement;
  private elResL!: HTMLElement;
  private elResR!: HTMLElement;
  private elPop!: HTMLElement;
  private elPopStatus!: HTMLElement;
  private elHappy!: HTMLElement;
  private elQueen!: HTMLElement;
  private elQueenBar!: HTMLElement;
  private elWarn!: HTMLElement;
  private elHappyBar!: HTMLElement;
  private elRP!: HTMLElement;
  private elPhase!: HTMLElement;
  private elBuild!: HTMLElement;
  private elEvent!: HTMLElement;
  private elHint!: HTMLElement;
  private elExplore!: HTMLElement;
  private elTech!: HTMLElement;
  private elMenu!: HTMLElement;
  private elResRate!: HTMLElement;

  constructor() { super({ key: 'ColonyScene' }); }

  /** 接收菜单/探索/战略地图返回数据 */
  init(data: { continue?: boolean; slot?: number; loot?: string[]; resources?: { kind: ResourceKind; amount: number }[]; bossKilledId?: string | null; explored?: boolean; rpEarned?: number; seed?: number; daily?: boolean; mapReturn?: Record<ResourceKind, number>; atWar?: string[]; popDelta?: number; casualties?: number; crisisActive?: boolean; crisisType?: string }): void {
    if (data.continue) this.shouldLoad = true;
    this.saveSlot = data.slot ?? SaveManager.getCurrentSlot();
    SaveManager.setCurrentSlot(this.saveSlot);
    this.gameSeed = data.seed ?? 0;
    this.isDaily = data.daily ?? false;
    // 带回的数据先暂存，待读档完成后在 applyPendingReturns() 中应用。
    // init 早于 create/applySave，若在此直接改 this.res/inventory 会被读档覆盖。
    this.pendingLoot = data.loot ?? [];
    this.pendingResources = data.resources ?? [];
    this.pendingMapReturn = data.mapReturn ?? null;
    this.pendingAtWar = data.atWar ?? null;
    this.pendingCasualties = data.casualties ?? 0;
    this.pendingBossKilledId = data.bossKilledId ?? null;
    this.pendingExplored = data.explored ?? false;
    this.pendingRpEarned = data.rpEarned ?? 0;
    if (data.crisisActive) this.pendingCrisis = { active: true, type: data.crisisType };
    if (data.popDelta) { /* 军团消耗虫口已在战略地图扣除 */ }
  }

  preload(): void {
    this.load.spritesheet(TEX.creatures, 'assets/creatures.png', { frameWidth: 16, frameHeight: 16 });
    this.load.spritesheet(TEX.dungeon, 'assets/dungeon.png', { frameWidth: 16, frameHeight: 16 });
  }

  create(): void {
    try {
    this.world = new World();
    this.world.gatherMult = hasMetaUpgrade('gather1') ? 0.87 : 1; // 信息素网络：全局干活提速

    if (this.shouldLoad) {
      this.shouldLoad = false;
      this.world.generate(); // 先生成占位，异步加载覆盖
      SaveManager.load(this.saveSlot).then(d => {
        if (d) { this.applySave(d); this.applyPendingReturns(); }
        else this.showEvent('无存档，已开始新游戏');
      }).catch(() => this.showEvent('存档读取失败'));
    } else {
      resetStrategicState(); // 新游戏：清空上一局残留的战略状态
      this.world.generate(this.gameSeed > 0 ? this.gameSeed : undefined);
      let startWorkers = START_WORKERS;
      if (hasMetaUpgrade('worker1')) startWorkers += 2;
      if (hasMetaUpgrade('worker2')) startWorkers += 3;
      for (let i = 0; i < startWorkers; i++)
        this.ants.push(new Ant(this, this.world, this.world.queenPos.x - 2 + (i % 5) * 2, this.world.queenPos.y + 1 + Math.floor(i / 5)));
      if (hasMetaUpgrade('res1')) for (const k of ALL_RES) this.res[k] += 40;
      if (hasMetaUpgrade('equip1')) {
        const ids = Object.keys(EQUIPS);
        for (let i = 0; i < 2; i++) this.inventory.push(makeEquipInstance(ids[Math.floor(Math.random() * ids.length)]));
      }
    }

    this.skyGfx = this.add.graphics().setDepth(0);
    this.buildGfx = this.add.graphics().setDepth(4);
    this.entityGfx = this.add.graphics().setDepth(5);
    this.overlayGfx = this.add.graphics().setScrollFactor(0).setDepth(90);

    // 虫后像素精灵（橙龙，放大显威严）
    this.queenSprite = this.add.sprite(0, 0, TEX.creatures, SPR.queen).setDepth(6).setScale(1.8);

    // 地形烘焙纹理（仅在世界变化时重绘）
    this.terrainRT = this.add.renderTexture(0, 0, COLS * TILE, ROWS * TILE).setDepth(1).setOrigin(0, 0);
    // 资源图标层（画在地形之上，避免被矿脉深色底衬遮盖）
    this.tileGfx = this.add.graphics().setDepth(2);
    // 巢室烘焙纹理（仅在房间变化时重绘）
    this.roomRT = this.add.renderTexture(0, 0, COLS * TILE, ROWS * TILE).setDepth(3).setOrigin(0, 0);

    // 小地图：底图仅在世界变化时重绘，视口框/虫后标记每帧绘制
    this.minimapRT = this.add.renderTexture(0, 0, COLS, ROWS).setScrollFactor(0).setDepth(95).setScale(MINIMAP_SCALE).setOrigin(0, 0);
    this.minimapGfx = this.add.graphics().setScrollFactor(0).setDepth(96);

    const cam = this.cameras.main;
    cam.setBounds(0, 0, COLS * TILE, ROWS * TILE);
    cam.centerOn(this.world.queenPos.x * TILE, this.world.queenPos.y * TILE);
    cam.setZoom(2.2);

    this.cursors = this.input.keyboard!.createCursorKeys();
    this.wasd = this.input.keyboard!.addKeys('W,A,S,D') as Record<string, Phaser.Input.Keyboard.Key>;

    // 原生 DOM 键盘监听（绕过 Phaser 键盘插件）
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    this.events.once('shutdown', () => {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
    });

    this.input.on('pointerdown', (ptr: Phaser.Input.Pointer) => {
      if (ptr.rightButtonDown()) return;
      if (this.showMenu || this.eventActive) return;
      if (this.showTech) { this.handleTechClick(ptr); return; }
      if (this.showExplore) return;
      const wp = ptr.positionToCamera(cam) as Phaser.Math.Vector2;
      const tx = Math.floor(wp.x / TILE), ty = Math.floor(wp.y / TILE);
      if (this.buildMode) {
        if (this.demolishMode) this.demolishAt(tx, ty); else this.tryPlaceRoom(tx, ty);
        return;
      }
      // 防御战：点击入侵者集火 + 即时伤害
      if (this.raidActive) {
        const inv = this.findInvaderAt(wp.x, wp.y);
        if (inv) {
          for (const v of this.invaders) v.focused = false;
          inv.focused = true;
          inv.hp -= 6;
          SFX.click();
          if (inv.hp <= 0) { this.invaders = this.invaders.filter(v => v !== inv); this.raidKilled++; SFX.hit(); }
          return;
        }
      }
      // 手动挖掘优先：点泥土直接挖（虫子只站在已挖空的格子上，不会和切职业冲突）
      if (this.world.dig(tx, ty)) { this.res.soil++; this.resGathered.soil++; this.spawnDigParticles(tx, ty); return; }
      // 点击工虫切换职业
      const clickedAnt = this.findAntAt(wp.x, wp.y);
      if (clickedAnt) { this.cycleCaste(clickedAnt); return; }
    });

    // 右键：建造模式下把选中巢室加入自动建造队列
    const canvas = this.game.canvas;
    const onCtxMenu = (ev: Event) => {
      if (!this.buildMode) return;
      ev.preventDefault();
      if (this.buildQueue.length >= 20) { this.showEvent('建造队列已满(20)'); return; }
      this.buildQueue.push(this.selectedRoom);
      this.showEvent(`加入队列: ${ROOM_DEFS[this.selectedRoom].name} (共${this.buildQueue.length})`);
    };
    canvas.addEventListener('contextmenu', onCtxMenu);
    this.events.once('shutdown', () => canvas.removeEventListener('contextmenu', onCtxMenu));

    // 悬停提示
    this.input.on('pointermove', (ptr: Phaser.Input.Pointer) => {
      if (this.showTech) { this.updateTechTooltip(ptr); return; }
      if (this.showMenu || this.eventActive || this.showExplore || this.buildMode) {
        this.elTooltip.style.display = 'none';
        return;
      }
      const wp = ptr.positionToCamera(cam) as Phaser.Math.Vector2;
      const tx = Math.floor(wp.x / TILE), ty = Math.floor(wp.y / TILE);
      let tip = '';
      // 巢室
      for (const room of this.world.rooms) {
        if (tx >= room.x && tx < room.x + room.w && ty >= room.y && ty < room.y + room.h) {
          const def = ROOM_DEFS[room.type];
          const count = this.world.countRooms(room.type);
          tip = `${def.name} ×${count}\n${def.desc}`;
          if (room.type === RoomType.Nursery) tip += `\n当前: 孵化速度 +${count * 30}%`;
          else if (room.type === RoomType.Storage) tip += `\n当前: 食物上限 +${count * 50}`;
          else if (room.type === RoomType.FungusGarden) tip += `\n当前: 真菌 +${count * 2}/分钟`;
          else if (room.type === RoomType.Workshop) tip += `\n当前: RP +${count * 8}/分钟`;
          else if (room.type === RoomType.Barracks) tip += `\n当前: 防御 +${count * 2}`;
          else if (room.type === RoomType.Lab) tip += `\n当前: RP +${count * 15}/分钟`;
          break;
        }
      }
      // 虫后
      if (!tip) {
        const qx = this.world.queenPos.x, qy = this.world.queenPos.y;
        if (Math.abs(tx - qx) <= 3 && Math.abs(ty - qy) <= 2) {
          const pct = Math.max(0, 1 - this.eggTimer / QUEEN_EGG_INTERVAL);
          tip = `虫后\n产卵进度 ${Math.round(pct * 100)}%\n消耗 ${QUEEN_EGG_COST} 食物/卵`;
        }
      }
      // 资源瓦片
      if (!tip && this.world.inBounds(tx, ty)) {
        const t = this.world.grid[ty][tx];
        if (isResource(t)) {
          const kind = TILE_TO_RESOURCE[t]!;
          tip = `${RESOURCE_NAMES[kind]}\n工虫会自动采集`;
        } else if (t === Tile.Soil) {
          tip = '泥土\n点击挖掘 (获得泥土)';
        }
      }
      if (tip) {
        this.elTooltip.textContent = tip;
        this.elTooltip.style.display = 'block';
        this.elTooltip.style.left = `${ptr.x + 14}px`;
        this.elTooltip.style.top = `${ptr.y + 10}px`;
      } else {
        this.elTooltip.style.display = 'none';
      }
    });

    this.events.on('resourceGained', (kind: ResourceKind, n: number) => {
      this.res[kind] += n; this.resGathered[kind] += n;
      // 入库飘字（节流，避免多蚁同时入库刷屏）
      if (this.gameTime - this.lastResFloat > 0.7) {
        this.lastResFloat = this.gameTime;
        const dp = this.world.depositPos;
        this.spawnFloatText(dp.x * TILE + TILE / 2, dp.y * TILE, `+${n} ${RESOURCE_NAMES[kind]}`, '#c0d0a0');
      }
    });
    this.events.on('adventureReturn', () => {
      // 冒险奖励：3~6随机资源，15%概率额外稀有奖励
      const amount = 3 + Math.floor(Math.random() * 4);
      for (let i = 0; i < amount; i++) {
        const kind = ALL_RES[Math.floor(Math.random() * ALL_RES.length)];
        this.res[kind] += 1; this.resGathered[kind] += 1;
      }
      if (Math.random() < 0.15) {
        const rare: ResourceKind[] = ['sand', 'water', 'organic'];
        const rk = rare[Math.floor(Math.random() * rare.length)];
        this.res[rk] += 2; this.resGathered[rk] += 2;
      }
    });
    this.createUI();
    BGM.start(); // 环境音乐（幂等，需用户手势后——进入本场景前已点击过菜单）
    SFX.setVolume(parseInt(localStorage.getItem('swarm-volume') ?? '30', 10) / 100);
    this.world.dirty = true;
    this.resSnapshot = { ...this.res };
    this.resGatherSnapshot = { ...this.resGathered };
    } catch (e) {
      const d = document.getElementById('dbg');
      if (d) { d.textContent = 'CREATE ERROR: ' + e; d.style.color = '#f44'; }
    }
  }

  private createUI(): void {
    this.uiLayer = document.getElementById('ui-layer')!;
    this.uiLayer.innerHTML = '';
    const F = '"Microsoft YaHei","PingFang SC",sans-serif';
    const mk = (css: string): HTMLElement => {
      const d = document.createElement('div');
      d.style.cssText = `position:absolute;pointer-events:none;font-family:${F};white-space:pre;${css}`;
      this.uiLayer.appendChild(d);
      return d;
    };
    // HUD 背景面板
    this.uiBg = mk('left:8px;top:4px;width:250px;height:216px;background:rgba(18,16,26,0.85);border:1px solid rgba(58,53,80,0.6);border-radius:6px;');
    this.elTitle = mk('left:16px;top:10px;font-size:14px;color:#e8e0d0;');
    this.elTitle.textContent = '虫 群 纪 元';
    this.elResL = mk('left:16px;top:30px;font-size:11px;color:#c8c0b0;line-height:1.5;');
    this.elResR = mk('left:135px;top:30px;font-size:11px;color:#c8c0b0;line-height:1.5;');
    this.elPop = mk('left:16px;top:108px;font-size:12px;color:#e8a060;');
    this.elPopStatus = mk('left:16px;top:124px;font-size:10px;color:#a0a8b8;');
    this.elHappy = mk('left:130px;top:108px;font-size:11px;color:#80d0a0;');
    this.elQueen = mk('left:16px;top:142px;font-size:11px;color:#8a8478;');
    this.elQueen.textContent = '虫后产卵';
    this.elQueenBar = mk('left:80px;top:145px;width:70px;height:7px;background:rgba(0,0,0,0.4);');
    this.elQueenBar.innerHTML = '<div style="height:100%;width:0%;background:#f0c040"></div>';
    this.elWarn = mk('left:170px;top:142px;font-size:11px;color:#ff5555;');
    this.elHappyBar = mk('left:175px;top:111px;width:60px;height:6px;background:rgba(0,0,0,0.3);');
    this.elHappyBar.innerHTML = '<div style="height:100%;width:50%;background:#60c090"></div>';
    this.elRP = mk('left:16px;top:162px;font-size:11px;color:#a0b0e0;');
    this.elPhase = mk('left:16px;top:180px;font-size:10px;color:#a0a0b0;');
    this.elBuild = mk('right:12px;top:50px;width:272px;max-height:72vh;overflow-y:auto;display:none;font-size:11px;color:#c8c0b0;background:rgba(16,14,24,0.95);border:1px solid rgba(58,53,80,0.7);border-radius:8px;padding:10px 12px;line-height:1.4;z-index:40;');
    this.elBuild.style.pointerEvents = 'auto';
    this.elBuild.onclick = (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-demolish]')) { this.demolishMode = !this.demolishMode; this.renderBuildPanel(); return; }
      const el = t.closest('[data-rt]') as HTMLElement | null;
      if (el && el.dataset.rt) { this.selectedRoom = el.dataset.rt as RoomType; this.demolishMode = false; }
    };
    this.elEvent = mk('left:50%;top:30%;transform:translate(-50%,-50%);font-size:19px;font-weight:bold;color:#ffe8c0;text-align:center;' +
      'background:rgba(18,16,26,0.94);border:1px solid #7a6a48;border-radius:10px;padding:12px 26px;max-width:72%;line-height:1.5;' +
      'white-space:normal;text-shadow:0 1px 3px rgba(0,0,0,0.85);box-shadow:0 4px 18px rgba(0,0,0,0.5);');
    this.elHint = mk('left:14px;bottom:6px;font-size:11px;color:#c8c0b0;background:rgba(18,16,26,0.7);padding:3px 10px;border-radius:4px;');
    // 全局变速控件（右下角）
    this.elSpeed = mk('right:12px;bottom:10px;display:flex;gap:4px;align-items:center;');
    this.elSpeed.style.pointerEvents = 'auto';
    const speedDefs = [{ v: 0, label: '⏸' }, { v: 1, label: '1×' }, { v: 2, label: '2×' }, { v: 3, label: '3×' }];
    this.speedBtns = speedDefs.map(sd => {
      const b = document.createElement('div');
      b.style.cssText = 'padding:5px 11px;font-size:12px;color:#c8c0b0;cursor:pointer;pointer-events:auto;user-select:none;' +
        'background:rgba(30,28,42,0.9);border:1px solid #4a4560;border-radius:4px;transition:all 0.1s;';
      b.textContent = sd.label;
      b.onclick = () => this.setGameSpeed(sd.v);
      this.elSpeed.appendChild(b);
      return { v: sd.v, el: b };
    });
    this.updateSpeedUI();
    // 收支明细面板（I 键切换）
    this.elBudget = mk('left:8px;top:236px;width:250px;display:none;font-size:11px;color:#c8c0b0;background:rgba(18,16,26,0.92);border:1px solid rgba(58,53,80,0.6);border-radius:6px;padding:10px 14px;line-height:1.7;');
    this.elBudget.style.pointerEvents = 'auto';
    // 采集优先标签（点击循环切换）
    this.elGatherPri = mk('left:270px;top:12px;font-size:11px;color:#a0d8c0;background:rgba(18,16,26,0.9);border:1px solid rgba(60,90,80,0.7);border-radius:5px;padding:5px 12px;cursor:pointer;user-select:none;transition:all 0.12s;');
    this.elGatherPri.style.pointerEvents = 'auto';
    this.elGatherPri.textContent = '采集优先: 自动(最近) ⟳';
    this.elGatherPri.onmouseenter = () => { this.elGatherPri.style.borderColor = '#f0c040'; this.elGatherPri.style.color = '#f0c040'; };
    this.elGatherPri.onmouseleave = () => { this.elGatherPri.style.borderColor = 'rgba(60,90,80,0.7)'; this.elGatherPri.style.color = '#a0d8c0'; };
    this.elGatherPri.onclick = () => this.cycleGatherPriority();
    // 胜利界面
    this.elVictory = mk('left:0;top:0;width:100%;height:100%;display:none;align-items:center;justify-content:center;background:rgba(5,5,10,0.8);z-index:300;');
    this.elVictory.style.pointerEvents = 'auto';
    // 探索菜单（居面板）
    this.elExplore = mk('left:0;top:0;width:100%;height:100%;display:none;align-items:center;justify-content:center;');
    this.elExplore.style.pointerEvents = 'auto';
    this.elExplore.onclick = (e) => {
      const t = e.target as HTMLElement;
      const biome = t.closest('[data-biome]') as HTMLElement | null;
      if (biome && biome.dataset.biome) { this.exploreBiome = biome.dataset.biome as Biome; this.abyssSelected = false; return; }
      if (t.closest('[data-abyss]')) { this.abyssSelected = true; return; }
      if (t.closest('[data-start]')) { this.startExploration(this.abyssSelected); return; }
    };
    // 科技树面板
    this.elTech = mk('left:0;top:0;width:100%;height:100%;display:none;');
    // ESC 游戏内菜单
    this.elMenu = mk('left:0;top:0;width:100%;height:100%;display:none;background:rgba(5,5,10,0.8);');
    this.elMenu.style.cssText += 'display:none;align-items:center;justify-content:center;';
    this.elMenu.innerHTML =
      '<div style="text-align:center;font-family:' + F + '">' +
      '<div style="font-size:18px;color:#e8e0d0;margin-bottom:24px;letter-spacing:6px">菜 单</div>' +
      '<div id="menu-btns" style="display:flex;flex-direction:column;gap:10px;align-items:center"></div></div>';
    const mb = this.elMenu.querySelector('#menu-btns') as HTMLElement;
    const mkBtn = (label: string, cb: () => void) => {
      const b = document.createElement('div');
      b.style.cssText = 'width:180px;padding:10px 0;text-align:center;font-size:13px;color:#e8e0d0;cursor:pointer;' +
        'pointer-events:auto;background:rgba(30,28,42,0.95);border:1px solid #4a4560;border-radius:5px;user-select:none;transition:all 0.12s;';
      b.textContent = label;
      b.onmouseenter = () => { b.style.borderColor = '#f0c040'; b.style.color = '#f0c040'; };
      b.onmouseleave = () => { b.style.borderColor = '#4a4560'; b.style.color = '#e8e0d0'; };
      b.onclick = cb;
      mb.appendChild(b);
    };
    mkBtn('继续游戏', () => this.toggleMenu());
    mkBtn('保存游戏', () => { this.saveGame().then(() => this.showEvent('已保存')); this.toggleMenu(); });
    mkBtn('读取存档', () => { SaveManager.load(this.saveSlot).then(d => { if (d) { this.applySave(d); this.showEvent('已加载存档'); } }); this.toggleMenu(); });
    mkBtn('设置', () => this.openSettings());
    mkBtn('返回主菜单', () => { this.cleanup(); this.scene.start('MenuScene'); });
    // 设置浮层
    this.elSettings = mk('left:0;top:0;width:100%;height:100%;display:none;align-items:center;justify-content:center;background:rgba(5,5,10,0.7);z-index:200;');
    this.elSettings.style.pointerEvents = 'auto';
    // 悬停提示
    this.elTooltip = mk('display:none;font-size:11px;color:#e0d8c8;background:rgba(18,16,26,0.92);border:1px solid #4a4560;border-radius:5px;padding:6px 10px;line-height:1.5;max-width:200px;white-space:normal;z-index:30;');
    // 事件弹窗（全屏 flex 居中）
    this.elEventPopup = mk('left:0;top:0;width:100%;height:100%;display:none;align-items:center;justify-content:center;');
    // 事件日志面板（L键切换）
    this.elLog = mk('right:8px;top:8px;width:240px;max-height:300px;overflow-y:auto;display:none;font-size:10px;color:#a0a0b0;background:rgba(18,16,26,0.9);border:1px solid rgba(58,53,80,0.6);border-radius:6px;padding:8px;line-height:1.6;');
    // 新手引导气泡（顶部居中，一次性提示）
    this.elTutorial = mk('left:50%;top:96px;transform:translateX(-50%);font-size:12px;color:#b0e8b0;background:rgba(18,28,18,0.92);border:1px solid #4a8a4a;border-radius:6px;padding:8px 18px;display:none;max-width:420px;text-align:center;line-height:1.6;z-index:25;');
    // 主线任务指示条（顶部居中常驻）
    this.elQuest = mk('left:50%;top:14px;transform:translateX(-50%);font-size:11px;color:#f0c040;background:rgba(22,18,10,0.8);border:1px solid rgba(140,110,45,0.5);border-radius:4px;padding:4px 16px;display:none;z-index:20;max-width:520px;text-align:center;');
    // 图鉴面板（C 键切换）
    this.elCodex = mk('left:50%;top:50%;transform:translate(-50%,-50%);width:480px;max-height:72vh;overflow-y:auto;display:none;background:rgba(16,14,24,0.97);border:1px solid #5a5070;border-radius:8px;padding:20px 24px;z-index:40;line-height:1.6;');
    // 锻造面板（F 键切换，点击委托）
    this.elForge = mk('left:50%;top:50%;transform:translate(-50%,-50%);width:400px;max-height:72vh;overflow-y:auto;display:none;background:rgba(16,14,24,0.97);border:1px solid #5a5070;border-radius:8px;padding:20px 24px;z-index:40;line-height:1.5;');
    this.elForge.addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest('[data-idx]');
      if (row) this.craftRecipe(parseInt(row.getAttribute('data-idx')!, 10));
    });
    // 资源产出速率（嵌在左上角 HUD 框内，updateUI 会下拉框高把它包住）
    this.elResRate = mk('left:16px;top:200px;font-size:10px;color:#80a0b0;line-height:1.4;');
    // 场景关闭时清理 DOM
    this.events.once('shutdown', () => { this.cleanup(); });
  }

  private cleanup(): void {
    const layer = document.getElementById('ui-layer');
    if (layer) layer.innerHTML = '';
  }

  update(_t: number, delta: number): void {
    try {
    const rdt = delta / 1000;          // 真实帧时间：镜头用它，暂停时也能移动视角
    const dt = rdt * this.gameSpeed;   // 模拟时间：暂停(0)时整个殖民模拟冻结
    this.gameTime += dt;
    this.handleCamera(rdt);
    this.updateAnts(dt);
    this.updateEggs(dt);
    this.populationSys.updateQueen(this, dt);
    this.populationSys.updateFoodConsumption(this, dt);
    this.happinessSys.update(this, dt);
    this.updateRaids(dt);
    this.economySys.updateFungusGardens(this, dt);
    this.economySys.updateProduction(this, dt);
    this.economySys.updateResearch(this, dt);
    this.updateAdventure(dt);
    this.updateWarRaids(dt);
    this.updateWarAttrition(dt);
    this.updateCrisisEffects(dt);
    this.updateAchievements(dt);
    this.updateBuildQueue(dt);
    this.economySys.updateResRates(this, dt);
    this.checkPhaseTransition();
    this.checkTutorial(dt);
    if (this.crisisActive) this.crisisSeenOnce = true;
    this.checkQuests();
    this.checkVictories(dt);
    if (this.eventTimer > 0) this.eventTimer -= dt;
    this.autoSaveTimer -= dt;
    if (this.autoSaveInterval > 0 && this.autoSaveTimer <= 0) { this.autoSaveTimer = this.autoSaveInterval; this.saveGame(); }
    // 事件系统
    for (const [k, v] of this.eventCooldowns) { if (v <= 0) this.eventCooldowns.delete(k); else this.eventCooldowns.set(k, v - dt); }
    if (this.pendingChain) {
      this.pendingChain.timer -= dt;
      if (this.pendingChain.timer <= 0 && !this.eventActive && !this.showMenu) {
        const chainEv = GAME_EVENTS.find(e => e.id === this.pendingChain!.id);
        this.pendingChain = null;
        if (chainEv) this.showEventPopup(chainEv);
      }
    }
    if (!this.eventActive && !this.showMenu && !this.showTech && !this.showExplore) {
      this.eventCountdown -= dt;
      if (this.eventCountdown <= 0) { this.eventCountdown = 35 + Math.random() * 50; this.triggerRandomEvent(); }
    }
    // Buff 倒计时
    for (let i = this.buffs.length - 1; i >= 0; i--) {
      this.buffs[i].remaining -= dt;
      if (this.buffs[i].remaining <= 0) this.buffs.splice(i, 1);
    }
    if (this.world.dirty) { this.renderTiles(); this.renderMinimapBase(); this.world.dirty = false; }
    // 渲染节流 30fps：地图/房间/蚂蚁重绘减半帧率，观感几乎无差别，CPU 占用大幅下降
    this.renderTimer -= rdt;
    if (this.renderTimer <= 0) {
      this.renderTimer = 0.033;
      this.renderRooms();
      this.renderSky();
      this.renderEntities();
      this.renderRaid();
      if (this.buildMode) this.renderBuildPreview(); else this.buildGfx.clear();
      this.renderMinimapFrame();
      this.overlayGfx.clear();
      this.updateOverlayTexts();
    }
    if (this.techFlash) { this.techFlash.timer -= rdt; if (this.techFlash.timer <= 0) this.techFlash = null; }
    // UI 节流 5 次/秒：资源数字无需 60fps 刷新，避免每帧 innerHTML 触发解析和布局
    this.uiTimer -= rdt;
    if (this.uiTimer <= 0) { this.uiTimer = 0.2; this.updateUI(); }
    } catch (e) {
      const err = document.getElementById('err');
      if (err && !err.dataset.updateLogged) {
        err.dataset.updateLogged = '1';
        err.style.display = 'block';
        err.textContent = '[UPDATE ERROR] ' + e + '\n' + ((e as Error)?.stack ?? '');
      }
      const d = document.getElementById('dbg');
      if (d) { d.textContent = 'UPDATE ERROR: ' + e; d.style.color = '#f44'; }
    }
  }

  /* ── 系统 ── */

  private handleCamera(dt: number): void {
    const c = this.cameras.main, s = 280 * dt;
    const k = this.keysDown;
    if (this.cursors.left.isDown || this.wasd.A.isDown || k.has('KeyA')) c.scrollX -= s;
    if (this.cursors.right.isDown || this.wasd.D.isDown || k.has('KeyD')) c.scrollX += s;
    if (this.cursors.up.isDown || this.wasd.W.isDown || k.has('KeyW')) c.scrollY -= s;
    if (this.cursors.down.isDown || this.wasd.S.isDown || k.has('KeyS')) c.scrollY += s;
  }

  private wakeTimer = 0;
  private updateAnts(dt: number): void {
    const speedBuff = this.buffs.filter(b => b.type === 'speed').reduce((m, b) => m * b.mult, 1);
    const eng4Mult = this.techs.has('eng4') ? 1.3 : 1;
    const sm = (0.5 + this.happiness / 100) * speedBuff * eng4Mult * this.achieveBuff('speed');
    for (const a of this.ants) { a.speedMult = sm; a.update(dt); }

    // 有活干就唤醒休息虫和回巢虫（冒险虫不打断，让它们跑完全程）
    this.wakeTimer -= dt;
    if (this.wakeTimer <= 0) {
      this.wakeTimer = 1;
      const hasWork = this.world.hasUnclaimedWork();
      if (hasWork) for (const a of this.ants) {
        if (a.isResting || a.state === 'toRest') a.wake();
      }
    }

    // 分离：空间分桶防抱团（O(n)代替O(n²)）
    const minD = TILE * 0.6;
    const minD2 = minD * minD;
    const cellSize = minD;
    const buckets = new Map<number, Ant[]>();
    const active: Ant[] = [];
    for (const a of this.ants) {
      if (a.isResting || a.isOnAdventure || a.state === 'idle') continue;
      active.push(a);
      const cx = Math.floor(a.x / cellSize), cy = Math.floor(a.y / cellSize);
      const key = cy * 256 + cx;
      let arr = buckets.get(key);
      if (!arr) { arr = []; buckets.set(key, arr); }
      arr.push(a);
    }
    for (const a of active) {
      const cx = Math.floor(a.x / cellSize), cy = Math.floor(a.y / cellSize);
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
        const arr = buckets.get((cy + oy) * 256 + (cx + ox));
        if (!arr) continue;
        for (const b of arr) {
          if (b.id <= a.id) continue; // 每对只处理一次
          const dx = b.x - a.x, dy = b.y - a.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < minD2 && d2 > 0.01) {
            const d = Math.sqrt(d2);
            const ratio = 1 - d / minD;
            const push = (minD - d) * (0.35 + ratio * 0.3);
            const nx = dx / d, ny = dy / d;
            const nax = a.x - nx * push, nay = a.y - ny * push;
            const nbx = b.x + nx * push, nby = b.y + ny * push;
            if (this.world.walkable(Math.floor(nax / TILE), Math.floor(nay / TILE))) { a.x = nax; a.y = nay; }
            if (this.world.walkable(Math.floor(nbx / TILE), Math.floor(nby / TILE))) { b.x = nbx; b.y = nby; }
          }
        }
      }
    }
  }

  private updateEggs(dt: number): void {
    const bonus = 1 + this.world.countRooms(RoomType.Nursery) * 0.3;
    for (let i = this.eggs.length - 1; i >= 0; i--) {
      this.eggs[i].timer -= dt * bonus;
      if (this.eggs[i].timer <= 0) {
        const e = this.eggs[i];
        this.ants.push(new Ant(this, this.world, e.x, e.y));
        this.eggs.splice(i, 1);
        this.spawnFloatText(e.x * TILE + TILE / 2, e.y * TILE, '+1 工虫', '#a0e0a0');
      }
    }
  }

  totalFood(): number { return FOOD_KINDS.reduce((s, k) => s + this.res[k], 0); }
  foodCapacity(): number { return 100 + this.world.countRooms(RoomType.Storage) * 50; }

  private updateRaids(dt: number): void {
    // 防御战进行中：推进战斗
    if (this.raidActive) { this.updateRaidBattle(dt); return; }
    // 弹窗/菜单打开时不发动突袭
    if (this.eventActive || this.showMenu) return;
    this.raidTimer -= dt;
    if (this.raidTimer <= 0) {
      this.raidTimer = RAID.minInterval + Math.random() * (RAID.maxInterval - RAID.minInterval);
      if (Math.random() < RAID.chance) {
        const str = RAID.baseStrength + (this.gameTime / DAY_LENGTH) * RAID.strengthGrowth;
        this.lastRaidTime = this.gameTime;
        this.startRaidBattle(str);
      }
    }
  }

  /** 发动巢穴防御战：生成入侵者扑向储粮点 */
  private startRaidBattle(str: number): void {
    this.raidActive = true;
    this.invaders = [];
    this.raidKilled = 0;
    this.raidTotal = Math.min(8, 2 + Math.floor(str / 4));
    const hpEach = Math.round(8 + str * 1.5);
    const np = this.world.nestPos;
    for (let i = 0; i < this.raidTotal; i++) {
      const ang = (i / this.raidTotal) * Math.PI * 2 + Math.random() * 0.5;
      const dist = TILE * (5 + Math.random() * 2);
      this.invaders.push({
        x: np.x * TILE + TILE / 2 + Math.cos(ang) * dist,
        y: np.y * TILE + TILE / 2 + Math.sin(ang) * dist,
        hp: hpEach, maxHp: hpEach, focused: false,
      });
    }
    SFX.crisis();
    this.showEvent(`⚔ 螨虫来袭！${this.raidTotal} 只入侵者扑向储粮点，点击它们集火！`);
  }

  /** 推进防御战：入侵者移动、守卫输出、结算 */
  private updateRaidBattle(dt: number): void {
    const dpx = this.world.depositPos.x * TILE + TILE / 2;
    const dpy = this.world.depositPos.y * TILE + TILE / 2;
    // 守卫总输出（兵虫 + 兵营 + 全虫少量）
    const soldiers = this.ants.filter(a => a.caste === 'soldier').length;
    const barracks = this.world.countRooms(RoomType.Barracks);
    let dps = soldiers * 6 + barracks * 4 + this.ants.length * 0.3;
    if (this.techs.has('mil2')) dps *= 1.15;
    // 优先集火目标，其次最近者
    let target: Invader | null = this.invaders.find(v => v.focused) ?? null;
    if (!target) {
      let best = Infinity;
      for (const v of this.invaders) {
        const d = (v.x - dpx) ** 2 + (v.y - dpy) ** 2;
        if (d < best) { best = d; target = v; }
      }
    }
    if (target) {
      target.hp -= dps * dt;
      if (target.hp <= 0) {
        this.invaders = this.invaders.filter(v => v !== target);
        this.raidKilled++;
        SFX.hit();
      }
    }
    // 入侵者向储粮点移动
    const speed = TILE * 0.8;
    for (let i = this.invaders.length - 1; i >= 0; i--) {
      const v = this.invaders[i];
      const dx = dpx - v.x, dy = dpy - v.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < TILE * 0.6) {
        let loss = Math.min(this.totalFood(), 4);
        if (this.techs.has('eco2')) loss = Math.ceil(loss / 2);
        let rem = loss;
        for (const k of FOOD_KINDS) { const t = Math.min(this.res[k], rem); this.res[k] -= t; rem -= t; }
        this.invaders.splice(i, 1);
        this.spawnFloatText(v.x, v.y, `-${loss} 食物`, '#ff6050');
        continue;
      }
      v.x += (dx / dist) * speed * dt;
      v.y += (dy / dist) * speed * dt;
    }
    // 结束判定
    if (this.invaders.length === 0) {
      this.raidActive = false;
      if (this.raidKilled >= this.raidTotal) {
        this.happiness = Math.min(HAPPINESS.max, this.happiness + 4);
        this.res.organic += 3; this.resGathered.organic += 3;
        SFX.victory();
        this.showEvent('✅ 全歼入侵者！幸福 +4，有机质 +3');
      } else {
        this.showEvent(`防御结束：击杀 ${this.raidKilled}/${this.raidTotal}，部分螨虫抢粮逃走`);
      }
    }
  }

  /** 查找世界坐标处的入侵者（供点击集火） */
  private findInvaderAt(wx: number, wy: number): Invader | null {
    for (const v of this.invaders) {
      const dx = v.x - wx, dy = v.y - wy;
      if (dx * dx + dy * dy < 169) return v; // 半径 13
    }
    return null;
  }

  fungusAccum = 0;
  rpAccum = 0;

  private updateAdventure(dt: number): void {
    this.adventureAccum += dt;
    if (this.adventureAccum < 50) return;
    this.adventureAccum = 0;
    if (this.adventureMax <= 0) return;
    // 有活干就不冒险，优先采集
    if (this.world.hasUnclaimedWork()) return;
    // 最多派虫口20%去冒险（至少1只）
    const cap = Math.min(this.adventureMax, Math.max(1, Math.floor(this.ants.length * 0.2)));
    const candidates = this.ants.filter(a => a.canAdventure);
    if (candidates.length === 0) return;
    const crew = candidates.slice(0, cap);
    for (const a of crew) a.startAdventure(25); // 外出 25 秒
    SFX.adventure();
    this.showEvent(`${crew.length}只工虫出发冒险！`);
    this.spawnFloatText(crew[0].x, crew[0].y - 12, `${crew.length}只出发冒险!`, '#a0d8e8');
  }

  /** 战争突袭：交战期间敌方定期掠夺资源 */
  private updateWarRaids(dt: number): void {
    if (this.atWar.length === 0 || this.eventActive || this.showMenu) return;
    this.warRaidTimer -= dt;
    if (this.warRaidTimer > 0) return;
    this.warRaidTimer = 45 + Math.random() * 30;

    // 随机选一个交战阵营
    const fid = this.atWar[Math.floor(Math.random() * this.atWar.length)];
    const fdef = FACTIONS.find(f => f.id === fid);
    const fname = fdef?.name ?? '敌军';

    // 掠夺：随机资源，数量 = 该资源的 8%~15%（至少1）
    const kind = ALL_RES[Math.floor(Math.random() * ALL_RES.length)];
    const have = this.res[kind];
    if (have <= 0) { this.warRaidTimer = 10; return; } // 没东西可抢，缩短计时
    const stolen = Math.max(1, Math.floor(have * (0.08 + Math.random() * 0.07)));
    this.res[kind] -= stolen;
    this.happiness = Math.max(0, this.happiness - 3);
    this.showEvent(`${fname}突袭！损失 ${RESOURCE_NAMES[kind]} ×${stolen}，幸福-3`);
  }

  /** 战争消耗：每分钟持续消耗资源 */
  private updateWarAttrition(dt: number): void {
    if (this.atWar.length === 0) return;
    this.warAttritionTimer -= dt;
    if (this.warAttritionTimer > 0) return;
    this.warAttritionTimer = 60;
    const drain = 3 * this.atWar.length; // 每个交战方每分钟扣3
    for (const k of ALL_RES) {
      this.res[k] = Math.max(0, this.res[k] - drain);
    }
    this.happiness = Math.max(0, this.happiness - 2);
    this.showEvent(`战争消耗：各资源-${drain}，幸福-2`);
  }

  /** 银河危机效果：持续资源流失 + 幸福下降 */
  private updateCrisisEffects(dt: number): void {
    if (!this.crisisActive) return;
    this.crisisDrainTimer -= dt;
    if (this.crisisDrainTimer > 0) return;
    this.crisisDrainTimer = 30;
    // 危机期间每30秒扣资源
    const kind = ALL_RES[Math.floor(Math.random() * ALL_RES.length)];
    const loss = Math.max(1, Math.floor(this.res[kind] * 0.05));
    this.res[kind] = Math.max(0, this.res[kind] - loss);
    this.happiness = Math.max(0, this.happiness - 1);
    this.showEvent(`危机影响：${RESOURCE_NAMES[kind]}-${loss}，幸福-1`);
  }

  private checkPhaseTransition(): void {
    if (this.phase === 0 && !this.phaseShown) {
      const pop = this.ants.length + this.eggs.length;
      if (pop >= PHASE1_POP_GOAL && this.world.countRooms() >= PHASE1_ROOM_GOAL) {
        this.phase = 1; this.phaseShown = true;
        this.showEvent('第一阶段完成！按 E 探索地表，按 T 研究科技。');
      }
    } else if (this.phase === 1) {
      const pop = this.ants.length + this.eggs.length;
      if (this.techs.size >= 5 && pop >= 60) {
        this.phase = 2;
        this.showEvent('虫群进入银河纪元！战略地图已开放（按 M），更强大的事件即将降临。');
      }
    }
  }

  private showEvent(msg: string): void {
    this.eventMsg = msg; this.eventTimer = 6;
    this.eventLog.push(msg);
    if (this.eventLog.length > 30) this.eventLog.shift();
  }

  /* ── 全局变速 ── */
  private setGameSpeed(s: number): void {
    this.gameSpeed = s;
    if (s > 0) this.lastSpeed = s;
    this.updateSpeedUI();
  }
  private togglePause(): void {
    if (this.gameSpeed > 0) { this.lastSpeed = this.gameSpeed; this.gameSpeed = 0; }
    else this.gameSpeed = this.lastSpeed || 1;
    this.updateSpeedUI();
  }
  private updateSpeedUI(): void {
    for (const b of this.speedBtns) {
      const active = b.v === this.gameSpeed;
      b.el.style.background = active ? 'rgba(240,192,64,0.95)' : 'rgba(30,28,42,0.9)';
      b.el.style.color = active ? '#1a1410' : '#c8c0b0';
      b.el.style.borderColor = active ? '#f0c040' : '#4a4560';
    }
  }

  /* ── 设置菜单 ── */
  private openSettings(): void {
    const F = '"Microsoft YaHei","PingFang SC",sans-serif';
    const vol = parseInt(localStorage.getItem('swarm-volume') ?? '30', 10);
    this.elSettings.innerHTML =
      `<div style="width:340px;max-width:90%;box-sizing:border-box;background:rgba(16,14,24,0.97);border:1px solid #5a5070;border-radius:10px;padding:22px 26px;font-family:${F};overflow-wrap:break-word">` +
      `<div style="font-size:16px;color:#e8e0d0;letter-spacing:4px;text-align:center;margin-bottom:18px">设 置</div>` +
      `<div style="font-size:12px;color:#a0a0b0;margin-bottom:6px">音量 <span id="set-vol-val" style="color:#f0c040">${vol}</span></div>` +
      `<input id="set-vol" type="range" min="0" max="100" value="${vol}" style="width:100%;pointer-events:auto;cursor:pointer;margin-bottom:18px">` +
      `<div style="font-size:12px;color:#a0a0b0;margin-bottom:8px">自动存档间隔</div>` +
      `<div id="set-auto" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:20px"></div>` +
      `<div id="set-close" style="text-align:center;padding:9px 0;font-size:13px;color:#e8e0d0;cursor:pointer;pointer-events:auto;background:rgba(40,38,56,0.9);border:1px solid #4a4560;border-radius:5px">关 闭</div>` +
      `</div>`;
    this.elSettings.style.display = 'flex';

    const slider = this.elSettings.querySelector('#set-vol') as HTMLInputElement;
    const volVal = this.elSettings.querySelector('#set-vol-val') as HTMLElement;
    slider.oninput = () => {
      const v = parseInt(slider.value, 10);
      volVal.textContent = String(v);
      SFX.setVolume(v / 100);
      localStorage.setItem('swarm-volume', String(v));
    };

    const autoBox = this.elSettings.querySelector('#set-auto') as HTMLElement;
    const opts = [{ v: 30, l: '30秒' }, { v: 60, l: '60秒' }, { v: 120, l: '2分' }, { v: 300, l: '5分' }, { v: 0, l: '关闭' }];
    for (const o of opts) {
      const b = document.createElement('div');
      const active = this.autoSaveInterval === o.v;
      b.style.cssText = `padding:6px 12px;font-size:12px;cursor:pointer;pointer-events:auto;user-select:none;border-radius:4px;transition:all 0.1s;` +
        `border:1px solid ${active ? '#f0c040' : '#4a4560'};background:${active ? 'rgba(240,192,64,0.9)' : 'rgba(40,38,56,0.9)'};color:${active ? '#1a1410' : '#c8c0b0'};`;
      b.textContent = o.l;
      b.onclick = () => {
        this.autoSaveInterval = o.v;
        localStorage.setItem('swarm-autosave', String(o.v));
        this.autoSaveTimer = o.v > 0 ? o.v : 120;
        this.openSettings();
      };
      autoBox.appendChild(b);
    }

    (this.elSettings.querySelector('#set-close') as HTMLElement).onclick = () => { this.elSettings.style.display = 'none'; };
    this.elSettings.onclick = (e) => { if (e.target === this.elSettings) this.elSettings.style.display = 'none'; };
  }

  /* ── 采集优先（信息素引导）── */
  private cycleGatherPriority(): void {
    const order: (ResourceKind | 'auto')[] =
      ['auto', 'nectar', 'leaves', 'seeds', 'fungus', 'organic', 'sand', 'water', 'soil'];
    const idx = order.indexOf(this.gatherPriority);
    this.gatherPriority = order[(idx + 1) % order.length];
    this.world.setGatherPriority(this.gatherPriority === 'auto' ? null : this.gatherPriority);
    const label = this.gatherPriority === 'auto' ? '自动(最近)' : RESOURCE_NAMES[this.gatherPriority];
    this.elGatherPri.textContent = `采集优先: ${label} ⟳`;
    this.showEvent(`信息素引导：优先采集 ${label}`);
  }

  /* ── 多路线胜利 ── */
  private checkVictories(dt: number): void {
    if (this.victoryType) return;
    this.victoryCheckTimer -= dt;
    if (this.victoryCheckTimer > 0) return;
    this.victoryCheckTimer = 2;
    const result = checkVictory({
      techs: this.techs,
      factionStates: getFactionStates(),
      factionIds: FACTIONS.map(f => f.id),
      conquestCount: getConquestCount(),
      colonyCount: getColonyCount(),
      crisisVictory: getCrisisVictory(),
    });
    if (result) this.triggerVictory(result.type, result.desc);
  }

  private triggerVictory(type: string, desc: string): void {
    this.victoryType = type;
    this.gameSpeed = 0;
    this.updateSpeedUI();
    this.showVictory(type, desc);
  }

  private showVictory(type: string, desc: string): void {
    const F = '"Microsoft YaHei","PingFang SC",sans-serif';
    this.elVictory.innerHTML =
      `<div style="width:460px;max-width:90%;box-sizing:border-box;background:rgba(20,18,30,0.97);border:2px solid #f0c040;border-radius:12px;` +
      `padding:34px 36px;font-family:${F};text-align:center;box-shadow:0 0 50px rgba(240,192,64,0.35);overflow-wrap:break-word">` +
      `<div style="font-size:13px;color:#f0c040;letter-spacing:6px;margin-bottom:8px">V I C T O R Y</div>` +
      `<div style="font-size:26px;color:#ffe8a0;letter-spacing:4px;margin-bottom:16px">${type}</div>` +
      `<div style="font-size:13px;color:#c8c0b0;line-height:1.9;margin-bottom:24px">${desc}</div>` +
      `<div style="display:flex;gap:12px;justify-content:center">` +
      `<div id="vic-continue" style="padding:10px 22px;font-size:13px;color:#e8e0d0;cursor:pointer;pointer-events:auto;background:rgba(40,38,56,0.9);border:1px solid #4a4560;border-radius:6px">继续游戏</div>` +
      `<div id="vic-menu" style="padding:10px 22px;font-size:13px;color:#e8e0d0;cursor:pointer;pointer-events:auto;background:rgba(60,50,30,0.9);border:1px solid #f0c040;border-radius:6px">返回主菜单</div>` +
      `</div></div>`;
    this.elVictory.style.display = 'flex';
    (this.elVictory.querySelector('#vic-continue') as HTMLElement).onclick = () => {
      this.elVictory.style.display = 'none';
      this.gameSpeed = 1;
      this.updateSpeedUI();
    };
    (this.elVictory.querySelector('#vic-menu') as HTMLElement).onclick = () => { this.cleanup(); this.scene.start('MenuScene'); };
  }

  /** 情境式新手引导：按游戏进度一次性弹出提示气泡 */
  private checkTutorial(dt: number): void {
    if (this.tutorialTimer > 0) {
      this.tutorialTimer -= dt;
      if (this.tutorialTimer <= 0) this.elTutorial.style.display = 'none';
      return;
    }
    // 弹窗/菜单打开时不打扰
    if (this.eventActive || this.showMenu || this.showTech || this.showExplore || this.buildMode) return;
    const hint = (id: string, msg: string) => {
      this.tutorialDone.add(id);
      this.elTutorial.textContent = '💡 ' + msg;
      this.elTutorial.style.display = 'block';
      this.tutorialTimer = 7;
    };
    const pop = this.ants.length + this.eggs.length;
    if (!this.tutorialDone.has('dig') && this.gameTime > 4) {
      hint('dig', '点击棕色泥土挖掘隧道，工虫会自动采集附近的资源脉'); return;
    }
    if (!this.tutorialDone.has('food') && this.gameTime > 15 && this.totalFood() < QUEEN_EGG_COST) {
      hint('food', '食物不足！虫后需要食物才能产卵，让工虫多采集花蜜/种子'); return;
    }
    if (!this.tutorialDone.has('build') && pop >= 8) {
      hint('build', '按 B 进入建造模式，用泥土建造育婴室(1)/储粮室(2)'); return;
    }
    if (!this.tutorialDone.has('tech') && this.rp >= 100) {
      hint('tech', '有研究点了！按 T 打开科技树，点击节点进行研究'); return;
    }
    if (!this.tutorialDone.has('explore') && this.phase >= 1) {
      hint('explore', '按 E 派远征队探索地表、讨伐 Boss；按 M 查看战略地图'); return;
    }
  }

  /** 主线任务：检查当前任务是否完成，完成则发奖并推进下一个 */
  private checkQuests(): void {
    const q = QUESTS[this.activeQuest];
    if (!q) return;
    const ctx: QuestContext = {
      gathered: ALL_RES.reduce((s, k) => s + this.resGathered[k], 0),
      pop: this.ants.length + this.eggs.length,
      rooms: this.world.countRooms(),
      phase: this.phase,
      bossesKilled: this.bossesKilled.size,
      explored: this.exploredOnce,
      crisisTriggered: this.crisisSeenOnce,
    };
    if (!isQuestComplete(this.activeQuest, ctx)) return;
    this.completedQuests.add(this.activeQuest);
    if (q.reward.rp) this.rp += q.reward.rp;
    if (q.reward.res) for (const [k, v] of Object.entries(q.reward.res)) this.res[k as ResourceKind] += v ?? 0;
    SFX.tech();
    this.showEvent(`📜 任务完成: ${q.title}${q.reward.rp ? ` · RP +${q.reward.rp}` : ''}`);
    this.eventLog.push(`—— ${q.desc}`);
    this.activeQuest = q.next ?? '';
    if (this.activeQuest && QUESTS[this.activeQuest]) {
      const nq = QUESTS[this.activeQuest];
      const qp = this.world.queenPos;
      this.spawnFloatText(qp.x * TILE, (qp.y - 2) * TILE, `新任务: ${nq.title}`, '#f0c040');
    }
  }

  /* ── 成就系统 ── */

  private updateAchievements(dt: number): void {
    this.achieveCheckTimer -= dt;
    if (this.achieveCheckTimer > 0) return;
    this.achieveCheckTimer = 5;
    this.updateDailyBest();
    const pop = this.ants.length + this.eggs.length;
    const rooms = this.world.countRooms();
    const checks: [string, boolean][] = [
      ['pop10', pop >= 10], ['pop30', pop >= 30], ['pop60', pop >= 60],
      ['pop100', pop >= 100], ['pop200', pop >= 200],
      ['room1', rooms >= 1], ['room5', rooms >= 5], ['room10', rooms >= 10],
      ['tech1', this.techs.size >= 1], ['tech5', this.techs.size >= 5],
      ['tech15', this.techs.size >= 15], ['tech30', this.techs.size >= 30],
      ['boss1', this.bossesKilled.size >= 1], ['boss4', this.bossesKilled.size >= 4],
      ['boss8', this.bossesKilled.size >= 8],
      ['phase1', this.phase >= 1], ['phase2', this.phase >= 2],
      ['res500', ALL_RES.some(k => this.res[k] >= 500)],
      ['res2000', ALL_RES.some(k => this.res[k] >= 2000)],
    ];
    for (const [id, cond] of checks) {
      if (cond && !this.unlockedAchievements.has(id)) this.unlockAchievement(id);
    }
  }

  private unlockAchievement(id: string): void {
    this.unlockedAchievements.add(id);
    const def = ACHIEVEMENT_MAP.get(id);
    if (!def) return;
    if (def.rpReward) this.rp += def.rpReward;
    if (def.reward) for (const [k, v] of Object.entries(def.reward)) this.res[k as ResourceKind] += v ?? 0;
    SFX.tech();
    this.showEvent(`🏆 成就解锁: ${def.name} — ${def.desc}`);
  }

  /** 计算成就永久buff倍率 */
  achieveBuff(type: 'speed' | 'prod' | 'egg'): number {
    let mult = 1;
    for (const id of this.unlockedAchievements) {
      const def = ACHIEVEMENT_MAP.get(id);
      if (def?.buff && def.buff.type === type) mult *= def.buff.mult;
    }
    return mult;
  }

  /** 每日挑战：将本种子的最高虫口记录到 localStorage */
  private updateDailyBest(): void {
    if (!this.isDaily || this.gameSeed <= 0) return;
    const pop = this.ants.length + this.eggs.length;
    const key = `swarm-daily-${this.gameSeed}`;
    const prev = parseInt(localStorage.getItem(key) ?? '0', 10);
    if (pop > prev) localStorage.setItem(key, String(pop));
  }

  /* ── 自动建造队列 ── */

  private updateBuildQueue(dt: number): void {
    if (this.buildQueue.length === 0) return;
    this.buildQueueTimer -= dt;
    if (this.buildQueueTimer > 0) return;
    this.buildQueueTimer = 3; // 每3秒尝试建造一个
    const type = this.buildQueue[0];
    const def = ROOM_DEFS[type];
    // 检查资源
    for (const [k, v] of Object.entries(def.cost))
      if (this.res[k as ResourceKind] < (v ?? 0)) return; // 资源不足，等下次
    // 找空位：从虫后附近螺旋搜索
    const spot = this.findBuildSpot(type);
    if (!spot) { this.buildQueue.shift(); this.showEvent(`建造队列: 无空位，跳过${def.name}`); return; }
    for (const [k, v] of Object.entries(def.cost)) this.res[k as ResourceKind] -= v ?? 0;
    this.world.placeRoom(type, spot.x, spot.y);
    this.buildQueue.shift();
    SFX.build();
    this.showEvent(`自动建造: ${def.name}`);
  }

  private findBuildSpot(type: RoomType): Vec2 | null {
    const def = ROOM_DEFS[type];
    const cx = this.world.queenPos.x, cy = this.world.queenPos.y;
    for (let r = 4; r < 30; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (const dy of [-r, r]) {
          const x = cx + dx - Math.floor(def.w / 2), y = cy + dy - Math.floor(def.h / 2);
          if (this.world.canPlaceRoom(type, x, y)) return { x, y };
        }
      }
      for (let dy = -r + 1; dy < r; dy++) {
        for (const dx of [-r, r]) {
          const x = cx + dx - Math.floor(def.w / 2), y = cy + dy - Math.floor(def.h / 2);
          if (this.world.canPlaceRoom(type, x, y)) return { x, y };
        }
      }
    }
    return null;
  }

  /* ── 资源产出追踪 ── */

  private openStrategyMap(): void {
    this.saveGame(); // 切场景前自动存档
    this.scene.start('StrategyScene', {
      res: this.res,
      antCount: this.ants.length + this.eggs.length,
    });
  }

  private toggleMenu(): void {
    this.showMenu = !this.showMenu;
    if (this.showMenu) { this.buildMode = false; this.showExplore = false; this.showTech = false; }
    this.elMenu.style.display = this.showMenu ? 'flex' : 'none';
  }

  /* ── 随机事件 ── */

  private triggerRandomEvent(): void {
    const pop = this.ants.length + this.eggs.length;
    const eligible = GAME_EVENTS.filter(e =>
      !e.chainOnly &&
      e.minPhase <= this.phase &&
      (!e.minPop || pop >= e.minPop) &&
      (!e.maxPop || pop <= e.maxPop) &&
      (!e.requireFlag || e.requireFlag.every(f => this.eventFlags.has(f))) &&
      (!e.excludeFlag || !e.excludeFlag.some(f => this.eventFlags.has(f))) &&
      !this.eventCooldowns.has(e.id),
    );
    if (eligible.length === 0) return;
    const totalW = eligible.reduce((s, e) => s + e.weight, 0);
    let roll = Math.random() * totalW;
    let picked = eligible[0];
    for (const e of eligible) { roll -= e.weight; if (roll <= 0) { picked = e; break; } }
    this.eventCooldowns.set(picked.id, picked.cooldown);
    this.showEventPopup(picked);
  }

  private showEventPopup(ev: GameEventDef): void {
    this.eventActive = true;
    this.currentEvent = ev;
    this.eventChoiceMade = false;
    SFX.event();
    const F = '"Microsoft YaHei","PingFang SC",sans-serif';
    let html =
      `<div style="position:absolute;left:0;top:0;width:100%;height:100%;background:rgba(5,5,10,0.7)"></div>` +
      `<div style="position:relative;width:420px;max-width:88%;max-height:84vh;overflow-y:auto;box-sizing:border-box;background:rgba(16,14,24,0.96);border:1px solid #5a5070;border-radius:8px;padding:20px 22px;font-family:${F};box-shadow:0 4px 30px rgba(0,0,0,0.6);overflow-wrap:break-word;word-break:break-word">` +
      `<div style="font-size:15px;color:#f0c040;margin-bottom:10px">${ev.title}</div>` +
      `<div style="font-size:12px;color:#c8c0b0;line-height:1.7;margin-bottom:16px">${ev.desc}</div>` +
      `<div id="ev-choices" style="display:flex;flex-direction:column;gap:8px"></div>` +
      `<div id="ev-hint" style="margin-top:12px;font-size:10px;color:#606878;text-align:center">点击选项 或 按数字键 ${ev.choices.map((_, i) => i + 1).join('/')} 选择</div></div>`;
    this.elEventPopup.innerHTML = html;
    this.elEventPopup.style.display = 'flex';
    const box = this.elEventPopup.querySelector('#ev-choices') as HTMLElement;
    ev.choices.forEach((ch, idx) => {
      const b = document.createElement('div');
      b.style.cssText = 'padding:11px 14px;font-size:12px;color:#e0d8c8;cursor:pointer;pointer-events:auto;' +
        'background:rgba(40,38,56,0.95);border:1px solid #4a4560;border-radius:5px;transition:all 0.12s;user-select:none;';
      b.textContent = `[${idx + 1}] ${ch.text}`;
      b.onmouseenter = () => { b.style.borderColor = '#f0c040'; b.style.color = '#f0c040'; };
      b.onmouseleave = () => { b.style.borderColor = '#4a4560'; b.style.color = '#e0d8c8'; };
      b.onclick = () => this.selectEventChoice(idx);
      box.appendChild(b);
    });
  }

  /** 选择事件选项（鼠标点击与数字键共用） */
  private selectEventChoice(idx: number): void {
    const ev = this.currentEvent;
    if (!ev || this.eventChoiceMade) return;
    const ch = ev.choices[idx];
    if (!ch) return;
    this.eventChoiceMade = true;
    this.applyEventEffects(ch.effects);
    // 事件记忆：写入 flag
    if (ch.setFlag) this.eventFlags.add(ch.setFlag);
    // 事件链调度
    if (ev.chain && (ev.chain.choiceIndex === undefined || ev.chain.choiceIndex === idx)) {
      this.pendingChain = { id: ev.chain.nextId, timer: ev.chain.delay };
    }
    const box = this.elEventPopup.querySelector('#ev-choices') as HTMLElement;
    const hint = this.elEventPopup.querySelector('#ev-hint') as HTMLElement | null;
    if (hint) hint.style.display = 'none';
    box.innerHTML = `<div style="font-size:12px;color:#a0e0a0;line-height:1.7;padding:6px 0">${ch.result}</div>` +
      `<div id="ev-ok" style="margin-top:8px;padding:9px 0;text-align:center;font-size:12px;color:#90b0e0;cursor:pointer;pointer-events:auto;background:rgba(42,58,90,0.9);border:1px solid #5070b0;border-radius:4px">确 定 (Enter)</div>`;
    (box.querySelector('#ev-ok') as HTMLElement).onclick = () => this.closeEventPopup();
  }

  /** 事件弹窗键盘：数字键选择，Enter/空格确认 */
  private handleEventPopupKey(code: string): void {
    const ev = this.currentEvent;
    if (!ev) { this.closeEventPopup(); return; }
    if (!this.eventChoiceMade) {
      const digitMap: Record<string, number> = { Digit1: 0, Numpad1: 0, Digit2: 1, Numpad2: 1, Digit3: 2, Numpad3: 2 };
      const idx = digitMap[code];
      if (idx !== undefined && idx < ev.choices.length) this.selectEventChoice(idx);
    } else if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') {
      this.closeEventPopup();
    }
  }

  private applyEventEffects(fx: EventEffect): void {
    if (fx.res) for (const [k, v] of Object.entries(fx.res)) this.res[k as ResourceKind] = Math.max(0, this.res[k as ResourceKind] + (v ?? 0));
    if (fx.rp) this.rp = Math.max(0, this.rp + fx.rp);
    if (fx.happiness) this.happiness = Phaser.Math.Clamp(this.happiness + fx.happiness, HAPPINESS.min, HAPPINESS.max);
    if (fx.food) {
      let rem = Math.abs(fx.food);
      const kinds: ResourceKind[] = fx.food > 0 ? ['nectar', 'seeds', 'fungus', 'organic'] : FOOD_KINDS;
      if (fx.food > 0) { this.res.nectar += Math.ceil(rem / 2); this.res.seeds += Math.floor(rem / 2); }
      else for (const k of FOOD_KINDS) { const t = Math.min(this.res[k], rem); this.res[k] -= t; rem -= t; if (rem <= 0) break; }
    }
    if (fx.pop) {
      if (fx.pop > 0) for (let i = 0; i < fx.pop; i++)
        this.ants.push(new Ant(this, this.world, this.world.queenPos.x - 2 + Math.floor(Math.random() * 5), this.world.queenPos.y + Math.floor(Math.random() * 3)));
      else for (let i = 0; i < Math.min(-fx.pop, this.ants.length - 1); i++) this.ants.pop();
    }
    if (fx.buff) {
      const dur = fx.buff.duration * (this.techs.has('psi1') ? 1.5 : 1);
      this.buffs.push({ type: fx.buff.type, mult: fx.buff.mult, remaining: dur });
    }
  }

  private closeEventPopup(): void {
    this.eventActive = false;
    this.currentEvent = null;
    this.eventChoiceMade = false;
    this.elEventPopup.style.display = 'none';
    this.elEventPopup.innerHTML = '';
  }

  /* ── 存档 ── */

  private async saveGame(): Promise<void> {
    let gridStr = '';
    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < COLS; x++)
        gridStr += this.world.grid[y][x].toString(16);
    const strat = exportStrategicState();
    const data: SaveData = {
      version: 2, timestamp: Date.now(), gridStr,
      rooms: this.world.rooms,
      queenPos: { ...this.world.queenPos },
      depositPos: { ...this.world.depositPos },
      res: { ...this.res },
      antCount: this.ants.length,
      castes: this.ants.map(a => a.caste),
      antLevels: this.ants.map(a => a.level),
      antXp: this.ants.map(a => a.xp),
      antNames: this.ants.map(a => a.name),
      antTraits: this.ants.map(a => a.trait),
      eggs: this.eggs.map(e => ({ ...e })),
      gameTime: this.gameTime,
      happiness: this.happiness,
      phase: this.phase, phaseShown: this.phaseShown,
      rp: this.rp,
      techs: [...this.techs],
      inventory: [...this.inventory],
      bossesKilled: [...this.bossesKilled],
      eggTimer: this.eggTimer,
      fungusAccum: this.fungusAccum,
      rpAccum: this.rpAccum,
      lastRaidTime: this.lastRaidTime,
      raidTimer: this.raidTimer,
      adventureMax: this.adventureMax,
      atWar: [...this.atWar],
      pendingChain: this.pendingChain,
      unlockedAchievements: [...this.unlockedAchievements],
      activeQuest: this.activeQuest,
      completedQuests: [...this.completedQuests],
      eventFlags: [...this.eventFlags],
      exploredOnce: this.exploredOnce,
      crisisSeenOnce: this.crisisSeenOnce,
      essences: { ...this.essences },
      seed: this.world.seed,
      isDaily: this.isDaily,
      ...strat,
    };
    try { await SaveManager.save(data, this.saveSlot); } catch (e) { console.error('[Save]', e); }
  }

  private applySave(d: SaveData): void {
    this.world.restore(d.gridStr, d.rooms, d.queenPos, d.depositPos);
    this.res = { ...d.res };
    this.resSnapshot = { ...d.res };
    this.resRateTimer = 0;
    for (const k of ALL_RES) { this.resGathered[k] = 0; this.resGatherSnapshot[k] = 0; this.resRates[k] = 0; this.resNetRates[k] = 0; }
    this.ants = [];
    for (let i = 0; i < d.antCount; i++) {
      const ant = new Ant(this, this.world,
        d.queenPos.x - 3 + Math.floor(Math.random() * 7),
        d.queenPos.y - 1 + Math.floor(Math.random() * 4));
      if (d.castes && d.castes[i]) ant.caste = d.castes[i];
      if (d.antLevels && d.antLevels[i]) ant.level = d.antLevels[i];
      if (d.antXp) ant.xp = d.antXp[i] ?? 0;
      if (d.antNames && d.antNames[i]) ant.name = d.antNames[i];
      if (d.antTraits && d.antTraits[i]) ant.trait = d.antTraits[i];
      this.ants.push(ant);
    }
    this.eggs = d.eggs.map(e => ({ ...e }));
    this.gameTime = d.gameTime;
    this.happiness = d.happiness;
    this.phase = d.phase; this.phaseShown = d.phaseShown;
    this.rp = d.rp;
    this.techs = new Set(d.techs);
    this.inventory = (d.inventory ?? []).map(it => typeof it === 'string' ? makeEquipInstance(it) : it);
    this.bossesKilled = new Set(d.bossesKilled);
    this.eggTimer = d.eggTimer;
    this.fungusAccum = d.fungusAccum ?? 0;
    this.rpAccum = d.rpAccum ?? 0;
    this.lastRaidTime = d.lastRaidTime;
    this.raidTimer = d.raidTimer;
    this.cameras.main.centerOn(d.queenPos.x * TILE, d.queenPos.y * TILE);
    this.world.dirty = true;
    // Phase 4 战略状态
    if (d.adventureMax !== undefined) this.adventureMax = d.adventureMax;
    if (d.atWar) this.atWar = d.atWar;
    this.pendingChain = d.pendingChain ?? null;
    this.unlockedAchievements = new Set(d.unlockedAchievements ?? []);
    this.activeQuest = d.activeQuest ?? FIRST_QUEST;
    this.completedQuests = new Set(d.completedQuests ?? []);
    this.eventFlags = new Set(d.eventFlags ?? []);
    this.exploredOnce = d.exploredOnce ?? false;
    this.crisisSeenOnce = d.crisisSeenOnce ?? false;
    this.essences = { ...(d.essences ?? {}) };
    if (d.seed) this.gameSeed = d.seed;
    this.isDaily = d.isDaily ?? false;
    importStrategicState(d);
  }

  /** 读档完成后，应用从探索/战略地图带回的数据（init 阶段暂存） */
  private applyPendingReturns(): void {
    if (this.pendingLoot.length) this.inventory.push(...this.pendingLoot.map(id => makeEquipInstance(id)));
    for (const r of this.pendingResources) this.res[r.kind] += r.amount;
    if (this.pendingMapReturn) {
      let total = 0;
      for (const [k, v] of Object.entries(this.pendingMapReturn))
        if (v > 0) { this.res[k as ResourceKind] += v; total += v; }
      if (total > 0) this.showEvent(`前哨站运来补给 +${total}`);
    }
    if (this.pendingAtWar) this.atWar = this.pendingAtWar;
    if (this.pendingCrisis) { this.crisisActive = true; this.crisisType = this.pendingCrisis.type ?? 'void'; }
    // 远征阵亡：从虫口扣除，至少保留 1 只（虫后需要工虫）
    if (this.pendingCasualties > 0 && this.ants.length > 1) {
      const loss = Math.min(this.pendingCasualties, this.ants.length - 1);
      for (let i = 0; i < loss; i++) this.ants.pop();
      this.showEvent(`远征队阵亡 ${loss} 只虫`);
    }
    this.pendingLoot = []; this.pendingResources = []; this.pendingMapReturn = null;
    this.pendingAtWar = null; this.pendingCasualties = 0; this.pendingCrisis = null;
    // 击败 Boss → 精华掉落 + 首杀 RP + 记入图鉴/成就/任务
    if (this.pendingBossKilledId) {
      const boss = BOSSES[this.pendingBossKilledId];
      if (boss) {
        this.essences[boss.biome] = (this.essences[boss.biome] ?? 0) + 2;
        if (!this.bossesKilled.has(this.pendingBossKilledId)) {
          this.bossesKilled.add(this.pendingBossKilledId);
          const rpReward = Math.round(boss.unit.hp / 10);
          this.rp += rpReward;
          this.showEvent(`🏆 首次击败 ${boss.name}！RP +${rpReward}，${BIOME_NAMES[boss.biome]}精华 ×2`);
        } else {
          this.showEvent(`再次击败 ${boss.name}，获得 ${BIOME_NAMES[boss.biome]}精华 ×2`);
        }
      }
    }
    // 探索胜利 RP
    if (this.pendingRpEarned > 0) {
      this.rp += this.pendingRpEarned;
      this.showEvent(`远征胜利奖励：RP +${this.pendingRpEarned}`);
    }
    if (this.pendingExplored) this.exploredOnce = true;
    this.pendingBossKilledId = null; this.pendingExplored = false; this.pendingRpEarned = 0;
  }

  /* ── 建造 ── */

  private tryPlaceRoom(tx: number, ty: number): void {
    const def = ROOM_DEFS[this.selectedRoom];
    if (def.tech && !this.techs.has(def.tech)) {
      this.showEvent(`需要科技: ${TECHS.find(t => t.id === def.tech)?.name ?? def.tech}`); return;
    }
    const rx = tx - Math.floor(def.w / 2), ry = ty - Math.floor(def.h / 2);
    const reason = this.world.canPlaceRoomReason(this.selectedRoom, rx, ry);
    if (reason) { this.showEvent(reason); return; }
    for (const [k, v] of Object.entries(def.cost))
      if (this.res[k as ResourceKind] < (v ?? 0)) {
        this.showEvent(`资源不足: ${RESOURCE_NAMES[k as ResourceKind]} 需${v} (当前${Math.floor(this.res[k as ResourceKind])})`); return;
      }
    for (const [k, v] of Object.entries(def.cost)) this.res[k as ResourceKind] -= v ?? 0;
    this.world.placeRoom(this.selectedRoom, rx, ry);
    SFX.build();
    this.showEvent(`建造了${def.name}！`);
    this.spawnFloatText((rx + def.w / 2) * TILE, ry * TILE, `${def.name} 建成`, '#70c8d8');
  }

  /** 拆除指定瓦片处的巢室，返还一半建造资源 */
  private demolishAt(tx: number, ty: number): void {
    const room = this.world.roomAt(tx, ty);
    if (!room) { this.showEvent('这里没有建筑'); return; }
    const def = ROOM_DEFS[room.type];
    const refund: string[] = [];
    for (const [k, v] of Object.entries(def.cost)) {
      const back = Math.floor((v ?? 0) / 2);
      if (back > 0) { this.res[k as ResourceKind] += back; refund.push(`${RESOURCE_NAMES[k as ResourceKind]}+${back}`); }
    }
    this.world.removeRoom(room);
    SFX.dig();
    this.showEvent(`拆除了${def.name}${refund.length ? '，返还 ' + refund.join(' ') : ''}`);
    this.spawnFloatText((room.x + room.w / 2) * TILE, room.y * TILE, `拆除 ${def.name}`, '#e08060');
  }

  /* ── 探索 ── */

  private startExploration(abyss = false): void {
    let squadSize = Math.min(5, Math.max(3, Math.floor(this.ants.length / 5)));
    if (this.techs.has('bio4')) squadSize += 1;
    const baseHp = 10 + this.ants.length * 0.5;
    const baseAtk = 2 + this.ants.length * 0.15;
    let atkMult = 1 + (this.techs.has('mil2') ? 0.15 : 0);
    let hpMult = 1 + (this.techs.has('bio3') ? 0.2 : 0);
    if (this.techs.has('bio5')) { atkMult += 0.3; hpMult += 0.3; }
    if (this.techs.has('bio6')) { atkMult += 0.5; hpMult += 0.5; }
    if (this.techs.has('mil6')) { atkMult += 0.4; hpMult += 0.4; }

    const squad = [];
    // 先取出本次远征要装备的实例（每人一件）
    const equipped: (EquipInstance | null)[] = [];
    for (let i = 0; i < squadSize; i++)
      equipped.push(this.inventory.length > 0 ? this.inventory.shift()! : null);
    // 计算触发的套装（队伍集齐 need 件 → 全队加成）
    const activeSets = EQUIP_SETS.filter(set =>
      equipped.filter(inst => inst && set.items.includes(inst.id)).length >= set.need);
    for (const set of activeSets) {
      const parts: string[] = [];
      if (set.bonus.atk) parts.push(`攻+${set.bonus.atk}`);
      if (set.bonus.def) parts.push(`防+${set.bonus.def}`);
      if (set.bonus.hp) parts.push(`血+${set.bonus.hp}`);
      this.showEvent(`套装【${set.name}】生效！全队 ${parts.join(' ')}`);
    }
    for (let i = 0; i < squadSize; i++) {
      const isBeast = this.techs.has('mil5') && i === squadSize - 1;
      const def: BattleUnitDef = {
        name: isBeast ? '战争巨兽' : `战士${i + 1}`,
        hp: Math.round(baseHp * hpMult * (isBeast ? 3 : 1)),
        atk: Math.round(baseAtk * atkMult * (isBeast ? 2 : 1)),
        def: (2 + i) * (isBeast ? 2 : 1), spd: isBeast ? 0.6 : 1 + i * 0.1,
        dmgType: this.techs.has('mil3') ? 'acid' : 'slash',
        color: isBeast ? 0x804020 : COLORS.antBody, size: isBeast ? 14 : 7,
      };
      for (const set of activeSets) {
        if (set.bonus.atk) def.atk += set.bonus.atk;
        if (set.bonus.def) def.def += set.bonus.def;
        if (set.bonus.hp) def.hp += set.bonus.hp;
      }
      const equips: EquipDef[] = [];
      const inst = equipped[i];
      if (inst) {
        const eq = flattenEquip(inst);
        if (eq) equips.push(eq);
      }
      squad.push({ def, equips });
    }

    this.showExplore = false;
    this.saveGame(); // 切场景前自动存档，远征归来 continue 读档
    this.scene.start('ExploreScene', {
      squad, biome: this.exploreBiome, abyss,
      techAtkBonus: atkMult - 1, techHpBonus: hpMult - 1,
      critBonus: this.techs.has('mil4') ? 0.2 : 0,
      resBonus: this.techs.has('eco5') ? 0.5 : 0,
      hasShield: this.techs.has('psi3'),
      bossDmgBonus: this.techs.has('psi5') ? 0.25 : 0,
    });
  }

  /* ── 科技 ── */

  private handleTechClick(ptr: Phaser.Input.Pointer): void {
    const mx = ptr.x, my = ptr.y;
    const branches: TechBranch[] = ['bio', 'eng', 'mil', 'eco', 'psi'];
    const colW = 108, rowH = 52, gapX = 6, gapY = 4;
    const totalW = branches.length * (colW + gapX) - gapX;
    const startX = (this.scale.width - totalW) / 2;
    for (let bi = 0; bi < branches.length; bi++) {
      for (let li = 0; li < 6; li++) {
        const tx = startX + bi * (colW + gapX), ty = 74 + li * (rowH + gapY); // 与 DOM 节点 top:74 对齐
        if (mx >= tx && mx <= tx + colW && my >= ty && my <= ty + rowH) {
          const tech = TECHS.find(t => t.branch === branches[bi] && t.layer === li + 1);
          if (tech) this.researchTech(tech.id);
        }
      }
    }
  }

  /** 科技树悬停：显示该科技的作用 + 如何研究到它的引导 */
  private updateTechTooltip(ptr: Phaser.Input.Pointer): void {
    const mx = ptr.x, my = ptr.y;
    const branches: TechBranch[] = ['bio', 'eng', 'mil', 'eco', 'psi'];
    const colW = 108, rowH = 52, gapX = 6, gapY = 4;
    const totalW = branches.length * (colW + gapX) - gapX;
    const startX = (this.scale.width - totalW) / 2;
    let hit: TechDef | null = null;
    for (let bi = 0; bi < branches.length && !hit; bi++) {
      for (let li = 0; li < 6; li++) {
        const tx = startX + bi * (colW + gapX), ty = 74 + li * (rowH + gapY); // 与 DOM 格子位置一致
        if (mx >= tx && mx <= tx + colW && my >= ty && my <= ty + rowH) {
          hit = TECHS.find(t => t.branch === branches[bi] && t.layer === li + 1) ?? null;
          if (hit) break;
        }
      }
    }
    this.techHoverId = hit ? hit.id : '';
    if (hit) {
      this.elTooltip.textContent = this.buildTechTip(hit);
      this.elTooltip.style.display = 'block';
      this.elTooltip.style.left = `${Math.min(ptr.x + 14, this.scale.width - 220)}px`;
      this.elTooltip.style.top = `${ptr.y + 10}px`;
    } else {
      this.elTooltip.style.display = 'none';
    }
  }

  /** 组装科技引导文本：作用 + 花费 + 研究路径 */
  private buildTechTip(tech: TechDef): string {
    const lines: string[] = [`${tech.name}  (${BRANCH_NAMES[tech.branch]}·第${tech.layer}层)`, tech.desc];
    const costParts = [`RP ${tech.cost}`];
    if (tech.resCost) for (const [k, v] of Object.entries(tech.resCost)) costParts.push(`${RESOURCE_NAMES[k as ResourceKind]}${v}`);
    if (tech.essenceCost) for (const [b, v] of Object.entries(tech.essenceCost)) costParts.push(`${BIOME_NAMES[b as Biome]}精华${v}`);
    lines.push('花费: ' + costParts.join('  '));
    if (this.techs.has(tech.id)) {
      lines.push('✓ 已研究');
    } else if (!tech.prereq || this.techs.has(tech.prereq)) {
      lines.push('▶ 已解锁，点击立即研究');
    } else {
      // 回溯前置链，给出要按顺序研究哪些科技才能到它
      const chain: string[] = [];
      const seen = new Set<string>();
      let cur: string | undefined = tech.prereq;
      while (cur && !this.techs.has(cur)) {
        if (seen.has(cur)) break; // 防环：mod 配出循环依赖时不至于死循环
        seen.add(cur);
        const pt = TECHS.find(t => t.id === cur);
        if (!pt) break;
        chain.unshift(pt.name);
        cur = pt.prereq;
      }
      lines.push('研究路径: ' + chain.join(' → ') + ' → ' + tech.name);
    }
    return lines.join('\n');
  }

  private researchTech(id: string): void {
    if (this.techs.has(id)) return;
    const tech = TECHS.find(t => t.id === id);
    if (!tech) return;
    if (tech.prereq && !this.techs.has(tech.prereq)) {
      this.techFlash = { id, ok: false, timer: 0.8 };
      this.showEvent('需要先研究前置科技'); return;
    }
    if (this.rp < tech.cost) {
      this.techFlash = { id, ok: false, timer: 0.8 };
      this.showEvent(`研究点不足 (需${tech.cost}，当前${Math.floor(this.rp)})`); return;
    }
    // 先全部校验（资源 + 精华），通过后再统一扣除，避免中途失败误扣
    if (tech.resCost) {
      for (const [k, v] of Object.entries(tech.resCost))
        if (this.res[k as ResourceKind] < (v ?? 0)) {
          this.techFlash = { id, ok: false, timer: 0.8 };
          this.showEvent(`资源不足: ${RESOURCE_NAMES[k as ResourceKind]} 需${v} (当前${Math.floor(this.res[k as ResourceKind])})`); return;
        }
    }
    if (tech.essenceCost) {
      for (const [b, v] of Object.entries(tech.essenceCost))
        if ((this.essences[b as Biome] ?? 0) < (v ?? 0)) {
          this.techFlash = { id, ok: false, timer: 0.8 };
          this.showEvent(`精华不足: ${BIOME_NAMES[b as Biome]}精华 需${v} (当前${this.essences[b as Biome] ?? 0})，击败该群落 Boss 获得`); return;
        }
    }
    // 所有检查通过 → 统一扣除
    if (tech.resCost) for (const [k, v] of Object.entries(tech.resCost)) this.res[k as ResourceKind] -= v ?? 0;
    if (tech.essenceCost) for (const [b, v] of Object.entries(tech.essenceCost)) this.essences[b as Biome] = (this.essences[b as Biome] ?? 0) - (v ?? 0);
    this.rp -= tech.cost;
    this.techs.add(id);
    this.techFlash = { id, ok: true, timer: 0.8 };
    SFX.tech();
    this.showEvent(`研究完成: ${tech.name}！${tech.desc}`);
  }

  /* ── 渲染 ── */

  private renderSky(): void {
    const g = this.skyGfx; g.clear();
    const cam = this.cameras.main, vx = cam.scrollX, vw = cam.width / cam.zoom;
    const bands = 8, sp = SURFACE_ROW * TILE;
    for (let i = 0; i < bands; i++) {
      const t = i / bands;
      const r = Math.round(Phaser.Math.Linear(0x6a, 0xc8, t));
      const gv = Math.round(Phaser.Math.Linear(0xaf, 0xe6, t));
      const b = Math.round(Phaser.Math.Linear(0xe8, 0xf8, t));
      g.fillStyle((r << 16) | (gv << 8) | b, 1);
      g.fillRect(vx, sp - (bands - i) * (TILE * 1.5), vw, TILE * 1.5 + 1);
    }
    g.fillStyle(0x5a8a3c, 1); g.fillRect(vx, sp - 3, vw, 6);
    g.fillStyle(0x4a7a2c, 1); g.fillRect(vx, sp + 1, vw, 3);
  }

  private renderTiles(): void {
    const rt = this.terrainRT;
    rt.clear();
    rt.beginDraw();
    for (let y = SURFACE_ROW; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const t = this.world.grid[y][x], px = x * TILE, py = y * TILE;
      if (t === Tile.Soil) {
        rt.drawFrame(TEX.dungeon, ((x * 7 + y * 13) % 9 === 0) ? DUN.soilAlt : DUN.soil, px, py);
      } else if (t === Tile.Empty) {
        rt.drawFrame(TEX.dungeon, ((x + y) % 6 === 0) ? DUN.floorAlt1 : DUN.floor, px, py);
      } else if (isResource(t)) {
        rt.fill(0x1a130d, 1, px, py, TILE, TILE); // 矿脉空洞底色（无纹理）
      } else if (t === Tile.Wall) {
        rt.drawFrame(TEX.dungeon, DUN.wall, px, py);
      }
    }
    rt.endDraw();

    // 资源矿脉标记 + 储粮点标记（画在持久图形层）
    const g = this.tileGfx; g.clear();
    for (let y = SURFACE_ROW; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const t = this.world.grid[y][x];
      if (isResource(t)) {
        const kind = TILE_TO_RESOURCE[t]!;
        this.drawResourceIcon(g, kind, x * TILE + TILE / 2, y * TILE + TILE / 2);
      }
    }
    const dp = this.world.depositPos;
    g.lineStyle(1, COLORS.uiFood, 0.4); g.strokeRect(dp.x * TILE + 1, dp.y * TILE + 1, TILE - 2, TILE - 2);
  }

  /** 每种资源画独特图标（形状+颜色双区分） */
  private drawResourceIcon(g: Phaser.GameObjects.Graphics, kind: ResourceKind, cx: number, cy: number): void {
    const col = RESOURCE_COLORS[kind];
    switch (kind) {
      case 'nectar': // 水滴
        g.fillStyle(col, 1);
        g.fillTriangle(cx, cy - 6, cx - 4, cy + 1, cx + 4, cy + 1);
        g.fillCircle(cx, cy + 2, 4);
        g.fillStyle(0xffffff, 0.5); g.fillCircle(cx - 1, cy + 1, 1.2);
        break;
      case 'leaves': // 双叶片
        g.fillStyle(col, 1);
        g.fillEllipse(cx - 2, cy, 4, 9);
        g.fillEllipse(cx + 3, cy + 1, 4, 8);
        g.lineStyle(1, 0x2a6a20, 0.8); g.lineBetween(cx - 2, cy - 4, cx - 2, cy + 4);
        break;
      case 'seeds': // 种子堆
        g.fillStyle(col, 1);
        g.fillCircle(cx - 3, cy - 2, 2); g.fillCircle(cx + 2, cy - 3, 2);
        g.fillCircle(cx + 3, cy + 2, 2); g.fillCircle(cx - 2, cy + 3, 2);
        g.fillCircle(cx, cy, 2.2);
        break;
      case 'soil': // 土块砖
        g.fillStyle(col, 1);
        g.fillRect(cx - 5, cy - 4, 10, 4);
        g.fillRect(cx - 5, cy + 1, 10, 4);
        g.lineStyle(1, 0x5a3a20, 0.8);
        g.lineBetween(cx, cy - 4, cx, cy); g.lineBetween(cx - 5, cy, cx + 5, cy);
        break;
      case 'sand': // 沙丘
        g.fillStyle(col, 1);
        g.fillTriangle(cx - 6, cy + 4, cx, cy - 5, cx + 6, cy + 4);
        g.fillStyle(0xffffff, 0.4); g.fillCircle(cx - 2, cy + 1, 1); g.fillCircle(cx + 2, cy + 2, 1);
        break;
      case 'water': // 水波
        g.lineStyle(2, col, 1);
        g.beginPath();
        g.moveTo(cx - 5, cy - 2); g.lineTo(cx - 2, cy - 4); g.lineTo(cx + 1, cy - 2); g.lineTo(cx + 4, cy - 4);
        g.strokePath();
        g.beginPath();
        g.moveTo(cx - 5, cy + 3); g.lineTo(cx - 2, cy + 1); g.lineTo(cx + 1, cy + 3); g.lineTo(cx + 4, cy + 1);
        g.strokePath();
        break;
      case 'fungus': // 蘑菇
        g.fillStyle(0xe8e0d0, 1); g.fillRect(cx - 1.5, cy, 3, 5);
        g.fillStyle(col, 1);
        g.beginPath(); g.arc(cx, cy, 5, Math.PI, 0); g.closePath(); g.fillPath();
        g.fillStyle(0xffffff, 0.6); g.fillCircle(cx - 2, cy - 2, 1); g.fillCircle(cx + 2, cy - 1, 1);
        break;
      case 'organic': // 有机质菱形
        g.fillStyle(col, 1);
        g.fillPoints([
          new Phaser.Geom.Point(cx, cy - 5), new Phaser.Geom.Point(cx + 5, cy),
          new Phaser.Geom.Point(cx, cy + 5), new Phaser.Geom.Point(cx - 5, cy),
        ], true);
        g.fillStyle(0xffffff, 0.35); g.fillCircle(cx - 1, cy - 1, 1.3);
        break;
    }
  }

  /** 巢室像素装饰烘焙（仅房间布局变化时重绘） */
  private renderRooms(): void {
    const sig = this.world.rooms.map(r => `${r.type},${r.x},${r.y}`).join('|');
    if (sig === this.roomSig) return;
    this.roomSig = sig;
    const rt = this.roomRT;
    rt.clear();
    rt.beginDraw();
    const DECOR: Partial<Record<RoomType, [string, number, number, number][]>> = {
      [RoomType.Nursery]: [[TEX.creatures, SPR.crystal, 0.2, 0.3], [TEX.creatures, SPR.star, 0.7, 0.5]],
      [RoomType.Storage]: [[TEX.dungeon, DUN.crate, 0.15, 0.4], [TEX.dungeon, DUN.barrel, 0.5, 0.5], [TEX.dungeon, DUN.chest, 0.75, 0.35]],
      [RoomType.FungusGarden]: [[TEX.dungeon, DUN.mushroom, 0.25, 0.35], [TEX.dungeon, DUN.mushroom, 0.6, 0.55]],
      [RoomType.Workshop]: [[TEX.dungeon, DUN.pickaxe, 0.3, 0.4], [TEX.dungeon, DUN.hammer, 0.65, 0.45]],
      [RoomType.Barracks]: [[TEX.dungeon, DUN.torch, 0.5, 0.4]],
      [RoomType.Lab]: [[TEX.dungeon, DUN.book, 0.3, 0.4], [TEX.creatures, SPR.crystal, 0.65, 0.45]],
    };
    for (const room of this.world.rooms) {
      const rw = room.w * TILE, rh = room.h * TILE;
      for (const [tex, frame, fx, fy] of DECOR[room.type] ?? []) {
        const px = room.x * TILE + Math.min(rw - TILE, Math.max(0, Math.floor(fx * rw)));
        const py = room.y * TILE + Math.min(rh - TILE, Math.max(0, Math.floor(fy * rh)));
        rt.drawFrame(tex, frame, px, py);
      }
    }
    rt.endDraw();
  }

  private renderEntities(): void {
    const g = this.entityGfx; g.clear();
    // 巢室
    for (const room of this.world.rooms) {
      const def = ROOM_DEFS[room.type];
      const rx = room.x * TILE, ry = room.y * TILE;
      const rw = room.w * TILE, rh = room.h * TILE;
      const cx = rx + rw / 2, cy = ry + rh / 2;
      // 底色 + 边框
      g.fillStyle(def.color, 0.15); g.fillRect(rx, ry, rw, rh);
      g.lineStyle(1.5, def.color, 0.7); g.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
      // 顶部标识条
      g.fillStyle(def.color, 0.55); g.fillRect(rx, ry, rw, 4);

      switch (room.type) {
        case RoomType.Nursery: {
          // 摇篮弧线 + 卵
          g.lineStyle(1.5, def.color, 0.6);
          g.beginPath(); g.arc(cx, cy + 8, 14, Math.PI * 0.15, Math.PI * 0.85); g.strokePath();
          for (let i = -1; i <= 1; i++) {
            const ex = cx + i * 10, ey = cy - 2;
            g.fillStyle(COLORS.egg, 0.9); g.fillEllipse(ex, ey, 6, 8);
            g.fillStyle(COLORS.eggSpot, 0.5); g.fillCircle(ex + 1, ey - 1, 1.5);
          }
          //  warmth 光晕
          g.fillStyle(0xf0c8d8, 0.06); g.fillCircle(cx, cy, 20);
          break;
        }
        case RoomType.Storage: {
          // 堆叠箱子
          const bw = 10, bh = 8;
          for (let row = 0; row < 2; row++) for (let col = 0; col < 3; col++) {
            const bx = cx - 16 + col * 12, by = cy + 8 - row * 10;
            g.fillStyle(0xc8a860, 0.7); g.fillRect(bx, by, bw, bh);
            g.lineStyle(1, 0xa08040, 0.6); g.strokeRect(bx, by, bw, bh);
            g.lineStyle(1, 0xa08040, 0.4); g.lineBetween(bx + bw / 2, by, bx + bw / 2, by + bh);
          }
          // 顶层粮袋
          g.fillStyle(0x90c060, 0.7); g.fillEllipse(cx, cy - 8, 8, 6);
          g.lineStyle(1, 0x70a040, 0.5); g.lineBetween(cx, cy - 12, cx, cy - 8);
          break;
        }
        case RoomType.FungusGarden: {
          // 蘑菇群
          const shrooms = [[-12, 4, 5], [0, -2, 7], [12, 5, 4], [5, 8, 3]] as const;
          for (const [ox, oy, r] of shrooms) {
            const mx = cx + ox, my = cy + oy;
            g.fillStyle(0xe0d8c8, 0.7); g.fillRect(mx - 1.5, my, 3, r + 2);
            g.fillStyle(def.color, 0.8); g.fillEllipse(mx, my, r * 2, r);
            g.fillStyle(0xffffff, 0.25); g.fillCircle(mx - r * 0.3, my - r * 0.2, r * 0.25);
          }
          // 孢子粒子
          g.fillStyle(0xd0c0e8, 0.3);
          for (let i = 0; i < 4; i++) {
            const sx = cx + Math.sin(this.gameTime * 0.8 + i * 1.7) * 16;
            const sy = cy - 10 + Math.cos(this.gameTime * 0.6 + i * 2.3) * 6;
            g.fillCircle(sx, sy, 1.5);
          }
          break;
        }
        case RoomType.Workshop: {
          // 齿轮
          const gr = 10, teeth = 8;
          g.fillStyle(0xd0c0a0, 0.7);
          g.beginPath();
          for (let i = 0; i < teeth; i++) {
            const a1 = (i / teeth) * Math.PI * 2 + this.gameTime * 0.3;
            const a2 = ((i + 0.4) / teeth) * Math.PI * 2 + this.gameTime * 0.3;
            const a3 = ((i + 0.5) / teeth) * Math.PI * 2 + this.gameTime * 0.3;
            const a4 = ((i + 0.9) / teeth) * Math.PI * 2 + this.gameTime * 0.3;
            if (i === 0) g.moveTo(cx + Math.cos(a1) * gr, cy + Math.sin(a1) * gr);
            g.lineTo(cx + Math.cos(a2) * (gr + 4), cy + Math.sin(a2) * (gr + 4));
            g.lineTo(cx + Math.cos(a3) * (gr + 4), cy + Math.sin(a3) * (gr + 4));
            g.lineTo(cx + Math.cos(a4) * gr, cy + Math.sin(a4) * gr);
          }
          g.closePath(); g.fillPath();
          g.fillStyle(0x1c130b, 0.8); g.fillCircle(cx, cy, 4);
          // 小齿轮
          const sx2 = cx + 16, sy2 = cy + 8;
          g.fillStyle(0xb0a080, 0.6);
          g.beginPath();
          for (let i = 0; i < 6; i++) {
            const a1 = (i / 6) * Math.PI * 2 - this.gameTime * 0.5;
            const a2 = ((i + 0.4) / 6) * Math.PI * 2 - this.gameTime * 0.5;
            const a3 = ((i + 0.5) / 6) * Math.PI * 2 - this.gameTime * 0.5;
            const a4 = ((i + 0.9) / 6) * Math.PI * 2 - this.gameTime * 0.5;
            if (i === 0) g.moveTo(sx2 + Math.cos(a1) * 5, sy2 + Math.sin(a1) * 5);
            g.lineTo(sx2 + Math.cos(a2) * 7.5, sy2 + Math.sin(a2) * 7.5);
            g.lineTo(sx2 + Math.cos(a3) * 7.5, sy2 + Math.sin(a3) * 7.5);
            g.lineTo(sx2 + Math.cos(a4) * 5, sy2 + Math.sin(a4) * 5);
          }
          g.closePath(); g.fillPath();
          break;
        }
        case RoomType.Barracks: {
          // 交叉剑/矛
          g.lineStyle(2, 0xe0a0a0, 0.8);
          g.lineBetween(cx - 12, cy - 10, cx + 12, cy + 10);
          g.lineBetween(cx + 12, cy - 10, cx - 12, cy + 10);
          // 剑柄
          g.fillStyle(0xc08060, 0.8);
          g.fillCircle(cx - 12, cy - 10, 3); g.fillCircle(cx + 12, cy - 10, 3);
          // 盾牌
          g.fillStyle(0xd09090, 0.6);
          g.beginPath(); g.arc(cx, cy + 2, 8, Math.PI * 0.8, Math.PI * 2.2); g.closePath(); g.fillPath();
          g.lineStyle(1, 0xb07070, 0.7); g.strokeCircle(cx, cy + 2, 8);
          // 头盔
          g.fillStyle(0xc0a0a0, 0.7); g.fillEllipse(cx, cy - 8, 10, 7);
          g.fillStyle(0x1c130b, 0.6); g.fillRect(cx - 4, cy - 7, 8, 2);
          break;
        }
        case RoomType.Lab: {
          // 烧瓶
          g.lineStyle(1.5, 0xa0c0e0, 0.8);
          g.lineBetween(cx - 3, cy - 12, cx - 3, cy - 4);
          g.lineBetween(cx + 3, cy - 12, cx + 3, cy - 4);
          g.beginPath(); g.moveTo(cx - 3, cy - 4); g.lineTo(cx - 9, cy + 8);
          g.lineTo(cx + 9, cy + 8); g.lineTo(cx + 3, cy - 4); g.closePath();
          g.fillStyle(0x80b0e0, 0.4); g.fillPath();
          g.lineStyle(1.5, 0xa0c0e0, 0.7); g.strokePath();
          // 液体
          g.fillStyle(0x60e0a0, 0.5);
          g.beginPath(); g.moveTo(cx - 6, cy + 3); g.lineTo(cx - 9, cy + 8);
          g.lineTo(cx + 9, cy + 8); g.lineTo(cx + 6, cy + 3); g.closePath(); g.fillPath();
          // 气泡
          g.fillStyle(0xa0e0c0, 0.5);
          const bt = this.gameTime * 2;
          g.fillCircle(cx - 2, cy + 5 - (bt % 4), 1.5);
          g.fillCircle(cx + 3, cy + 6 - ((bt + 1.5) % 5), 1);
          // 原子符号
          g.lineStyle(1, 0xc0d0f0, 0.4);
          g.strokeCircle(cx + 14, cy - 6, 5);
          g.lineBetween(cx + 14, cy - 11, cx + 14, cy - 1);
          g.lineBetween(cx + 9, cy - 6, cx + 19, cy - 6);
          break;
        }
        default: {
          // 生产/转化/银河建筑：发光核心
          if (def.prod) {
            const pulse = 0.6 + Math.sin(this.gameTime * 2.5) * 0.2;
            if (def.category === '银河') {
              g.fillStyle(def.color, 0.12); g.fillCircle(cx, cy, 26);
              g.lineStyle(2, def.color, 0.6);
              g.beginPath(); g.arc(cx, cy, 20, this.gameTime * 0.8, this.gameTime * 0.8 + Math.PI * 1.4); g.strokePath();
              g.lineStyle(1.5, def.color, 0.4);
              g.beginPath(); g.arc(cx, cy, 14, -this.gameTime * 1.1, -this.gameTime * 1.1 + Math.PI); g.strokePath();
              g.fillStyle(def.color, pulse); g.fillCircle(cx, cy, 8);
              g.fillStyle(0xffffff, 0.5); g.fillCircle(cx - 2, cy - 2, 2.5);
            } else {
              g.fillStyle(def.color, 0.15); g.fillCircle(cx, cy, 14);
              g.fillStyle(def.color, pulse); g.fillCircle(cx, cy, 5);
              g.fillStyle(0xffffff, 0.4); g.fillCircle(cx - 1.5, cy - 1.5, 1.5);
            }
          }
          break;
        }
      }
    }
    // 黑洞巢穴
    this.renderNestHole(g);
    // 虫后
    this.renderQueen(g);
    // 卵
    for (const egg of this.eggs) {
      const ex = egg.x * TILE + TILE / 2, ey = egg.y * TILE + TILE / 2;
      const p = 1 + Math.sin(this.gameTime * 3 + egg.x) * 0.08;
      g.fillStyle(COLORS.egg, 0.95); g.fillEllipse(ex, ey, 6 * p, 8 * p);
      const pct = 1 - egg.timer / EGG_HATCH_TIME;
      if (pct > 0.1) { g.fillStyle(0x000000, 0.4); g.fillRect(ex - 6, ey - 9, 12, 2); g.fillStyle(0xf0e0a0, 0.9); g.fillRect(ex - 6, ey - 9, 12 * pct, 2); }
    }
    for (const ant of this.ants) ant.render();
  }

  /** 渲染防御战入侵者（红棕色螨虫 + HP 条 + 集火标记） */
  private renderRaid(): void {
    if (!this.raidActive) return;
    const g = this.entityGfx;
    for (const v of this.invaders) {
      g.fillStyle(0xb04030, 0.95);
      g.fillEllipse(v.x, v.y, 12, 8);
      g.fillStyle(0x802010, 0.9);
      g.fillCircle(v.x - 5, v.y, 3);
      g.lineStyle(1, 0x602010, 0.8);
      for (let l = -1; l <= 1; l++) {
        g.lineBetween(v.x + l * 3, v.y - 3, v.x + l * 3 - 3, v.y - 7);
        g.lineBetween(v.x + l * 3, v.y + 3, v.x + l * 3 - 3, v.y + 7);
      }
      const pct = Math.max(0, v.hp / v.maxHp);
      g.fillStyle(0x000000, 0.6); g.fillRect(v.x - 8, v.y - 13, 16, 3);
      g.fillStyle(0xe04030, 1); g.fillRect(v.x - 8, v.y - 13, 16 * pct, 3);
      if (v.focused) {
        g.lineStyle(1.5, 0xf0c040, 0.9);
        g.strokeCircle(v.x, v.y, 11);
      }
    }
  }

  private renderNestHole(g: Phaser.GameObjects.Graphics): void {
    const nx = this.world.nestPos.x * TILE + TILE / 2;
    const ny = this.world.nestPos.y * TILE + TILE / 2;
    const t = this.gameTime;
    const pulse = 1 + Math.sin(t * 1.2) * 0.06;
    const R = 14 * pulse;

    // 外圈微光
    g.fillStyle(0x1a0a2e, 0.25); g.fillCircle(nx, ny, R + 10);
    g.fillStyle(0x0d0518, 0.4);  g.fillCircle(nx, ny, R + 5);
    // 黑洞本体
    g.fillStyle(0x050208, 0.95); g.fillCircle(nx, ny, R);
    // 紫色边缘
    g.lineStyle(1.5, 0x6030a0, 0.5 + Math.sin(t * 2) * 0.15);
    g.strokeCircle(nx, ny, R);
    g.lineStyle(1, 0x9060d0, 0.2);
    g.strokeCircle(nx, ny, R + 3);

    // 漩涡粒子（向心旋转）
    for (let i = 0; i < 6; i++) {
      const angle = t * (1.5 + i * 0.3) + i * Math.PI / 3;
      const dist = R + 6 - ((t * 8 + i * 5) % (R + 6));
      const px = nx + Math.cos(angle) * dist;
      const py = ny + Math.sin(angle) * dist * 0.7;
      const alpha = 0.5 * (dist / (R + 6));
      g.fillStyle(0xb080e0, alpha);
      g.fillCircle(px, py, 1.2);
    }
  }

  private renderQueen(g: Phaser.GameObjects.Graphics): void {
    // 虫后精灵放在黑洞右侧
    const qx = this.world.queenPos.x * TILE + TILE / 2 + 22;
    const qy = this.world.queenPos.y * TILE + TILE / 2;
    const br = Math.sin(this.gameTime * 1.5) * 1.2;
    this.queenSprite.x = qx;
    this.queenSprite.y = qy + br;
    this.queenSprite.rotation = Math.sin(this.gameTime * 1.2) * 0.05;
    // 金色光环
    g.lineStyle(1, COLORS.queenCrown, 0.12 + Math.sin(this.gameTime * 2) * 0.05);
    g.strokeCircle(qx, qy, 22 + Math.sin(this.gameTime) * 2);
  }

  /** 建造面板：分组可点选（节流重建，避免每帧销毁 DOM 导致点击失效） */
  private renderBuildPanel(): void {
    this.elBuild.innerHTML = buildBuildPanelHTML({
      selectedRoom: this.selectedRoom,
      demolishMode: this.demolishMode,
      res: this.res,
      techs: this.techs,
    });
  }

  private renderBuildPreview(): void {
    const g = this.buildGfx; g.clear();
    const wp = this.input.activePointer.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
    const tx = Math.floor(wp.x / TILE), ty = Math.floor(wp.y / TILE);
    if (this.demolishMode) {
      const room = this.world.roomAt(tx, ty);
      if (room) {
        g.fillStyle(0xe05040, 0.3); g.fillRect(room.x * TILE, room.y * TILE, room.w * TILE, room.h * TILE);
        g.lineStyle(2, 0xe05040, 0.9); g.strokeRect(room.x * TILE, room.y * TILE, room.w * TILE, room.h * TILE);
      }
      return;
    }
    const def = ROOM_DEFS[this.selectedRoom];
    const rx = tx - Math.floor(def.w / 2), ry = ty - Math.floor(def.h / 2);
    const placeOk = this.world.canPlaceRoom(this.selectedRoom, rx, ry);
    const afford = Object.entries(def.cost).every(([k, v]) => this.res[k as ResourceKind] >= (v ?? 0));
    // 绿色=可建造；橙色=位置有效但资源不足；红色=位置无效
    const c = !placeOk ? COLORS.buildInvalid : afford ? COLORS.buildValid : 0xe0a030;
    g.fillStyle(c, 0.32); g.fillRect(rx * TILE, ry * TILE, def.w * TILE, def.h * TILE);
    g.lineStyle(2, c, 0.95); g.strokeRect(rx * TILE + 0.5, ry * TILE + 0.5, def.w * TILE - 1, def.h * TILE - 1);
  }

  /** 小地图底图：每瓦片 1 像素，仅在世界变化时重绘 */
  private renderMinimapBase(): void {
    const rt = this.minimapRT;
    rt.clear();
    rt.beginDraw();
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      let c = 0x1a1410;
      if (y < SURFACE_ROW) c = 0x7aa8d8; // 天空
      else {
        const t = this.world.grid[y][x];
        if (t === Tile.Soil) c = 0x4a3520;
        else if (t === Tile.Empty) c = 0x9a7a50;
        else if (t === Tile.Wall) c = 0x555560;
        else if (isResource(t)) c = RESOURCE_COLORS[TILE_TO_RESOURCE[t]!];
      }
      rt.fill(c, 1, x, y, 1, 1);
    }
    for (const room of this.world.rooms)
      rt.fill(ROOM_DEFS[room.type].color, 0.9, room.x, room.y, room.w, room.h);
    rt.endDraw();
  }

  /** 小地图每帧层：视口框 + 虫后标记 + 边框（右下角） */
  private renderMinimapFrame(): void {
    const mmW = COLS * MINIMAP_SCALE, mmH = ROWS * MINIMAP_SCALE;
    const mx = this.scale.width - mmW - 10, my = this.scale.height - mmH - 10;
    this.minimapRT.setPosition(mx, my);
    const g = this.minimapGfx; g.clear();
    g.fillStyle(0x0a0a14, 0.5); g.fillRect(mx - 2, my - 2, mmW + 4, mmH + 4);
    g.lineStyle(1, 0x5a5070, 0.9); g.strokeRect(mx - 1.5, my - 1.5, mmW + 3, mmH + 3);
    // 当前视口范围
    const cam = this.cameras.main;
    const vx = mx + (cam.scrollX / (COLS * TILE)) * mmW;
    const vy = my + (cam.scrollY / (ROWS * TILE)) * mmH;
    const vw = (cam.width / cam.zoom / (COLS * TILE)) * mmW;
    const vh = (cam.height / cam.zoom / (ROWS * TILE)) * mmH;
    g.lineStyle(1, 0xf0c040, 0.95); g.strokeRect(vx, vy, vw, vh);
    // 虫后标记
    g.fillStyle(0xf0c040, 1);
    g.fillCircle(mx + (this.world.queenPos.x / COLS) * mmW, my + (this.world.queenPos.y / ROWS) * mmH, 2);
  }

  private renderTechTree(): void {
    const g = this.overlayGfx;
    const w = this.scale.width, h = this.scale.height;
    g.fillStyle(0x0a0a14, 0.92); g.fillRect(0, 0, w, h);

    const branches: TechBranch[] = ['bio', 'eng', 'mil', 'eco', 'psi'];
    const colW = 108, rowH = 52, gapX = 6, gapY = 4;
    const totalW = branches.length * (colW + gapX) - gapX;
    const startX = (w - totalW) / 2, startY = 60;

    for (let bi = 0; bi < branches.length; bi++) {
      const bx = startX + bi * (colW + gapX);
      const bc = BRANCH_COLORS[branches[bi]];
      // 分支标题
      g.fillStyle(bc, 0.7); g.fillRoundedRect(bx, startY - 24, colW, 18, 3);

      for (let li = 0; li < 6; li++) {
        const tech = TECHS.find(t => t.branch === branches[bi] && t.layer === li + 1);
        if (!tech) continue;
        const tx = bx, ty = startY + li * (rowH + gapY);
        const unlocked = this.techs.has(tech.id);
        const available = !unlocked && (!tech.prereq || this.techs.has(tech.prereq));
        const affordable = available && this.rp >= tech.cost;

        g.fillStyle(unlocked ? 0x2a4a2a : available ? 0x2a2a3a : 0x16161e, 0.92);
        g.fillRoundedRect(tx, ty, colW, rowH, 4);
        g.lineStyle(1, unlocked ? 0x50a050 : affordable ? bc : 0x2a2a34, 0.8);
        g.strokeRoundedRect(tx, ty, colW, rowH, 4);
        if (unlocked) { g.fillStyle(0x50a050, 0.15); g.fillRoundedRect(tx, ty, colW, rowH, 4); }
        // 层级小点
        g.fillStyle(bc, unlocked ? 0.9 : 0.3);
        g.fillCircle(tx + 8, ty + 8, 3);
      }
    }
  }

  private renderExploreMenu(): void {
    const g = this.overlayGfx;
    const w = this.scale.width, h = this.scale.height;
    g.fillStyle(0x0a0a14, 0.85); g.fillRect(0, 0, w, h);

    const cx = w / 2, cy = h / 2;
    g.fillStyle(0x1a1a2a, 0.95); g.fillRoundedRect(cx - 160, cy - 100, 320, 200, 8);
    g.lineStyle(1, 0x4a4a6a, 0.8); g.strokeRoundedRect(cx - 160, cy - 100, 320, 200, 8);

    // 群落选择色块
    const gSel = this.exploreBiome === 'grassland';
    g.fillStyle(gSel ? 0x3a5a2a : 0x1a2a1a, 0.9); g.fillRoundedRect(cx - 140, cy - 50, 130, 60, 4);
    g.lineStyle(1.5, gSel ? 0x60a040 : 0x3a4a3a, 0.8); g.strokeRoundedRect(cx - 140, cy - 50, 130, 60, 4);

    const fSel = this.exploreBiome === 'forest';
    g.fillStyle(fSel ? 0x2a3a2a : 0x1a2a1a, 0.9); g.fillRoundedRect(cx + 10, cy - 50, 130, 60, 4);
    g.lineStyle(1.5, fSel ? 0x40a060 : 0x3a4a3a, 0.8); g.strokeRoundedRect(cx + 10, cy - 50, 130, 60, 4);

    // Enter 确认色块
    g.fillStyle(0x2a3a5a, 0.9); g.fillRoundedRect(cx - 60, cy + 40, 120, 35, 4);
    g.lineStyle(1, 0x5070b0, 0.8); g.strokeRoundedRect(cx - 60, cy + 40, 120, 35, 4);
  }

  /** 更新覆盖层文字（探索菜单 + 科技树）——DOM 版 */
  private updateOverlayTexts(): void {
    /* ── 探索菜单 ── */
    if (this.showExplore) {
      this.elExplore.style.display = 'flex';
      const exploreKey = this.exploreBiome + (this.abyssSelected ? '|abyss' : '') + '|' + this.phase;
      if (this.gameTime - this.exploreRenderAt > 0.5 || exploreKey !== this.exploreRenderKey) {
        this.exploreRenderAt = this.gameTime;
        this.exploreRenderKey = exploreKey;
        this.elExplore.innerHTML = buildExplorePanelHTML({
          exploreBiome: this.exploreBiome,
          abyssSelected: this.abyssSelected,
          phase: this.phase,
          abyssBest: parseInt(localStorage.getItem('swarm-abyss-best') ?? '0', 10),
        });
      }
    } else {
      this.elExplore.style.display = 'none';
    }

    /* ── 科技树 ── */
    if (this.showTech) {
      this.elTech.style.display = 'block';
      this.elTech.innerHTML = buildTechPanelHTML({
        scaleWidth: this.scale.width,
        techs: this.techs,
        rp: this.rp,
        essences: this.essences,
        techFlash: this.techFlash,
        techHoverId: this.techHoverId,
      });
    } else {
      this.elTech.style.display = 'none';
    }
  }

  /* ── UI ── */

  private updateUI(): void {
    const fmt = (k: ResourceKind) => {
      const net = this.resNetRates[k] * 60; // 净增/分钟（采-吃之后的真实结余）
      let tag = '';
      if (net >= 0.5) tag = ` <span style="color:#70c080;font-size:9px">↑${Math.round(net)}/分</span>`;
      else if (net <= -0.5) tag = ` <span style="color:#e07060;font-size:9px">↓${Math.round(-net)}/分</span>`;
      return `${RESOURCE_NAMES[k]} ${Math.floor(this.res[k])}${tag}`;
    };
    this.elResL.innerHTML = [fmt('nectar'), fmt('leaves'), fmt('seeds'), fmt('soil')].join('\n');
    this.elResR.innerHTML = [fmt('sand'), fmt('water'), fmt('fungus'), fmt('organic')].join('\n');

    const pop = this.ants.length + this.eggs.length;
    this.elPop.textContent = `虫口 ${pop}  储粮 ${Math.floor(this.totalFood())}/${this.foodCapacity()}`;

    // 虫口状态分类（所有虫子必须归入某一类）
    let working = 0, adventuring = 0, resting = 0;
    for (const a of this.ants) {
      if (WORK_STATES.has(a.state)) working++;
      else if (a.isOnAdventure) adventuring++;
      else resting++; // idle / toRest / resting 都算休息
    }
    const eggN = this.eggs.length;
    this.elPopStatus.textContent = `工${working} 休${resting} 险${adventuring}/${this.adventureMax} 卵${eggN} [ ]调节`;

    this.elHappy.textContent = `幸福 ${this.happiness}%`;
    this.elHappy.style.color = this.happiness >= 60 ? '#80d0a0' : this.happiness >= 30 ? '#e0c060' : '#ff6050';

    const pct = Math.max(0, 1 - this.eggTimer / QUEEN_EGG_INTERVAL);
    (this.elQueenBar.firstElementChild as HTMLElement).style.width = `${pct * 100}%`;
    this.elWarn.textContent = this.totalFood() < QUEEN_EGG_COST ? '食物不足!' : '';

    const hc = this.happiness >= 60 ? '#60c090' : this.happiness >= 30 ? '#d0b050' : '#e05040';
    const hbar = this.elHappyBar.firstElementChild as HTMLElement;
    hbar.style.width = `${this.happiness * 0.6}px`;
    hbar.style.background = hc;

    this.elRP.textContent = `研究点 ${Math.floor(this.rp)}  装备 ${this.inventory.length}件`;
    if (this.buffs.length > 0) {
      const bn: Record<string, string> = { speed: '加速', prod: '产出', egg: '繁殖' };
      this.elRP.textContent += '  ' + this.buffs.map(b => `${bn[b.type]}×${b.mult} ${Math.ceil(b.remaining)}s`).join(' ');
    }
    const rc = this.world.countRooms();
    this.elPhase.textContent = this.phase === 0
      ? `目标: 虫口${PHASE1_POP_GOAL}(${pop}) 巢室${PHASE1_ROOM_GOAL}(${rc})`
      : this.phase === 1
        ? `Phase1 · 科技${this.techs.size}/5 虫口${pop}/60 → 银河纪元`
        : '银河纪元 · M战略地图';

    if (this.buildMode) {
      this.elBuild.style.display = 'block';
      if (this.gameTime - this.buildRenderAt > 0.5 || this.selectedRoom !== this.buildRenderSel) {
        this.buildRenderAt = this.gameTime;
        this.buildRenderSel = this.selectedRoom;
        this.renderBuildPanel();
      }
    } else this.elBuild.style.display = 'none';

    if (this.eventTimer > 0) {
      this.elEvent.style.display = 'block';
      this.elEvent.textContent = this.eventMsg;
      this.elEvent.style.opacity = String(Math.min(1, this.eventTimer));
    } else {
      this.elEvent.style.display = 'none';
    }

    const hint = this.buildMode ? '点击放置 · 右键加入队列 · 1-6选择 · B退出'
      : this.showTech ? '点击科技研究 · T关闭'
      : this.showExplore ? '1-6选群落 · Enter出发 · E关闭'
      : '点击挖掘 · B建造 · E探索 · T科技 · M地图 · [ ]冒险 · L日志 · WASD移动';
    this.elHint.textContent = hint;

    // 建造队列状态
    if (this.buildMode && this.buildQueue.length > 0) {
      const q = this.buildQueue.map(rt => ROOM_DEFS[rt].name).join(' → ');
      this.elHint.textContent += `\n队列(${this.buildQueue.length}): ${q}`;
    }

    // 事件日志面板
    if (this.showLog) {
      this.elLog.style.display = 'block';
      const rows = [...this.eventLog].reverse().map(m => `<div>${m}</div>`).join('');
      this.elLog.innerHTML = '<div style="color:#e8e0d0;margin-bottom:4px">事件日志 (L关)</div>' + (rows || '<div style="color:#606070">暂无记录</div>');
    } else this.elLog.style.display = 'none';

    // 资源速率面板（/分钟）：毛采集(采) + 净增(实)，嵌在左上角 HUD 框内
    const rateLines = (Object.keys(this.resRates) as ResourceKind[])
      .filter(k => this.resRates[k] >= 0.05 || Math.abs(this.resNetRates[k]) >= 0.05)
      .map(k => {
        const gross = this.resRates[k] * 60;
        const net = this.resNetRates[k] * 60;
        const netColor = net >= 0 ? '#70c080' : '#e07060';
        const netSign = net >= 0 ? '+' : '';
        return `<span style="color:#c8c0b0">${RESOURCE_NAMES[k]}</span> ` +
          `<span style="color:#70c080">采+${gross.toFixed(0)}</span> ` +
          `<span style="color:${netColor}">实${netSign}${net.toFixed(0)}</span>`;
      });
    if (this.buildMode || rateLines.length === 0) {
      this.elResRate.innerHTML = '';
      this.uiBg.style.height = '216px';
    } else {
      this.elResRate.innerHTML =
        '<div style="color:#a0a0b0;margin-bottom:2px">采集速率 /分</div>' + rateLines.join('<br>');
      // 下拉 HUD 背景框，把速率面板包进框里
      this.uiBg.style.height =
        (this.elResRate.offsetTop + this.elResRate.offsetHeight + 8 - this.uiBg.offsetTop) + 'px';
    }

    /* ── 收支明细面板（I 键）── */
    if (this.showBudget) {
      this.elBudget.style.display = 'block';
      this.elBudget.innerHTML = buildBudgetPanelHTML({
        resRates: this.resRates,
        resNetRates: this.resNetRates,
        foodEggRate: this.foodEggRate,
        foodPassiveRate: this.foodPassiveRate,
        totalFood: this.totalFood(),
        foodCapacity: this.foodCapacity(),
      });
    } else {
      this.elBudget.style.display = 'none';
    }

    /* ── 主线任务指示条 ── */
    const quest = QUESTS[this.activeQuest];
    if (quest) {
      this.elQuest.style.display = 'block';
      this.elQuest.textContent = `📜 ${ACT_NAMES[quest.act]} · ${quest.title} — ${quest.objective}`;
    } else {
      this.elQuest.style.display = 'none';
    }

    /* ── 图鉴面板 ── */
    if (this.showCodex) {
      this.elCodex.style.display = 'block';
      this.elCodex.innerHTML = this.buildCodexHTML();
    } else {
      this.elCodex.style.display = 'none';
    }

    /* ── 锻造面板 ── */
    if (this.showForge) {
      this.elForge.style.display = 'block';
      this.elForge.innerHTML = this.buildForgeHTML();
    } else {
      this.elForge.style.display = 'none';
    }
  }

  /** 锻造面板内容：配方列表（点击委托给 elForge 监听器） */
  private buildForgeHTML(): string {
    return forgePanelHTML({
      hasWorkshop: this.world.countRooms(RoomType.Workshop) > 0,
      techs: this.techs,
      res: this.res,
      inventory: this.inventory,
    });
  }

  /** 锻造装备：校验工坊/科技/资源后扣除并入库 */
  private craftRecipe(idx: number): void {
    const recipe = RECIPES[idx];
    if (!recipe) return;
    const eq = EQUIPS[recipe.equipId];
    if (!eq) return;
    if (this.world.countRooms(RoomType.Workshop) < 1) { this.showEvent('需要先建造工坊'); return; }
    if (recipe.tech && !this.techs.has(recipe.tech)) {
      this.showEvent(`需要科技: ${TECHS.find(t => t.id === recipe.tech)?.name ?? recipe.tech}`); return;
    }
    for (const [k, v] of Object.entries(recipe.cost))
      if (this.res[k as ResourceKind] < (v ?? 0)) {
        this.showEvent(`资源不足: ${RESOURCE_NAMES[k as ResourceKind]} 需${v} (当前${Math.floor(this.res[k as ResourceKind])})`); return;
      }
    for (const [k, v] of Object.entries(recipe.cost)) this.res[k as ResourceKind] -= v ?? 0;
    this.inventory.push(makeEquipInstance(recipe.equipId));
    SFX.build();
    this.showEvent(`锻造成功: ${eq.name}！`);
    const dp = this.world.depositPos;
    this.spawnFloatText(dp.x * TILE, dp.y * TILE, `锻造 ${eq.name}`, '#c0a0e0');
  }

  /** 图鉴面板内容：Boss（击败解锁）+ 装备风味文本 */
  private buildCodexHTML(): string {
    return codexPanelHTML({
      bossesKilled: this.bossesKilled,
      inventory: this.inventory,
    });
  }

  /** 查找世界坐标处的工虫（供点击切换职业） */
  private findAntAt(wx: number, wy: number): Ant | null {
    const r = TILE * 0.75;
    for (const a of this.ants) {
      if (a.state === 'resting' || a.state === 'idle' || a.state === 'adventure') continue; // 不可见的不响应
      const dx = a.x - wx, dy = a.y - wy;
      if (dx * dx + dy * dy < r * r) return a;
    }
    return null;
  }

  /** 循环切换工虫职业：通用→挖掘→采集→兵虫 */
  private cycleCaste(a: Ant): void {
    const order: Caste[] = ['worker', 'digger', 'forager', 'soldier'];
    a.caste = order[(order.indexOf(a.caste) + 1) % order.length];
    const names: Record<Caste, string> = { worker: '通用工虫', digger: '挖掘虫(挖+40%)', forager: '采集虫(采+40%)', soldier: '兵虫(防御/不冒险)' };
    this.spawnFloatText(a.x, a.y - 12, `→ ${names[a.caste]}`, '#a0d8e8');
    const info = `${a.name ? a.name + ' · ' : ''}Lv${a.level}${a.trait ? ' · ' + a.trait : ''} · 经验${a.xp}/${a.level * 12}`;
    this.spawnFloatText(a.x, a.y - 24, info, '#f0d090');
    SFX.click();
  }

  /** 世界坐标浮动文字（上浮淡出） */
  private spawnFloatText(wx: number, wy: number, text: string, color = '#f0c040'): void {
    const t = this.add.text(wx, wy, text, {
      fontFamily: '"Microsoft YaHei","PingFang SC",sans-serif',
      fontSize: '9px', color, stroke: '#000000', strokeThickness: 2,
    }).setOrigin(0.5).setDepth(20);
    this.tweens.add({
      targets: t, y: wy - 26, alpha: 0, duration: 1100, ease: 'Cubic.Out',
      onComplete: () => t.destroy(),
    });
  }

  private spawnDigParticles(tx: number, ty: number): void {
    const px = tx * TILE + TILE / 2, py = ty * TILE + TILE / 2;
    for (let i = 0; i < 6; i++) {
      const p = this.add.rectangle(px, py, 3, 3,
        Phaser.Display.Color.GetColor(140 + Math.floor(Math.random() * 40), 100 + Math.floor(Math.random() * 30), 60 + Math.floor(Math.random() * 20)),
      ).setDepth(15);
      this.tweens.add({
        targets: p, x: px + (Math.random() - 0.5) * 30, y: py + (Math.random() - 0.5) * 30,
        alpha: 0, scale: 0.3, duration: 400 + Math.random() * 300, ease: 'Power2',
        onComplete: () => p.destroy(),
      });
    }
  }
}
