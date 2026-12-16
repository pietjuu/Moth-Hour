import { describe, expect, it } from 'vitest';
import { cueForEvent, cuesForEvents, pestPitch } from '../src/audio/cues';
import { GAME_DATA } from '../src/sim/data';
import type { PestDef, SimEvent } from '../src/sim/types';
import { put, runSeconds, sandbox } from './support/helpers';

function pestDef(id: string): PestDef {
  const def = GAME_DATA.pestById.get(id);
  if (def === undefined) {
    throw new Error(`No pest ${id}`);
  }
  return def;
}

describe('sound cues', () => {
  it('muffles hits in the dark, where they do half the damage', () => {
    const sim = sandbox();
    const pest = sim.spawnPest('bookmite', 2, 3);
    const dark: SimEvent = { type: 'hit', pest, damage: 10, dark: true, source: 'band' };
    expect(cueForEvent(dark)).toEqual({ id: 'hitDark' });
    expect(cueForEvent({ ...dark, damage: 20, dark: false })).toEqual({ id: 'hit' });
  });

  it('lets the staple itself be the sound of a staple hit', () => {
    const sim = sandbox();
    const pest = sim.spawnPest('bookmite', 2, 3);
    expect(cueForEvent({ type: 'hit', pest, damage: 1, dark: false, source: 'staple' })).toBeNull();
  });

  it('keeps arriving pests quiet; the wave chime announces them', () => {
    const sim = sandbox();
    const pest = sim.spawnPest('bookmite', 2, 3);
    expect(cueForEvent({ type: 'pestSpawned', pest, fromSplit: false })).toBeNull();
    expect(cueForEvent({ type: 'pestSpawned', pest, fromSplit: true })).toBeNull();
  });

  it('gives the boss its own wave and its own fall', () => {
    expect(cueForEvent({ type: 'waveStarted', wave: 5, total: 5, boss: true })).toEqual({ id: 'bossWave' });
    expect(cueForEvent({ type: 'waveStarted', wave: 2, total: 5, boss: false })).toEqual({ id: 'waveStart' });
    const sim = sandbox();
    const boss = GAME_DATA.pests.find((def) => def.boss === true);
    expect(boss).toBeDefined();
    const weevil = sim.spawnPest(boss?.id ?? '', 2, 1);
    expect(cueForEvent({ type: 'pestDied', pest: weevil, points: 0 })).toEqual({ id: 'bossDie' });
    const mite = sim.spawnPest('bookmite', 3, 1);
    expect(cueForEvent({ type: 'pestDied', pest: mite, points: 0 })).toEqual({ id: 'pestDie', pitch: pestPitch(mite.def) });
  });

  it('pitches small quick pests higher than big slow ones', () => {
    expect(pestPitch(pestDef('silverfish'))).toBeGreaterThan(pestPitch(pestDef('bookmite')));
    expect(pestPitch(pestDef('bookmite'))).toBeGreaterThan(pestPitch(pestDef('golem')));
    for (const def of GAME_DATA.pests) {
      expect(pestPitch(def)).toBeGreaterThanOrEqual(0.55);
      expect(pestPitch(def)).toBeLessThanOrEqual(1.6);
    }
  });

  it('turns a real fight into sounds', () => {
    const sim = sandbox();
    put(sim, 'slinger', 2, 7);
    sim.spawnPest('bookmite', 2, 1);
    const events = [...sim.drainEvents(), ...runSeconds(sim, 24)];
    const ids = events.map(cueForEvent).flatMap((cue) => (cue === null ? [] : [cue.id]));
    expect(ids).toContain('place');
    expect(ids).toContain('shoot');
    expect(ids).toContain('hitDark');
    expect(ids).toContain('pestDie');
    expect(ids).not.toContain('hit');
  });

  it('plays each sound once per batch', () => {
    const sim = sandbox();
    const a = sim.spawnPest('bookmite', 1, 3);
    const b = sim.spawnPest('bookmite', 2, 3);
    const cues = cuesForEvents([
      { type: 'hit', pest: a, damage: 20, dark: false, source: 'band' },
      { type: 'hit', pest: b, damage: 20, dark: false, source: 'band' },
      { type: 'hit', pest: b, damage: 10, dark: true, source: 'band' },
    ]);
    expect(cues).toEqual([{ id: 'hit' }, { id: 'hitDark' }]);
  });

  it('lets the ending of the night replace the last wave chime', () => {
    expect(cuesForEvents([{ type: 'waveCleared', wave: 3, bonus: 0 }, { type: 'won' }])).toEqual([{ id: 'win' }]);
    expect(cuesForEvents([{ type: 'waveCleared', wave: 3, bonus: 0 }])).toEqual([{ id: 'waveCleared' }]);
  });
});
