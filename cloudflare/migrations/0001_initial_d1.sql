-- UniLink 2.0 Cloudflare D1 Schema (SQLite)
-- Individual record storage avoids D1's single-row size limit while staying
-- 100% synchronized with server/db/schema.ts.

CREATE TABLE IF NOT EXISTS unilink_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS unilink_records (
  collection TEXT NOT NULL,
  record_id TEXT NOT NULL,
  university_id TEXT,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (collection, record_id)
);

CREATE INDEX IF NOT EXISTS idx_unilink_records_collection
  ON unilink_records (collection);

CREATE INDEX IF NOT EXISTS idx_unilink_records_university
  ON unilink_records (collection, university_id);

-- Fast indexed session table for WebSocket Durable Object auth checks
CREATE TABLE IF NOT EXISTS unilink_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  family_id TEXT NOT NULL,
  refresh_token_hash TEXT NOT NULL,
  is_revoked INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_unilink_sessions_user
  ON unilink_sessions (user_id);

CREATE INDEX IF NOT EXISTS idx_unilink_sessions_rt_hash
  ON unilink_sessions (refresh_token_hash);

-- Lightweight lookup index for user authentication & suspension checks
CREATE TABLE IF NOT EXISTS unilink_users_index (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL,
  university_id TEXT NOT NULL,
  is_suspended INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_unilink_users_university
  ON unilink_users_index (university_id);
