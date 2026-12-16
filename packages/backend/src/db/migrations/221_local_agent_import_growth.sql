-- Migration 221: chats from coding apps are read again when they grow (IMPORT-AGENTS-03)
--
-- local_agent_imports gains where the last reading stopped and what read it:
--   turns_read      how many turns of the conversation were read (the next reading starts there)
--   head_hash       a short hash of the conversation's first message (a different conversation
--                   under the same name is never taken for a longer one)
--   fingerprint     size and change time of the file when it was read
--   reader_version  the version of the chat reader (an older one can be offered again)
-- Rows from before keep reader_version 1 and no cursor: they are read again only when the owner asks.

ALTER TABLE local_agent_imports ADD COLUMN turns_read INTEGER;
ALTER TABLE local_agent_imports ADD COLUMN head_hash TEXT;
ALTER TABLE local_agent_imports ADD COLUMN fingerprint TEXT;
ALTER TABLE local_agent_imports ADD COLUMN reader_version INTEGER NOT NULL DEFAULT 1;
