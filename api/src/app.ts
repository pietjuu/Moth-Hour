import Fastify, { type FastifyInstance } from 'fastify';
import type { ApiConfig } from './config.ts';
import type { ScoreStore } from './store.ts';

export interface BuildAppOptions {
  readonly config: ApiConfig;
  readonly store: ScoreStore;
  /** Log requests as JSON lines. Tests leave this off. */
  readonly logger?: boolean;
}

export async function buildApp({ config, store, logger = false }: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: logger ? { level: config.logLevel } : false,
    // Only the nginx container can reach this port (compose does not publish it),
    // so X-Forwarded-For from nginx carries the real client address.
    trustProxy: true,
    bodyLimit: 1024,
    ajv: {
      // Reject "12" where a number is expected and unknown fields, instead of
      // silently coercing or dropping them.
      customOptions: { coerceTypes: false, removeAdditional: false, allErrors: false },
    },
  });

  // The Docker healthcheck calls this every few seconds; keep it out of the info log.
  app.get('/api/health', { logLevel: 'warn' }, async (_request, reply) => {
    if (!store.isHealthy()) {
      return reply.code(503).send({ status: 'error', database: 'unavailable' });
    }
    return { status: 'ok', database: 'ok', uptimeSeconds: Math.round(process.uptime()) };
  });

  return app;
}
