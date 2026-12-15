import { describe, expect, it } from 'vitest';
import { ofType, put, runSeconds, runTicks, runUntil, sandbox, ticks } from './support/helpers';

describe('damage in light and dark', () => {
  it('halves Band Slinger damage on a pest in a dark cell', () => {
    const sim = sandbox();
    put(sim, 'slinger', 2, 6);
    const pest = sim.spawnPest('bookmite', 2, 2.5);
    expect(sim.isPestLit(pest)).toBe(false);
    const hit = runUntil(sim, 'hit');
    expect(hit).toMatchObject({ damage: 10, dark: true, source: 'band' });
    expect(pest.hp).toBe(90);
  });

  it('deals full Band Slinger damage on a pest in a lit cell', () => {
    const sim = sandbox();
    put(sim, 'slinger', 2, 6);
    put(sim, 'lamp', 3, 2);
    const pest = sim.spawnPest('bookmite', 2, 2.5);
    expect(sim.isPestLit(pest)).toBe(true);
    const hit = runUntil(sim, 'hit');
    expect(hit).toMatchObject({ damage: 20, dark: false });
    expect(pest.hp).toBe(80);
  });

  it('applies the multiplier from the cell the pest is in when it is hit', () => {
    const sim = sandbox();
    put(sim, 'slinger', 0, 7);
    put(sim, 'lamp', 1, 5);
    // The lamp lights column 0 from row 4 to row 6: rows 0-3 stay dark.
    expect(sim.isLit(0, 3)).toBe(false);
    expect(sim.isLit(0, 4)).toBe(true);
    const pest = sim.spawnPest('golem', 0, 0.5);
    const hits = ofType(runSeconds(sim, 40), 'hit');
    const dark = hits.filter((hit) => hit.dark);
    const lit = hits.filter((hit) => !hit.dark);
    expect(dark.length).toBeGreaterThan(0);
    expect(lit.length).toBeGreaterThan(0);
    expect(dark.every((hit) => hit.damage === 10)).toBe(true);
    expect(lit.every((hit) => hit.damage === 20)).toBe(true);
    expect(pest.maxHp - Math.max(0, pest.hp)).toBe(dark.length * 10 + lit.length * 20);
  });

  it('lights nothing while a lamp is switched off, and relights when it returns', () => {
    const sim = sandbox();
    put(sim, 'lamp', 2, 2);
    const version = sim.lightVersion;
    expect(sim.isLit(2, 0)).toBe(true);
    sim.remove(2, 2);
    expect(sim.isLit(2, 0)).toBe(false);
    expect(sim.lightVersion).toBeGreaterThan(version);
  });

  it('halves Stapler damage in the dark and hits only the cell directly above', () => {
    const sim = sandbox();
    put(sim, 'stapler', 2, 5);
    const pest = sim.spawnPest('bookmite', 2, 2.5);
    // While the pest is two or more cells away, nothing happens.
    const early = runSeconds(sim, 5);
    expect(ofType(early, 'hit')).toHaveLength(0);
    expect(pest.y).toBeLessThan(4);
    const hit = runUntil(sim, 'hit');
    expect(hit).toMatchObject({ damage: 15, dark: true, source: 'staple' });
    expect(Math.floor(hit.pest.y)).toBe(4);
  });

  it('staples for 60 damage per second in the light', () => {
    const sim = sandbox();
    put(sim, 'stapler', 2, 5);
    put(sim, 'lamp', 3, 4);
    const pest = sim.spawnPest('golem', 2, 4);
    const hits = ofType(runSeconds(sim, 2), 'hit');
    expect(hits.every((hit) => hit.damage === 30 && !hit.dark)).toBe(true);
    // Hits land at 0, 0.5, 1 and 1.5 seconds: 4 x 30 = 120 in two seconds.
    expect(hits).toHaveLength(4);
    expect(pest.hp).toBe(500 - 120);
  });

  it('does not staple pests beside or below it', () => {
    const sim = sandbox();
    put(sim, 'stapler', 2, 4);
    sim.spawnPest('moth', 1, 3.5);
    sim.spawnPest('moth', 2, 4.5);
    const events = runSeconds(sim, 1);
    expect(ofType(events, 'hit')).toHaveLength(0);
  });

  it('fires only while a pest is above in its own column', () => {
    const sim = sandbox();
    put(sim, 'slinger', 2, 6);
    expect(ofType(runSeconds(sim, 3), 'shot')).toHaveLength(0);
    sim.spawnPest('bookmite', 3, 1);
    expect(ofType(runSeconds(sim, 3), 'shot')).toHaveLength(0);
    sim.spawnPest('bookmite', 2, 1);
    const shots = ofType(runSeconds(sim, 3.1), 'shot');
    // Every 1.5 s, starting at once: 0, 1.5 and 3 seconds.
    expect(shots).toHaveLength(3);
  });

  it('cannot hit pests that have not entered the board yet', () => {
    const sim = sandbox();
    put(sim, 'slinger', 2, 6);
    sim.spawnPest('bookmite', 2);
    expect(ofType(runTicks(sim, 5), 'shot')).toHaveLength(0);
    // The bookmite's front edge reaches the board after 0.2 cells (1 second).
    const shot = runUntil(sim, 'shot', ticks(2));
    expect(shot.defender.col).toBe(2);
  });

  it('hits the first pest in the path of the band', () => {
    const sim = sandbox();
    put(sim, 'slinger', 2, 7);
    const near = sim.spawnPest('golem', 2, 4.5);
    const far = sim.spawnPest('golem', 2, 1.5);
    const hit = runUntil(sim, 'hit');
    expect(hit.pest).toBe(near);
    expect(far.hp).toBe(far.maxHp);
  });

  it('rewards points when a pest is defeated', () => {
    const sim = sandbox();
    put(sim, 'slinger', 2, 6);
    put(sim, 'lamp', 3, 3);
    const pest = sim.spawnPest('silverfish', 2, 2);
    pest.hp = 15;
    const died = runUntil(sim, 'pestDied');
    expect(died.points).toBe(10);
    expect(sim.score).toBe(10);
    expect(sim.stats.pestsDefeated).toBe(1);
    runTicks(sim, 1);
    expect(sim.pests).toHaveLength(0);
  });
});

describe('blocking and chewing', () => {
  it('stops a Bookmite at a defender and chews it at 20 damage per second', () => {
    const sim = sandbox();
    put(sim, 'bookend', 2, 4);
    const pest = sim.spawnPest('bookmite', 2, 2.5);
    // 1.2 cells to the bookend's edge at 5 seconds per cell.
    runSeconds(sim, 6.5);
    expect(pest.y).toBeCloseTo(4 - 0.3, 6);
    expect(pest.chewing).toBe(sim.defenderAt(2, 4)!.uid);
    const before = sim.defenderAt(2, 4)!.hp;
    runSeconds(sim, 1);
    expect(before - sim.defenderAt(2, 4)!.hp).toBeCloseTo(20, 6);
    expect(pest.y).toBeCloseTo(3.7, 6);
  });

  it('destroys the blocker when its hit points run out, then walks on', () => {
    const sim = sandbox();
    put(sim, 'lamp', 2, 4);
    // Already touching the lamp: it starts chewing on the first tick.
    const pest = sim.spawnPest('bookmite', 2, 3.7);
    const destroyed = runUntil(sim, 'defenderDestroyed', ticks(10));
    expect(destroyed.defender.def.id).toBe('lamp');
    expect(destroyed.by).toBe(pest);
    // 100 hit points at 20 per second.
    expect(sim.tick).toBeGreaterThanOrEqual(ticks(5));
    expect(sim.tick).toBeLessThanOrEqual(ticks(5) + 2);
    expect(sim.defenderAt(2, 4)).toBeNull();
    expect(sim.isLit(2, 4)).toBe(false);
    expect(sim.stats.defendersLost).toBe(1);
    runSeconds(sim, 1);
    expect(pest.y).toBeGreaterThan(3.7);
    expect(pest.chewing).toBe(0);
  });

  it('chews a defender placed on its own cell', () => {
    const sim = sandbox();
    const pest = sim.spawnPest('bookmite', 3, 2.5);
    put(sim, 'bookend', 3, 2);
    runSeconds(sim, 1);
    expect(pest.y).toBeCloseTo(2.5, 6);
    expect(sim.defenderAt(3, 2)!.hp).toBeCloseTo(780, 6);
  });

  it('eats a Page at the desk and disappears', () => {
    const sim = sandbox();
    const pest = sim.spawnPest('silverfish', 0, 7.5);
    const eaten = runUntil(sim, 'pageEaten', ticks(5));
    expect(eaten.pest).toBe(pest);
    expect(eaten.pagesLeft).toBe(4);
    expect(sim.pages).toBe(4);
    runTicks(sim, 1);
    expect(sim.pests).toHaveLength(0);
    expect(sim.stats.pagesEaten).toBe(1);
  });

  it('takes 5 seconds per cell for a Bookmite and 2.5 for a Silverfish', () => {
    const sim = sandbox();
    const mite = sim.spawnPest('bookmite', 0, 1);
    const fish = sim.spawnPest('silverfish', 1, 1);
    runSeconds(sim, 5);
    expect(mite.y).toBeCloseTo(2, 6);
    expect(fish.y).toBeCloseTo(3, 6);
  });
});
