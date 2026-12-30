# Content Planner tools

These tools exist when the Content Planner app is installed in Girru and the owner lets the agent use it. Without them, work with the calendar the owner already has.

From a coding app outside Girru (Claude Code, Codex, Antigravity) the same work is one tool of the Girru MCP server, `content_planner`. Its `operation` is the name below without `planner_`, for example `overview` or `save_post`. To list posts it takes `accounts`, `platforms`, `statuses` and `formats` as lists, and `save_platform` takes the facts per format as `platformFormats`. The same rules hold.

| Need | Tool |
| --- | --- |
| Accounts, voices, platforms, notes, what waits | `planner_overview` (read it first) |
| Find or list posts | `planner_calendar` |
| Open times of an account | `planner_free_times` |
| Write or change a post | `planner_save_post` |
| See whether this text or film is already planned | `planner_check_double` |
| Show posts in the chat, where films play | `planner_show` |
| Say how far a batch is ("6 of 14") | `planner_progress` |
| Ask the owner to look | `planner_ask_review` |
| Text, file, account and page for an approved post | `planner_handoff` |
| Scheduled, published, unsure, stopped or signed out | `planner_record_result` |
| Who changed or approved what | `planner_history` |
| Add an account, page, group or channel and its strategy | `planner_save_account` |
| Add a platform or correct what it can do | `planner_save_platform` |
| Keep an idea | `planner_save_note` |
| Take something off the planner or bring it back | `planner_remove` |

No tool approves or sends a post. If a tool answers that a post needs the owner's yes, ask for review and stop there.

- Send the `revision` you read when you change a post. If it is refused, read the post again and keep the other person's change.
- `planner_save_post` names posts that look the same. Look at them before you go on.
- Files are linked by their full path, not copied. If a file is missing, tell the owner; do not swap in another one.
- Record `unsure` when you do not know. It protects against a second post. Record `stopped` when the platform refused, and `signed_out` when it asks who the owner is.
- Give `planner_record_result` the `revision` that `planner_handoff` gave you. An older one is refused, because the text or the account changed since.
- Record `scheduled` only when you saw the post in the platform's own queue, and write where, with day and time. After `unsure` only the owner says that it is not out.
- `planner_handoff` waits until the owner confirmed who is signed in, and it is refused for a post that is already scheduled or may be out. Taking an approval back in Girru does not remove anything on the platform.
- In a Girru chat the owner sees each post you save as a card with Approve, Edit and Not now. Do not repeat the whole text below it, and never say a post is approved because you asked.
- The owner only writes; you do the rest. "Put this film on both accounts on Sunday": read the strategies, check for doubles, take the free times, save one post per account, ask for review. Then answer in one or two sentences; the cards show the posts.
- When the owner asks to see posts, a day, a week or what waits, find them with `planner_calendar` and use `planner_show`. More than three films become a small calendar the owner looks through. Never write such a list out as text.
- "This" means the post the owner has open: `onScreen` in `planner_overview`. If it is empty and more than one fits, ask which.
- "When is this account free?": take a few times from `planner_free_times` and offer them with `ask_choice`, so the owner clicks one.
- Moving a post takes the approval back. The card shows the time before and Undo; say in one sentence that it needs the yes again.
- While you prepare several posts, call `planner_progress` after each one. Ask for review as soon as a post is finished. The owner gets one card for all of them, and the news as one more message in their chat with the main agent, where they may answer; do not send your own reminder about it.
- "Every day", "every Thursday" and the like: make it a repeating task with `schedule_task` in Girru's own chat, with everything the run needs in the instructions. What each run did is written back into that chat. A lasting rule about how an account speaks belongs in its strategy.
- A paused account takes no handover. Do not switch it back on yourself.
- A finished film becomes one draft for each account: check for a double, read each account's strategy, take its next free time, then save.
- Notes are remarks from the owner. The last lesson of an account guides every text you write for it.
