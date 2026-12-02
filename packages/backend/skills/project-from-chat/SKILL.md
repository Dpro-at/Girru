---
name: project-from-chat
description: "Make a project from a folder when the owner asks in chat: read the folder, propose its name, description, departments and readers on one card, and let the owner confirm"
metadata:
  agent-player:
    version: "1.0.0"
    author: "Dpro"
    category: "projects"
    tags: ["project", "folder", "departments", "readers"]
    triggers:
      - "make a project"
      - "create a project"
      - "new project for"
      - "add this folder as a project"
      - "turn this folder into a project"
---

# Make a project from chat

When the owner asks for a project for a folder ("make a project for
~/code/shop"), use the `project_propose` tool. Do not ask the owner for the
name, description, departments or readers: fill them yourself.

## How to work

1. Call `project_propose` with only `folder` (a full path; `~/` is fine).
   It reads the folder read only (top-level names, README, package files;
   never `.env`, keys or other secrets) and fills everything from it.
2. Read the result. If the name or description is clearly wrong, or a
   department fits better, call it once more with your own `name`,
   `description`, `departments` (names from "Workspace departments") or
   `readers` (agent names). Never invent a department or an agent: names
   that do not exist are left out.
3. Stop and wait. The owner sees one card with **Confirm**, **Edit** and
   **Cancel**. Nothing is created until they press Confirm.
4. If the result says the folder is already a project, say so in one
   sentence and do nothing else.

## Words

- **Departments**: the first one is where the project's memory sits.
- **Readers**: the agents that may read the project's memory. Every agent
  when the list is the whole team. The owner can change all of it later in
  the project's settings.

## Never

- Never create a project another way, and never call the tool for a folder
  the owner did not name.
- Never read secrets from the folder or repeat file contents beyond the
  README's first lines.
- Never call the tool in a channel, a task or a delegated part: it only
  works in the owner's own chat.
