-- Migration 228: the owner chose "Always allow" for a friend's tasks (INBOX-BUILD-01)
--
-- person_task_rules  one row per owner, account and friend link: new tasks over exactly this link start in this project
--                    without asking. A friend added again has a new link, so an old row never counts for them.
--                    project_print: the project's folders when it was allowed; changed folders ask again.
--                    The friend's name is not kept here: it is read from people_tasks.
--                    Stays on this computer: listed in LOCAL_TABLES (src/services/online/changes.ts).
-- friend_task_chats  every chat that does a friend's task, also the ones it started. Written before a chat's first turn and
--                    kept when a chat above it is deleted, so its limits stay. Goes with the chats to other computers.
-- Date: 2027-01-02

CREATE TABLE IF NOT EXISTS person_task_rules (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  link_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  project_print TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, account_id, link_id)
);

CREATE TABLE IF NOT EXISTS friend_task_chats (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  PRIMARY KEY (user_id, chat_id)
);
