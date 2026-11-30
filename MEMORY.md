# 🧠 Girru memory

**Explain something once. Every agent, chat and coding tool works from it — on your computer, within the access you allow.**

Memory is the core of Girru. Most assistants forget a project the moment a chat ends, or keep a separate, shallow note per tool. Girru keeps one organised, versioned memory for your whole team of agents and your coding tools, and it is built to be **right, current, private and fast**.

This page explains what makes it strong. [FEATURES.md](FEATURES.md#-memory) lists every memory feature with its status, and the [storage map](docs/architecture/storage-map.md) says what is stored where, what leaves your computer and how each number below was measured.

> **Status.** ✅ = built in this repository's main branch. 🆕 = built recently and included from the next release. 🟡 = partly built. Numbers were measured locally on generated data unless a line says otherwise; they show the scale, not a guarantee for every computer.

## Key facts

One fact per line, with its status. Our memory is new, and we improve it every week.

| Fact | Status |
|---|---|
| One organised, versioned memory shared by every agent, chat and coding tool, kept on your computer | ✅ Built |
| Memory search uses the local model `qwen3-embedding:0.6b` (about 640 MB); it never chats and nothing is sent out | ✅ Built |
| 1 million memories searched in 36 ms on a Mac (Apple M6), 90 ms on a Windows PC; 10 million in 0.27 s | ✅ Built, measured |
| Memory work before each reply: about 20 ms at 100,000 memories | ✅ Built, measured |
| Right memory among the first five: 94 % direct, 96 % follow-up, 85 % indirect, 100 % two-memory and person questions | ✅ Built, measured on generated data |
| 0 leaks from places a chat may not open | ✅ Built, measured |
| "No reliable memory" instead of a guess; each reply records which memories it used | ✅ Built |
| Important memories wait for your approval; every change is versioned and can be undone | ✅ Built |
| Night work (01:00–06:00, idle and charging): reads changed files, runs imports, writes daily summaries, never forgets on its own | ✅ Built |
| One handoff format (Done / Left / Next / Blockers / Files touched / Open questions) for every agent and coding tool | ✅ Built |
| Claude Code, Codex, Gemini CLI, Antigravity, Cursor and Copilot read the same project memory at once | ✅ Built |
| First reply after a start no longer waits: memory work 825 ms → 66 ms at 100,000 memories | 🆕 Next release, measured |
| Current fact ranks above the one it replaced: 84 % (was 64 %) | 🆕 Next release, measured |
| Question about a past month gets the fact true then in first place: 60 % (was 15 %) | 🆕 Next release, measured |
| ⌘K finds memories; a number for every memory and "Where it appears"; Update the file with preview and Undo | 🆕 Next release |
| A question in one language about a memory in another: 71 % in the first five | ✅ Built, still improving |

## Words we use

| Word | Meaning |
|---|---|
| **Memory** | One saved fact, decision, lesson or note, with its source, date, version and how sure Girru is. |
| **Place** (drawer) | Where a memory belongs: you, a project, lessons, a task or people. Access is set per place. |
| **Pinned fact** | A fact loaded first in every reply, for the whole company, a department or one project. |
| **Needs you** | The list of things waiting for your decision: important new memories, conflicts, proposed updates. |
| **Handoff** | The short note an agent or coding tool leaves when it stops: Done, Left, Next, Blockers, Files touched, Open questions. |
| **Night work** | What the memory helper does at night while the computer rests. |
| **Memory helper** | A small local model used only to search memory by meaning; it never chats. |
| **History** | Every earlier version of a memory, kept when it is replaced. |

---

## The strengths at a glance

| | What it means for you |
|---|---|
| 🗂️ **One memory, organised** | You, each project, lessons, tasks and people each have their own place. Pinned facts apply to the whole company, a department or one project. |
| 🎯 **Finds the right thing** | Keywords and meaning together, in English, Arabic (dialects too), German and more. It follows the conversation, so "and where is it hosted?" is searched for the project you are talking about. |
| 🕰️ **Always current** | A new fact replaces the old one. The current fact comes before the one it replaced, and a question about the past gets the fact that was true then. |
| 🧑‍⚖️ **Careful, not confident** | It says "no reliable memory" instead of guessing, shows how sure it is, and records which memories each reply used. |
| 🔐 **Private and in your control** | It stays on your computer. Each agent's access is set by company, department and project. Important memories wait for your approval; every change is versioned and can be undone. |
| 💻 **One memory for your coding tools** | Claude Code, Codex, Antigravity, Gemini CLI, Cursor and Copilot read the same project memory, at the same time, without overwriting each other. |
| 🤝 **Smart handoffs** | Every agent and coding tool leaves the same short note before it stops — done, left, next, what blocks it, the files it changed, open questions — so the next one continues instead of starting over. |
| 🔁 **Memory and files stay in step** | Every line Girru writes into your project files carries the memory's number; Girru shows where each memory appears and keeps the copies current. |
| 🌙 **Works while you sleep** | At night, while the computer rests, it reads what changed, sums up each project's day and brings new facts to you — and never forgets anything on its own. |
| ⚡ **Fast at any size** | 1 million memories searched in 36 ms on a Mac; the first reply after a start does not wait for the index. |

---

## 🗂️ One memory, organised

- ✅ **Places by what it is about:** you (the owner), each project, lessons learned, each task, and people.
- ✅ **Three layers:** working, experiential and factual memory, each with its own importance and expiry.
- ✅ **Pinned facts** at company, department or project level, loaded first in every reply.
- ✅ **Project groups:** projects for one client or team can share what they learned.
- ✅ **One memory per topic:** the same fact is updated in place instead of piling up.
- ✅ **Readable copies:** memory is kept in the database and also written out as Markdown you can read.
- 🆕 **Find it from anywhere:** the command box (⌘K) also finds memories by meaning, in any language; a project opens straight on its own memories; chips filter the list by where memories came from (chats, files, added by you…).

## 🎯 Finds the right thing

- ✅ **Hybrid search:** keyword ranking (BM25) plus meaning (embeddings), re-ranked on your computer within a fixed time budget.
- ✅ **Arabic-aware:** Arabic is normalised, Iraqi dialect is matched to standard Arabic, and words are lightly stemmed. Word search also works for Chinese, Japanese, Thai and Hindi.
- ✅ **Understands the conversation:** short follow-ups are searched with the project or person being discussed, including their other names.
- ✅ **Questions with several parts** are searched part by part, so each fact is found.
- ✅ **Stays on the project:** memories about another project count less than memories about the one you are discussing.
- ✅ **Knowledge graph:** people, projects and things named in memories are linked.
- ✅ **Project documents:** the files you choose are read for memory, and answers can cite the file and section or page.

**Measured** on a generated world of ten projects (about 1,280 questions in English, Arabic, Iraqi dialect and German, hidden among 2,000 other memories, local embedding model), on the path a chat reply uses:

| Kind of question | Right memory among the first five |
|---|---|
| Direct ("Which database does Falcon use now?") | 94 % |
| Follow-up without the project's name | 96 % |
| Indirect (the topic came up earlier in the chat) | 85 % |
| Needs two memories together | 100 % (both found) |
| About a person | 100 % |
| No answer stored | no unrelated memory sent |
| Memories from a place the chat may not open | **0 leaks** |

On Girru's own documentation (real questions, real files), the answer was in the retrieved text for 9 of 10 questions.

## 🕰️ Always current

- ✅ **The newest fact wins:** a new fact on the same topic replaces the old one; the old one stays in History and is no longer recalled for "now" questions.
- ✅ **Conflict check:** a new memory that contradicts an existing one is flagged (a "not" on one side, or opposite words), in English, German and Arabic.
- ✅ **Questions about the past:** "What was our plan in February?" also reads the replaced fact, and the reply is told it is no longer current.
- 🆕 **Current first:** when a newer memory says something changed ("is now", "switched", "was cancelled" — also in German and Arabic), it always ranks above the older statement. Measured on the generated world: the current fact before the old one in 84 % of questions, up from 64 %.
- 🆕 **The date you asked:** in a question about a past month, the memory that was true then comes first. Measured: 60 % first place, up from 15 %.

## 🧑‍⚖️ Careful, not confident

- ✅ **"No reliable memory"** instead of a guess, and an open question waits for you; answer it and it becomes a verified fact.
- ✅ **How sure:** each memory shows how sure Girru is (how many sources agree, whether you verified it).
- ✅ **Why this answer:** each reply records which memories it used and why; you can open that record.
- ✅ **Memory as evidence:** each recalled memory reaches the reply with its project, date, whether it is current, and how sure Girru is.
- ✅ **Corrected after use:** memories corrected after a reply used them come back to you to check.
- 🆕 **It tests itself at night:** every question you answered becomes a test. Each night Girru asks it again and checks your answer still comes first; the morning report says how many passed, and a failure keeps its reason.
- 🆕 **Where the time went:** each reply shows when its first word came and, for a slow one, why (memory or starting the local model).

## 🔐 Private and in your control

- ✅ **Local first:** memory stays on your computer; background memory work uses a local model when one is available.
- ✅ **Per-agent permissions** by company, department and project, with time-limited exceptions.
- ✅ **Some things never leave:** mark a place (People by default) to reach only a model on your computer — never a provider or a coding tool.
- ✅ **One person, one action:** export everything about one person in one file, or forget it; a restored backup does not bring it back.
- ✅ **Secrets hidden:** imports and shared files are scanned, and keys, tokens and passwords are hidden before anything is saved.
- ✅ **Sensitive facts wait for you:** health, religion, politics and other special categories are never saved by an agent on its own.
- ✅ **You approve what matters:** routine facts are saved on their own; important ones wait in Needs you.
- ✅ **Nothing is lost by accident:** every add, edit and delete is versioned with who made it and why; deleted memories go to a Trash you can restore from.
- ✅ **Memory health and doctor:** a read-only night check and a doctor that finds duplicates; a fix runs only after you confirm.

## 💻 One memory for your coding tools

- ✅ **One brief, every tool:** Girru writes one project brief into `AGENTS.md`; `CLAUDE.md` and `GEMINI.md` point to it, and Cursor and Copilot get it too.
- ✅ **Memory server (MCP):** coding tools read the brief, pinned facts and the latest handoff, search project memory, suggest memories and leave handoff notes — one session per project, every read logged.
- ✅ **All at once, no overwrites:** several tools read the same memory at the same time; when two edit the same memory from the same version, one is saved and the other is refused with the newer text.
- ✅ **Handoffs between tools:** see [Smart handoffs](#-smart-handoffs) below.
- ✅ **Your text stays yours:** Girru writes only inside its own marked section.
- ✅ **Learns back:** notes you write in your coding tools' own memory files come back as suggestions for you to review.
- ✅ **Brings in what you have:** past coding chats on this computer, project documents and the names and tables of a project's local databases (never their data or passwords) — redacted, and reviewed by you first.

## 🤝 Smart handoffs

Work rarely ends in one session. Girru makes every agent and every coding tool hand over in **one shared, structured format**, so whoever comes next — another agent, another tool, or you tomorrow — knows exactly where things stand.

- ✅ **One format for everyone:** each note has the same parts — **Done**, **Left**, **Next**, **Blockers**, **Files touched** and **Open questions** (the last three only when there are any). Every note also records which version of this format it was written in, so newer Girru versions can still read older notes. A hand-over can also carry **exact items** (ids, commands, expected output) that are kept byte for byte with a SHA-256 fingerprint; the next agent sees whether they still match, and an item that would have to be changed (too long, or looks like a secret) is refused instead. Girru's own agents and Claude Code, Codex, Gemini CLI and Antigravity (through the memory server's `handoff_write`) all write it the same way.
- ✅ **Written even when nobody remembers to:** when a chat goes quiet or a task run ends without a note, Girru writes one with the free local model; if no model answers, a plain note from the last turns is kept instead.
- ✅ **The next session starts from it:** a new conversation in the same project starts from the newest note; coding tools read the latest handoff at the start (`latest_handoff`).
- ✅ **Reaches the next tool at once:** a note one tool leaves is in the memory the next tool reads, straight away.
- ✅ **Tied to the task:** a task number (T-n) brings together its notes, handoffs, chats and its line in the project's task file; a card shows "blocked" when the newest handoff names a blocker. Each task in `.girru/tasks.md` keeps the same Done / Left / Next / Log lists.
- ✅ **Easy to read later:** months of notes read as Today, Earlier this week, Earlier this month, Earlier this year and Older; the notes themselves are never rewritten or shortened.
- ✅ **Safe and versioned:** keys, tokens and passwords are hidden before a note is saved; every save is a new version; notes are never read across owners.

## 🔁 Memory and files stay in step

- 🆕 **A number for every memory:** each line Girru writes into `.girru/brief.md` and its `AGENTS.md` section carries a hidden marker with the memory's number and version.
- 🆕 **Where it appears:** a project memory's panel lists every file that holds it and whether each copy is current; agents ask the same with `memory_where`.
- 🆕 **Your own files too:** Girru finds the line in your own Markdown or text files that states the same thing, and marks it when it says something else. **Update the file** shows that one line before and after, writes only what you saw, and Undo puts it back.
- 🆕 **The other way:** when you change such a line and it no longer matches, night work brings it to Needs you as a proposed update of the memory.
- 🆕 **Interrupted writes recover:** a sync or Undo that stopped half-way is finished on the next round, so a file never stays different from memory.

## 🌙 Works while you sleep

- ✅ **Night work, on by default:** between 01:00 and 06:00, only while the computer is idle and on its charger. It stops as soon as you use the computer, unplug it, or the hours end.
- ✅ **Reads what changed:** new and changed project files are read for memory; each project's Files view says what was read and when.
- ✅ **Imports wait for you:** the imports you turned on run at night, and new facts wait in Needs you instead of being saved on their own.
- ✅ **Sums up the day:** a short summary for each project that had work today, a week summary on Mondays and a month summary on the 1st.
- ✅ **Keeps things clean, safely:** it hides any keys it finds and counts duplicates. It never forgets or deletes anything on its own; the memory doctor shows duplicates and a fix runs only after you confirm.
- ✅ **Within your limits:** it uses a model already on your computer, within a RAM limit you set (a quarter of the computer's RAM by default), and waits when free RAM is low.
- ✅ **A morning report:** one short report of what it did; while it runs you can watch each step and the file it is on.
- ✅ **A read-only health check** runs every night too, and never fixes anything by itself.
- 🆕 **Files and memory in step:** when you changed a line of your own file that is linked to a memory, night work finds it and brings it to Needs you as a proposed update of that memory, by its number.

## ⚡ Fast at any size

- ✅ **Index in memory, never on disk**, kept in step as memories change; large places use a compact index.
- ✅ Measured: **1 million memories in 36 ms** on a Mac (Apple M6) and 90 ms on a Windows PC, down from 32.6 s, with the same results; 10 million in 0.27 s on the PC.
- ✅ **Search model:** `qwen3-embedding:0.6b` (about 640 MB), on your computer; its time is included in every speed number.
- ✅ **Replies don't wait for memory:** about 20 ms of memory work before a reply at 100,000 memories.
- 🆕 **No wait after a start:** the memory index is loaded in the background right after Girru starts. Measured at 100,000 memories: memory work before the first reply 825 ms → 66 ms.
- 🆕 **A speed gate in the tests:** the backend tests fail if memory work before a reply gets slower than 250 ms (first reply) or 100 ms (later replies).
- ✅ **Local models welcome:** each turn fits the local model's real window; a small local memory helper gets ready by itself.
- 🆕 **Ollama on one click:** when Ollama (the free program that runs the search model) is missing, Setup › Your AI tools and the memory helper's card say it is needed for memory and install it when you press Install — only from ollama.com, with its signature checked before anything runs (macOS and Windows; on Linux Girru types the official command into its terminal for your password). The search model is required; the chat model stays optional.

---

## 🧪 How we test

Every number on this page comes from tests in this repository, run on our own computers. The full method, the code version and every run are in the [storage map](docs/architecture/storage-map.md#measured-on-this-computer).

**Setup**

- **Search model:** `qwen3-embedding:0.6b` (about 640 MB), running locally; the time to read each question with it is included in the speed numbers. Your chat model is your choice, so we measure the memory work before a reply, not the model's own answer time.
- **Computers:** a Mac (Apple M6, 32 GB) and a Windows PC (Intel i9-14900F, 64 GB).
- **Data:** generated. The accuracy test hides a world of ten projects and fifteen people — about 1,280 questions with known answers, conversations and topic switches, in English, Arabic, Iraqi dialect and German — among 2,000 other memories, on the same path a chat reply uses.

**Search speed** (median / slowest 5 %)

| Memories | Mac | Windows PC | Windows PC before |
|---|---|---|---|
| 100,000 | 34 / 47 ms | 95 / 114 ms | 807 ms |
| 1,000,000 | 36 / 49 ms | 90 / 105 ms | 32.6 s |
| 3,000,000 | – | 109 / 127 ms | – |
| 10,000,000 | – | 266 / 575 ms | – |

At 1 million memories the index uses about 1.3–1.5 GB of RAM; it is kept in memory and never written to disk.

**Fewer tokens per turn**

| | Before | Now |
|---|---|---|
| A chat turn | 12,958 | 10,294 |
| The start of a coding tool's memory session | 3,476 | 1,537 |
| A chat turn for a local model with an 8k window | 10,805 | 2,562 |

**Working together**

- Every installed provider passed the same memory scenario (save, recall, replace, handoff, propose, a refused wrong argument, and a recall that returns the new fact) through each way it connects: subscription command-line tools, the memory server (MCP), and a local model.
- With several programs using memory at once, the slowest searches during a save fell from 3.5 s to 19 ms, and a handoff is visible to the next tool at once (it took 2.3 s).

**Where we are still improving**

- A question in one language about a memory written in another finds it in the first five **71 %** of the time (96 % in the same language).
- Questions about a past month put the right fact first **60 %** of the time, and indirect questions find it **85 %** of the time.
- These are measurements on generated data. Real use is what we measure next.

---

## What memory does not do

- It does not retrain the AI models; "learning" means keeping approved knowledge and instructions.
- Unified memory does not mean unrestricted access: ownership, scope and permissions always apply.
- Numbers above come from local measurements on generated or repository data; your results depend on your computer, models and memories.

**Read more:** [FEATURES.md](FEATURES.md#-memory) · [Storage map](docs/architecture/storage-map.md) · [README](README.md#-unified-memory-across-your-ai-team)
