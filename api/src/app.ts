import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import type { ApiConfig } from './config.ts';
import { checkScore, scoreBodySchema, TOP_COUNT, type ScoreInput } from './scores.ts';
import type { RankedScore, ScoreStore } from './store.ts';

export interface BuildAppOptions {
  readonly config: ApiConfig;
  readonly store: ScoreStore;
  /** Log requests as JSON lines. Tests leave this off. */
  readonly logger?: boolean;
}

/** A leaderboard entry as the game sees it. */
export interface PublicScore {
  readonly id: number;
  readonly rank: number;
  readonly name: string;
  readonly score: number;
  readonly wave: number;
  readonly date: string;
}

function toPublic(entry: RankedScore): PublicScore {
  return { id: entry.id, rank: entry.rank, name: entry.name, score: entry.score, wave: entry.wave, date: entry.createdAt };
}

export async function buildApp({ config, store, logger = false }: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: logger ? { level: config.logLevel } : false,
    // Only the nginx container can reach this port (compose does not publish it), and
    // nginx overwrites X-Forwarded-For, so request.ip is the real client address.
    trustProxy: true,
    bodyLimit: 1024,
    ajv: {
      // Reject "12" where a number is expected and unknown fields, instead of
      // silently coercing or dropping them.
      customOptions: { coerceTypes: false, removeAdditional: false, allErrors: false },
    },
  });

  // Client errors keep their message; anything else is logged and reported without details.
  app.setErrorHandler((error: FastifyError, request, reply) => {
    const status = error.statusCode ?? 500;
    if (status >= 400 && status < 500) {
      return reply.code(status).send({ statusCode: status, message: error.message });
    }
    request.log.error(error);
    return reply.code(500).send({ statusCode: 500, message: 'Something went wrong on the server' });
  });

  // Only routes that ask for it (posting scores) are rate limited.
  await app.register(rateLimit, { global: false });

  // The Docker healthcheck calls this every few seconds; keep it out of the info log.
  app.get('/api/health', { logLevel: 'warn' }, async (_request, reply) => {
    if (!store.isHealthy()) {
      return reply.code(503).send({ status: 'error', database: 'unavailable' });
    }
    return { status: 'ok', database: 'ok', uptimeSeconds: Math.round(process.uptime()) };
  });

  app.get('/api/scores', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { scores: store.top(TOP_COUNT).map(toPublic) };
  });

  app.post<{ Body: ScoreInput }>(
    '/api/scores',
    {
      schema: { body: scoreBodySchema },
      config: { rateLimit: { max: config.scorePostLimit, timeWindow: config.scorePostWindowMs } },
    },
    async (request, reply) => {
      const checked = checkScore(request.body);
      if (!checked.ok) {
        return reply.code(400).send({ statusCode: 400, message: checked.message });
      }
      const saved = store.add(checked.value);
      request.log.info({ id: saved.id, rank: saved.rank, score: saved.score, wave: saved.wave }, 'score saved');
      return reply.code(201).send(toPublic(saved));
    },
  );

  return app;
}
