'use strict';
/**
 * I18N-01: the words of the desktop window's own pages (starting, failed,
 * uninstall, permissions, screen picker) from `locales/<code>/desktop.json`.
 * English is the source and always underneath; a reviewed translation for the
 * computer's language replaces it key by key. The pages get the result through
 * the preload (pages/page-text.js applies it); they never read files.
 */
const fs = require('node:fs');
const path = require('node:path');

const CODE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const CHINESE = { 'zh-cn': 'zh-Hans', 'zh-sg': 'zh-Hans', 'zh-hans': 'zh-Hans', 'zh-tw': 'zh-Hant', 'zh-hk': 'zh-Hant', 'zh-mo': 'zh-Hant', 'zh-hant': 'zh-Hant' };
const ENGLISH = { code: 'en', dir: 'ltr', status: 'reviewed' };

function readJson(file) {
  try { const value = JSON.parse(fs.readFileSync(file, 'utf8')); return value && typeof value === 'object' && !Array.isArray(value) ? value : null; } catch { return null; }
}

/** Languages with a valid meta.json, English first. */
function languagesIn(localesDir) {
  const list = [];
  let entries = [];
  try { entries = fs.readdirSync(localesDir, { withFileTypes: true }); } catch { return [ENGLISH]; }
  for (const entry of entries) {
    if (!entry.isDirectory() || !CODE.test(entry.name)) continue;
    const meta = readJson(path.join(localesDir, entry.name, 'meta.json'));
    if (!meta || (meta.dir !== 'ltr' && meta.dir !== 'rtl') || (meta.status !== 'draft' && meta.status !== 'reviewed')) continue;
    list.push({ code: entry.name, dir: meta.dir, status: meta.status });
  }
  if (!list.some(l => l.code === 'en')) list.push(ENGLISH);
  return list.sort((a, b) => (a.code === 'en' ? -1 : b.code === 'en' ? 1 : a.code.localeCompare(b.code)));
}

/** Same rule as the interface's "system" choice: only a reviewed translation, else English. */
function pickLanguage(system, languages) {
  const reviewed = languages.filter(l => l.status === 'reviewed');
  for (const raw of system || []) {
    if (typeof raw !== 'string') continue;
    const tag = raw.toLowerCase();
    const base = tag.split('-')[0];
    const wanted = CHINESE[tag] ?? (base === 'zh' ? 'zh-Hans' : undefined);
    const hit = reviewed.find(l => l.code.toLowerCase() === tag)
      ?? (wanted ? reviewed.find(l => l.code === wanted) : undefined)
      ?? (base === 'zh' ? undefined : reviewed.find(l => l.code.toLowerCase() === base) ?? reviewed.find(l => l.code.toLowerCase().split('-')[0] === base));
    if (hit) return hit;
  }
  return languages.find(l => l.code === 'en') ?? ENGLISH;
}

function desktopStrings(localesDir, code) {
  const data = readJson(path.join(localesDir, code, 'desktop.json')) || {};
  const out = {};
  for (const [key, value] of Object.entries(data)) if (typeof value === 'string' && !/<\/?[A-Za-z][^>]*>/.test(value)) out[`desktop.${key}`] = value;
  return out;
}

/** `{ lang, dir, messages }` for the pages: English underneath, the chosen language on top. */
function pageText(localesDir, system) {
  const language = pickLanguage(system, languagesIn(localesDir));
  const messages = desktopStrings(localesDir, 'en');
  if (language.code !== 'en') Object.assign(messages, desktopStrings(localesDir, language.code));
  return { lang: language.code, dir: language.dir, messages };
}

let mainWords = null;
/** The locales folder of this install (payload), or the repository's when run from source or tests. */
function ownLocalesDir() {
  try {
    const { app } = require('electron');
    if (app && typeof app.isPackaged === 'boolean') return require('./payload.cjs').resolvePayload({ packaged: app.isPackaged, resourcesPath: process.resourcesPath }).localesDir;
  } catch { /* not inside Electron */ }
  return path.join(__dirname, '..', '..', '..', 'locales');
}
/**
 * The desktop's own words in the main process (menus, dialogs, notifications, tray):
 * `desktopText('desktop.quit', { name })`. Same language rule as the pages. Before the app is
 * ready the computer's language is not known yet, so the first answer is English and the
 * language is read again once it is ready.
 */
function desktopText(key, vars) {
  if (!mainWords) {
    let system = [], ready = false;
    try { const { app } = require('electron'); ready = !!app?.isReady?.(); if (ready) system = app.getPreferredSystemLanguages(); } catch { /* not inside Electron */ }
    const words = pageText(ownLocalesDir(), system);
    if (!ready) return fill(words.messages[key] ?? key, vars);
    mainWords = words;
  }
  return fill(mainWords.messages[key] ?? key, vars);
}
function fill(text, vars) {
  if (!vars) return text;
  return text.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (whole, name) => (vars[name] === undefined ? whole : String(vars[name])));
}

module.exports = { pageText, pickLanguage, languagesIn, desktopText };
