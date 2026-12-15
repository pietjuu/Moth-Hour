const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

export interface ApiConfig {
  /** Interface to bind. Inside Docker this is 0.0.0.0, but the port is never published. */
  readonly host: string;
  readonly port: number;
  /** Path of the SQLite file. In Docker it lives on the named volume mounted at /data. */
  readonly dbPath: string;
  readonly logLevel: LogLevel;
  /** How many scores one client may post per window. */
  readonly scorePostLimit: number;
  readonly scorePostWindowMs: number;
}

type Env = Readonly<Record<string, string | undefined>>;

function readString(env: Env, key: string, fallback: string): string {
  const raw = env[key]?.trim();
  return raw === undefined || raw === '' ? fallback : raw;
}

function readInt(env: Env, key: string, fallback: number, min: number, max: number): number {
  const raw = env[key]?.trim();
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${key} must be a whole number from ${min} to ${max}, got "${raw}"`);
  }
  return value;
}

function readLogLevel(env: Env): LogLevel {
  const raw = readString(env, 'LOG_LEVEL', 'info').toLowerCase();
  const level = LOG_LEVELS.find((candidate) => candidate === raw);
  if (level === undefined) {
    throw new Error(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}, got "${raw}"`);
  }
  return level;
}

export function loadConfig(env: Env = process.env): ApiConfig {
  return {
    host: readString(env, 'HOST', '0.0.0.0'),
    port: readInt(env, 'PORT', 3000, 1, 65535),
    dbPath: readString(env, 'DB_PATH', './data/scores.sqlite'),
    logLevel: readLogLevel(env),
    scorePostLimit: readInt(env, 'SCORE_POST_LIMIT', 10, 1, 10_000),
    scorePostWindowMs: readInt(env, 'SCORE_POST_WINDOW_MS', 60_000, 1_000, 86_400_000),
  };
}
