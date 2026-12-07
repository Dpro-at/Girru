-- Migration 218: a skill chosen for a chat when it starts (AVATAR-MAKE-01, board AV15)
--
-- chat_sessions.skill  the name of a bundled skill the chat started with (e.g. "avatar-designer"
--                      from Settings › Avatar › Make your own…); its instructions go with every reply
--                      of that chat. NULL for every other chat.
-- Date: 2026-12-07

ALTER TABLE chat_sessions ADD COLUMN skill TEXT;
