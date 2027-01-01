# Languages, translations and RTL

This page explains how languages work today in the Girru core and in Store items, and how to help with translation.

## Girru's own text

All of Girru's own text (the window, its built-in apps, the desktop menus, the server's replies and the terminal commands) lives in one folder per language at the repository root, **one file per page or section**:

```
locales/
  en/                       English: the only source
    meta.json               name, native name, direction, status
    chat.json               the window: one file per page or section…
    chat-view.json
    memory-desktop.json
    settings-backups.json
    trading.json            …and one per built-in app (browser, trading, terminal, security…)
    signin.json, setup.json
    desktop.json            the desktop window: menus, dialogs, notifications, its own pages
    cli.json                the terminal commands (girru / agent-player)
    server.json             the server's own messages
    server-<section>.json   the server's reply texts (server-api.json, server-auth.json…)
  de/
    meta.json
    chat.json               only the files and keys you have translated
```

The file name decides which part of Girru reads it: `server*.json` the server, `desktop.json` the desktop window, `cli.json` the terminal commands, `phone.json` the phone apps (Android and iOS); every other file belongs to the window. `scripts/i18n/areas.json` says which screen uses which file. A volunteer can take one file without touching the rest.

Not translated: text written for the agents (prompts, MCP tool descriptions, skills), logs, code, product names, sample data shown in offline practice, and what people or agents write themselves.

- **English is the source.** New text is always added to `locales/en/` first. A language may be partial: any key it does not have shows in English.
- **`meta.json`** gives `name` (in English), `nativeName`, `dir` (`ltr`, or `rtl` for Arabic, Hebrew, Persian, Urdu…) and `status`. A new language starts as `draft`. It becomes `reviewed` after the Girru team has reviewed it. When a computer is set to a language, Girru uses it automatically only if it is `reviewed`. A `draft` language is shown only when someone chooses it.
- **Keys** are plain names such as `saveChanges`. In the code a key is written `<file>.<key>`, for example `chat.saveChanges`, `server.notFound` or `desktop.quitGirru`.
- **Placeholders** such as `{name}` or `{count}` are filled in by the app. Keep them exactly; you may move them inside the sentence. In a sentence with a link or a bold word, the link or word is a placeholder too (`{link}`, `{b}`), and its own text is a separate key.
- **Plural forms** use the key with `_one`, `_other` and, where your language needs them, `_zero`, `_two`, `_few` or `_many` (the CLDR plural forms). English has `_one` and `_other`; add the forms your language uses.
- Arabic, English and German are complete and `reviewed`. With Language set to System, the desktop app selects Arabic for Arabic locales such as `ar-IQ`, `ar-EG` and `ar-SA` and uses a right-to-left layout. German locales such as `de-DE`, `de-AT` and `de-CH` select German. A language chosen in Settings takes precedence. To try a `draft` language, choose it there. Test singular and plural counts with the language selected. Pass numbers as `count` and use `_one` and `_other` messages instead of appending an English plural ending.
- Girru picks the language from Settings or from the computer's language. The server answers in the language of the request (`Accept-Language`). The desktop menus and pages follow the computer's language, the terminal follows `GIRRU_LANG` or the terminal's `LANG`, each only to a `reviewed` translation unless chosen.

### Translate a language

1. Find or open the issue for your language on the [task board](https://github.com/orgs/Dpro-at/projects/3) and say which files you will take. `npm run i18n:check -- --lang <code>` lists every file and how far it is.
2. Create `locales/<code>/` if it does not exist: copy `locales/en/meta.json` and set `name`, `nativeName`, `dir` and `"status": "draft"`. Codes look like `ar`, `de`, `pt-BR`, `zh-Hans`.
3. Copy a file from `locales/en/` and translate the values only.
4. Check it: `npm run i18n:check -- --lang <code> --file <file> --min 100`. It says ACCEPTED when the file is complete and correct, and otherwise lists the missing keys, broken placeholders and values left the same as English.
5. Open one pull request per file (or a few small files) against `develop`. Merged translations reach the app with the next weekly release.

### Translate with Girru's own agent team

A language can also be translated by a team of agents inside Girru, file by file, with the same check as for people:

1. `node scripts/i18n/agent-tasks.cjs --lang de` lists one task per file that is not complete (big files in parts of 250 texts), each with its instructions and the check command.
2. In a **test workspace** (never your real one), make a board for the language and create the cards: `GIRRU_TOKEN=<owner session> node scripts/i18n/agent-tasks.cjs --lang de --post <boardId> --column <columnId> [--agent <agentId>]`.
3. Each agent translates its file and runs `npm run i18n:check -- --lang de --file <file> --min 100`. ACCEPTED closes the task; anything else goes back to the agent with the check's list.
4. The Girru team reviews the pull request before the language's `status` becomes `reviewed`.

`node scripts/i18n/agent-tasks.cjs --lang de --log` prints the coverage per file with a time stamp, for keeping a log of time and quality.

### Check your work in the app

Two test languages are made from English while Girru runs, so screens can be checked without a translator. Choose them in Settings › Language, or in the developer console: `localStorage.setItem('girru.language', 'en-XA')` and reload.

- `en-XA` shows every text as `[!! Šéttîñgš !!]`. Text that is still plain English was not moved to the language files; a cut-off `[!!` or `!!]` shows a label that is too narrow.
- `en-XL` makes every text about 40% longer, like German, to find buttons and labels that break.

### Tools

All from the repository root, our own code (no extra packages):

| Command | What it does |
|---|---|
| `npm run i18n:check` | Problems and coverage for every language. `--lang de` lists each file; `--file chat --min 100` accepts or returns one file; `--report <file.md>` writes the language × file × app table; `--json` for tools; `--ci` is the CI gate. |
| `npm run i18n:find` | Finds text people see that is still written in the code (reads the code with the TypeScript parser: JSX text, `title`/`aria-label`/`placeholder`, user-facing fields, messages, desktop menus and dialogs, server replies, CLI output), with file and line. `--list` shows every hit, `--part cli` one part. |
| `npm run i18n:move -- --area <file> <source…>` | Moves a screen's hard-coded English into `locales/en/<file>.json` and puts `tr()` calls in its place, keeping the English on screen exactly the same. `--from-areas` uses `scripts/i18n/areas.json`; `--server` lists server reply texts; `scripts/i18n/move-all.sh` does everything. |

The check refuses: keys English does not have, changed placeholders, HTML in a value, a bad `meta.json`, English keys nothing uses, keys the code uses that English lacks, and new hard-coded text (CI). The hard-coded text that is still allowed is counted per file in `scripts/i18n/hardcoded-baseline.json`; that count may only go down.

### Add or change text in the code

- **Window** (`packages/core-ui`): add the English to `locales/en/<file>.json` (the file `scripts/i18n/areas.json` names for your screen; a new screen gets a line there) and write `tr('<file>.<key>')`, imported from `./i18n`. Values go in as `tr('chat.filesCount', { count })`. For a link, bold word or component inside a sentence use `trn('<file>.<key>', { link: <a …>…</a> })`. `tr` reads the language on screen, so it works in components, callbacks and fields read while rendering; at the top level of a module use a getter: `{ get label() { return tr('chat.send'); } }`. Parts only for developers keep `lang="en"`; a line that must stay as it is can carry an `i18n-ignore` comment.
- **Desktop** (`packages/desktop`): menus, dialogs and notifications use `desktopText('desktop.<key>')` from `page-text.cjs`. Desktop pages give each element its key with `data-t="desktop.<key>"` and keep its English in the HTML; attributes use `data-t-attr="aria-label:desktop.<key>"`; page scripts use `window.girruT('desktop.<key>', { name })`.
- **Terminal** (`packages/cli`): `cliText('cli.<key>', { name })` from `utils/text.ts`.
- **Server** (`packages/backend`): reply texts (`reply.send({ error: 'Card not found' })`) stay in English in the code and are listed in `locales/en/server-<section>.json` (`npm run i18n:move -- --server`); the reply hook gives them in the request's language. Other server words use `getTranslator(request.locale)('server.<key>')` from `packages/backend/src/i18n/index.ts`.
- **Phone apps**: the phone's Chat, Approvals, Board and Agents pages are the desktop window's own pages, so translating the window files (above) translates them on the phone too; do not copy those texts into `phone.json`. For the phone's own screens (pairing, settings, notifications), translate `locales/<lang>/phone.json`. The apps keep their own formats, made from it by `node scripts/i18n/phone.cjs --export <lang>`: Android `res/values-<lang>/strings.xml`, iOS `<lang>.lproj/Localizable.strings` (looked up by the English text). Keys starting with `ios` are iOS texts; `{arg1}` is a value the app fills in. When you add text to a phone app, run `node scripts/i18n/phone.cjs --extract` (CI fails when `locales/en/phone.json` is out of date). A new language also goes in the iPhone's Language list (`PhoneLook.languages` in `packages/mobile/ios/App/Screens/SettingsScreens.swift`): `--check` fails when that list and `locales/` differ. Until a language has its own `phone.json`, the phone's own screens stay in English while the chat page shows the language. An iOS text whose value is a number is looked up as `%lld`, not `%@`, so it stays English until the exporter learns number values; the native builds are checked on a Mac with Xcode and on Android Studio.

Right-to-left layout is still in progress: until the screens use logical CSS properties, an `rtl` language may look wrong.

## Rules for every translation

- Translate values only. Never change keys, identifiers, schema keys, stored values, commands, paths or product names such as Girru.
- Keep placeholders, plural forms, links and Markdown exactly as in English.
- Keep accessible labels translated too, and keep the plain tone of the English text.
- Translations made with AI tools are welcome. Leave `status` as `draft`; the Girru team reviews every pull request and sets `reviewed`.
- Test Arabic (RTL), long labels, mixed-direction names and paths, keyboard navigation and narrow windows.

## Store apps in more than one language

Girru translates its own built-in apps (Trading, Browser, Terminal, Security, Marketing, GenVR, Code, Content Planner…) in `locales/`. The page of a Store app such as Content Planner (`locales/<code>/content-planner.json`) is packed together with its languages, so a new language shows up after a maintainer has rebuilt the app and updated it in the Store. A third-party Store app is translated by its author: it carries its own strings. Its backend loads JSON files from an `i18n/` folder in the app package, one file per language: `i18n/en.json`, `i18n/ar.json` and so on. The folder name can be changed with `i18n.dir` in `agentplayer.plugin.json`. The extension runner registers these files when the app starts (`packages/backend/src/plugins/extension-runner.ts`), and backend code reads them with `api.t(key, locale)` (see `packages/backend/src/plugins/sdk.ts`). English is the fallback for a missing key. The app's own client interface is responsible for choosing and showing its strings.

Check an app's files with the same tool, from a Girru checkout: `npm run i18n:check -- --app <your app folder>` (add `--min 100` to require every language complete). It refuses keys English lacks and changed placeholders, and shows the coverage per language. `npm run i18n:check` also reads every `i18n/` folder with an `en.json` inside the Girru repository.

The Store manifest field `languages` lists the languages the item offers, by name, for example `["English", "Arabic"]`. List only languages that are complete. The Store's own rule still applies: the manifest text, summary and description are written in English.

## Skills and specialties

Skill and specialty content is written in English (`packages/backend/skills/<id>/SKILL.md` and the specialty sources). Do not add translated copies of a skill; the Store accepts English item files only. A skill that teaches or uses a language, such as language coaching, says so in its English instructions.

## Checks

Run `npm run i18n:check`, the core UI type check and the affected layout tests, and look at the screens in `en-XA` and `en-XL`. Describe which languages and screens you checked.
