# Girru features

This is the full list of what Girru can do. The [README](README.md) gives the overview; this page goes into detail.

**Status** in the tables below:

| Status | Meaning |
|---|---|
| ✅ **Built** | In the source code on `main`. |
| 🟡 **Partly built** | Some of it is in the source, and the rest is in progress. |
| 🧭 **Planned** | On the roadmap. |

Many memory features are built behind backend switches that are turned on together for a release. The [storage map](docs/architecture/storage-map.md#memory-switches) lists each switch and its current default, and gives the measured numbers.

Being in the source does not always mean it is in an installer. The [changelog](https://girru.dev/changelog/) lists what each published version includes.

**Sections:** [Memory](#-memory) · [Desktop app and first run](#-desktop-app-and-first-run) · [Chat](#-chat) · [Meetings](#-meetings) · [Voice](#-voice) · [Agents and teams](#-agents-and-teams) · [Library](#-library) · [Board and tasks](#-board-and-tasks) · [Scheduling, runs and approvals](#-scheduling-runs-and-approvals) · [Code workspace](#-code-workspace) · [Browser](#-browser) · [Models and connections](#-models-and-connections) · [Channels](#-channels) · [Store, apps and MCP](#-store-apps-and-mcp) · [Security and privacy](#-security-and-privacy) · [Backups, settings and updates](#-backups-settings-and-updates) · [Command line](#-command-line) · [Worlds and beyond](#-worlds-and-beyond)

---

## 🧠 Memory

Girru's memory is the centre of the system. You explain something once, and every agent, chat and coding tool can work from it, within the access you allow. [MEMORY.md](MEMORY.md) explains what makes it strong, with measured numbers.

### Organised memory

| Feature | What it does | Status |
|---|---|---|
| **Drawers** | Memory is grouped by what it is about: you (the owner), each project, lessons learned, each task, and people. | ✅ Built |
| **Three layers** | Working, experiential and factual memory are kept apart, each with its own importance and expiry. | ✅ Built |
| **Pinned facts** | Facts that always apply, set at company, department or project level and loaded first in every reply. | ✅ Built |
| **Project groups** | Several projects for one client or team can share what they learned with each other. | ✅ Built |
| **Topic keys** | One memory per topic is updated in place, so the same fact does not pile up. | ✅ Built |
| **Readable copies** | Memory is kept in the database and also written out as readable Markdown files. | ✅ Built |

### Finding the right memory

| Feature | What it does | Status |
|---|---|---|
| **Hybrid search** | Combines keyword ranking (BM25) with meaning-based search (embeddings). | ✅ Built |
| **Arabic-aware search** | Arabic text is normalised, Iraqi dialect is matched to standard Arabic, and words are lightly stemmed. | ✅ Built |
| **Knowledge graph** | People, projects and things named in memories are linked to each other. Groups that keep appearing together become suggested topics. | ✅ Built |
| **Context budget and cache** | Each reply loads memory in a fixed order and within a set budget, so local models stay fast and reuse their cache. | ✅ Built |
| **Why this answer** | Each reply records which facts, memories and notes it used and why, and you can open that record. | ✅ Built |
| **Re-embedding** | When the embedding model changes, stored memories are updated so search stays correct. | ✅ Built |
| **Careful recall** | Recall is routed by what you ask, re-ranked on your computer, and says "no reliable memory" instead of guessing. | ✅ Built |
| **How sure** | Each memory shows how sure Girru is, from how many sources agree and whether you verified it. You can mark a memory as verified. | ✅ Built |
| **The newest fact wins** | A new fact on the same topic replaces the old one, which stays in History and is no longer recalled. | ✅ Built |
| **Fast at scale** | Recall keeps its index in this computer's memory only, never on disk, and keeps it in step as memories change. Large drawers use a compact index. Measured locally on generated data (Windows i9): about 90 ms for 1 million memories and 270 ms for 10 million, before 32 s at 1 million. | ✅ Built |
| **Understands the conversation** | A short follow-up such as "and where is it hosted?" is searched with the project or person the conversation is about, including the other names they go by. | ✅ Built |
| **Questions with several parts** | "Who is the contact of the client whose deadline is in March?" is searched part by part, so each fact is found. | ✅ Built |
| **Stays on the project** | Memories about another project or person count less than memories about the one the conversation is about. | ✅ Built |
| **Questions about the past** | "What was our plan in February?" or "which database did we use before the switch?" finds the older fact as well. The reply is told that it was replaced and is no longer current. A question about now never gets a replaced fact. | ✅ Built |
| **Memory as evidence** | Each recalled memory reaches the reply with its project, the day it was saved, whether it is current or replaced, and how sure Girru is, with short rules on answering for the time asked. Measured with a local model on 100,000 memories: more correct answers, especially about the past. | ✅ Built |
| **More languages for word search** | Word search also works for Chinese, Japanese, Thai and Hindi, not only for languages that put spaces between words. | ✅ Built |
| **Safe edits by agents** | An agent sees the version of each memory it reads. If the memory changed since, its edit is refused with the newer text instead of overwriting it. | ✅ Built |

### Learning, with you in control

| Feature | What it does | Status |
|---|---|---|
| **Mixed approval** | Routine facts are saved automatically. Important ones wait for your approval. | ✅ Built |
| **Review inbox** | Waiting items grouped by project, department or agent, with "accept all routine" after a preview. | ✅ Built |
| **Conflict check** | A new memory that contradicts an existing one is flagged. It catches a "not" on one side or opposite words (like and dislike, always and never), in English, German and Arabic. | ✅ Built |
| **Full history** | Every add, edit and delete is versioned with who made it and why, and can be restored. | ✅ Built |
| **Trash** | Deleted memories can be restored until the day they are finally forgotten. | ✅ Built |
| **Retention rules** | When a task is over, its details are summed up as one lesson. Memories about you, your projects and people are never forgotten automatically. | ✅ Built |
| **Weekly summary** | A short "what I learned this week" for each drawer, built without paid calls. | ✅ Built |
| **Memory doctor** | A health check that finds duplicates and other problems. A fix runs only after you confirm it. | ✅ Built |
| **Handoff notes** | When a chat goes quiet or a task run ends, a short note (done, left, next) is written so the next agent can continue. | ✅ Built |
| **Corrected after use and open questions** | Memories that were corrected after a reply used them, and questions memory could not answer, wait in Needs you. Answer a question in place and it becomes a verified fact. | ✅ Built |
| **Night self-test** | Every question you answered becomes a test. Each night Girru asks it again and checks your answer still comes first; the morning report says how many passed, and each failure keeps a reason. It never changes a memory. | ✅ Built (since 1.4.6) |
| **Memory health** | Remembering, saving, backups, coding apps and background jobs, each "ok" or "needs you". A read-only check runs at night and never fixes anything by itself. | ✅ Built |

### Access and privacy

| Feature | What it does | Status |
|---|---|---|
| **Per-agent permissions** | Read and write access is set for each kind of drawer and passed down from company to department to project. | ✅ Built |
| **Time-limited exceptions** | An agent can get extra access that ends on a date you set. | ✅ Built |
| **Secret redaction** | Imports and shared files are scanned, and keys, tokens and passwords are hidden before anything is saved or written. | ✅ Built |
| **Local first** | Memory stays on your computer. Background memory work uses a local model when one is available. | ✅ Built |
| **Stays on this computer** | Mark a memory place (People by default) so that it reaches only a model on your computer, never a provider or a coding tool. | ✅ Built |
| **One person: export and forget** | Everything about one person in one file, and forget it in one action. | ✅ Built |
| **Forgotten stays forgotten** | Forgetting removes the text and its copies; restoring an older backup does not bring it back. | ✅ Built |
| **Sensitive facts wait for you** | Facts about health, religion, politics and other special categories are never saved by an agent on its own. Other people's contact or bank details in imports are flagged. | ✅ Built |
| **Memory helper** | A small local model, used only for memory search, that gets ready by itself in the background. Until then memory uses an offline search that is weaker across languages. When Ollama (the free program that runs it) is missing, Setup › Your AI tools and the helper's card say it is needed for memory and install it on your click: only from ollama.com, signature checked first (macOS, Windows; on Linux Girru types the official command into its terminal for your password). Its Download button in App Store › Downloads brings Ollama and the model together. The chat model stays optional. | ✅ Built (since 1.4.6) |

### One memory for your coding tools

| Feature | What it does | Status |
|---|---|---|
| **One brief, every tool** | Girru writes one project brief into `AGENTS.md`. `CLAUDE.md` and `GEMINI.md` point to it, and Antigravity reads `AGENTS.md` directly, so a single update reaches Claude Code, Codex and Antigravity together. | ✅ Built |
| **Memory server (MCP)** | Coding tools can read the brief, pinned facts and the latest handoff, search project memory, suggest new memories and leave handoff notes. | ✅ Built |
| **Automatic connection** | Supported coding tools found on your computer are connected to the memory server. You can preview and undo this. | ✅ Built |
| **Your text stays yours** | Girru writes only inside its own marked section and never changes your own text around it. | ✅ Built |
| **Several tools at once** | Claude Code, Codex and Antigravity can read the same memory at the same time, each in its own program. Measured on this computer with three programs on one memory: searches stay about as fast as for one of them. | ✅ Built |
| **No tool overwrites another** | When two tools edit the same memory from the same version, one is saved and the other is refused with the newer text, so neither loses the other's work. | ✅ Built |
| **A handoff reaches the next tool** | A note one tool leaves is in the memory the next tool reads, straight away. Measured with 100,000 memories: it used to take over two seconds for the other programs to see it, now none. | ✅ Built |
| **One update for the whole project** | Say "we finished this, update everything" in a Girru chat, and you get one preview of the lot: the section Girru keeps in your project's instruction files, the note for the next tool, and the facts worth keeping. You approve once and it is written together. A folder you asked Girru to leave alone stays untouched, and the facts still wait for your review. | ✅ Built |
| **Handoffs by when** | A project with months of notes reads as Today, Earlier this week, Earlier this month, Earlier this year, Older — instead of one long list. The notes themselves are never rewritten or shortened. | ✅ Built |
| **Kept out of Git** | Generated files can be hidden from Git automatically. | ✅ Built |
| **Learn back from tools** | Notes you write in your coding tools' own memory files come back as suggestions for you to review. | ✅ Built |
| **More tool files** | Cursor and GitHub Copilot get Girru's instructions and the memory server too. | ✅ Built |
| **One memory contract** | Every model and coding tool uses the same five memory verbs (recall, save, supersede, handoff, propose), checked by the server. | ✅ Built |
| **A session per project** | A coding tool reads memory only for the project Girru opened it in. A folder path never grants anything, and every read is logged. | ✅ Built |

### Bring in what you already have

| Feature | What it does | Status |
|---|---|---|
| **Import past coding chats** | Reads conversations saved on this computer by Claude Code, Codex and Antigravity (and older Gemini CLI chats). They are redacted and you review them first. | ✅ Built |
| **Project documents** | You choose project documents to learn from. The originals are never changed. | ✅ Built |
| **Scheduled project import** | An opt-in schedule that keeps a project's facts up to date. | ✅ Built |
| **Project databases** | Girru finds a project's local databases (names and tables only, never data or passwords). You decide how much each agent can see. | ✅ Built (its screen is moving out of Memory to its own place) |

---

## 🪟 Desktop app and first run

| Feature | What it does | Status |
|---|---|---|
| **Desktop app** | Girru runs as a desktop app on macOS and Windows, with a Linux build, and keeps its data on your computer. | ✅ Built |
| **Run here or connect** | Run Girru on this computer, or connect the app to a Girru you already run elsewhere. | ✅ Built |
| **Owner account** | Sign-in is the first setup step: create the owner account with Google or email and password after accepting the Terms, or sign in; the one-time setup code stays on this computer. | ✅ Built |
| **Find what you already have** | First run looks for your projects, notes and AI tools, and you tick which folders and drives Girru may read. | ✅ Built |
| **Your AI tools** | First run finds the coding tools installed on your computer and lets you sign in to them in a built-in terminal. | ✅ Built |
| **Local model check** | First run recommends a free local model that fits this computer. | ✅ Built |
| **Your team** | Pick a company size and departments, and Girru proposes a team you hire in one step. | ✅ Built |
| **Earlier workspace** | Girru finds a workspace you used before by itself, also after a reinstall; switch in File › Choose Workspace…. | ✅ Built |
| **Uninstall** | Uninstall Girru asks whether to keep or delete this computer's data first; deleting needs a typed confirmation. | ✅ Built |
| **System permissions** | One screen asks for microphone, folder, disk and notification access. | ✅ Built |
| **Menus, tray and windows** | Native menus, a tray menu with quick actions, and chats in their own windows. | ✅ Built |
| **Bottom bar** | Choose which sections appear in the bottom bar, drag them into order, and show Approvals only when something is waiting. | ✅ Built |
| **Command palette** | Press ⌘K to jump to any section, setting or recent chat, or to search inside chats. | ✅ Built |
| **Light and dark themes** | Follow the system, or choose light or dark. | ✅ Built |
| **More interface languages** | The app is in English today. Other languages come later. | 🧭 Planned |
| **Guided first chat** | The main agent asks a few setup questions in its first conversation and shows what it can do. | 🧭 Planned |
| **Signed installers** | Installers that open without operating-system warnings. | 🧭 Planned |

## 💬 Chat

| Feature | What it does | Status |
|---|---|---|
| **Chat list** | Chats are grouped as scheduled, running, pinned, by project and archived, and you can rename, move and search them. | ✅ Built |
| **Choose who answers** | Pick the agent, the model and how deeply it thinks for each message. | ✅ Built |
| **Modes** | Let the agent ask first, accept edits, plan first, or work on its own. | ✅ Built |
| **Several agents in one chat** | Address agents by name. Group replies come one agent at a time, and the main agent can hand parts of the work to its team. | ✅ Built |
| **Steer, stop and undo** | Change direction while an agent works, stop it, and undo the files it changed. | ✅ Built |
| **Queue, edit and retry** | Queue messages while an agent is busy, edit and resend, or ask again. | ✅ Built |
| **Files and images** | Attach files and images to a message. | ✅ Built |
| **Details panel** | See how full the chat is, tokens by model, who is working, the files changed, the memory used and the connected tools. | ✅ Built |
| **Memory in replies** | See which memories a reply used, and correct, move or trash one from there. Ask Girru to remember something. | ✅ Built |
| **Secrets kept safe** | A key or password you type in chat is moved into the encrypted key store and hidden in the chat. | ✅ Built |
| **Warnings about hidden orders** | Text that tries to give your agent orders is flagged in the chat. | ✅ Built |
| **Scheduled chats** | Send a saved message to an agent on a schedule. | ✅ Built |
| **Chat and board** | Add a chat to a board, see the cards the agent suggests, and get board updates in the chat. | ✅ Built |
| **Export** | Save a chat as Markdown, with secrets removed. | ✅ Built |
| **Talking avatar beside the chat** | An agent face that shows when it is thinking or speaking. It needs the optional GenVR package. | 🟡 Partly built |
| **Girru Bot: one-to-one chats** | Girru Bot, a mode in Chat, lists every agent with its face and department, the main agent and department heads marked. Pick one to talk with it alone; filter by department, pin or hide agents. Agents can open such a chat for you when you ask. | ✅ Built (since 1.6.0) |
| **More chat tools** | Branch a reply to compare models, side chats, and sources under research answers. | 🧭 Planned |

## 🤝 Meetings

| Feature | What it does | Status |
|---|---|---|
| **Meetings in chat** | Start a meeting in one click and talk with the main agent at once. The panel beside the meeting shows who is in it; invite everyone or whole departments (optionally only their heads) from its Invite button or a suggestion in the chat, or ask the main agent to invite agents by name. | ✅ Built |
| **Turns** | Agents take turns one by one, or the meeting runs on its own. | ✅ Built |
| **Live attendance** | Invite, dismiss, keep or replace attendees while the meeting runs, from the People panel or by asking the main agent ("invite only the heads of Finance and Legal"). Every change can be undone. | ✅ Built |
| **Call screen** | A call stage with a side chat, camera on or off, screen or window sharing, and the current frame added to your next message. | ✅ Built |
| **Spoken turns** | Speak, and a pause ends your turn. Speech is turned into text on your computer. | ✅ Built |
| **Decisions become tasks** | You review the meeting summary, and the decisions you approve become board cards. | ✅ Built |
| **Live two-way voice and video** | Continuous voice and video with agents, beyond turn-by-turn speech. | 🧭 Planned |

## 🔊 Voice

| Feature | What it does | Status |
|---|---|---|
| **Dictation** | Speak into the message box (right-click the microphone, or hold ⌥Space), and your words become text on your computer. | ✅ Built |
| **Read replies aloud** | The main agent can read its replies aloud with the voice you choose, or by default. | ✅ Built |
| **Voice messages** | Record a voice message beside Send, as in a phone messenger. Girru writes it out on your computer, and the main agent answers a voice message with a voice message, its text one click away. Voice notes from Telegram and WhatsApp come next. | 🟡 Partly built |
| **Live talk** | Talk with the main agent hands-free from the headphones button. The Girru light listens, thinks and speaks, and the talk stays in the chat as text. Its avatar can take the light's place later. | ✅ Built |
| **Voice library** | Choose from local voices and hear a sample first. | ✅ Built |
| **Create and clone voices** | Design a voice, or clone one from recordings you own or have permission to use. | ✅ Built |
| **Local speech engines** | Speech runs on your computer through local engines you install from Settings or App Store › Downloads. One click brings the voice and the small program that runs it, with Girru's own pinned Python (about 25 MB): nothing else to install, on macOS, Windows or Linux. | 🟡 Partly built |
| **A voice for every agent** | Give each agent its own voice, not only the main agent. | 🟡 Partly built |
| **Streaming speech** | Fast spoken replies that stop when you start talking. | 🧭 Planned |

## 👥 Agents and teams

| Feature | What it does | Status |
|---|---|---|
| **Departments and roles** | Agents are organised in departments, each with a lead and a reporting line. | ✅ Built |
| **Org chart** | See your company as a list or a chart, and drag an agent to change who it reports to. | ✅ Built |
| **Agent page** | Set an agent's name, role, department, model, responsibilities, projects and sub-agents. | ✅ Built |
| **Personalities** | Nine adjustable traits, presets, a dialect and locks, with a shared personality library and versions. Changes an agent suggests wait for your approval. | ✅ Built |
| **Specialties** | Job descriptions that bring their own skills, tools and memory access, up to ten per agent. | ✅ Built |
| **Hiring** | Hire one agent from a specialty, or plan a bigger company and hire a whole team at once. | ✅ Built |
| **Per-agent files** | Each agent has a personality file, a memory file and a knowledge folder, with versions you can restore. | ✅ Built |
| **One personality record** | An agent's personality text and traits share one history in the database; `PERSONALITY.md` is written from it, and an outside edit of the file waits for your review. | ✅ Built |
| **One context everywhere** | Chat, task runs and coding apps give an agent the same rules, job, personality and memory. Skills load by name, full text only when needed. | ✅ Built |
| **Agent packages** | Export one agent as one file and import it on another computer. Permissions, keys and private history never travel. | ✅ Built |
| **Tool permissions** | Each kind of tool is off, ask first or allowed, per agent. | ✅ Built |
| **Scheduled check-ins** | An agent can pick up its assigned tasks on a schedule. | ✅ Built |
| **Specialty exams** | Score an agent on standard tasks for its specialty, before and after a change. | 🧭 Planned |
| **Agents on your other computers** | Your main agent gives work to agents on your other paired Girru installations. | 🧭 Planned |

## 📚 Library

| Feature | What it does | Status |
|---|---|---|
| **Personality library** | Saved personalities with a face for each, ready to give to any agent. | ✅ Built |
| **Skills** | One central library of skills: installed, in use, found on this computer, from your coding tools, or from the Girru catalogue. | ✅ Built |
| **Owner rules** | Rules for every agent, a department or chosen agents, per project, with versions, pause and undo. Safety rules are locked. Preview the exact rules one agent gets in one project. | ✅ Built |
| **Specialty templates** | Templates grouped by department. Some are ready, others are marked "coming soon" until their instructions are written. | 🟡 Partly built |

## 📋 Board and tasks

| Feature | What it does | Status |
|---|---|---|
| **Boards** | Boards for the whole company, per department, or shared between departments. | ✅ Built |
| **Four views** | Board, table, calendar and workload. | ✅ Built |
| **Task page** | Description, checklist with owners and dates, sub-tasks, comments, links and an activity log with file changes. | ✅ Built |
| **Repeating tasks** | A card that comes back on a schedule. | ✅ Built |
| **One task file per project** | `.girru/tasks.md` is read and written by every agent and coding tool and shown on the board in both directions. Finished tasks move to their own file. | ✅ Built |
| **Task numbers link everything** | A task number brings its notes, handoffs, chats and its line in the task file together. A card shows when it is blocked. | ✅ Built |
| **Rules in the project** | Owner rules are written into the project folder so coding tools follow them too. | ✅ Built |
| **Design file** | A project's design notes are kept in `DESIGN.md` for every agent. | ✅ Built |
| **Your own record types** | Define your own records and fields, and get forms and agent tools for them. | 🧭 Planned |

## ⏰ Scheduling, runs and approvals

| Feature | What it does | Status |
|---|---|---|
| **Scheduled tasks** | Recurring jobs you can run now, pause, and check recent runs for. | ✅ Built |
| **Schedules asked in the chat** | Ask an agent for a reminder or a repeating task, and its result comes back as a message in the same chat. | ✅ Built |
| **Task runs that survive restarts** | A task run is saved as it goes, picks up again after a restart, and has a clear "done" definition. | ✅ Built |
| **Approvals** | Protected actions wait for your approval. See what is waiting and the history. | ✅ Built |
| **Approve in the chat** | Write "approve" (also in Arabic or German) to allow what is waiting in that chat, or choose Always allow for a routine action. Deleting, paying, sending and changing security always ask again. | ✅ Built |
| **Several reviewers** | An approval rule can require several people to agree. | ✅ Built |
| **What agents may do** | A permissions grid per agent, plus a list of the tools that no switch covers yet. | ✅ Built |
| **Spending cap** | A daily limit for paid calls that agents make on their own. | ✅ Built |
| **Runs** | Everything that runs (replies, task runs, schedules and background jobs) in one place, and why each one stopped. | ✅ Built |

## 💻 Code workspace

| Feature | What it does | Status |
|---|---|---|
| **Project chat** | Point a chat at a project folder and see its files, Git changes and diffs. | ✅ Built |
| **Terminal** | A terminal with tabs inside the project chat. | ✅ Built |
| **Reviewed file edits** | An agent's file change is shown as a proposal, and it is applied only when you approve it. | ✅ Built |
| **Undo a reply's changes** | Every reply's file changes can be undone or redone. | ✅ Built |
| **Hand work to coding tools** | An agent can pass a coding job to Claude Code, Codex or Antigravity, with your approval. | ✅ Built |
| **Coding sessions and add-ons** | See your coding sessions, and the plugins, hooks, skills and MCP servers each one uses. | ✅ Built |
| **Pull request status** | See a project's pull request state and checks. | ✅ Built |
| **Project variables** | Keep a project's settings and keys in encrypted variables. | ✅ Built |
| **Code editor** | A full project editor next to the chat, with review of agent edits. It is an app you install from the Store, not part of the Girru download; the download is checked before it is used. | ✅ Built |
| **Open in Code** | Open project files, task lines, rule files and changed files in Code at the right line. An agent asks first. | ✅ Built |

## 🌐 Browser

| Feature | What it does | Status |
|---|---|---|
| **Agent browsing** | Agents can open pages, click, type, fill forms, read pages and take screenshots, within their permissions. | ✅ Built |
| **Built-in browser** | A browser tab inside Girru with an address bar, device sizes, extensions and import from Chrome. It needs a browser runtime that is not yet in every installer. | 🟡 Partly built |
| **Page captures** | The Capture menu in the Browser: a picture of what you see (⌘⇧S, also in the page's right-click menu), of the whole page, or of one part you point at. It is saved in the Captures folder in your data folder and copied to the clipboard, and it never leaves your computer; a small notice offers Show in folder and Undo. Tab recordings, the Captures place and the Chrome extension come next. | 🟡 Partly built |
| **Visual page editor** | Select parts of a page and change layout, styles and text, linked to reviewed source changes. | 🧭 Planned |

## 🔑 Models and connections

| Feature | What it does | Status |
|---|---|---|
| **Use your subscriptions** | Sign in to Claude Code, Codex and Antigravity and work through the plans you already have. No separate API billing is needed. | ✅ Built |
| **Local models** | Run local models through Ollama, LM Studio or another OpenAI-compatible server on your computer. A model that stops answering is noticed. | ✅ Built |
| **Local models only** | Work with no subscription at all: tools load on demand and each turn fits the model's real window (an 8k turn measured about 2,600 tokens locally). A model that misses part of the memory check is marked "memory limited". The first-run choice and the mark on screen are still to come. | 🟡 Partly built |
| **Small local helper** | Your coding tools can hand light jobs to a small local model. | ✅ Built |
| **Model per agent** | Choose the model each agent uses, including the main agent. | ✅ Built |
| **Optional API keys** | Your own provider keys can be added as an extra choice. They are stored encrypted. | ✅ Built |
| **Model providers from the Store** | Add a reviewed model provider from the Store with your own key. The key stays in the Vault and goes only to the addresses you agreed to. | ✅ Built |
| **Subscription replies on Windows** | Subscription sign-in replies on Windows as well as macOS and Linux. | 🧭 Planned |
| **Reach your agent from anywhere** | Connect to your own Girru from another device through a paired, encrypted relay, without opening router ports. | 🧭 Planned |

## 📡 Channels

| Feature | What it does | Status |
|---|---|---|
| **One channel connector** | Talk to your agents from messaging apps through one connector, with trusted senders and automatic replies off by default. | ✅ Built |
| **Telegram and Discord** | Built into the connector. | ✅ Built |
| **More messaging apps** | WhatsApp, Slack, Signal, Microsoft Teams, Matrix, email, SMS and more through the same connector. Most are not yet tested live. | 🟡 Partly built |
| **Outsiders stay outside** | People who write through a channel never see your private memory. | ✅ Built |
| **Channel setup from chat** | Set up a channel by talking to the main agent. | 🧭 Planned |

## 🧩 Store, apps and MCP

| Feature | What it does | Status |
|---|---|---|
| **Store** | One Store for apps, MCP servers, skills and specialties. Every installed file is checked first, and unreviewed apps show a warning. | ✅ Built |
| **Setups** | Add a ready team from the Store with one approval: agents with their specialties and skills, missing apps, one company note and recurring tasks (paused if you choose). Remove takes away only what the Setup added and you did not change, after a backup. | ✅ Built (since 1.5.0) |
| **Downloads** | Store › Downloads: one place for what Girru brings to this computer, with pause and resume, a free-space check, the publisher's terms in plain words, and an exact size and fingerprint check before a file is kept. Agents can suggest an item; only you add it. The voice models of Settings › Voice (the Apple-chip ones included) download here (the voice page shows the same progress, and Forget has Undo), as do the Whisper listening models; the memory helper model is shown here and downloads by itself. Under Characters, add the optional Girru 2D characters pack (about 110 MB), then open Avatars to choose from Shapes, Stick Figures, ASCII Souls, Rin and Maple. ASCII Souls animate without lip sync. Forget removes the pack from the gallery but keeps copies already assigned to agents. | 🟡 Partly built |
| **My apps** | Installed apps as a launcher, with updates, removal (with a saved copy) and pinning to the bottom bar. | ✅ Built |
| **Private apps** | Add your own app from a folder on your computer. | ✅ Built |
| **MCP connections** | Add MCP servers, choose which agents can use them, and import the ones your coding tools already use. | ✅ Built |
| **Calendar** | A Store app for Google and iCal calendars, rebuilt from the start. | 🧭 Planned |
| **Email** | A Store app for email accounts, rebuilt from the start. | 🧭 Planned |
| **Team invitations** | Invite other people to your workspace, as a Store app. | 🧭 Planned |
| **Public chat rooms** | A chat room for a website, as a Store app. | 🧭 Planned |
| **Lighter core** | Apps are downloaded from the Store when you install them, so the core program gets smaller. Code already comes this way. | 🟡 Partly built |
| **Marketing app** | SEO reports and keywords from your connected SEO Agent account, and social post drafts. Publishing and scheduling are not built yet. | 🟡 Partly built |
| **Content Planner** | A calendar for posts on several accounts, on the page and in the chat. Posting is by hand by default and every post needs your own approval. The page is part of Girru; the app is added from the Store. | 🟡 Partly built |

## 🔐 Security and privacy

| Feature | What it does | Status |
|---|---|---|
| **Two-step sign-in** | Sign in with an authenticator app, keep recovery codes, and see or sign out signed-in devices. | ✅ Built |
| **Protected local server** | Girru listens only on your computer and checks every request, so other websites cannot reach it. | ✅ Built |
| **Encrypted key store** | Keys and passwords are stored encrypted and can be rotated. | ✅ Built |
| **Audit log** | Important actions are logged, with alerts and export. | ✅ Built |
| **Risky tools gated** | Tools that run commands or control the computer are off unless you allow them, and ask for approval. | ✅ Built |
| **Sandbox** | Commands can run inside a container. | ✅ Built |
| **Security status** | Settings › Security › Status shows, in plain words, how each part of the owner's data is protected: saved keys and passwords, stored data, backups, links to their computers, the phone, Store and updates, the Vault and memory. Each row says Protected, Needs you, Off, Could be stronger, Not yet or Check failed, and opens the place that changes it. Check now runs a local self-check (nothing leaves the computer); the standards used are listed under Details for experts. A dot on Status and on Settings in the footer appears only when something needs the owner. Agents and coding apps can read it (`security_status`) but never change it. |
| **Vault** | A locked place for passwords, AI keys, SSH keys, database logins, cards, notes and tokens, with its own section in the footer. It opens with a passphrase (Argon2id) or Touch ID on a Mac, locks itself after a few unused minutes and when the computer sleeps, and has a recovery code shown once. Each item is sealed with its own key (AES-256-GCM). Agents only use the items the owner gave them, without seeing them (Girru puts the key into the request to the item's own site, or runs one SSH command), and an item can ask the owner each time; showing a raw value to an agent needs the owner's Touch ID or passphrase every time. Cards are never used by agents. Items can be shared with the owner's other computers or other Girru users as sealed share files (ML-KEM-768 + X25519, signed with ML-DSA-65 + Ed25519). The API keys Girru already keeps can be brought in. Coding apps use it through MCP the same way. Windows and Linux open it with the passphrase only. | ✅ Built |
| **Memory encryption** | Optionally encrypt all memory on disk and keep a log of every read. | 🧭 Planned |
| **System keychain** | Girru's secrets stay locked in the operating system's keychain (macOS Keychain, Windows, Linux keyring), on for every profile; an existing secrets file is moved once. | ✅ Built |
| **Post-quantum key agreement for computer links** | Links between your own computers add ML-KEM-768 (NIST FIPS 203) next to the classical key agreement (ECDH P-256), on for every profile; computers on an older Girru still connect with the classical one until they are updated. Phone links use it too on iPhones with iOS 26 or later; earlier iPhones and Android phones keep the classical one for now. The documents that hold a group of computers together are also signed with ML-DSA-65 (NIST FIPS 204) next to P-256, with the key pinned when the group is set up. Saved credentials and API keys are stored bound to their place and moved from the older format once. App updates are checked against the owner's signed release checksums (Ed25519 + ML-DSA-65) starting with Girru Desktop 1.7.0. | ✅ Built |

## 💾 Backups, settings and updates

| Feature | What it does | Status |
|---|---|---|
| **Daily backups** | A backup every night and before every update, with restore and a warning if one failed. | ✅ Built |
| **Recovery code** | Backups are encrypted. A recovery code, shown once and never kept by Girru, opens them on a new computer: bring a copied backup from a folder and restore it with the code. Agents can only ask you to make one. | ✅ Built |
| **Move your settings** | Export your settings to a file and import them on another computer. | ✅ Built |
| **Searchable settings** | One Settings window for the app, security, connections and workspace, with search. | ✅ Built |
| **Notifications** | In-app notices, and a desktop notice when long work ends while Girru is in the background. | ✅ Built |
| **App updates** | Girru checks for new versions, backs up and updates itself on macOS. On other systems it opens the download page. | 🟡 Partly built |
| **Your backup plan** | Choose what, how often and how many to keep, and back up to drives, network storage or the cloud, always encrypted off-site. | 🧭 Planned |

## 🔧 Command line

| Feature | What it does | Status |
|---|---|---|
| **`girru` command** | Set up, start, stop, check status, chat, import files as memory suggestions, and update with backup and rollback. | ✅ Built |
| **Health check** | `girru doctor` finds common problems and can fix some of them. | ✅ Built |
| **Skills, channels and jobs** | List and manage skills, channels and scheduled jobs from the terminal. | ✅ Built |
| **Changing settings** | Changing settings from the terminal. Showing them works today. | 🟡 Partly built |

## 🌍 Worlds and beyond

| Feature | What it does | Status |
|---|---|---|
| **GenVR spaces** | Create, search and open your 3D spaces, and see the ones you published. It needs the optional GenVR package. | 🟡 Partly built |
| **GenVR account** | Link your GenVR account and publish a world only after you confirm it. | ✅ Built |
| **3D avatars** | Give agents 3D characters. | 🟡 Partly built |
| **Film studio** | Start a film or a series in GenVR, choose its length and characters, and make it in a 3D world on the page or with an agent. | 🟡 Partly built |
| **Simulation** | Repeatable 3D environments for testing and learning. | 🟡 Partly built |
| **Phone calls** | Inbound and outbound calls through the Call Center app and a supported telephony provider. | 🟡 Partly built |
| **Paper trading** | Practice trading with a virtual balance and limited-risk bots, inside the Trading app. Market views use sample data for now. | 🟡 Partly built |
| **Phone control** | Pair your phone so agents can use it, only with your approval. | 🧭 Planned |
| **Mobile companion** | Chat, tasks, schedules and approvals from your phone. | 🧭 Planned |
| **Circuit and PCB editor** | Design circuits and boards with your agents, check them, and export manufacturing files after your approval. | 🧭 Planned |
| **Robotics and electronics** | Moving memory and skills to robots, firmware for Arduino and Raspberry Pi, and IoT devices. | 🧭 Planned |
