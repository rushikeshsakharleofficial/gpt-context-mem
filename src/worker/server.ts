import express from 'express';
import { createServer } from 'node:http';
import { writeFileSync, unlinkSync } from 'node:fs';
import { getDb, closeDb } from '../storage/db.js';
import { paths } from '../shared/paths.js';
import { loadConfig } from '../shared/config.js';
import { logger } from '../shared/logger.js';
import {
  upsertProject,
  insertSession,
  insertUserPrompt,
  enqueuePendingMessage,
  updateSessionStatus,
  searchObservations,
  getRecentObservations,
} from '../storage/queries.js';
import { buildContext } from '../context/ContextBuilder.js';
import { SessionQueueProcessor } from './queue-processor.js';
import { OrphanedSessionFinalizer } from './orphan-finalizer.js';

// ---------------------------------------------------------------------------
// Express app setup
// ---------------------------------------------------------------------------

const app = express();
app.use(express.json());

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

// GET /healthz
app.get('/healthz', (_req, res) => {
  res.json({ ok: true, pid: process.pid, version: '0.1.0' });
});

// GET /api/context/inject?project=<cwd>
app.get('/api/context/inject', (req, res) => {
  try {
    const cwd = req.query['project'] as string | undefined;
    if (!cwd) {
      res.status(400).json({ error: 'missing required query param: project' });
      return;
    }
    const config = loadConfig();
    const result = buildContext({
      cwd,
      maxTokens: config.context.max_tokens_inject,
      observationLimit: 30,
      promptExcerptLimit: 3,
    });
    res.json({ context: result.text, tokens: result.tokens, empty: result.empty });
  } catch (err) {
    logger.error({ err }, 'GET /api/context/inject error');
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/sessions/prompt
app.post('/api/sessions/prompt', (req, res) => {
  try {
    const { session_id, cwd, prompt } = req.body as {
      session_id?: string;
      cwd?: string;
      prompt?: string;
    };
    if (!session_id || !cwd || !prompt) {
      res.status(400).json({ error: 'missing required fields: session_id, cwd, prompt' });
      return;
    }
    insertUserPrompt(session_id, cwd, prompt);
    // Semantic boost (FTS search) is a v2 feature — return empty for now
    res.json({});
  } catch (err) {
    logger.error({ err }, 'POST /api/sessions/prompt error');
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/sessions/observations
app.post('/api/sessions/observations', (req, res) => {
  try {
    const { session_id, cwd, tool_name, tool_input, tool_response } = req.body as {
      session_id?: string;
      cwd?: string;
      tool_name?: string;
      tool_input?: unknown;
      tool_response?: unknown;
    };
    if (!session_id || !cwd || !tool_name) {
      res.status(400).json({ error: 'missing required fields: session_id, cwd, tool_name' });
      return;
    }

    // Ensure project + session exist (catch FK violations gracefully)
    try {
      upsertProject(cwd);
    } catch { /* ignore */ }
    try {
      insertSession(session_id, cwd, null, null);
    } catch { /* session may already exist — FK violation or UNIQUE constraint */ }

    enqueuePendingMessage(session_id, cwd, {
      type: 'observation',
      session_id,
      cwd,
      tool_name,
      tool_input: tool_input ?? null,
      tool_response: tool_response ?? null,
    });

    res.status(202).json({ queued: true });
  } catch (err) {
    logger.error({ err }, 'POST /api/sessions/observations error');
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/sessions/summarize
app.post('/api/sessions/summarize', (req, res) => {
  try {
    const { session_id, cwd, last_assistant_message, transcript_path } = req.body as {
      session_id?: string;
      cwd?: string;
      last_assistant_message?: string;
      transcript_path?: string;
    };
    if (!session_id || !cwd) {
      res.status(400).json({ error: 'missing required fields: session_id, cwd' });
      return;
    }

    try {
      updateSessionStatus(session_id, 'closed');
    } catch { /* session may not exist — ignore */ }

    enqueuePendingMessage(session_id, cwd, {
      type: 'summarize',
      session_id,
      cwd,
      last_assistant_message: last_assistant_message ?? '',
      transcript_path: transcript_path ?? null,
    });

    res.status(202).json({ queued: true });
  } catch (err) {
    logger.error({ err }, 'POST /api/sessions/summarize error');
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /api/search
app.post('/api/search', (req, res) => {
  try {
    const { query, limit } = req.body as { query?: string; limit?: number };
    if (!query) {
      res.status(400).json({ error: 'missing required field: query' });
      return;
    }
    const results = searchObservations(query, limit ?? 10);
    res.json({ results });
  } catch (err) {
    logger.error({ err }, 'POST /api/search error');
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// GET /api/timeline?project=<cwd>&days=<n>
app.get('/api/timeline', (req, res) => {
  try {
    const cwd = req.query['project'] as string | undefined;
    if (!cwd) {
      res.status(400).json({ error: 'missing required query param: project' });
      return;
    }
    const days = parseInt(req.query['days'] as string ?? '7', 10);
    const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;

    const all = getRecentObservations(cwd, 50);
    const observations = all.filter((o) => o.created_at >= cutoffMs);
    res.json({ observations });
  } catch (err) {
    logger.error({ err }, 'GET /api/timeline error');
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// POST /shutdown
app.post('/shutdown', (_req, res) => {
  res.json({ ok: true });
  setImmediate(() => gracefulShutdown(processor));
});

// ---------------------------------------------------------------------------
// Processor reference (needs to be in scope for /shutdown handler)
// ---------------------------------------------------------------------------

let processor: SessionQueueProcessor;

// ---------------------------------------------------------------------------
// Graceful shutdown
// ---------------------------------------------------------------------------

function gracefulShutdown(proc: SessionQueueProcessor): void {
  logger.info('worker shutting down');
  proc.stop();
  try { closeDb(); } catch { /* ignore */ }
  try { unlinkSync(paths.workerPid); } catch { /* ignore */ }
  process.exit(0);
}

// ---------------------------------------------------------------------------
// startWorker
// ---------------------------------------------------------------------------

export async function startWorker(): Promise<void> {
  // 1. Initialize DB
  getDb();

  // 2. Write PID file
  writeFileSync(paths.workerPid, String(process.pid));

  // 3. Start queue processor
  processor = new SessionQueueProcessor();
  processor.start();

  // 4. Run orphan finalizer (one-shot on startup)
  const finalizer = new OrphanedSessionFinalizer();
  finalizer.run().catch((err) => {
    logger.error({ err }, 'orphan finalizer error');
  });

  // 5. Start HTTP server
  const config = loadConfig();
  const host = config.worker.host;
  const port = config.worker.port;

  const server = createServer(app);

  await new Promise<void>((resolve, reject) => {
    server.listen(port, host, () => {
      logger.info({ host, port, pid: process.pid }, 'worker daemon listening');
      resolve();
    });
    server.once('error', reject);
  });

  // 6. Handle shutdown signals
  process.on('SIGTERM', () => gracefulShutdown(processor));
  process.on('SIGINT', () => gracefulShutdown(processor));
}
