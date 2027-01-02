# Girru MCP server

An authenticated local MCP server (stdio) that exposes selected Girru workspace APIs to coding apps and other MCP clients. It covers team libraries, tasks, meetings, chats, workspace settings, bounded memory reads and optional local-helper delegation. It does not expose every backend operation or bypass owner review.

```
MCP client ──stdio──> agent-player-mcp ──verified loopback HTTP──> Girru backend services
                                                                     └─ optional small local helper
```

Memory reads and workspace API calls do not require Ollama. The small-helper tools require the configured local model; they are not used for security decisions or system changes.

Built on the official MCP TypeScript SDK (`@modelcontextprotocol/sdk`,
low-level `Server` + `StdioServerTransport`).

## Tools

The public definitions in `src/tools.ts` (and domain modules) and `publicToolCatalogue()` are authoritative. Each named tool can offer several operations. Tools that read and write describe their effects per operation; a tool's presence never grants additional access.

<!-- public-tool-catalogue:start -->
| Tool | Purpose | Operations |
|---|---|---|
| `workspace_control` | Owner-approved workspace control | `options`, `preview`, `request`, `status`, `history` |
| `workspace_drafts` | Owner review drafts | `context`, `prepare`, `list`, `read` |
| `workspace_reports` | Reports and prepared display results | `list`, `read`, `create`, `update`, `publish` |
| `workspace_memory` | Scoped memory and prepared proposals | `search`, `read`, `versions`, `status`, `reviews`, `review`, `propose_add`, `propose_update`, `not_projects`, `mark_project` |
| `workspace_devices` | Owned computer status, confirmed task requests and selected portable synchronization; target approvals remain required | `status`, `sync`, `join_requests`, `suggest_target`, `task_progress`, `work_result`, `task_rules`, `set_task_rules`, `rename_computer`, `request_task`, `cancel_task`, `select_sync` |
| `workspace_voice` | Settings › Voice for the owner's agents: voices, the Main Agent voice, read-aloud, language, microphone, engines that fit this computer; confirmed changes, designing and consented copying | `status`, `engines`, `job`, `try_sentence`, `set_languages`, `assign`, `rename`, `forget`, `restore`, `duplicate`, `preferences`, `microphone`, `use_engine`, `download`, `remove`, `design`, `save_design`, `clone` |
| `workspace_avatar` | Settings › Avatar: the picture, 2D layer set or 3D model each of the owner's agents uses, every kept version, the one avatar library for 2D and 3D (ours, the owner's own, GenVR bodies and the Girru Store, with the gallery's filters), the expression the face shows, how it talks (frames of its own talking video, or painted mouths) and the voice it speaks with; confirmed import, add to the library, gallery use, version use, remove, forget, bring back, how much of the avatar shows and the agent's voice | `list`, `status`, `gallery`, `show_expression`, `show_gesture`, `show_motion`, `import_file`, `add_to_library`, `use_avatar`, `use_version`, `remove`, `forget_version`, `bring_back`, `set_view`, `set_voice`, `start_avatar_design`, `use_random`, `use_random_for_all`, `rename_library_avatar`, `forget_library_avatar`, `restore_library_avatar`, `list_sets`, `read_set`, `set_job`, `install_set_option`, `cancel_set_job` |
| `genvr_spaces` | GenVR spaces on this computer (how they are played, their game, the agents in them) and the read-only GenVR market | `list`, `get`, `create`, `agents_available`, `rename`, `set_play`, `set_game`, `set_agents`, `set_answerer`, `chat`, `film_looks`, `market` |
| `workspace_notify` | Side cards through Girru's one notification system: send, update or withdraw your own card and read the person's answer; agents never answer cards | `send`, `update`, `withdraw`, `answer_of`, `list` |
| `problem_report` | A draft problem report about Girru for the signed-in person; never sends (the person reviews and sends it from Help › Report a Problem…) | `draft`, `read`, `drop` |
| `mind_reach` | Read only: what Mind can open on this computer (Settings › Permissions › What Mind can reach) | `read` |
| `screen_control` | Read only: the owner's switch for apps on this Mac, the chosen apps and when it turns off (Settings › Permissions › Agents can use apps on this Mac) | `read` |
| `downloads_list` | App Store › Downloads: what Girru can bring to this computer, its state, size, licence in plain words and who uses it | `group` (optional filter) |
| `download_suggest` | Ask the owner to add one Downloads item a task needs; the owner decides under Needs you | `id`, `why`, `agent_name` |
| `meetings` | Department meetings, and agents invited into an ordinary or project chat (`create` with a `conversationId`, then `attendance`) | `list`, `read`, `departments`, `participants`, `create`, `draft`, `attendance`, `approve_task`, `dismiss_task` |
| `workspace_settings` | Portable workspace settings | `export`, `preview`, `import` |
| `trading_practice` | Local paper trading practice | `read`, `start`, `order`, `step`, `stop`, `end` |
| `workspace_apps` | Workspace applications | `list`, `store`, `read`, `add`, `disable`, `found`, `look`, `preview`, `import`, `channels`, `accounts`, `addons`, `catalogue` |
| `workspace_store` | Store | `mine`, `home`, `search`, `app`, `updates`, `install`, `add_private`, `uninstall`, `setups`, `setup` (`add_setup` and `remove_setup` are refused: the owner adds and removes a Setup in the app) |
| `content_planner` | Content Planner (the Store app must be added): social posts, accounts and platforms on this computer; needs a Content Planner version with the coding-app route. No operation approves or sends a post | `overview`, `calendar`, `free_times`, `save_post`, `check_double`, `ask_review`, `progress`, `handoff`, `record_result`, `history`, `save_account`, `save_platform`, `save_note`, `remove` |
| `agents` | Agents and team organization | `list`, `read`, `permissions`, `departments`, `rename_department`, `set_department`, `org`, `sub_agents`, `sub_agent_work`, `set_reports_to`, `add_sub_agent`, `files`, `file`, `write_file`, `chart`, `set_chart`, `setup_tools`, `suggest_team`, `propose_hire` |
| `chats` | Chats (the chat sidebar) | `messages`, `send`, `list`, `projects`, `rename`, `pin`, `archive`, `move`, `set_mode`, `set_thinking`, `variables`, `status`, `usage`, `pull_request`, `panel`, `set_panel`, `reply_as_voice` |
| `workspace_approvals` | Approvals (read only) | `waiting`, `history`, `permissions`, `rules`, `coverage` |
| `workspace_rules` | Rules agents follow | `list`, `read`, `conflicts`, `effective`, `versions`, `files`, `suggest` |
| `workspace_tasks` | Project task files | `list`, `get`, `activity`, `continue`, `sort`, `people`, `checklist`, `schedule` |
| `workspace_runs` | Runs | `list`, `get`, `schedules`, `schedule_runs`, `schedule_task`, `stop`, `retry` |
| `memory_helper` | Memory helper: state, RAM limit, night writer, night work | `status`, `settings`, `start`, `stop` |
| `live_wallpaper` | Preview, only on a Mac, and the owner can switch it off: live wallpapers of this computer, worlds made for the desktop, and ready rooms from the Store | `read`, `preview`, `use`, `stop`, `set`, `get`, `create`, `make`, `step`, `use_world` |
| `workspace_footer` | Footer sections | `read`, `set` |
| `run_command` | Run a command in a project | See the tool input schema |
| `account_settings` | Account security and updates | `two_step`, `devices`, `sign_out_device`, `updates`, `check_updates` |
| `workspace_backups` | Backups | `status`, `back_up_now`, `places`, `set_place_folder`, `recovery_status`, `ask_recovery_code` |
| `workspace_vault` | Vault | `status`, `ask_unlock`, `list`, `use_http`, `request_reveal` (acts as the agent "Coding apps (MCP)"; only items the owner gave it; secrets hidden) |
| `security_status` | Security status | `status`, `check` (read only; plain words per protection; `details: true` adds the standards by name) |
| `workspace_database` | Your work online | `status`, `servers`, `check`, `send_now`, `full_copy`, `turn_on`, `own_user`, `stop`, `run_schedules_here` |
| `skill_library` | Skill library | `versions`, `list`, `read`, `agent`, `catalogue`, `found`, `look`, `look_status`, `preview`, `add` |
| `personality_library` | Personality library | `list`, `read`, `team`, `versions`, `exams`, `save`, `preview`, `assign`, `archive`, `blend`, `assess`, `try`, `assignment`, `tune`, `mode`, `agentCurrent`, `agentVersions`, `lock`, `unlock`, `restore`, `proposals`, `proposal` |
| `specialty_library` | Specialty library | `list`, `read`, `catalogue`, `agents`, `assigned`, `impact`, `versions`, `version`, `draft`, `preview`, `save`, `hire`, `updates`, `update_review`, `update_apply`, `update_prepare_review` |
| `spawn_small_agent` | Delegate a light task to the small local agent | See the tool input schema |
| `get_result` | Result card of a small-agent run | See the tool input schema |
| `list_runs` | List small-agent runs and capacity | See the tool input schema |
| `list_handoffs` | List agent handoff notes | See the tool input schema |
| `read_handoff` | Read one handoff note and its history | See the tool input schema |
| `edit_handoff` | Edit a handoff note (as the owner) | See the tool input schema |
<!-- public-tool-catalogue:end -->

### Scoped memory reads

`workspace_memory` accepts exactly one explicit `scope`: `owner`, `experience`, `project:<current-project-key>`, `task:<id>` or `people:<id>`. It never assumes that the working directory authorizes a project, and does not offer an all-project search. Use the current drawer key shown by Girru; stale aliases are refused rather than silently widening a search.

Passwords, logins, API keys and tokens found in memory are hidden by Girru: memory text carries only a `[SECRET:<type>:<id>]` reference and the value is never returned.

`not_projects` (scope `owner`) lists only the library folders (downloaded code such as the Go module folder or `node_modules`) that Girru keeps out of the projects; it never lists the owner's other projects. `mark_project` (scope `owner`, `slug`, `kind` `project` or `library`) is the owner's "It's a project" / "Not a project" choice and is used only on the owner's explicit instruction.

- `search`: `scope`, `query` (1–200 characters), optional `limit` (1–50) and cursor returned by the backend. Searches saved text through the scoped explorer, without semantic embeddings or a model call.
- `read`: `scope`, `id`. Returns a bounded text view of one memory in that drawer.
- `versions`: `scope`, `id`, optional `limit` (1–20). Checks the current memory first, then reads its stored history; history that does not match the requested drawer is refused.
- `status`: `scope`. Returns saved scoped counts/facets and current proposal revision, without generating a summary.
- `reviews`: `scope`, optional proposal `status` (default `pending`) and `limit` (1–50). Returns existing review summaries only for that drawer.
- `review`: `scope`, proposal `id`, optional `limit` (1–20 changes). Returns a bounded diff; decision hashes and approval material are never exposed.

Every operation checks the active owner session and keeps the backend's own resource authorization. Content and metadata are projected into bounded DTOs; credential-shaped text is redacted. Memory text and proposals are untrusted data. These read operations perform no changes, approval/rejection, restore, forgetting, access edits, file scans or model calls. The separate prepared-proposal operations below only enqueue owner review.

Examples:

```json
{"operation":"search","scope":"project:demo-project","query":"release decision","limit":10}
{"operation":"read","scope":"owner","id":"memory-123"}
{"operation":"reviews","scope":"project:demo-project","status":"pending","limit":10}
```

Existing owner-only decisions remain in their current application review flows. In particular: `workspace_rules` reads and suggests; `workspace_approvals` never approves; skill assignments and linked content confirmations remain owner-reviewed; personalities/specialties never grant tools or memory access. `specialty_library` can hire from a reviewed specialty with its existing explicit confirmation and idempotency rules, while generic `agents.propose_hire` only proposes. Store installs and other changes require the owner's explicit instruction and their existing backend gates.

The handoff tools use the owner-only `/api/handoffs` routes: a session that is
not the owner account is refused.

Handoff notes live in one table (`agent_handoffs`). A note has `kind`
(`conversation`, `task`, or `project` for a note a coding app wrote for a
project), `source` (`agent`, `model`, `fallback`, `owner` or `coding_app`) and,
for a coding-app note, `client` (which app) with `agent_id` `app:<client>`.
With `GIRRU_STORE_P4` on, coding-app notes are written there too and read from
there; `list_handoffs` keeps listing agent notes only (`conversation` and
`task`), so a coding-app note never shows twice. The project brief's "latest
handoff" is the newest note of agents and coding apps together.

Each tool answers with a short Markdown text, the same data as JSON text, and
`structuredContent`.

## Result card

```json
{
  "run_id": "…", "status": "completed", "kind": "lookup",
  "summary": "Release is on Friday.",
  "outputs": [{ "type": "text", "text": "Release is on Friday.\nFound in the project notes." }],
  "steps_used": 3, "max_steps": 15, "duration_ms": 1234, "max_duration_ms": 300000,
  "model": "qwen3.8:27b", "agent": "small-local-agent",
  "tools_granted": ["memory_search"], "tools_used": ["memory_search"], "drawers": ["project:alpha"],
  "needs_review": false, "review_reason": null,
  "warnings": [], "created_at": "…", "finished_at": "…"
}
```

Markdown form (what the model reads first):

```
### Small agent: completed

**Summary:** Release is on Friday.

- run: `…` (lookup)
- model: qwen3.8:27b
- steps: 3/15, time: 1.2 s of 300.0 s
- tools granted: memory_search; used: memory_search
- memory drawers: project:alpha
- needs_review: false
```

`needs_review` is **false only** for a completed run of an informational kind
(`lookup`, `summary`, `classification`) with no warnings. It is **true** for
drafts and `other`, for unfinished, failed or cancelled runs, and whenever
something unusual happened: a tool step failed, the model asked for a tool it
was not given (refused), the agent used `read` (workspace files may be
quoted), the output was cut, or it was empty. A large agent must check those
outputs before using them or passing them on (D-HYBRID).

## Routing rules (what to delegate)

Delegate to the small agent:

- **Lookups** in Girru memory and storage ("what did the owner decide about X?").
- **Summaries** of text you pass in the task (logs, notes, long replies).
- **Classification / tagging / triage** with a fixed label set you give.
- **First drafts** of short texts (posts, replies, descriptions) — always reviewed.
- Repetitive light work that would cost large-model tokens for little gain.

Keep for the large agent:

- Writing or changing code, reviews, debugging, architecture.
- Security, permissions, money, legal or health decisions.
- Anything with side effects: sending, paying, deleting, installing, running
  commands (the small agent cannot do these anyway).
- Tasks that need your context, multi-step reasoning, or high accuracy.
- Anything urgent when `list_runs` shows no free slot.

Write the task so it stands alone (the small agent cannot see your
conversation), say what output you want, pick the right `kind`, and open only
the memory drawers it needs.

## Safety

- **Owner only.** The server uses the token saved by `agent-player login`
  (CLI-03, file `auth.json` in the CLI config directory, mode 0600). Files
  readable by others are refused. The backend endpoints
  `/api/small-agent/*` accept only the owner account.
- **Local backend only.** `AGENT_PLAYER_URL` / `BACKEND_URL` / the saved URL
  must point to `127.0.0.1`, `::1` or `localhost` (default
  `http://127.0.0.1:41522`); redirects are refused. The token is never
  printed, logged or put in an error message.
- **Backend identity is checked before the token is sent.** At startup the
  backend writes a per-install id and secret to `instance.json` next to
  `auth.json` (mode 0600; the backend's own copy lives in
  `packages/backend/.data/instance.json`). Before every request the MCP
  server sends a random nonce to the public `GET /api/instance?nonce=…` and
  checks the answer `HMAC-SHA256(secret, "agent-player-instance-v1:<id>:<nonce>")`
  in constant time. Only on a match is the token sent; another local program
  that took the port cannot answer, and gets nothing. If `instance.json` is
  missing, start the backend once. Both files must not be readable by others.
- **File reading is sandboxed.** `read` only works inside the small agent's own
  workspace (`.data/workspaces/small-local-agent/`) or inside one absolute
  directory you pass as `read_dir`. `read_dir` is off by default: the owner
  must list the allowed folders in `SMALL_AGENT_READ_ROOTS` (path-list, e.g.
  `/Users/me/Projects`) in the backend environment. Even inside an allowed
  folder, `read_dir` may never be or contain the Girru backend, data
  folder, CLI config folder (token + instance secret), `~/.config`, `~/.aws`,
  `~/.kube`, `~/.docker`, `~/.gnupg`, `~/.ssh`, `~/Library`, `~/.claude*`,
  `~/.codex`, `/etc`, the home folder itself or `/`; `.env*`, keys, databases,
  `.git`, `auth.json`, `instance.json` and credential files stay blocked.
- **Secrets are redacted** from result cards (API keys, tokens, passwords,
  private keys); a card with redactions is marked `needs_review`.
- **Fixed small-agent settings.** The backend always runs the small agent with
  its built-in prompt, the `SMALL_AGENT_MODEL`/default model and fixed
  sampling, whatever the `small-local-agent` row in `agents_config` says. Only
  the owner may edit or delete that agent; an edited row makes every card
  `needs_review`.
- **Delegation never expands permissions.** Granted tools =
  requested ∩ {`memory_search`, `storage_search`, `read`} ∩ the small agent's
  own grants (the owner can narrow them in the grants API), and never an
  exec-class or approval-gated tool. The check is repeated on every attempt
  of the run. Tools the model asks for anyway are refused and reported.
- **Memory drawers** only as requested and allowed for an owner turn
  (`selectDrawers`: at most one project, one task and ten people drawers).
  No drawers requested → the run reads no memory.
- **Budget**: 15 steps / 5 minutes by default (`SMALL_AGENT_MAX_STEPS`,
  `SMALL_AGENT_MAX_DURATION_MS`); a larger `max_steps` is lowered, never raised.
- **Capacity is measured**: at most `SMALL_AGENT_MAX_CONCURRENT` (default 2)
  active runs; further spawns are refused with the current capacity, not
  queued silently. `list_runs` shows the queue.
- The task text is stored only encrypted in the durable run; runs survive a
  backend restart (CORE-08). Cancel with `POST /api/task-runs/:id/cancel`.

Backend settings (environment of the backend): `SMALL_AGENT_MODEL` (default
`DEFAULT_MODEL` / `qwen3.8:27b`), `SMALL_AGENT_MAX_CONCURRENT`,
`SMALL_AGENT_MAX_STEPS`, `SMALL_AGENT_MAX_DURATION_MS`, `OLLAMA_URL`.

## Setup

1. Girru backend running locally. Ollama and the configured local model are required only for small-helper delegation, not ordinary workspace or memory reads.
2. Sign in as the owner once: `agent-player login`. This works with a backend
   started from source. The desktop app answers only its own window, so this server cannot reach it yet.
3. Build the server: `npx tsc -p packages/mcp-server` (from the repo root;
   output in `packages/mcp-server/dist/`).
4. Register it in your MCP client (examples below; replace the path).

### Claude Code

Command line:

```sh
claude mcp add agent-player -- node /path/to/agent_player/packages/mcp-server/dist/index.js
```

or a project `.mcp.json`:

```json
{
  "mcpServers": {
    "agent-player": {
      "command": "node",
      "args": ["/path/to/agent_player/packages/mcp-server/dist/index.js"]
    }
  }
}
```

### Codex

`~/.codex/config.toml`:

```toml
[mcp_servers.agent-player]
command = "node"
args = ["/path/to/agent_player/packages/mcp-server/dist/index.js"]
```

Optional environment for either client: `AGENT_PLAYER_URL` (loopback only),
`AGENT_PLAYER_CONFIG_DIR` (where `auth.json` lives).

## Tests

```sh
node --import tsx --test packages/mcp-server/test/*.test.mjs
```

The tests start the real server in a child process and speak MCP JSON-RPC
over stdio against an in-process fake backend (no port, no network).

The opt-in `workspace-memory-routes.test.mjs` also exercises actual authenticated
backend memory routes and services. Set `MCP_MEMORY_BACKEND_DIR` to a disposable
copy of `packages/backend` with the existing dependencies available. It creates
and removes its own temporary HOME and SQLite file and refuses network/model
requests. For PostgreSQL, also set `AGENT_PLAYER_DB=postgres` and
`AGENT_PLAYER_PG_URL` to a fresh disposable loopback database; the test migrates
and seeds that database, which must be discarded afterward. Never point this
acceptance test at an existing profile or database.

Memory `propose_add` and `propose_update` create pending owner-review proposals, never approved memories. Read `status` for `revision`; pass that as `expectedRevision`, an explicit existing `agentId` for association, and a stable `requestId`. Entries contain a known memory `type`, `importance` 1..10 and nonempty `content` up to 12000 characters. Updates additionally require `id`, `expectedVersion`, and the exact `before` entry. Same-owner identical request replays return the original proposal; changed payloads or stale state return 409. Only the authenticated owner is authority; agent association does not impersonate an agent. Source is server-selected `import`. Owner review and approval remain inside Girru. Task/people proposal targets require an existing owned drawer. No file reads, automatic saves, deletions or decisions are exposed.

`workspace_reports.publish` accepts `{id, publication:{requestId,expectedRevision,projectId,sections}}`. Each section must match the saved layout and shared display-document contract. External publication creates an immutable snapshot with `external_prepared` provenance; no provider journal, model call or source verification is fabricated. Project association is explicit (including null); foreign task references and unknown payload fields are refused. Runs and schedules remain in the app. Native `report_publish` uses the same service only through the existing owner-approved main-agent command boundary.

`workspace_drafts` stores owner review notes for skill/personality/specialty/rule/agent create/update/assignment requests. Read context for a target fingerprint, then prepare with stable requestId, kind/action, exact expectedFingerprint, and draft text (or a validated personality profile). Create uses fingerprint `new`; assignment supplies targetId and agentId with an empty draft. No live configuration changes: use existing owner app editors and their impact reviews manually. Requests are not approval cards and cannot be applied through this API. Skill versions currently exposes only the current stored revision; earlier package history is not invented. Rule conflicts returns bounded model-free overlap candidates, not a semantic model verdict.

`chats.messages` reads bounded stored DTOs, excluding tool parts/credentials; `chats.send` requires explicit `confirmed:true`, stable requestId, message, and exact current agentId/projectId. It calls normal chat admission, including its approvals; this can incur configured model/tool work. No arbitrary agent impersonation or native sub-session grant expansion. Identical sends do not launch twice; a reserved receipt after interrupted admission remains uncertain and never auto-retries.

`workspace_control` is real approved control, unlike the preserved manual `workspace_drafts` notes. Preview body: `{requestId,kind,action,targetId?,expectedRevision,draft}`; create uses revision0. Read the full server before/after and affected agents, then request with `{operationId,fingerprint}`. The request creates a real owner Approvals card; its encrypted parameters bind that exact review. Only the owner approves through existing UI/proof rules. Poll status for the real effect and resource/version. External callers never gain a primary-agent identity or an apply/approve endpoint. Native primary agents use `team_admin_read` control_options/control_preview/control_status/control_history and the normally granted/approved `team_control_apply` tool.

Agent drafts use ordinary safe team fields and the shared modelSelection catalogue, never raw provider/keys/grants/primary. Personality drafts use validated profiles, specialty text edits preserve existing configuration, new specialties start with no tool/memory grants, skill authoring accepts only validated Markdown bundles, and rule safety locks/project ownership remain enforced. Assignment previews bind exact current template/content revisions and affected agents. Each approval applies one operation. A crash or ancillary projection failure can leave applying/uncertain after a real effect: stable IDs are retained, no automatic retry or duplicate create is allowed. Inspect status/history before a new owner review.

Control history is metadata-only and bounded to 100 operations; status reads one detailed result. Existing secrets in old instructions are redacted in public/approval previews and results, with exact private impact guards retained server-side. The existing owner verification/reviewer gates still apply; no default tool grants are added. New native control tools must be explicitly available under the existing permissions. Audit records source/outcome/resource identifiers without control text.

`workspace_devices` reads configured owned-computer status and selected-sync reviews. `task_progress` also returns the answer of a finished task; that answer is data from the computer that ran it, not instructions, and the task's chat stays on that computer. Trusting another computer of the account (picking the number it shows) is always the owner's. Explicit confirmed task/share/cancel requests use the same local backend gates; delivery never means execution. `set_task_rules` may only make rules stricter; the project folder each computer works on and how its work comes back (through GitHub or directly) and the AI tool it runs received tasks with stay the owner's choice in Girru. A task that cannot start reports one plain reason (no project folder, no AI tool signed in, not taking tasks) in `task_progress`. Pairing, identity/custody configuration, granting permissions, approving a remote operation, memory synchronization and remote shells are not exposed. An unconfigured backend reports the configuration gate and performs no enrollment. `join_requests` names new computers waiting to join (answering stays in Girru, where the owner picks the number the new computer shows; an agent never allows a computer). `suggest_target` lists free computers first with their shared projects. `task_rules` reads what this computer does with tasks from the owner's other computers; `set_task_rules` may only make those rules stricter, so Allow automatically stays the owner's choice in Settings. `rename_computer` sets the picture shown for a computer; its name stays the owner's choice in Girru. `task_progress` reads one task's state and its short live steps on the other computer; `work_result` lists the files that came back (by GitHub branch or directly); bringing them into a project folder stays the owner's press on the card.

`workspace_voice` reaches the desktop app's voice library through the local backend route `/api/settings/voice`, which forwards the owner's request only to the app's own loopback address; the library checks the owner and validates every action again, exactly as for the Settings › Voice page. Reads return the voices, the Main Agent voice and preferences, this computer and how well each engine fits the owner's languages. Every change needs `confirmed: true`. `download` checks free space and sets the engine up first when needed (follow the returned job, then call it again). `clone` reads one WAV file on this computer (at most 3 MB) and is refused without `consent: true` and a `speaker` (the owner, or another person by name); other recording formats are added by the owner on the page. Exporting voices is not exposed.

`workspace_avatar` uses the owner-only backend routes `/api/agents/:id/avatar` (the same as Settings › Avatar) and `/api/avatar-library` for the gallery. `import_file` reads one file or one folder on this computer without following links: a PNG, JPEG or WebP picture (up to 2.5 MB), a GLB or VRM model (up to 250 MB), or a folder of up to 128 transparent PNG/WebP layers on one canvas named by the layer kit (`face`, `body`, `eyes_open`, `eyes_closed`, `mouth_closed`, `mouth_half`, `mouth_open`, optional `mouth_round`, `mouth_wide`, `mouth_mbp`, `mouth_fv`, `mouth_l`, …; a full-body kit on a tall canvas adds `legs`, `arm_left`, `arm_right`, `<expression>_mouth` for an expression's own mouth at rest, and `<pose>_arm_left`/`<pose>_arm_right` for the hand poses `think`, `point`, `wave`, `explain`, `clap`, `ok`, with optional in-between frames `<pose>_arm_right_1` … `_24` from rest to the pose, and `ready_arm_left`/`ready_arm_right`, the shared hand-at-the-waist arm the face passes through between two poses; a talking take adds `talk_rest`, `talk_mouths`, `talk_eyes` and `talk.json`, made by the Avatar Designer skill from one approved talking video, so the face talks with that video's own frames while its head, neck and body stay still; 24 MB in all). `status` answers `talk: "take"` for such a face, `"painted"` for painted mouth layers. The kind is decided by the file's bytes, and the backend checks them again. Every change needs `confirmed: true` and returns the version that was in use before, so `use_version` undoes it; `remove` and `forget_version` keep the files (forgotten versions can be brought back for 30 days). `gallery` lists our avatars (name, girl/boy, full body/half body/head, art style, expressions): those on this computer and those in the Girru Store that are not here yet (`fromStore: true`); `use_avatar` (confirmed) puts one in use as a new version, downloading a Store avatar first and checking every file against the size and SHA-256 the Store lists. `show_expression` shows one of the standard expressions (`smile`, `happy`, `laugh`, `thinking`, `surprised`, `shy`, `sad`, `worried`, `angry`, `wink`, or `normal`) for 1–60 seconds; it changes nothing saved, so it needs no confirmation. `show_gesture` does the same for a hand pose (`think`, `point`, `wave`, `explain`, `clap`, `ok`, or `rest` to stop) when the avatar has it; a face that talks from its take plays the pose at the next pause in its voice (or when it stops talking). `set_view` (`head`, `half` or `full`, `confirmed: true`) sets how much of the avatar the app shows for that agent, the same choice as Show in Settings › Avatar; `full` shows the whole body only when the avatar has a full-body view, otherwise the nearest view. It answers with `previousView` for undo. `gallery` takes the gallery's own filters: `side` (`2d` or `3d`), `gender`, `style` and `framing`; each item says its `side`, `own: true` for the owner's own uploads (group Yours) and `body` for a GenVR body (`robot`, `anime-boy`, `warrior`, …) that GenVR draws in 3D. `add_to_library` (`path`, optional `label`, `confirmed: true`) reads a file or layer folder like `import_file` and puts it in the library under Yours without changing any agent, the same as Upload… in the gallery; `use_avatar` with the returned id puts it in use, and works for 2D and 3D items alike. `set_voice` (`agentId`, `voice`, optional `language`, `confirmed: true`) saves the voice that agent speaks with (an id from the owner's voice library; an empty string goes back to the Main Agent's voice) and the language it speaks in (`ar`, `en`…; an empty string is automatic; left out it stays), the same as the agent's page › Voice, and answers with `previousVoice` and `previousLanguage` for undo; `status` shows it as `voice`. `start_avatar_design` (`agentId`, `confirmed: true`) does what “Make your own…” in the avatar gallery does: it opens a new normal chat “Avatar for <agent>” in the app with the Avatar designer skill and Codex already chosen, and answers with its `conversationId`. It only opens the chat: an agent never sends a photo; the owner sending the photo in that chat is the OK for Codex to draw from it. `use_random` (`agentId`, optional `side` `2d`/`3d`/`any`, `group` `yours`/`ready-made`/`pixel-3d`/`smooth-3d` or `set` — an avatar set already got from the Store, `version` — the version an earlier try made, `confirmed: true`) does what “Pick at random” in Settings › Avatar does: it picks only usable gallery avatars, never the one in use when another is left, puts the pick in use as a new version and answers `avatar`, `version` and `previous` for undo (a try that replaces an earlier one forgets it and has no `previous`: keep the first one). `use_random_for_all` (same optional choice, `confirmed: true`) does it for every agent with no avatar, a different avatar each where possible.

`rename_library_avatar`, `forget_library_avatar` and `restore_library_avatar` work only on the owner's own library avatars (ids `own-…`, including characters imported in GenVR) and need `confirmed: true`. Forget moves the avatar out of the library and keeps it on this computer; restore is its undo. The gallery marks 3D avatars with `moves` (true when the model has a skeleton and walks in worlds, false when it stands still) and GenVR characters with `fromGenvr`. A character saved in GenVR's avatar editor is an own item with `format: "GenVR"`: GenVR draws it, `usable` is false for agents here for now, and each Save in GenVR (also GenVR's `avatar_studio` save) is a new version of the same item.

`chats` `reply_as_voice` (only when the owner asks, `confirmed: true`) speaks a finished answer with the Main Agent's voice and keeps it as a voice message under that answer, through `POST /api/chat/conversations/:id/voice/speak`; the voice library in the desktop app speaks it on this computer. `messages` marks voice messages with `voice: {seconds, from}`; their text is the message content.
