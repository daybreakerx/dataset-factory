import Database from 'better-sqlite3'
import { eq } from 'drizzle-orm'
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3'
import { type DataPaths, ensureDataDirs } from '../paths.js'
import * as schema from './schema.js'

export type CoreDb = BetterSQLite3Database<typeof schema>

export interface DbHandle {
  db: CoreDb
  sqlite: Database.Database
  close: () => void
}

const INIT_SQL = `
CREATE TABLE IF NOT EXISTS endpoints (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  model TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  concurrency INTEGER NOT NULL DEFAULT 4,
  timeout_sec INTEGER NOT NULL DEFAULT 60,
  max_tokens INTEGER,
  temperature REAL,
  enable_thinking INTEGER,
  extra_body_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  root_path TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS batches (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  tag TEXT NOT NULL,
  strategy_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'idle',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_batches_workspace ON batches(workspace_id);

CREATE TABLE IF NOT EXISTS batch_items (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  rel_path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  caption TEXT NOT NULL DEFAULT '',
  reasoning TEXT,
  reasoning_ms INTEGER,
  error TEXT NOT NULL DEFAULT '',
  duration_ms INTEGER,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  model_used TEXT,
  strategy_name TEXT,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_batch_items_batch_rel ON batch_items(batch_id, rel_path);
CREATE INDEX IF NOT EXISTS idx_batch_items_status ON batch_items(batch_id, status);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  strategy_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  override_endpoint_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_strategy ON sessions(strategy_id);

CREATE TABLE IF NOT EXISTS session_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  reasoning TEXT,
  reasoning_ms INTEGER,
  image_rel_path TEXT,
  model_used TEXT,
  duration_ms INTEGER,
  suggested_rule TEXT,
  rule_applied INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_session_messages_session ON session_messages(session_id);

CREATE TABLE IF NOT EXISTS eval_configs (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  endpoint_id TEXT,
  dimensions_json TEXT NOT NULL,
  batch_ids_json TEXT NOT NULL DEFAULT '[]',
  low_score_threshold REAL NOT NULL DEFAULT 2.0,
  flag_any_one_point INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS eval_scores (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  rel_path TEXT NOT NULL,
  weighted_score REAL NOT NULL,
  dim_scores_json TEXT NOT NULL,
  has_one_point INTEGER NOT NULL DEFAULT 0,
  comment TEXT NOT NULL DEFAULT '',
  model_used TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_eval_scores_ws_batch_rel ON eval_scores(workspace_id, batch_id, rel_path);
CREATE INDEX IF NOT EXISTS idx_eval_scores_ws ON eval_scores(workspace_id);

CREATE TABLE IF NOT EXISTS eval_reviews (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  rel_path TEXT NOT NULL,
  reviewed INTEGER NOT NULL DEFAULT 0,
  adopted_batch_id TEXT REFERENCES batches(id) ON DELETE SET NULL,
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_eval_reviews_ws_rel ON eval_reviews(workspace_id, rel_path);
`

function ensureColumn(
  sqlite: Database.Database,
  table: string,
  column: string,
  definition: string,
): void {
  const rows = sqlite.pragma(`table_info(${table})`) as Array<{ name: string }>
  if (rows.length === 0) return
  if (!rows.some((r) => r.name === column)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }
}

export function ensureSchemaMigrations(sqlite: Database.Database): void {
  ensureColumn(sqlite, 'endpoints', 'enable_thinking', 'INTEGER')
  ensureColumn(sqlite, 'endpoints', 'extra_body_json', 'TEXT')
  ensureColumn(sqlite, 'session_messages', 'reasoning', 'TEXT')
  ensureColumn(sqlite, 'session_messages', 'reasoning_ms', 'INTEGER')
  ensureColumn(sqlite, 'batch_items', 'reasoning', 'TEXT')
  ensureColumn(sqlite, 'batch_items', 'reasoning_ms', 'INTEGER')
}

export function openDatabase(paths: DataPaths): DbHandle {
  ensureDataDirs(paths)
  const sqlite = new Database(paths.dbFile)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')
  sqlite.pragma('busy_timeout = 5000')
  sqlite.exec(INIT_SQL)
  ensureSchemaMigrations(sqlite)

  const db = drizzle(sqlite, { schema })
  recoverInterruptedRuns(db)

  return {
    db,
    sqlite,
    close: () => sqlite.close(),
  }
}

export function recoverInterruptedRuns(db: CoreDb): void {
  const now = new Date().toISOString()
  db.update(schema.batchItems)
    .set({ status: 'queued', reasoning: null, reasoningMs: null, updatedAt: now })
    .where(eq(schema.batchItems.status, 'running'))
    .run()

  db.update(schema.batches)
    .set({ status: 'paused', updatedAt: now })
    .where(eq(schema.batches.status, 'running'))
    .run()
}
