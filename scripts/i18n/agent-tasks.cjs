#!/usr/bin/env node
/**
 * Turns the translation of one language into Board tasks for Girru's own agent team:
 * one task per English file that is not complete yet, each with the instructions an
 * agent needs and the check that accepts or returns its work.
 *
 *   node scripts/i18n/agent-tasks.cjs --lang de                    the task list (Markdown)
 *   node scripts/i18n/agent-tasks.cjs --lang de --json             the same as JSON (title, description, file, texts)
 *   node scripts/i18n/agent-tasks.cjs --lang de --post <boardId> --column <columnId> [--agent <agentId>]
 *        creates the cards in a running Girru (GIRRU_URL, default http://127.0.0.1:41522; the owner's
 *        session token in GIRRU_TOKEN). Use a test workspace, never your real one, while trying this.
 *   node scripts/i18n/agent-tasks.cjs --lang de --log              per file: done %, how many keys, for the time and quality log
 *
 * Big files are split into parts of at most --max keys (default 250), so one task fits one agent turn.
 */
const fs = require('node:fs');
const path = require('node:path');
const { run } = require('./check.cjs');

const repo = path.resolve(__dirname, '..', '..');
const NAMES = { de: 'German', ar: 'Arabic', fr: 'French', es: 'Spanish', it: 'Italian', 'pt-BR': 'Portuguese (Brazil)', tr: 'Turkish', ko: 'Korean', 'zh-Hant': 'Chinese (Traditional)', 'zh-Hans': 'Chinese (Simplified)', ja: 'Japanese', ru: 'Russian', nl: 'Dutch', pl: 'Polish' };

function instructions(lang, file, part) {
  const name = NAMES[lang] ?? lang;
  const keys = part ? ` (keys ${part.from + 1}–${part.to} of ${part.total}, in the order of the English file)` : '';
  return [
    `Translate locales/en/${file}.json into ${name}${keys} and save it as locales/${lang}/${file}.json in the Girru repository.`,
    '',
    'Rules:',
    '- Translate the values only. Keys stay exactly as in English.',
    '- Keep every {placeholder} exactly (for example {name}, {count}, {link}); you may move it inside the sentence.',
    '- Keep product and service names as they are: Girru, Dpro, GenVR, Ollama, Google, GitHub, MCP, SSH…',
    '- Keep commands, paths, file names, keyboard shortcuts (⌘, ⌥, ⇧) and code as they are.',
    `- Plain, short, friendly app language, the way a ${name} app talks to its owner. Use the informal "du" form for German.`,
    '- Do not add HTML or Markdown that the English does not have.',
    '- A plural pair (…_one / …_other) needs the plural forms of the language.',
    lang === 'de' ? '- German words are long: prefer the shorter word when two mean the same (buttons and tabs are narrow).' : null,
    part ? `- If locales/${lang}/${file}.json already exists, add your keys to it and keep the keys already there.` : null,
    '',
    'Check before you say it is done (from the repository root):',
    `  npm run i18n:check -- --lang ${lang} --file ${file}${part ? '' : ' --min 100'}`,
    part ? `It must show no ✖ problems; the part is done when every key of your range is in the file.` : 'It must end with ACCEPTED. If it lists missing keys or broken placeholders, fix them and run it again; look again at any value it lists as "same as English".',
    'Then report: the file, how many texts, and any text you were unsure about (with its key).',
  ].filter(l => l !== null).join('\n');
}

function tasks(lang, max = 250) {
  const result = run({ lang });
  const files = result.languages[lang]?.files ?? {};
  const out = [];
  for (const [file, c] of Object.entries(files).sort((a, b) => a[0].localeCompare(b[0]))) {
    if (c.percent >= 100) continue;
    const english = JSON.parse(fs.readFileSync(path.join(repo, 'locales', 'en', `${file}.json`), 'utf8'));
    const keys = Object.keys(english);
    const parts = keys.length > max ? Math.ceil(keys.length / max) : 1;
    for (let p = 0; p < parts; p++) {
      const part = parts > 1 ? { from: p * max, to: Math.min(keys.length, (p + 1) * max), total: keys.length } : null;
      out.push({
        file, app: c.app, texts: part ? part.to - part.from : keys.length, missing: c.missing.length,
        title: `Translate ${file}.json into ${NAMES[lang] ?? lang}${part ? ` (part ${p + 1} of ${parts})` : ''}`,
        description: instructions(lang, file, part),
      });
    }
  }
  return out;
}

async function post(list, { url, token, board, column, agent }) {
  for (const t of list) {
    const res = await fetch(`${url}/api/boards/${encodeURIComponent(board)}/cards`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ columnId: column, title: t.title, description: t.description, ...(agent ? { agents: [agent] } : {}) }),
    });
    console.log(`${res.ok ? '✔' : '✖'} ${t.title}${res.ok ? '' : ` (${res.status})`}`);
    if (!res.ok) { process.exitCode = 1; return; }
  }
}

async function main(argv) {
  const args = argv.slice(2);
  const value = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const lang = value('--lang');
  if (!lang) { console.error('Usage: agent-tasks.cjs --lang <code> [--json | --post <boardId> --column <columnId> | --log]'); process.exitCode = 2; return; }
  const list = tasks(lang, Number(value('--max') ?? 250));
  if (args.includes('--log')) {
    const r = run({ lang }).languages[lang];
    console.log(`${lang}: ${r.percent}% (${r.done}/${r.total}) at ${new Date().toISOString()}`);
    for (const [f, c] of Object.entries(r.files)) console.log(`${f}\t${c.percent}%\t${c.done}/${c.total}\tsame-as-English ${c.same.length}`);
    return;
  }
  if (args.includes('--json')) { process.stdout.write(JSON.stringify(list, null, 2) + '\n'); return; }
  const board = value('--post');
  if (board) {
    const token = process.env.GIRRU_TOKEN;
    if (!token) { console.error('Set GIRRU_TOKEN to the owner session token of a test workspace.'); process.exitCode = 2; return; }
    await post(list, { url: process.env.GIRRU_URL ?? 'http://127.0.0.1:41522', token, board, column: value('--column'), agent: value('--agent') });
    return;
  }
  console.log(`# ${NAMES[lang] ?? lang}: ${list.length} translation tasks, ${list.reduce((a, t) => a + t.texts, 0)} texts\n`);
  for (const t of list) console.log(`- [ ] ${t.title} — ${t.texts} texts (${t.app})`);
}

module.exports = { tasks, instructions };
if (require.main === module) main(process.argv);
