// ---------------------------------------------------------------------------
// timeline command
// ---------------------------------------------------------------------------

import { WorkerHttpClient, isWorkerUnavailableError } from '../../shared/http-client.js';
import type { ObservationRow } from '../../storage/queries.js';

interface TimelineResponse {
  observations: ObservationRow[];
}

function parseArgs(args: string[]): { project: string; days: number } {
  let project = process.cwd();
  let days = 7;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--project' && i + 1 < args.length) {
      project = args[++i] ?? project;
    } else if (args[i] === '--days' && i + 1 < args.length) {
      days = parseInt(args[++i] ?? '7', 10);
    }
  }

  return { project, days };
}

function formatTimestamp(ms: number): string {
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

export async function run(args: string[]): Promise<void> {
  const { project, days } = parseArgs(args);

  const client = new WorkerHttpClient();

  try {
    const response = await client.get<TimelineResponse>(
      `/api/timeline?project=${encodeURIComponent(project)}&days=${days}`
    );

    const { observations } = response;

    if (!observations || observations.length === 0) {
      console.log(`No observations found for ${project} in the last ${days} days.`);
      return;
    }

    for (const o of observations) {
      const ts = formatTimestamp(o.created_at);
      console.log(`${ts} · [${o.type}] ${o.title}`);
    }
  } catch (err) {
    if (isWorkerUnavailableError(err)) {
      console.error('Worker not running. Start with: gpt-context-mem worker start');
      process.exit(1);
    }
    throw err;
  }
}
