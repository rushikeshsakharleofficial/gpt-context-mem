// ---------------------------------------------------------------------------
// search command
// ---------------------------------------------------------------------------

import { WorkerHttpClient, isWorkerUnavailableError } from '../../shared/http-client.js';
import type { ObservationRow } from '../../storage/queries.js';

interface SearchResponse {
  results: ObservationRow[];
}

function parseArgs(args: string[]): { query: string; project?: string; limit: number } {
  const remaining: string[] = [];
  let project: string | undefined;
  let limit = 10;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--project' && i + 1 < args.length) {
      project = args[++i];
    } else if (args[i] === '--limit' && i + 1 < args.length) {
      limit = parseInt(args[++i] ?? '10', 10);
    } else {
      remaining.push(args[i] ?? '');
    }
  }

  return { query: remaining.join(' '), project, limit };
}

export async function run(args: string[]): Promise<void> {
  const { query, project, limit } = parseArgs(args);

  if (!query.trim()) {
    console.error('Usage: gpt-context-mem search <query> [--project <cwd>] [--limit <n>]');
    process.exit(1);
  }

  const client = new WorkerHttpClient();

  try {
    const response = await client.post<SearchResponse>('/api/search', {
      query,
      project,
      limit,
    });

    const { results } = response;

    if (!results || results.length === 0) {
      console.log('No results found.');
      return;
    }

    for (const r of results) {
      const subtitle = r.subtitle ? ` — ${r.subtitle}` : '';
      console.log(`[${r.type}] ${r.title}${subtitle}`);
      if (r.narrative) {
        console.log(`  ${r.narrative}`);
      }
      if (r.files_modified_json) {
        try {
          const files = JSON.parse(r.files_modified_json) as string[];
          if (files.length > 0) {
            console.log(`  files: ${files.join(', ')}`);
          }
        } catch {
          // ignore
        }
      }
      console.log();
    }
  } catch (err) {
    if (isWorkerUnavailableError(err)) {
      console.error('Worker not running. Start with: gpt-context-mem worker start');
      process.exit(1);
    }
    throw err;
  }
}
