import * as Phaser from 'phaser';
import { progressStore, withMuted } from '../progress';
import { COLORS, CSS_COLORS, FONT_SANS, FONT_SERIF, GAME_HEIGHT, GAME_WIDTH } from '../ui/layout';
import { isLetter, onKeyDown } from '../ui/keys';
import { Button, MenuNav } from '../ui/widgets';
import type { GameSceneData } from './GameScene';

export interface PauseSceneData {
  readonly game: GameSceneData;
  readonly title: string;
}

const CONTROLS: readonly (readonly [string, string])[] = [
  ['1 – 6', 'pick a defender card'],
  ['Click / tap', 'place it on the floor'],
  ['R, right-click', 'remove a defender (half refund)'],
  ['Arrows + Enter', 'place without a mouse'],
  ['Esc', 'cancel the selection'],
  ['P', 'pause and resume'],
  ['M', 'sound on or off'],
];

/** Drawn over the paused game: resume, restart, quit, sound, and the controls. */
export class PauseScene extends Phaser.Scene {
  constructor() {
    super('Pause');
  }

  create(data: PauseSceneData): void {
    this.add.rectangle(0, 0, GAME_WIDTH, GAME_HEIGHT, COLORS.night, 0.78).setOrigin(0, 0).setInteractive();
    const width = 560;
    const height = 760;
    const left = (GAME_WIDTH - width) / 2;
    const top = (GAME_HEIGHT - height) / 2;
    const panel = this.add.graphics();
    panel.fillStyle(COLORS.navyMid, 1);
    panel.fillRoundedRect(left, top, width, height, 18);
    panel.lineStyle(3, COLORS.amberDeep, 1);
    panel.strokeRoundedRect(left, top, width, height, 18);

    this.add.text(GAME_WIDTH / 2, top + 56, 'Paused', { fontFamily: FONT_SERIF, fontSize: '50px', color: CSS_COLORS.cream, fontStyle: 'bold' }).setOrigin(0.5);
    this.add.text(GAME_WIDTH / 2, top + 104, data.title, { fontFamily: FONT_SERIF, fontSize: '19px', color: CSS_COLORS.amberLight, fontStyle: 'italic' }).setOrigin(0.5);

    const quitTarget = data.game.mode === 'night' ? 'NightSelect' : 'Title';
    const buttons = [
      new Button(this, { x: GAME_WIDTH / 2, y: top + 176, width: 320, height: 62, label: 'Resume', onClick: () => this.#resume() }),
      new Button(this, {
        x: GAME_WIDTH / 2,
        y: top + 252,
        width: 320,
        height: 56,
        label: 'Restart',
        tone: 'secondary',
        onClick: () => this.scene.start('Game', data.game),
      }),
      new Button(this, {
        x: GAME_WIDTH / 2,
        y: top + 322,
        width: 320,
        height: 56,
        label: data.game.mode === 'night' ? 'Quit to nights' : 'Quit to title',
        tone: 'secondary',
        onClick: () => {
          this.scene.stop('Game');
          this.scene.start(quitTarget);
        },
      }),
    ];
    const sound = new Button(this, {
      x: GAME_WIDTH / 2,
      y: top + 392,
      width: 320,
      height: 56,
      label: progressStore().value.muted ? 'Sound: off' : 'Sound: on',
      tone: 'secondary',
      onClick: () => {
        const progress = progressStore().update((p) => withMuted(p, !p.muted));
        sound.setLabel(progress.muted ? 'Sound: off' : 'Sound: on');
      },
    });
    buttons.push(sound);
    new MenuNav(this, buttons, { onBack: () => this.#resume() });
    onKeyDown(this, (event) => {
      if (isLetter(event, 'p')) {
        this.#resume();
      } else if (isLetter(event, 'm')) {
        sound.activate();
      }
    });

    this.add.text(left + 40, top + 448, 'Controls', { fontFamily: FONT_SANS, fontSize: '18px', color: CSS_COLORS.muted, fontStyle: 'bold' });
    CONTROLS.forEach(([keys, action], i) => {
      const y = top + 482 + i * 36;
      this.add.text(left + 40, y, keys, { fontFamily: FONT_SANS, fontSize: '17px', color: CSS_COLORS.amberLight, fontStyle: 'bold' });
      this.add.text(left + 210, y, action, { fontFamily: FONT_SANS, fontSize: '17px', color: CSS_COLORS.paper });
    });
  }

  #resume(): void {
    this.scene.resume('Game');
    this.scene.stop();
  }
}
