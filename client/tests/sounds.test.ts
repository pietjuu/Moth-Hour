import { describe, expect, it } from 'vitest';
import { DEFAULT_ATTACK, recipeDuration, SOUND_IDS, SOUNDS, type SoundId } from '../src/audio/sounds';

/** The widest pitch a cue can ask for (see pestPitch in cues.ts). */
const PITCH_RANGE = [0.55, 1.6] as const;

function centsFactor(cents: number): number {
  return Math.pow(2, cents / 1200);
}

describe('sound recipes', () => {
  it.each(SOUND_IDS)('%s is short, gentle and in a range people hear', (id) => {
    const recipe = SOUNDS[id];
    expect(recipe.layers.length).toBeGreaterThan(0);
    const spread = centsFactor(recipe.spread ?? 0);
    for (const layer of recipe.layers) {
      expect(layer.gain).toBeGreaterThan(0);
      expect(layer.gain).toBeLessThanOrEqual(0.4);
      expect(layer.decay).toBeGreaterThan(0);
      expect(layer.attack ?? DEFAULT_ATTACK).toBeGreaterThan(0);
      expect(layer.delay ?? 0).toBeGreaterThanOrEqual(0);
      const frequencies = [layer.from, layer.to ?? layer.from];
      expect(Math.min(...frequencies) * PITCH_RANGE[0] / spread).toBeGreaterThanOrEqual(20);
      expect(Math.max(...frequencies) * PITCH_RANGE[1] * spread).toBeLessThan(16_000);
    }
    expect(recipeDuration(recipe)).toBeLessThanOrEqual(2.5);
    expect(recipe.gap).toBeGreaterThanOrEqual(0);
  });

  it('keeps menu sounds short, so they never trail behind a press', () => {
    for (const id of ['click', 'select', 'cancel', 'denied'] satisfies SoundId[]) {
      expect(recipeDuration(SOUNDS[id])).toBeLessThan(0.25);
    }
  });

  it('times a sound by its slowest layer', () => {
    const duration = recipeDuration({
      gap: 0,
      priority: 'low',
      layers: [
        { kind: 'tone', wave: 'sine', from: 440, decay: 0.2, gain: 0.1 },
        { kind: 'noise', filter: 'lowpass', from: 500, delay: 0.3, attack: 0.01, decay: 0.1, gain: 0.1 },
      ],
    });
    expect(duration).toBeCloseTo(0.41, 6);
  });

  it('lets the constant clatter give way before the sounds that matter', () => {
    for (const id of ['shoot', 'hit', 'hitDark', 'staple', 'flutter'] satisfies SoundId[]) {
      expect(SOUNDS[id].priority).toBe('low');
    }
    for (const id of ['pageEaten', 'lampOut', 'win', 'lose', 'waveStart', 'bossWave', 'click', 'denied'] satisfies SoundId[]) {
      expect(SOUNDS[id].priority).toBe('high');
    }
  });

  it('spaces out the sounds a busy board repeats', () => {
    for (const id of ['shoot', 'hit', 'hitDark', 'staple', 'pestDie', 'ink', 'inkStolen'] satisfies SoundId[]) {
      expect(SOUNDS[id].gap).toBeGreaterThanOrEqual(50);
    }
  });
});
