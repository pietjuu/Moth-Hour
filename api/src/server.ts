import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { ScoreStore } from './store.ts';

const config = loadConfig();
const store = new ScoreStore(config.dbPath);
const app = await buildApp({ config, store, logger: true });

let closing = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (closing) {
    return;
  }
  closing = true;
  app.log.info({ signal }, 'shutting down');
  try {
    await app.close();
  } finally {
    store.close();
  }
  process.exit(0);
}

process.once('SIGTERM', (signal) => void shutdown(signal));
process.once('SIGINT', (signal) => void shutdown(signal));

try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  app.log.error(error, 'failed to start the API');
  store.close();
  process.exit(1);
}
