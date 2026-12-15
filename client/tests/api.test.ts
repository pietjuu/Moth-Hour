import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatScore } from '../src/format';
import { ApiError, describeFailure, fetchScores, isApiHealthy, parseEntry, submitScore } from '../src/net/api';

/** Replaces fetch with one that answers every request with `status` and `body` (or fails like a network error). */
function answer(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fake = vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fake);
  return fake;
}

function offline(): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const entry = { id: 7, rank: 1, name: 'Ada', score: 1240, wave: 12, date: '2026-12-15T10:00:00.000Z' };

describe('leaderboard client', () => {
  it('reads the top scores and drops entries that do not fit', async () => {
    answer(200, { scores: [entry, { ...entry, id: 8, rank: 'two' }, null, { ...entry, id: 9, rank: 2, name: 'Bo' }] });
    const scores = await fetchScores();
    expect(scores.map((s) => s.name)).toEqual(['Ada', 'Bo']);
  });

  it('reports an unusable answer as a failure', async () => {
    answer(200, '<html>not json</html>');
    await expect(fetchScores()).rejects.toBeInstanceOf(ApiError);
  });

  it('reports a missing API as a failure with no status', async () => {
    offline();
    await expect(fetchScores()).rejects.toMatchObject({ status: 0 });
  });

  it('posts a run as JSON and returns the saved entry', async () => {
    const fake = answer(201, { ...entry, rank: 3 });
    const saved = await submitScore({ name: 'Ada', score: 1240, wave: 12 });
    expect(saved.rank).toBe(3);
    const [path, init] = fake.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe('/api/scores');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ name: 'Ada', score: 1240, wave: 12 });
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' });
  });

  it('explains refusals in plain words', async () => {
    answer(429, { statusCode: 429, message: 'Rate limit exceeded, retry in 1 minute' });
    const limited = await submitScore({ name: 'Ada', score: 1, wave: 1 }).catch((error: unknown) => error);
    expect(limited).toMatchObject({ status: 429 });
    expect(describeFailure(limited)).toMatch(/try again in a minute/i);

    answer(400, { statusCode: 400, message: 'name must be 1 to 16 characters' });
    const refused = await submitScore({ name: 'x', score: 1, wave: 1 }).catch((error: unknown) => error);
    expect(describeFailure(refused)).toContain('name must be 1 to 16 characters');

    offline();
    const unreachable = await submitScore({ name: 'Ada', score: 1, wave: 1 }).catch((error: unknown) => error);
    expect(describeFailure(unreachable)).toMatch(/offline/);
  });

  it('treats only a clear "ok" as healthy', async () => {
    answer(200, { status: 'ok', database: 'ok' });
    expect(await isApiHealthy()).toBe(true);
    // nginx answers this way when the API container is down.
    answer(200, { status: 'unavailable' });
    expect(await isApiHealthy()).toBe(false);
    answer(503, { status: 'error' });
    expect(await isApiHealthy()).toBe(false);
    offline();
    expect(await isApiHealthy()).toBe(false);
  });

  it('checks every field of an entry', () => {
    expect(parseEntry(entry)).toEqual(entry);
    expect(parseEntry({ ...entry, score: -5 })).toBeNull();
    expect(parseEntry({ ...entry, wave: 1.5 })).toBeNull();
    expect(parseEntry({ ...entry, name: 5 })).toBeNull();
    expect(parseEntry([entry])).toBeNull();
  });
});

describe('score format', () => {
  it('groups thousands with commas', () => {
    expect(formatScore(0)).toBe('0');
    expect(formatScore(999)).toBe('999');
    expect(formatScore(1240)).toBe('1,240');
    expect(formatScore(1234567)).toBe('1,234,567');
  });
});
