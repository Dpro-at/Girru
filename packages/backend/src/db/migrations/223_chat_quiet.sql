-- Migration 223: the owner wrote "stop" in a chat (AGENT-SCHEDULE-01)
--
-- chat_sessions  quiet: 1 while nothing may start or write there by itself, until the owner writes again.
-- Date: 2026-12-30

ALTER TABLE chat_sessions ADD COLUMN quiet INTEGER NOT NULL DEFAULT 0;
