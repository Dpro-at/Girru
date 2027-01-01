-- Migration 222: a repeating task and a reminder report back to a chat (AGENT-SCHEDULE-01)
--
-- card_schedules          report_chat: the chat the owner asked in; every run writes its result there.
-- notification_schedules  report_chat: the chat the owner asked in; the reminder is written there too.
-- Date: 2026-12-30

ALTER TABLE card_schedules ADD COLUMN report_chat TEXT;
ALTER TABLE notification_schedules ADD COLUMN report_chat TEXT;
