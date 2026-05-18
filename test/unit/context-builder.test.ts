import { describe, it, expect, afterEach, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Set GPT_CONTEXT_MEM_HOME to a temp dir BEFORE importing anything that touches paths
const tempDir = mkdtempSync(join(tmpdir(), 'gpt-context-mem-ctx-test-'));
process.env.GPT_CONTEXT_MEM_HOME = tempDir;

// Dynamic imports so paths module picks up the env var we just set
const { closeDb } = await import('../../src/storage/db.js');
const {
  upsertProject,
  insertSession,
  insertObservation,
  upsertSummary,
  insertUserPrompt,
} = await import('../../src/storage/queries.js');
const { buildContext } = await import('../../src/context/ContextBuilder.js');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let sessionCounter = 0;
let cwdCounter = 0;

function nextSessionId(): string {
  return `session-ctx-${++sessionCounter}`;
}

function nextCwd(): string {
  return `/tmp/ctx-test-project-${++cwdCounter}`;
}

function makeObs(overrides: {
  session_id: string;
  cwd: string;
  type?: string;
  title?: string;
  created_at?: number;
  content_hash?: string;
}) {
  return insertObservation({
    session_id: overrides.session_id,
    cwd: overrides.cwd,
    type: overrides.type ?? 'code',
    title: overrides.title ?? 'Test observation',
    facts_json: '[]',
    content_hash: overrides.content_hash ?? `hash-${Math.random()}`,
    created_at: overrides.created_at ?? Date.now(),
  });
}

// ---------------------------------------------------------------------------
// Cleanup
// ---------------------------------------------------------------------------

afterEach(() => {
  closeDb();
});

afterAll(() => {
  closeDb();
  rmSync(tempDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// 1. empty: true returned when no history exists for a cwd
// ---------------------------------------------------------------------------
describe('buildContext — empty project', () => {
  it('returns empty:true when no observations or summary exist for cwd', () => {
    const cwd = nextCwd();
    const result = buildContext({
      cwd,
      maxTokens: 4000,
      observationLimit: 30,
      promptExcerptLimit: 3,
    });
    expect(result.empty).toBe(true);
    expect(result.text).toBe('');
    expect(result.tokens).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 2. Timeline renders with correct observation titles and type icons
// ---------------------------------------------------------------------------
describe('buildContext — timeline rendering', () => {
  it('includes observation titles and type icons in the timeline', () => {
    const cwd = nextCwd();
    const sessionId = nextSessionId();

    upsertProject(cwd);
    insertSession(sessionId, cwd, 'gpt-4o', null);

    makeObs({ session_id: sessionId, cwd, type: 'code', title: 'Implemented auth module', content_hash: 'h1' });
    makeObs({ session_id: sessionId, cwd, type: 'debug', title: 'Fixed null pointer crash', content_hash: 'h2' });
    makeObs({ session_id: sessionId, cwd, type: 'research', title: 'Researched JWT libraries', content_hash: 'h3' });
    makeObs({ session_id: sessionId, cwd, type: 'config', title: 'Updated tsconfig paths', content_hash: 'h4' });
    makeObs({ session_id: sessionId, cwd, type: 'test', title: 'Added unit tests for auth', content_hash: 'h5' });
    makeObs({ session_id: sessionId, cwd, type: 'refactor', title: 'Refactored query layer', content_hash: 'h6' });
    makeObs({ session_id: sessionId, cwd, type: 'other', title: 'Wrote project notes', content_hash: 'h7' });

    const result = buildContext({
      cwd,
      maxTokens: 4000,
      observationLimit: 30,
      promptExcerptLimit: 3,
    });

    expect(result.empty).toBe(false);
    expect(result.text).toContain('Implemented auth module');
    expect(result.text).toContain('🔧'); // code
    expect(result.text).toContain('🐛'); // debug
    expect(result.text).toContain('🔍'); // research
    expect(result.text).toContain('⚙️'); // config
    expect(result.text).toContain('✅'); // test
    expect(result.text).toContain('♻️'); // refactor
    expect(result.text).toContain('📝'); // other
    expect(result.text).toContain('### Timeline');
  });
});

// ---------------------------------------------------------------------------
// 3. Summary section renders all 5 summary fields
// ---------------------------------------------------------------------------
describe('buildContext — summary section', () => {
  it('renders all 5 summary fields when present', () => {
    const cwd = nextCwd();
    const sessionId = nextSessionId();

    upsertProject(cwd);
    insertSession(sessionId, cwd, null, null);
    makeObs({ session_id: sessionId, cwd, content_hash: 'hs1' });

    upsertSummary({
      session_id: sessionId,
      cwd,
      requested: 'Add user authentication',
      investigated: 'src/auth.ts, src/routes/user.ts',
      learned: 'App uses Passport.js',
      completed: 'Implemented JWT strategy',
      next_steps: 'Add token refresh endpoint',
      created_at: Date.now(),
    });

    const result = buildContext({
      cwd,
      maxTokens: 4000,
      observationLimit: 30,
      promptExcerptLimit: 3,
    });

    expect(result.empty).toBe(false);
    expect(result.text).toContain('### Latest session summary');
    expect(result.text).toContain('**Requested:** Add user authentication');
    expect(result.text).toContain('**Investigated:** src/auth.ts, src/routes/user.ts');
    expect(result.text).toContain('**Learned:** App uses Passport.js');
    expect(result.text).toContain('**Completed:** Implemented JWT strategy');
    expect(result.text).toContain('**Next steps:** Add token refresh endpoint');
  });
});

// ---------------------------------------------------------------------------
// 4. Token budget is respected — with maxTokens: 50, result tokens ≤ 50
// ---------------------------------------------------------------------------
describe('buildContext — token budget', () => {
  it('respects the maxTokens budget', () => {
    const cwd = nextCwd();
    const sessionId = nextSessionId();

    upsertProject(cwd);
    insertSession(sessionId, cwd, null, null);

    // Insert many observations to stress the budget
    for (let i = 0; i < 20; i++) {
      makeObs({
        session_id: sessionId,
        cwd,
        title: `Observation number ${i} with a fairly long title that eats tokens`,
        content_hash: `budget-hash-${i}`,
      });
    }

    const result = buildContext({
      cwd,
      maxTokens: 50,
      observationLimit: 30,
      promptExcerptLimit: 3,
    });

    // tokens should be at or below budget
    expect(result.tokens).toBeLessThanOrEqual(50);
  });
});

// ---------------------------------------------------------------------------
// 5. Very long observation titles are included without crashing
// ---------------------------------------------------------------------------
describe('buildContext — long titles', () => {
  it('handles very long observation titles without crashing', () => {
    const cwd = nextCwd();
    const sessionId = nextSessionId();

    upsertProject(cwd);
    insertSession(sessionId, cwd, null, null);

    const longTitle = 'A'.repeat(500);
    makeObs({ session_id: sessionId, cwd, title: longTitle, content_hash: 'long-title-hash' });

    expect(() =>
      buildContext({
        cwd,
        maxTokens: 4000,
        observationLimit: 30,
        promptExcerptLimit: 3,
      })
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// 6. Multiple observations appear in descending time order (most recent first)
// ---------------------------------------------------------------------------
describe('buildContext — observation ordering', () => {
  it('renders observations most-recent-first', () => {
    const cwd = nextCwd();
    const sessionId = nextSessionId();
    const now = Date.now();

    upsertProject(cwd);
    insertSession(sessionId, cwd, null, null);

    makeObs({ session_id: sessionId, cwd, title: 'Oldest observation', created_at: now - 3000, content_hash: 'ord-h1' });
    makeObs({ session_id: sessionId, cwd, title: 'Middle observation', created_at: now - 2000, content_hash: 'ord-h2' });
    makeObs({ session_id: sessionId, cwd, title: 'Newest observation', created_at: now - 1000, content_hash: 'ord-h3' });

    const result = buildContext({
      cwd,
      maxTokens: 4000,
      observationLimit: 30,
      promptExcerptLimit: 3,
    });

    const newestIdx = result.text.indexOf('Newest observation');
    const middleIdx = result.text.indexOf('Middle observation');
    const oldestIdx = result.text.indexOf('Oldest observation');

    expect(newestIdx).toBeLessThan(middleIdx);
    expect(middleIdx).toBeLessThan(oldestIdx);
  });
});

// ---------------------------------------------------------------------------
// 7. empty: false and non-empty text when observations exist
// ---------------------------------------------------------------------------
describe('buildContext — non-empty result', () => {
  it('returns empty:false and non-empty text when observations exist', () => {
    const cwd = nextCwd();
    const sessionId = nextSessionId();

    upsertProject(cwd);
    insertSession(sessionId, cwd, null, null);
    makeObs({ session_id: sessionId, cwd, title: 'Did some work', content_hash: 'nonempty-h1' });

    const result = buildContext({
      cwd,
      maxTokens: 4000,
      observationLimit: 30,
      promptExcerptLimit: 3,
    });

    expect(result.empty).toBe(false);
    expect(result.text.length).toBeGreaterThan(0);
    expect(result.tokens).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// 8. Previously section renders user prompts
// ---------------------------------------------------------------------------
describe('buildContext — previously section', () => {
  it('renders user prompts in the Previously section', () => {
    const cwd = nextCwd();
    const sessionId = nextSessionId();

    upsertProject(cwd);
    insertSession(sessionId, cwd, null, null);
    makeObs({ session_id: sessionId, cwd, content_hash: 'prev-obs-h1' });

    upsertSummary({
      session_id: sessionId,
      cwd,
      requested: 'Add logging',
      created_at: Date.now(),
    });

    insertUserPrompt(sessionId, cwd, 'Please add structured logging');
    insertUserPrompt(sessionId, cwd, 'Also add request ID tracking');

    const result = buildContext({
      cwd,
      maxTokens: 4000,
      observationLimit: 30,
      promptExcerptLimit: 3,
    });

    expect(result.text).toContain('### Previously');
    expect(result.text).toContain('> Please add structured logging');
    expect(result.text).toContain('> Also add request ID tracking');
  });
});
