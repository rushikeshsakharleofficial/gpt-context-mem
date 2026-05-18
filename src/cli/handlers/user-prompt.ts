import { WorkerHttpClient, isWorkerUnavailableError } from '../../shared/http-client.js';
import type { NormalizedHookInput, HandlerOutput } from '../adapters/codex.js';

export async function handle(input: NormalizedHookInput): Promise<HandlerOutput> {
  if (!input.prompt) return { continue: true };

  const client = new WorkerHttpClient();
  try {
    const result = await client.post<{ systemMessage?: string }>(
      '/api/sessions/prompt',
      { session_id: input.session_id, cwd: input.cwd, prompt: input.prompt },
    );
    return {
      continue: true,
      ...(result.systemMessage ? { systemMessage: result.systemMessage } : {}),
    };
  } catch (err) {
    if (isWorkerUnavailableError(err)) return { continue: true };
    throw err;
  }
}
