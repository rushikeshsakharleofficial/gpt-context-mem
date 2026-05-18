// ---------------------------------------------------------------------------
// worker command — manage the background worker daemon
// ---------------------------------------------------------------------------

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function getCliPath(): string {
  return fileURLToPath(new URL('../../cli/index.js', import.meta.url));
}

async function stopWorker(): Promise<boolean> {
  try {
    const res = await fetch('http://127.0.0.1:37788/shutdown', { method: 'POST' });
    return res.ok;
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    if (e.code === 'ECONNREFUSED') return false;
    throw err;
  }
}

function spawnWorker(): number | undefined {
  const cliPath = getCliPath();
  const child = spawn('node', [cliPath, 'worker', 'start'], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  return child.pid;
}

async function getStatus(): Promise<{ pid: number; version: string } | null> {
  try {
    const res = await fetch('http://127.0.0.1:37788/healthz');
    if (!res.ok) return null;
    return res.json() as Promise<{ pid: number; version: string }>;
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    if (e.code === 'ECONNREFUSED') return null;
    throw err;
  }
}

export async function run(subcommand: string): Promise<void> {
  switch (subcommand) {
    case 'start': {
      const pid = spawnWorker();
      console.log(`Worker started${pid !== undefined ? ` (pid ${pid})` : ''}`);
      break;
    }

    case 'stop': {
      const stopped = await stopWorker();
      if (stopped) {
        console.log('Worker stopped.');
      } else {
        console.log('Worker not running.');
      }
      break;
    }

    case 'restart': {
      const stopped = await stopWorker();
      if (stopped) {
        // Give it a moment to cleanly exit
        await new Promise((r) => setTimeout(r, 500));
        console.log('Worker stopped.');
      }
      const pid = spawnWorker();
      console.log(`Worker started${pid !== undefined ? ` (pid ${pid})` : ''}`);
      break;
    }

    case 'status': {
      const status = await getStatus();
      if (status) {
        console.log(JSON.stringify(status, null, 2));
      } else {
        console.log('Worker not running.');
      }
      break;
    }

    default:
      console.log(`Usage: gpt-context-mem worker <start|stop|restart|status>`);
      break;
  }
}
