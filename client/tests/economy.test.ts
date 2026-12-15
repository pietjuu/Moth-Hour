import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/sim/simulation';
import { GAME_DATA } from '../src/sim/data';
import { nightSim, ofType, put, runSeconds, runTicks, sandbox, ticks } from './support/helpers';

describe('Ink economy and placement', () => {
  it('starts each night with 150 Ink and 5 Pages', () => {
    const sim = new Simulation({ mode: { kind: 'night', night: GAME_DATA.nights[0]! } });
    expect(sim.ink).toBe(150);
    expect(sim.pages).toBe(5);
    expect(sim.status).toBe('running');
    expect(sim.roster).toEqual(['inkwell', 'slinger', 'bookend', 'lamp']);
  });

  it('charges the cost when placing a defender', () => {
    const sim = sandbox({ ink: 150 });
    expect(sim.place('slinger', 2, 6)).toBe('ok');
    expect(sim.ink).toBe(50);
    expect(sim.defenderAt(2, 6)?.def.id).toBe('slinger');
    expect(sim.stats.inkSpent).toBe(100);
    const [placed] = ofType(sim.drainEvents(), 'placed');
    expect(placed?.defender.col).toBe(2);
  });

  it('refuses to place without enough Ink and charges nothing', () => {
    const sim = sandbox({ ink: 99 });
    expect(sim.canPlace('slinger', 0, 0)).toBe('no-ink');
    expect(sim.place('slinger', 0, 0)).toBe('no-ink');
    expect(sim.ink).toBe(99);
    expect(sim.defenders).toHaveLength(0);
  });

  it('allows one defender per cell', () => {
    const sim = sandbox();
    expect(sim.place('bookend', 3, 3)).toBe('ok');
    expect(sim.place('inkwell', 3, 3)).toBe('occupied');
    expect(sim.defenderAt(3, 3)?.def.id).toBe('bookend');
  });

  it('refuses cells off the board', () => {
    const sim = sandbox();
    expect(sim.place('inkwell', -1, 0)).toBe('out-of-bounds');
    expect(sim.place('inkwell', 6, 0)).toBe('out-of-bounds');
    expect(sim.place('inkwell', 0, 8)).toBe('out-of-bounds');
    expect(sim.place('inkwell', 1.5, 2)).toBe('out-of-bounds');
  });

  it('starts a cooldown for the placed type only', () => {
    const sim = sandbox({ data: GAME_DATA });
    expect(sim.place('inkwell', 0, 7)).toBe('ok');
    expect(sim.place('inkwell', 1, 7)).toBe('cooldown');
    expect(sim.place('slinger', 1, 6)).toBe('ok');
    expect(sim.cooldownFraction('inkwell')).toBe(1);
    runTicks(sim, ticks(2.5));
    expect(sim.cooldownFraction('inkwell')).toBeCloseTo(0.5, 2);
    runTicks(sim, ticks(2.5) - 1);
    expect(sim.place('inkwell', 1, 7)).toBe('cooldown');
    runTicks(sim, 1);
    expect(sim.place('inkwell', 1, 7)).toBe('ok');
  });

  it('only offers the defenders of the night, and honours tutorial locks', () => {
    const sim = nightSim([{ groups: [{ pest: 'bookmite' }] }], { defenders: ['inkwell', 'slinger'], firstWaveDelay: 60 }, { locked: ['slinger'] });
    expect(sim.place('lamp', 0, 0)).toBe('locked');
    expect(sim.place('slinger', 0, 0)).toBe('locked');
    expect(sim.isLocked('slinger')).toBe(true);
    expect(sim.unlock('slinger')).toBe(true);
    expect(sim.unlock('slinger')).toBe(false);
    expect(ofType(sim.drainEvents(), 'unlocked')).toEqual([{ type: 'unlocked', defenderId: 'slinger' }]);
    expect(sim.place('slinger', 0, 0)).toBe('ok');
  });

  it('refunds 50% of the cost when a defender is removed, rounded down', () => {
    const sim = sandbox({ ink: 1000 });
    put(sim, 'slinger', 0, 6);
    put(sim, 'stapler', 1, 6);
    put(sim, 'inkwell', 2, 7);
    expect(sim.ink).toBe(1000 - 100 - 125 - 50);
    expect(sim.remove(0, 6)).toBe(50);
    expect(sim.remove(1, 6)).toBe(62);
    expect(sim.remove(2, 7)).toBe(25);
    expect(sim.ink).toBe(725 + 50 + 62 + 25);
    expect(sim.stats.inkRefunded).toBe(137);
    expect(sim.defenders).toHaveLength(0);
    expect(sim.defenderAt(0, 6)).toBeNull();
  });

  it('refunds the same 50% for a damaged defender', () => {
    const sim = sandbox({ ink: 1000 });
    put(sim, 'bookend', 2, 4);
    sim.spawnPest('bookmite', 2, 3);
    runSeconds(sim, 10);
    expect(sim.defenderAt(2, 4)!.hp).toBeLessThan(800);
    expect(sim.remove(2, 4)).toBe(25);
  });

  it('returns null when removing from an empty cell', () => {
    const sim = sandbox();
    expect(sim.remove(0, 0)).toBeNull();
    expect(sim.remove(9, 9)).toBeNull();
  });

  it('lets a cell be reused after removal', () => {
    const sim = sandbox();
    put(sim, 'bookend', 4, 4);
    sim.remove(4, 4);
    expect(sim.place('lamp', 4, 4)).toBe('ok');
  });

  it('brews 25 Ink every 10 seconds per Inkwell', () => {
    const sim = sandbox({ ink: 50 });
    put(sim, 'inkwell', 0, 7);
    expect(sim.ink).toBe(0);
    runTicks(sim, ticks(10) - 1);
    expect(sim.ink).toBe(0);
    const events = runTicks(sim, 1);
    expect(sim.ink).toBe(25);
    expect(ofType(events, 'inkProduced')).toHaveLength(1);
    runSeconds(sim, 30);
    expect(sim.ink).toBe(100);
    expect(sim.stats.inkEarned).toBe(100);
  });

  it('stops accepting actions once the night is over', () => {
    const sim = nightSim([{ groups: [{ pest: 'bookmite', col: 0 }] }]);
    sim.pages = 1;
    put(sim, 'inkwell', 3, 7);
    runSeconds(sim, 60);
    expect(sim.status).toBe('lost');
    expect(sim.place('inkwell', 4, 7)).toBe('over');
    expect(sim.remove(3, 7)).toBeNull();
  });
});
