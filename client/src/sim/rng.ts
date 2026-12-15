/**
 * Seeded pseudo-random generator (mulberry32). Small, fast and fully
 * deterministic: the same seed always produces the same sequence, so a night
 * or an endless run can be replayed exactly in tests.
 */
export class Rng {
  #state: number;

  constructor(seed: number) {
    this.#state = seed >>> 0;
  }

  /** Current internal state, so a run can be snapshotted and resumed. */
  get state(): number {
    return this.#state;
  }

  /** Float in [0, 1). */
  next(): number {
    this.#state = (this.#state + 0x6d2b79f5) >>> 0;
    let t = this.#state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Integer in [min, max], both inclusive. */
  int(min: number, max: number): number {
    if (max < min) {
      throw new RangeError(`int(${min}, ${max}): max is below min`);
    }
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** Picks one item, each with probability weight / sum(weights). */
  weighted<T>(items: readonly T[], weightOf: (item: T) => number): T {
    let total = 0;
    for (const item of items) {
      total += weightOf(item);
    }
    if (items.length === 0 || total <= 0) {
      throw new RangeError('weighted(): nothing to pick from');
    }
    let roll = this.next() * total;
    for (const item of items) {
      roll -= weightOf(item);
      if (roll < 0) {
        return item;
      }
    }
    return items[items.length - 1] as T;
  }
}

/** A fresh seed for runs that should differ each time (endless mode). */
export function randomSeed(): number {
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}
