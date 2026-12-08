// MEM-SYNC-02: a dpro-memory entry whose server file is gone (an old copy of the
// app, a removed source folder) is written again for this install on its own,
// with backup and Undo. An entry that still works, an app the owner switched
// off, and an app run from source are left alone.
// Run: node --import tsx --test test/memory-bridge-repair.test.mjs
// Throwaway DB + HOME + data folder, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const backendDir = fileURLToPath(new URL('../', import.meta.url));
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-bridge-repair-')));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.MEMORY_GRAPH_MODEL = 'off';
for (const k of ['CODEX_HOME', 'AGENT_PLAYER_DATA_DIR', 'GIRRU_SOURCE_RUN']) delete process.env[k];
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {};
console.log = quiet; console.info = quiet; console.warn = quiet;

const { getDatabase, closeDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const OWNER = 'br-owner';
db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, 'br@example.test', 'br', 'x', 'owner', 'active')`).run(OWNER);
const B = await import(join(backendDir, 'src/memory/bridge/service.ts'));
const R = await import(join(backendDir, 'src/memory/bridge/registration.ts'));
const { serverLaunch } = await import(join(backendDir, 'src/memory/bridge/clients.ts'));
const { setClientEnabled } = await import(join(backendDir, 'src/memory/bridge/store.ts'));
const { getMemoryIndexer } = await import(join(backendDir, 'src/memory/indexer.ts'));
B.setBridgeEnv({ home: dir, env: {} });
test.after(() => { try { getMemoryIndexer().close(); } catch { /* not opened */ } closeDatabase(); process.chdir(backendDir); rmSync(dir, { recursive: true, force: true }); });

const GONE = join(dir, 'old-copy', 'packages', 'backend', 'src', 'memory', 'bridge', 'mcp-stdio.ts');
const here = serverLaunch('claude-code').args.find((a) => /mcp-stdio\.(ts|js)$/.test(a));
const claudeFile = join(dir, '.claude.json');
const codexFile = join(dir, '.codex', 'config.toml');
const geminiFile = join(dir, '.gemini', 'config', 'mcp_config.json');
const staleJson = (extra = {}) => JSON.stringify({ theme: 'dark', mcpServers: { other: { command: 'x' }, 'dpro-memory': { type: 'stdio', command: 'node', args: ['--import', 'tsx', GONE, '--client', 'claude-code'], env: { A: '1' } } }, ...extra }, null, 2) + '\n';
// Codex rewrote its config: no Girru markers, the args split over lines.
const staleToml = `model = "test"\n\n[mcp_servers.dpro-memory]\ncommand = "node"\nargs = [\n    "--import",\n    "${GONE}",\n]\nstartup_timeout_sec = 20\n\n[mcp_servers.dpro-memory.env]\nA = "1"\n\n[mcp_servers.other]\ncommand = "y"\n`;

test('a stale entry is found; a working one or another server is not', () => {
  writeFileSync(claudeFile, staleJson());
  assert.equal(R.staleEntry('claude-code', { home: dir, env: {} }), true);
  writeFileSync(claudeFile, JSON.stringify({ mcpServers: { 'dpro-memory': { command: 'node', args: [here] } } }));
  assert.equal(R.staleEntry('claude-code', { home: dir, env: {} }), false, 'the script still exists');
  writeFileSync(claudeFile, JSON.stringify({ mcpServers: { 'dpro-memory': { command: 'some-other-tool', args: ['--serve'] } } }));
  assert.equal(R.staleEntry('claude-code', { home: dir, env: {} }), false, 'an entry that starts something else stays the owner\'s');
  rmSync(claudeFile);
  assert.equal(R.staleEntry('claude-code', { home: dir, env: {} }), false, 'no config file');
});

test('an app run from source never rewrites the coding apps\' configs', async () => {
  writeFileSync(claudeFile, staleJson());
  process.env.GIRRU_SOURCE_RUN = '1';
  try { assert.deepEqual((await B.autoConnect(OWNER, true)).registered, []); }
  finally { delete process.env.GIRRU_SOURCE_RUN; }
  assert.equal(readFileSync(claudeFile, 'utf8'), staleJson());
});

test('stale entries are written again for this install, before any folder is allowed, with backup and Undo', async () => {
  writeFileSync(claudeFile, staleJson());
  mkdirSync(join(dir, '.codex'), { recursive: true });
  writeFileSync(codexFile, staleToml);
  const r = await B.autoConnect(OWNER, false);
  assert.deepEqual([...r.registered].sort(), ['claude-code', 'codex']);
  assert.deepEqual(r.folders, [], 'no project folder is written before the owner allowed it');

  const claude = JSON.parse(readFileSync(claudeFile, 'utf8'));
  assert.ok(claude.mcpServers['dpro-memory'].args.includes(here), 'points at this install');
  assert.equal(claude.theme, 'dark');
  assert.deepEqual(claude.mcpServers.other, { command: 'x' }, 'other servers kept');

  const codex = readFileSync(codexFile, 'utf8');
  assert.ok(codex.includes(here) && !codex.includes(GONE), 'the Codex tables are replaced in place');
  assert.match(codex, /managed by Dpro/, 'now between Girru\'s markers');
  assert.match(codex, /^model = "test"/);
  assert.match(codex, /\[mcp_servers\.other\]\ncommand = "y"/, 'the next table is kept');
  assert.equal((codex.match(/\[mcp_servers\.dpro-memory\]/g) ?? []).length, 1, 'one entry, no duplicate');
  assert.equal(R.staleEntry('codex', { home: dir, env: {} }), false);

  const notes = db.prepare(`SELECT detail FROM memory_bridge_audit WHERE owner_id = ? AND action = 'registered'`).all(OWNER).map((a) => a.detail ?? '');
  assert.ok(notes.length >= 2 && notes.every((n) => /repaired automatic/.test(n)));

  // Undo brings the owner's original file back byte for byte.
  const status = await B.bridgeStatus(OWNER);
  const reg = status.registrations.find((x) => x.client === 'codex' && x.status === 'applied');
  assert.ok(reg.backupPath && existsSync(reg.backupPath));
  await B.registrationUndo(OWNER, reg.id);
  assert.equal(readFileSync(codexFile, 'utf8'), staleToml);

  // Already working: the next round leaves the Claude entry alone.
  const before = readFileSync(claudeFile, 'utf8');
  assert.ok(!(await B.autoConnect(OWNER, false)).registered.includes('claude-code'));
  assert.equal(readFileSync(claudeFile, 'utf8'), before);
});

test('an app the owner switched off keeps its stale entry', async () => {
  mkdirSync(join(dir, '.gemini', 'config'), { recursive: true });
  const text = JSON.stringify({ mcpServers: { 'dpro-memory': { command: 'node', args: [GONE, '--client', 'antigravity'] } } }, null, 2);
  writeFileSync(geminiFile, text);
  await setClientEnabled(OWNER, 'antigravity', false);
  assert.ok(!(await B.autoConnect(OWNER, false)).registered.includes('antigravity'));
  assert.equal(readFileSync(geminiFile, 'utf8'), text);
});

test('the first-run consent (automatic import on) lets project folders get the Girru section', async () => {
  const { syncMemoryBridge } = await import(join(backendDir, 'src/memory/bridge/sync.ts'));
  const { configureAutomaticImport } = await import(join(backendDir, 'src/memory/import/automatic-project-import.ts'));
  const { createProject } = await import(join(backendDir, 'src/repositories/chat-conversations.ts'));
  db.prepare(`INSERT INTO agents_config (id, name, is_primary) VALUES ('br-agent', 'Br Agent', 0)`).run();
  const folder = join(dir, 'work', 'beta');
  mkdirSync(folder, { recursive: true });
  await createProject(OWNER, { name: 'Beta', folder });
  await syncMemoryBridge();
  assert.ok(!existsSync(join(folder, 'AGENTS.md')), 'nothing before any consent');
  await configureAutomaticImport(OWNER, { enabled: true, intervalMinutes: 60 });
  await syncMemoryBridge();
  assert.ok(existsSync(join(folder, 'AGENTS.md')), 'written once the owner agreed on first run');
  assert.match(readFileSync(join(folder, 'CLAUDE.md'), 'utf8'), /@AGENTS\.md/);
});
