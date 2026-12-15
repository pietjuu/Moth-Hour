/** Small fetch wrapper: the game never waits more than a few seconds on the API. */
const TIMEOUT_MS = 4000;

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(path, {
      ...init,
      signal: controller.signal,
      headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    const text = await response.text();
    const body: unknown = text === '' ? null : JSON.parse(text);
    if (!response.ok) {
      const message =
        typeof body === 'object' && body !== null && 'message' in body && typeof body.message === 'string'
          ? body.message
          : `HTTP ${response.status}`;
      throw new ApiError(message, response.status);
    }
    return body as T;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function isApiHealthy(): Promise<boolean> {
  try {
    const health = await requestJson<{ status?: string }>('/api/health');
    return health.status === 'ok';
  } catch {
    return false;
  }
}
