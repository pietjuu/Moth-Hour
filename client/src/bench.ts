import type { Simulation } from './sim/simulation';
import type { GameData } from './sim/types';

/*
 * The benchmark board, for checking that the game keeps 60 frames a second on
 * small computers: open the game with ?bench in the address. It is a sandbox
 * with one of every defender and no cooldowns, and a crowd that is topped
 * back up to BENCH_PESTS as pests fall. Ink and Pages are refilled, so the
 * run never ends.
 */

export const BENCH_PESTS = 60;

/** Pests sent in turn. The boss is left out: the point is a crowd. */
const BENCH_MIX = ['bookmite', 'silverfish', 'moth', 'leech', 'bookmite', 'golem'] as const;

/** Every defender type, rebuilt whenever one is chewed away. */
export const BENCH_LAYOUT: readonly (readonly [id: string, col: number, row: number])[] = [
  ['bookend', 0, 3],
  ['bookend', 5, 3],
  ['stapler', 1, 4],
  ['stapler', 4, 4],
  ['fan', 2, 4],
  ['lamp', 3, 4],
  ['slinger', 0, 6],
  ['slinger', 1, 6],
  ['slinger', 2, 6],
  ['slinger', 3, 6],
  ['slinger', 4, 6],
  ['slinger', 5, 6],
  ['inkwell', 0, 7],
  ['lamp', 1, 7],
  ['inkwell', 2, 7],
  ['inkwell', 3, 7],
  ['lamp', 4, 7],
  ['inkwell', 5, 7],
];

/** Plenty, so rebuilding is never refused. */
const BENCH_INK = 99_999;
/** How far apart, in cells, pests that arrive together are spaced above the board. */
const ARRIVAL_SPACING = 0.45;

/** The game's data with every placement cooldown removed. */
export function benchData(data: GameData): GameData {
  const defenders = data.defenders.map((def) => ({ ...def, cooldown: 0 }));
  return { ...data, defenders, defenderById: new Map(defenders.map((def) => [def.id, def])) };
}

export class BenchCrowd {
  #sent = 0;

  /** Pests sent so far, including the first crowd. */
  get sent(): number {
    return this.#sent;
  }

  /** Builds the defence and spreads the first crowd over the top half of the board. */
  setUp(sim: Simulation): void {
    this.#refill(sim);
    this.#rebuild(sim);
    for (let i = 0; i < BENCH_PESTS; i++) {
      // Ten rows of six, from just above the board down to its middle.
      this.#send(sim, i % sim.cols, -0.5 + Math.floor(i / sim.cols) * 0.35);
    }
  }

  /** Call once per frame: refills Ink and Pages, rebuilds the defence and replaces fallen pests. */
  keepBusy(sim: Simulation): void {
    this.#refill(sim);
    this.#rebuild(sim);
    const missing = BENCH_PESTS - sim.pests.reduce((alive, pest) => (pest.gone ? alive : alive + 1), 0);
    const spawnY = sim.data.balance.pest.spawnY;
    for (let i = 0; i < missing; i++) {
      this.#send(sim, this.#sent % sim.cols, spawnY - i * ARRIVAL_SPACING);
    }
  }

  #refill(sim: Simulation): void {
    sim.ink = BENCH_INK;
    sim.pages = sim.data.balance.pages;
  }

  #rebuild(sim: Simulation): void {
    for (const [id, col, row] of BENCH_LAYOUT) {
      if (sim.defenderAt(col, row) === null) {
        sim.place(id, col, row);
      }
    }
  }

  #send(sim: Simulation, col: number, y: number): void {
    const id = BENCH_MIX[this.#sent % BENCH_MIX.length] ?? 'bookmite';
    sim.spawnPest(id, col, y);
    this.#sent++;
  }
}

// ---------------------------------------------------------------- figures

export interface BenchStats {
  readonly fps: number;
  /** Mean ms of work per frame. */
  readonly workMs: number;
  /** The 95th percentile of the work per frame. */
  readonly workP95Ms: number;
  /** The longest gap between two frames. */
  readonly worstFrameMs: number;
  readonly pests: number;
  readonly frames: number;
}

export interface BenchFrame {
  /** When the frame finished, in ms. */
  readonly at: number;
  /** Ms since the frame before. */
  readonly interval: number;
  /** Ms spent stepping and drawing it. */
  readonly work: number;
}

/** Figures for a window of frames. */
export function summarize(frames: readonly BenchFrame[], pests: number): BenchStats {
  if (frames.length === 0) {
    return { fps: 0, workMs: 0, workP95Ms: 0, worstFrameMs: 0, pests, frames: 0 };
  }
  const span = frames.reduce((sum, frame) => sum + frame.interval, 0);
  const work = frames.map((frame) => frame.work).sort((a, b) => a - b);
  const p95 = work[Math.min(work.length - 1, Math.floor(work.length * 0.95))] ?? 0;
  const round = (value: number): number => Math.round(value * 10) / 10;
  return {
    fps: span > 0 ? round((frames.length * 1000) / span) : 0,
    workMs: round(work.reduce((sum, value) => sum + value, 0) / work.length),
    workP95Ms: round(p95),
    worstFrameMs: round(Math.max(...frames.map((frame) => frame.interval))),
    pests,
    frames: frames.length,
  };
}
