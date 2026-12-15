import { describe, expect, it } from 'vitest';
import { GAME_DATA } from '../src/sim/data';
import { Simulation } from '../src/sim/simulation';
import { idleBot, noviceBot, plannerBot, playNight, type NightResult } from './support/bots';
import { stateHash } from './support/helpers';

/*
 * Balance checks with scripted players. `npm run balance` prints the table.
 */

function table(rows: readonly (NightResult & { bot: string })[]): string {
  return rows
    .map((r) => `${r.bot.padEnd(8)} night ${r.night}: ${r.status.padEnd(4)} pages ${r.pages}  ${String(r.seconds).padStart(4)} s  defeated ${String(r.defeated).padStart(3)}  defenders lost ${String(r.lost).padStart(2)}  Ink earned ${r.inkEarned}`)
    .join('\n');
}

describe('every night can be won', () => {
  const results = GAME_DATA.nights.map((night) => ({ bot: plannerBot.name, ...playNight(night, plannerBot) }));
  console.log(table(results));

  it.each(results)('night $night is won by a planned defence, keeping most Pages', (result) => {
    expect(result.status).toBe('won');
    expect(result.pages).toBeGreaterThanOrEqual(4);
  });

  it.each(GAME_DATA.nights.map((night) => [night.id, night] as const))('night %i is won whatever columns the random spawns pick', (_, night) => {
    for (const seed of [11, 222, 3333, 44444, 555555]) {
      const result = playNight(night, plannerBot, { seed });
      expect(result.status, `seed ${seed}`).toBe('won');
    }
  });
});

describe('night 1 is easy for a new player', () => {
  const first = GAME_DATA.nights[0]!;

  it('is won by a hesitant newcomer who never uses Bookends', () => {
    const result = playNight(first, noviceBot);
    console.log(table([{ bot: noviceBot.name, ...result }]));
    expect(result.status).toBe('won');
    expect(result.pages).toBeGreaterThanOrEqual(4);
  });

  it('is still lost by doing nothing at all', () => {
    expect(playNight(first, idleBot).status).toBe('lost');
  });

  it('is gentler than the last night, which the newcomer cannot win', () => {
    expect(playNight(GAME_DATA.nights.at(-1)!, noviceBot).status).toBe('lost');
  });
});

describe('determinism', () => {
  it('replays a whole night exactly from its seed and the same inputs', () => {
    const night = GAME_DATA.nights[6]!;
    const run = () => {
      const sim = new Simulation({ mode: { kind: 'night', night } });
      const hashes: string[] = [];
      while (sim.status === 'running' && sim.tick < 60 * 600) {
        if (sim.tick % plannerBot.thinkEvery === 0) {
          plannerBot.think(sim);
        }
        sim.step();
        sim.drainEvents();
        if (sim.tick % 600 === 0) {
          hashes.push(stateHash(sim));
        }
      }
      hashes.push(stateHash(sim));
      return hashes;
    };
    const first = run();
    expect(first.length).toBeGreaterThan(10);
    expect(run()).toEqual(first);
  });
});

describe('performance', () => {
  it('steps a full board with 60 pests far faster than real time', () => {
    const sim = new Simulation({ mode: { kind: 'sandbox' }, seed: 9 });
    sim.ink = 1_000_000;
    const kinds = ['inkwell', 'slinger', 'lamp', 'stapler', 'fan', 'bookend'];
    // Fill the bottom four rows, then flood the top half with pests.
    for (let row = 4; row < 8; row++) {
      for (let col = 0; col < 6; col++) {
        const kind = kinds[(row + col) % kinds.length]!;
        while (sim.place(kind, col, row) === 'cooldown') {
          sim.step();
        }
      }
    }
    const pestKinds = ['bookmite', 'silverfish', 'moth', 'leech', 'golem'];
    for (let i = 0; i < 60; i++) {
      sim.spawnPest(pestKinds[i % pestKinds.length]!, i % 6, (i % 10) * 0.3);
    }
    const start = performance.now();
    for (let i = 0; i < 600; i++) {
      sim.step();
      sim.drainEvents();
    }
    const msPerTick = (performance.now() - start) / 600;
    console.log(`simulation: ${msPerTick.toFixed(3)} ms per tick with ${sim.pests.length} pests left`);
    // A 60 Hz frame has 16.7 ms; the simulation must leave nearly all of it to rendering.
    expect(msPerTick).toBeLessThan(2);
  });
});
