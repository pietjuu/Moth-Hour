import * as Phaser from 'phaser';
import { summarize, type BenchFrame } from '../bench';
import { CSS_COLORS, HUD_HEIGHT } from './layout';

/*
 * The benchmark's readout: frames per second, and how long each frame's own
 * work takes (simulation, drawing and sound), measured from the start of the
 * game's step to the end of its render. The same numbers are written to the
 * page as data-bench on the game's container, so a script can read them.
 */

/** Seconds of frames the figures cover. */
const WINDOW_MS = 2000;
/** How often the readout changes. */
const REFRESH_MS = 500;

export class BenchMeter {
  readonly #game: Phaser.Game;
  readonly #text: Phaser.GameObjects.Text;
  readonly #frames: BenchFrame[] = [];
  #stepStart = 0;
  #lastFrame = 0;
  #lastRefresh = 0;
  #pests = 0;

  constructor(scene: Phaser.Scene) {
    this.#game = scene.game;
    this.#text = scene.add
      .text(8, HUD_HEIGHT + 6, 'Measuring…', {
        fontFamily: 'ui-monospace, Menlo, Consolas, monospace',
        fontSize: '15px',
        color: CSS_COLORS.amberLight,
        backgroundColor: '#060a16cc',
        padding: { x: 8, y: 5 },
      })
      .setDepth(10_000);
    const onPreStep = (): void => {
      this.#stepStart = performance.now();
    };
    const onPostRender = (): void => this.#record(performance.now());
    this.#game.events.on(Phaser.Core.Events.PRE_STEP, onPreStep);
    this.#game.events.on(Phaser.Core.Events.POST_RENDER, onPostRender);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.#game.events.off(Phaser.Core.Events.PRE_STEP, onPreStep);
      this.#game.events.off(Phaser.Core.Events.POST_RENDER, onPostRender);
    });
  }

  /** The number of pests on the board, shown with the frame figures. */
  setPests(pests: number): void {
    this.#pests = pests;
  }

  #record(now: number): void {
    if (this.#stepStart === 0) {
      return;
    }
    const interval = this.#lastFrame === 0 ? 0 : now - this.#lastFrame;
    this.#lastFrame = now;
    if (interval > 0) {
      this.#frames.push({ at: now, interval, work: now - this.#stepStart });
    }
    while (this.#frames.length > 0 && (this.#frames[0]?.at ?? now) < now - WINDOW_MS) {
      this.#frames.shift();
    }
    if (now - this.#lastRefresh < REFRESH_MS) {
      return;
    }
    this.#lastRefresh = now;
    const stats = summarize(this.#frames, this.#pests);
    this.#text.setText(
      `${stats.pests} pests · ${stats.fps.toFixed(1)} fps · work ${stats.workMs.toFixed(1)} ms (95%: ${stats.workP95Ms.toFixed(1)}) · worst gap ${stats.worstFrameMs.toFixed(0)} ms`,
    );
    const container = this.#game.canvas.parentElement;
    if (container !== null) {
      container.dataset['bench'] = JSON.stringify(stats);
    }
  }
}
