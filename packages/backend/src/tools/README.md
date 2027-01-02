# Girru — Professional Tools System

**19 professional tools** with examples-driven design for maximum AI accuracy and performance.

## 🚀 Recent Upgrades (2026-02-23)

- ✅ **NEW: execute_code tool** — Programmatic tool calling (10x faster for multi-step tasks)
- ✅ **Professional examples** — All 19 tools have 3-5 usage examples (50% better accuracy)
- ✅ **Smart filtering** — web_fetch supports maxLength + extractText (60% cheaper)
- ✅ **Tool template** — TOOL_TEMPLATE.ts for standardized new tool development

## Directory Structure

```
tools/
├── core/                       # 5 tools: exec, read, write, web_fetch, execute_code
│   ├── exec.ts
│   ├── read.ts
│   ├── write.ts
│   ├── web-fetch.ts
│   ├── execute-code.ts        # NEW: Programmatic tool calling
│   └── index.ts
│
│   ├── navigate.ts
│   ├── screenshot.ts
│   ├── extract.ts
│   ├── interact.ts
│   └── index.ts
│
├── memory/                     # the agent's memory tools (see "Memory Tools" below)
│   ├── save.ts, search.ts, recall.ts, edit.ts, forget.ts, move.ts
│   ├── review.ts, scopes.ts, graph.ts, doctor.ts, desktop.ts
│   ├── bridge.ts, project-tech.ts, project-access.ts
│   └── index.ts
│
├── desktop/                    # 1 tool: desktop_control
│   ├── desktop.ts
│   └── index.ts
│
├── storage/                    # 3 tools: storage_save, storage_search, storage_delete
│   ├── storage-save.tool.ts
│   ├── storage-search.tool.ts
│   ├── storage-delete.tool.ts
│   └── index.ts
│
├── notifications/              # 1 tool: create_reminder
│   ├── create-reminder.tool.ts
│   └── index.ts
│
├── credentials/                # 1 tool: credentials_save
│   ├── credentials-save.ts
│   └── index.ts
│
├── TOOL_TEMPLATE.ts            # Professional template for new tools
├── types.ts                    # Shared Tool / ToolResult interfaces
├── registry.ts                 # ToolsRegistry class
└── index.ts                    # createToolsRegistry() — main export (19 tools)
```

## All 19 Tools

### Core Tools (5)

| Tool | File | Description | Examples |
|------|------|-------------|----------|
| `exec` | core/exec.ts | Run whitelisted shell commands | 6 examples |
| `read` | core/read.ts | Read files from filesystem | 4 examples |
| `write` | core/write.ts | Write or create files | 3 examples |
| `web_fetch` | core/web-fetch.ts | Fetch web pages with smart filtering | 3 examples |
| `execute_code` | core/execute-code.ts | **NEW**: Execute JavaScript with toolbox access | 4 examples |

#### ⭐ execute_code — Programmatic Tool Calling

The most powerful tool for complex workflows. Instead of calling tools one-by-one (slow), write JavaScript code that uses multiple tools in loops.

**Example:**
```javascript
// Get weather for 5 cities in ONE tool call instead of 5
const cities = ['London', 'Paris', 'Berlin', 'Tokyo', 'NewYork'];
const weather = [];
for (const city of cities) {
  const result = await toolbox.exec({
    command: `curl wttr.in/${city}?format=3`
  });
  weather.push(`${city}: ${result}`);
}
return weather.join('\n');
```

**Benefits:**
- 10x faster for multi-step tasks
- 80% reduction in API costs
- Full JavaScript logic (loops, conditions, etc.)
- Runs in an isolated, permission-restricted process with a 30s timeout

### Browser

Browser is a Store app. It adds the `browser_workspace` tool, which drives a tab of the agent's own inside the Girru window through the desktop app (see `packages/desktop/README.md`). The core ships no browser engine of its own.

### Memory Tools — one memory contract

Every caller (Girru's own agents, API and local models, and coding apps over MCP) uses the
same five verbs, defined once in [`memory/contract.ts`](../memory/contract.ts). Both doors are
generated from that one definition, and the server checks every argument itself:

| Verb | Tool name | Meaning |
|------|-----------|---------|
| recall | `memory_recall` | Search the memory this caller may read |
| save | `memory_save` | A lasting fact, with an optional topic key (one fact per topic) |
| supersede | `memory_supersede` | A new text that replaces one memory; the old one stays as history |
| handoff | `memory_handoff` | Done / left / next / questions for the next agent |
| propose | `memory_propose` | A fact, decision or correction the owner reviews first |

- **Coding apps (MCP, `girru-memory`):** the five verbs plus the read tools `project_brief`,
  `pinned_facts`, `latest_handoff`, `memory_search`, `memory_where` and `project_design`, and the
  write tools `memory_propose` and `handoff_write`. See [`memory/bridge/mcp-server.ts`](../memory/bridge/mcp-server.ts).
  `memory_where` takes the id of a hidden `<!-- girru:m=<id> v=<n> -->` (memory) or
  `<!-- girru:p=<id> -->` (pinned fact) marker and tells which of the project's files hold it and
  whether each has the newest version. It also lists the project's own Markdown and text files that
  hold the memory (found by meaning, with the line and whether it says the same, something else or
  only mentions it); it never changes them: the owner updates a line with "Update the file".
- **Native tools:** the contract's native definitions are not added to every turn (that would
  grow the prompt of local models); they load on demand.
- **Tools on demand (`GIRRU_STORE_P2B`, [`on-demand.ts`](on-demand.ts)):** a turn carries the
  memory verbs in full (`memory_search`, `memory_save`, `memory_edit`, `handoff_save`), the
  `tool_load` tool and a short index of the agent's other tools (name and one line). `tool_load`
  returns the full form of granted tools by name or group; a tool that was not loaded can still be
  called and its arguments are checked against its full schema. Models with a window of 16k tokens
  or less get fewer and simpler tools. One definition ([`tool-doors.ts`](tool-doors.ts)) feeds the
  native tools, the subscription JSON protocol and MCP. Grants, policies and approvals are unchanged.
- **Guides (`GIRRU_STORE_P2`):** `guide_read` loads the full text of one of the agent's own skills
  or specialties; the prompt lists them by name and first line only.
  The agent of a chat that works with a bundled skill can load that skill here too.
- **Memory quality (`GIRRU_STORE_P9B`, [`memory/trust.ts`](memory/trust.ts)):** `memory_trust_review`
  (read only: memories corrected after use and open questions, in the owner's own turns and open
  drawers only), `memory_corrected_checked`, `memory_question_answer` and `memory_question_forget`.
  When filters a model added hide every match, `memory_search` searches the same words without them
  and says so.
  `memory_search` answers with `tookMs`; its search (`runMemorySearch`) is the one the owner sees in
  Memory › search › "As <agent>", so the page and the agent never differ.
- **The project brief** (`.girru/brief.md`, the Girru section of `AGENTS.md`, the `project_brief`
  answer) explains the task file, when to resume with `project_brief` / `latest_handoff`, when to
  call `handoff_write`, and lists the project's topics by title only; details come from
  `memory_search`.
- **Owner tools** in `memory/` (review, scopes, graph, doctor, trash, move, edit, forget) manage the
  memory from the Memory window and stay owner-only or ask for approval.
- Owner, people and personal memory never go into project files.

### Desktop Tool (1) — requires pyautogui

| Tool | File | Description | Examples |
|------|------|-------------|----------|
| `desktop_control` | desktop/desktop.ts | OS-level mouse, keyboard, screenshots | 4 examples |
| `open_in_code` | desktop/open-in-code.ts | Open a file inside a project or the data folder in the Code app, at a line. Every call needs the owner's approval. Code itself is installed from the Store | — |

### Storage Tools (3)

| Tool | File | Description | Examples |
|------|------|-------------|----------|
| `storage_save` | storage/storage-save.tool.ts | Save files to local storage | 3 examples |
| `storage_search` | storage/storage-search.tool.ts | Search stored files | 3 examples |
| `storage_delete` | storage/storage-delete.tool.ts | Delete stored files | 1 example |

### Notification Tools (1)

| Tool | File | Description | Examples |
|------|------|-------------|----------|
| `create_reminder` | notifications/create-reminder.tool.ts | Create scheduled reminders | 3 examples |

### Credentials Tools (1)

| Tool | File | Description | Examples |
|------|------|-------------|----------|
| `credentials_save` | credentials/credentials-save.ts | Securely store credentials | 3 examples |

### Company Tools (3)

The owner's company: people who share chosen projects (TEAM-ACCESS-01). Owner's own chat only.

| Tool | File | Description | Approval |
|------|------|-------------|----------|
| `company_people` | company.ts | Who is in the team and what each may open, links not used yet, the companies this account is in (read only) | None |
| `company_invite` | company.ts | Make a one-time invite link with what the person may open; the owner copies it in Settings › Team (the link never enters the chat) | Every call |
| `company_invite_cancel` | company.ts | Cancel a link not used yet | Every call |

Letting someone in, changing access, removing and opening a company need the Girru password, so the owner finishes them in Settings › Team; agents never ask for the password.

### Girru Update Tools (2)

The owner can say "update Girru" in a chat. The agent reads what is new, tells the owner, and updates only after the owner's Allow. They work only in the installed Girru app.

| Tool | File | Description | Approval |
|------|------|-------------|----------|
| `girru_update_check` | app-update.ts | Newest Girru release and its notes (read only) | None |
| `girru_update_install` | app-update.ts | Back up, check the download, install and reopen, the same as the top-bar Update button | Every call |

## Usage

```typescript
import { createToolsRegistry } from './tools/index.js';

const registry = createToolsRegistry({
  userId: 'user-123',
  sessionId: 'session-abc',
  workspaceDir: process.cwd(),
});

// Simple tool call
const result = await registry.execute('exec', {
  command: 'curl wttr.in/London?format=3'
});

// Programmatic tool calling (NEW!)
const codeResult = await registry.execute('execute_code', {
  code: `
    const cities = ['London', 'Paris', 'Berlin'];
    const weather = [];
    for (const city of cities) {
      const result = await toolbox.exec({
        command: \`curl wttr.in/\${city}?format=3\`
      });
      weather.push(\`\${city}: \${result}\`);
    }
    return weather.join('\\n');
  `
});
```

## Adding a New Tool

**Use the professional template:**

1. Copy `TOOL_TEMPLATE.ts` to your category directory
2. Follow the template structure (includes all best practices)
3. Add 3-5 professional examples
4. Export from category `index.ts`
5. Register in `tools/index.ts` inside `createToolsRegistry()`

**Template structure:**
```typescript
import type { Tool, ToolResult, ToolExecutionContext } from '../types.js';

export const myTool: Tool = {
  name: 'my_tool',
  description: 'Clear description with use cases',
  input_schema: {
    type: 'object',
    properties: {
      param: {
        type: 'string',
        description: 'Parameter description'
      },
    },
    required: ['param'],
    // IMPORTANT: Add 3-5 examples for better AI accuracy
    examples: [
      {
        param: 'example value',
        description: 'What this example demonstrates',
      },
      // ... more examples
    ],
  },
  async execute(params, context?): Promise<ToolResult> {
    // Implementation with error handling
    return {
      content: [{ type: 'text', text: 'Result' }],
    };
  },
};
```

## Best Practices

1. **Always add examples** — 3-5 examples per tool improves AI accuracy by 50%
2. **Use clear descriptions** — Explain what the tool does and when to use it
3. **Handle errors gracefully** — Return helpful error messages
4. **Add security validation** — Validate inputs, use whitelists where needed
5. **Log for debugging** — Use `console.log` with `[ToolName]` prefix
6. **Consider execute_code** — For multi-step workflows, use programmatic calling

## Performance Tips

- **Multi-step tasks**: Use `execute_code` instead of multiple separate tool calls
- **Web scraping**: Use `web_fetch` with `maxLength` and `extractText` for cheaper API calls
- **Parallel execution**: Tools are executed in parallel when possible (`Promise.all`)
- **Rate limiting**: Built-in retry logic with exponential backoff

## Security

- **execute_code**: Runs in its own Node process with the permission system on (no files, child processes, workers or addons), no environment, no code generation from strings, and time, memory and toolbox-call limits
- **exec**: Whitelist-only command execution (no arbitrary commands)
- **File operations**: Path validation to prevent traversal attacks
- **Credentials**: AES-256-GCM encryption for stored credentials

## Documentation

- Full tool reference: [docs/TOOLS.md](../../../../docs/TOOLS.md)
- Tool template: [TOOL_TEMPLATE.ts](./TOOL_TEMPLATE.ts)
- Storage map: [docs/architecture/storage-map.md](../../../../docs/architecture/storage-map.md)


## Owner-approved team administration

`team_admin_read` reads safe agent settings, available model/department choices,
personality and specialty libraries, current assignments and impact previews.
`team_agent_create` creates a permanent agent, and `team_agent_update` updates a
safe configuration subset with `expectedVersion`. Both use the same repository
commands as the owner UI. Model selection resolves through the server catalogue.
Credentials, grants, primary status, schedules and reserved local-agent settings
are not accepted.

Several agents are one request: `team_agent_update` with `draft.changes` (up to 50,
each with `agentId` and `expectedVersion`) and `team_access_apply` action
`grants_many`. Every change is checked before the first is saved; the request
lists each agent by name with old and new values.

The primary agent has every tool of Girru, the installed apps and the bundled
GenVR from the start, also tools that arrive later, until the owner edits its
tools (`mainAgentGrantsStep` in `grants.ts`). Having a tool never skips its
approval. An approval can be answered with the button, by the owner writing only
"approve" / "موافق" in that chat (`services/approve-by-word.ts`), or once and for
all with "Always allow" where the kind may stand (`always-allow.ts`). One word
answers one waiting request; "approve all" answers the others too, but each
sensitive one is still answered on its own. A plain "yes" is never enough for a
sensitive tool, a command or a connection. The tools an agent has only for being
the primary one leave with that role.

`team_list` marks an agent whose saved setting cannot run on this computer with
`runsOn` (for example a Claude API model with no key, which falls back to the
small local model, or a coding app that is not signed in) and a `fix` to offer
the owner, usually switching it with `team_agent_update`.

`board_card_run` runs one board card like the owner's Run button, optionally
with another team agent. It works only in the owner's own chat in Auto; the chat
continues by itself when the card's run is done.

`team_personality_apply` creates/edits library templates and assigns/tunes them.
`team_specialty_apply` creates/edits templates and links/unlinks specialties using
the existing specialty service. Existing `specialty_apply` is also restricted to
this management scope. Linked-template changes retain the existing revision,
impact-confirmation and locked-personality checks. Assignments never grant tools.

Team control (TEAM-CONTROL-01, `tasks/team-control.ts`) lets the main agent see
and manage the team with the same services as the owner's pages:

- `team_admin_read` actions `team_view`, `agent_profile`, `grantable_tools`,
  `mcp_servers`, `mcp_server`, `mcp_found` (servers found in the owner's other
  coding apps), `departments`, `department_delete_preview`, `agent_delete_preview`.
  No secret values are returned: MCP env and header names only.
- `team_access_apply` (tool grants, permissions), `team_mcp_apply` (add a found
  server disabled and without secrets, enable with the exact launch line, disable),
  `team_department_apply` (create, update, merge, delete, move agents and who they
  report to), `team_agent_delete` (after the delete preview).

Every write waits for the owner's approval of that exact call; grants, MCP and
delete use the `other` category so no permission mode lifts them. The main agent
never changes itself or a primary agent and never grants the team-administration
tools; the owner grants those tools to the main agent on the Permissions page.

`team_folders` (TEAM-FILES-01, `tasks/team-folders.ts`) gives other agents folders
to work in, lists them and takes them back. Rows are in `agent_paths`
(`services/agent-paths.ts`); `core/given-paths.ts` connects them to read, write,
edit and commands. A give outside the chat's project uses the `other` category, so
it always asks the owner. `services/file-reservations.ts` keeps one editor per file
(`file_reservations`): an atomic upsert with a ten-minute lease that is renewed while
the work runs; `services/work-end.ts` ends both with the chat's work.

Management is offered only to the live primary agent in the owner's own active
chat, with explicit grants. Delegations, background tasks, sub-agents, archived
chats and channel turns cannot administer the team. Execution revalidates these
facts even when an offering hint is stale. Every mutation always consumes a
one-time owner approval, including when Settings mode is Allow. A registry-bound,
nonserialized owner-command capability allows only that approved command to use
the owner UI repository authority; the original agent actor is retained for audit.
Ordinary agent actors and global repository scope rules are unchanged.

No new management grants are assigned automatically. The owner enables them for
the primary agent through the existing tool-permissions UI. In chat and the
Approvals page, requests use the existing review cards and show the exact draft.
