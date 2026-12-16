import type { SoundCue } from './cues';
import { SoundGate } from './gate';
import { SOUNDS, type SoundId } from './sounds';
import { createNoiseBuffer, scheduleSound } from './synth';

/*
 * Plays the sound recipes through the Web Audio API.
 *
 * Browsers only let a page start audio after the player has interacted with
 * it, so the audio context is created by `unlock`, which the page calls from
 * its first click, tap or key press; nothing is made before that. The engine
 * keeps the context suspended while the sound is muted or the page is hidden,
 * so a muted game costs no audio processing at all. Every sound goes through
 * one master volume and a compressor, which keeps a busy board from clipping.
 */

export interface SoundEngineOptions {
  readonly muted: boolean;
  /** Makes the audio context; returns null where Web Audio is missing. */
  readonly createContext?: () => AudioContext | null;
  /** Random numbers from 0 to 1, for pitch variation and the noise. */
  readonly random?: () => number;
  readonly gate?: SoundGate;
}

export type SoundState = 'waiting' | 'unsupported' | AudioContextState;

export const MASTER_VOLUME = 1;
/** Seconds to fade the master volume in or out when muting or hiding. */
const FADE_SECONDS = 0.03;
/** Ms to wait for that fade before suspending the context. */
const SUSPEND_DELAY_MS = 80;

/**
 * The chain every sound plays into: a master volume feeding a compressor,
 * which evens out a busy board instead of letting it clip.
 */
export function createMasterChain(context: BaseAudioContext, volume: number): GainNode {
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.knee.value = 12;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.25;
  compressor.connect(context.destination);
  const master = context.createGain();
  master.gain.value = volume;
  master.connect(compressor);
  return master;
}

/** The browser's AudioContext, or null where there is none. */
export function browserAudioContext(): AudioContext | null {
  const scope = globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Context = scope.AudioContext ?? scope.webkitAudioContext;
  if (Context === undefined) {
    return null;
  }
  try {
    return new Context({ latencyHint: 'interactive' });
  } catch {
    return null;
  }
}

export class SoundEngine {
  readonly #createContext: () => AudioContext | null;
  readonly #random: () => number;
  readonly #gate: SoundGate;
  #context: AudioContext | null = null;
  #master: GainNode | null = null;
  #noise: AudioBuffer | null = null;
  #unsupported = false;
  /** Whether the player has interacted with the page yet. */
  #interacted = false;
  #muted: boolean;
  #hidden = false;
  /** True while a resume this engine asked for is under way. */
  #waking = false;
  #suspendTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: SoundEngineOptions) {
    this.#muted = options.muted;
    this.#createContext = options.createContext ?? browserAudioContext;
    this.#random = options.random ?? Math.random;
    this.#gate = options.gate ?? new SoundGate();
  }

  get muted(): boolean {
    return this.#muted;
  }

  /** 'waiting' until the first interaction, then the audio context's state. */
  get state(): SoundState {
    if (this.#unsupported) {
      return 'unsupported';
    }
    return this.#context?.state ?? 'waiting';
  }

  /** Sounds playing now. */
  get voices(): number {
    return this.#gate.voices;
  }

  /**
   * Call from a click, tap or key press: makes the audio context on the first
   * one (unless the sound is muted) and wakes it if the browser put it to sleep.
   */
  unlock(): void {
    this.#interacted = true;
    if (!this.#audible) {
      return;
    }
    if (this.#context === null) {
      this.#create();
      this.#apply();
    } else if (this.#context.state !== 'running') {
      this.#apply();
    }
  }

  setMuted(muted: boolean): void {
    if (muted === this.#muted) {
      return;
    }
    this.#muted = muted;
    this.#apply();
  }

  /** The page was hidden or shown again. */
  setHidden(hidden: boolean): void {
    if (hidden === this.#hidden) {
      return;
    }
    this.#hidden = hidden;
    this.#apply();
  }

  /** Plays a sound now, unless muted, not yet allowed, or held back by the gate. */
  play(id: SoundId, pitch = 1): void {
    const context = this.#context;
    const master = this.#master;
    const noise = this.#noise;
    if (context === null || master === null || noise === null || !this.#audible || !this.#canSchedule(context)) {
      return;
    }
    const recipe = SOUNDS[id];
    const now = context.currentTime;
    if (!this.#gate.tryStart(id, now * 1000, recipe.gap, recipe.priority)) {
      return;
    }
    const spread = recipe.spread ?? 0;
    const cents = spread === 0 ? 0 : (this.#random() * 2 - 1) * spread;
    const last = scheduleSound(context, master, recipe, now, {
      pitch: pitch * Math.pow(2, cents / 1200),
      noise,
      random: this.#random,
    });
    if (last === null) {
      this.#gate.release();
      return;
    }
    last.addEventListener('ended', () => this.#gate.release(), { once: true });
  }

  playCue(cue: SoundCue): void {
    this.play(cue.id, cue.pitch ?? 1);
  }

  playCues(cues: readonly SoundCue[]): void {
    for (const cue of cues) {
      this.playCue(cue);
    }
  }

  get #audible(): boolean {
    return !this.#muted && !this.#hidden;
  }

  /**
   * A running context takes sounds, and so does one that is waking up at
   * the player's request (a new context starting, or sound switched back on):
   * those sounds play the moment it runs, so the click that woke it is heard.
   */
  #canSchedule(context: AudioContext): boolean {
    return context.state === 'running' || (this.#waking && context.state === 'suspended');
  }

  #create(): void {
    if (this.#unsupported) {
      return;
    }
    const context = this.#createContext();
    if (context === null) {
      this.#unsupported = true;
      return;
    }
    this.#context = context;
    this.#master = createMasterChain(context, this.#audible ? MASTER_VOLUME : 0);
    this.#noise = createNoiseBuffer(context, this.#random);
    // A context that starts running while sound is off goes straight back to sleep.
    context.addEventListener('statechange', () => {
      if (!this.#audible && context.state === 'running') {
        this.#apply();
      }
    });
  }

  /** Fades the master volume to match the settings, then runs or suspends the context. */
  #apply(): void {
    if (this.#context === null && this.#audible && this.#interacted) {
      // Sound was switched back on by the player: this is the moment to make the context.
      this.#create();
    }
    const context = this.#context;
    const master = this.#master;
    if (context === null || master === null) {
      return;
    }
    if (this.#suspendTimer !== null) {
      clearTimeout(this.#suspendTimer);
      this.#suspendTimer = null;
    }
    const now = context.currentTime;
    const gain = master.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    if (this.#audible) {
      gain.linearRampToValueAtTime(MASTER_VOLUME, now + FADE_SECONDS);
      if (context.state !== 'running' && context.state !== 'closed') {
        this.#waking = true;
        const settle = (): void => {
          this.#waking = false;
        };
        context.resume().then(settle, settle);
      }
      return;
    }
    gain.linearRampToValueAtTime(0, now + FADE_SECONDS);
    if (context.state === 'running') {
      this.#suspendTimer = setTimeout(() => {
        this.#suspendTimer = null;
        if (!this.#audible && context.state === 'running') {
          context.suspend().catch(() => undefined);
        }
      }, SUSPEND_DELAY_MS);
    }
  }
}
