-- Migration 215: guests invited into an ordinary or project chat (INVITE-ANY-CHAT-01)
--
-- meetings.in_chat  1 when the meeting grew from an existing chat because the owner asked its main
--                   agent to invite others. The chat keeps its project and its place in the sidebar
--                   (Recents or Projects); only meetings started as meetings (0) are listed under Meetings.
-- Date: 2026-12-02

ALTER TABLE meetings ADD COLUMN in_chat INTEGER NOT NULL DEFAULT 0;
