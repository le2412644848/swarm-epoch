import Phaser from 'phaser';
import { MenuScene } from './scenes/MenuScene';
import { ColonyScene } from './scenes/ColonyScene';
import { ExploreScene } from './scenes/ExploreScene';
import { StrategyScene } from './scenes/StrategyScene';
import { loadMods } from './ModLoader';

async function boot(): Promise<void> {
  // 先加载 MOD（数据驱动），再创建游戏
  await loadMods();
  try {
    const game = new Phaser.Game({
      type: Phaser.CANVAS,
      parent: 'game-container',
      width: window.innerWidth,
      height: window.innerHeight,
      backgroundColor: '#241a12',
      pixelArt: true,
      scale: {
        mode: Phaser.Scale.RESIZE,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      scene: [MenuScene, ColonyScene, ExploreScene, StrategyScene],
    });

    // 调试句柄：便于在控制台检查/快进游戏状态
    (window as any).__game = game;

    window.addEventListener('resize', () => {
      game.scale.resize(window.innerWidth, window.innerHeight);
    });

    // 把渲染器类型写到 DOM 调试面板
    game.events.once('ready', () => {
      const d = document.getElementById('dbg');
      if (d) d.dataset.renderer = game.renderer ? String(game.renderer.type) : '?';
    });
  } catch (e) {
    console.error('[SwarmEpoch] Game creation failed:', e);
    const d = document.getElementById('err');
    if (d) { d.style.display = 'block'; d.textContent = 'Game creation failed: ' + e; }
  }
}

boot();
