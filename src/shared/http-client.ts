// ---------------------------------------------------------------------------
// WorkerHttpClient — thin fetch wrapper for hook handlers calling the worker
// ---------------------------------------------------------------------------

export class WorkerHttpClient {
  private baseUrl: string;

  constructor(port = 37788, host = '127.0.0.1') {
    this.baseUrl = `http://${host}:${port}`;
  }

  async get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`);
    if (!res.ok) {
      throw new Error(`Worker HTTP GET ${path} failed: ${res.status} ${res.statusText}`);
    }
    return res.json() as Promise<T>;
  }

  async post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`Worker HTTP POST ${path} failed: ${res.status} ${res.statusText}`);
    }
    return res.json() as Promise<T>;
  }
}

// ---------------------------------------------------------------------------
// Error classification
// ---------------------------------------------------------------------------

export function isWorkerUnavailableError(err: unknown): boolean {
  return (
    err instanceof Error &&
    'code' in err &&
    (err as NodeJS.ErrnoException).code === 'ECONNREFUSED'
  );
}
