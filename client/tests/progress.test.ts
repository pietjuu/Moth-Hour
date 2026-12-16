import { describe, expect, it } from 'vitest';
import {
  cleanName,
  defaultProgress,
  isEndlessUnlocked,
  isNightUnlocked,
  nightRecord,
  parseProgress,
  PROGRESS_KEY,
  ProgressStore,
  recordEndless,
  recordNight,
  withMuted,
  withPlayerName,
  type KeyValueStorage,
} from '../src/progress';
import { GAME_DATA } from '../src/sim/data';

class MemoryStorage implements KeyValueStorage {
  readonly items = new Map<string, string>();
  failWrites = false;

  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) {
      throw new Error('QuotaExceededError');
    }
    this.items.set(key, value);
  }
}

describe('progress rules', () => {
  it('starts with only night 1 open and endless locked', () => {
    const fresh = defaultProgress();
    expect(isNightUnlocked(fresh, 1)).toBe(true);
    expect(isNightUnlocked(fresh, 2)).toBe(false);
    expect(isEndlessUnlocked(fresh, GAME_DATA.endless.unlockAfterNight)).toBe(false);
  });

  it('opens the next night when one is won, but not when it is lost', () => {
    let progress = recordNight(defaultProgress(), 1, false, 0);
    expect(isNightUnlocked(progress, 2)).toBe(false);
    expect(nightRecord(progress, 1)).toEqual({ bestPages: 0, wins: 0, losses: 1 });
    progress = recordNight(progress, 1, true, 3);
    expect(isNightUnlocked(progress, 2)).toBe(true);
    expect(isNightUnlocked(progress, 3)).toBe(false);
  });

  it('keeps the best Pages across wins', () => {
    let progress = recordNight(defaultProgress(), 2, true, 3);
    progress = recordNight(progress, 2, true, 5);
    progress = recordNight(progress, 2, true, 1);
    expect(nightRecord(progress, 2)).toEqual({ bestPages: 5, wins: 3, losses: 0 });
  });

  it('opens endless mode once night 4 is won', () => {
    expect(GAME_DATA.endless.unlockAfterNight).toBe(4);
    let progress = defaultProgress();
    for (const night of [1, 2, 3]) {
      progress = recordNight(progress, night, true, 5);
    }
    expect(isEndlessUnlocked(progress, 4)).toBe(false);
    progress = recordNight(progress, 4, true, 2);
    expect(isEndlessUnlocked(progress, 4)).toBe(true);
    expect(isEndlessUnlocked(defaultProgress(), 0)).toBe(true);
  });

  it('records the best endless run', () => {
    let progress = recordEndless(defaultProgress(), 1200, 9);
    progress = recordEndless(progress, 800, 12);
    expect(progress.endless).toEqual({ bestScore: 1200, bestWave: 12, runs: 2 });
  });

  it('does not change the progress it was given', () => {
    const before = defaultProgress();
    const after = withMuted(recordNight(before, 1, true, 4), true);
    expect(before.nights).toEqual({});
    expect(before.muted).toBe(false);
    expect(after.muted).toBe(true);
  });

  it('cleans leaderboard names', () => {
    expect(cleanName('  Ada  ')).toBe('Ada');
    expect(cleanName('a\u0000b\u0007c')).toBe('abc');
    expect(cleanName('x'.repeat(40))).toHaveLength(16);
    expect(cleanName('🦋'.repeat(20))).toBe('🦋'.repeat(16));
    expect(cleanName('Moth \t\n  Fan')).toBe('Moth Fan');
    expect(cleanName('Evil\u202Eeman\u200B')).toBe('Evileman');
    expect(withPlayerName(defaultProgress(), ' Moth Fan ').playerName).toBe('Moth Fan');
  });
});

describe('parseProgress', () => {
  it('round-trips through JSON', () => {
    const progress = withPlayerName(withMuted(recordEndless(recordNight(defaultProgress(), 1, true, 4), 500, 6), true), 'Ada');
    expect(parseProgress(JSON.parse(JSON.stringify(progress)))).toEqual(progress);
  });

  it('falls back to a fresh start for anything that is not an object', () => {
    for (const raw of [null, undefined, 42, 'progress', [1, 2], true]) {
      expect(parseProgress(raw)).toEqual(defaultProgress());
    }
  });

  it('keeps good fields and drops bad ones', () => {
    const parsed = parseProgress({
      version: 7,
      nights: { 1: { bestPages: 4, wins: 2, losses: -1 }, two: { wins: 1 }, 0: { wins: 1 }, 3: 'won', 5: { bestPages: 2.5, wins: 1 } },
      endless: { bestScore: 'lots', bestWave: 8, runs: 3 },
      muted: 'yes',
      playerName: 42,
      extra: { anything: true },
    });
    expect(parsed.version).toBe(1);
    expect(parsed.nights).toEqual({ 1: { bestPages: 4, wins: 2, losses: 0 }, 5: { bestPages: 0, wins: 1, losses: 0 } });
    expect(parsed.endless).toEqual({ bestScore: 0, bestWave: 8, runs: 3 });
    expect(parsed.muted).toBe(false);
    expect(parsed.playerName).toBe('');
  });
});

describe('ProgressStore', () => {
  it('saves every change and loads it again', () => {
    const storage = new MemoryStorage();
    const store = new ProgressStore(storage);
    store.update((p) => recordNight(p, 1, true, 5));
    store.update((p) => withMuted(p, true));
    expect(store.saved).toBe(true);
    const again = new ProgressStore(storage);
    expect(again.value).toEqual(store.value);
    expect(isNightUnlocked(again.value, 2)).toBe(true);
    expect(again.value.muted).toBe(true);
  });

  it('starts fresh when the saved text is damaged', () => {
    const storage = new MemoryStorage();
    storage.items.set(PROGRESS_KEY, '{"nights": {"1": ');
    expect(new ProgressStore(storage).value).toEqual(defaultProgress());
  });

  it('keeps playing when storage refuses to write', () => {
    const storage = new MemoryStorage();
    storage.failWrites = true;
    const store = new ProgressStore(storage);
    const progress = store.update((p) => recordNight(p, 1, true, 3));
    expect(isNightUnlocked(progress, 2)).toBe(true);
    expect(store.saved).toBe(false);
  });

  it('works without any storage at all', () => {
    const store = new ProgressStore(null);
    store.update((p) => recordNight(p, 1, true, 3));
    expect(isNightUnlocked(store.value, 2)).toBe(true);
    expect(store.saved).toBe(false);
  });

  it('tells listeners about every change until they stop listening', () => {
    const store = new ProgressStore(null);
    const seen: boolean[] = [];
    const stop = store.subscribe((progress) => seen.push(progress.muted));
    store.update((p) => withMuted(p, true));
    store.update((p) => withMuted(p, false));
    stop();
    store.update((p) => withMuted(p, true));
    expect(seen).toEqual([true, false]);
  });
});
