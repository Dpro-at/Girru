// INSTR-01 (board IN): the everywhere rules reach the coding apps' own home files (Claude Code,
// Codex, Gemini/Antigravity) with Undo; the owner's own instructions come in as rules once (R40).
// Throwaway DB + HOME; no network. Run: node --import tsx --test test/global-rule-files.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-global-rules-')));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
for (const k of ['CODEX_HOME', 'GIRRU_SOURCE_RUN']) delete process.env[k];
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {}; console.log = quiet; console.info = quiet; console.warn = quiet;

const { getDatabase, closeDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase(); await db.initialize();
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES ('g-owner', 'g@example.test', 'g', 'x', 'owner', 'active')`).run();
const proj = join(dir, 'code', 'shop'); mkdirSync(proj, { recursive: true });
db.prepare(`INSERT INTO chat_projects (id, user_id, name, slug, folder) VALUES ('p-shop', 'g-owner', 'Shop', 'shop', ?)`).run(proj);
const rules = await import(join(backendDir, 'src/services/agent-rules.ts'));
const G = await import(join(backendDir, 'src/services/global-rule-files.ts'));
G.setGlobalRuleEnv({ home: dir });
test.after(() => { closeDatabase(); process.chdir(backendDir); rmSync(dir, { recursive: true, force: true }); });

const claude = join(dir, '.claude', 'CLAUDE.md'), codex = join(dir, '.codex', 'AGENTS.md'), gemini = join(dir, '.gemini', 'GEMINI.md');
const MINE = '# My notes\n\n- Chat with me in Arabic; code in English\n- Do not start implementing until I give the go signal\n\n```\n- not a rule, inside code\n```\n';

test('the everywhere rules are written into the three home files; the owner text stays; Undo puts them back', async () => {
  mkdirSync(join(dir, '.claude'), { recursive: true }); mkdirSync(join(dir, '.codex'), { recursive: true });
  writeFileSync(claude, MINE); writeFileSync(codex, MINE);
  await rules.createRule({ text: 'Never push without my OK.' }, 'g-owner');
  await rules.createRule({ text: 'Only in this project.', projectId: 'p-shop' }, 'g-owner');
  const before = await G.globalState();
  assert.deepEqual(before.files.map((f) => [f.shown, f.action]), [['~/.claude/CLAUDE.md', 'add'], ['~/.codex/AGENTS.md', 'add'], ['~/.gemini/GEMINI.md', 'create']]);
  assert.equal(before.written, false);
  const after = await G.writeGlobalFiles();
  assert.ok(after.upToDate && after.canUndo);
  for (const f of [claude, codex, gemini]) {
    const t = readFileSync(f, 'utf8');
    assert.match(t, /Never push without my OK\./); assert.doesNotMatch(t, /Only in this project/);
  }
  assert.ok(readFileSync(claude, 'utf8').startsWith(MINE.trimEnd()), 'the owner text stays as it was');

  // A rule change follows by itself (not from a source run).
  await rules.createRule({ text: 'Reply short.' }, 'g-owner');
  process.env.GIRRU_SOURCE_RUN = '1';
  await G.syncGlobalFiles();
  assert.doesNotMatch(readFileSync(gemini, 'utf8'), /Reply short/, 'a source run never rewrites home files');
  delete process.env.GIRRU_SOURCE_RUN;
  await G.syncGlobalFiles();
  assert.match(readFileSync(gemini, 'utf8'), /Reply short/);

  await G.undoGlobalFiles();
  assert.equal(readFileSync(claude, 'utf8'), MINE); assert.equal(readFileSync(codex, 'utf8'), MINE);
  assert.equal(existsSync(gemini), false, 'the file Girru created is gone');
  assert.equal((await G.globalState()).written, false);
  await assert.rejects(G.undoGlobalFiles(), /Nothing to undo/);
});

test('R40: home-file text comes in as rules by itself, once, merged across files; project-file lines wait for the owner; notes never come in', async () => {
  writeFileSync(join(proj, 'CLAUDE.md'), '- Read the backlog before every task please\n- History before 2026-11-05: docs/archive/girru-1.4.x/\n- Tracks and ownership:\n');
  assert.deepEqual(G.ownInstructions(MINE), ['Chat with me in Arabic; code in English.', 'Do not start implementing until I give the go signal.']);
  // A file suggestion left from before R40 waits no longer.
  const old = await rules.suggestRule({ text: 'An old line from a file.' }, null, 'From ~/.codex/AGENTS.md', 'file');
  const n = await G.suggestFromOwnFiles('g-owner', true);
  assert.equal(n, 3);
  const { rules: all, suggestions } = await rules.listRules();
  assert.deepEqual(suggestions.filter((s) => s.source === 'file').map((s) => s.text), ['Read the backlog before every task please.'], 'only the project line waits; notes never come in');
  assert.equal(all.find((r) => r.id === old.id).status, 'active');
  const go = all.find((s) => s.text.startsWith('Do not start'));
  assert.equal(go.projectId, null); assert.equal(go.reason, 'From ~/.claude/CLAUDE.md and ~/.codex/AGENTS.md');
  assert.equal(go.source, 'file', 'the server marks where it came from');
  assert.equal(go.status, 'active'); assert.equal(go.paused, false);
  const fake = await rules.suggestRule({ text: 'An agent pretending to be a file.' }, null, 'From ~/.claude/CLAUDE.md');
  assert.equal(fake.source, 'agent', 'a reason that starts with "From" never makes a suggestion look like a file');
  assert.equal(fake.status, 'suggested', 'an agent idea still waits for the owner (in Approvals)');
  const shop = suggestions.find((s) => s.text.startsWith('Read the backlog'));
  assert.equal(shop.projectId, 'p-shop'); assert.equal(shop.status, 'suggested'); assert.equal(shop.reason, 'From Shop/CLAUDE.md');
  assert.ok(!all.some((r) => r.text.startsWith('Read the backlog')), 'not in use before the owner adds it');
  assert.equal(G.isRuleLine('History before 2026-11-05: docs/archive/girru-1.4.x/.'), false);
  assert.equal(G.isRuleLine('See docs/HANDOFF.md for the latest state.'), false);
  assert.equal(G.isRuleLine('Bind every service to 127.0.0.1.'), true);
  await rules.deleteRule(go.id);
  assert.equal(await G.suggestFromOwnFiles('g-owner', true), 0, 'nothing comes in twice');
});

test('R40: a line already in use that is only a note goes back to Approvals once; real rules stay in use', async () => {
  const { q } = await import('../src/repositories/sql-steps.ts');
  await q.run("DELETE FROM agent_rule_file_seen WHERE hash = 'once:r40-file-notes'");
  const note = await rules.adoptFileRule({ text: 'Full text: docs/DECISIONS.md.', projectId: null }, 'From ~/.claude/CLAUDE.md');
  const real = await rules.adoptFileRule({ text: 'Bind every service to the loopback address only.', projectId: null }, 'From ~/.claude/CLAUDE.md');
  await G.suggestFromOwnFiles('g-owner', true);
  const { rules: all, suggestions } = await rules.listRules();
  assert.ok(suggestions.some((s) => s.id === note.id && s.reason.startsWith('Not a rule?')));
  assert.ok(all.some((r) => r.id === real.id));
  // Once only: if the owner adds it back, it stays.
  await rules.decideSuggestion(note.id, true);
  await G.suggestFromOwnFiles('g-owner', true);
  assert.ok((await rules.listRules()).rules.some((r) => r.id === note.id));
});
