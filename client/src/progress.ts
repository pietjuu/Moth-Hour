/*
 * Saved progress: which nights were won and with how many Pages, the best
 * endless run, the sound setting and the last leaderboard name. It lives in
 * localStorage; anything missing or damaged falls back to a fresh start
 * field by field, and the game keeps working (unsaved) when storage is
 * unavailable, as in some private browsing modes.
 */

export const PROGRESS_KEY = 'moth-hour:progress';
export const PROGRESS_VERSION = 1;
export const MAX_NAME_LENGTH = 16;

export interface NightRecord {
  /** Most Pages kept in a win; 0 if the night was never won. */
  readonly bestPages: number;
  readonly wins: number;
  readonly losses: number;
}

export interface EndlessRecord {
  readonly bestScore: number;
  readonly bestWave: number;
  readonly runs: number;
}

export interface Progress {
  readonly version: number;
  /** Keyed by night id. */
  readonly nights: Readonly<Record<number, NightRecord>>;
  readonly endless: EndlessRecord;
  readonly muted: boolean;
  /** The name last used on the leaderboard, offered again next time. */
  readonly playerName: string;
}

const EMPTY_NIGHT: NightRecord = { bestPages: 0, wins: 0, losses: 0 };

export function defaultProgress(): Progress {
  return {
    version: PROGRESS_VERSION,
    nights: {},
    endless: { bestScore: 0, bestWave: 0, runs: 0 },
    muted: false,
    playerName: '',
  };
}

// ---------------------------------------------------------------- reading

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A whole number from 0 to `max`, or the fallback. */
function count(value: unknown, max: number, fallback = 0): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max ? value : fallback;
}

// Control characters, zero-width spaces, direction overrides and byte order marks
// (the same set the API strips). Joiners stay, so emoji sequences survive.
const INVISIBLE = /[\p{Cc}\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/gu;

/** Cleans a leaderboard name the way the API does, then shortens it to the allowed length. */
export function cleanName(name: string): string {
  const clean = name.normalize('NFC').replace(INVISIBLE, '').replace(/\s+/gu, ' ').trim();
  return Array.from(clean).slice(0, MAX_NAME_LENGTH).join('').trim();
}

/** Turns whatever was stored into valid progress, keeping every field that makes sense. */
export function parseProgress(raw: unknown): Progress {
  const fresh = defaultProgress();
  if (!isRecord(raw)) {
    return fresh;
  }
  const nights: Record<number, NightRecord> = {};
  if (isRecord(raw['nights'])) {
    for (const [key, value] of Object.entries(raw['nights'])) {
      const id = Number(key);
      if (!Number.isInteger(id) || id < 1 || id > 999 || !isRecord(value)) {
        continue;
      }
      nights[id] = {
        bestPages: count(value['bestPages'], 99),
        wins: count(value['wins'], 1e9),
        losses: count(value['losses'], 1e9),
      };
    }
  }
  const endless = isRecord(raw['endless']) ? raw['endless'] : {};
  return {
    version: PROGRESS_VERSION,
    nights,
    endless: {
      bestScore: count(endless['bestScore'], 1e9),
      bestWave: count(endless['bestWave'], 1e6),
      runs: count(endless['runs'], 1e9),
    },
    muted: typeof raw['muted'] === 'boolean' ? raw['muted'] : fresh.muted,
    playerName: typeof raw['playerName'] === 'string' ? cleanName(raw['playerName']) : fresh.playerName,
  };
}

export function nightRecord(progress: Progress, night: number): NightRecord {
  return progress.nights[night] ?? EMPTY_NIGHT;
}

export function hasWon(progress: Progress, night: number): boolean {
  return nightRecord(progress, night).wins > 0;
}

/** Night 1 is always open; every other night opens when the one before it is won. */
export function isNightUnlocked(progress: Progress, night: number): boolean {
  return night <= 1 || hasWon(progress, night - 1);
}

export function isEndlessUnlocked(progress: Progress, unlockAfterNight: number): boolean {
  return unlockAfterNight <= 0 || hasWon(progress, unlockAfterNight);
}

// ---------------------------------------------------------------- changes

export function recordNight(progress: Progress, night: number, won: boolean, pagesLeft: number): Progress {
  const old = nightRecord(progress, night);
  const record: NightRecord = won
    ? { bestPages: Math.max(old.bestPages, pagesLeft), wins: old.wins + 1, losses: old.losses }
    : { ...old, losses: old.losses + 1 };
  return { ...progress, nights: { ...progress.nights, [night]: record } };
}

export function recordEndless(progress: Progress, score: number, wave: number): Progress {
  const old = progress.endless;
  return {
    ...progress,
    endless: {
      bestScore: Math.max(old.bestScore, Math.floor(score)),
      bestWave: Math.max(old.bestWave, Math.floor(wave)),
      runs: old.runs + 1,
    },
  };
}

export function withMuted(progress: Progress, muted: boolean): Progress {
  return { ...progress, muted };
}

export function withPlayerName(progress: Progress, name: string): Progress {
  return { ...progress, playerName: cleanName(name) };
}

// ---------------------------------------------------------------- storage

/** The part of the Web Storage API the store needs. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type ProgressListener = (progress: Progress) => void;

export class ProgressStore {
  readonly #storage: KeyValueStorage | null;
  readonly #listeners = new Set<ProgressListener>();
  #progress: Progress;
  #saved = true;

  constructor(storage: KeyValueStorage | null) {
    this.#storage = storage;
    this.#progress = this.#load();
  }

  get value(): Progress {
    return this.#progress;
  }

  /** False when the last change could not be written (no storage, or it is full). */
  get saved(): boolean {
    return this.#saved;
  }

  update(change: (progress: Progress) => Progress): Progress {
    this.#progress = change(this.#progress);
    this.#save();
    for (const listener of this.#listeners) {
      listener(this.#progress);
    }
    return this.#progress;
  }

  /** Calls `listener` after every change; returns a function that stops it. */
  subscribe(listener: ProgressListener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #load(): Progress {
    if (this.#storage === null) {
      return defaultProgress();
    }
    try {
      const text = this.#storage.getItem(PROGRESS_KEY);
      return text === null ? defaultProgress() : parseProgress(JSON.parse(text));
    } catch {
      return defaultProgress();
    }
  }

  #save(): void {
    if (this.#storage === null) {
      this.#saved = false;
      return;
    }
    try {
      this.#storage.setItem(PROGRESS_KEY, JSON.stringify(this.#progress));
      this.#saved = true;
    } catch {
      this.#saved = false;
    }
  }
}

/** localStorage if it works here, otherwise null (progress then lasts until the tab closes). */
function browserStorage(): KeyValueStorage | null {
  try {
    const storage = globalThis.localStorage;
    if (storage === undefined || storage === null) {
      return null;
    }
    const probe = `${PROGRESS_KEY}:probe`;
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

let shared: ProgressStore | null = null;

/** The progress store for this page. */
export function progressStore(): ProgressStore {
  shared ??= new ProgressStore(browserStorage());
  return shared;
}
