import balanceJson from '../../src/data/balance.json';
import defendersJson from '../../src/data/defenders.json';
import endlessJson from '../../src/data/endless.json';
import nightsJson from '../../src/data/nights.json';
import pestsJson from '../../src/data/pests.json';
import { buildGameData, GAME_DATA, type RawGameData } from '../../src/sim/data';
import { Simulation, type SimOptions } from '../../src/sim/simulation';
import type { Defender, GameData, NightDef, SimEvent, WaveDef } from '../../src/sim/types';

export const TPS = GAME_DATA.balance.ticksPerSecond;

/** Whole ticks in `seconds`. */
export function ticks(seconds: number): number {
  return Math.round(seconds * TPS);
}

export interface ShippedJson extends RawGameData {
  balance: typeof balanceJson;
  defenders: typeof defendersJson;
  pests: typeof pestsJson;
  nights: typeof nightsJson;
  endless: typeof endlessJson;
}

/** A copy of the shipped JSON files, safe to modify in a test. */
export function rawData(): ShippedJson {
  return structuredClone({
    balance: balanceJson,
    defenders: defendersJson,
    pests: pestsJson,
    nights: nightsJson,
    endless: endlessJson,
  });
}

export function dataWith(change: (raw: ShippedJson) => void): GameData {
  const raw = rawData();
  change(raw);
  return buildGameData(raw);
}

export function makeNight(waves: readonly WaveDef[], overrides: Partial<NightDef> = {}): NightDef {
  return {
    id: 99,
    title: 'Test Night',
    tagline: 'For tests.',
    seed: 1234,
    defenders: ['inkwell', 'slinger', 'bookend', 'lamp', 'stapler', 'fan'],
    introduces: [],
    firstWaveDelay: 0,
    waves,
    ...overrides,
  };
}

export function nightSim(waves: readonly WaveDef[], overrides: Partial<NightDef> = {}, options: Partial<SimOptions> = {}): Simulation {
  return new Simulation({ mode: { kind: 'night', night: makeNight(waves, overrides) }, ...options });
}

/** The shipped data with every placement cooldown removed. */
export const NO_COOLDOWNS: GameData = dataWith((raw) => {
  for (const defender of raw.defenders) {
    defender.cooldown = 0;
  }
});

/**
 * A run with no waves, plenty of Ink and no placement cooldowns, for testing
 * one mechanic at a time. Pass `data: GAME_DATA` to keep the real cooldowns.
 */
export function sandbox(options: { ink?: number; data?: GameData } = {}): Simulation {
  const sim = new Simulation({ mode: { kind: 'sandbox' }, seed: 1, data: options.data ?? NO_COOLDOWNS });
  sim.ink = options.ink ?? 10_000;
  return sim;
}

/** Places a defender and fails the test if that is not possible. */
export function put(sim: Simulation, id: string, col: number, row: number): Defender {
  const result = sim.place(id, col, row);
  if (result !== 'ok') {
    throw new Error(`Could not place ${id} at (${col}, ${row}): ${result}`);
  }
  const defender = sim.defenderAt(col, row);
  if (defender === null) {
    throw new Error(`No defender at (${col}, ${row}) after placing it`);
  }
  return defender;
}

/** Runs `count` ticks and returns every event they produced. */
export function runTicks(sim: Simulation, count: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < count && sim.status === 'running'; i++) {
    sim.step();
    events.push(...sim.drainEvents());
  }
  return events;
}

export function runSeconds(sim: Simulation, seconds: number): SimEvent[] {
  return runTicks(sim, ticks(seconds));
}

/** Steps until an event of the given type appears (or `limit` ticks pass) and returns it. */
export function runUntil<T extends SimEvent['type']>(
  sim: Simulation,
  type: T,
  limit = ticks(600),
): Extract<SimEvent, { type: T }> {
  for (let i = 0; i < limit && sim.status === 'running'; i++) {
    sim.step();
    for (const event of sim.drainEvents()) {
      if (event.type === type) {
        return event as Extract<SimEvent, { type: T }>;
      }
    }
  }
  throw new Error(`No "${type}" event within ${limit} ticks`);
}

export function ofType<T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] {
  return events.filter((event): event is Extract<SimEvent, { type: T }> => event.type === type);
}

/** A compact fingerprint of the whole state, for determinism checks. */
export function stateHash(sim: Simulation): string {
  const parts: (string | number)[] = [sim.tick, sim.ink, sim.pages, sim.score, sim.status, sim.lightVersion];
  for (const defender of sim.defenders) {
    parts.push(defender.uid, defender.def.id, defender.col, defender.row, defender.hp.toFixed(6), defender.timer);
  }
  for (const pest of sim.pests) {
    parts.push(pest.uid, pest.def.id, pest.col, pest.y.toFixed(6), pest.hp.toFixed(6));
  }
  for (const projectile of sim.projectiles) {
    parts.push(projectile.uid, projectile.col, projectile.y.toFixed(6));
  }
  return parts.join('|');
}
