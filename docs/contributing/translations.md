# Languages, translations and RTL

This page explains how languages work today in the Girru core and in Store items, and how to help with translation.

## The core interface today

The current interface in `packages/core-ui/` shows English only. The signed-in shell sets `lang="en"` and `dir="ltr"`, and most visible text is still written directly in the screen components. `packages/core-ui/src/catalogs.ts` (English, Arabic and German) only serves the fixture interface and a few early screens; it is not the source for the real workspace.

The backend has English message files in `packages/backend/src/i18n/locales/en/` (`errors`, `auth`, `system`) used for API errors and extension backends. The desktop start pages in `packages/desktop/src/pages/` are English HTML.

Making the core translatable is planned work: a shared set of locale files, a language setting, moving each screen's text into those files, and right-to-left (RTL) layout. Follow the translation items on the [Girru task board](https://github.com/orgs/Dpro-at/projects/3). Until the shared locale files exist there is nothing to translate in the core, so:

- Do not add a new translation framework, a second catalogue, or translated text directly inside components.
- Do not open a pull request that translates core screens before the matching board item is ready to pick.
- Small RTL fixes that replace physical CSS (`left`, `right`, `margin-left`) with logical properties (`inset-inline-start`, `margin-inline-start`, `text-align: start`) are welcome now.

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
