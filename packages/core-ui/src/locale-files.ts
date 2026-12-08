/**
 * The language files in the repository's `locales/` folder (one folder per language,
 * one JSON file per area). English is built into the main bundle; every other
 * language is its own small chunk, loaded only when it is chosen (see scripts/build.cjs).
 * Files for other parts of Girru (server.json, server-<section>.json, desktop.json, cli.json, phone.json)
 * are loaded by those parts, never bundled into the interface.
 */
export const englishFiles = import.meta.glob<Record<string, string>>(['../../../locales/en/*.json', '!**/meta.json', '!**/server.json', '!**/server-*.json', '!**/desktop.json', '!**/phone.json', '!**/cli.json'], { eager: true, import: 'default' });
export const languageMetas = import.meta.glob<unknown>('../../../locales/*/meta.json', { eager: true, import: 'default' });
export const languageFiles = import.meta.glob<Record<string, string>>(['../../../locales/*/*.json', '!../../../locales/en/*.json', '!**/meta.json', '!**/server.json', '!**/server-*.json', '!**/desktop.json', '!**/phone.json', '!**/cli.json'], { import: 'default' });
