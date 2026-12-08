#!/usr/bin/env node
/**
 * Girru's translation check: one command for people, agents and CI.
 *
 *   npm run i18n:check                         every language: problems + coverage per language
 *   npm run i18n:check -- --lang de            one language, coverage per file
 *   npm run i18n:check -- --lang de --file chat --min 100
 *                                              accept or return one file: exit 0 only when chat.json
 *                                              is complete and has no problems (what a reviewer runs)
 *   npm run i18n:check -- --report docs/i18n-report.md   the language × file × app table as Markdown
 *   npm run i18n:check -- --json               the same data for tools
 *   npm run i18n:check -- --ci                 problems + no new hard-coded text (the CI gate)
 *   npm run i18n:check -- --app <app folder>   a Store app's own i18n/ folder (third-party apps too)
 *
 * Problems (always fail): a key English does not have, a changed or missing {placeholder},
 * HTML in a value, a bad meta.json, an English key nothing uses, a key the code uses that
 * English lacks, and, with --ci, new hard-coded text (find-hardcoded.cjs).
 * Coverage: how many English keys a language has (a plural family counts once). A value equal
 * to the English one is listed as "same as English" so a reviewer can look; it still counts.
 * Store apps: every `i18n/` folder with an `en.json` (our own apps and third-party apps) is
 * checked the same way, file by file.
 */
const fs = require('node:fs');
const path = require('node:path');

const repo = path.resolve(__dirname, '..', '..');
const LOCALES = path.join(repo, 'locales');
const core = require(path.join(repo, 'packages', 'core-ui', 'scripts', 'i18n-check.cjs'));
const PLURAL = /_(?:zero|one|two|few|many|other)$/;
const placeholders = text => [...String(text).matchAll(/\{([A-Za-z][A-Za-z0-9_]*)\}/g)].map(m => m[1]).sort().join(',');

/** Which app or part a language file belongs to, for the report. */
const APP_OF = [
  [/^server(?:-|$)/, 'server'], [/^desktop$/, 'desktop'], [/^phone$/, 'phone'], [/^cli$/, 'cli'],
  [/^trading/, 'Trading app'], [/^browser/, 'Browser app'], [/^marketing/, 'Marketing app'], [/^terminal/, 'Terminal app'],
  [/^security/, 'Security app'], [/^genvr/, 'GenVR app'], [/^code$/, 'Code app'], [/^store/, 'Store'],
  [/^memory/, 'Memory'], [/^chat|^conversation/, 'Chat'], [/^agent|^staff|^company|^departments/, 'Agents'],
  [/^board|^task-board|^human-reviews|^reports/, 'Board'], [/^settings|^reviewer|^app$|^footer/, 'Settings'],
];
const appOf = area => APP_OF.find(([re]) => re.test(area))?.[1] ?? 'Interface';

const keyCount = table => new Set(Object.keys(table).map(k => k.replace(PLURAL, ''))).size;

/** Coverage of one translated table against its English table. */
function coverage(english, translated = {}) {
  const families = new Set(Object.keys(english).map(k => k.replace(PLURAL, '')));
  let done = 0;
  const missing = [], same = [];
  for (const base of families) {
    const has = Object.keys(translated).some(k => k === base || (k.startsWith(base + '_') && PLURAL.test(k) && k.replace(PLURAL, '') === base));
    if (has) {
      done++;
      const key = base in english ? base : `${base}_other`;
      const value = translated[base] ?? translated[`${base}_other`];
      if (value !== undefined && value === english[key] && /[A-Za-z]{3,}/.test(value)) same.push(base);
    } else missing.push(base);
  }
  return { total: families.size, done, missing, same, percent: families.size ? Math.floor((done / families.size) * 1000) / 10 : 100 };
}

/** Language folders in locales/ → { code: { area: table } } and their meta. */
function readLocales(root = LOCALES) {
  const out = {};
  for (const code of fs.readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name)) {
    const areas = {};
    for (const f of fs.readdirSync(path.join(root, code)).filter(f => f.endsWith('.json') && f !== 'meta.json')) {
      try { areas[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(root, code, f), 'utf8')); } catch { areas[f.slice(0, -5)] = {}; }
    }
    let meta = {};
    try { meta = JSON.parse(fs.readFileSync(path.join(root, code, 'meta.json'), 'utf8')); } catch { /* reported by the core check */ }
    out[code] = { meta, areas };
  }
  return out;
}

/** Store app language folders (`i18n/en.json` + `i18n/<code>.json`) anywhere in the repository. */
function appFolders() {
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 6) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || e.name === 'node_modules' || e.name.startsWith('.') || e.name === 'locales') continue;
      const full = path.join(dir, e.name);
      if (e.name === 'i18n' && fs.existsSync(path.join(full, 'en.json'))) found.push(full);
      else walk(full, depth + 1);
    }
  };
  for (const top of ['packages', 'apps', 'extensions']) walk(path.join(repo, top), 0);
  return found;
}

/** Problems and coverage of one app's i18n folder (nested keys are flattened with dots). */
function checkAppFolder(dir) {
  const flat = (obj, prefix = '', out = {}) => { for (const [k, v] of Object.entries(obj ?? {})) { if (v && typeof v === 'object') flat(v, `${prefix}${k}.`, out); else out[`${prefix}${k}`] = v; } return out; };
  const read = f => { try { return flat(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))); } catch (e) { return { __error: e.message }; } };
  const rel = dir.startsWith(repo + path.sep) ? path.relative(repo, dir) : dir;
  const english = read('en.json');
  const problems = [], languages = {};
  if (english.__error) return { problems: [`${rel}/en.json: not valid JSON`], languages };
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'en.json')) {
    const code = f.slice(0, -5);
    const table = read(f);
    if (table.__error) { problems.push(`${rel}/${f}: not valid JSON`); continue; }
    for (const [k, v] of Object.entries(table)) {
      if (!(k in english) && !(PLURAL.test(k) && `${k.replace(PLURAL, '')}_other` in english)) problems.push(`${rel}/${f}: "${k}" is not in en.json`);
      else if (typeof v === 'string' && placeholders(v) !== placeholders(english[k] ?? english[`${k.replace(PLURAL, '')}_other`])) problems.push(`${rel}/${f}: "${k}" must keep the placeholders of en.json`);
    }
    languages[code] = coverage(english, table);
  }
  return { problems, languages, total: keyCount(english) };
}

function run({ lang, file, ci = false } = {}) {
  const problems = core.run();
  if (ci) {
    const finder = require('./find-hardcoded.cjs');
    for (const o of finder.overBaseline(finder.scan())) {
      problems.push(`new hard-coded text in ${o.file} (${o.now}, ${o.allowed} allowed); move it to locales/en — first: line ${o.hits[0].line} "${o.hits[0].text}"`);
    }
    // Phone apps: locales/en/phone.json must hold every text the Android and iOS code shows.
    const phone = require('./phone.cjs');
    const want = JSON.stringify(phone.english(), null, 2) + '\n';
    const enPhone = path.join(LOCALES, 'en', 'phone.json');
    if (!fs.existsSync(enPhone) || fs.readFileSync(enPhone, 'utf8') !== want) problems.push('locales/en/phone.json is out of date with the phone apps: run node scripts/i18n/phone.cjs --extract');
  }
  const locales = readLocales();
  const en = locales.en?.areas ?? {};
  const languages = {};
  for (const [code, { meta, areas }] of Object.entries(locales)) {
    if (code === 'en' || (lang && code !== lang)) continue;
    const files = {};
    let total = 0, done = 0;
    for (const [area, table] of Object.entries(en)) {
      if (file && area !== file) continue;
      const c = coverage(table, areas[area]);
      files[area] = { ...c, app: appOf(area) };
      total += c.total; done += c.done;
    }
    languages[code] = { name: meta.name, status: meta.status, total, done, percent: total ? Math.floor((done / total) * 1000) / 10 : 100, files };
  }
  if (lang && !locales[lang]) languages[lang] = { name: lang, status: 'missing', total: 0, done: 0, percent: 0, files: Object.fromEntries(Object.entries(en).filter(([a]) => !file || a === file).map(([a, t]) => [a, { ...coverage(t, {}), app: appOf(a) }])) };
  for (const l of Object.values(languages)) { l.total = Object.values(l.files).reduce((a, f) => a + f.total, 0); l.done = Object.values(l.files).reduce((a, f) => a + f.done, 0); l.percent = l.total ? Math.floor((l.done / l.total) * 1000) / 10 : 100; }
  const apps = appFolders().map(dir => ({ dir: path.relative(repo, dir), ...checkAppFolder(dir) }));
  for (const a of apps) problems.push(...a.problems);
  const relevant = file ? problems.filter(p => p.includes(`/${file}.json`) || p.includes(`"${file}.`)) : lang ? problems.filter(p => !/^locales\/[^/]+\//.test(p) || p.startsWith(`locales/${lang}/`) || p.startsWith('locales/en/')) : problems;
  return { problems: relevant, languages, apps, english: Object.fromEntries(Object.entries(en).map(([a, t]) => [a, keyCount(t)])) };
}

function markdown(result) {
  const lines = ['# Girru translation report', '', `English: ${Object.values(result.english).reduce((a, b) => a + b, 0)} texts in ${Object.keys(result.english).length} files.`, ''];
  const codes = Object.keys(result.languages).sort();
  lines.push('| Language | Status | Done | Coverage |', '|---|---|---:|---:|');
  for (const c of codes) { const l = result.languages[c]; lines.push(`| ${c} (${l.name ?? ''}) | ${l.status ?? ''} | ${l.done}/${l.total} | ${l.percent}% |`); }
  lines.push('', '## Per file', '', `| File | App | Texts | ${codes.join(' | ')} |`, `|---|---|---:|${codes.map(() => '---:').join('|')}|`);
  for (const [area, n] of Object.entries(result.english).sort()) lines.push(`| ${area}.json | ${appOf(area)} | ${n} | ${codes.map(c => `${result.languages[c].files[area]?.percent ?? 0}%`).join(' | ')} |`);
  if (result.apps.length) {
    lines.push('', '## Store apps (their own i18n folders)', '');
    for (const a of result.apps) lines.push(`- ${a.dir}: ${a.total} texts; ${Object.entries(a.languages).map(([c, v]) => `${c} ${v.percent}%`).join(', ') || 'English only'}`);
  }
  lines.push('', `Problems: ${result.problems.length}`);
  return lines.join('\n') + '\n';
}

function main(argv) {
  const args = argv.slice(2);
  const value = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const lang = value('--lang'), file = value('--file')?.replace(/\.json$/, ''), min = value('--min');
  const appDir = value('--app');
  if (appDir) {
    // A Store app's own folder (ours or a third-party one): <app>/i18n/<code>.json against en.json.
    const dir = fs.existsSync(path.join(appDir, 'i18n', 'en.json')) ? path.join(appDir, 'i18n') : appDir;
    if (!fs.existsSync(path.join(dir, 'en.json'))) { console.error(`✖ ${dir}: no en.json (English is the source)`); process.exitCode = 1; return; }
    const r = checkAppFolder(path.resolve(dir));
    for (const p of r.problems) console.error(`✖ ${p}`);
    for (const [code, c] of Object.entries(r.languages)) console.log(`${code}: ${c.percent}% (${c.done}/${c.total})${c.missing.length ? ` · missing: ${c.missing.slice(0, 20).join(', ')}` : ''}`);
    const low = min !== undefined && Object.values(r.languages).some(c => c.percent < Number(min));
    if (r.problems.length || low) process.exitCode = 1; else console.log(`PASS: ${dir}`);
    return;
  }
  const result = run({ lang, file, ci: args.includes('--ci') });
  if (args.includes('--json')) { process.stdout.write(JSON.stringify(result, null, 2) + '\n'); return; }
  const report = value('--report');
  if (report) { fs.writeFileSync(path.resolve(report), markdown(result)); console.log(`Report written to ${report}`); }
  for (const p of result.problems) console.error(`✖ ${p}`);
  for (const [code, l] of Object.entries(result.languages)) {
    console.log(`${code}${l.name ? ` (${l.name}, ${l.status})` : ''}: ${l.percent}% (${l.done}/${l.total})`);
    if (lang) {
      for (const [area, f] of Object.entries(l.files).sort((a, b) => a[1].percent - b[1].percent)) {
        console.log(`  ${String(f.percent).padStart(5)}%  ${area}.json  ${f.done}/${f.total}${f.same.length ? `  · ${f.same.length} same as English` : ''}`);
        if (file) {
          if (f.missing.length) console.log(`     missing: ${f.missing.join(', ')}`);
          if (f.same.length) console.log(`     same as English (check): ${f.same.join(', ')}`);
        }
      }
    }
  }
  let failed = result.problems.length > 0;
  if (min !== undefined) {
    for (const [code, l] of Object.entries(result.languages)) if (l.percent < Number(min)) { console.error(`✖ ${code}${file ? ` ${file}.json` : ''} is ${l.percent}%, needs ${min}%`); failed = true; }
  }
  if (failed) process.exitCode = 1;
  else console.log(file ? `ACCEPTED: ${lang ?? 'all languages'} ${file}.json` : 'PASS: translation check');
}

module.exports = { run, coverage, markdown, appFolders, checkAppFolder };
if (require.main === module) main(process.argv);
