-- Migration 229: a conversation of a coding app outside Girru, linked to a board card (SESSION-TASK-LINK-01)
--
-- session_links  one row per conversation and computer: the link and the conversation's name, never its text.
--                card_id:      the card it is linked to; NULL after an unlink, kept a day so Undo can restore it.
--                prev_card_id: the card before the last change; only that one may be restored when it is closed.
--                rev:          changes with every write, so an older window never overwrites a newer choice.
-- Date: 2027-01-02

CREATE TABLE IF NOT EXISTS session_links (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  computer TEXT NOT NULL,
  session_id TEXT NOT NULL,
  source TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  card_id TEXT REFERENCES board_cards(id) ON DELETE CASCADE,
  prev_card_id TEXT,
  rev TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, computer, session_id)
);
CREATE INDEX IF NOT EXISTS idx_session_links_card ON session_links (card_id);
