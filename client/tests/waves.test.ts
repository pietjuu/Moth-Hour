import { describe, expect, it } from 'vitest';
import { GAME_DATA } from '../src/sim/data';
import { endlessBudget, endlessHpScale, endlessWaveDef, isBossWave } from '../src/sim/endless';
import { Rng } from '../src/sim/rng';
import { Simulation } from '../src/sim/simulation';
import type { SimEvent } from '../src/sim/types';
import { nightPlan, resolveWave } from '../src/sim/waves';
import { makeNight, nightSim, ofType, runSeconds, runTicks, runUntil, ticks } from './support/helpers';

describe('wave schedule', () => {
  it('starts the first wave after the night delay', () => {
    const sim = nightSim([{ groups: [{ pest: 'bookmite', col: 0 }] }], { firstWaveDelay: 12 });
    expect(sim.secondsToNextWave()).toBe(12);
    const before = runTicks(sim, ticks(12));
    expect(ofType(before, 'waveStarted')).toHaveLength(0);
    const started = runTicks(sim, 1);
    expect(ofType(started, 'waveStarted')).toEqual([{ type: 'waveStarted', wave: 1, total: 1, boss: false }]);
    expect(ofType(started, 'pestSpawned')).toHaveLength(1);
  });

  it('spawns a group at its offset and interval, cycling through listed columns', () => {
    const sim = nightSim([{ groups: [{ pest: 'bookmite', count: 4, at: 2, every: 3, col: [1, 4] }] }]);
    const spawns: { tick: number; col: number }[] = [];
    for (let i = 0; i < ticks(12); i++) {
      const tick = sim.tick;
      sim.step();
      for (const event of ofType(sim.drainEvents(), 'pestSpawned')) {
        spawns.push({ tick, col: event.pest.col });
      }
    }
    expect(spawns).toEqual([
      { tick: ticks(2), col: 1 },
      { tick: ticks(5), col: 4 },
      { tick: ticks(8), col: 1 },
      { tick: ticks(11), col: 4 },
    ]);
  });

  it('rolls random columns from the seed when the wave starts', () => {
    const night = makeNight([{ groups: [{ pest: 'bookmite', count: 8, every: 1 }] }]);
    const columns = (seed: number) => resolveWave(night.waves[0]!, 1, nightPlan(night, GAME_DATA), GAME_DATA, new Rng(seed)).spawns.map((s) => s.col);
    expect(columns(5)).toEqual(columns(5));
    expect(columns(5)).not.toEqual(columns(6));
    expect(columns(5).every((col) => col >= 0 && col < 6)).toBe(true);
  });

  it('shows the pests about to enter', () => {
    const sim = nightSim([{ groups: [{ pest: 'silverfish', count: 2, at: 1, every: 2, col: 3 }] }]);
    runTicks(sim, 1);
    const upcoming = sim.upcomingSpawns(1.5);
    expect(upcoming).toHaveLength(1);
    expect(upcoming[0]).toMatchObject({ col: 3, inTicks: ticks(1) - 1 });
    expect(upcoming[0]!.pest.id).toBe('silverfish');
  });

  it('announces the first pests of a wave before the wave starts', () => {
    const sim = nightSim([{ groups: [{ pest: 'bookmite', count: 2, every: 4, col: [2, 5] }] }], { firstWaveDelay: 10 });
    expect(sim.upcomingSpawns(5)).toEqual([]);
    runTicks(sim, ticks(7));
    const upcoming = sim.upcomingSpawns(5);
    expect(upcoming.map((spawn) => [spawn.col, spawn.inTicks])).toEqual([[2, ticks(3)]]);
    // Once the wave is under way the rest of it is listed as before.
    runTicks(sim, ticks(3) + 1);
    expect(sim.upcomingSpawns(5).map((spawn) => spawn.col)).toEqual([5]);
  });

  it('plays the same night the same way whether or not anyone looks ahead', () => {
    const waves = [
      { groups: [{ pest: 'bookmite' as const, count: 3, every: 1 }] },
      { groups: [{ pest: 'silverfish' as const, count: 3, every: 1 }] },
    ];
    const spawnColumns = (peek: boolean): number[] => {
      const sim = nightSim(waves, { firstWaveDelay: 2 });
      const columns: number[] = [];
      for (let i = 0; i < ticks(60); i++) {
        if (peek) {
          sim.upcomingSpawns(10);
        }
        sim.step();
        for (const event of ofType(sim.drainEvents(), 'pestSpawned')) {
          columns.push(event.pest.col);
        }
      }
      return columns;
    };
    expect(spawnColumns(true)).toEqual(spawnColumns(false));
    expect(spawnColumns(false)).toHaveLength(6);
  });

  it('starts the next wave a breather after the board is clear', () => {
    const sim = nightSim([{ groups: [{ pest: 'bookmite', col: 0 }] }, { groups: [{ pest: 'bookmite', col: 0 }] }]);
    const first = runUntil(sim, 'pestSpawned');
    first.pest.hp = 0.1;
    sim.place('slinger', 0, 7);
    runUntil(sim, 'waveCleared', ticks(5));
    const clearTick = sim.tick;
    const started = runUntil(sim, 'waveStarted', ticks(30));
    expect(started.wave).toBe(2);
    // The breather is 5 seconds; the board was seen clear in the tick after the last pest died.
    expect(sim.tick - clearTick).toBeGreaterThanOrEqual(ticks(5));
    expect(sim.tick - clearTick).toBeLessThanOrEqual(ticks(5) + 2);
  });

  it('starts the next wave after the maximum wait even if pests remain', () => {
    const sim = nightSim([
      { groups: [{ pest: 'golem', col: 0 }], maxWait: 10 },
      { groups: [{ pest: 'bookmite', col: 5 }] },
    ]);
    sim.place('bookend', 0, 3);
    const events = runSeconds(sim, 10.1);
    expect(ofType(events, 'waveStarted').map((event) => event.wave)).toEqual([1, 2]);
    expect(sim.pests.map((pest) => pest.def.id).sort()).toEqual(['bookmite', 'golem']);
  });

  it('can call the next wave early', () => {
    const sim = nightSim([{ groups: [{ pest: 'bookmite', col: 0 }] }], { firstWaveDelay: 30 });
    runSeconds(sim, 1);
    expect(sim.callNextWave()).toBe(true);
    const events = runTicks(sim, 1);
    expect(ofType(events, 'waveStarted')).toHaveLength(1);
    expect(sim.callNextWave()).toBe(false);
  });

  it('pauses spawning while the board holds the most pests allowed', () => {
    const sim = nightSim([{ groups: [{ pest: 'bookmite', count: 3, col: 2 }] }]);
    for (let i = 0; i < GAME_DATA.balance.maxLivePests; i++) {
      sim.spawnPest('moth', 0, 0);
    }
    runTicks(sim, 2);
    expect(sim.pests.filter((pest) => pest.def.id === 'bookmite')).toHaveLength(0);
    expect(sim.waves.remainingSpawns).toBe(3);
  });
});

describe('winning and losing', () => {
  it('wins once every wave has spawned and the board is clear', () => {
    const sim = nightSim([{ groups: [{ pest: 'bookmite', col: 2 }] }, { groups: [{ pest: 'bookmite', col: 2, at: 2 }] }]);
    sim.place('slinger', 2, 7);
    const events = runSeconds(sim, 120);
    expect(sim.status).toBe('won');
    expect(ofType(events, 'waveCleared').map((event) => event.wave)).toEqual([1, 2]);
    expect(events.at(-1)).toEqual({ type: 'won' });
    expect(sim.pages).toBe(5);
    expect(sim.stats.pestsDefeated).toBe(2);
  });

  it('is not won while the last wave is still to come', () => {
    const sim = nightSim([{ groups: [{ pest: 'bookmite', col: 2 }] }, { groups: [{ pest: 'bookmite', col: 2, at: 2 }] }]);
    sim.place('slinger', 2, 7);
    runUntil(sim, 'waveCleared', ticks(60));
    expect(sim.status).toBe('running');
  });

  it('wins even when some pests reached the desk, as long as Pages remain', () => {
    const sim = nightSim([{ groups: [{ pest: 'silverfish', count: 2, every: 1, col: 4 }] }]);
    runSeconds(sim, 60);
    expect(sim.pages).toBe(3);
    expect(sim.status).toBe('won');
  });

  it('is lost when the last Page is eaten', () => {
    const sim = nightSim([{ groups: [{ pest: 'bookmite', count: 6, every: 2, col: [0, 1, 2, 3, 4, 5] }] }]);
    const events = runSeconds(sim, 120);
    expect(sim.status).toBe('lost');
    expect(sim.pages).toBe(0);
    expect(ofType(events, 'pageEaten').map((event) => event.pagesLeft)).toEqual([4, 3, 2, 1, 0]);
    expect(events.at(-1)).toEqual({ type: 'lost' });
    // Nothing moves after the night is lost.
    const tick = sim.tick;
    sim.step();
    expect(sim.tick).toBe(tick);
  });

  it('counts a loss, not a win, when the final pest eats the final Page', () => {
    const sim = nightSim([{ groups: [{ pest: 'silverfish', col: 1 }] }]);
    sim.pages = 1;
    const events = runSeconds(sim, 60);
    expect(sim.status).toBe('lost');
    expect(ofType(events, 'won')).toHaveLength(0);
  });

  it('never ends a sandbox run on its own', () => {
    const sim = new Simulation({ mode: { kind: 'sandbox' }, seed: 3 });
    runSeconds(sim, 30);
    expect(sim.status).toBe('running');
    expect(sim.waves.waveNumber).toBe(0);
  });
});

describe('endless mode', () => {
  const config = GAME_DATA.endless;

  it('grows the threat budget every wave', () => {
    expect(endlessBudget(1, config)).toBe(config.budget.base);
    for (let wave = 2; wave < 40; wave++) {
      expect(endlessBudget(wave, config)).toBeGreaterThan(endlessBudget(wave - 1, config));
    }
  });

  it('scales pest hit points only from the configured wave', () => {
    expect(endlessHpScale(config.hpScaling.fromWave - 1, config)).toBe(1);
    expect(endlessHpScale(config.hpScaling.fromWave, config)).toBeCloseTo(1 + config.hpScaling.perWave, 9);
  });

  it('brings the boss on schedule, first in its wave', () => {
    expect(isBossWave(config.boss.firstWave - 1, config)).toBe(false);
    expect(isBossWave(config.boss.firstWave, config)).toBe(true);
    expect(isBossWave(config.boss.firstWave + config.boss.every, config)).toBe(true);
    const wave = endlessWaveDef(config.boss.firstWave, GAME_DATA, new Rng(8));
    expect(wave.groups[0]?.pest).toBe(config.boss.pest);
    expect(wave.groups.filter((group) => group.pest === config.boss.pest)).toHaveLength(1);
  });

  it('only sends pests from the wave they are allowed in', () => {
    for (let wave = 1; wave <= 30; wave++) {
      const def = endlessWaveDef(wave, GAME_DATA, new Rng(wave * 31));
      expect(def.groups.length).toBeGreaterThan(0);
      expect(def.groups.length).toBeLessThanOrEqual(config.maxPestsPerWave);
      for (const group of def.groups) {
        if (group.pest === config.boss.pest) {
          continue;
        }
        const entry = config.pests.find((item) => item.pest === group.pest);
        expect(entry, `${group.pest} in wave ${wave}`).toBeDefined();
        expect(entry!.fromWave).toBeLessThanOrEqual(wave);
      }
    }
  });

  it('generates the same run from the same seed', () => {
    const run = (seed: number) => Array.from({ length: 12 }, (_, i) => endlessWaveDef(i + 1, GAME_DATA, new Rng(seed + i)));
    expect(run(77)).toEqual(run(77));
    expect(run(77)).not.toEqual(run(78));
  });

  it('adds a bonus to the score for each cleared wave', () => {
    const sim = new Simulation({ mode: { kind: 'endless' }, seed: 5 });
    expect(sim.roster).toEqual(config.defenders);
    sim.ink = 10_000;
    const events: SimEvent[] = [];
    for (let col = 0; col < 6; col++) {
      expect(sim.place('slinger', col, 7)).toBe('ok');
      events.push(...runTicks(sim, ticks(5)));
    }
    for (const [col, row] of [[1, 4], [4, 4], [1, 1], [4, 1]] as const) {
      expect(sim.place('lamp', col, row)).toBe('ok');
      events.push(...runTicks(sim, ticks(10)));
    }
    events.push(...runSeconds(sim, 120));
    const cleared = ofType(events, 'waveCleared');
    expect(cleared.length).toBeGreaterThan(0);
    expect(cleared[0]).toMatchObject({ wave: 1, bonus: config.waveClearBonus });
    const points = ofType(events, 'pestDied').reduce((sum, event) => sum + event.points, 0);
    const bonus = cleared.reduce((sum, event) => sum + event.bonus, 0);
    expect(sim.score).toBe(points + bonus);
    expect(sim.status).toBe('running');
  });
});
