# Team delegation

The primary agent can coordinate existing agents from an owner's chat using
three built-in tools, regardless of the primary agent's reply provider:

- `team_list`: discover up to 100 existing agents and their saved reply sources.
- `team_delegate`: submit a self-contained task to one existing agent and wait
  for its result. Include expected deliverables and acceptance criteria.
- `team_results`: collect the latest five results from the same owner's
  conversation, including results produced after a delegation approval.

Grant these tools explicitly to the primary agent through the existing tool
grant controls. No grants or agent assignments are changed automatically.
Delegation also requires `AGENT_EXEC_TOOLS=true` and owner approval for each
call. Existing approval and verification policies remain in force.

The delegate works on the model of the chat that gives it the work, with its own
personality, specialties and skill resources. A chat on Claude Code therefore
gives work that also runs on Claude Code. An optional `reply_source` names
another subscription source for that task only, optionally with one of its models
(`subscription:claude/opus`). It is shown in the approval parameters and does not
change the agent's saved model, which still counts when you talk to the agent
directly and for board tasks. Where a hand-off cannot use the chat's model, the
agent's saved model is used. Nothing switches to another source after a failure.
Subscription sources use Claude Code, Codex or Google Antigravity through the
existing restricted adapters. Local sources use the saved Ollama model. A Claude
API source uses only the agent's configured credential and the autonomous cost
gate; missing credentials or a refused budget fail without switching models.
Subscription sources consume the signed-in account's quota.

Child tools and memory permissions are intersected with the coordinator's
current grants and permissions. The chat's selected project boundary is bound
into the approval hash and restored at execution. Recursive team delegation and
alternate CLI-delegation tools are excluded from the child turn. The child does
not receive the parent conversation: share only the material needed for its task.

## Sessions

`session_start` opens a chat under the current one where an agent works on its
own. It follows the same rule: the chat's model, or the one named in
`reply_source`. The session keeps that model for later messages, and the answer
names it. A source that is not signed in on this computer is refused before
anything starts. A session never continues the exact coding-app session of the
chat that started it.

## Commands

When the owner has turned on "Agents can run commands on this computer", every
agent has `run_command` and `run_command_owner`, including agents made later. An
agent whose tools the owner chose by hand keeps exactly those.

## Folders and files

A delegated agent reads the chat's project. It changes files only in folders it
was given for that (`team_folders`, or Agents › an agent › Permissions › Paths).

- The main agent gives exact folders to one or several agents, to read or to read
  and edit. Inside the chat's project this happens at once; a call with any folder
  outside it is one request to the owner. In "Ask me" and "Plan first" every give
  asks. The folder ends with the chat's work, or with the board card it was given for.
- The owner can add a folder that stays, change its access and take any folder
  away. This counts from the agent's next step.
- Every read and change is checked on the server after `..` and links are
  resolved. Passwords, keys, `.env` files, Girru's own data, system files and other
  people's folders stay closed to every agent, the main agent included.
- A file is reserved before its first change. Only one agent gets it; the others
  can read it, and a change is refused with the holder's name and task. It is free
  when the work is done, fails or is stopped. If the process dies, the reservation
  ends after ten minutes, and at once when Girru starts again.
- `write` replaces an existing file only after this agent read it, and not when it
  changed since. `edit` compares the exact text it replaces.

Commands follow the same rules. In a given folder that is only a part of a bigger
git repository, git commands go to the owner. A delegated agent pulls only where it
may edit.

What these rules do not cover: a coding app opened outside Girru, other programs,
the owner's own editor, and a command the owner approved to run on the computer.
When a Claude reply edits with its own tools, or Claude Code is asked for help,
Girru reserves the whole folder for that time instead of single files. Codex and
Antigravity are used for reading and planning there; their changes go through
Girru's own tools.

Only one child can run per owner at a time in a process. Each child has a
four-minute deadline, at most eight tool requests, bounded prompts and bounded
results. Calls run inline; this does not start the background scheduler or Trading.
Results are encrypted at rest and scoped to owner, conversation and coordinator.

Personality context includes the effective profile name, numeric traits and
behavioral instructions. Markdown skill resources are supplied as context;
optional package scripts are not installed or executed by loading a specialty.

Each child result records application-registry tool names and execution outcomes.
This trace confirms which tool requests the application handled; it does not
prove every statement in the model report or external side effects.

An `answered` result is an attributed agent report, not an independently verified
completion. The coordinator must examine evidence and unfinished work before
combining reports. `waiting_approval`, `started` and `failed` are unfinished.
After approving a delegation, ask the coordinator to collect `team_results` and
continue. A child waiting for another tool approval does not automatically
resume its model turn. A process interruption may leave `started`; no automatic
retry is performed because prior tool effects may already have happened.

Migration 141 adds encrypted result storage. Existing agents, personalities,
memories and conversations are preserved. Deploy the migration with the normal
backend startup procedure and back up the database before activating a release.

Validation uses an isolated migrated database, stubbed Ollama and synthetic CLI
executables for all three subscription adapters. This demonstrates routing,
context, permission intersections, approval execution, result scoping and replay
refusal; it does not establish real account availability or model task quality.
