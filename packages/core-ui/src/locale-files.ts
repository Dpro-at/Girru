/**
 * The language files in the repository's `locales/` folder (one folder per language,
 * one JSON file per area). English is built into the main bundle; every other
 * language is its own small chunk, loaded only when it is chosen (see scripts/build.cjs).
 */
export const englishFiles = import.meta.glob<Record<string, string>>(['../../../locales/en/*.json', '!../../../locales/en/meta.json'], { eager: true, import: 'default' });
export const languageMetas = import.meta.glob<unknown>('../../../locales/*/meta.json', { eager: true, import: 'default' });
export const languageFiles = import.meta.glob<Record<string, string>>(['../../../locales/*/*.json', '!../../../locales/en/*.json', '!../../../locales/*/meta.json'], { import: 'default' });
