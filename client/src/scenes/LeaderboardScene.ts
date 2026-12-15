import * as Phaser from 'phaser';
import { formatScore } from '../format';
import { fetchScores, isApiHealthy, type LeaderboardEntry } from '../net/api';
import { isEndlessUnlocked, progressStore } from '../progress';
import { GAME_DATA } from '../sim/data';
import { COLORS, CSS_COLORS, FONT_SANS, FONT_SERIF, GAME_HEIGHT, GAME_WIDTH } from '../ui/layout';
import { Button, MenuNav } from '../ui/widgets';
import type { GameSceneData } from './GameScene';

export interface LeaderboardSceneData {
  /** Entry to highlight: the score the player just posted. */
  readonly highlightId?: number;
}

const TABLE_TOP = 178;
const ROW_HEIGHT = 31;
const COLUMN = { rank: 132, name: 156, wave: 500, score: 620 } as const;

/** The endless leaderboard: the top 20 from the API, or a friendly note when it is offline. */
export class LeaderboardScene extends Phaser.Scene {
  #highlightId: number | null = null;
  #content: Phaser.GameObjects.Container | null = null;
  #retry: Button | null = null;
  #loading = false;

  constructor() {
    super('Leaderboard');
  }

  init(data: LeaderboardSceneData | undefined): void {
    this.#highlightId = data?.highlightId ?? null;
    this.#content = null;
    this.#loading = false;
  }

  create(): void {
    this.cameras.main.setBackgroundColor(COLORS.navy);
    this.add.text(GAME_WIDTH / 2, 62, 'Leaderboard', { fontFamily: FONT_SERIF, fontSize: '44px', color: CSS_COLORS.cream, fontStyle: 'bold' }).setOrigin(0.5);
    this.add
      .text(GAME_WIDTH / 2, 110, 'Endless night · the best 20 runs', { fontFamily: FONT_SERIF, fontSize: '19px', color: CSS_COLORS.amberLight, fontStyle: 'italic' })
      .setOrigin(0.5);
    const back = new Button(this, { x: 78, y: 62, width: 112, height: 52, label: '‹ Back', tone: 'secondary', fontSize: 20, onClick: () => this.scene.start('Title') });

    const progress = progressStore().value;
    const endlessOpen = isEndlessUnlocked(progress, GAME_DATA.endless.unlockAfterNight);
    const play = new Button(this, {
      x: GAME_WIDTH / 2,
      y: GAME_HEIGHT - 52,
      width: 300,
      height: 58,
      label: endlessOpen ? 'Play endless night' : `Endless: win night ${GAME_DATA.endless.unlockAfterNight}`,
      fontSize: endlessOpen ? 24 : 20,
      enabled: endlessOpen,
      onClick: () => {
        const data: GameSceneData = { mode: 'endless' };
        this.scene.start('Game', data);
      },
    });
    this.#retry = new Button(this, { x: GAME_WIDTH / 2, y: 500, width: 220, height: 56, label: 'Try again', tone: 'secondary', onClick: () => this.#load() });
    this.#retry.container.setVisible(false);
    this.#retry.setEnabled(false);
    new MenuNav(this, [back, this.#retry, play], { defaultIndex: endlessOpen ? 2 : 0, onBack: () => this.scene.start('Title') });

    if (progress.endless.runs > 0) {
      this.add
        .text(GAME_WIDTH / 2, GAME_HEIGHT - 104, `Your best on this device: ${formatScore(progress.endless.bestScore)} points, wave ${progress.endless.bestWave}`, {
          fontFamily: FONT_SANS,
          fontSize: '17px',
          color: CSS_COLORS.muted,
        })
        .setOrigin(0.5);
    }
    this.#load();
  }

  #load(): void {
    if (this.#loading) {
      return;
    }
    this.#loading = true;
    this.#retry?.container.setVisible(false);
    this.#retry?.setEnabled(false);
    this.#show([this.#note('Fetching the scores…', CSS_COLORS.muted)]);
    // Asking for health first means a stopped API shows up as "offline" without a failed request.
    isApiHealthy()
      .then((healthy) => (healthy ? fetchScores() : Promise.reject(new Error('offline'))))
      .then(
      (scores) => {
        this.#loading = false;
        if (this.sys.isActive()) {
          this.#showTable(scores);
        }
      },
      () => {
        this.#loading = false;
        if (this.sys.isActive()) {
          this.#show([
            this.#note('The leaderboard is offline right now.', CSS_COLORS.paper, 370),
            this.#note('Everything else works, and your best run is saved on this device.', CSS_COLORS.muted, 420),
          ]);
          this.#retry?.container.setVisible(true);
          this.#retry?.setEnabled(true);
        }
      },
    );
  }

  #note(text: string, color: string, y = 400): Phaser.GameObjects.Text {
    return this.add
      .text(GAME_WIDTH / 2, y, text, { fontFamily: FONT_SANS, fontSize: '20px', color, align: 'center', wordWrap: { width: 560 } })
      .setOrigin(0.5);
  }

  #show(items: Phaser.GameObjects.GameObject[]): void {
    this.#content?.destroy();
    this.#content = this.add.container(0, 0, items);
  }

  #showTable(scores: readonly LeaderboardEntry[]): void {
    if (scores.length === 0) {
      this.#show([
        this.#note('No scores yet.', CSS_COLORS.paper, 380),
        this.#note('Play an endless night and yours will be the first.', CSS_COLORS.muted, 414),
      ]);
      return;
    }
    const items: Phaser.GameObjects.GameObject[] = [];
    const header = { fontFamily: FONT_SANS, fontSize: '14px', color: CSS_COLORS.muted, fontStyle: 'bold' };
    items.push(
      this.add.text(COLUMN.rank, TABLE_TOP - 26, '#', header).setOrigin(1, 0.5),
      this.add.text(COLUMN.name, TABLE_TOP - 26, 'NAME', header).setOrigin(0, 0.5),
      this.add.text(COLUMN.wave, TABLE_TOP - 26, 'WAVE', header).setOrigin(1, 0.5),
      this.add.text(COLUMN.score, TABLE_TOP - 26, 'SCORE', header).setOrigin(1, 0.5),
    );
    const stripes = this.add.graphics();
    items.push(stripes);
    scores.forEach((entry, i) => {
      const y = TABLE_TOP + i * ROW_HEIGHT + ROW_HEIGHT / 2;
      const mine = entry.id === this.#highlightId;
      if (mine) {
        stripes.fillStyle(COLORS.amber, 0.22);
        stripes.fillRoundedRect(COLUMN.rank - 44, y - ROW_HEIGHT / 2 + 1, COLUMN.score - COLUMN.rank + 64, ROW_HEIGHT - 2, 8);
        stripes.lineStyle(2, COLORS.amber, 0.9);
        stripes.strokeRoundedRect(COLUMN.rank - 44, y - ROW_HEIGHT / 2 + 1, COLUMN.score - COLUMN.rank + 64, ROW_HEIGHT - 2, 8);
      } else if (i % 2 === 0) {
        stripes.fillStyle(COLORS.navyMid, 0.8);
        stripes.fillRect(COLUMN.rank - 44, y - ROW_HEIGHT / 2 + 1, COLUMN.score - COLUMN.rank + 64, ROW_HEIGHT - 2);
      }
      const color = mine ? CSS_COLORS.amberLight : i < 3 ? CSS_COLORS.cream : CSS_COLORS.paper;
      const style = { fontFamily: FONT_SANS, fontSize: '19px', color, fontStyle: mine || i < 3 ? 'bold' : 'normal' };
      items.push(
        this.add.text(COLUMN.rank, y, String(entry.rank), style).setOrigin(1, 0.5),
        this.add.text(COLUMN.name, y, entry.name, style).setOrigin(0, 0.5),
        this.add.text(COLUMN.wave, y, String(entry.wave), style).setOrigin(1, 0.5),
        this.add.text(COLUMN.score, y, formatScore(entry.score), style).setOrigin(1, 0.5),
      );
    });
    if (this.#highlightId !== null && !scores.some((entry) => entry.id === this.#highlightId)) {
      items.push(this.#note('Your run is saved, just outside the top 20. Keep going!', CSS_COLORS.amberLight, TABLE_TOP + scores.length * ROW_HEIGHT + 22));
    }
    this.#show(items);
  }
}
