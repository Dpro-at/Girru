-- Migration 220: one notification system (NOTIFY-01)
--
-- notifications           gains the card shape: kind (info, needs-you, question, progress,
--                         rich, pointer), priority (normal, high, security), state (open,
--                         answered, expired, withdrawn), payload (JSON: actions, question,
--                         progress, display, pointTo, open), group_key (one open card per
--                         sender thing), answer (JSON) and changed_at (ms, for the live feed).
-- notification_settings   gains where cards appear, do-not-disturb until, muted sources
--                         and the Touch ID step when allowing a new computer.
-- Date: 2026-12-12

ALTER TABLE notifications ADD COLUMN kind TEXT NOT NULL DEFAULT 'info';
ALTER TABLE notifications ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal';
ALTER TABLE notifications ADD COLUMN state TEXT NOT NULL DEFAULT 'open';
ALTER TABLE notifications ADD COLUMN payload TEXT;
ALTER TABLE notifications ADD COLUMN group_key TEXT;
ALTER TABLE notifications ADD COLUMN answer TEXT;
ALTER TABLE notifications ADD COLUMN answered_at TEXT;
ALTER TABLE notifications ADD COLUMN changed_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_notifications_changed ON notifications (user_id, changed_at);
CREATE INDEX IF NOT EXISTS idx_notifications_group ON notifications (user_id, source, group_key);

ALTER TABLE notification_settings ADD COLUMN card_position TEXT NOT NULL DEFAULT 'top-right';
ALTER TABLE notification_settings ADD COLUMN dnd_until TEXT;
ALTER TABLE notification_settings ADD COLUMN muted_sources TEXT NOT NULL DEFAULT '[]';
ALTER TABLE notification_settings ADD COLUMN touch_id_join INTEGER NOT NULL DEFAULT 1;
