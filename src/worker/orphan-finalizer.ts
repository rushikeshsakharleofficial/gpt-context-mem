import {
  getOpenSessions,
  updateSessionStatus,
  enqueuePendingMessage,
  upsertProject,
} from '../storage/queries.js';
import { parseRolloutFile, extractLastAssistantMessage } from '../transcripts/codex-rollout.js';
import { logger } from '../shared/logger.js';

// ---------------------------------------------------------------------------
// OrphanedSessionFinalizer
// ---------------------------------------------------------------------------

export class OrphanedSessionFinalizer {
  async run(): Promise<void> {
    try {
      const orphans = getOpenSessions(3_600_000); // sessions open for > 1 hour

      if (orphans.length === 0) {
        logger.debug('orphan finalizer: no orphaned sessions found');
        return;
      }

      logger.info({ count: orphans.length }, 'orphan finalizer: processing orphaned sessions');

      for (const session of orphans) {
        try {
          // Mark session as orphaned
          updateSessionStatus(session.id, 'orphaned');

          // Attempt to extract last assistant message from transcript
          let lastAssistantMessage = '';
          if (session.transcript_path) {
            try {
              const entries = parseRolloutFile(session.transcript_path);
              lastAssistantMessage = extractLastAssistantMessage(entries) ?? '';
            } catch (err) {
              logger.debug(
                { err, transcriptPath: session.transcript_path },
                'orphan finalizer: could not read transcript'
              );
            }
          }

          // Ensure project exists before enqueueing
          try {
            upsertProject(session.cwd);
          } catch { /* ignore */ }

          // Enqueue a deferred summary
          enqueuePendingMessage(session.id, session.cwd, {
            type: 'summarize',
            session_id: session.id,
            cwd: session.cwd,
            last_assistant_message: lastAssistantMessage,
          });

          logger.info({ sessionId: session.id }, 'orphan finalizer: enqueued deferred summary');
        } catch (err) {
          logger.error({ err, sessionId: session.id }, 'orphan finalizer: failed to process session');
        }
      }
    } catch (err) {
      logger.error({ err }, 'orphan finalizer: unexpected error');
    }
  }
}
