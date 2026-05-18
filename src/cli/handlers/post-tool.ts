import { WorkerHttpClient, isWorkerUnavailableError } from '../../shared/http-client.js';
import type { NormalizedHookInput, HandlerOutput } from '../adapters/codex.js';

export async function handle(input: NormalizedHookInput): Promise<HandlerOutput> {
  if (!input.tool_name) return { continue: true };

  const client = new WorkerHttpClient();
  try {
    await client.post('/api/sessions/observations', {
      session_id: input.session_id,
      cwd: input.cwd,
      tool_name: input.tool_name,
      tool_input: input.tool_input,
      tool_response: input.tool_response,
    });
  } catch (err) {
    if (!isWorkerUnavailableError(err)) {
      // Non-connection errors: log but don't rethrow (fire-and-forget)
    }
  }
  return { continue: true, suppressOutput: true };
}
