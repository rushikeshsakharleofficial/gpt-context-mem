import type Database from 'better-sqlite3';
import { getDb } from './db.js';

// ---------------------------------------------------------------------------
// Row types
// ---------------------------------------------------------------------------

export interface SessionRow {
  id: string;
  cwd: string;
  model: string | null;
  started_at: number;
  ended_at: number | null;
  status: 'open' | 'closed' | 'orphaned';
  prompt_count: number;
  transcript_path: string | null;
}

export interface ObservationRow {
  id: number;
  session_id: string;
  cwd: string;
  type: string;
  title: string;
  subtitle: string | null;
  facts_json: string;
  narrative: string | null;
  concepts_json: string | null;
  files_read_json: string | null;
  files_modified_json: string | null;
  content_hash: string;
  created_at: number;
}

export interface InsertObservation {
  session_id: string;
  cwd: string;
  type: string;
  title: string;
  subtitle?: string | null;
  facts_json: string;
  narrative?: string | null;
  concepts_json?: string | null;
  files_read_json?: string | null;
  files_modified_json?: string | null;
  content_hash: string;
  created_at: number;
}

export interface SummaryRow {
  session_id: string;
  cwd: string;
  requested: string | null;
  investigated: string | null;
  learned: string | null;
  completed: string | null;
  next_steps: string | null;
  files_read_json: string | null;
  files_modified_json: string | null;
  created_at: number;
}

export interface InsertSummary {
  session_id: string;
  cwd: string;
  requested?: string | null;
  investigated?: string | null;
  learned?: string | null;
  completed?: string | null;
  next_steps?: string | null;
  files_read_json?: string | null;
  files_modified_json?: string | null;
  created_at: number;
}

export interface PendingMessageRow {
  id: number;
  session_id: string;
  cwd: string;
  payload_json: string;
  claimed_by: number | null;
  claimed_at: number | null;
  created_at: number;
}

export interface UserPromptRow {
  id: number;
  session_id: string;
  cwd: string;
  prompt: string;
  created_at: number;
}

export interface ProjectRow {
  cwd: string;
  first_seen: number;
  last_seen: number;
  display_name: string | null;
}

// ---------------------------------------------------------------------------
// Statement cache — prepared once per DB instance
// ---------------------------------------------------------------------------

let _cachedDb: Database.Database | null = null;

const stmts: {
  upsertProject?: Database.Statement;
  getProject?: Database.Statement;
  insertSession?: Database.Statement;
  getOpenSessions?: Database.Statement;
  updateSessionStatus?: Database.Statement;
  closeSession?: Database.Statement;
  incrementPromptCount?: Database.Statement;
  insertObservation?: Database.Statement;
  getRecentObservations?: Database.Statement;
  searchObservations?: Database.Statement;
  upsertSummary?: Database.Statement;
  getLatestSummary?: Database.Statement;
  enqueuePendingMessage?: Database.Statement;
  deletePendingMessage?: Database.Statement;
  countUnclaimed?: Database.Statement;
  insertUserPrompt?: Database.Statement;
  getRecentPrompts?: Database.Statement;
} = {};

function prepare<T extends keyof typeof stmts>(key: T, sql: string): Database.Statement {
  const db = getDb();
  // Invalidate cache if DB instance changed (e.g., after closeDb in tests)
  if (db !== _cachedDb) {
    for (const k of Object.keys(stmts) as Array<keyof typeof stmts>) {
      delete stmts[k];
    }
    _cachedDb = db;
  }
  if (!stmts[key]) {
    stmts[key] = db.prepare(sql) as Database.Statement;
  }
  return stmts[key]!;
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

export function upsertProject(cwd: string): void {
  const now = Date.now();
  prepare(
    'upsertProject',
    `INSERT INTO projects (cwd, first_seen, last_seen)
     VALUES (?, ?, ?)
     ON CONFLICT(cwd) DO UPDATE SET last_seen = excluded.last_seen`
  ).run(cwd, now, now);
}

export function getProject(cwd: string): ProjectRow | null {
  return (
    prepare(
      'getProject',
      `SELECT * FROM projects WHERE cwd = ?`
    ).get(cwd) as ProjectRow | undefined
  ) ?? null;
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

export function insertSession(
  id: string,
  cwd: string,
  model: string | null,
  transcriptPath: string | null
): void {
  const now = Date.now();
  prepare(
    'insertSession',
    `INSERT INTO sdk_sessions (id, cwd, model, started_at, status, transcript_path)
     VALUES (?, ?, ?, ?, 'open', ?)`
  ).run(id, cwd, model, now, transcriptPath);
}

export function getOpenSessions(olderThanMs: number): SessionRow[] {
  const cutoff = Date.now() - olderThanMs;
  return prepare(
    'getOpenSessions',
    `SELECT * FROM sdk_sessions WHERE status = 'open' AND started_at < ?`
  ).all(cutoff) as SessionRow[];
}

export function updateSessionStatus(
  id: string,
  status: 'open' | 'closed' | 'orphaned'
): void {
  prepare(
    'updateSessionStatus',
    `UPDATE sdk_sessions SET status = ? WHERE id = ?`
  ).run(status, id);
}

export function closeSession(id: string, endedAt: number): void {
  prepare(
    'closeSession',
    `UPDATE sdk_sessions SET status = 'closed', ended_at = ? WHERE id = ?`
  ).run(endedAt, id);
}

export function incrementPromptCount(id: string): void {
  prepare(
    'incrementPromptCount',
    `UPDATE sdk_sessions SET prompt_count = prompt_count + 1 WHERE id = ?`
  ).run(id);
}

// ---------------------------------------------------------------------------
// Observations
// ---------------------------------------------------------------------------

export function insertObservation(obs: InsertObservation): { inserted: boolean; id: number | bigint } {
  const db = getDb();
  const result = prepare(
    'insertObservation',
    `INSERT OR IGNORE INTO observations
       (session_id, cwd, type, title, subtitle, facts_json, narrative,
        concepts_json, files_read_json, files_modified_json, content_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    obs.session_id,
    obs.cwd,
    obs.type,
    obs.title,
    obs.subtitle ?? null,
    obs.facts_json,
    obs.narrative ?? null,
    obs.concepts_json ?? null,
    obs.files_read_json ?? null,
    obs.files_modified_json ?? null,
    obs.content_hash,
    obs.created_at
  );

  if (result.changes === 0) {
    return { inserted: false, id: 0 };
  }

  // Keep FTS index in sync (content table requires manual population)
  const rowid = result.lastInsertRowid;
  if (rowid) {
    db.prepare(
      `INSERT INTO observations_fts(rowid, title, subtitle, narrative, concepts)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      rowid,
      obs.title,
      obs.subtitle ?? null,
      obs.narrative ?? null,
      obs.concepts_json ?? null
    );
  }

  return { inserted: true, id: rowid };
}

export function getRecentObservations(cwd: string, limit: number): ObservationRow[] {
  return prepare(
    'getRecentObservations',
    `SELECT * FROM observations WHERE cwd = ? ORDER BY created_at DESC LIMIT ?`
  ).all(cwd, limit) as ObservationRow[];
}

export function searchObservations(query: string, limit: number): ObservationRow[] {
  return prepare(
    'searchObservations',
    `SELECT o.* FROM observations_fts f
     JOIN observations o ON o.id = f.rowid
     WHERE observations_fts MATCH ?
     ORDER BY rank
     LIMIT ?`
  ).all(query, limit) as ObservationRow[];
}

// ---------------------------------------------------------------------------
// Session summaries
// ---------------------------------------------------------------------------

export function upsertSummary(summary: InsertSummary): void {
  prepare(
    'upsertSummary',
    `INSERT OR REPLACE INTO session_summaries
       (session_id, cwd, requested, investigated, learned, completed,
        next_steps, files_read_json, files_modified_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    summary.session_id,
    summary.cwd,
    summary.requested ?? null,
    summary.investigated ?? null,
    summary.learned ?? null,
    summary.completed ?? null,
    summary.next_steps ?? null,
    summary.files_read_json ?? null,
    summary.files_modified_json ?? null,
    summary.created_at
  );
}

export function getLatestSummary(cwd: string): SummaryRow | null {
  return (
    prepare(
      'getLatestSummary',
      `SELECT * FROM session_summaries WHERE cwd = ? ORDER BY created_at DESC LIMIT 1`
    ).get(cwd) as SummaryRow | undefined
  ) ?? null;
}

// ---------------------------------------------------------------------------
// Pending messages
// ---------------------------------------------------------------------------

export function enqueuePendingMessage(
  sessionId: string,
  cwd: string,
  payload: object
): void {
  const now = Date.now();
  prepare(
    'enqueuePendingMessage',
    `INSERT INTO pending_messages (session_id, cwd, payload_json, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(sessionId, cwd, JSON.stringify(payload), now);
}

export function claimPendingMessages(
  sessionId: string,
  workerPid: number,
  limit: number
): PendingMessageRow[] {
  const db = getDb();
  const claim = db.transaction(() => {
    const rows = db.prepare(
      'SELECT * FROM pending_messages WHERE claimed_by IS NULL AND session_id = ? ORDER BY created_at LIMIT ?'
    ).all(sessionId, limit) as PendingMessageRow[];
    const now = Date.now();
    const update = db.prepare('UPDATE pending_messages SET claimed_by = ?, claimed_at = ? WHERE id = ?');
    for (const row of rows) {
      update.run(workerPid, now, row.id);
    }
    return rows;
  });
  return claim() as PendingMessageRow[];
}

export function deletePendingMessage(id: number): void {
  prepare(
    'deletePendingMessage',
    `DELETE FROM pending_messages WHERE id = ?`
  ).run(id);
}

export function countUnclaimed(): number {
  const row = prepare(
    'countUnclaimed',
    `SELECT COUNT(*) as n FROM pending_messages WHERE claimed_by IS NULL`
  ).get() as { n: number };
  return row.n;
}

export function getSessionsWithPendingMessages(): string[] {
  const db = getDb();
  const rows = db.prepare(
    `SELECT DISTINCT session_id FROM pending_messages WHERE claimed_by IS NULL ORDER BY created_at`
  ).all() as Array<{ session_id: string }>;
  return rows.map((r) => r.session_id);
}

// ---------------------------------------------------------------------------
// User prompts
// ---------------------------------------------------------------------------

export function insertUserPrompt(
  sessionId: string,
  cwd: string,
  prompt: string
): void {
  const now = Date.now();
  prepare(
    'insertUserPrompt',
    `INSERT INTO user_prompts (session_id, cwd, prompt, created_at) VALUES (?, ?, ?, ?)`
  ).run(sessionId, cwd, prompt, now);
}

export function getRecentPrompts(sessionId: string, limit: number): UserPromptRow[] {
  return prepare(
    'getRecentPrompts',
    `SELECT * FROM user_prompts WHERE session_id = ? ORDER BY created_at DESC LIMIT ?`
  ).all(sessionId, limit) as UserPromptRow[];
}
