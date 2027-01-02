-- Migration 226: folders an agent may work in, and files being edited (TEAM-FILES-01)
--
-- agent_paths        one row per agent, folder and piece of work. session_id and card_id NULL: it stays until taken
--                    away (the owner gave it). Otherwise it ends with that chat's work or that board task.
-- file_reservations  one row per file an agent is editing (path_key: the real path, letter case folded where the
--                    disk ignores it). Renewed while the work runs; a row past expires_at counts as free.
-- Both stay on this computer: their paths mean nothing on another one.
-- Date: 2027-01-01

CREATE TABLE IF NOT EXISTS agent_paths (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL REFERENCES agents_config(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  access TEXT NOT NULL CHECK (access IN ('read', 'edit')),
  session_id TEXT,
  card_id TEXT,
  task TEXT NOT NULL DEFAULT '',
  given_by_agent TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_agent_paths_agent ON agent_paths (agent_id, user_id);
CREATE INDEX IF NOT EXISTS idx_agent_paths_session ON agent_paths (session_id);

CREATE TABLE IF NOT EXISTS file_reservations (
  path_key TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  path TEXT NOT NULL,
  user_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  task TEXT NOT NULL DEFAULT '',
  taken_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_file_reservations_session ON file_reservations (session_id, agent_id);
