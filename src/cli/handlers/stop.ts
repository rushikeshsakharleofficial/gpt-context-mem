import { parseRolloutFile, extractLastAssistantMessage } from '../../transcripts/codex-rollout.js';
import { WorkerHttpClient, isWorkerUnavailableError } from '../../shared/http-client.js';
import type { NormalizedHookInput, HandlerOutput } from '../adapters/codex.js';

export async function handle(input: NormalizedHookInput): Promise<HandlerOutput> {
  let lastAssistantMessage: string | null = null;

  if (input.transcript_path) {
    try {
      const entries = parseRolloutFile(input.transcript_path);
      lastAssistantMessage = extractLastAssistantMessage(entries);
    } catch {
      // Transcript read failure is non-fatal
    }
  }

  const client = new WorkerHttpClient();
  try {
    await client.post('/api/sessions/summarize', {
      session_id: input.session_id,
      cwd: input.cwd,
      last_assistant_message: lastAssistantMessage ?? '',
      transcript_path: input.transcript_path,
    });
  } catch (err) {
    if (isWorkerUnavailableError(err)) return { continue: true };
    // summarize failures are non-fatal
  }

  return { continue: true };
}
