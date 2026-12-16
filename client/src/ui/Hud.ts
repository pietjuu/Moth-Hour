import * as Phaser from 'phaser';
import { formatScore } from '../format';
import type { Simulation } from '../sim/simulation';
import type { Pest } from '../sim/types';
import { DEPTH } from './BoardView';
import { COLORS, CSS_COLORS, DESK_HEIGHT, FONT_SANS, FONT_SERIF, GAME_WIDTH, HUD_HEIGHT, type BoardGeometry } from './layout';

/*
 * The top bar (Ink, wave progress, a boss health bar, pause and sound
 * buttons) and the Pages left on the reading desk.
 */
export interface HudOptions {
  readonly title: string;
  readonly onPause: () => void;
  readonly onToggleSound: () => void;
  readonly muted: boolean;
  /** Show the running score (endless mode). */
  readonly showScore?: boolean;
}

const BOSS_BAR_WIDTH = 220;
/** Centre of the endless score, between the Ink counter and the wave title. */
const SCORE_X = 204;


export class Hud {
  readonly inkIcon: Phaser.GameObjects.Image;
  readonly #scene: Phaser.Scene;
  readonly #ink: Phaser.GameObjects.Text;
  readonly #title: Phaser.GameObjects.Text;
  readonly #titleText: string;
  readonly #bossBar: Phaser.GameObjects.Graphics;
  readonly #wave: Phaser.GameObjects.Text;
  readonly #next: Phaser.GameObjects.Text;
  readonly #sound: Phaser.GameObjects.Image;
  readonly #pages: Phaser.GameObjects.Image[] = [];
  readonly #score: Phaser.GameObjects.Text | null = null;
  #shownInk = -1;
  #shownScore = -1;
  #shownWave = '';
  #shownNext = '';
  #shownPages = -1;
  #shownBoss: Pest | null = null;
  #shownBossHp = -1;

  constructor(scene: Phaser.Scene, sim: Simulation, geometry: BoardGeometry, options: HudOptions) {
    this.#scene = scene;
    this.#titleText = options.title;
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

    this.#title = scene.add
      .text(GAME_WIDTH / 2, 14, options.title, { fontFamily: FONT_SERIF, fontSize: '16px', color: CSS_COLORS.muted, fontStyle: 'italic' })
      .setOrigin(0.5)
      .setDepth(DEPTH.hud);
    this.#bossBar = scene.add.graphics().setDepth(DEPTH.hud);
    this.#wave = scene.add
      .text(GAME_WIDTH / 2, 41, '', { fontFamily: FONT_SANS, fontSize: '22px', color: CSS_COLORS.cream, fontStyle: 'bold' })
      .setOrigin(0.5)
      .setDepth(DEPTH.hud);
    this.#next = scene.add
      .text(GAME_WIDTH / 2 + 150, 41, '', { fontFamily: FONT_SANS, fontSize: '15px', color: CSS_COLORS.amberLight })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud);

    if (options.showScore === true) {
      scene.add
        .text(SCORE_X, 15, 'SCORE', { fontFamily: FONT_SANS, fontSize: '12px', color: CSS_COLORS.muted, fontStyle: 'bold' })
        .setOrigin(0.5)
        .setLetterSpacing(2)
        .setDepth(DEPTH.hud);
      this.#score = scene.add
        .text(SCORE_X, 39, '0', { fontFamily: FONT_SANS, fontSize: '24px', color: CSS_COLORS.amberLight, fontStyle: 'bold' })
        .setOrigin(0.5)
        .setDepth(DEPTH.hud);
    }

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

  /** A quick pulse of the Ink counter: amber when Ink comes in, red when a leech takes it. */
  flashInk(gain: boolean): void {
    const ink = this.#ink;
    this.#scene.tweens.killTweensOf(ink);
    ink.setColor(gain ? CSS_COLORS.amberLight : CSS_COLORS.danger).setScale(gain ? 1.15 : 0.9);
    this.#scene.tweens.add({
      targets: ink,
      scale: 1,
      duration: 280,
      ease: 'Quad.Out',
      onComplete: () => {
        ink.setColor(CSS_COLORS.paper);
      },
    });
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
    if (this.#score !== null && sim.score !== this.#shownScore) {
      this.#shownScore = sim.score;
      this.#score.setText(formatScore(sim.score));
    }
    const waves = sim.waves;
    const total = waves.total;
    let wave: string;
    if (sim.mode.kind === 'sandbox') {
      // The benchmark sends pests in by hand, so there is no wave to wait for.
      wave = `${sim.pests.length} pests`;
    } else if (waves.waveNumber === 0) {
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
    this.#updateBoss(sim);
    if (sim.pages !== this.#shownPages) {
      this.#shownPages = sim.pages;
      this.#pages.forEach((page, i) => page.setTexture(i < sim.pages ? 'icon-page' : 'icon-page-lost'));
    }
  }

  /** While a boss is on the board its name and health replace the night's title. */
  #updateBoss(sim: Simulation): void {
    let boss: Pest | null = null;
    for (const pest of sim.pests) {
      if (pest.def.boss === true && !pest.gone) {
        boss = pest;
        break;
      }
    }
    if (boss !== this.#shownBoss) {
      this.#shownBoss = boss;
      this.#shownBossHp = -1;
      if (boss === null) {
        this.#title.setText(this.#titleText).setColor(CSS_COLORS.muted).setFontStyle('italic');
        this.#bossBar.clear();
      } else {
        this.#title.setText(boss.def.name).setColor(CSS_COLORS.danger).setFontStyle('bold');
      }
    }
    if (boss === null || boss.hp === this.#shownBossHp) {
      return;
    }
    this.#shownBossHp = boss.hp;
    const g = this.#bossBar;
    const x = GAME_WIDTH / 2 - BOSS_BAR_WIDTH / 2;
    // Plain rectangles: graphics are redrawn every frame, and rounded corners cost far more.
    g.clear();
    g.fillStyle(0x02040b, 0.9);
    g.fillRect(x - 2, 23, BOSS_BAR_WIDTH + 4, 8);
    g.fillStyle(COLORS.danger, 1);
    g.fillRect(x, 24, Math.max(0, BOSS_BAR_WIDTH * Math.min(1, boss.hp / boss.maxHp)), 6);
  }
}
