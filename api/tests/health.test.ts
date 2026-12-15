import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { ScoreStore } from '../src/store.ts';

const opened: { app: FastifyInstance; store: ScoreStore }[] = [];

async function setup(): Promise<{ app: FastifyInstance; store: ScoreStore }> {
  const store = new ScoreStore(':memory:');
  const app = await buildApp({ config: loadConfig({}), store });
  const pair = { app, store };
  opened.push(pair);
  return pair;
}

afterEach(async () => {
  for (const { app, store } of opened.splice(0)) {
    await app.close();
    store.close();
  }
});

describe('GET /api/health', () => {
  it('reports ok when the database answers', async () => {
    const { app } = await setup();
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok', database: 'ok' });
  });

  it('reports 503 when the database is unavailable', async () => {
    const { app, store } = await setup();
    store.close();
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ status: 'error' });
  });
});

describe('loadConfig', () => {
  it('uses safe defaults', () => {
    const config = loadConfig({});
    expect(config.port).toBe(3000);
    expect(config.scorePostLimit).toBe(10);
    expect(config.logLevel).toBe('info');
  });

  it('rejects invalid numbers and log levels', () => {
    expect(() => loadConfig({ PORT: 'eighty' })).toThrow(/PORT/);
    expect(() => loadConfig({ PORT: '70000' })).toThrow(/PORT/);
    expect(() => loadConfig({ LOG_LEVEL: 'loud' })).toThrow(/LOG_LEVEL/);
  });
});
