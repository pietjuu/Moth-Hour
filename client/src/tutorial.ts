import type { Simulation } from './sim/simulation';

/*
 * Night 1's hints. A short list of steps, each shown once it is relevant and
 * dropped once the player has done what it suggests (or has had time to read
 * it). Steps the player already did on their own are skipped without being
 * shown. Pure logic on top of the simulation, so it is unit tested.
 */

export type HintTarget =
  | { readonly kind: 'card'; readonly id: string }
  | { readonly kind: 'slot'; readonly col: number }
  | { readonly kind: 'pages' };

export interface Hint {
  readonly id: string;
  readonly text: string;
  readonly target: HintTarget | null;
}

interface StepState {
  /** Seconds the hint has been on screen. */
  readonly shownFor: number;
  /** Defender types the player has placed at least once. */
  readonly placed: ReadonlySet<string>;
}

interface Step {
  readonly id: string;
  readonly text: string;
  readonly ready: (sim: Simulation, state: StepState) => boolean;
  readonly done: (sim: Simulation, state: StepState) => boolean;
  readonly target: (sim: Simulation) => HintTarget | null;
}

/** Column of the next pest to appear, or of the first one on the board. */
function threatColumn(sim: Simulation): number | null {
  const next = sim.upcomingSpawns(6)[0];
  if (next !== undefined) {
    return next.col;
  }
  return sim.pests[0]?.col ?? null;
}

export const NIGHT_ONE_HINTS: readonly Step[] = [
  {
    id: 'inkwell',
    text: 'Pests are after the books! Start with an Inkwell: it brews 25 Ink every 10 seconds.',
    ready: () => true,
    done: (_sim, s) => s.placed.has('inkwell'),
    target: () => ({ kind: 'card', id: 'inkwell' }),
  },
  {
    id: 'slinger',
    text: 'Ink pays for defenders. A Band Slinger fires rubber bands straight up its own aisle.',
    ready: () => true,
    done: (_sim, s) => s.placed.has('slinger'),
    target: () => ({ kind: 'card', id: 'slinger' }),
  },
  {
    id: 'incoming',
    text: 'A glowing slot means a pest is about to crawl out. Guard that aisle with a Slinger.',
    ready: (sim) => threatColumn(sim) !== null,
    done: (sim, s) => s.shownFor >= 7 || sim.stats.pestsDefeated > 0,
    target: (sim) => {
      const col = threatColumn(sim);
      return col === null ? null : { kind: 'slot', col };
    },
  },
  {
    id: 'lamp',
    text: "It's dark in here: pests in the dark take half damage. A Desk Lamp lights the cells around it.",
    ready: (sim) => sim.stats.pestsDefeated > 0 || sim.seconds >= 70,
    done: (_sim, s) => s.placed.has('lamp') || s.shownFor >= 18,
    target: () => ({ kind: 'card', id: 'lamp' }),
  },
  {
    id: 'bookend',
    text: 'Bookends are cheap and tough. Pests stop to chew them while your Slingers keep firing.',
    ready: () => true,
    done: (_sim, s) => s.placed.has('bookend') || s.shownFor >= 18,
    target: () => ({ kind: 'card', id: 'bookend' }),
  },
  {
    id: 'pages',
    text: 'Each pest that reaches the desk eats a Page. Lose all five and the night is lost.',
    ready: (sim) => sim.stats.pagesEaten > 0 || sim.waves.waveNumber >= 3 || sim.pests.some((pest) => pest.y >= sim.rows - 3),
    done: (_sim, s) => s.shownFor >= 8,
    target: () => ({ kind: 'pages' }),
  },
  {
    id: 'remove',
    text: 'Tip: Remove (R) takes a defender back and refunds half of its Ink.',
    ready: () => true,
    done: (_sim, s) => s.shownFor >= 8,
    target: () => ({ kind: 'card', id: 'remove' }),
  },
];

export class Tutorial {
  readonly #steps: readonly Step[];
  readonly #placed = new Set<string>();
  #index = 0;
  /** Tick the current hint appeared, or null while it waits to become relevant. */
  #shownAt: number | null = null;

  constructor(steps: readonly Step[] = NIGHT_ONE_HINTS) {
    this.#steps = steps;
  }

  get finished(): boolean {
    return this.#index >= this.#steps.length;
  }

  /** The hint to show now, or null. Call it every frame (or tick); it never changes the simulation. */
  update(sim: Simulation): Hint | null {
    for (const defender of sim.defenders) {
      this.#placed.add(defender.def.id);
    }
    if (sim.status !== 'running') {
      return null;
    }
    while (this.#index < this.#steps.length) {
      const step = this.#steps[this.#index];
      if (step === undefined) {
        break;
      }
      if (this.#shownAt === null) {
        const before: StepState = { shownFor: 0, placed: this.#placed };
        if (step.done(sim, before)) {
          this.#index++;
          continue;
        }
        if (!step.ready(sim, before)) {
          return null;
        }
        this.#shownAt = sim.tick;
      }
      const state: StepState = { shownFor: (sim.tick - this.#shownAt) / sim.tps, placed: this.#placed };
      if (step.done(sim, state)) {
        this.#index++;
        this.#shownAt = null;
        continue;
      }
      return { id: step.id, text: step.text, target: step.target(sim) };
    }
    return null;
  }
}
