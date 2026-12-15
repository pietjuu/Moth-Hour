import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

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

/**
 * Owns the SQLite connection. Uses Node's built-in node:sqlite module, so the
 * image needs no native addon and builds the same way on x86-64 and ARM64.
 */
export class ScoreStore {
  readonly #db: DatabaseSync;
  #open = true;

  constructor(path: string) {
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true });
    }
    this.#db = new DatabaseSync(path);
    this.#db.exec('PRAGMA journal_mode = WAL;');
    this.#db.exec('PRAGMA synchronous = NORMAL;');
    this.#db.exec('PRAGMA busy_timeout = 2000;');
    this.#db.exec(SCHEMA);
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
