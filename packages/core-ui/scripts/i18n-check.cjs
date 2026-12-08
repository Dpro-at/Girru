#!/usr/bin/env node
/**
 * I18N-01 check for the language files in `locales/` and the screens that use them.
 *
 *   node scripts/i18n-check.cjs        (also run by tests/i18n-check.test.cjs)
 *
 * Fails when:
 * - a language folder has no valid meta.json, or a file is not a flat JSON object of strings;
 * - a translation has a key English does not have, or its `{placeholders}` differ from English;
 * - a value contains HTML tags;
 * - a key used in the code is missing from English, or an English key is used nowhere. Each part
 *   is checked against its own code (PARTS below): the interface, the server (server.json,
 *   server-<app>.json) and the desktop window (desktop.json);
 * - a screen already moved to the language files (MOVED below) shows hard-coded English again,
 *   and a desktop page shows text without a data-t key.
 * Product names (Girru, Dpro, Ollama…) may stay as they are; developer-only parts carry lang="en".
 */
const fs = require('node:fs');
const path = require('node:path');

const ui = path.resolve(__dirname, '..');
const repo = path.resolve(ui, '..', '..');
const LOCALES = path.join(repo, 'locales');
const SRC = path.join(ui, 'src');
const DESKTOP = path.join(repo, 'packages', 'desktop', 'src');
const SERVER = path.join(repo, 'packages', 'backend', 'src');
/** Which language files each part of Girru loads, and where its code is. */
const PARTS = [
  { name: 'server', owns: area => /^server(?:-|$)/.test(area), dir: SERVER, ext: /\.ts$/ },
  { name: 'desktop', owns: area => area === 'desktop', dir: DESKTOP, ext: /\.(?:c?js|html)$/ },
  { name: 'phone', owns: area => area === 'phone', dir: null },
  { name: 'cli', owns: area => area === 'cli', dir: path.join(repo, 'packages', 'cli', 'src'), ext: /\.ts$/ },
  { name: 'interface', owns: () => true, dir: SRC, ext: /\.(?:tsx?|c?js)$/ },
];
const partOf = area => PARTS.find(p => p.owns(area));
const CODE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const AREA = /^[a-z][a-z0-9-]*\.json$/;
const KEY = /^[A-Za-z][A-Za-z0-9]*(?:_(?:zero|one|two|few|many|other))?$/;
const PLURAL = /_(?:zero|one|two|few|many|other)$/;
/** Screens whose text lives in the language files. Add a file here when you move its text. */
const MOVED = ['AuthBoundary.tsx', 'FirstRunSetup.tsx', 'PublicShell.tsx'];
const NAMES = new Set(['Girru', 'Dpro', 'Ollama', 'Google', 'Node.js', 'MCP', 'SSH']);

const placeholders = text => [...text.matchAll(/\{([A-Za-z][A-Za-z0-9_]*)\}/g)].map(m => m[1]).sort().join(',');

function readJson(file, problems) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { problems.push(`${path.relative(repo, file)}: not valid JSON (${e.message})`); return null; }
}

function checkLocales(root = LOCALES) {
  const problems = [];
  const languages = {};
  for (const code of fs.readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name)) {
    const dir = path.join(root, code);
    if (!CODE.test(code)) { problems.push(`locales/${code}: not a language code (like ar, pt-BR, zh-Hans)`); continue; }
    const meta = readJson(path.join(dir, 'meta.json'), problems);
    if (meta && (typeof meta.name !== 'string' || typeof meta.nativeName !== 'string' || !['ltr', 'rtl'].includes(meta.dir) || !['draft', 'reviewed'].includes(meta.status)))
      problems.push(`locales/${code}/meta.json: needs name, nativeName, dir ("ltr" or "rtl") and status ("draft" or "reviewed")`);
    const areas = {};
    for (const file of fs.readdirSync(dir)) {
      if (file === 'meta.json') continue;
      if (!AREA.test(file)) { problems.push(`locales/${code}/${file}: only lower-case <area>.json files belong here`); continue; }
      const data = readJson(path.join(dir, file), problems);
      if (!data) continue;
      if (typeof data !== 'object' || Array.isArray(data)) { problems.push(`locales/${code}/${file}: must be one flat object`); continue; }
      for (const [key, value] of Object.entries(data)) {
        if (!KEY.test(key)) problems.push(`locales/${code}/${file}: key "${key}" is not a plain name`);
        if (typeof value !== 'string') problems.push(`locales/${code}/${file}: "${key}" must be text`);
        else if (/<\/?[A-Za-z][^>]*>/.test(value)) problems.push(`locales/${code}/${file}: "${key}" contains HTML; use {placeholders}`);
      }
      areas[file.slice(0, -5)] = data;
    }
    languages[code] = areas;
  }
  const en = languages.en;
  if (!en) { problems.push('locales/en is missing: English is the source'); return { problems, languages }; }
  for (const [code, areas] of Object.entries(languages)) {
    if (code === 'en') continue;
    for (const [area, data] of Object.entries(areas)) {
      const source = en[area];
      if (!source) { problems.push(`locales/${code}/${area}.json: English has no ${area}.json`); continue; }
      for (const [key, value] of Object.entries(data)) {
        if (typeof value !== 'string') continue;
        const base = key.replace(PLURAL, '');
        const english = source[key] ?? (PLURAL.test(key) ? source[`${base}_other`] : undefined);
        if (english === undefined) { problems.push(`locales/${code}/${area}.json: "${key}" is not in English`); continue; }
        if (placeholders(value) !== placeholders(english)) problems.push(`locales/${code}/${area}.json: "${key}" must keep the placeholders {${placeholders(english).split(',').filter(Boolean).join('}, {')}}`);
      }
    }
  }
  return { problems, languages };
}

function sourceFiles(dir = SRC, ext = /\.(?:tsx?|c?js)$/) {
  return fs.readdirSync(dir, { recursive: true }).filter(f => ext.test(f) && !/\.d\.[cm]?ts$/.test(f) && !f.split(path.sep).includes('node_modules')).map(f => path.join(dir, f));
}

function checkKeys(english, files = sourceFiles(), replyTexts = false) {
  const problems = [];
  const areas = Object.keys(english);
  if (!areas.length) return problems;
  const pattern = new RegExp(`['"\`:]((?:${areas.join('|')})\\.[A-Za-z][A-Za-z0-9]*)['"\`;]`, 'g');
  // A key counts as asked for only inside a text call; any mention counts as used (a key kept in a list).
  const called = new RegExp(`(?:\\b(?:t|tn|tr|trn|tx|i18nTr|i18nTrn|girruT)|\\))\\(\\s*['"\`]((?:${areas.join('|')})\\.[A-Za-z][A-Za-z0-9]*)['"\`]|data-t(?:-attr)?="(?:[^"]*:)?((?:${areas.join('|')})\\.[A-Za-z][A-Za-z0-9]*)`, 'g');
  const used = new Set(), asked = new Set();
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(pattern)) if (!m[1].endsWith('.json')) used.add(m[1]); // a file name, not a key
    for (const m of text.matchAll(called)) asked.add(m[1] ?? m[2]);
  }
  const defined = new Set();
  for (const [area, data] of Object.entries(english)) for (const key of Object.keys(data)) defined.add(`${area}.${key.replace(PLURAL, '')}`);
  for (const key of asked) if (!defined.has(key)) problems.push(`"${key}" is used in the app but missing from locales/en/${key.split('.')[0]}.json`);
  // Server reply texts stay in English in the route code (the reply hook translates them), so a
  // server key is also used when its English text, or the longest fixed part of it, is in the code.
  if (replyTexts) {
    const code = files.map(f => fs.readFileSync(f, 'utf8')).join('\n');
    for (const [area, data] of Object.entries(english)) for (const [key, value] of Object.entries(data)) {
      const piece = String(value).split(/\{[A-Za-z][A-Za-z0-9_]*\}/).sort((a, b) => b.length - a.length)[0];
      if (piece.trim().length >= 3 && code.includes(piece)) used.add(`${area}.${key.replace(PLURAL, '')}`);
    }
  }
  for (const key of defined) if (!used.has(key)) problems.push(`locales/en/${key.split('.')[0]}.json: "${key.split('.').slice(1).join('.')}" is not used anywhere`);
  return problems;
}

/** Hard-coded words in a moved screen: JSX text, text-like attributes, and plain strings shown in JSX. */
function hardCoded(file, ts = require(path.join(ui, 'node_modules', 'typescript'))) {
  const text = fs.readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = [];
  const words = value => { const v = value.replace(/\s+/g, ' ').trim(); return /[A-Za-z]{2,}/.test(v) && !NAMES.has(v) ? v : null; };
  const englishOnly = node => {
    for (let n = node; n; n = n.parent) {
      const attributes = ts.isJsxElement(n) ? n.openingElement.attributes : ts.isJsxSelfClosingElement(n) ? n.attributes : null;
      if (attributes?.properties.some(a => ts.isJsxAttribute(a) && a.name.getText() === 'lang' && a.initializer && ts.isStringLiteral(a.initializer) && a.initializer.text === 'en')) return true;
    }
    return false;
  };
  const report = (node, value) => { if (!englishOnly(node)) found.push(`${path.basename(file)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: "${value}"`); };
  const shown = expression => {
    if (!expression) return;
    if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) { const v = words(expression.text); if (v) report(expression, v); }
    else if (ts.isTemplateExpression(expression)) { const v = words([expression.head.text, ...expression.templateSpans.map(s => s.literal.text)].join(' ')); if (v) report(expression, v); }
    else if (ts.isConditionalExpression(expression)) { shown(expression.whenTrue); shown(expression.whenFalse); }
    else if (ts.isBinaryExpression(expression) && ['||', '??', '&&'].includes(expression.operatorToken.getText())) shown(expression.right);
    else if (ts.isParenthesizedExpression(expression)) shown(expression.expression);
  };
  const visit = node => {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText() === 'code') return; // commands stay as they are
    if (ts.isJsxText(node)) { const v = words(node.text); if (v) report(node, v); }
    else if (ts.isJsxAttribute(node) && ['aria-label', 'title', 'placeholder', 'alt'].includes(node.name.getText())) {
      const init = node.initializer;
      if (init && ts.isStringLiteral(init)) { const v = words(init.text); if (v) report(init, v); }
      else if (init && ts.isJsxExpression(init)) shown(init.expression);
    } else if (ts.isJsxExpression(node) && node.parent && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) shown(node.expression);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Text in a desktop page (pages/*.html) that has no data-t key, and literal words a page script shows. */
function hardCodedPage(file) {
  const found = [];
  const text = fs.readFileSync(file, 'utf8');
  const name = path.basename(file);
  if (file.endsWith('.html')) {
    // This only reads the app's own pages; script and style contents are skipped, never removed.
    for (const m of text.matchAll(/<([a-z0-9]+)((?:[^>"']|"[^"]*"|'[^']*')*)>([^<]+)/gi)) {
      if (['script', 'style'].includes(m[1].toLowerCase())) continue;
      const words = m[3].replace(/\s+/g, ' ').trim();
      if (/[A-Za-z]{2,}/.test(words) && !NAMES.has(words) && !/\bdata-t="/.test(m[2])) found.push(`${name}: "${words}"`);
    }
    for (const m of text.matchAll(/<[a-z0-9]+((?:[^>"']|"[^"]*"|'[^']*')*)>/gi)) {
      const attrs = m[1];
      const translated = (/data-t-attr="([^"]*)"/.exec(attrs)?.[1] ?? '').split(';').map(p => p.split(':')[0].trim());
      for (const a of attrs.matchAll(/\b(aria-label|placeholder|title|alt|aria-valuetext)="([^"]*)"/g)) {
        if (/[A-Za-z]{2,}/.test(a[2]) && !NAMES.has(a[2]) && !/^https?:/.test(a[2]) && !translated.includes(a[1])) found.push(`${name}: ${a[1]}="${a[2]}"`);
      }
    }
  } else {
    for (const m of text.matchAll(/\.(?:textContent|placeholder|title)\s*\+?=\s*(['"`])((?:(?!\1).)*)\1/g)) {
      if (/[A-Za-z]{2,}/.test(m[2].replace(/\$\{[^}]*\}/g, ''))) found.push(`${name}: "${m[2]}"`);
    }
  }
  return found;
}

function run({ root = LOCALES } = {}) {
  const { problems, languages } = checkLocales(root);
  if (languages.en) {
    for (const part of PARTS) {
      if (!part.dir) continue;
      const english = Object.fromEntries(Object.entries(languages.en).filter(([area]) => partOf(area) === part));
      problems.push(...checkKeys(english, sourceFiles(part.dir, part.ext), part.name === 'server'));
    }
  }
  for (const name of MOVED) for (const hit of hardCoded(path.join(SRC, name))) problems.push(`hard-coded text (move it to locales/en): ${hit}`);
  const pages = path.join(DESKTOP, 'pages');
  for (const file of fs.readdirSync(pages).filter(f => /\.(?:html|js)$/.test(f) && !['page-text.js', 'permission-orb.js'].includes(f))) {
    for (const hit of hardCodedPage(path.join(pages, file))) problems.push(`hard-coded text in a desktop page (give it a desktop.* key): ${hit}`);
  }
  return problems;
}

module.exports = { checkLocales, checkKeys, hardCoded, hardCodedPage, run, MOVED, PARTS };
if (require.main === module) {
  const problems = run();
  if (problems.length) { console.error(problems.map(p => `✖ ${p}`).join('\n')); process.exitCode = 1; }
  else console.log('PASS: language files and moved screens');
}
