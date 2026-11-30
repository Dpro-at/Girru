-- Migration 213: where a chat was started (BROWSER-IN-01, board BR11)
--
-- chat_sessions.origin  JSON { "kind": "browser", "title": "...", "url": "https://..." } when the
--                       owner started the chat beside a Browser page; NULL for every other chat.
--                       Shown under the chat's name as "From Browser · <title>".
-- Date: 2026-11-30

ALTER TABLE chat_sessions ADD COLUMN origin TEXT;
