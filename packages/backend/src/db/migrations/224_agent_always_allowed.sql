-- Migration 224: the owner pressed "Always allow" on a request (ALWAYS-ALLOW-01)
--
-- agent_always_allowed  one row per agent and tool: in the owner's own chat this tool runs without asking again.
--                       fingerprint: the connection tool it was given for (a changed tool asks again); NULL for Girru's own tools.
-- Date: 2026-12-31

CREATE TABLE IF NOT EXISTS agent_always_allowed (
  agent_id TEXT NOT NULL REFERENCES agents_config(id) ON DELETE CASCADE,
  tool_name TEXT NOT NULL,
  fingerprint TEXT,
  allowed_by TEXT NOT NULL,
  allowed_at TEXT NOT NULL,
  PRIMARY KEY (agent_id, tool_name)
);
