import * as Phaser from 'phaser';
import type { Simulation } from '../sim/simulation';
import { DEPTH } from './BoardView';
import { COLORS, CSS_COLORS, DESK_HEIGHT, FONT_SANS, FONT_SERIF, GAME_WIDTH, HUD_HEIGHT, type BoardGeometry } from './layout';

/*
 * The top bar (Ink, wave progress, pause and sound buttons) and the Pages
 * left on the reading desk.
 */
export interface HudOptions {
  readonly title: string;
  readonly onPause: () => void;
  readonly onToggleSound: () => void;
  readonly muted: boolean;
}

export class Hud {
  readonly inkIcon: Phaser.GameObjects.Image;
  readonly #ink: Phaser.GameObjects.Text;
  readonly #wave: Phaser.GameObjects.Text;
  readonly #next: Phaser.GameObjects.Text;
  readonly #sound: Phaser.GameObjects.Image;
  readonly #pages: Phaser.GameObjects.Image[] = [];
  #shownInk = -1;
  #shownWave = '';
  #shownNext = '';
  #shownPages = -1;

  constructor(scene: Phaser.Scene, sim: Simulation, geometry: BoardGeometry, options: HudOptions) {
    const bar = scene.add.graphics().setDepth(DEPTH.hud);
    bar.fillStyle(COLORS.navy, 1);
    bar.fillRect(0, 0, GAME_WIDTH, HUD_HEIGHT);
    bar.fillStyle(COLORS.amberDeep, 0.8);
    bar.fillRect(0, HUD_HEIGHT - 3, GAME_WIDTH, 3);

    this.inkIcon = scene.add.image(30, HUD_HEIGHT / 2, 'icon-ink').setDepth(DEPTH.hud);
    this.#ink = scene.add
      .text(52, HUD_HEIGHT / 2, '', { fontFamily: FONT_SANS, fontSize: '32px', color: CSS_COLORS.paper, fontStyle: 'bold' })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud);

    scene.add
      .text(GAME_WIDTH / 2, 16, options.title, { fontFamily: FONT_SERIF, fontSize: '16px', color: CSS_COLORS.muted, fontStyle: 'italic' })
      .setOrigin(0.5)
      .setDepth(DEPTH.hud);
    this.#wave = scene.add
      .text(GAME_WIDTH / 2, 38, '', { fontFamily: FONT_SANS, fontSize: '22px', color: CSS_COLORS.cream, fontStyle: 'bold' })
      .setOrigin(0.5)
      .setDepth(DEPTH.hud);
    this.#next = scene.add
      .text(GAME_WIDTH / 2 + 150, 38, '', { fontFamily: FONT_SANS, fontSize: '15px', color: CSS_COLORS.amberLight })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud);

    this.#sound = scene.add
      .image(GAME_WIDTH - 86, HUD_HEIGHT / 2, options.muted ? 'icon-sound-off' : 'icon-sound-on')
      .setDepth(DEPTH.hud)
      .setInteractive({ useHandCursor: true });
    this.#sound.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      options.onToggleSound();
    });
    const pause = scene.add
      .image(GAME_WIDTH - 34, HUD_HEIGHT / 2, 'icon-pause')
      .setDepth(DEPTH.hud)
      .setInteractive({ useHandCursor: true });
    pause.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      options.onPause();
    });

    // Pages lie open on the reading desk.
    const deskMid = geometry.bottom + DESK_HEIGHT / 2;
    const spacing = 30;
    const total = sim.data.balance.pages;
    const startX = GAME_WIDTH / 2 - ((total - 1) * spacing) / 2;
    for (let i = 0; i < total; i++) {
      this.#pages.push(scene.add.image(startX + i * spacing, deskMid, 'icon-page').setDepth(DEPTH.hud));
    }
  }

  setMuted(muted: boolean): void {
    this.#sound.setTexture(muted ? 'icon-sound-off' : 'icon-sound-on');
  }

  /** Screen position of the page that would be eaten next. */
  nextPagePosition(pages: number): { x: number; y: number } {
    const page = this.#pages[Math.max(0, pages - 1)] ?? this.#pages[0];
    return { x: page?.x ?? GAME_WIDTH / 2, y: page?.y ?? 0 };
  }

  update(sim: Simulation): void {
    if (sim.ink !== this.#shownInk) {
      this.#shownInk = sim.ink;
      this.#ink.setText(String(sim.ink));
    }
    const waves = sim.waves;
    const total = waves.total;
    let wave: string;
    if (waves.waveNumber === 0) {
      wave = 'Get ready';
    } else if (total === null) {
      wave = `Wave ${waves.waveNumber}`;
    } else {
      wave = `Wave ${waves.waveNumber} of ${total}`;
    }
    if (wave !== this.#shownWave) {
      this.#shownWave = wave;
      this.#wave.setText(wave);
    }
    const seconds = sim.secondsToNextWave();
    const next = seconds === null || seconds <= 0 ? '' : `next in ${Math.ceil(seconds)}s`;
    if (next !== this.#shownNext) {
      this.#shownNext = next;
      this.#next.setText(next);
    }
    if (sim.pages !== this.#shownPages) {
      this.#shownPages = sim.pages;
      this.#pages.forEach((page, i) => page.setTexture(i < sim.pages ? 'icon-page' : 'icon-page-lost'));
    }
  }
}
