import { endlessHpScale, endlessWaveDef } from './endless';
import type { Rng } from './rng';
import type { ColumnSpec, GameData, NightDef, PestDef, WaveDef } from './types';

/*
 * Wave scheduling. A plan says how many waves there are and builds each one;
 * the director starts them on time and hands out spawns tick by tick.
 *
 * Wave 1 starts `firstWaveDelay` seconds into the run. Once a wave has spawned
 * every pest, the next one starts after `maxWait` seconds, or `breather`
 * seconds after the board is clear, whichever comes first.
 */

export interface WavePlan {
  /** Number of waves, or null for endless mode. */
  readonly total: number | null;
  /** Seconds before wave 1. */
  readonly firstWaveDelay: number;
  /** Defaults for waves that do not set their own. */
  readonly breather: number;
  readonly maxWait: number;
  build(wave: number, rng: Rng): WaveDef;
  /** Hit point multiplier for waves that do not set hpMultiplier. */
  hpScale(wave: number): number;
}

export interface ResolvedSpawn {
  /** Ticks after the start of its wave. */
  readonly tick: number;
  readonly pest: PestDef;
  readonly col: number;
}

export interface ResolvedWave {
  readonly number: number;
  /** Sorted by tick. */
  readonly spawns: readonly ResolvedSpawn[];
  readonly breatherTicks: number;
  readonly maxWaitTicks: number;
  readonly hpScale: number;
  readonly boss: boolean;
}

export interface UpcomingSpawn {
  readonly pest: PestDef;
  readonly col: number;
  /** Ticks from now. */
  readonly inTicks: number;
}

export interface WaveListener {
  waveStarted(wave: ResolvedWave): void;
  spawn(spawn: ResolvedSpawn, wave: ResolvedWave): void;
}

export function nightPlan(night: NightDef, data: GameData): WavePlan {
  return {
    total: night.waves.length,
    firstWaveDelay: night.firstWaveDelay,
    breather: data.balance.waves.breather,
    maxWait: data.balance.waves.maxWait,
    build(wave: number): WaveDef {
      const def = night.waves[wave - 1];
      if (def === undefined) {
        throw new RangeError(`Night ${night.id} has no wave ${wave}`);
      }
      return def;
    },
    hpScale: () => 1,
  };
}

export function endlessPlan(data: GameData): WavePlan {
  return {
    total: null,
    firstWaveDelay: data.endless.firstWaveDelay,
    breather: data.endless.breather,
    maxWait: data.endless.maxWait,
    build: (wave: number, rng: Rng): WaveDef => endlessWaveDef(wave, data, rng),
    hpScale: (wave: number) => endlessHpScale(wave, data.endless),
  };
}

/** No waves at all: used by tests and the benchmark, where pests are placed by hand. */
export function emptyPlan(data: GameData): WavePlan {
  return {
    total: 0,
    firstWaveDelay: 0,
    breather: data.balance.waves.breather,
    maxWait: data.balance.waves.maxWait,
    build(wave: number): WaveDef {
      throw new RangeError(`This run has no waves (asked for wave ${wave})`);
    },
    hpScale: () => 1,
  };
}

function pickColumn(spec: ColumnSpec, index: number, cols: number, rng: Rng): number {
  if (spec === 'random') {
    return rng.int(0, cols - 1);
  }
  if (typeof spec === 'number') {
    return spec;
  }
  const col = spec[index % spec.length];
  if (col === undefined) {
    throw new RangeError('Empty column list');
  }
  return col;
}

/** Turns a wave definition into a sorted list of spawns, rolling random columns now. */
export function resolveWave(def: WaveDef, number: number, plan: WavePlan, data: GameData, rng: Rng): ResolvedWave {
  const tps = data.balance.ticksPerSecond;
  const cols = data.balance.board.cols;
  const spawns: { spawn: ResolvedSpawn; order: number }[] = [];
  for (const group of def.groups) {
    const pest = data.pestById.get(group.pest);
    if (pest === undefined) {
      throw new Error(`Unknown pest "${group.pest}" in wave ${number}`);
    }
    const count = group.count ?? 1;
    const at = group.at ?? 0;
    const every = group.every ?? 0;
    for (let i = 0; i < count; i++) {
      spawns.push({
        spawn: { tick: Math.round((at + every * i) * tps), pest, col: pickColumn(group.col ?? 'random', i, cols, rng) },
        order: spawns.length,
      });
    }
  }
  spawns.sort((a, b) => a.spawn.tick - b.spawn.tick || a.order - b.order);
  const resolved = spawns.map((entry) => entry.spawn);
  return {
    number,
    spawns: resolved,
    breatherTicks: Math.round((def.breather ?? plan.breather) * tps),
    maxWaitTicks: Math.round((def.maxWait ?? plan.maxWait) * tps),
    hpScale: def.hpMultiplier ?? plan.hpScale(number),
    boss: resolved.some((spawn) => spawn.pest.boss === true),
  };
}

export class WaveDirector {
  readonly #plan: WavePlan;
  readonly #data: GameData;
  readonly #rng: Rng;
  #current: ResolvedWave | null = null;
  /**
   * The wave after the current one, resolved ahead of time so its first
   * spawns can be announced before it starts. Waves are the only users of
   * the random generator and are always resolved in order, so resolving one
   * early does not change any run.
   */
  #next: ResolvedWave | null = null;
  #number = 0;
  #spawnIndex = 0;
  #startTick = 0;
  #nextWaveTick: number | null;
  #breatherScheduled = false;
  #lastWaveStarted: boolean;

  constructor(plan: WavePlan, data: GameData, rng: Rng) {
    this.#plan = plan;
    this.#data = data;
    this.#rng = rng;
    const none = plan.total === 0;
    this.#nextWaveTick = none ? null : Math.round(plan.firstWaveDelay * data.balance.ticksPerSecond);
    this.#lastWaveStarted = none;
    this.#next = this.#resolve(1);
  }

  /** Number of the wave that started last (0 before the first). */
  get waveNumber(): number {
    return this.#number;
  }

  get total(): number | null {
    return this.#plan.total;
  }

  get current(): ResolvedWave | null {
    return this.#current;
  }

  /** Tick at which the next wave starts, if it is scheduled. */
  get nextWaveTick(): number | null {
    return this.#nextWaveTick;
  }

  /** True once the current wave has spawned every pest (or before any wave). */
  get spawnDone(): boolean {
    return this.#current === null || this.#spawnIndex >= this.#current.spawns.length;
  }

  /** Pests of the current wave still to come. */
  get remainingSpawns(): number {
    return this.#current === null ? 0 : this.#current.spawns.length - this.#spawnIndex;
  }

  /** True when no further wave will start and the last one has finished spawning. */
  get finished(): boolean {
    return this.#lastWaveStarted && this.spawnDone && this.#plan.total !== 0;
  }

  /** Start the next wave at `tick` instead of waiting (no effect while a wave is still spawning). */
  callNextWave(tick: number): boolean {
    if (this.#nextWaveTick === null || this.#nextWaveTick <= tick) {
      return false;
    }
    this.#nextWaveTick = tick;
    return true;
  }

  /**
   * Spawns due within `withinTicks` of `tick`, soonest first: the rest of the
   * current wave, then the start of the next one if it is scheduled by then.
   */
  upcoming(tick: number, withinTicks: number): UpcomingSpawn[] {
    const result: UpcomingSpawn[] = [];
    const wave = this.#current;
    if (wave !== null) {
      collect(result, wave.spawns, this.#spawnIndex, this.#startTick - tick, withinTicks);
    }
    if (this.#next !== null && this.#nextWaveTick !== null) {
      collect(result, this.#next.spawns, 0, this.#nextWaveTick - tick, withinTicks);
    }
    return result;
  }

  /**
   * Advances the schedule to `tick`. `live` is the number of pests on the
   * board; spawning pauses while it is at `cap`.
   */
  update(tick: number, live: number, cap: number, listener: WaveListener): void {
    if (this.#nextWaveTick !== null && tick >= this.#nextWaveTick) {
      this.#startNextWave(tick, listener);
    }
    const wave = this.#current;
    if (wave === null) {
      return;
    }
    let alive = live;
    if (this.#spawnIndex < wave.spawns.length) {
      const elapsed = tick - this.#startTick;
      while (this.#spawnIndex < wave.spawns.length && alive < cap) {
        const spawn = wave.spawns[this.#spawnIndex];
        if (spawn === undefined || spawn.tick > elapsed) {
          break;
        }
        this.#spawnIndex++;
        alive++;
        listener.spawn(spawn, wave);
      }
      if (this.#spawnIndex >= wave.spawns.length && !this.#lastWaveStarted) {
        this.#nextWaveTick = tick + wave.maxWaitTicks;
      }
    }
    if (this.spawnDone && !this.#lastWaveStarted && !this.#breatherScheduled && alive === 0) {
      this.#breatherScheduled = true;
      const afterBreather = tick + wave.breatherTicks;
      this.#nextWaveTick = this.#nextWaveTick === null ? afterBreather : Math.min(this.#nextWaveTick, afterBreather);
    }
  }

  #startNextWave(tick: number, listener: WaveListener): void {
    // #next always holds wave #number + 1, or null when the plan has no more.
    const wave = this.#next;
    this.#nextWaveTick = null;
    if (wave === null) {
      this.#lastWaveStarted = true;
      return;
    }
    const number = wave.number;
    const total = this.#plan.total;
    this.#current = wave;
    this.#next = this.#resolve(number + 1);
    this.#number = number;
    this.#spawnIndex = 0;
    this.#startTick = tick;
    this.#breatherScheduled = false;
    this.#lastWaveStarted = total !== null && number >= total;
    listener.waveStarted(wave);
  }

  /** Builds wave `number`, or returns null when the plan has no such wave. */
  #resolve(number: number): ResolvedWave | null {
    const total = this.#plan.total;
    if (total !== null && number > total) {
      return null;
    }
    return resolveWave(this.#plan.build(number, this.#rng), number, this.#plan, this.#data, this.#rng);
  }
}

/** Adds `spawns` from `from` on that fall within the window; `offset` is the wave's start tick minus now. */
function collect(result: UpcomingSpawn[], spawns: readonly ResolvedSpawn[], from: number, offset: number, withinTicks: number): void {
  for (let i = from; i < spawns.length; i++) {
    const spawn = spawns[i];
    if (spawn === undefined) {
      break;
    }
    const inTicks = offset + spawn.tick;
    if (inTicks > withinTicks) {
      break;
    }
    result.push({ pest: spawn.pest, col: spawn.col, inTicks: Math.max(0, inTicks) });
  }
}
