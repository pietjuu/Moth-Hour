/*
 * The leaderboard API. Every call has a short timeout and every answer is
 * checked before use, so a slow, missing or misbehaving API can never stall
 * or break the game: callers get a clear failure and carry on offline.
 */

const TIMEOUT_MS = 4000;

export class ApiError extends Error {
  /** HTTP status, or 0 when no answer arrived (offline, timeout, bad JSON). */
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export interface LeaderboardEntry {
  readonly id: number;
  readonly rank: number;
  readonly name: string;
  readonly score: number;
  readonly wave: number;
  /** ISO 8601 time the score was posted. */
  readonly date: string;
}

export interface ScoreSubmission {
  readonly name: string;
  readonly score: number;
  readonly wave: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/** Narrows an untrusted value to a leaderboard entry. */
export function parseEntry(value: unknown): LeaderboardEntry | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, rank, name, score, wave, date } = value;
  if (!isCount(id) || !isCount(rank) || !isCount(score) || !isCount(wave) || typeof name !== 'string' || typeof date !== 'string') {
    return null;
  }
  return { id, rank, name, score, wave, date };
}

/** Narrows an untrusted GET /api/scores answer; entries that do not fit are left out. */
export function parseScores(value: unknown): LeaderboardEntry[] {
  if (!isRecord(value) || !Array.isArray(value['scores'])) {
    throw new ApiError('The leaderboard answered with something unexpected', 0);
  }
  return value['scores'].map(parseEntry).filter((entry): entry is LeaderboardEntry => entry !== null);
}

export async function requestJson(path: string, init: RequestInit = {}): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      signal: controller.signal,
      headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    });
  } catch {
    throw new ApiError('The leaderboard could not be reached', 0);
  } finally {
    clearTimeout(timer);
  }
  let body: unknown = null;
  try {
    const text = await response.text();
    body = text === '' ? null : JSON.parse(text);
  } catch {
    body = null;
  }
  if (!response.ok) {
    const message = isRecord(body) && typeof body['message'] === 'string' ? body['message'] : `HTTP ${response.status}`;
    throw new ApiError(message, response.status);
  }
  return body;
}

/** True when the API and its database answer. Never throws. */
export async function isApiHealthy(): Promise<boolean> {
  try {
    const health = await requestJson('/api/health');
    return isRecord(health) && health['status'] === 'ok';
  } catch {
    return false;
  }
}

/** The top 20, best first. Throws ApiError when the leaderboard is unavailable. */
export async function fetchScores(): Promise<LeaderboardEntry[]> {
  return parseScores(await requestJson('/api/scores'));
}

/** Posts an endless run and returns the saved entry with its rank. Throws ApiError on failure. */
export async function submitScore(submission: ScoreSubmission): Promise<LeaderboardEntry> {
  const saved = parseEntry(await requestJson('/api/scores', { method: 'POST', body: JSON.stringify(submission) }));
  if (saved === null) {
    throw new ApiError('The leaderboard answered with something unexpected', 0);
  }
  return saved;
}

/** A sentence for the player about why a submission failed. */
export function describeFailure(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) {
      return 'Too many scores from here just now. Try again in a minute.';
    }
    if (error.status === 400) {
      return `The leaderboard refused that: ${error.message}.`;
    }
  }
  return 'The leaderboard is offline. Your best run is still saved on this device.';
}
