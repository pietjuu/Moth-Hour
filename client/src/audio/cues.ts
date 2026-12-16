import type { PestDef, SimEvent } from '../sim/types';
import type { SoundId } from './sounds';

/*
 * Which sound each simulation event makes. Kept free of Web Audio so the
 * choices can be tested: the GameScene turns each tick's events into cues and
 * hands them to the sound engine.
 */

export interface SoundCue {
  readonly id: SoundId;
  /** Pitch multiplier: 2 is an octave up. */
  readonly pitch?: number;
}

/**
 * Small, quick pests squeak higher than big, slow ones. Worked out from the
 * pest's speed and health, so a pest added to pests.json sounds right without
 * touching this file.
 */
export function pestPitch(def: PestDef): number {
  const speed = Math.pow(5 / def.secondsPerCell, 0.35);
  const size = Math.pow(100 / def.hp, 0.15);
  return Math.min(1.6, Math.max(0.55, speed * size));
}

/** The sound for one event, or null for events that stay quiet. */
export function cueForEvent(event: SimEvent): SoundCue | null {
  switch (event.type) {
    case 'placed':
      return { id: 'place' };
    case 'removed':
      return { id: 'remove' };
    case 'defenderDestroyed':
      return { id: 'defenderLost' };
    case 'inkProduced':
      return { id: 'ink' };
    case 'inkStolen':
      return { id: 'inkStolen' };
    case 'shot':
      return { id: 'shoot' };
    case 'staple':
      return { id: 'staple' };
    case 'hit':
      // A staple's bite is already heard as the staple itself.
      if (event.source === 'staple') {
        return null;
      }
      return { id: event.dark ? 'hitDark' : 'hit' };
    case 'gust':
      return { id: 'gust' };
    case 'pestSpawned':
      // Pests arrive quietly; the wave chime announces them.
      return null;
    case 'pestDied':
      return event.pest.def.boss === true ? { id: 'bossDie' } : { id: 'pestDie', pitch: pestPitch(event.pest.def) };
    case 'pestSplit':
      return { id: 'split' };
    case 'pageEaten':
      return { id: 'pageEaten' };
    case 'mothSteered':
      return { id: 'flutter' };
    case 'lampKnockedOut':
      return { id: 'lampOut' };
    case 'lampRestored':
      return { id: 'lampOn' };
    case 'unlocked':
      return { id: 'unlock' };
    case 'waveStarted':
      return { id: event.boss ? 'bossWave' : 'waveStart' };
    case 'waveCleared':
      return { id: 'waveCleared' };
    case 'won':
      return { id: 'win' };
    case 'lost':
      return { id: 'lose' };
  }
}

/**
 * The sounds for a batch of events (one tick, or one player action). Each
 * sound plays at most once per batch, and when the night ends in the batch the
 * last wave's chime gives way to the ending.
 */
export function cuesForEvents(events: readonly SimEvent[]): SoundCue[] {
  const ending = events.some((event) => event.type === 'won' || event.type === 'lost');
  const cues: SoundCue[] = [];
  const seen = new Set<SoundId>();
  for (const event of events) {
    if (ending && event.type === 'waveCleared') {
      continue;
    }
    const cue = cueForEvent(event);
    if (cue === null || seen.has(cue.id)) {
      continue;
    }
    seen.add(cue.id);
    cues.push(cue);
  }
  return cues;
}
