# API Reference

All backend API endpoints.

**Base URL:** `http://localhost:41522`

---

## Authentication

### POST /api/auth/register
Register new user
```json
{
  "email": "user@example.com",
  "password": "password123",
  "name": "User Name"
}
```

### POST /api/auth/login
Login user
```json
{
  "email": "user@example.com",
  "password": "password123"
}
```
**Returns:** `{ token: "jwt_token" }`

### POST /api/auth/logout
Logout current user

---

## Agents

### GET /api/agents
List all agents

### POST /api/agents
Create new agent
```json
{
  "name": "My Agent",
  "emoji": "🤖",
  "system_prompt": "You are a helpful assistant",
  "model": "claude-sonnet-4.5"
}
```

### PUT /api/agents/:id
Update agent

### DELETE /api/agents/:id
Delete agent

### Agent files (owner only)
| Route | Body / answer |
|---|---|
| `GET /api/agents/:id/library` | `{ files: [{ name, kind, size, read }], removed }` — `PERSONALITY.md` (who it is), `MEMORY.md` (its notes), knowledge files |
| `GET /api/agents/:id/library/file?name=` | `{ name, kind, content, hash, managed, redacted, read, version? }` |
| `PUT /api/agents/:id/library/file` | `{ name, content, expectedHash }` → `{ hash, redacted, version? }`; `409 changed` when the file moved on |
| `POST /api/agents/:id/library/file` | add a knowledge file `{ name, content, read? }` |
| `GET /api/agents/:id/library/versions?name=` · `GET …/library/version?name=&id=` | earlier versions |

### Personality (owner only)
| Route | Body / answer |
|---|---|
| `GET /api/agents/:id/personality/current` | the current version (traits, dialect, lock); with `GIRRU_STORE_P4` also `text` |
| `GET /api/agents/:id/personality/versions` | every version, newest first |
| `PUT /api/agents/:id/personality/text` | `{ text, expectedVersion }` → a new version (`GIRRU_STORE_P4`; `409 changed`) |
| `POST /api/agents/:id/personality/rollback` | `{ version }` → a new version with that version's content |
| `GET /api/agents/:id/personality/proposals` | suggestions and outside edits of `PERSONALITY.md`, with the text before and after |
| `POST /api/agents/:id/personality/proposals/:pid/approve` · `…/reject` | `{ expectedReviewHash }` |
| `GET /api/agents/:id/permissions` | also `always`: the tools the owner pressed "Always allow" for |
| `DELETE /api/agents/:id/always-allowed/:tool` | takes one back; the tool asks again → `{ always }` |
| `POST /api/approvals/:id/approve` | `{ paramsHash, always? }`; `always: true` also stops asking for this tool in the owner's own chat. Only where `GET /api/approvals/:id` says `canAlways: true`, else `400 always_not_possible` |
| `GET /api/agents/:id/personality` · `PUT …` | the `PERSONALITY.md` file; with `GIRRU_STORE_P4` the `PUT` needs `{ content, expectedVersion }` |

### Agent notes (MEMORY.md, owner only)
| Route | Body / answer |
|---|---|
| `GET /api/agents/:id/memory` | `{ content, hash, truncated, redacted }` — with `GIRRU_STORE_P5`, from the agent's own drawer after the import |
| `PUT /api/agents/:id/memory` | `{ content, expectedHash }`; a write with an old hash is refused (`409`) |
| `GET /api/agents/:id/memory/status` | `{ imported, versions, outsideChange }` (`GIRRU_STORE_P5`) |
| `GET /api/agents/:id/memory/history` | `{ versions: [{ version, change, createdAt, by, reason, content }] }`, newest first; `by` is `owner` for the owner's own changes (`GIRRU_STORE_P5`, else `404`) |
| `GET /api/agents/:id/memory/outside` | `{ outside: { file, fileHash, notes, notesHash } }` while MEMORY.md differs from what Girru last wrote, else `{ outside: null }` |
| `POST /api/agents/:id/memory/outside` | `{ pick: "use" \| "keep", fileHash }` → `{ hash, previousHash }`. `use` saves the file text as the next version of the notes; `keep` writes the file again from the notes. `409 changed` when the file moved on since `fileHash` |

Agents cannot write their own notes; only the owner saves them.

### What Mind can reach

| Route | What it does |
|---|---|
| `GET /api/me/mind-reach` | any signed-in person: `{ level, levels, canChange, projects, mac }` (project names and `mac` for the owner only); `level` is `projects`, `read` or `change`; `mac` is `given`, `missing`, `not-mac` or `not-needed` |
| `GET /api/me/screen-control` | owner only: `{ support, on, ends, apps, access }`, the switch "Agents can use apps on this Mac". `support` is `ok`, `platform` (not a Mac), `helper` or `isolated`; `apps` are `{ id, name, icon }`; `access` is the macOS Accessibility permission, `null` while off |
| `GET /api/me/screen-control/apps` | owner only: the installed apps that can be chosen. Girru, Finder, Messages, mail apps, terminals, code editors, System Settings, password apps, browsers and similar apps are never in it |
| `PUT /api/me/screen-control` | owner only, from the app (a call marked by a coding app is refused), body exactly `{ on, ends, apps }` with app ids; `ends` is `close`, `hour` or `manual`. Turning it off or removing an app ends the running task. Kept in the audit log |
| `POST /api/me/screen-control/access` | owner only, from the app: opens the macOS permission page; only a person can turn the permission on |
| `PUT /api/me/mind-reach` | owner only, from the app (a call marked by a coding app is refused), body exactly `{ level }`; kept in the audit log (from, to). Without a stored level the default is `change`; a stored level stays until the owner changes it |

Mind (the primary agent, in the owner's own chat) may then read any folder in the owner's home folder with Girru's file tools. Key and password folders, the app-settings folders (Library, .config, AppData), Girru's own data, `.env`/key/database files and other people's folders are never opened. With `read`, a change outside a project always waits for the owner's approval; with `change` it follows the chat mode. Deleting always asks. Other agents keep their projects and the folders they are given. The MCP tool `mind_reach` only reads it (`read`); a coding app cannot change it. Mind itself may ask with the tool `mind_reach_apply`, which always waits for the owner's Allow in Approvals.

### Agent folders and files in use

Owner only. Every change is kept in the audit log.

| Route | What it does |
|---|---|
| `GET /api/agents/:id/paths` | `{ main, own, paths }`: `main` is true for the primary agent (it needs no list), `own` are the projects of the agent's chats, `paths` the folders it was given: `{ id, agentId, path, access, lasting, task, byMain }` |
| `POST /api/agents/:id/paths` | body exactly `{ path, access }` with `access` `read` or `edit`; the folder stays until the owner takes it away. `400` with `code` `closed_folder`, `not_found`, `not_a_folder`, `invalid_path`, `too_many` or `main_agent` |
| `PUT` / `DELETE /api/agents/:id/paths/:pathId` | changes the access (`{ access }`) / takes the folder away; it counts from the agent's next step |
| `GET /api/agent-paths` | what the main agent gave to others, with `agentName` |
| `DELETE /api/agent-paths` | takes all of that back; folders the owner added stay |
| `GET /api/file-reservations` | `{ files }`: who is editing which file, for which task and since when |
| `DELETE /api/file-reservations/:id` | releases one file by hand |

### Coding-app sessions (`GIRRU_STORE_P6`)
| Route | Body / answer |
|---|---|
| `PATCH /api/memory-bridge/projects/:projectId` | also `{ companyFacts: true | false }`: company facts may reach coding-app sessions in this project; folder settings then include `companyFacts` |
| `POST /api/memory-bridge/projects/:projectId/capabilities` | `{ scopes, client?, ttlMs? }` → `{ token, capability }` (token shown once); `company:read` is an extra scope |
| `GET /api/memory-bridge/projects/:projectId/sync` | the brief file's sync state for any project (not only the pilot) |

### Project files, task numbers and places (owner only, `GIRRU_STORE_P6`)
| Route | Body / answer |
|---|---|
| `GET /api/store-switches` | also `p6: true` while the switch is on |
| `GET /api/memory/project-files` | `{ projects }`, needs-you first, then by name. Each: `projectId`, `name`, `folder`, `writeFiles`, `companyFacts`, `state`, `needsYou`, `writtenAt`, `version`, `files[{ path, what, version, state, reason? }]`; `state` is `up_to_date`, `waiting`, `changed_in_both`, `folder_not_found` or `could_not_write` |
| `GET /api/memory/project-files/:projectId/compare?path=` | `{ path, version, girruText, folderText }` (Girru's part only for `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`) |
| `POST /api/memory/project-files/:projectId/rewrite` | writes the files again, never over a file changed in both; also retries files that stopped after five failed writes → `{ project }` |
| `POST /api/memory/project-files/:projectId/use-girru` | `{ path }` → `{ project, undo }`; the folder's text becomes a proposal with reason `repository-file` |
| `POST /api/memory/project-files/:projectId/undo` | `{ undo }` → `{ project }`; `409 undo_expired` once the file changed |
| `PATCH /api/memory/project-files/:projectId` | `{ writeFiles?, companyFacts? }` → `{ project }` |
| `GET /api/memory/project-files/needs-you` | `{ items[{ id, kind, projectId, projectName, file, number, titles, line }] }`, `kind` `duplicate_number` or `unknown_number` |
| `POST /api/memory/project-files/needs-you/:id` | `{ action: "new_task" \| "add_task" \| "leave" }` → `{ ok: true }` |
| `GET /api/memory/place-settings` | `{ places: { [place]: { staysLocal } } }`; places `owner`, `people`, `experience`, `tasks`, `company`, `project:<key>`; People stays local by default |
| `PUT /api/memory/place-settings/:place` | `{ staysLocal }` → `{ place, staysLocal }` |

Errors are `{ error, code }` with `not_found`, `folder_not_found`, `bad_path`, `undo_expired`, `could_not_write` or `bad_place`. The task page (`GET /api/boards/:id/cards/:cardId/task`) also carries `task.number`.

With the switch on, every girru-memory call needs a session (`x-girru-capability`, set by Girru as `GIRRU_SESSION_CAPABILITY` when it starts a coding app). A session also lists `memory_recall`, `memory_save`, `memory_supersede`, `memory_handoff` and `memory_propose`; writes accept an optional `request_id` and answer `503 not_saved` when they could not be written.

### Project folder layout (owner only, `GIRRU_STORE_P7`)
| Route | Body / answer |
|---|---|
| `GET /api/memory-bridge/projects/:projectId/layout` | dry run, writes nothing → `{ preview: { files, previewHash, conflicts, changes } }`; each file has `relative`, `action` (`create`, `update`, `unchanged` or `conflict`), `by` (`project-files`, `rules`, `task-file` or `brief-sync`), a `reason` for a conflict and Girru's part as a `diff` |
| `POST /api/memory-bridge/projects/:projectId/layout` | `{ previewHash, confirm: true }` → `{ result }`, the same shape after the write. `409 preview_stale` when anything changed since the preview; `409 conflict` writes nothing |

The layout turns the project's files on with the task file in one step: `AGENTS.md`
with the one Girru section, `CLAUDE.md` and `GEMINI.md` pointers, `.girru/rules.md`,
`.girru/tasks.md` (an existing one is kept as it is), Girru's lines in
`.git/info/exclude`, and `.girru/brief.md` when the brief sync (`GIRRU_STORE_P6`) is
on. It needs the one Girru section (`GIRRU_STORE_P2`): `409 p2_off` otherwise.

### Coding tools with `GIRRU_STORE_P7` (owner only)
`cursor` and `copilot` (GitHub Copilot CLI) join the `:client` values of the memory bridge
routes. Turning a tool off (`PUT /api/memory-bridge/clients/:client` with
`{ enabled: false }`) also undoes Girru's registration in its config and answers
`{ undone, failed }`. `POST /api/memory-bridge/clean-up` undoes every registration
before Girru is removed → `{ undone: [{ id, client, mode }], failed }`; only Girru's entry
leaves each file. Tool configs are written through the safe file writer, so a linked
config is refused.

### Agent file for Claude Code (owner only, `GIRRU_STORE_P7`)
| Route | Body / answer |
|---|---|
| `GET /api/agents/:id/user-export?tool=claude-code` | `{ agentId, tool, file, action: create\|update\|unchanged\|conflict, reason, text, previewHash }`; writes nothing |
| `POST /api/agents/:id/user-export` | `{ tool?, previewHash, confirm: true }` → the same answer after the write. `409 preview_stale` or `conflict`, `400 confirm_required` |
| `DELETE /api/agents/:id/user-export?tool=claude-code` | `{ removed, file }`; `409 not_girru` when the file is not Girru's copy of this agent |

The file is `~/.claude/agents/girru-<name>.md` in the user's home, never in a project. A
file without Girru's marker line (or with another agent's) is never changed or removed.

### Coding apps (owner only, `GIRRU_MEM_UNIFY`)
| Route | Body / answer |
|---|---|
| `GET /api/memory-bridge/coding-apps` | `{ apps: [{ id, name, on, reads, writes, folder, lastWrite, builtIn }], available: [{ id, name }], unify }`; `available` lists known apps found on this computer that are not added yet |
| `PUT /api/memory-bridge/coding-apps/:id` | `{ on: true \| false }` → `{ apps }`; an app switched off keeps its files as they are |
| `POST /api/memory-bridge/coding-apps` | `{ known }` or `{ name, file, folder }` → `{ apps }`. `400 invalid_request` for a file name that is taken or unsafe, `409 exists`; at most 10 added apps |
| `DELETE /api/memory-bridge/coding-apps/:id` | → `{ apps }`; `400 built_in` for Claude Code, Codex and Antigravity (switch them off instead) |
| `POST /api/memory-bridge/coding-apps/rewrite` | → `{ result, apps }`: every trusted memory written again into every app that is on |

`GET /api/memory/scopes/memories` also takes `app` (`girru`, `claude-code`, `codex`,
`antigravity`, `files`): the Memory page's source tabs. Each item carries `originApp`,
`originFile` (the file's name) and `alsoIn`, and a memory's `where` carries `apps`: one
entry per coding app with `state` (`written`, `waiting`, `changed`, `failed`, `off`,
`private`), `path` and `line`.

### Tasks from the project's task file (owner only, `GIRRU_STORE_P7`)
| Route | Body / answer |
|---|---|
| `GET /api/memory-bridge/projects/:projectId/task-approval` | `{ approval: { projectId, approved, approvedAt, waiting } }`; `waiting` counts open tasks from the file that wait for the approval |
| `POST /api/memory-bridge/projects/:projectId/task-approval` | `{ confirm: true }` → the same answer, approved. `400 confirm_required` without it |
| `DELETE /api/memory-bridge/projects/:projectId/task-approval` | takes the approval back → the same answer |

A task written in `.girru/tasks.md` (or a block the file changed) is text from someone
else. Until the owner approves the project once, Continue on such a task opens its chat
in "Plan first" mode, so every tool that changes something asks the owner, and its answer
carries `approval: { needed: true, projectId }`. A scheduled run of it does not start and
the owner gets a notification. The task's text always reaches the model as data, never as
a rule.

### Task links, handoffs between agents and run notes (owner only, `GIRRU_STORE_P8`)
| Route | Body / answer |
|---|---|
| `GET /api/store-switches` | also `p8: true` while the switch is on |
| `GET /api/boards/:id/cards/:cardId/links` | `{ taskNo, notesPlace: { place, count } \| null, handoffs, chats: [{ id, title, at }], taskFile: { path, line } \| null, blocked }`; `handoffs` newest first |
| `PATCH /api/handoffs/:id` | `{ blockers: string[] }` → `{ handoff }`; only blockers change (in place); files touched stay as written |
| `GET /api/runs/:runId/notes?kind=chat\|task\|delegation` | `{ notes: [{ seq, text, at }], clearsAt }`, read only; `runId` may also be the Runs id (`chat:…`, `task:…`, `handoff:…`) |

A handoff in these answers is `{ id, agentId, agentName, app, fromAgentId, fromAgentName, at, done, left, next, blockers, files, questions, cardId, taskNo, conversationId, conversationTitle }`; `fromAgentName` is the lead who handed the work over ("Sara handed this to Omar"). With the switch on, a board's cards carry `handoffCount` (only when > 0) and `blocked: true` (only when the newest handoff names a blocker), and `GET /api/handoffs` items carry `blockers`, `files`, `cardId`, `taskNo`, `conversationId`, `fromAgentId` and `boardId`. Errors are `{ error, code }` with `invalid_request` or `not_found`.

The girru-memory tools `project_brief` and `latest_handoff` take an optional `task` (`T-12`); `handoff_write` and `memory_handoff` take `blockers`, `files` and `task` (`404 unknown_task` for a number that is no task of the project). These arguments are listed only in a girru-memory process started with the switch on. Agents on a model that is not on this computer (the Claude API, coding apps) also get `run_note`, `handoff_save` with `blockers` and `files`, and `team_delegate` with `task` and `handoff`; local models keep the tools they had.

### One person's data and memory health (owner only, `GIRRU_STORE_P9`)
Each answers `404 not_found` while the switch is off.

| Route | Body / answer |
|---|---|
| `GET /api/memory/people/:key/export` | a download (`person-<key>-<date>.json`): `{ person, exportedAt, names, drawer, mentions, agentNotes: { count, ids }, graph, handoffs }`; `mentions` items carry `why: graph \| name`; `400` for a key that is not a person |
| `POST /api/memory/people/:key/forget` | `{ confirm: <key>, mentionIds?: string[] }` → `{ drawer, mentions, graph }` (how many were forgotten); `mentionIds` must come from the export (`400` otherwise); handoff notes are kept |
| `GET /api/memory/health` | `{ checkedAt, rows: [{ id: remembering\|saving\|backups\|coding_apps\|background, state: ok\|needs_you, word, detail }] }`; counts and ids only |
| `GET /api/memory/health/support` | a download (`girru-support-<date>.json`): versions, switches, database driver and migration, counts per memory kind, the health rows and the last 200 events (kind, id, time); never memory text |

### How sure a memory is, corrected after use, open questions (owner only, `GIRRU_STORE_P9B`)
Each answers `404 not_found` while the switch is off. Agents never mark a memory verified.

| Route | Body / answer |
|---|---|
| `GET /api/memory/trust?ids=a,b` | `{ items: [{ id, level: verified\|heard-once\|not-checked, byOwner, heardFrom: [{ kind, agentId? }], uses, lastUsedAt }] }` (at most 200 ids; kinds and ids only) |
| `POST /api/memory/trust/:id/verify` · `/unverify` | `{ item }`; verify adds the owner's mark (high, verified at once); unverify takes exactly that mark away (Undo) |
| `GET /api/memory/trust-waiting` | `{ corrected, questions }` that wait for the owner |
| `GET /api/memory/corrected` | `{ items: [{ memoryId, nowId, drawer, was, now, changedAt, how: edited\|replaced, checked, replyCount, replies: [{ runId, sessionId, title, agentId, at }] }] }` |
| `POST /api/memory/corrected/:id` | `{ checked: boolean }` → `{ memoryId, checked }` (false = Undo) |
| `GET /api/memory/open-questions` | `{ items: [{ id, question, agentId, status: open\|resolved\|expired, askedAt, resolvedAt, resolvedMemoryId, endsAt }] }` (last 30 days) |
| `POST /api/memory/open-questions/:id/answer` | `{ text, drawer? }` → `{ question, memoryId }`: saved as the owner's own fact; `409 not_open` when it no longer waits |
| `POST /api/memory/open-questions/:id/forget` · `/restore` | forget (no confirmation) → `{ id, undo }`; restore within 10 minutes → `{ question }`, else `410 gone` |

### Memory helper (owner only, `GIRRU_MEMORY_HELPER`)

| Route | Body / answer |
|---|---|
| `GET /api/memory/helper` | `{ status, row }`: the helper's phase (`waiting`, `checking`, `starting_runtime`, `downloading`, `verifying`, `reembedding`, `ready` or `fallback`), download progress and the fallback reason; codes and counts only, never memory text or paths. `row` is its Memory › Health row |
| `POST /api/memory/helper/retry` | try again now after a failure; answers at once |

### Document memory (owner only, `GIRRU_DOC_INDEX`)

| Route | Body / answer |
|---|---|
| `GET /api/memory/documents` | `{ projects, agents }`: each project with its folders (with files read), and `source` (on, state, files, files that cannot be read with a reason code); the agents' Knowledge folders together. No file text |
| `PUT /api/memory/documents/sources` | `{ kind: "project", refId, enabled }` turns a project's documents on or off; off forgets its index (the files are not touched) |
| `POST /api/memory/documents/sources/:id/reindex` | look at the files again now (background; `202`) |
| `POST /api/memory/documents/read-pdf` | `{ data }` (base64, 10 MB at most) → `{ text }` with `--- page N ---` markers, or `{ reason }`; nothing is kept (chat attachments) |

### Memory search: time and "As an agent"

| Route | Body / answer |
|---|---|
| `POST /api/memory/search` | `{ query, limit?, project? }` → `{ results, memories, tookMs, mode, slow? }`: the found memories in the shape the Memory page lists, how long the search took on this computer (`tookMs`), which search ran (`mode`: `meaning`, or `words` when the memory helper is not running) and, only when it took over 0.25 s, why (`slow`: `helper-loading`, `first-search` or `slow`). Times only; the words are not kept |
| `POST /api/memory/search` with `asAgent` | owner only, read only: `{ query, asAgent, project? }` runs that agent's own `memory_search` (the drawers its chat opens, narrowed by its memory permissions, its default limit of 5, parts of project files too) → `{ memories, documents, as: { id, name }, tookMs, mode, slow? }`; `404` for an unknown agent |

### Store package validation

Store package paths must resolve consistently on Linux, macOS and Windows. Case-folded file/directory collisions, noncanonical `migrations` directory names, trailing dots and Windows device names are refused before activation. During installation, SQL migrations execute only the checksum-verified in-memory bytes that passed the app-table allowlist; the installer never re-reads those statements from an installed path.

### Agent Connect (owner configuration)

| Route | Body / answer |
|---|---|
| `GET /api/agent-connect/catalog` | Existing channel metadata and masked configuration state, plus `app: { installed, ready }`; `configurable` is false until the separate app is ready. No credentials or program paths are returned. |
| `PUT /api/agent-connect/:id/config` | Saves the existing allowed sender/conversation lists and provider configuration; saving never starts a provider. |
| `PUT /api/agent-connect/:id/activation` | `{ enabled }`; enabling requires the installed runtime, an owner and configured channel. A restart may be needed for the app's routes to load. |

`store:agent-connect` uses the normal Store install/consent/job APIs. Its reviewed package includes a bounded `runtime-packages.npm` list of exact npm archives. These are streamed, size/hash checked and unpacked before atomic activation, without running package scripts. Removing the app retains its channel configuration, credentials and `channel_events`; it stops running hosts and removes only program files. Older hosts without the integration capability are asked to update before the Store plugin registers anything.

### Optional app runtimes (owner only except local program metadata)

| Route | Body / answer |
|---|---|
| `GET /api/apps/code` | `{ state, platform, version, update, available, job }`; `state` is `installed`, `missing`, `unsupported` (no archive for this platform), `bundled` (a developer build that includes Code) or `unavailable`; `update` names a newer version when there is one; `job` is a running install |
| `GET /api/apps/genvr` | Owner-only, loopback-only runtime/install metadata: `{ state, platform, version, update, available, job }`; same state vocabulary as Code; only the SDK version pinned by this Girru build can be installed |
| `GET /api/genvr/runtime` | Local UI bridge only: `{ state: "installed" \| "bundled" \| "missing", version }` describes the runtime loaded by this bridge; no account, paths or job details; GET without query/body |
| `GET /api/genvr/company` | The company building: `{ place: { id, title } \| null, agents, departments }`; `409 genvr_unavailable` without a runtime that can build it |
| `POST /api/genvr/company` | `{ rooms?, shape? }` makes it once: `{ id, made }`. While nobody has opened it, new choices replace the first ones; after that it is never changed here |
| `GET /api/genvr/company/picture?rooms=&shape=` | The boxes and seats of the building as it stands, or as it would look with these choices |
| `POST /api/store/install` | `{ id: "girru:genvr" \| "girru:code", hash }` adds the reviewed app runtime using the exact catalogue consent hash (download, size and SHA-256 check, unpack); follow `GET /api/store/install/:job`; existing job progress reports whether a restart is automatic or manual |
| `POST /api/store/uninstall` | `{ id: "girru:genvr" }` removes only the managed runtime and closes its managed MCP connection; worlds, projects and account settings remain; removal retains grants, but re-adding or moving the managed launch resets agent grants for review; a restart may be required |
| `GET /api/store/setups/:id` | Owner only. A Setup (`kind: "setup"` in `GET /api/store`) as it stands for this owner: `state` (`available`, `adding`, `added`), `company`, `addedAt`, `version`, the running `job` and `parts` (`kind` agent/skill/note/task/app, `name`, `sub`, `state` `as-added`/`changed`/`gone`/`had`, `on` for regular tasks). |
| `POST /api/store/setups/:id/add` | Owner only. `{ hash, company (1–80), offer (≤200), startWork }` with the `hash` the Store showed (it covers the Setup and what its apps ask for). Adds the apps, hires the team from their specialties (linked), gives them their skills, saves one company note and creates the regular tasks (paused unless `startWork`); follow `GET /api/store/setups/jobs/:job`. A failed step takes back everything the add made. Refused when apps cannot be added on this computer. |
| `POST /api/store/setups/:id/remove` | Owner only. `{ confirm: true }`. Makes a backup first (stops if it fails), then removes only the parts that are as they were added; parts the owner changed, apps that keep data and apps another Setup uses stay. |
| `GET /api/providers` | Owner only. The model companies of the Store with their state (`available`, `ready`, `off`, `locked`, `needs_key`, `changed`, `gone`), what the company says about price and privacy, changed rules to read, their first models and whether the Vault is open. `way` says how the owner is connected (`key`, `signin` or null), `info.signIn` whether the company offers a sign-in (`browser`, `code` or null). `?fresh=1` reads the list again. Keys and sign-ins are never returned. |
| `GET /api/providers/:id/logo/:size` | Owner only. The checked logo (`small` or `large`) as base64 PNG, with a `dark` one when the company has it. |
| `PUT /api/providers/:id` | Owner only. `{ action }`: `turn_on` (`version`, `key`; sends one very short paid test message, then saves the key in the Vault), `change_key` (`key`), `sign_in` (`version`; opens the company's page, or answers with a short code), `sign_in_page` (opens that page again), `sign_in_finish` (once it is `ready`: sends the test message and saves the sign-in in the Vault), `on`, `off`, `agree` (`version`), `undo_remove`. |
| `GET /api/providers/:id/sign-in` | Owner only. `{ signIn: { state, code } }` of the sign-in being made: `waiting`, `ready` or `failed`; `code` is what to type on the company's page, or null. |
| `DELETE /api/providers/:id/sign-in` | Owner only. Stops the sign-in being made; nothing is kept. |
| `PUT /api/providers/:id/favourite` | Owner only. `{ model, on }` marks a model as a favourite in the model lists. |
| `DELETE /api/providers/:id` | Owner only. Removes the company; its key or sign-in goes to the Vault's Trash, so `undo_remove` brings both back. After a minute a sign-in is also ended at the company, when it offers that. |

### Open in Code (owner only)

| Route | Body / answer |
|---|---|
| `POST /api/code-open` | `{ path, line? }` → `{ folder, file, path, line, generated, where: project\|data, project }` for a regular file inside one of the owner's projects or the data folder (real path, no links); `403 { code: outside }`, `403 { code: not_allowed }` for keys, environment files, databases and folders, `404 not_found`, `400 invalid` |

With the switch on, a waiting memory flagged as personal data or a sensitive topic (`GET /api/memory/proposals[/:id]`, reasons `personal-data` / `special-category`) also has `privacy: { personalData: (email|phone|bank-account|card|address|id-number)[], sensitive: (health|religion|politics|sexuality|origin|union|genetic)[] }` (kinds and topics, never the values), and `GET /api/store-switches` answers `p9: true`. Agents do the same through the tools `memory_person_export` and `memory_person_forget` (the person's place open for the run; every call needs the owner's approval), `memory_privacy_review` (read only) and `memory_privacy_decide` (keep or forget one, with its review hash; owner's approval).

With the switch on, a memory retention run's answer also has `people: { forgotten, afterDays }` (replaced facts about people forgotten after 365 days). The girru-memory `memory_search` and `memory_recall` answer "This project's memory stays on this computer…" for a project whose place stays on this computer.

### Agent packages (owner only, `GIRRU_STORE_P5`)
| Route | Body / answer |
|---|---|
| `GET /api/agent-packages/status` | `{ on: true }` while the switch is on (`404` otherwise); the pages show Export and Import only then |
| `GET /api/agents/:id/package` | one JSON package: `format: "girru.agent"`, `schemaVersion`, `packageHash`, agent, instructions, personality, specialties and skills (by content hash), knowledge files |
| `POST /api/agent-packages/preview` | `{ package }` → what an import creates, what it leaves out (`refused`) and what this computer lacks (`missing`) |
| `POST /api/agent-packages/import` | `{ package, expectedPackageHash, again? }` → `{ agentId, refused, missing }` |

An imported package is untrusted: permissions, tool grants, credentials, hooks and
private history (notes, conversations) are never imported, a value that looks
like a secret refuses the package, and nothing is downloaded. The new agent
starts with the default permissions.

---

## Chat

### POST /api/chat
Send message to AI
```json
{
  "message": "Hello",
  "agentId": "agent-id",
  "sessionId": "session-id"
}
```
**Returns:** Server-Sent Events (SSE) stream

### GET /api/chat/sessions
List chat sessions

### GET /api/chat/sessions/:id/messages
Get session messages

### DELETE /api/chat/sessions/:id
Delete session

---

### GET /api/chat/conversations/:id/usage
Tokens by model: `{ usage: [{ model, tokensIn, tokensOut, tokensCached, replies, exactReplies }] }`. `exactReplies` counts the replies whose tokens the coding app reported itself; the others are estimates. `tokensCached` is input read from the provider's cache, not part of `tokensIn`, and `null` when it was not reported.

### GET /api/chat/usage/:days
Tokens of all your chats in the last 1, 7, 30 or 90 days: `{ days, models: [{ model, … }], projects: [{ id, name, … }] }` with the same fields as above. Only your own chats; replies without token numbers are left out. Agents read it with the MCP tool `chats`, operation `usage`.

### GET /api/memory/import/local/sessions/:id/latest
Owner only, on this computer. The newest messages of a conversation a coding app saved here: `{ id, source, messages: [{ role, text, cut }], older }`, at most 20 messages, secrets removed. `older` is the cursor for the next call, or `null` at the beginning. Nothing is imported or changed.

### GET /api/memory/import/local/sessions/:id/before/:cursor
The messages before the cursor, in the same form. Treat the cursor as opaque. If the backend restarts or the conversation changes at that position, the server returns `409 conversation_changed`. Start again with `latest`.

### POST /api/memory/import/local/sessions/:id/suggest
Owner only, on this computer. `{ text, projectId }`: a text (at most 2000 characters) about a saved conversation goes to the review of that project's shared memory. Answers `{ result, projectId }` with `proposed`, `already_known` or `not_proposed`. Only this text is used, and nothing is stored before the owner approves it. `409 no_project` when the project's folder is not exactly the conversation's; `422 has_secret` when the text holds something like a key.

## Links between outside sessions and tasks

Owner only, on this computer. A conversation of a coding app outside Girru can be linked to one task of the Board. Only the link and the conversation's name (secrets removed) are saved. Linking starts nothing and changes nothing on the task. Agents have no tool for it.

### GET /api/session-links/tasks
The open tasks that can be chosen: `{ tasks: [{ boardId, cardId, no, title, state, projectId, projectName, closed }] }`.

### GET /api/session-links/sessions/:id
`{ rev, task }`; `task` is `null` without a link. A linked task that was finished or archived later stays, with `closed: true`.

### PUT /api/session-links/sessions/:id
`{ task: { boardId, cardId } | null, rev }` links, moves or unlinks. `rev` is the value last read (`null` when there was none). `409 link_changed` when the link changed meanwhile, `409 task_closed` for a finished task, `404 not_found`; nothing is changed then.

### GET /api/session-links/cards/:boardId/:cardId
The conversations linked to a task: `{ sessions: [{ id, source, title, state, updatedAt, rev }] }`. `state` is `found`, `missing` (the app's folders were all read and its history file is gone), `elsewhere` (linked on another computer) or `unknown` (it could not be told, for example because a folder or file could not be read).

### POST /api/session-links/cards/:boardId/:cardId/unlink
`{ sessionId, rev }` → `{ rev }`.

## Runs

Everything that runs (chat replies, agent tasks, small helpers, coding apps, system jobs, chats waiting for an OK) in one read model. The owner sees every run; anyone else sees only their own, never system jobs or agent check-ins. Texts are secret-redacted.

### GET /api/runs
Query: `place` (`running` | `waiting` | `finished` | `failed`), optional `kind` (`chat` | `task` | `helper` | `code` | `job`), `agent`, `project`, `q`, `before` (the `next` value of the previous page), `limit` (up to 100). Returns `{ runs, next, counts: { running, waiting } }`, newest first. Each run has a plain `reason` (`code`, `title`, `text`, `bug`) when it waits, failed or stopped.

### GET /api/runs/item/:id
One run (`chat:…`, `task:…`, `code:…`, `job:…`, `approval:…`): `{ run, steps, log, result, copy }`.

### POST /api/runs/item/:id/stop
Stops a working chat reply, agent task or coding app (same gates as the chat and task-run routes). Body `{}`.

### POST /api/runs/item/:id/retry
Sends a failed or stopped chat reply again, in the same chat, as a new run. Body `{}`.

### GET /api/runs/schedules
System jobs and agent check-ins (owner), chat schedules and card schedules, each with its next and last run and the last result.

### POST /api/runs/schedules
Owner only. "Schedule a task": `{ instructions, every, at, weekday?, agentId?, notify?, newChat?, model?, thinking?, projectId? }`. Makes a board card with the instructions and its repeat; each run continues that task. Returns `{ id, boardId, cardId }`.

### GET /api/runs/schedules/:id/runs
The last runs of one schedule (`job:…`, `chatsch:…`, `cardsch:…`, `checkin:…`).

## Storage

### GET /api/storage
List files

### POST /api/storage/upload
Upload file (multipart/form-data)

### DELETE /api/storage/:id
Delete file

### GET /api/storage/:id/download
Download file

---

## Extensions

### GET /api/extensions
List all extensions

### POST /api/extensions/:id/enable
Enable extension

### POST /api/extensions/:id/disable
Disable extension

### DELETE /api/extensions/:id
Delete extension

---

## Database

### GET /api/database/stats
Get database statistics

### POST /api/database/backup
Create database backup

### POST /api/database/restore
Restore from backup

### POST /api/database/vacuum
Optimize database (VACUUM)

### POST /api/database/cleanup
Delete old records (90+ days)

---

## Team (owner only, this computer only)

People who share chosen projects of the owner's company. Errors come back as codes only.

### GET /api/team
The team: members and what each may open, links not used yet, and whether the server is ready.

### POST /api/team/invite · /link · /cancel · /choices
Make a one-time invite link (`{name, access}`), show it again, cancel it, or read the numbers to pick from.

### POST /api/team/let-in · /access · /remove
Let a person in (`{inviteId, number, password}`), change what they may open, or remove them. Each needs the Girru password.

### POST /api/team/join/open · /join/state · /join/seed
The person's side: open a link, wait to be let in, and get the starter file for the company workspace.

### GET /api/team/memberships · POST /api/team/leave
The companies this account is in; leave one (`{inviteId, confirmed: true}`).

### GET /api/team/company · POST /api/team/company/start
In a company workspace: its state, and connecting once with the Girru password.

---

## Notifications

### GET /api/notifications
List notifications

### PUT /api/notifications/:id/read
Mark as read

### DELETE /api/notifications/:id
Delete notification

### GET /api/notifications/settings
Get notification settings

### PUT /api/notifications/settings
Update settings

---

## Avatar

### GET /api/avatar/settings
Get avatar settings

### PUT /api/avatar/settings
Update avatar settings

### GET /api/avatar/user/:userId
List user avatars

### POST /api/avatar/user/:userId
Create user avatar

---

## Multiverse (Worlds)

### GET /api/multiverse
List user worlds

### POST /api/multiverse
Upload world (GLB file)

### PUT /api/multiverse/:id
Update world

### DELETE /api/multiverse/:id
Delete world

### GET /api/multiverse/system
List system worlds

---

## Profile

### GET /api/profile
Get user profile

### PUT /api/profile
Update profile

### POST /api/profile/picture
Upload profile picture

---

## Tools

### GET /api/tools
List available AI tools (18 built-in)

---

## Webhooks

### GET /api/webhooks
List webhooks

### POST /api/webhooks
Create webhook

### DELETE /api/webhooks/:id
Delete webhook

---

## System

### GET /api/system/health
Health check

### GET /api/system/stats
System statistics

---

## Authentication

All endpoints except `/api/auth/*` require JWT token:

```
Authorization: Bearer <token>
```

Get token from login response and store in `localStorage`.

---

## Error Responses

```json
{
  "error": "Error message",
  "code": "ERROR_CODE"
}
```

**Status Codes:**
- 200: Success
- 400: Bad request
- 401: Unauthorized
- 403: Forbidden
- 404: Not found
- 500: Server error


### Chat file previews and command sessions

The owner-only project pane routes accept a relative `path` within the selected project:
`GET /api/chat/projects/:id/file`, `/pdf`, and `/media`.
Text previews are limited to 512 KB. The media route returns `{path,size,mime,base64}`
for supported images (PNG/JPEG/GIF/WebP/SVG), video (MP4/WebM), and audio (MP3/WAV/M4A),
or `{path,size,reason}` when hidden, unavailable, unsupported, or over the 32 MB preview limit.
Secret files and symlink targets outside the project remain refused. SVG is displayed as an
image, never as an active document. CSV and JSON previews are read-only; CSV formulas are text.

`POST /api/terminal/sessions` optionally accepts `command` (1–16,000 characters; tab and
newline allowed, but no other control or format characters (zero-width, text-direction,
tag), no line or paragraph separators and no invisible fillers, so what the owner approves
is exactly what runs; otherwise `400 invalid`). The approval shows the exact command text
with the existing `projectId`, `cols`, and `rows`. The owner reviews and approves the exact
command in chat before creation. This starts a dedicated command session in the same Girru
PTY manager, using the existing owner/loopback checks, project folder and environment rules.
Its stream exit event is the actual command-shell exit. Opening the Terminal pane attaches
the same controller and transcript, and does not create or execute another command.
`POST /api/terminal/sessions/:id/stop` requests termination without discarding the transcript;
the UI waits for the real exit event. Closing a terminal still uses DELETE.
This does not grant agents additional execution permissions.
On Windows a `command` is refused with `501 unsupported` until it is verified on a real
Windows shell; an interactive terminal still opens there. A finished command session keeps
its transcript for replay but no longer counts toward the four-terminal limit, and it is
released after the idle timeout.

`GET /api/chat/projects/:id/office?path=…` previews DOCX/XLSX inside the same owner-only
project pane. The response is `{path,kind,parts:[{name,text}],images:[{name,mime,base64}],truncated}`
or `{path,reason}`. The file cap is 16 MB, selected XML is bounded to 2 MB/128 parts,
and the projected response stays below 3 MB. Archive members are read in memory with
size and CRC checks; no files are extracted. Encrypted, split/ZIP64, malformed and
DTD/entity-bearing packages are refused. External links, macros and embedded programs
are not loaded or executed.
DOCX supports basic paragraphs, emphasis, headings, raster images and tables; layout
is approximate. XLSX shows visible sheets/rows and saved cell values, with search and
copy-cell, without recalculating formulas or loading external data. Preview limits are
20 sheets, 1,000 rows, 100 columns and 20,000 cells per sheet. Advanced formatting,
charts and legacy DOC/XLS files are not supported.

The same `/office` route also previews PPTX. It reads the presentation's ordered slide
relationships and supports up to 40 visible slides, 200 basic shapes per slide, plain/rich
text and embedded raster images. The viewer offers previous/next, slide selection and
arrow keys. Direct shape coordinates are retained where available; slides depending on
layout inheritance use a simplified content layout. Master themes, grouped shapes,
charts, embedded programs, hyperlinks, transitions and animation are not reproduced or
executed. Hidden slides are omitted. All archive, XML, image and response limits above
remain in force. Legacy PPT is not supported.

Format references: [Office Open XML document structure](https://learn.microsoft.com/en-us/office/open-xml/word/structure-of-a-wordprocessingml-document),
[SpreadsheetML structure](https://learn.microsoft.com/en-us/office/open-xml/spreadsheet/structure-of-a-spreadsheetml-document),
and [ZIP format specification](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT).

### Optional app hosts

Call Center, Trading and Browser are optional reviewed Store programs. Adding one does not by itself grant agent tools or paper execution authority. Existing paper proof, consent and ledger checks stay in the host. Activation is owner-only on loopback through `GET /api/store/apps/:id/status` and `POST /api/store/apps/:id/activation` with exactly `{enabled:boolean}`; a restart completes lifecycle changes. Removal retains app data and saved permission decisions.

Store backend programs run with Node privileges. Installed Trading renderer code is likewise trusted application code in the application origin, not an isolated third-party sandbox. Its scoped client adapter prevents accidental unrelated calls but is not a JavaScript security boundary. Only install reviewed packages from a trusted Store repository; independent backend owner verification still applies to paper execution.

### Discovery after setup

The first-run inventory is a saved scan, not an installation step. Discoverable skills include bounded, non-symlink folders under the coding-app skill roots and plugin caches; `.system` skills are included. Skills are added only after owner review in Library → Skills → From my coding apps (Look again rescans). MCP connections can be rescanned and added in Settings → MCP connections → Found, not added; added connections remain off until explicitly enabled. Settings → SSH keys lists local key metadata, while Terminal → Saved SSH hosts lists aliases from `~/.ssh/config`. Configured custom key filenames without a public half remain visible as metadata only; unconfigured files without a public half cannot be identified reliably as keys. Host aliases and SSH identities are distinct; private key contents are never imported. These section-level scans remain available after first-run setup is complete.

### Company activity during owner setup

`POST /api/setup/admin` accepts optional `companyKind` only when `workspaceType` is `company`. It may be an empty string for general work, a known activity identifier from the company catalogue, or `custom:<text>` with 1–64 trimmed Unicode letters, numbers, spaces, hyphens or underscores. Invalid kinds and kinds supplied for personal workspaces are rejected before creating the owner.

The saved answer is returned by `GET /api/first-run` and reused by the Team step to suggest departments. Existing setups without an answer remain supported. Renaming the company preserves the answer; switching to a personal workspace removes it. This field does not grant tools or change agent permissions.

### Chat details actions

`GET/PUT /api/chat/panel` keeps the Details panel layout per person: `order` (top first), `folded`, `hidden` and `diff`. Parts: `places` (the Memory and Rules rows, after Team by default), `place`, `team`, `results`, `mcp`, `memory` (From memory, last by default). Older default layouts place these rows after Team and keep From memory last. The panel's Arrange the panel menu and the chats MCP tool's `set_panel` change the same fields; a hidden part also leaves the panel's icon rail.

The chat side panel offers schedule Pause/Resume, folder reveal/copy, elapsed times and Undo for the latest reply with file changes. Pause/Resume uses the existing owner-only schedule update with the complete schedule and its `paused` flag. Undo uses the existing message checkpoint endpoint and reports a conflict when files have since changed. File rows open their selected file, and connection rows remain limited to the chat agent's granted MCP connections. Existing sub-session controls and phone setup continue to use their current flows. In the owner's chat Details panel, Memory and Rules appear directly below Team by default. In a project chat they open the project's memory and Library › Rules filtered to that project. In a chat without a project they open All memory and the Everywhere rules. The owner can move or hide the pair using Arrange the panel. Agent requests through `ui_open_panel` for `rules` or `memory` still require a project. From memory › Read by lists the agents that read the project's memory (`GET /api/memory/access/agents?scope=project:<key>&column=project`, whose agents now carry `until`, the soonest end of the agent's own exception there); clicking one opens its page › Memory, and its right-click menu (Read only, Read + write, Remove access) applies one agent rule at once through the usual access preview and apply, with Undo restoring the previous rule. The left project list contains conversations only. The right panel shows the active project's memory count from `GET /api/memory/scopes/tree` and active rule count from `GET /api/agent-rules` when available. The panel parts accepted by `PUT /api/chat/panel` and the `chats` MCP tool's `set_panel` are `place`, `team`, `results`, `memory`, `rules` and `mcp`; `rules` is still accepted from older saved layouts and devices but no longer shown.
