/*
 * Every sound in the game, as a recipe for the synthesizer in synth.ts. Nothing
 * is recorded or downloaded: each recipe stacks a few short layers of either a
 * tone (an oscillator sliding between two pitches) or filtered noise, each with
 * a quick attack and a falling tail. Times are in seconds, frequencies in Hz,
 * gains from 0 to 1 before the master volume.
 */

export type SoundId =
  // menus and the card tray
  | 'click'
  | 'select'
  | 'cancel'
  | 'denied'
  // defenders
  | 'place'
  | 'remove'
  | 'defenderLost'
  | 'ink'
  | 'shoot'
  | 'staple'
  | 'gust'
  | 'lampOn'
  | 'lampOut'
  | 'unlock'
  // pests
  | 'hit'
  | 'hitDark'
  | 'pestDie'
  | 'bossDie'
  | 'split'
  | 'flutter'
  | 'inkStolen'
  | 'pageEaten'
  // the night
  | 'waveStart'
  | 'bossWave'
  | 'waveCleared'
  | 'win'
  | 'lose';

/**
 * Who gives way when many sounds play at once: low-priority sounds (the
 * constant clatter of shots and hits) stop first, high-priority ones (a page
 * lost, the end of the night, menu clicks) always find room.
 */
export type SoundPriority = 'low' | 'normal' | 'high';

interface LayerBase {
  /** Seconds after the sound starts. */
  readonly delay?: number;
  /** Seconds to rise to full volume. */
  readonly attack?: number;
  /** Seconds to fade out after the attack. */
  readonly decay: number;
  /** Peak volume, 0 to 1. */
  readonly gain: number;
}

export interface ToneLayer extends LayerBase {
  readonly kind: 'tone';
  readonly wave: 'sine' | 'triangle' | 'square' | 'sawtooth';
  /** Starting pitch. */
  readonly from: number;
  /** Pitch it slides to over the layer. */
  readonly to?: number;
  /** Optional low-pass cutoff to soften bright waves. */
  readonly lowpass?: number;
}

export interface NoiseLayer extends LayerBase {
  readonly kind: 'noise';
  readonly filter: 'lowpass' | 'highpass' | 'bandpass';
  /** Filter frequency at the start. */
  readonly from: number;
  /** Filter frequency it sweeps to over the layer. */
  readonly to?: number;
  /** Filter resonance. */
  readonly q?: number;
}

export type SoundLayer = ToneLayer | NoiseLayer;

export interface SoundRecipe {
  readonly layers: readonly SoundLayer[];
  /** Minimum ms between two plays of this sound; closer requests are skipped. */
  readonly gap: number;
  readonly priority: SoundPriority;
  /** Random pitch spread in cents (each play is nudged by up to this much), so repeats do not drone. */
  readonly spread?: number;
}

/** The default attack when a layer does not set one. */
export const DEFAULT_ATTACK = 0.004;

/** Notes used by the chimes and jingles. */
const NOTE = {
  D3: 146.83,
  G3: 196.0,
  D4: 293.66,
  F4: 349.23,
  A4: 440.0,
  C5: 523.25,
  E5: 659.25,
  G5: 783.99,
  B5: 987.77,
  C6: 1046.5,
  E6: 1318.51,
  G6: 1567.98,
} as const;

export const SOUNDS: Readonly<Record<SoundId, SoundRecipe>> = {
  // ---------------------------------------------------------------- menus

  // A dry tick, like a pencil tapped on the desk.
  click: {
    priority: 'high',
    gap: 40,
    layers: [
      { kind: 'tone', wave: 'triangle', from: 1400, to: 900, attack: 0.002, decay: 0.05, gain: 0.22 },
      { kind: 'noise', filter: 'highpass', from: 3000, attack: 0.001, decay: 0.02, gain: 0.05 },
    ],
  },
  // A card lifted from the tray: a small rising blip.
  select: {
    priority: 'high',
    gap: 40,
    layers: [
      { kind: 'tone', wave: 'sine', from: 660, to: 990, attack: 0.005, decay: 0.09, gain: 0.2 },
      { kind: 'tone', wave: 'triangle', from: 1320, delay: 0.03, decay: 0.06, gain: 0.05 },
    ],
  },
  // The card put back.
  cancel: {
    priority: 'high',
    gap: 40,
    layers: [{ kind: 'tone', wave: 'sine', from: 700, to: 470, attack: 0.005, decay: 0.08, gain: 0.15 }],
  },
  // A low double buzz: not enough Ink, still cooling down, cell taken.
  denied: {
    priority: 'high',
    gap: 160,
    layers: [
      { kind: 'tone', wave: 'square', from: 190, to: 170, lowpass: 900, attack: 0.004, decay: 0.07, gain: 0.1 },
      { kind: 'tone', wave: 'square', from: 165, to: 150, lowpass: 900, delay: 0.09, attack: 0.004, decay: 0.09, gain: 0.1 },
    ],
  },

  // ---------------------------------------------------------------- defenders

  // Something set down on the floorboards: a soft wooden knock.
  place: {
    priority: 'high',
    gap: 60,
    spread: 40,
    layers: [
      { kind: 'tone', wave: 'sine', from: 220, to: 110, attack: 0.003, decay: 0.14, gain: 0.34 },
      { kind: 'noise', filter: 'lowpass', from: 1200, to: 400, attack: 0.002, decay: 0.06, gain: 0.14 },
    ],
  },
  // Picked back up, with a glint for the Ink refunded.
  remove: {
    priority: 'high',
    gap: 60,
    layers: [
      { kind: 'tone', wave: 'triangle', from: 300, to: 600, attack: 0.004, decay: 0.12, gain: 0.16 },
      { kind: 'tone', wave: 'sine', from: 900, to: 1300, delay: 0.05, decay: 0.08, gain: 0.08 },
    ],
  },
  // Chewed to scraps: a crunch that falls away.
  defenderLost: {
    priority: 'normal',
    gap: 120,
    spread: 60,
    layers: [
      { kind: 'noise', filter: 'bandpass', from: 900, to: 300, q: 1.2, attack: 0.005, decay: 0.28, gain: 0.3 },
      { kind: 'tone', wave: 'sawtooth', from: 120, to: 60, lowpass: 500, attack: 0.004, decay: 0.2, gain: 0.12 },
    ],
  },
  // An inkwell brimming over: two bubbles.
  ink: {
    priority: 'normal',
    gap: 150,
    spread: 60,
    layers: [
      { kind: 'tone', wave: 'sine', from: 420, to: 840, attack: 0.005, decay: 0.1, gain: 0.15 },
      { kind: 'tone', wave: 'sine', from: 630, to: 1260, delay: 0.06, attack: 0.005, decay: 0.09, gain: 0.09 },
    ],
  },
  // A rubber band let go.
  shoot: {
    priority: 'low',
    gap: 70,
    spread: 80,
    layers: [
      { kind: 'tone', wave: 'triangle', from: 520, to: 260, attack: 0.002, decay: 0.09, gain: 0.11 },
      { kind: 'noise', filter: 'highpass', from: 2500, attack: 0.001, decay: 0.025, gain: 0.04 },
    ],
  },
  // The stapler's bite: a snap, then the thump of the arm.
  staple: {
    priority: 'low',
    gap: 90,
    spread: 50,
    layers: [
      { kind: 'noise', filter: 'highpass', from: 3500, attack: 0.001, decay: 0.03, gain: 0.14 },
      { kind: 'tone', wave: 'square', from: 1100, to: 700, lowpass: 2400, attack: 0.001, decay: 0.03, gain: 0.06 },
      { kind: 'tone', wave: 'sine', from: 150, to: 90, delay: 0.015, attack: 0.003, decay: 0.06, gain: 0.18 },
    ],
  },
  // The paper fan's whoosh.
  gust: {
    priority: 'normal',
    gap: 200,
    spread: 60,
    layers: [{ kind: 'noise', filter: 'bandpass', from: 400, to: 1600, q: 0.8, attack: 0.06, decay: 0.35, gain: 0.24 }],
  },
  // A lamp coming back on: a warm rising hum.
  lampOn: {
    priority: 'normal',
    gap: 150,
    layers: [
      { kind: 'tone', wave: 'triangle', from: 330, to: 495, attack: 0.04, decay: 0.3, gain: 0.1 },
      { kind: 'tone', wave: 'sine', from: 660, to: 990, delay: 0.05, attack: 0.03, decay: 0.25, gain: 0.05 },
    ],
  },
  // A bulb popping, its buzz sinking away.
  lampOut: {
    priority: 'high',
    gap: 150,
    layers: [
      { kind: 'noise', filter: 'highpass', from: 4000, attack: 0.001, decay: 0.04, gain: 0.18 },
      { kind: 'tone', wave: 'sawtooth', from: 240, to: 60, lowpass: 1500, attack: 0.005, decay: 0.35, gain: 0.1 },
    ],
  },
  // A new defender ready mid-night: three bright sparkles.
  unlock: {
    priority: 'high',
    gap: 200,
    layers: [
      { kind: 'tone', wave: 'sine', from: NOTE.C6, decay: 0.2, gain: 0.08 },
      { kind: 'tone', wave: 'sine', from: NOTE.E6, delay: 0.07, decay: 0.2, gain: 0.08 },
      { kind: 'tone', wave: 'sine', from: NOTE.G6, delay: 0.14, decay: 0.3, gain: 0.08 },
    ],
  },

  // ---------------------------------------------------------------- pests

  // A band striking a pest in the light.
  hit: {
    priority: 'low',
    gap: 60,
    spread: 120,
    layers: [
      { kind: 'noise', filter: 'bandpass', from: 1800, to: 900, q: 1.5, attack: 0.001, decay: 0.05, gain: 0.12 },
      { kind: 'tone', wave: 'sine', from: 260, to: 180, attack: 0.002, decay: 0.05, gain: 0.1 },
    ],
  },
  // The same in the dark: muffled, because it only does half the damage.
  hitDark: {
    priority: 'low',
    gap: 60,
    spread: 120,
    layers: [
      { kind: 'noise', filter: 'lowpass', from: 700, to: 400, attack: 0.001, decay: 0.05, gain: 0.1 },
      { kind: 'tone', wave: 'sine', from: 180, to: 140, attack: 0.002, decay: 0.05, gain: 0.07 },
    ],
  },
  // A pest squashed. Its pitch follows the pest (see cues.ts).
  pestDie: {
    priority: 'normal',
    gap: 70,
    spread: 150,
    layers: [
      { kind: 'tone', wave: 'sine', from: 500, to: 120, attack: 0.002, decay: 0.12, gain: 0.22 },
      { kind: 'noise', filter: 'lowpass', from: 1800, to: 500, attack: 0.001, decay: 0.07, gain: 0.1 },
    ],
  },
  // The boss falls: a long crumble and a bright chord as the library breathes again.
  bossDie: {
    priority: 'high',
    gap: 500,
    layers: [
      { kind: 'noise', filter: 'lowpass', from: 1200, to: 150, attack: 0.01, decay: 1.0, gain: 0.34 },
      { kind: 'tone', wave: 'sine', from: 110, to: 55, attack: 0.01, decay: 0.8, gain: 0.3 },
      { kind: 'tone', wave: 'triangle', from: NOTE.C5, delay: 0.4, attack: 0.01, decay: 0.6, gain: 0.1 },
      { kind: 'tone', wave: 'triangle', from: NOTE.G5, delay: 0.55, attack: 0.01, decay: 0.7, gain: 0.08 },
    ],
  },
  // A golem crumbling into two mites.
  split: {
    priority: 'normal',
    gap: 100,
    layers: [
      { kind: 'noise', filter: 'lowpass', from: 900, to: 200, attack: 0.005, decay: 0.3, gain: 0.25 },
      { kind: 'tone', wave: 'triangle', from: 330, to: 250, delay: 0.05, decay: 0.07, gain: 0.08 },
      { kind: 'tone', wave: 'triangle', from: 392, to: 300, delay: 0.13, decay: 0.07, gain: 0.08 },
    ],
  },
  // A moth changing course: three soft wingbeats.
  flutter: {
    priority: 'low',
    gap: 250,
    spread: 100,
    layers: [
      { kind: 'noise', filter: 'bandpass', from: 1200, q: 4, attack: 0.008, decay: 0.03, gain: 0.18 },
      { kind: 'noise', filter: 'bandpass', from: 1300, q: 4, delay: 0.055, attack: 0.008, decay: 0.03, gain: 0.15 },
      { kind: 'noise', filter: 'bandpass', from: 1100, q: 4, delay: 0.11, attack: 0.008, decay: 0.03, gain: 0.12 },
    ],
  },
  // A leech slurping Ink.
  inkStolen: {
    priority: 'normal',
    gap: 350,
    spread: 60,
    layers: [
      { kind: 'tone', wave: 'sine', from: 900, to: 300, attack: 0.01, decay: 0.22, gain: 0.13 },
      { kind: 'noise', filter: 'bandpass', from: 1500, to: 500, q: 3, attack: 0.01, decay: 0.2, gain: 0.06 },
    ],
  },
  // A page torn from the book on the desk.
  pageEaten: {
    priority: 'high',
    gap: 120,
    layers: [
      { kind: 'noise', filter: 'bandpass', from: 2500, to: 900, q: 0.9, attack: 0.005, decay: 0.22, gain: 0.32 },
      { kind: 'tone', wave: 'sine', from: 140, to: 70, delay: 0.02, attack: 0.004, decay: 0.25, gain: 0.3 },
    ],
  },

  // ---------------------------------------------------------------- the night

  // The library clock: two soft chimes.
  waveStart: {
    priority: 'high',
    gap: 500,
    layers: [
      { kind: 'tone', wave: 'sine', from: NOTE.E5, attack: 0.005, decay: 0.7, gain: 0.15 },
      { kind: 'tone', wave: 'sine', from: NOTE.B5, delay: 0.18, attack: 0.005, decay: 0.8, gain: 0.12 },
      { kind: 'tone', wave: 'sine', from: NOTE.E6, delay: 0.18, attack: 0.005, decay: 0.3, gain: 0.03 },
    ],
  },
  // Something big on the shelves: a deep gong and a rumble.
  bossWave: {
    priority: 'high',
    gap: 500,
    layers: [
      { kind: 'tone', wave: 'sine', from: 98, to: 92, attack: 0.01, decay: 1.6, gain: 0.32 },
      { kind: 'tone', wave: 'sine', from: NOTE.D3, attack: 0.01, decay: 1.2, gain: 0.14 },
      { kind: 'tone', wave: 'triangle', from: NOTE.G3, attack: 0.01, decay: 0.9, gain: 0.06 },
      { kind: 'noise', filter: 'lowpass', from: 300, attack: 0.05, decay: 1.0, gain: 0.12 },
    ],
  },
  // A wave beaten: two notes up.
  waveCleared: {
    priority: 'high',
    gap: 300,
    layers: [
      { kind: 'tone', wave: 'triangle', from: NOTE.C5, attack: 0.005, decay: 0.25, gain: 0.13 },
      { kind: 'tone', wave: 'triangle', from: NOTE.G5, delay: 0.12, attack: 0.005, decay: 0.4, gain: 0.13 },
    ],
  },
  // Dawn: a climbing arpeggio settling on a chord.
  win: {
    priority: 'high',
    gap: 1000,
    layers: [
      { kind: 'tone', wave: 'triangle', from: NOTE.C5, attack: 0.005, decay: 0.5, gain: 0.15 },
      { kind: 'tone', wave: 'triangle', from: NOTE.E5, delay: 0.14, attack: 0.005, decay: 0.5, gain: 0.15 },
      { kind: 'tone', wave: 'triangle', from: NOTE.G5, delay: 0.28, attack: 0.005, decay: 0.5, gain: 0.15 },
      { kind: 'tone', wave: 'triangle', from: NOTE.C6, delay: 0.42, attack: 0.005, decay: 0.7, gain: 0.15 },
      { kind: 'tone', wave: 'sine', from: NOTE.C5, delay: 0.6, attack: 0.03, decay: 1.4, gain: 0.08 },
      { kind: 'tone', wave: 'sine', from: NOTE.E5, delay: 0.6, attack: 0.03, decay: 1.4, gain: 0.07 },
      { kind: 'tone', wave: 'sine', from: NOTE.G5, delay: 0.6, attack: 0.03, decay: 1.4, gain: 0.07 },
    ],
  },
  // The book is eaten: a falling phrase and a low note.
  lose: {
    priority: 'high',
    gap: 1000,
    layers: [
      { kind: 'tone', wave: 'triangle', from: NOTE.A4, attack: 0.005, decay: 0.5, gain: 0.14 },
      { kind: 'tone', wave: 'triangle', from: NOTE.F4, delay: 0.22, attack: 0.005, decay: 0.5, gain: 0.14 },
      { kind: 'tone', wave: 'triangle', from: NOTE.D4, delay: 0.44, attack: 0.005, decay: 0.6, gain: 0.14 },
      { kind: 'tone', wave: 'sine', from: NOTE.D3, to: 130, delay: 0.66, attack: 0.02, decay: 1.2, gain: 0.18 },
    ],
  },
};

export const SOUND_IDS = Object.keys(SOUNDS) as readonly SoundId[];

/** Seconds from the start of a layer to the end of its tail. */
export function layerEnd(layer: SoundLayer): number {
  return (layer.delay ?? 0) + (layer.attack ?? DEFAULT_ATTACK) + layer.decay;
}

/** Seconds from the start of a sound until its last layer has faded. */
export function recipeDuration(recipe: SoundRecipe): number {
  return recipe.layers.reduce((longest, layer) => Math.max(longest, layerEnd(layer)), 0);
}
