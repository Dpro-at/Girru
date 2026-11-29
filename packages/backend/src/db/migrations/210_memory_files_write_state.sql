-- MEM-TRUST-01 part 2: the write journal of a project's Girru section
-- (AGENTS.md, CLAUDE.md, GEMINI.md), so an interrupted write is recovered and
-- shown instead of looking like an outside edit.
--
-- pending_hash: the section inputs (bridge/service.ts sectionHash) Girru set out
--   to write; set before the first file is written, cleared once every file and
--   brief_hash are written. Set after a restart = the last write did not finish.
-- write_attempts / write_error: failed writes in a row for pending_hash and the
--   last reason (no file text). After five, the files show "Could not write"
--   until the inputs change or the owner writes them.
ALTER TABLE memory_bridge_folders ADD COLUMN pending_hash TEXT;
ALTER TABLE memory_bridge_folders ADD COLUMN write_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE memory_bridge_folders ADD COLUMN write_error TEXT;
