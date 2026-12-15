import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type PublicScore } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { checkScore, cleanName, MAX_POINTS_PER_WAVE } from '../src/scores.ts';
import { ScoreStore } from '../src/store.ts';

const opened: { app: FastifyInstance; store: ScoreStore }[] = [];
const tempDirs: string[] = [];

async function setup(env: Record<string, string> = {}, keep?: number): Promise<{ app: FastifyInstance; store: ScoreStore }> {
  const store = new ScoreStore(':memory:', keep === undefined ? {} : { keep });
  const app = await buildApp({ config: loadConfig({ SCORE_POST_LIMIT: '1000', ...env }), store });
  const pair = { app, store };
  opened.push(pair);
  return pair;
}

afterEach(async () => {
  for (const { app, store } of opened.splice(0)) {
    await app.close();
    store.close();
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function post(app: FastifyInstance, payload: unknown, remoteAddress = '203.0.113.7') {
  return app.inject({ method: 'POST', url: '/api/scores', payload: payload as object, remoteAddress });
}

async function board(app: FastifyInstance): Promise<PublicScore[]> {
  const response = await app.inject({ method: 'GET', url: '/api/scores' });
  expect(response.statusCode).toBe(200);
  return (response.json() as { scores: PublicScore[] }).scores;
}

describe('GET /api/scores', () => {
  it('starts empty and is never cached', async () => {
    const { app } = await setup();
    const response = await app.inject({ method: 'GET', url: '/api/scores' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toEqual({ scores: [] });
  });

  it('ranks by score, then wave, then whoever posted first', async () => {
    const { app } = await setup();
    await post(app, { name: 'Early', score: 500, wave: 5 });
    await post(app, { name: 'Deeper', score: 500, wave: 6 });
    await post(app, { name: 'Best', score: 900, wave: 6 });
    await post(app, { name: 'Late', score: 500, wave: 5 });
    const scores = await board(app);
    expect(scores.map((s) => [s.rank, s.name])).toEqual([
      [1, 'Best'],
      [2, 'Deeper'],
      [3, 'Early'],
      [4, 'Late'],
    ]);
  });

  it('returns the top 20 only', async () => {
    const { app } = await setup();
    for (let i = 1; i <= 25; i++) {
      await post(app, { name: `Player ${i}`, score: i * 10, wave: 3 });
    }
    const scores = await board(app);
    expect(scores).toHaveLength(20);
    expect(scores[0]).toMatchObject({ rank: 1, name: 'Player 25', score: 250 });
    expect(scores[19]).toMatchObject({ rank: 20, name: 'Player 6', score: 60 });
  });
});

describe('POST /api/scores', () => {
  it('saves a score and answers with its rank', async () => {
    const { app } = await setup();
    await post(app, { name: 'Ahead', score: 1000, wave: 9 });
    const response = await post(app, { name: '  Moth   Fan ', score: 420, wave: 7 });
    expect(response.statusCode).toBe(201);
    const saved = response.json() as PublicScore;
    expect(saved).toMatchObject({ rank: 2, name: 'Moth Fan', score: 420, wave: 7 });
    expect(Number.isNaN(Date.parse(saved.date))).toBe(false);
    expect((await board(app)).map((s) => s.id)).toContain(saved.id);
  });

  it('accepts names of 1 to 16 characters, counting emoji as one', async () => {
    const { app } = await setup();
    expect((await post(app, { name: 'Q', score: 1, wave: 1 })).statusCode).toBe(201);
    expect((await post(app, { name: 'Sixteen chars ok', score: 1, wave: 1 })).statusCode).toBe(201);
    expect((await post(app, { name: '🦋'.repeat(16), score: 1, wave: 1 })).statusCode).toBe(201);
  });

  it.each([
    ['an empty name', { name: '', score: 10, wave: 1 }],
    ['a blank name', { name: '    ', score: 10, wave: 1 }],
    ['an invisible name', { name: '​‮\u0007', score: 10, wave: 1 }],
    ['a 17 character name', { name: 'Seventeen chars!!', score: 10, wave: 1 }],
    ['a name that is not text', { name: 42, score: 10, wave: 1 }],
    ['a negative score', { name: 'Ann', score: -1, wave: 1 }],
    ['a fractional score', { name: 'Ann', score: 10.5, wave: 1 }],
    ['a score sent as text', { name: 'Ann', score: '10', wave: 1 }],
    ['a huge score', { name: 'Ann', score: 1e12, wave: 999 }],
    ['wave 0', { name: 'Ann', score: 10, wave: 0 }],
    ['a fractional wave', { name: 'Ann', score: 10, wave: 1.5 }],
    ['wave 1000', { name: 'Ann', score: 10, wave: 1000 }],
    ['a score no wave could give', { name: 'Ann', score: MAX_POINTS_PER_WAVE * 2 + 1, wave: 2 }],
    ['a missing wave', { name: 'Ann', score: 10 }],
    ['an unknown field', { name: 'Ann', score: 10, wave: 1, admin: true }],
  ])('rejects %s', async (_label, payload) => {
    const { app, store } = await setup();
    const response = await post(app, payload);
    expect(response.statusCode).toBe(400);
    expect(typeof (response.json() as { message: unknown }).message).toBe('string');
    expect(store.count()).toBe(0);
  });

  it('rejects bodies that are not JSON objects', async () => {
    const { app } = await setup();
    const form = await app.inject({ method: 'POST', url: '/api/scores', payload: 'name=Ann', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    expect(form.statusCode).toBe(415);
    const text = await app.inject({ method: 'POST', url: '/api/scores', payload: 'name=Ann', headers: { 'content-type': 'text/plain' } });
    expect(text.statusCode).toBe(400);
    const broken = await app.inject({ method: 'POST', url: '/api/scores', payload: '{"name":', headers: { 'content-type': 'application/json' } });
    expect(broken.statusCode).toBe(400);
    const big = await app.inject({ method: 'POST', url: '/api/scores', payload: { name: 'A', score: 1, wave: 1, pad: 'x'.repeat(2000) } });
    expect(big.statusCode).toBe(413);
  });

  it('stores names as plain text, quotes and all', async () => {
    const { app } = await setup();
    const name = "x'); DROP--";
    expect((await post(app, { name, score: 5, wave: 1 })).statusCode).toBe(201);
    expect((await post(app, { name: 'Next', score: 4, wave: 1 })).statusCode).toBe(201);
    expect((await board(app)).map((s) => s.name)).toEqual([name, 'Next']);
  });

  it('limits how often one address can post', async () => {
    const { app } = await setup({ SCORE_POST_LIMIT: '3', SCORE_POST_WINDOW_MS: '60000' });
    for (let i = 0; i < 3; i++) {
      expect((await post(app, { name: 'Spam', score: i, wave: 1 })).statusCode).toBe(201);
    }
    const limited = await post(app, { name: 'Spam', score: 99, wave: 1 });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
    // Another player is not affected, and reading the board is never limited.
    expect((await post(app, { name: 'Other', score: 7, wave: 1 }, '198.51.100.4')).statusCode).toBe(201);
    expect(await board(app)).toHaveLength(4);
  });

  it('takes the client address from the proxy header', async () => {
    const { app } = await setup({ SCORE_POST_LIMIT: '1' });
    const send = (forwarded: string) =>
      app.inject({ method: 'POST', url: '/api/scores', payload: { name: 'P', score: 1, wave: 1 }, remoteAddress: '172.18.0.3', headers: { 'x-forwarded-for': forwarded } });
    expect((await send('203.0.113.1')).statusCode).toBe(201);
    expect((await send('203.0.113.2')).statusCode).toBe(201);
    expect((await send('203.0.113.1')).statusCode).toBe(429);
  });

  it('hides server errors behind a plain message', async () => {
    const { app, store } = await setup();
    store.close();
    const response = await post(app, { name: 'Ann', score: 10, wave: 1 });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ statusCode: 500, message: 'Something went wrong on the server' });
  });
});

describe('score store', () => {
  it('keeps only the best scores', async () => {
    const { app, store } = await setup({}, 5);
    for (let i = 1; i <= 8; i++) {
      await post(app, { name: `P${i}`, score: i, wave: 1 });
    }
    expect(store.count()).toBe(5);
    expect((await board(app)).map((s) => s.score)).toEqual([8, 7, 6, 5, 4]);
  });

  it('keeps scores across restarts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'moth-hour-'));
    tempDirs.push(dir);
    const path = join(dir, 'nested', 'scores.sqlite');
    const first = new ScoreStore(path);
    first.add({ name: 'Keeper', score: 77, wave: 4 });
    first.close();
    const second = new ScoreStore(path);
    expect(second.top(20)).toMatchObject([{ rank: 1, name: 'Keeper', score: 77, wave: 4 }]);
    second.close();
  });
});

describe('score rules', () => {
  it('cleans names', () => {
    expect(cleanName('  Moth \t\n Fan  ')).toBe('Moth Fan');
    expect(cleanName('Evil‮eman')).toBe('Evileman');
    expect(cleanName('Café')).toBe('Café');
    expect(cleanName('👩‍🚀 Ace')).toBe('👩‍🚀 Ace');
  });

  it('caps points per wave', () => {
    expect(checkScore({ name: 'A', score: MAX_POINTS_PER_WAVE * 3, wave: 3 }).ok).toBe(true);
    expect(checkScore({ name: 'A', score: MAX_POINTS_PER_WAVE * 3 + 1, wave: 3 }).ok).toBe(false);
  });
});
