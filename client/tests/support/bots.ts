import { Simulation, type SimOptions } from '../../src/sim/simulation';
import type { NightDef, Pest, PlaceResult } from '../../src/sim/types';

/*
 * Scripted players used to check that the nights are fair: a planner that
 * plays well must win every night, a hesitant newcomer must win night 1, and
 * doing nothing must lose.
 */

export interface Bot {
  readonly name: string;
  /** Ticks between decisions; a slow bot reacts like a hesitant player. */
  readonly thinkEvery: number;
  think(sim: Simulation): void;
}

export interface NightResult {
  readonly night: number;
  readonly status: Simulation['status'];
  readonly pages: number;
  readonly seconds: number;
  readonly defeated: number;
  readonly lost: number;
  readonly inkLeft: number;
  readonly inkEarned: number;
}

const MAX_SECONDS = 1200;

/** Plays a night to the end. `observe` sees the simulation before every tick. */
export function playNight(night: NightDef, bot: Bot, options: Partial<SimOptions> = {}, observe?: (sim: Simulation) => void): NightResult {
  const sim = new Simulation({ mode: { kind: 'night', night }, ...options });
  const limit = MAX_SECONDS * sim.tps;
  while (sim.status === 'running' && sim.tick < limit) {
    observe?.(sim);
    if (sim.tick % bot.thinkEvery === 0) {
      bot.think(sim);
    }
    sim.step();
    sim.drainEvents();
  }
  return {
    night: night.id,
    status: sim.status,
    pages: sim.pages,
    seconds: Math.round(sim.seconds),
    defeated: sim.stats.pestsDefeated,
    lost: sim.stats.defendersLost,
    inkLeft: sim.ink,
    inkEarned: sim.stats.inkEarned,
  };
}

// ------------------------------------------------------------ helpers

function onBoard(sim: Simulation): Pest[] {
  return sim.pests.filter((pest) => pest.y >= -0.5);
}

function hasAttacker(sim: Simulation, col: number): boolean {
  return sim.defenders.some((defender) => defender.col === col && (defender.def.shoot !== undefined || defender.def.melee !== undefined));
}

function count(sim: Simulation, id: string): number {
  return sim.defenders.filter((defender) => defender.def.id === id).length;
}

/** The lowest free cell of a column, at or above `fromRow`. */
function lowestFree(sim: Simulation, col: number, fromRow: number): number | null {
  for (let row = fromRow; row >= 0; row--) {
    if (sim.defenderAt(col, row) === null) {
      return row;
    }
  }
  return null;
}

type Slot = readonly [id: string, col: number, row: number];

/**
 * Works through a build list in order. A slot that is already filled is
 * skipped. A type that is cooling down keeps its cost set aside, and running
 * out of Ink stops the list, so the bot saves up for the most important slot
 * instead of spending on cheaper ones further down.
 */
function build(sim: Simulation, slots: readonly Slot[]): void {
  let reserved = 0;
  for (const [id, col, row] of slots) {
    if (sim.isLocked(id) || sim.defenderAt(col, row) !== null) {
      continue;
    }
    const cost = sim.data.defenderById.get(id)?.cost ?? 0;
    if (sim.ink - reserved < cost) {
      return;
    }
    const result: PlaceResult = sim.place(id, col, row);
    if (result === 'cooldown') {
      reserved += cost;
    } else if (result === 'no-ink') {
      return;
    }
  }
}

// ------------------------------------------------------------ bots

export const idleBot: Bot = {
  name: 'idle',
  thinkEvery: 60,
  think: () => undefined,
};

/**
 * A newcomer on night 1: reacts every two seconds, keeps a few Inkwells,
 * answers each pest with a Band Slinger in its aisle and lights one lamp.
 * Never uses Bookends.
 */
export const noviceBot: Bot = {
  name: 'novice',
  thinkEvery: 120,
  think(sim) {
    for (const pest of onBoard(sim)) {
      if (!hasAttacker(sim, pest.col)) {
        const row = lowestFree(sim, pest.col, 6);
        if (row !== null) {
          sim.place('slinger', pest.col, row);
        }
        return;
      }
    }
    if (count(sim, 'inkwell') < 3) {
      for (const col of [2, 3, 1]) {
        if (sim.defenderAt(col, 7) === null && sim.place('inkwell', col, 7) !== 'cooldown') {
          return;
        }
      }
    }
    if (count(sim, 'slinger') >= 2 && count(sim, 'lamp') === 0) {
      sim.place('lamp', 2, 4);
    }
  },
};

/** Front-line cells of the planner layout, by column, and the lamps behind them. */
const FRONT_ROW = [3, 2, 3, 3, 2, 3] as const;
const LAMPS: readonly Slot[] = [
  ['lamp', 1, 3],
  ['lamp', 4, 3],
];

/**
 * Fills the board with a sound layout, answering threats first. Lamps sit just
 * behind the front line so every cell where the front stops a pest is lit:
 * blockers at row 3 (row 2 in front of the lamps), Band Slingers behind.
 */
export const plannerBot: Bot = {
  name: 'planner',
  thinkEvery: 6,
  think(sim) {
    const front = sim.isLocked('stapler') ? 'bookend' : 'stapler';
    const threatened = new Set<number>();
    for (const pest of onBoard(sim)) {
      threatened.add(pest.col);
    }
    for (const spawn of sim.upcomingSpawns(4)) {
      threatened.add(spawn.col);
    }
    // Every aisle under threat gets a shooter, then a blocker in front of it.
    // An aisle carrying a lot of hit points (a golem, a crowd) gets a second shooter.
    for (const col of threatened) {
      const load = onBoard(sim)
        .filter((pest) => pest.col === col)
        .reduce((sum, pest) => sum + pest.hp, 0);
      const shooters = sim.defenders.filter((d) => d.col === col && d.def.shoot !== undefined).length;
      if (!hasAttacker(sim, col) || (load >= 300 && shooters < 2)) {
        const row = lowestFree(sim, col, 6);
        if (row !== null && row > (FRONT_ROW[col] ?? 3) && sim.place('slinger', col, row) === 'no-ink') {
          return;
        }
      }
    }
    for (const col of threatened) {
      const row = FRONT_ROW[col] ?? 3;
      if (sim.defenderAt(col, row) === null) {
        // A Bookend only gives a Leech longer to drink: answer it with a Stapler.
        const leech = onBoard(sim).some((pest) => pest.col === col && pest.def.inkSteal !== undefined);
        const id = front === 'stapler' && (leech || sim.ink >= 125) ? 'stapler' : 'bookend';
        if (sim.place(id, col, row) === 'no-ink') {
          return;
        }
      }
    }
    // A boss gets its aisle walled with Bookends and lit from both sides, so a
    // knocked-out lamp never leaves it in the dark.
    const bossCols = new Set<number>();
    for (const pest of sim.pests) {
      if (pest.def.boss) {
        bossCols.add(pest.col);
      }
    }
    for (const spawn of sim.upcomingSpawns(10)) {
      if (spawn.pest.boss) {
        bossCols.add(spawn.col);
      }
    }
    for (const col of bossCols) {
      const boss = sim.pests.find((pest) => pest.def.boss && pest.col === col);
      const reached = boss === undefined ? -1 : Math.floor(boss.y + 0.3 + 1e-6);
      const plan: Slot[] = [];
      for (const side of [col - 1, col + 1]) {
        if (side >= 0 && side < sim.cols) {
          plan.push(['lamp', side, 1]);
        }
      }
      for (let row = (FRONT_ROW[col] ?? 3) - 1; row > reached; row--) {
        plan.push(['bookend', col, row]);
      }
      build(sim, plan);
    }
    const slots: Slot[] = [
      ['inkwell', 2, 7],
      ['inkwell', 3, 7],
      ['inkwell', 1, 7],
      ['inkwell', 4, 7],
      ['slinger', 2, 6],
      ['slinger', 3, 6],
      ['inkwell', 0, 7],
      ['inkwell', 5, 7],
      ...LAMPS,
      ['slinger', 1, 6],
      ['slinger', 4, 6],
      ['slinger', 0, 6],
      ['slinger', 5, 6],
      ...[1, 4, 2, 3, 0, 5].map((col): Slot => [front, col, FRONT_ROW[col] ?? 3]),
      ['slinger', 1, 5],
      ['slinger', 4, 5],
      ['slinger', 2, 5],
      ['slinger', 3, 5],
      ['slinger', 0, 5],
      ['slinger', 5, 5],
      ['slinger', 2, 4],
      ['slinger', 3, 4],
      ['slinger', 1, 4],
      ['slinger', 4, 4],
      ['slinger', 0, 4],
      ['slinger', 5, 4],
    ];
    build(sim, slots);
  },
};
