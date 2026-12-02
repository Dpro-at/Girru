-- Migration 214: a project's profile (PROJECT-CHAT-01)
--
-- chat_projects.description  one or two plain sentences on what the project is (from its
--                            README or package files, or written by the agent that proposed it).
-- chat_projects.departments  JSON ["department-id", ...]: the departments the project belongs to;
--                            the first one is where its memory sits (memory_project_scopes).
-- chat_projects.readers      JSON ["agent-id", ...]: the agents that may read the project's memory.
--                            NULL or [] = every agent (no project rule). Kept in step with the
--                            project's memory access rules.
-- Date: 2026-12-02

ALTER TABLE chat_projects ADD COLUMN description TEXT;
ALTER TABLE chat_projects ADD COLUMN departments TEXT;
ALTER TABLE chat_projects ADD COLUMN readers TEXT;
