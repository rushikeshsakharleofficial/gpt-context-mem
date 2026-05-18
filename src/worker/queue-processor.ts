import {
  claimPendingMessages,
  deletePendingMessage,
  insertObservation,
  upsertSummary,
  getSessionsWithPendingMessages,
  getRecentPrompts,
  getRecentObservations,
} from '../storage/queries.js';
import { OpenAIProvider } from '../observer/OpenAIProvider.js';
import { buildObservationPrompt, buildSummaryPrompt, type RawToolRecord } from '../observer/prompts.js';
import { parseObservation, parseSummary } from '../observer/parser.js';
import { loadConfig } from '../shared/config.js';
import { logger } from '../shared/logger.js';

// ---------------------------------------------------------------------------
// Payload shapes stored in pending_messages.payload_json
// ---------------------------------------------------------------------------

interface ObservationPayload {
  type: 'observation';
  session_id: string;
  cwd: string;
  tool_name: string;
  tool_input: unknown;
  tool_response: unknown;
}

interface SummarizePayload {
  type: 'summarize';
  session_id: string;
  cwd: string;
  last_assistant_message: string;
}

type PendingPayload = ObservationPayload | SummarizePayload;

// ---------------------------------------------------------------------------
// SessionQueueProcessor
// ---------------------------------------------------------------------------

export class SessionQueueProcessor {
  private running = false;
  private provider: OpenAIProvider | null = null;
  private intervalMs = 2000;

  start(): void {
    this.running = true;
    this.loop().catch((err) => {
      logger.error({ err }, 'queue processor loop crashed unexpectedly');
    });
  }

  stop(): void {
    this.running = false;
  }

  private async loop(): Promise<void> {
    while (this.running) {
      try {
        await this.processBatch();
      } catch (err) {
        logger.error({ err }, 'queue processor error');
      }
      await sleep(this.intervalMs);
    }
  }

  private getProvider(): OpenAIProvider | null {
    if (this.provider) return this.provider;

    const hasKey =
      process.env.OPENAI_API_KEY ||
      // Check the .env file path indirectly — OpenAIProvider handles that internally
      false;

    if (!hasKey) {
      // OpenAIProvider also checks the .env file, so attempt construction
    }

    try {
      const config = loadConfig();
      this.provider = new OpenAIProvider({
        model: config.observer.model,
        max_tokens: config.observer.max_tokens,
      });
      return this.provider;
    } catch (err) {
      logger.warn({ err }, 'OpenAI provider unavailable — skipping LLM processing');
      return null;
    }
  }

  private async processBatch(): Promise<void> {
    const sessionIds = getSessionsWithPendingMessages();
    if (sessionIds.length === 0) return;

    const provider = this.getProvider();

    for (const sessionId of sessionIds) {
      if (!this.running) break;

      // Claim up to 10 pending messages for this session
      let messages;
      try {
        messages = claimPendingMessages(sessionId, process.pid, 10);
      } catch (err) {
        logger.error({ err, sessionId }, 'failed to claim pending messages');
        continue;
      }

      if (messages.length === 0) continue;

      // Parse payloads
      const payloads: Array<{ id: number; payload: PendingPayload }> = [];
      for (const msg of messages) {
        try {
          const payload = JSON.parse(msg.payload_json) as PendingPayload;
          payloads.push({ id: msg.id, payload });
        } catch (err) {
          logger.error({ err, msgId: msg.id }, 'failed to parse pending message payload — deleting');
          try { deletePendingMessage(msg.id); } catch { /* ignore */ }
        }
      }

      // Separate observation vs summarize payloads
      const observationItems = payloads.filter((p) => p.payload.type === 'observation');
      const summarizeItems = payloads.filter((p) => p.payload.type === 'summarize');

      // --- Process observations as a batch ---
      if (observationItems.length > 0) {
        const firstPayload = observationItems[0].payload as ObservationPayload;
        const cwd = firstPayload.cwd;

        if (!provider) {
          logger.warn({ sessionId }, 'no LLM provider — deleting observation messages unprocessed');
          for (const { id } of observationItems) {
            try { deletePendingMessage(id); } catch { /* ignore */ }
          }
        } else {
          const toolRecords: RawToolRecord[] = observationItems.map(({ payload }) => {
            const p = payload as ObservationPayload;
            return {
              tool_name: p.tool_name,
              tool_input: p.tool_input,
              tool_response: p.tool_response,
              cwd: p.cwd,
              session_id: p.session_id,
            };
          });

          try {
            const prompt = buildObservationPrompt(toolRecords);
            const xml = await provider.generateObservation(prompt);
            const parsed = parseObservation(xml);

            insertObservation({
              session_id: sessionId,
              cwd,
              type: parsed.type,
              title: parsed.title,
              subtitle: parsed.subtitle,
              facts_json: JSON.stringify(parsed.facts),
              narrative: parsed.narrative,
              concepts_json: JSON.stringify(parsed.concepts),
              files_read_json: JSON.stringify(parsed.files_read),
              files_modified_json: JSON.stringify(parsed.files_modified),
              content_hash: parsed.content_hash,
              created_at: Date.now(),
            });

            logger.info({ sessionId, title: parsed.title }, 'observation inserted');
          } catch (err) {
            logger.error({ err, sessionId }, 'failed to process observation batch — discarding');
          }

          // Always delete the claimed messages after processing (success or failure)
          for (const { id } of observationItems) {
            try { deletePendingMessage(id); } catch { /* ignore */ }
          }
        }
      }

      // --- Process summarize items ---
      for (const { id, payload } of summarizeItems) {
        const p = payload as SummarizePayload;

        if (!provider) {
          logger.warn({ sessionId }, 'no LLM provider — deleting summarize message unprocessed');
          try { deletePendingMessage(id); } catch { /* ignore */ }
          continue;
        }

        try {
          // Gather recent prompts and observation titles for context
          const recentPrompts = getRecentPrompts(sessionId, 10);
          const recentObs = getRecentObservations(p.cwd, 20);

          const summaryPrompt = buildSummaryPrompt({
            session_id: sessionId,
            cwd: p.cwd,
            last_assistant_message: p.last_assistant_message,
            user_prompts: recentPrompts.map((r) => r.prompt).reverse(),
            observation_titles: recentObs.map((o) => o.title).reverse(),
          });

          const xml = await provider.generateSummary(summaryPrompt);
          const parsed = parseSummary(xml);

          upsertSummary({
            session_id: sessionId,
            cwd: p.cwd,
            requested: parsed.requested,
            investigated: parsed.investigated,
            learned: parsed.learned,
            completed: parsed.completed,
            next_steps: parsed.next_steps,
            files_read_json: JSON.stringify(parsed.files_read),
            files_modified_json: JSON.stringify(parsed.files_modified),
            created_at: Date.now(),
          });

          logger.info({ sessionId }, 'session summary upserted');
        } catch (err) {
          logger.error({ err, sessionId }, 'failed to generate summary — discarding');
        }

        try { deletePendingMessage(id); } catch { /* ignore */ }
      }
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
