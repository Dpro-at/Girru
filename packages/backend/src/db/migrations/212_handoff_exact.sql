-- HANDOFF-EXACT (handoff format 2): items a hand-over keeps byte for byte (ids,
-- commands, expected output) and the SHA-256 of their JSON text, so the next
-- agent or a program can check nothing was changed on the way.
ALTER TABLE agent_handoffs ADD COLUMN exact TEXT NOT NULL DEFAULT '[]';
ALTER TABLE agent_handoffs ADD COLUMN exact_hash TEXT;
