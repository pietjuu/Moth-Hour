import { describe, expect, it } from 'vitest';
import { GAME_DATA } from '../src/sim/data';
import { Simulation } from '../src/sim/simulation';
import { NIGHT_ONE_HINTS, Tutorial, type Hint } from '../src/tutorial';
import { noviceBot, playNight } from './support/bots';
import { put, runSeconds } from './support/helpers';

const NIGHT_ONE = GAME_DATA.nights[0]!;

function nightOne(): Simulation {
  return new Simulation({ mode: { kind: 'night', night: NIGHT_ONE } });
}

describe('night 1 tutorial', () => {
  it('opens by pointing at the Inkwell card', () => {
    const sim = nightOne();
    const hint = new Tutorial().update(sim);
    expect(hint).toMatchObject({ id: 'inkwell', target: { kind: 'card', id: 'inkwell' } });
  });

  it('moves on as soon as the player follows a hint', () => {
    const sim = nightOne();
    const tutorial = new Tutorial();
    expect(tutorial.update(sim)?.id).toBe('inkwell');
    put(sim, 'inkwell', 2, 7);
    expect(tutorial.update(sim)?.id).toBe('slinger');
    put(sim, 'slinger', 2, 6);
    // Nothing is coming yet, so the next hint waits.
    expect(tutorial.update(sim)).toBeNull();
  });

  it('skips hints the player has already acted on', () => {
    const sim = nightOne();
    put(sim, 'slinger', 2, 6);
    const tutorial = new Tutorial();
    expect(tutorial.update(sim)?.id).toBe('inkwell');
    put(sim, 'inkwell', 2, 7);
    expect(tutorial.update(sim)).toBeNull();
  });

  it('points at the aisle the first pest will use', () => {
    const sim = nightOne();
    put(sim, 'inkwell', 2, 7);
    put(sim, 'slinger', 2, 6);
    const tutorial = new Tutorial();
    tutorial.update(sim);
    const first = NIGHT_ONE.waves[0]!.groups[0]!;
    // Advance to a few seconds before the first wave.
    runSeconds(sim, NIGHT_ONE.firstWaveDelay - 3);
    let hint: Hint | null = null;
    for (let i = 0; i < 4 * sim.tps && hint?.id !== 'incoming'; i++) {
      sim.step();
      hint = tutorial.update(sim);
    }
    expect(hint).toMatchObject({ id: 'incoming', target: { kind: 'slot', col: first.col } });
  });

  it('shows every hint, in order, while a newcomer plays the night', () => {
    const tutorial = new Tutorial();
    const seen: string[] = [];
    const result = playNight(NIGHT_ONE, noviceBot, {}, (sim) => {
      const hint = tutorial.update(sim);
      if (hint !== null && seen[seen.length - 1] !== hint.id) {
        seen.push(hint.id);
      }
    });
    expect(result.status).toBe('won');
    expect(seen).toEqual(NIGHT_ONE_HINTS.map((step) => step.id));
    expect(tutorial.finished).toBe(true);
  });

  it('stays quiet once the night is over', () => {
    const sim = nightOne();
    const tutorial = new Tutorial();
    sim.pages = 1;
    sim.spawnPest('silverfish', 0, sim.rows - 0.4);
    runSeconds(sim, 2);
    expect(sim.status).toBe('lost');
    expect(tutorial.update(sim)).toBeNull();
  });
});
