import type { SoundPriority } from './sounds';

/*
 * Decides whether a sound may start. Two limits keep a crowded board from
 * turning into noise (and from building hundreds of audio nodes a second on a
 * small computer such as a Raspberry Pi):
 *
 * - each sound has a minimum gap between two plays, so sixty pests being hit
 *   at once still make one hit sound per gap;
 * - only so many sounds play at once. Low-priority sounds stop first, normal
 *   ones next; high-priority sounds use the last few voices.
 */

export interface VoiceLimits {
  /** Most sounds playing at once, high priority included. */
  readonly total: number;
  /** Most sounds playing at once when the new one has normal priority. */
  readonly normal: number;
  /** Most sounds playing at once when the new one has low priority. */
  readonly low: number;
}

export const DEFAULT_LIMITS: VoiceLimits = { total: 14, normal: 10, low: 6 };

export class SoundGate {
  readonly #limits: VoiceLimits;
  /** When each sound last started, in ms. */
  readonly #lastStart = new Map<string, number>();
  #voices = 0;

  constructor(limits: VoiceLimits = DEFAULT_LIMITS) {
    this.#limits = limits;
  }

  /** Sounds started and not yet released. */
  get voices(): number {
    return this.#voices;
  }

  /**
   * Whether the sound may start at `now` (ms). When it may, it counts as
   * playing until `release` is called for it.
   */
  tryStart(id: string, now: number, gap: number, priority: SoundPriority): boolean {
    const last = this.#lastStart.get(id);
    if (last !== undefined && now - last < gap) {
      return false;
    }
    if (this.#voices >= this.#limit(priority)) {
      return false;
    }
    this.#lastStart.set(id, now);
    this.#voices++;
    return true;
  }

  /** A sound that started has finished. */
  release(): void {
    this.#voices = Math.max(0, this.#voices - 1);
  }

  #limit(priority: SoundPriority): number {
    switch (priority) {
      case 'low':
        return this.#limits.low;
      case 'normal':
        return this.#limits.normal;
      case 'high':
        return this.#limits.total;
    }
  }
}
