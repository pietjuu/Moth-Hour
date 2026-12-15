import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLOutputValue, type StatementSync } from 'node:sqlite';
import type { ScoreInput } from './scores.ts';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS scores (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 64),
  score      INTEGER NOT NULL CHECK (score >= 0),
  wave       INTEGER NOT NULL CHECK (wave >= 1),
  created_at TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS scores_by_rank ON scores (score DESC, wave DESC, id ASC);
`;

/** Higher score first, then the deeper wave, then whoever got there first. */
const RANK_ORDER = 'score DESC, wave DESC, id ASC';

/** Only the best this many scores are kept, so the database cannot grow without limit. */
export const DEFAULT_KEEP = 1000;

export interface RankedScore {
  readonly id: number;
  readonly rank: number;
  readonly name: string;
  readonly score: number;
  readonly wave: number;
  /** ISO 8601 time the score was posted. */
  readonly createdAt: string;
}

export interface ScoreStoreOptions {
  /** How many of the best scores to keep. */
  readonly keep?: number;
}

type Row = Record<string, SQLOutputValue>;

function toNumber(value: SQLOutputValue | undefined): number {
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'bigint') {
    return Number(value);
  }
  throw new TypeError(`Expected a number from the database, got ${typeof value}`);
}

function toText(value: SQLOutputValue | undefined): string {
  if (typeof value === 'string') {
    return value;
  }
  throw new TypeError(`Expected text from the database, got ${typeof value}`);
}

/**
 * Owns the SQLite connection. Uses Node's built-in node:sqlite module, so the
 * image needs no native addon and builds the same way on x86-64 and ARM64.
 * Every query is a prepared statement with bound parameters.
 */
export class ScoreStore {
  readonly #db: DatabaseSync;
  readonly #keep: number;
  readonly #top: StatementSync;
  readonly #insert: StatementSync;
  readonly #above: StatementSync;
  readonly #prune: StatementSync;
  readonly #count: StatementSync;
  #open = true;

  constructor(path: string, options: ScoreStoreOptions = {}) {
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true });
    }
    this.#keep = options.keep ?? DEFAULT_KEEP;
    this.#db = new DatabaseSync(path);
    this.#db.exec('PRAGMA journal_mode = WAL;');
    this.#db.exec('PRAGMA synchronous = NORMAL;');
    this.#db.exec('PRAGMA busy_timeout = 2000;');
    this.#db.exec(SCHEMA);
    this.#top = this.#db.prepare(`SELECT id, name, score, wave, created_at FROM scores ORDER BY ${RANK_ORDER} LIMIT ?`);
    this.#insert = this.#db.prepare('INSERT INTO scores (name, score, wave, created_at) VALUES (?, ?, ?, ?)');
    this.#above = this.#db.prepare(
      'SELECT COUNT(*) AS above FROM scores WHERE score > ? OR (score = ? AND wave > ?) OR (score = ? AND wave = ? AND id < ?)',
    );
    this.#prune = this.#db.prepare(`DELETE FROM scores WHERE id IN (SELECT id FROM scores ORDER BY ${RANK_ORDER} LIMIT -1 OFFSET ?)`);
    this.#count = this.#db.prepare('SELECT COUNT(*) AS total FROM scores');
  }

  /** The best `limit` scores, best first. */
  top(limit: number): RankedScore[] {
    return (this.#top.all(limit) as Row[]).map((row, index) => ({
      id: toNumber(row['id']),
      rank: index + 1,
      name: toText(row['name']),
      score: toNumber(row['score']),
      wave: toNumber(row['wave']),
      createdAt: toText(row['created_at']),
    }));
  }

  /** Saves a score (already validated) and returns it with its rank. */
  add(input: ScoreInput, now: Date = new Date()): RankedScore {
    const createdAt = now.toISOString();
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const id = toNumber(this.#insert.run(input.name, input.score, input.wave, createdAt).lastInsertRowid);
      const row = this.#above.get(input.score, input.score, input.wave, input.score, input.wave, id) as Row | undefined;
      const rank = toNumber(row?.['above']) + 1;
      this.#prune.run(this.#keep);
      this.#db.exec('COMMIT');
      return { id, rank, name: input.name, score: input.score, wave: input.wave, createdAt };
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  /** Number of scores stored. */
  count(): number {
    const row = this.#count.get() as Row | undefined;
    return toNumber(row?.['total']);
  }

  /** True when the database answers a trivial query. */
  isHealthy(): boolean {
    if (!this.#open) {
      return false;
    }
    try {
      const row = this.#db.prepare('SELECT 1 AS ok').get();
      return row?.['ok'] === 1;
    } catch {
      return false;
    }
  }

  close(): void {
    if (this.#open) {
      this.#open = false;
      this.#db.close();
    }
  }
}
