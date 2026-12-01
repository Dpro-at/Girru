# Languages, translations and RTL

This page explains how languages work today in the Girru core and in Store items, and how to help with translation.

## Girru's own text

All of Girru's own text (the interface, its built-in apps, the server and the desktop window) lives in one folder per language at the repository root:

```
locales/
  en/                 English: the only source
    meta.json         name, native name, direction, status
    common.json       interface: one flat JSON file per area…
    signin.json
    setup.json
    trading.json      …and one per built-in app (browser, memory, trading…)
    server.json       the server's own messages
    server-<app>.json an app's server words, only when people see them
    desktop.json      the desktop window: start pages, permissions, uninstall
  de/
    meta.json
    signin.json       only the files and keys you have translated
```

The file name decides which part of Girru reads it. `server.json` and `server-<app>.json` are read by the server, `desktop.json` by the desktop window, and `phone.json` (later) by the phone app. Every other file belongs to the interface and loads with its screens. A volunteer can take one file, for example one app, without touching the rest.

Not translated: text written for the agents (prompts, MCP tool descriptions, skills), logs, code, product names, and what people or agents write themselves.

- **English is the source.** New text is always added to `locales/en/` first. A language may be partial: any key it does not have shows in English.
- **`meta.json`** gives `name` (in English), `nativeName`, `dir` (`ltr`, or `rtl` for Arabic, Hebrew, Persian, Urdu…) and `status`. A new language starts as `draft`. It becomes `reviewed` only after a native speaker has checked it. When a computer is set to a language, Girru uses it automatically only if it is `reviewed`. A `draft` language is shown only when someone chooses it.
- **Keys** are plain names such as `signInTitle`. In the code a key is written `<file>.<key>`, for example `signin.signInTitle`, `server.notFound` or `desktop.failedTitle`.
- **Placeholders** such as `{name}` or `{count}` are filled in by the app. Keep them exactly; you may move them inside the sentence.
- **Plural forms** use the key with `_one`, `_other` and, where your language needs them, `_zero`, `_two`, `_few` or `_many` (the CLDR plural forms). English has `_one` and `_other`; add the forms your language uses.
- Girru picks the language from Settings or from the computer's language. Until the Language setting is in Settings, it follows the computer. The server answers in the language of the request (`Accept-Language`) when it has it. The desktop pages follow the computer's language, again only to a `reviewed` translation.

Text moves to the language files one part at a time. Today: sign-in and the setup window (`AuthBoundary.tsx`, `FirstRunSetup.tsx`, `PublicShell.tsx`), the server's general error messages, and the desktop window's pages (starting, could not start, permissions, uninstall, screen picker). Other screens and the desktop menus and dialogs still have their text in the code. Moving a screen is a good first task: follow the items on the [Girru task board](https://github.com/orgs/Dpro-at/projects/3).

### Translate a language

1. Find or open the issue for your language on the task board and say which areas you will take.
2. Create `locales/<code>/` if it does not exist: copy `locales/en/meta.json` and set `name`, `nativeName`, `dir` and `"status": "draft"`. Codes look like `ar`, `de`, `pt-BR`, `zh-Hans`.
3. Copy an area file from `locales/en/` and translate the values only.
4. Run the check from `packages/core-ui`: `node scripts/i18n-check.cjs`.
5. Open one pull request per area file.

### Move a screen's text

1. Add the English text to `locales/en/<area>.json` with a clear key.
2. In the component, use `const { t } = useI18n();` and `t('<area>.<key>')`. For a link or `<code>` inside a sentence, use `tn('<area>.<key>', { link: <a …>…</a> })` with a `{link}` placeholder.
3. Add the file to `MOVED` in `packages/core-ui/scripts/i18n-check.cjs`. The check then refuses hard-coded words in it. Parts that are only for developers keep `lang="en"`.
4. The English shown must stay exactly the same.

Server words: add them to `locales/en/server.json` (or `server-<app>.json`) and use `getTranslator(request.locale)('server.<key>')` from `packages/backend/src/i18n/index.ts`.

Desktop pages (`packages/desktop/src/pages/`): give each element its key with `data-t="desktop.<key>"` and keep its English text in the HTML; attributes use `data-t-attr="aria-label:desktop.<key>"`. Page scripts use `window.girruT('desktop.<key>', { name })`. The pages load `page-text.js` first.

### Check

`node scripts/i18n-check.cjs` (in `packages/core-ui`, also run by the core UI tests) refuses:

- keys English does not have;
- changed placeholders;
- HTML in a value;
- a bad `meta.json`;
- English keys nothing uses;
- keys the app uses that English lacks;
- hard-coded words in a moved screen or a desktop page.

Each part is checked against its own code: interface keys against `packages/core-ui/src`, server keys against `packages/backend/src`, desktop keys against `packages/desktop/src`.

Right-to-left layout is still in progress: until the screens use logical CSS properties, an `rtl` language may look wrong.

## Rules for every translation

- Translate values only. Never change keys, identifiers, schema keys, stored values, commands, paths or product names such as Girru.
- Keep placeholders, plural forms, links and Markdown exactly as in English.
- Keep accessible labels translated too, and keep the plain tone of the English text.
- Machine translation may be a starting point, but it is not marked reviewed until a native speaker has checked it.
- Test Arabic (RTL), long labels, mixed-direction names and paths, keyboard navigation and narrow windows.

## Store apps in more than one language

A Store app carries its own strings. Its backend loads JSON files from an `i18n/` folder in the app package, one file per language: `i18n/en.json`, `i18n/ar.json` and so on. The folder name can be changed with `i18n.dir` in `agentplayer.plugin.json`. The extension runner registers these files when the app starts (`packages/backend/src/plugins/extension-runner.ts`), and backend code reads them with `api.t(key, locale)` (see `packages/backend/src/plugins/sdk.ts`). English is the fallback for a missing key. The app's own client interface is responsible for choosing and showing its strings.

The Store manifest field `languages` lists the languages the item offers, by name, for example `["English", "Arabic"]`. List only languages that are complete. The Store's own rule still applies: the manifest text, summary and description are written in English.

## Skills and specialties

Skill and specialty content is written in English (`packages/backend/skills/<id>/SKILL.md` and the specialty sources). Do not add translated copies of a skill; the Store accepts English item files only. A skill that teaches or uses a language, such as language coaching, says so in its English instructions.

## Checks

Run the core UI type check and the affected layout tests. Describe which languages and screens you checked, and whether the text was reviewed by a native speaker.
