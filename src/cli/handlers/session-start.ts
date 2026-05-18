import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { WorkerHttpClient, isWorkerUnavailableError } from '../../shared/http-client.js';
import { paths } from '../../shared/paths.js';
import type { NormalizedHookInput, HandlerOutput } from '../adapters/codex.js';

// ---------------------------------------------------------------------------
// ensureWorkerRunning
// ---------------------------------------------------------------------------

async function ensureWorkerRunning(): Promise<void> {
  // Check if worker PID file exists and process is alive
  if (existsSync(paths.workerPid)) {
    try {
      const pidStr = readFileSync(paths.workerPid, 'utf8').trim();
      const pid = parseInt(pidStr, 10);
      if (!isNaN(pid) && pid > 0) {
        // Signal 0 checks if process is alive without killing it
        process.kill(pid, 0);
        // Process is alive — worker is already running
        return;
      }
    } catch {
      // PID file exists but process is not alive, or read failed — fall through to spawn
    }
  }

  // Spawn the worker detached
  const workerEntryPath = join(
    dirname(fileURLToPath(import.meta.url)),
    '../../cli/index.js',
  );

  try {
    const child = spawn('node', [workerEntryPath, 'worker', 'start'], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
  } catch {
    // Spawn failure — log and continue (don't throw)
    return;
  }

  // Poll /healthz every 200ms for up to 2 seconds
  const client = new WorkerHttpClient();
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    await new Promise<void>((resolve) => setTimeout(resolve, 200));
    try {
      await client.get<unknown>('/healthz');
      // Worker is up
      return;
    } catch {
      // Not ready yet — keep polling
    }
  }

  // Failed to confirm worker started — continue anyway (non-fatal)
}

// ---------------------------------------------------------------------------
// handle
// ---------------------------------------------------------------------------

export async function handle(input: NormalizedHookInput): Promise<HandlerOutput> {
  // 1. Ensure worker is running
  await ensureWorkerRunning();

  // 2. Fetch context from worker
  const client = new WorkerHttpClient();
  try {
    const result = await client.get<{ context: string; empty: boolean }>(
      `/api/context/inject?project=${encodeURIComponent(input.cwd)}`,
    );
    if (result.empty || !result.context) {
      return { continue: true };
    }
    return { continue: true, systemMessage: result.context };
  } catch (err) {
    if (isWorkerUnavailableError(err)) return { continue: true };
    throw err;
  }
}
