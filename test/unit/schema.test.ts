import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Set GPT_CONTEXT_MEM_HOME to a temp dir BEFORE importing anything that touches paths
const tempDir = mkdtempSync(join(tmpdir(), 'gpt-context-mem-test-'));
process.env.GPT_CONTEXT_MEM_HOME = tempDir;

// Dynamic imports so paths module picks up the env var we just set
const { getDb, closeDb } = await import('../../src/storage/db.js');
const {
  upsertProject,
  insertSession,
  insertObservation,
  getRecentObservations,
  searchObservations,
  upsertSummary,
  getLatestSummary,
} = await import('../../src/storage/queries.js');

afterEach(() => {
  closeDb();
});

afterAll(() => {
  closeDb();
  rmSync(tempDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// 1. getDb() returns a Database instance without throwing
// ---------------------------------------------------------------------------
describe('getDb()', () => {
  it('opens the database without throwing', () => {
    const db = getDb();
    expect(db).toBeDefined();
    expect(typeof db.prepare).toBe('function');
  });
});

// ---------------------------------------------------------------------------
// 2. FTS5 is available
// ---------------------------------------------------------------------------
describe('FTS5 availability', () => {
  it('sqlite_compileoption_used returns 1 for ENABLE_FTS5', () => {
    const db = getDb();
    const row = db
      .prepare("SELECT sqlite_compileoption_used('ENABLE_FTS5') as ok")
      .get() as { ok: number };
    expect(row.ok).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 3. All expected tables exist
// ---------------------------------------------------------------------------
describe('schema tables', () => {
  const expectedTables = [
    'projects',
    'sdk_sessions',
    'observations',
    'session_summaries',
    'pending_messages',
    'user_prompts',
  ];

  it.each(expectedTables)('table %s exists', (tableName) => {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type='table' AND name=?`
      )
      .get(tableName) as { name: string } | undefined;
    expect(row?.name).toBe(tableName);
  });
});

// ---------------------------------------------------------------------------
// 4. observations_fts virtual table exists
// ---------------------------------------------------------------------------
describe('observations_fts virtual table', () => {
  it('exists as a virtual table', () => {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type='table' AND name='observations_fts'`
      )
      .get() as { name: string } | undefined;
    expect(row?.name).toBe('observations_fts');
  });
});

// ---------------------------------------------------------------------------
// 5. upsertProject + insertSession + insertObservation round-trip
// ---------------------------------------------------------------------------
describe('basic round-trip', () => {
  it('inserts a project, session, and observation and retrieves them', () => {
    const cwd = '/tmp/project-round-trip';
    const sessionId = 'session-round-trip-001';

    upsertProject(cwd);
    insertSession(sessionId, cwd, 'gpt-4o', null);

    const obsResult = insertObservation({
      session_id: sessionId,
      cwd,
      type: 'tool_call',
      title: 'Read file foo.ts',
      subtitle: 'src/foo.ts',
      facts_json: '["fact1"]',
      narrative: 'The agent read foo.ts to understand the module.',
      concepts_json: null,
      files_read_json: '["src/foo.ts"]',
      files_modified_json: null,
      content_hash: 'hash-round-trip-001',
      created_at: Date.now(),
    });

    expect(obsResult.inserted).toBe(true);
    expect(typeof obsResult.id === 'number' || typeof obsResult.id === 'bigint').toBe(true);
    expect(Number(obsResult.id)).toBeGreaterThan(0);

    const rows = getRecentObservations(cwd, 10);
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('Read file foo.ts');
    expect(rows[0].session_id).toBe(sessionId);
  });
});

// ---------------------------------------------------------------------------
// 6. Dedup: same session_id + content_hash inserts only once
// ---------------------------------------------------------------------------
describe('observation deduplication', () => {
  it('INSERT OR IGNORE prevents duplicate (session_id, content_hash)', () => {
    const cwd = '/tmp/project-dedup';
    const sessionId = 'session-dedup-001';

    upsertProject(cwd);
    insertSession(sessionId, cwd, null, null);

    const obs = {
      session_id: sessionId,
      cwd,
      type: 'tool_call',
      title: 'Dedup observation',
      facts_json: '[]',
      content_hash: 'hash-dedup-unique',
      created_at: Date.now(),
    };

    insertObservation(obs);
    insertObservation(obs); // second insert — should be ignored

    const rows = getRecentObservations(cwd, 10);
    expect(rows).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// 7. FTS5 search finds an inserted observation by title keyword
// ---------------------------------------------------------------------------
describe('FTS5 search', () => {
  it('searchObservations finds a row matching a title keyword', () => {
    const cwd = '/tmp/project-fts';
    const sessionId = 'session-fts-001';

    upsertProject(cwd);
    insertSession(sessionId, cwd, null, null);

    insertObservation({
      session_id: sessionId,
      cwd,
      type: 'tool_call',
      title: 'Refactored authentication module',
      subtitle: null,
      facts_json: '[]',
      narrative: 'Rewrote the login handler for clarity.',
      concepts_json: null,
      files_read_json: null,
      files_modified_json: null,
      content_hash: 'hash-fts-001',
      created_at: Date.now(),
    });

    const results = searchObservations('authentication', 5);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].title).toBe('Refactored authentication module');
  });
});

// ---------------------------------------------------------------------------
// 8. getLatestSummary: null before insert, row after upsertSummary
// ---------------------------------------------------------------------------
describe('session summaries', () => {
  it('getLatestSummary returns null when no summary exists', () => {
    const cwd = '/tmp/project-summary-empty';
    upsertProject(cwd);

    const result = getLatestSummary(cwd);
    expect(result).toBeNull();
  });

  it('getLatestSummary returns the row after upsertSummary', () => {
    const cwd = '/tmp/project-summary-filled';
    const sessionId = 'session-summary-001';

    upsertProject(cwd);
    insertSession(sessionId, cwd, null, null);

    upsertSummary({
      session_id: sessionId,
      cwd,
      requested: 'Fix auth bug',
      investigated: 'Checked login handler',
      learned: 'Missing null check',
      completed: 'Added null check, tests pass',
      next_steps: 'Deploy to staging',
      files_read_json: null,
      files_modified_json: null,
      created_at: Date.now(),
    });

    const row = getLatestSummary(cwd);
    expect(row).not.toBeNull();
    expect(row!.session_id).toBe(sessionId);
    expect(row!.requested).toBe('Fix auth bug');
    expect(row!.completed).toBe('Added null check, tests pass');
  });
});
