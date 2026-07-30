/** 程序化音效引擎 —— Web Audio API，无外部文件 */

let ctx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let enabled = true;

function ensureCtx(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.3;
    masterGain.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function osc(type: OscillatorType, freq: number, dur: number, vol = 0.5, detune = 0): void {
  if (!enabled) return;
  const c = ensureCtx();
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  o.detune.value = detune;
  g.gain.setValueAtTime(vol, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
  o.connect(g);
  g.connect(masterGain!);
  o.start(c.currentTime);
  o.stop(c.currentTime + dur);
}

function noise(dur: number, vol = 0.3): void {
  if (!enabled) return;
  const c = ensureCtx();
  const bufSize = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, bufSize, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < bufSize; i++) data[i] = (Math.random() * 2 - 1) * vol;
  const src = c.createBufferSource();
  src.buffer = buf;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 800;
  src.connect(filter);
  filter.connect(g);
  g.connect(masterGain!);
  src.start(c.currentTime);
}

export const SFX = {
  /** 挖掘：低沉撞击 */
  dig(): void { osc('triangle', 80, 0.15, 0.6); noise(0.08, 0.2); },
  /** 采集：轻柔沙沙 */
  forage(): void { noise(0.12, 0.15); osc('sine', 600, 0.08, 0.1); },
  /** 入库：清脆叮 */
  deposit(): void { osc('sine', 880, 0.12, 0.3); osc('sine', 1320, 0.1, 0.15); },
  /** 建造：锤击 */
  build(): void { osc('square', 200, 0.1, 0.4); noise(0.06, 0.25); },
  /** 事件通知：双音提示 */
  event(): void { osc('sine', 523, 0.15, 0.25); setTimeout(() => osc('sine', 659, 0.2, 0.25), 120); },
  /** 战斗：重击 */
  battle(): void { osc('sawtooth', 100, 0.2, 0.5); noise(0.15, 0.35); },
  /** 轻击：普通攻击 */
  hit(): void { osc('square', 160, 0.08, 0.22); noise(0.05, 0.12); },
  /** 克制/暴击：沉重一击 */
  crit(): void { osc('sawtooth', 90, 0.18, 0.5); osc('square', 240, 0.1, 0.28); noise(0.12, 0.3); },
  /** 冒险出发：上升音 */
  adventure(): void { osc('sine', 300, 0.3, 0.2); osc('sine', 500, 0.25, 0.15); },
  /** 错误/失败：下降音 */
  error(): void { osc('square', 200, 0.2, 0.3); osc('square', 150, 0.25, 0.2); },
  /** 科技研究：电子音 */
  tech(): void { osc('sine', 440, 0.1, 0.2); osc('sine', 880, 0.15, 0.15); osc('sine', 1760, 0.1, 0.1); },
  /** 危机警报：低频脉冲 */
  crisis(): void { osc('sawtooth', 60, 0.5, 0.4); osc('sawtooth', 62, 0.5, 0.3); },
  /** 胜利：上升和弦 */
  victory(): void {
    osc('sine', 523, 0.3, 0.25);
    setTimeout(() => osc('sine', 659, 0.3, 0.25), 100);
    setTimeout(() => osc('sine', 784, 0.4, 0.3), 200);
  },
  /** UI 点击 */
  click(): void { osc('sine', 1000, 0.05, 0.1); },

  setEnabled(v: boolean): void { enabled = v; if (!v) BGM.stop(); },
  isEnabled(): boolean { return enabled; },
  setVolume(v: number): void { if (masterGain) masterGain.gain.value = Math.max(0, Math.min(1, v)); },
};

/* ── 程序生成 BGM：低音持续垫 + 缓慢变换的和弦（无外部文件） ── */

let bgmGain: GainNode | null = null;
let bgmTimer: number | null = null;
let bgmDrones: OscillatorNode[] = [];
let bgmOn = false;

export const BGM = {
  /** 开始环境音乐（幂等，需在用户手势后调用） */
  start(): void {
    if (bgmOn || !enabled) return;
    const c = ensureCtx();
    bgmOn = true;
    bgmGain = c.createGain();
    bgmGain.gain.setValueAtTime(0.0001, c.currentTime);
    bgmGain.gain.linearRampToValueAtTime(0.1, c.currentTime + 2.5);
    bgmGain.connect(masterGain!);
    // 低音持续垫（两个微失谐三角波 + 一个五度音）
    for (const f of [55, 55.6, 82.4]) {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.value = 0.4;
      o.connect(g); g.connect(bgmGain);
      o.start();
      bgmDrones.push(o);
    }
    // 缓慢和弦垫（小调色彩，每 6 秒换一个）
    const chords = [
      [220.0, 261.6, 329.6],
      [174.6, 220.0, 261.6],
      [196.0, 246.9, 293.7],
      [164.8, 196.0, 246.9],
    ];
    let ci = 0;
    const playPad = () => {
      if (!bgmOn || !bgmGain) return;
      const now = c.currentTime;
      for (const f of chords[ci % chords.length]) {
        const o = c.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.16, now + 1.8);
        g.gain.linearRampToValueAtTime(0.0001, now + 6.5);
        o.connect(g); g.connect(bgmGain);
        o.start(now); o.stop(now + 7);
      }
      ci++;
    };
    playPad();
    bgmTimer = window.setInterval(playPad, 6000);
  },
  /** 停止环境音乐 */
  stop(): void {
    if (!bgmOn) return;
    bgmOn = false;
    if (bgmTimer !== null) { window.clearInterval(bgmTimer); bgmTimer = null; }
    for (const o of bgmDrones) { try { o.stop(); } catch { /* 已停止 */ } }
    bgmDrones = [];
    if (bgmGain) {
      const g = bgmGain;
      g.gain.linearRampToValueAtTime(0.0001, ensureCtx().currentTime + 0.4);
      window.setTimeout(() => { try { g.disconnect(); } catch { /* 已断开 */ } }, 500);
      bgmGain = null;
    }
  },
  isPlaying(): boolean { return bgmOn; },
};
