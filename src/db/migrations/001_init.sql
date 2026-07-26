-- Telegram IDs are stored as TEXT: they can exceed the range JavaScript numbers
-- represent exactly, and we never do arithmetic on them.

CREATE TABLE IF NOT EXISTS groups (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  tg_group_id      TEXT    NOT NULL UNIQUE,
  username         TEXT,
  title            TEXT,
  access_hash      TEXT,
  member_count     INTEGER,
  last_scraped_at  TEXT,
  created_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS members (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  tg_user_id    TEXT    NOT NULL UNIQUE,
  access_hash   TEXT,                      -- needed to resolve the peer when DMing later
  username      TEXT,
  first_name    TEXT,
  last_name     TEXT,
  phone         TEXT,
  is_bot        INTEGER NOT NULL DEFAULT 0,
  is_premium    INTEGER NOT NULL DEFAULT 0,
  collected_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_members_username ON members(username);

-- A person can be found in several groups but is only ever stored once.
CREATE TABLE IF NOT EXISTS member_groups (
  member_id      INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  group_id       INTEGER NOT NULL REFERENCES groups(id)  ON DELETE CASCADE,
  first_seen_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (member_id, group_id)
);

CREATE TABLE IF NOT EXISTS message_templates (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  body        TEXT    NOT NULL,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS scrape_jobs (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id       INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  status         TEXT    NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','running','completed','failed')),
  last_offset    INTEGER NOT NULL DEFAULT 0,  -- the crash-resume checkpoint
  total_fetched  INTEGER NOT NULL DEFAULT 0,
  new_members    INTEGER NOT NULL DEFAULT 0,
  error_message  TEXT,
  started_at     TEXT,
  finished_at    TEXT,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS campaigns (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT    NOT NULL,
  group_id       INTEGER NOT NULL REFERENCES groups(id)            ON DELETE CASCADE,
  template_id    INTEGER NOT NULL REFERENCES message_templates(id) ON DELETE RESTRICT,
  status         TEXT    NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','running','paused','completed','failed')),
  total_targets  INTEGER NOT NULL DEFAULT 0,
  -- Running totals kept in step with message_logs so the dashboard never has to
  -- aggregate a large table on every poll.
  sent_count     INTEGER NOT NULL DEFAULT 0,
  failed_count   INTEGER NOT NULL DEFAULT 0,
  skipped_count  INTEGER NOT NULL DEFAULT 0,
  min_delay_ms   INTEGER NOT NULL DEFAULT 30000,
  max_delay_ms   INTEGER NOT NULL DEFAULT 90000,
  max_attempts   INTEGER NOT NULL DEFAULT 3,
  paused_reason  TEXT,
  error_message  TEXT,
  started_at     TEXT,
  finished_at    TEXT,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- The to-do list and the audit trail in one table.
--
-- UNIQUE(campaign_id, member_id) is what makes double-messaging impossible
-- rather than merely unlikely: even if the process dies while building the
-- queue and the run is restarted, the database refuses a second row for the
-- same person in the same campaign.
CREATE TABLE IF NOT EXISTS message_logs (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id       INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  member_id         INTEGER NOT NULL REFERENCES members(id)   ON DELETE CASCADE,
  status            TEXT    NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','processing','sent','failed',
                                      'floodwait','privacy_restricted','skipped')),
  attempts          INTEGER NOT NULL DEFAULT 0,
  rendered_message  TEXT,
  error_message     TEXT,
  last_attempt_at   TEXT,
  sent_at           TEXT,
  retry_after       TEXT,
  UNIQUE (campaign_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_message_logs_queue
  ON message_logs(campaign_id, status, id);

CREATE TABLE IF NOT EXISTS system_logs (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  ts             TEXT NOT NULL DEFAULT (datetime('now')),
  level          TEXT NOT NULL CHECK (level IN ('INFO','SUCCESS','WARNING','ERROR')),
  event          TEXT NOT NULL,
  message        TEXT NOT NULL,
  campaign_id    INTEGER,
  scrape_job_id  INTEGER,
  member_id      INTEGER,
  meta           TEXT
);

CREATE INDEX IF NOT EXISTS idx_system_logs_ts       ON system_logs(ts DESC);
CREATE INDEX IF NOT EXISTS idx_system_logs_campaign ON system_logs(campaign_id, ts DESC);
