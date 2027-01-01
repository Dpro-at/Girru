-- Migration 227: the tokens a coding app counted itself (NATIVE-BASE-01)
--
-- chat_messages  tokens_cached: input read from the provider's cache, not part of tokens_in; NULL when not reported.
--                tokens_exact:  1 when every call of the reply reported its tokens, 0 for an estimate; NULL for older replies.
-- Date: 2027-01-02

ALTER TABLE chat_messages ADD COLUMN tokens_cached INTEGER;
ALTER TABLE chat_messages ADD COLUMN tokens_exact INTEGER;
