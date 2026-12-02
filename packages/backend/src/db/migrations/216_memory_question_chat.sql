-- Migration 216: which chat a memory question came from (NEEDS-ONE-01)
--
-- memory_file_proposals.conversation_id  the conversation whose reply proposed it (an agent's memory, a
--                                        conflict, a lesson), NULL when it came from elsewhere (import,
--                                        file edit, night work) or was made before this migration.
-- memory_open_questions.conversation_id  the conversation in which the agent asked the question.
-- The chat shows its own open questions as cards; Approvals › Memory questions still lists every one.
-- Date: 2026-12-02

ALTER TABLE memory_file_proposals ADD COLUMN conversation_id TEXT;
ALTER TABLE memory_open_questions ADD COLUMN conversation_id TEXT;
CREATE INDEX IF NOT EXISTS idx_memory_file_proposals_conversation ON memory_file_proposals (user_id, conversation_id, status);
CREATE INDEX IF NOT EXISTS idx_memory_open_questions_conversation ON memory_open_questions (user_id, conversation_id, status);
