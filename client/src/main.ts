import * as Phaser from 'phaser';
import './style.css';
import { installSound, sfx } from './audio/sfx';
import { BootScene } from './scenes/BootScene';
import { GameScene } from './scenes/GameScene';
import { LeaderboardScene } from './scenes/LeaderboardScene';
import { NightSelectScene } from './scenes/NightSelectScene';
import { PauseScene } from './scenes/PauseScene';
import { ResultScene } from './scenes/ResultScene';
import { TitleScene } from './scenes/TitleScene';
import { COLORS, GAME_HEIGHT, GAME_WIDTH } from './ui/layout';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: GAME_WIDTH,
  height: GAME_HEIGHT,
  backgroundColor: COLORS.night,
  banner: false,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  render: {
    antialias: true,
    powerPreference: 'high-performance',
  },
  // The leaderboard name box is a real <input>, positioned and scaled with the canvas.
  dom: {
    createContainer: true,
  },
  // Sound comes from src/audio, which makes its own audio context on the first
  // click; Phaser's sound system (and its second context) is not needed.
  audio: {
    noAudio: true,
  },
  scene: [BootScene, TitleScene, NightSelectScene, GameScene, PauseScene, ResultScene, LeaderboardScene],
});

installSound();

// The dev server exposes the game and its sound engine for poking at them from
// the browser console; production builds leave this out.
if (import.meta.env.DEV) {
  Object.assign(window, { mothHour: game, mothHourSound: sfx() });
}

export default game;
