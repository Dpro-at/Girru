-- Migration 219: a reviewer's verdict on a board card (AUTO-CLOSE-01)
--
-- board_card_reviews  one row per verdict an assigned reviewer agent gives on a card:
--                     'accept' (the work is right) or 'changes' (it needs more work).
--                     In Auto, the owner's main agent may close a card into the last
--                     column only when the newest verdict is 'accept' from another
--                     agent and every checklist item is done.
-- Date: 2026-12-08

CREATE TABLE IF NOT EXISTS board_card_reviews (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES board_cards(id) ON DELETE CASCADE,
  reviewer_id TEXT NOT NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('accept', 'changes')),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_board_card_reviews_card ON board_card_reviews (card_id, created_at);
