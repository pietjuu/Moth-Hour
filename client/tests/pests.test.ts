import { describe, expect, it } from 'vitest';
import { nightSim, ofType, put, runSeconds, runTicks, runUntil, sandbox, ticks } from './support/helpers';

describe('Ink Leech', () => {
  it('steals 10 Ink per second while it chews', () => {
    const sim = sandbox({ ink: 200 });
    put(sim, 'bookend', 1, 5);
    sim.ink = 200;
    sim.spawnPest('leech', 1, 4.7);
    const events = runSeconds(sim, 3);
    expect(sim.ink).toBe(170);
    expect(sim.stats.inkStolen).toBe(30);
    expect(ofType(events, 'inkStolen').reduce((sum, event) => sum + event.amount, 0)).toBe(30);
  });

  it('steals nothing while it walks', () => {
    const sim = sandbox({ ink: 200 });
    sim.spawnPest('leech', 1, 0);
    runSeconds(sim, 3);
    expect(sim.ink).toBe(200);
  });

  it('never takes Ink below zero', () => {
    const sim = sandbox();
    put(sim, 'bookend', 1, 5);
    sim.ink = 5;
    sim.spawnPest('leech', 1, 4.7);
    runSeconds(sim, 3);
    expect(sim.ink).toBe(0);
    expect(sim.stats.inkStolen).toBe(5);
  });
});

describe('Dust Golem', () => {
  it('splits into two Bookmites where it dies', () => {
    const sim = sandbox();
    put(sim, 'slinger', 3, 7);
    const golem = sim.spawnPest('golem', 3, 3.5);
    golem.hp = 5;
    const split = runUntil(sim, 'pestSplit');
    expect(split.pest).toBe(golem);
    expect(split.children).toHaveLength(2);
    const [first, second] = split.children;
    expect(first!.def.id).toBe('bookmite');
    expect(second!.def.id).toBe('bookmite');
    expect(first!.col).toBe(3);
    expect(second!.col).toBe(3);
    // New pests take their first step in the tick they appear.
    const step = 1 / (5 * 60);
    expect(first!.y).toBeCloseTo(golem.y - 0.2 + step, 6);
    expect(second!.y).toBeCloseTo(golem.y + 0.2 + step, 6);
    expect(first!.hp).toBe(100);
    expect(sim.pests.map((pest) => pest.def.id)).toEqual(['bookmite', 'bookmite']);
  });

  it('awards the golem points and then the points of each Bookmite', () => {
    const sim = sandbox();
    put(sim, 'slinger', 3, 7);
    put(sim, 'lamp', 2, 5);
    const golem = sim.spawnPest('golem', 3, 4.5);
    golem.hp = 1;
    runUntil(sim, 'pestSplit');
    expect(sim.score).toBe(40);
    for (const pest of sim.pests) {
      pest.hp = 1;
    }
    runSeconds(sim, 5);
    expect(sim.pests).toHaveLength(0);
    expect(sim.score).toBe(60);
    expect(sim.stats.pestsDefeated).toBe(3);
  });

  it('keeps the children in the golem wave, so the wave is only cleared when they are gone', () => {
    const sim = nightSim([{ groups: [{ pest: 'golem', col: 2 }] }, { groups: [{ pest: 'bookmite', col: 0 }] }]);
    const spawned = runUntil(sim, 'pestSpawned');
    expect(spawned.pest.wave).toBe(1);
    spawned.pest.y = 3;
    spawned.pest.hp = 1;
    put(sim, 'slinger', 2, 7);
    const split = runUntil(sim, 'pestSplit');
    expect(split.children.every((child) => child.wave === 1)).toBe(true);
    const events = runTicks(sim, 5);
    expect(ofType(events, 'waveCleared')).toHaveLength(0);
    for (const child of split.children) {
      child.hp = 0.5;
    }
    const cleared = runUntil(sim, 'waveCleared', ticks(20));
    expect(cleared.wave).toBe(1);
  });
});

describe('Lamp Moth', () => {
  it('flies over blockers without stopping or chewing', () => {
    const sim = sandbox();
    put(sim, 'bookend', 1, 3);
    const moth = sim.spawnPest('moth', 1, 1);
    runSeconds(sim, 12);
    expect(moth.y).toBeCloseTo(4, 6);
    expect(moth.chewing).toBe(0);
    expect(sim.defenderAt(1, 3)!.hp).toBe(800);
  });

  it('keeps its aisle on a dark board', () => {
    const sim = sandbox();
    const moth = sim.spawnPest('moth', 1, 0);
    const events = runSeconds(sim, 12);
    expect(moth.col).toBe(1);
    expect(ofType(events, 'mothSteered')).toHaveLength(0);
  });

  it('shifts one column toward the brightest column every 4 seconds', () => {
    const sim = sandbox();
    put(sim, 'lamp', 4, 6);
    const moth = sim.spawnPest('moth', 0, 0);
    runTicks(sim, ticks(4) - 1);
    expect(moth.col).toBe(0);
    runTicks(sim, 1);
    expect(moth.col).toBe(1);
    runSeconds(sim, 4);
    expect(moth.col).toBe(2);
    runSeconds(sim, 4);
    expect(moth.col).toBe(3);
    const events = runSeconds(sim, 4);
    expect(moth.col).toBe(4);
    expect(ofType(events, 'mothSteered')).toEqual([{ type: 'mothSteered', pest: moth, from: 3, to: 4 }]);
    runSeconds(sim, 4);
    expect(moth.col).toBe(4);
  });

  it('follows the light when lamps change', () => {
    const sim = sandbox();
    put(sim, 'lamp', 5, 4);
    const moth = sim.spawnPest('moth', 3, 0);
    runSeconds(sim, 4);
    expect(moth.col).toBe(4);
    sim.remove(5, 4);
    // The 8-second check finds a dark board.
    runSeconds(sim, 6);
    expect(moth.col).toBe(4);
    expect(sim.place('lamp', 0, 4)).toBe('ok');
    runSeconds(sim, 2);
    expect(moth.col).toBe(3);
  });

  it('is steered into the lit kill zone of a slinger', () => {
    const sim = sandbox();
    put(sim, 'slinger', 2, 7);
    put(sim, 'lamp', 2, 5);
    put(sim, 'lamp', 2, 2);
    const moth = sim.spawnPest('moth', 0, 0);
    const events = runSeconds(sim, 20);
    expect(moth.gone || moth.hp < moth.maxHp).toBe(true);
    expect(ofType(events, 'hit').some((hit) => !hit.dark)).toBe(true);
  });
});

describe('Paper Fan', () => {
  it('pushes pests within 3 cells back one cell without damage', () => {
    const sim = sandbox();
    put(sim, 'fan', 2, 6);
    const near = sim.spawnPest('bookmite', 2, 4.5);
    const side = sim.spawnPest('bookmite', 4, 5.5);
    const far = sim.spawnPest('bookmite', 2, 2.5);
    const events = runTicks(sim, 1);
    const [gust] = ofType(events, 'gust');
    expect(gust?.pushed).toEqual([near, side]);
    expect(near.y).toBeCloseTo(3.5 + 1 / 300, 6);
    expect(side.y).toBeCloseTo(4.5 + 1 / 300, 6);
    expect(far.y).toBeCloseTo(2.5 + 1 / 300, 6);
    expect(near.hp).toBe(100);
    expect(ofType(events, 'hit')).toHaveLength(0);
  });

  it('gusts every 8 seconds while pests are in range', () => {
    const sim = sandbox();
    put(sim, 'fan', 2, 7);
    put(sim, 'bookend', 2, 5);
    sim.spawnPest('golem', 2, 4.7);
    const gustTicks: number[] = [];
    for (let i = 0; i < ticks(16.5); i++) {
      const tick = sim.tick;
      sim.step();
      if (sim.drainEvents().some((event) => event.type === 'gust')) {
        gustTicks.push(tick);
      }
    }
    expect(gustTicks).toEqual([0, ticks(8), ticks(16)]);
  });

  it('waits, ready, until a pest comes into range', () => {
    const sim = sandbox();
    put(sim, 'fan', 2, 7);
    expect(ofType(runSeconds(sim, 10), 'gust')).toHaveLength(0);
    const pest = sim.spawnPest('bookmite', 2, 5);
    const events = runTicks(sim, 1);
    expect(ofType(events, 'gust')).toHaveLength(1);
    expect(pest.y).toBeCloseTo(4 + 1 / 300, 6);
  });

  it('stops a chewing pest and pushes it off its blocker', () => {
    const sim = sandbox();
    put(sim, 'bookend', 3, 5);
    const pest = sim.spawnPest('bookmite', 3, 4.7);
    runSeconds(sim, 1);
    expect(pest.chewing).not.toBe(0);
    put(sim, 'fan', 3, 7);
    runTicks(sim, 1);
    expect(pest.y).toBeCloseTo(3.7 + 1 / 300, 6);
    expect(pest.chewing).toBe(0);
  });

  it('never pushes a pest above the top of the board', () => {
    const sim = sandbox();
    put(sim, 'fan', 2, 2);
    const low = sim.spawnPest('bookmite', 2, 1.2);
    const high = sim.spawnPest('bookmite', 3, 0.2);
    runTicks(sim, 1);
    expect(low.y).toBeCloseTo(0.5 + 1 / 300, 6);
    expect(high.y).toBeCloseTo(0.2 + 1 / 300, 6);
  });

  it('does not push a walking pest back into a defender behind it', () => {
    const sim = sandbox();
    put(sim, 'bookend', 2, 2);
    put(sim, 'fan', 2, 6);
    const pest = sim.spawnPest('bookmite', 2, 3.5);
    runTicks(sim, 1);
    expect(pest.y).toBeCloseTo(3.3 + 1 / 300, 6);
  });

  it('cannot move the Great Weevil', () => {
    const sim = sandbox();
    put(sim, 'fan', 2, 6);
    const weevil = sim.spawnPest('weevil', 2, 4.5);
    const events = runTicks(sim, 1);
    expect(ofType(events, 'gust')).toHaveLength(0);
    expect(weevil.y).toBeGreaterThan(4.5);
  });
});

describe('The Great Weevil', () => {
  it('knocks out the nearest lamp for 10 seconds every 20 seconds', () => {
    const sim = sandbox();
    put(sim, 'lamp', 0, 4);
    put(sim, 'lamp', 5, 4);
    const near = sim.defenderAt(0, 4)!;
    sim.spawnPest('weevil', 1, 0.5);
    runTicks(sim, ticks(20) - 1);
    expect(sim.isLit(0, 4)).toBe(true);
    const events = runTicks(sim, 1);
    const [knockout] = ofType(events, 'lampKnockedOut');
    expect(knockout?.lamp).toBe(near);
    expect(sim.isLit(0, 4)).toBe(false);
    expect(sim.isLit(5, 4)).toBe(true);
    runTicks(sim, ticks(10) - 1);
    expect(sim.isLit(0, 4)).toBe(false);
    const restored = runTicks(sim, 1);
    expect(ofType(restored, 'lampRestored')).toHaveLength(1);
    expect(sim.isLit(0, 4)).toBe(true);
  });

  it('picks another lamp while the nearest one is out', () => {
    const sim = sandbox();
    put(sim, 'lamp', 2, 3);
    put(sim, 'lamp', 4, 3);
    sim.spawnPest('weevil', 2, 0.5);
    // Two weevils knock out lamps at the same moment.
    sim.spawnPest('weevil', 1, 0.5);
    const events = runSeconds(sim, 20);
    const lamps = ofType(events, 'lampKnockedOut').map((event) => event.lamp.col);
    expect(lamps).toEqual([2, 4]);
    expect(sim.isLit(3, 3)).toBe(false);
  });

  it('chews through a Bookend in about 13 seconds', () => {
    const sim = sandbox();
    put(sim, 'bookend', 3, 4);
    sim.spawnPest('weevil', 3, 3.7);
    const destroyed = runUntil(sim, 'defenderDestroyed', ticks(20));
    expect(destroyed.defender.def.id).toBe('bookend');
    expect(sim.tick / 60).toBeCloseTo(800 / 60, 1);
  });
});
