import * as Phaser from 'phaser';
import type { Hint } from '../tutorial';
import { DEPTH } from './BoardView';
import { COLORS, CSS_COLORS, FONT_SANS, GAME_WIDTH } from './layout';

/** Where a hint's arrow points, and whether the arrow points down at it (from above) or up at it (from below). */
export interface HintPoint {
  readonly x: number;
  readonly y: number;
  readonly pointDown: boolean;
}

const MAX_WIDTH = 560;
const FADE_MS = 260;
/** Opacity while the player aims at a cell under the panel, so it never hides where they place. */
const DIMMED_ALPHA = 0.18;

/** A tutorial hint over the board, with a bobbing arrow at whatever it talks about. */
export class HintPanel {
  readonly #container: Phaser.GameObjects.Container;
  readonly #plate: Phaser.GameObjects.Graphics;
  readonly #text: Phaser.GameObjects.Text;
  readonly #arrow: Phaser.GameObjects.Graphics;
  #shownId: string | null = null;
  #shownAt = 0;
  #height = 0;
  #alpha = 0;

  constructor(scene: Phaser.Scene, y: number) {
    this.#plate = scene.add.graphics();
    this.#text = scene.add
      .text(0, 0, '', { fontFamily: FONT_SANS, fontSize: '19px', color: CSS_COLORS.paper, align: 'center', wordWrap: { width: MAX_WIDTH - 44 }, lineSpacing: 4 })
      .setOrigin(0.5);
    this.#container = scene.add.container(GAME_WIDTH / 2, y, [this.#plate, this.#text]).setDepth(DEPTH.effects + 6).setVisible(false);
    this.#arrow = scene.add.graphics().setDepth(DEPTH.effects + 6);
  }

  /** True while a hint is up and its panel covers part of the band from `top` to `bottom`. */
  overlaps(top: number, bottom: number): boolean {
    if (this.#shownId === null) {
      return false;
    }
    const y = this.#container.y;
    return top < y + this.#height / 2 && bottom > y - this.#height / 2;
  }

  /**
   * Shows `hint` (or hides the panel for null) with an arrow at `point`.
   * `dimmed` fades the panel right down while the player works underneath it.
   */
  update(hint: Hint | null, point: HintPoint | null, time: number, dimmed = false): void {
    if (hint === null) {
      this.#shownId = null;
      this.#alpha = 0;
      this.#container.setVisible(false);
      this.#arrow.clear();
      return;
    }
    if (hint.id !== this.#shownId) {
      this.#shownId = hint.id;
      this.#shownAt = time;
      this.#text.setText(hint.text);
      const width = Math.min(MAX_WIDTH, this.#text.width + 44);
      const height = this.#text.height + 28;
      this.#height = height;
      this.#plate.clear();
      this.#plate.fillStyle(COLORS.night, 0.88);
      this.#plate.fillRoundedRect(-width / 2, -height / 2, width, height, 14);
      this.#plate.lineStyle(2, COLORS.amber, 0.9);
      this.#plate.strokeRoundedRect(-width / 2, -height / 2, width, height, 14);
    }
    const fade = Math.min(1, (time - this.#shownAt) / FADE_MS);
    // Ease toward the dimmed or full opacity rather than snapping between them.
    const target = dimmed ? DIMMED_ALPHA : 1;
    this.#alpha += (target - this.#alpha) * 0.25;
    this.#container.setVisible(true).setAlpha(fade * this.#alpha);

    const g = this.#arrow;
    g.clear();
    if (point === null) {
      return;
    }
    const bob = Math.abs(Math.sin(time / 220)) * 10;
    const size = 16;
    g.fillStyle(COLORS.amber, fade);
    g.lineStyle(3, COLORS.night, fade);
    if (point.pointDown) {
      const tip = point.y - 4 - bob;
      g.fillTriangle(point.x, tip, point.x - size, tip - size * 1.5, point.x + size, tip - size * 1.5);
      g.strokeTriangle(point.x, tip, point.x - size, tip - size * 1.5, point.x + size, tip - size * 1.5);
    } else {
      const tip = point.y + 4 + bob;
      g.fillTriangle(point.x, tip, point.x - size, tip + size * 1.5, point.x + size, tip + size * 1.5);
      g.strokeTriangle(point.x, tip, point.x - size, tip + size * 1.5, point.x + size, tip + size * 1.5);
    }
  }
}
