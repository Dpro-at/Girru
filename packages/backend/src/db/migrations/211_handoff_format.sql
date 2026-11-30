-- HANDOFF-SMART-REVIEW: every handoff note says which format it was written in,
-- so a later Girru (or a restored backup) knows how to read older notes.
-- Format 1 = done, left, next, open questions, blockers, files touched, plus the
-- task, chat, card and hand-over links (STORE-MAP-01 M8 / D28). Every note
-- written so far is format 1.
ALTER TABLE agent_handoffs ADD COLUMN format INTEGER NOT NULL DEFAULT 1;
