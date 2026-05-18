PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS projects (
  cwd          TEXT PRIMARY KEY,
  first_seen   INTEGER NOT NULL,
  last_seen    INTEGER NOT NULL,
  display_name TEXT
);

CREATE TABLE IF NOT EXISTS sdk_sessions (
  id             TEXT PRIMARY KEY,
  cwd            TEXT NOT NULL REFERENCES projects(cwd),
  model          TEXT,
  started_at     INTEGER NOT NULL,
  ended_at       INTEGER,
  status         TEXT NOT NULL DEFAULT 'open',
  prompt_count   INTEGER NOT NULL DEFAULT 0,
  transcript_path TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_cwd ON sdk_sessions(cwd, started_at DESC);

CREATE TABLE IF NOT EXISTS observations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id    TEXT NOT NULL REFERENCES sdk_sessions(id),
  cwd           TEXT NOT NULL,
  type          TEXT NOT NULL,
  title         TEXT NOT NULL,
  subtitle      TEXT,
  facts_json    TEXT NOT NULL,
  narrative     TEXT,
  concepts_json TEXT,
  files_read_json     TEXT,
  files_modified_json TEXT,
  content_hash  TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  UNIQUE(session_id, content_hash)
);
CREATE INDEX IF NOT EXISTS idx_obs_cwd_time ON observations(cwd, created_at DESC);

CREATE VIRTUAL TABLE IF NOT EXISTS observations_fts USING fts5(
  title, subtitle, narrative, concepts, content='observations', content_rowid='id'
);

CREATE TABLE IF NOT EXISTS session_summaries (
  session_id    TEXT PRIMARY KEY REFERENCES sdk_sessions(id),
  cwd           TEXT NOT NULL,
  requested     TEXT,
  investigated  TEXT,
  learned       TEXT,
  completed     TEXT,
  next_steps    TEXT,
  files_read_json     TEXT,
  files_modified_json TEXT,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pending_messages (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id    TEXT NOT NULL,
  cwd           TEXT NOT NULL,
  payload_json  TEXT NOT NULL,
  claimed_by    INTEGER,
  claimed_at    INTEGER,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pending_unclaimed ON pending_messages(session_id, created_at) WHERE claimed_by IS NULL;

CREATE TABLE IF NOT EXISTS user_prompts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id  TEXT NOT NULL,
  cwd         TEXT NOT NULL,
  prompt      TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
