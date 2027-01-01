# Database Structure

Girru uses SQLite database stored in `packages/backend/.data/database.db`

---

## Core Tables

### users
User accounts
```sql
id TEXT PRIMARY KEY
email TEXT UNIQUE
password_hash TEXT
name TEXT
avatar TEXT
created_at DATETIME
```

### agents
AI agents
```sql
id TEXT PRIMARY KEY
user_id TEXT
name TEXT
emoji TEXT
system_prompt TEXT
model TEXT (claude-sonnet-4.5, gpt-4, etc)
created_at DATETIME
```

### sessions
Chat sessions
```sql
id TEXT PRIMARY KEY
agent_id TEXT
user_id TEXT
title TEXT
created_at DATETIME
```

### messages
Chat messages
```sql
id TEXT PRIMARY KEY
session_id TEXT
role TEXT (user, assistant, system)
content TEXT
created_at DATETIME
```

---

## Agent System

### agents_config
Agent configuration (cron, tools)
```sql
agent_id TEXT PRIMARY KEY
cron_enabled BOOLEAN
cron_schedule TEXT
tools_enabled TEXT (JSON array)
```

### agent_personality_versions, personality_texts, personality_file_state, personality_proposals
An agent's personality record (append-only; the current personality is the highest version).
```sql
-- agent_personality_versions: agent_id, version, traits (JSON), preset, dialect, locked,
--   locked_traits (JSON), source, based_on_version, note, created_by, created_at,
--   text_hash TEXT  -- the personality text of this version (personality_texts.hash); NULL before
--                   -- the GIRRU_STORE_P4 import; a version that does not set it keeps the one before
-- personality_texts: hash TEXT PRIMARY KEY (sha256), body TEXT  -- each text stored once
-- personality_file_state: agent_id, written_hash, written_version -- what Girru last wrote into
--   PERSONALITY.md; another hash means the file was changed outside Girru (a proposal)
-- personality_proposals: + base_text_hash, proposed_text_hash, origin ('file' | 'evolution_text')
```

### agent_handoffs
Handoff notes, one table (STORE-MAP-01 P4, migration 169).
```sql
id TEXT PRIMARY KEY, owner_id, agent_id,       -- agent_id 'app:<client>' for a coding-app note
scope_kind TEXT  -- 'conversation' | 'task' | 'project' (a coding app's note for a project)
scope_id, project_id, version,
done, remaining, next_steps, open_questions,    -- JSON lists
source TEXT      -- 'agent' | 'model' | 'fallback' | 'owner' | 'coding_app'
run_id, client, created_at
```
`memory_bridge_handoffs` still receives coding-app notes too (same id) while
`GIRRU_STORE_P4` is on, and is dropped one release later.

### agent_memory_imports, agent_package_imports
STORE-MAP-01 P5 (migration 171, used while `GIRRU_STORE_P5` is on).
```sql
-- agent_memory_imports: agent_id, memory_id (the agent drawer memory), file_hash (MEMORY.md when
--   imported), versions (history rows from .memory-versions), written_hash (what Girru last wrote)
-- agent_package_imports: id, agent_id, package_hash, schema_version, source_name,
--   refused (JSON: what the import left out), imported_by, imported_at
```
An agent's notes are one row of `memories` with `drawer_kind = 'agent'` and
`drawer_key` = the agent id; searches and the owner's memory list skip them.

### write_requests and the P6 columns
STORE-MAP-01 P6 (migrations 172-174, used while `GIRRU_STORE_P6` is on).
```sql
-- memory_bridge_folders.company_facts: 1 = company facts may reach coding-app sessions in this project
-- session_capabilities.agent_id: the agent a coding-app session works for (NULL: the owner's own run)
-- memory_bridge_handoffs.agent_id: the agent of a coding-app handoff note
-- write_requests: owner_id, request_id, verb, status ('pending' | 'done'), result (ids only), created_at
--   one row per memory-contract write that carried a request id; a retry gets the same answer
```

### agent_activity
Agent execution logs
```sql
id INTEGER PRIMARY KEY
agent_id TEXT
action TEXT
status TEXT
timestamp DATETIME
```

---

## Storage

### storage_files
File uploads
```sql
id TEXT PRIMARY KEY
user_id TEXT
filename TEXT
file_path TEXT
zone TEXT (cache, cdn)
category TEXT (audio, images, files)
size INTEGER
created_at DATETIME
```

---

## Calendar

### calendar_events
Calendar events
```sql
id TEXT PRIMARY KEY
user_id TEXT
title TEXT
start DATETIME
end DATETIME
type TEXT (meeting, deadline, reminder)
external_id TEXT
source_id TEXT
```

### calendar_sources
Calendar sources (Google, iCal)
```sql
id TEXT PRIMARY KEY
user_id TEXT
type TEXT (google, ical)
name TEXT
url TEXT
sync_enabled BOOLEAN
last_sync DATETIME
```

---

## Notifications

### notifications
User notifications
```sql
id TEXT PRIMARY KEY
user_id TEXT
type TEXT
title TEXT
message TEXT
read BOOLEAN
created_at DATETIME
```

### notification_settings
User notification preferences
```sql
user_id TEXT PRIMARY KEY
channel_in_app BOOLEAN
channel_email BOOLEAN
channel_push BOOLEAN
dnd_enabled BOOLEAN
dnd_start TIME
dnd_end TIME
```

---

## Extensions

### extension_configs
Extension settings
```sql
extension_id TEXT PRIMARY KEY
enabled BOOLEAN
settings TEXT (JSON)
installed_at DATETIME
```

### extension_migrations
Extension migration tracking
```sql
extension_id TEXT
migration_name TEXT
applied_at DATETIME
```

---

## User Worlds

### user_worlds
User-uploaded 3D worlds
```sql
id TEXT PRIMARY KEY
user_id TEXT
name TEXT
glb_file_id TEXT
thumbnail_file_id TEXT
is_public BOOLEAN
max_players INTEGER
spawn_position TEXT (JSON)
```

---

## Phone link

Migration `183_phone_link.sql`: `phone_identity` (the computer's phone-link
key), `phone_devices` (paired phones; keys and push tokens encrypted),
`phone_settings` and `phone_approvals_shown` (which approvals each phone was
shown). `phone_approvals_shown` also records each new computer of the account
that was shown to a phone as `join:<device id>`: a phone may allow or refuse
only a computer it was shown (`computer.decide`). No new table or column.

---

## Security

### credentials
Encrypted credentials vault (AES-256-GCM)
```sql
id TEXT PRIMARY KEY
user_id TEXT
service TEXT
encrypted_data TEXT
iv TEXT
created_at DATETIME
```

### agent_paths, file_reservations
Folders an agent may work in, and the files agents are editing now (migration 226). Both stay on this computer.
```sql
-- agent_paths: id, user_id, agent_id, path, access ('read' | 'edit'), session_id, card_id, task,
--   given_by_agent (NULL: the owner gave it), created_at, expires_at
--   session_id and card_id NULL: it stays until taken away; otherwise it ends with that chat's work or that board card
-- file_reservations: path_key (primary key: the real path, letter case folded where the disk ignores it), id, path,
--   user_id, agent_id, session_id, task, taken_at, expires_at (renewed while the work runs; past it the file is free)
```

### audit_logs
Security audit logs
```sql
id INTEGER PRIMARY KEY
user_id TEXT
action TEXT
resource TEXT
ip_address TEXT
timestamp DATETIME
```

### account_lockouts
Failed login tracking
```sql
user_id TEXT PRIMARY KEY
failed_attempts INTEGER
locked_until DATETIME
```

---

## Memory

Memory lives in the main database. A memory belongs to one **drawer**: `owner`, `project`, `experience`, `task` or `people`. Every change is versioned.

### memories
One remembered fact, preference, decision, lesson or event.
- `id`, `user_id` - owner of the memory
- `type`, `content`, `importance_score`, `memory_layer`
- `drawer_kind`, `drawer_key` - the drawer; for a project drawer the key is the project's slug, or its id while `GIRRU_STORE_P3` is on
- `topic_key` - a stable topic; one current memory per topic and drawer
- `embedding`, `embedding_model`, `embedding_dims` - the vector used for search
- `source_agent_id`, `metadata` - who saved it and from where
- `source`, `source_ref`, `trust` - owner, agent, coding_app, import, channel or system; checked, unchecked or imported (filled while `GIRRU_STORE_P3` is on)
- `valid_from`, `valid_to`, `superseded_by` - since when it is true; when and by which memory it was replaced. A replaced memory keeps `status = 'replaced'`: it stays in History and is never recalled

### memory_versions
Append-only history of each memory (`create`, `update`, `delete`, `forget`, `baseline`), with who made the change and why. Its `version` is the number an editor sends as `expectedVersion`; an edit based on an older version is refused with the current text.

### memory_project_scopes, memory_departments, departments
State of a project drawer (name, department, pinned, archived, Trash) and the departments projects belong to. While `GIRRU_STORE_P3` is on, `departments` is the one list for agents and projects; `memory_departments` is kept equal to it so the switch can go off again. `department_merges` keeps what a merge moved so it can be undone; `department_questions` holds what an upgrade could not decide alone.

### memory_pinned_facts, memory_access_rules, memory_access_scope_rules, memory_scope_rules
Pinned facts per company, department or project; which agents may read or write which drawers; review rules per scope.

### memory_project_keys, memory_key_state
Which project slugs were moved to project ids, and whether an owner's project keys are slugs or ids now. Start-up moves the keys to follow `GIRRU_STORE_P3`.

### change_scopes, change_events, projection_state
The change log of opted-in project drawers (one event per write, in the same transaction) and the state of each generated copy (brief file, status). Used by the storage pilot and, with `GIRRU_STORE_P6`, by every project with memory files on. `projection_state.pending_hash` (migration 182) is the hash of the file Girru is about to write, so a crash between the write and the state update is recognised as Girru's own write. A project rename is recorded in the change log too, so the brief follows.

### memory_trust, memory_trust_sources, memory_open_questions
Written while `GIRRU_STORE_P9B` is on (migration 181). `memory_trust` keeps, per memory, where it came from, how sure Girru is, whether it is verified (stated or approved by the owner, or confirmed by two trusted sources), the weight it earned from use (verified facts only) and flags such as corrected after use; `content_hash` ties the row to the text it judged. `memory_trust_sources` lists the distinct sources that stated the same text (ids and labels only). `memory_open_questions` holds a question an agent asked because no reliable memory existed, so it is asked only once.

### memory_health_events
Failed saves and recalls (`GIRRU_STORE_P9`, migration 180): ids, kinds and counts only, never memory text, kept 30 days.

### run_notes
A run's short working notes (`GIRRU_STORE_P8`, migration 178). They stay with the run, are never memory by themselves, and are cleared 14 days after the run's last note.

Files outside the database are listed in the [storage map](architecture/storage-map.md): the forget ledger, the memory helper's state and the local model check results.

### memory_cache_revisions
A counter per user and scope, raised by triggers on every memory write; recall caches use it to know they are out of date.

---

## Start-up checks

### schema_layout
One row: the highest migration this data has and the Girru version that last opened it. While `GIRRU_STORE_P3` is on, a Girru that finds migrations it does not know stops before writing anything, and a failed migration is named with an error id; the desktop start page explains both.

---

## Migrations

Migrations are SQL files in `packages/backend/src/db/migrations/`

**Naming:** `XXX_description.sql`

**Example:**
```sql
-- Migration: 001_init.sql
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL
);
```

**Auto-run:** Backend runs all migrations on startup

**Order:** Migrations run in numerical order (001, 002, 003...)

---

## Your work online

The database stays local on every computer. When the owner chooses **Keep my
work online** in **Settings › Database**, every change to shared rows is sent,
locked with the owner's key (AES-256-GCM), to a folder on the owner's own server
over SFTP (or a mounted folder), picked from or added like a Backups place.
Girru's own servers store none of it. Other computers of the same owner bring
those changes in; the later edit wins, and the edit that lost is kept in
`_girru_row_history` on that computer. A locked full copy lets a new computer
open the same account.

- With a Girru account, the key comes from the Girru password: the account key it
  opens is turned into the work key with HKDF (`girru-work-online-v1`), so every
  computer of the owner opens the work with the same password, and the account's
  recovery key is the only key to keep. The password is typed once when the work
  is first kept online; it never leaves the computer. Without a Girru account, a
  random key and its own recovery key are used, as before.

- What stays on each computer is never sent: sign-ins, devices, backup places and
  app settings (`auth_sessions`, `dpro_local_principals`, `app_settings`, …).
- Bookkeeping tables start with `_girru_`: `_girru_changes` (waiting changes),
  `_girru_row_clock` (who changed a row last), `_girru_online_state`,
  `_girru_online_seen` (the computers seen in the folder) and `_girru_row_history`
  (edits that lost, the newest 5000, never sent).
- The server folder holds only locked files: `girru-online/changes/<computer>/`,
  `girru-online/full/` and `girru-online/seen/<computer>.lock` (what each computer
  has taken). Without the key they cannot be read.
- The folder stays small: a fresh full copy is put there once a week, and a
  computer removes its own change files once every other computer has taken them
  and the full copy holds them. While any computer has not said what it took,
  nothing is removed.
- Owner routes live under `/api/backups/online` (status, send now, check the
  server, full copy, recovery key, unlock). The recovery key and unlock answer only
  this computer (a request from another address gets `online_this_computer_only`).
- Scheduled work (scheduled chats and cards, reminders, jobs, agent check-ins) runs
  on one computer only: the one named in `schedule_runner`, a single shared row. It
  is the computer the work was first kept online from; a computer that joins never
  takes it by itself. While that computer is off, schedules wait.
  `POST /api/backups/online/schedules-here` moves them to the computer that asks. A
  computer looks at the server once after it starts or wakes before it runs a
  schedule; one that cannot reach the server keeps its last known answer, so after
  a move the old computer should be online or off. Every computer needs a Girru
  version that knows this rule: an older one still runs the schedules too.
- A task run that was interrupted, and a board card that starts by itself, goes on
  only on the computer that changed it last. Apps (extensions) are set up per
  computer and keep their own timers.
- Memory is kept online with the rest: its rows (`memories`, `memory_versions`,
  pinned facts, project scopes…) are in the main database. The old index file
  `memory/memory.db` is no longer written; the search index is rebuilt from the
  rows on each computer. Markdown exports of memory are made again from the rows.
- With memory encryption on (`GIRRU_MEMORY_ENCRYPTION=on`), the memory's master
  key stays in that computer's keychain, so keeping the work online is refused
  there and the status shows it as paused.
- If every other computer is lost, a new computer opens the work with the server
  added again and the Girru password (or, for work kept online without one, the
  older recovery key). `POST /api/backups/online/unlock {placeId, password | key}`
  brings the locked full copy and opens it on the next start; this computer is
  backed up first.

### People in the owner's company (team)

The owner can let other people work in chosen projects (**Settings › Team**).
Each person has their own Girru account; nothing of the work passes through
Girru's servers.

- Each project shared has its own keys. A person receives only the keys of the
  projects they may open, sealed for their own team key (X25519 + ML-KEM-1024,
  signed with Ed25519 + ML-DSA-87). Taking a project away gives that project a
  new key, so later changes are closed to them.
- The access list (who may open what, Read or Read and write) is kept locked in
  the server folder at `girru-online/team/`; each person's copy of it is signed
  by the owner. Each person signs in to the owner's server with their own login,
  closed to their own folders.
- On the person's computer, the owner's company is **its own workspace** (its own
  data folder), never mixed with their own work. Its folder holds
  `team-company.json`, the starter file: the server sign-in sealed for the
  person's team key and signed by them, so only their Girru password opens it.
  A company workspace is never kept online on the person's own server.
- In a company workspace: `_girru_team_held` (projects brought in) and the app
  settings `team.company` (where the sign-in is kept in this computer's vault)
  and `team.company_levels` (Read or Read and write per project). A project with
  Read only is never written in: the engine refuses those changes, and the
  owner's server would not take them either.
- Removing a person (or the person leaving) wipes the company's work from their
  computer at its next round.
- Owner routes live under `/api/team` (this computer only). Agents use
  `company_people` (read only), `company_invite` and `company_invite_cancel`
  (each waits for the owner's Allow; the invite link never enters the chat).
  Letting someone in, changing access and removing need the Girru password, so
  only the owner does them, in Settings › Team.

---

### A new computer

- Set up Girru opens on one question: **I'm new to Girru** (account form, terms,
  team) or **I already use Girru**. The second offers Continue with Google or,
  for an owner without a Girru account, **Use your recovery key**: this computer
  gets its own sign-in, then the unlock sheet opens at once.
- A new computer shows a two-digit number. The computer that allows it (or the
  phone) shows three numbers; the owner picks the one the new computer shows.
  The number comes from the code both computers compute on their own; the
  screens never receive that code. A wrong pick, or "None of these", stops the
  request: nothing is sent, a computer that joined with Google is taken out of
  the account, and the owner sees that it was stopped. A stopped computer stays
  stopped on this computer even if the account service never hears the No.
  After three stopped computers in 30 minutes, allowing pauses
  (`account_join_paused`).
- A computer that joined with Google or the authenticator code has no
  commit-reveal behind its key, so Keep also shows its full 12-character check
  code on both screens and sends it with the number.
- Requests: `POST /api/computers/account/requests/approve {deviceId, number,
  publicKey, confirmed}` and `/requests/keep {deviceId, publicKey, number,
  checkCode, confirmed}`. A wrong number answers `account_join_number_wrong`.

## Database Operations

### Backup
```bash
# Via API
POST /api/database/backup

# Manual
cp packages/backend/.data/database.db backup.db
```

### Restore
```bash
# Via API
POST /api/database/restore

# Manual
cp backup.db packages/backend/.data/database.db
```

### Optimize (VACUUM)
```bash
# Via API
POST /api/database/vacuum

# Manual
sqlite3 database.db "VACUUM;"
```

### Inspect
```bash
cd packages/backend/.data
sqlite3 database.db

sqlite> .tables
sqlite> .schema users
sqlite> SELECT * FROM agents;
sqlite> .quit
```

---

## Database Size

Typical sizes:
- Empty: ~100 KB
- Small usage: ~1-5 MB
- Medium usage: ~10-50 MB
- Large usage: ~100+ MB

**Storage breakdown:**
- Messages: 60-70%
- Files metadata: 15-20%
- Other tables: 10-15%

---

## Performance

**Indexes:**
- All primary keys auto-indexed
- Foreign keys indexed
- Common query fields indexed (user_id, agent_id, session_id)

**Query optimization:**
- Use `EXPLAIN QUERY PLAN` to check queries
- Add indexes for slow queries
- Run VACUUM periodically (removes deleted data)

---

## Security

- Database file: chmod 600 (owner read/write only)
- No remote access (SQLite is file-based)
- Credentials encrypted with AES-256-GCM (full 16-byte tag). A missing key stops encryption with an error; there is no temporary key. New data is never written with AES-CBC (older CBC records stay readable). A new API key is always encrypted, even when it looks like an encrypted value, and a stored key that cannot be decrypted is kept, not erased
- Password hashes use bcrypt
- All queries use parameterized statements (prevents SQL injection)
