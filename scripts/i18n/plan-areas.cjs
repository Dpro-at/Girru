#!/usr/bin/env node
/**
 * Writes scripts/i18n/areas.json: which language file (locales/<lang>/<area>.json) each
 * interface source file uses. Run once when many screens move; afterwards edit areas.json
 * by hand when a new screen is added (the check tells you).
 *   Rule: a section (Memory…, Chat…, Agent…) is one file; a section over 500 texts gives
 *   each of its screens over 60 texts its own file (memory-desktop.json…); sections under
 *   25 texts join common.json.
 */
const fs = require('node:fs');
const path = require('node:path');
const { scan } = require('./find-hardcoded.cjs');
const out = path.join(__dirname, 'areas.json');
const SAME = { agents: 'agent', computers: 'computer', skill: 'skills', meetings: 'meeting', scheduled: 'schedule', gen: 'genvr', signed: 'shell', task: 'board', runs: 'runs', run: 'runs', apps: 'apps', app: 'app', reply: 'reply', primary: 'reply', personality: 'personality', specialty: 'specialty', mcp: 'mcp', file: 'files', power: 'files', office: 'files', native: 'files', document: 'files', footer: 'footer', ssh: 'settings', saved: 'settings', update: 'settings', verification: 'settings', connections: 'settings', security: 'security', reviewer: 'settings', departments: 'settings', recovery: 'settings', backup: 'settings', legal: 'settings', google: 'settings', dpro: 'settings-account', available: 'skills', library: 'skills', source: 'store', publisher: 'store', automatic: 'project', team: 'board', human: 'board', reports: 'board', org: 'agent', staff: 'agent', hire: 'agent', company: 'agent', rule: 'agent', design: 'agent', rules: 'agent', permission: 'agent', handoff: 'memory', coding: 'code', code: 'code', terminal: 'terminal', inline: 'chat', conversation: 'chat', session: 'chat', turns: 'chat', command: 'shell', shell: 'shell', startup: 'shell', connect: 'shell', panes: 'shell', outside: 'project', discovery: 'discovery', local: 'discovery', markdown: 'chat', catalogs: 'store', department: 'agent', approvals: 'approval', approval: 'approval', desktop: 'shell', voice: 'voice', phone: 'phone', avatar: 'avatar', browser: 'browser', board: 'board', hire2: 'agent' };
const result = scan({ parts: ['interface'] });
const fam = {};
for (const [file, { hits }] of Object.entries(result)) {
  if (/(?:-mock|-fixture)\.ts$/.test(file)) continue;
  const rel = file.split('/src/')[1];
  const base = rel.replace(/\.(?:tsx|ts)$/, '').split('/').pop();
  const first = (base.match(/^[A-Z]?[a-z]+|^[A-Z]+(?=[A-Z][a-z]|$)/) || [base])[0].toLowerCase();
  const family = SAME[first] ?? first;
  (fam[family] ??= []).push({ file, base, n: hits.length });
}
const kebab = s => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z])([A-Z][a-z])/g, '$1-$2').toLowerCase();
const areas = {};
for (const [family, files] of Object.entries(fam)) {
  const total = files.reduce((a, f) => a + f.n, 0);
  for (const f of files) {
    let area = total < 25 ? 'common' : family;
    if (total > 500 && f.n >= 60) area = kebab(f.base);
    if (area === 'phone') area = 'phone-settings';
    if (['meta', 'server', 'desktop', 'signin', 'setup', 'common'].includes(area) && total >= 25) area = `${area}-ui`;
    areas[f.file] = area;
  }
}
const sorted = Object.fromEntries(Object.entries(areas).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(out, JSON.stringify(sorted, null, 2) + '\n');
const count = {};
for (const [f, a] of Object.entries(sorted)) count[a] = (count[a] ?? 0) + result[f].hits.length;
console.log(Object.entries(count).sort((a, b) => b[1] - a[1]).map(([a, n]) => `${a}:${n}`).join('  '));
