import { describe, expect, it } from 'vitest';
import { BENCH_LAYOUT, BENCH_PESTS, BenchCrowd, benchData, summarize } from '../src/bench';
import { GAME_DATA } from '../src/sim/data';
import { Simulation } from '../src/sim/simulation';
import { ofType } from './support/helpers';

function benchSim(): { sim: Simulation; crowd: BenchCrowd } {
  const sim = new Simulation({ mode: { kind: 'sandbox' }, seed: 1, data: benchData(GAME_DATA) });
  const crowd = new BenchCrowd();
  crowd.setUp(sim);
  return { sim, crowd };
}

function alive(sim: Simulation): number {
  return sim.pests.filter((pest) => !pest.gone).length;
}

describe('benchmark board', () => {
  it('removes cooldowns without touching the real data', () => {
    const data = benchData(GAME_DATA);
    expect(data.defenders.every((def) => def.cooldown === 0)).toBe(true);
    expect(data.defenderById.get('slinger')?.cooldown).toBe(0);
    expect(GAME_DATA.defenderById.get('slinger')?.cooldown).toBeGreaterThan(0);
  });

  it('uses every defender and starts with a full crowd', () => {
    const { sim } = benchSim();
    const ids = new Set(BENCH_LAYOUT.map(([id]) => id));
    expect([...ids].sort()).toEqual(GAME_DATA.defenders.map((def) => def.id).sort());
    for (const [id, col, row] of BENCH_LAYOUT) {
      expect(sim.defenderAt(col, row)?.def.id).toBe(id);
    }
    expect(alive(sim)).toBe(BENCH_PESTS);
  });

  it('keeps sixty pests coming for minutes without ever ending', () => {
    const { sim, crowd } = benchSim();
    let defeated = 0;
    // Eight ticks per frame: a slow, 7.5 fps frame rate is the hardest case for the top-up.
    for (let frame = 0; frame < (180 * sim.tps) / 8; frame++) {
      crowd.keepBusy(sim);
      // A Dust Golem splitting into two Bookmites can leave a few more for a while.
      expect(alive(sim)).toBeGreaterThanOrEqual(BENCH_PESTS);
      expect(alive(sim)).toBeLessThanOrEqual(BENCH_PESTS + 10);
      for (let tick = 0; tick < 8; tick++) {
        sim.step();
        defeated += ofType(sim.drainEvents(), 'pestDied').length;
      }
      expect(sim.status).toBe('running');
    }
    // The defence is busy: pests keep falling and new ones keep arriving.
    expect(defeated).toBeGreaterThan(50);
    expect(crowd.sent).toBeGreaterThan(BENCH_PESTS + 50);
  });
});

describe('benchmark figures', () => {
  it('works out frame rate and frame cost', () => {
    const frames = Array.from({ length: 60 }, (_, i) => ({ at: i * 16.7, interval: 16.7, work: i === 59 ? 12 : 3 }));
    const stats = summarize(frames, 60);
    expect(stats.fps).toBeCloseTo(59.9, 1);
    expect(stats.workMs).toBeCloseTo(3.2, 1);
    expect(stats.workP95Ms).toBe(3);
    expect(stats.worstFrameMs).toBeCloseTo(16.7, 1);
    expect(stats.pests).toBe(60);
  });

  it('reports nothing before any frame', () => {
    expect(summarize([], 0)).toEqual({ fps: 0, workMs: 0, workP95Ms: 0, worstFrameMs: 0, pests: 0, frames: 0 });
  });
});
