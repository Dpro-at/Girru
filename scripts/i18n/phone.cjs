#!/usr/bin/env node
'use strict';
/**
 * Phone app text. The phone apps keep their own text formats, and locales/<lang>/phone.json is
 * the one file translators edit:
 *
 *   Android  packages/mobile/android/app/src/main/res/values/strings.xml  (name → text)
 *   iOS      SwiftUI literals such as Text("…"), Button("…"): iOS looks them up by the English
 *            text in <lang>.lproj/Localizable.strings.
 *
 *   node scripts/i18n/phone.cjs --extract        English from both apps → locales/en/phone.json
 *   node scripts/i18n/phone.cjs --check          fail when locales/en/phone.json is out of date
 *   node scripts/i18n/phone.cjs --export [lang]  phone.json of a language (or all) → the apps'
 *                                                own files (values-<lang>/strings.xml and
 *                                                <lang>.lproj/Localizable.strings)
 *
 * Keys: Android names become camelCase (lock_title → lockTitle); iOS texts get an `ios…` key made
 * from their words. Placeholders: Android %1$s ↔ {arg1}; iOS \(value) ↔ {argN} ↔ %@.
 */
const fs = require('node:fs');
const path = require('node:path');

const repo = path.resolve(__dirname, '..', '..');
const LOCALES = path.join(repo, 'locales');
const MOBILE = path.join(repo, 'packages', 'mobile');
const ANDROID_RES = path.join(MOBILE, 'android', 'app', 'src', 'main', 'res');
const ANDROID_EN = path.join(ANDROID_RES, 'values', 'strings.xml');
const IOS = path.join(MOBILE, 'ios');
const IOS_OUT = path.join(IOS, 'App');
const EN_FILE = path.join(LOCALES, 'en', 'phone.json');

const camel = name => name.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const snake = key => key.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
const xmlDecode = s => s.replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const xmlEncode = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '\\"').replace(/\n/g, '\\n');

/** Android: <string name="lock_title">Girru is locked</string>, %1$s → {arg1}. */
function androidTexts() {
  if (!fs.existsSync(ANDROID_EN)) return {};
  const xml = fs.readFileSync(ANDROID_EN, 'utf8');
  const out = {};
  for (const m of xml.matchAll(/<string\s+name="([a-z0-9_]+)"(?:\s+translatable="(true|false)")?\s*>([\s\S]*?)<\/string>/g)) {
    if (m[2] === 'false' || m[1] === 'app_name') continue;
    out[camel(m[1])] = xmlDecode(m[3]).replace(/%(\d+)\$[sd]/g, (_, n) => `{arg${n}}`);
  }
  return out;
}

const SWIFT_CALL = /\b(?:Text|Button|Label|navigationTitle|Section|Toggle|TextField|SecureField|Link|alert|confirmationDialog|ProgressView|ContentUnavailableView)\(\s*"/g;
/** Read a Swift string literal from just after its opening quote; \(…) may hold strings of its own. */
function readSwiftLiteral(src, i) {
  let text = '', n = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '"') return { text, end: i + 1 };
    if (c === '\\' && src[i + 1] === '(') {
      let depth = 1; i += 2;
      while (i < src.length && depth) {
        if (src[i] === '"') { const inner = readSwiftLiteral(src, i + 1); i = inner.end; continue; }
        if (src[i] === '(') depth++; else if (src[i] === ')') depth--;
        i++;
      }
      text += `{arg${++n}}`;
      continue;
    }
    if (c === '\\') { const e = src[i + 1]; text += e === 'n' ? '\n' : e === 't' ? '\t' : e; i += 2; continue; }
    if (c === '\n') return null; // not a one-line literal (e.g. a multi-line string): leave it
    text += c; i++;
  }
  return null;
}
const hasWords = s => /[A-Za-z]{2,}/.test(s.replace(/\{arg\d+\}/g, ''));
function keyFromWords(text, taken) {
  const words = text.replace(/\{arg\d+\}/g, ' ').replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 5);
  let base = 'ios' + words.map(w => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('');
  if (base === 'ios') base = 'iosText';
  let key = base, i = 2;
  while (taken.has(key)) key = `${base}${i++}`;
  taken.add(key);
  return key;
}
function walk(dir, out = []) {
  for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
    if (e.name === 'Tests' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.swift')) out.push(p);
  }
  return out.sort();
}
/** iOS: every SwiftUI literal with words, in file order; the same text gets one key. */
function iosTexts(existing) {
  const byText = new Map(Object.entries(existing).filter(([k]) => k.startsWith('ios')).map(([k, v]) => [v, k]));
  const taken = new Set(Object.keys(existing));
  const out = {};
  for (const file of walk(IOS)) {
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(SWIFT_CALL)) {
      const lit = readSwiftLiteral(src, m.index + m[0].length);
      if (!lit) continue;
      const text = lit.text;
      if (!hasWords(text)) continue;
      const key = byText.get(text) || keyFromWords(text, taken);
      byText.set(text, key);
      out[key] = text;
    }
  }
  return out;
}

function english() {
  const old = fs.existsSync(EN_FILE) ? JSON.parse(fs.readFileSync(EN_FILE, 'utf8')) : {};
  return { ...androidTexts(), ...iosTexts(old) };
}
const json = o => JSON.stringify(o, null, 2) + '\n';

/** Android resource folder for a language code: de → values-de, pt-BR → values-pt-rBR, zh-Hant → values-b+zh+Hant. */
function androidFolder(lang) {
  const [l, ...rest] = lang.split('-');
  if (!rest.length) return `values-${l}`;
  if (rest.length === 1 && /^[A-Z]{2}$/.test(rest[0])) return `values-${l}-r${rest[0]}`;
  return `values-b+${[l, ...rest].join('+')}`;
}
const swiftEscape = s => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
/** iOS looks up "Pair with %@" for Text("Pair with \(name)"). */
const iosFormat = s => s.replace(/\{arg\d+\}/g, '%@');

function exportLanguage(lang, en) {
  const file = path.join(LOCALES, lang, 'phone.json');
  if (!fs.existsSync(file)) return null;
  const tr = JSON.parse(fs.readFileSync(file, 'utf8'));
  const android = [], ios = [];
  for (const [key, value] of Object.entries(tr)) {
    if (typeof value !== 'string' || !value.trim() || !(key in en)) continue;
    if (key.startsWith('ios')) ios.push(`"${swiftEscape(iosFormat(en[key]))}" = "${swiftEscape(iosFormat(value))}";`);
    else android.push(`    <string name="${snake(key)}">${xmlEncode(value).replace(/\{arg(\d+)\}/g, (_, n) => `%${n}$s`)}</string>`);
  }
  const header = `Made from locales/${lang}/phone.json by scripts/i18n/phone.cjs. Edit that file, not this one.`;
  const aDir = path.join(ANDROID_RES, androidFolder(lang));
  fs.mkdirSync(aDir, { recursive: true });
  fs.writeFileSync(path.join(aDir, 'strings.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<!-- ${header} -->\n<resources>\n${android.join('\n')}\n</resources>\n`);
  const iDir = path.join(IOS_OUT, `${lang}.lproj`);
  fs.mkdirSync(iDir, { recursive: true });
  fs.writeFileSync(path.join(iDir, 'Localizable.strings'), `/* ${header} */\n${ios.join('\n')}\n`);
  return { lang, android: android.length, ios: ios.length };
}

/** P58: the iPhone's Language list (PhoneLook.languages in SettingsScreens.swift) must name every language in locales/. */
function languageListProblems() {
  const swift = fs.readFileSync(path.join(IOS, 'App', 'Screens', 'SettingsScreens.swift'), 'utf8');
  const start = swift.indexOf('= [', swift.indexOf('static let languages'));
  const block = swift.slice(start, swift.indexOf('\n    ]', start));
  const listed = [...block.matchAll(/\("([^"]+)",/g)].map(m => m[1]).sort();
  const have = fs.readdirSync(LOCALES).filter(l => fs.existsSync(path.join(LOCALES, l, 'meta.json'))).sort();
  return listed.join() === have.join() ? [] : [`iPhone Language list (${listed.join(', ')}) differs from locales/ (${have.join(', ')}): update PhoneLook.languages in packages/mobile/ios/App/Screens/SettingsScreens.swift`];
}

function main(argv) {
  const en = english();
  if (argv.includes('--extract')) {
    fs.writeFileSync(EN_FILE, json(en));
    console.log(`locales/en/phone.json: ${Object.keys(en).length} texts (${Object.keys(en).filter(k => k.startsWith('ios')).length} iOS)`);
    return 0;
  }
  if (argv.includes('--check')) {
    const now = fs.existsSync(EN_FILE) ? fs.readFileSync(EN_FILE, 'utf8') : '';
    if (now !== json(en)) { console.error('locales/en/phone.json is out of date: run node scripts/i18n/phone.cjs --extract'); return 1; }
    const lists = languageListProblems();
    if (lists.length) { console.error(lists.join('\n')); return 1; }
    console.log('phone.json is up to date');
    return 0;
  }
  if (argv.includes('--export')) {
    const i = argv.indexOf('--export');
    const only = argv[i + 1] && !argv[i + 1].startsWith('--') ? [argv[i + 1]] : null;
    const langs = only || fs.readdirSync(LOCALES).filter(l => l !== 'en' && fs.existsSync(path.join(LOCALES, l, 'phone.json')));
    for (const lang of langs) {
      const r = exportLanguage(lang, en);
      console.log(r ? `${lang}: ${r.android} Android, ${r.ios} iOS texts` : `${lang}: no phone.json`);
    }
    return 0;
  }
  console.log('usage: phone.cjs --extract | --check | --export [lang]');
  return 1;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { languageListProblems, androidTexts, iosTexts, readSwiftLiteral, androidFolder, english, main };
