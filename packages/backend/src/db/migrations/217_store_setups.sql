-- Migration 217: Setups added from the Store (SETUPS-01)
--
-- store_setups  one row per Setup an owner added: which version, the company name the owner gave,
--               and the parts it added (agents, apps, regular tasks, the company note) with a
--               fingerprint of each as added, so Remove takes away only what the owner did not change.
-- Date: 2026-12-05

CREATE TABLE IF NOT EXISTS store_setups (
  owner_id TEXT NOT NULL,
  setup_id TEXT NOT NULL,
  version TEXT NOT NULL,
  company TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'adding',
  parts_json TEXT NOT NULL DEFAULT '[]',
  added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (owner_id, setup_id)
);
