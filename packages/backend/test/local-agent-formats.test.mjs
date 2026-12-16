// IMPORT-AGENTS-02: the local agent import lists compressed Codex rollouts,
// replays Gemini CLI session event logs and follows CODEX_HOME / CLAUDE_CONFIG_DIR.
// Run: node --import tsx --test test/local-agent-formats.test.mjs
// Throwaway folders only, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const backendDir = process.cwd();
const load = () => import(pathToFileURL(join(backendDir, 'src/memory/import/local-agents.ts')).href);
const dir = mkdtempSync(join(tmpdir(), 'ap-local-formats-'));
const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, CODEX_HOME: process.env.CODEX_HOME, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR };
const restore = () => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
test.after(() => { restore(); rmSync(dir, { recursive: true, force: true }); });

const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
const codexRollout = (cwd, ask, answer) => jsonl([
  { type: 'session_meta', timestamp: '2026-12-01T10:00:00Z', payload: { cwd } },
  { type: 'response_item', timestamp: '2026-12-01T10:00:01Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: ask }] } },
  { type: 'response_item', timestamp: '2026-12-01T10:00:02Z', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: answer }] } },
]);

test('Codex: a rollout compressed in place under sessions/ is listed and read', async (t) => {
  if (typeof zlib.zstdCompressSync !== 'function') return t.skip('this Node has no zstd');
  const { listLocalSessions, readable, findSession, readSession } = await load();
  const home = join(dir, 'codex-zst');
  const day = join(home, '.codex', 'sessions', '2026', '12', '01');
  mkdirSync(day, { recursive: true });
  const file = join(day, 'rollout-2026-12-01-old.jsonl.zst');
  writeFileSync(file, zlib.zstdCompressSync(Buffer.from(codexRollout(join(home, 'app'), 'Keep the API stable.', 'Noted.'))));
  writeFileSync(join(day, 'rollout-2026-12-01-new.jsonl'), codexRollout(join(home, 'app'), 'Add a test.', 'Done.'));
  writeFileSync(join(home, '.codex', 'auth.json'), '{"token":"x"}');

  assert.equal(readable('codex', file, home), true);
  assert.equal(readable('codex', join(home, '.codex', 'auth.json'), home), false, 'credentials stay unreadable');
  assert.equal(readable('codex', join(home, '.codex', 'sessions', 'x.zst'), home), false, 'only .jsonl.zst, not any .zst');
  const list = await listLocalSessions(home);
  assert.deepEqual(list.map((s) => s.title).sort(), ['Add a test.', 'Keep the API stable.']);
  const old = list.find((s) => s.title === 'Keep the API stable.');
  const text = await readSession(await findSession(old.id, home), home);
  assert.deepEqual(text.turns, [{ role: 'user', text: 'Keep the API stable.' }, { role: 'assistant', text: 'Noted.' }]);
});

test('Gemini CLI: a session event log is replayed ($patch, $rewindTo, removeIds, orderIds, $set)', async () => {
  const { geminiJsonl } = await load();
  const c = geminiJsonl(jsonl([
    { sessionId: 'g-1', projectHash: 'h', startTime: '2026-12-02T08:00:00Z', lastUpdated: '2026-12-02T08:00:00Z' },
    { id: 'm1', timestamp: 't', type: 'user', content: [{ text: 'Use pnpm.' }] },
    { id: 'm2', timestamp: 't', type: 'gemini', content: '', thoughts: [{ subject: 's' }], toolCalls: [{ id: 'tc', name: 'shell', args: {}, status: 'ok' }] },
    { $patch: { updates: [{ id: 'm2', content: [{ text: 'thinking', thought: true }, { text: 'OK, pnpm.' }] }, { id: 'missing', content: 'ignored' }] } },
    { id: 'm3', timestamp: 't', type: 'info', content: 'tool noise' },
    { id: 'm4', timestamp: 't', type: 'user', content: 'A wrong turn.' },
    { id: 'm5', timestamp: 't', type: 'gemini', content: 'Wrong answer.' },
    { $rewindTo: 'm4' },
    { id: 'm6', timestamp: 't', type: 'user', content: 'Run tests with node --test.' },
    { id: 'm7', timestamp: 't', type: 'gemini', content: 'Will do.' },
    { id: 'm8', timestamp: 't', type: 'user', content: 'Removed later.' },
    { $patch: { removeIds: ['m8'] } },
    { $set: { lastUpdated: '2026-12-02T09:00:00Z' } },
    'not json',
  ]).replace('"not json"', 'not json'));
  assert.equal(c.key, 'g-1');
  assert.equal(c.startedAt, '2026-12-02T08:00:00Z');
  // IMPORT-AGENTS-03: text removeIds takes out is Gemini shortening its context: kept, first, as earlier context.
  assert.deepEqual(c.turns, [
    { role: 'user', text: 'Removed later.', older: true },
    { role: 'user', text: 'Use pnpm.' }, { role: 'assistant', text: 'OK, pnpm.' },
    { role: 'user', text: 'Run tests with node --test.' }, { role: 'assistant', text: 'Will do.' },
  ]);

  const ordered = geminiJsonl(jsonl([
    { sessionId: 'g-2', projectHash: 'h' },
    { id: 'a', type: 'user', content: 'first' }, { id: 'b', type: 'gemini', content: 'second' },
    { $patch: { orderIds: ['a'] } },
  ]));
  assert.deepEqual(ordered.turns.map((x) => x.text), ['second', 'first'], 'orderIds moves listed messages to the end');

  const checkpoint = geminiJsonl(jsonl([
    { sessionId: 'g-3', projectHash: 'h' },
    { id: 'a', type: 'user', content: 'old' },
    { $set: { messages: [{ id: 'z', type: 'user', content: 'from the checkpoint' }] } },
    { $rewindTo: 'not-there' },
    { id: 'y', type: 'user', content: 'after a full rewind' },
  ]));
  assert.deepEqual(checkpoint.turns.map((x) => x.text), ['after a full rewind'], 'an unknown rewind id clears the history');
  assert.equal(geminiJsonl('{"id":"a","type":"user","content":"no header"}\n'), null, 'a log without a session is not a chat');
});

test('Gemini CLI: session-*.jsonl files are listed with model replies; subagent logs and other files are not', async () => {
  const { listLocalSessions, readable, findSession, readSession } = await load();
  const home = join(dir, 'gemini-jsonl');
  const proj = join(home, '.gemini', 'tmp', 'p1');
  mkdirSync(join(proj, 'chats', 'g-1'), { recursive: true });
  writeFileSync(join(proj, 'chats', 'session-2026-12-02T08-00-g1.jsonl'), jsonl([
    { sessionId: 'g-1', projectHash: 'h', startTime: '2026-12-02T08:00:00Z' },
    { id: 'm1', type: 'user', content: [{ text: 'Use pnpm in this repo.' }] },
    { id: 'm2', type: 'gemini', content: [{ text: 'OK, pnpm.' }] },
  ]));
  writeFileSync(join(proj, 'chats', 'g-1', 'sub-1.jsonl'), jsonl([{ sessionId: 'sub-1', projectHash: 'h' }, { id: 's', type: 'user', content: 'subagent task' }]));
  writeFileSync(join(proj, 'logs.json'), JSON.stringify([{ sessionId: 'g-1', type: 'user', message: 'Use pnpm in this repo.', timestamp: '2026-12-02T08:00:00Z' }]));
  writeFileSync(join(home, '.gemini', 'oauth_creds.json'), '{"access_token":"x"}');

  assert.equal(readable('gemini-cli', join(proj, 'chats', 'g-1', 'sub-1.jsonl'), home), false, 'subagent logs are not read');
  assert.equal(readable('gemini-cli', join(home, '.gemini', 'oauth_creds.json'), home), false);
  const list = await listLocalSessions(home);
  assert.equal(list.length, 1, 'the prompt log entry of the same session is not listed twice');
  assert.equal(list[0].turns, 2);
  const text = await readSession(await findSession(list[0].id, home), home);
  assert.deepEqual(text.turns.map((x) => x.role), ['user', 'assistant']);
});

test('CODEX_HOME and CLAUDE_CONFIG_DIR are followed for the default home only', async () => {
  const { sourceRoot, listLocalSessions } = await load();
  const home = join(dir, 'env-home'); mkdirSync(home, { recursive: true });
  const codexHome = join(dir, 'moved-codex'); const claudeDir = join(dir, 'moved-claude');
  mkdirSync(join(codexHome, 'sessions', '2026', '12', '03'), { recursive: true });
  mkdirSync(join(claudeDir, 'projects', 'p'), { recursive: true });
  writeFileSync(join(codexHome, 'sessions', '2026', '12', '03', 'rollout-x.jsonl'), codexRollout(join(home, 'app'), 'Codex in a moved folder.', 'Found it.'));
  writeFileSync(join(claudeDir, 'projects', 'p', 's.jsonl'), jsonl([
    { type: 'user', cwd: join(home, 'app'), timestamp: '2026-12-03T10:00:00Z', message: { role: 'user', content: 'Claude in a moved folder.' } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Found it too.' }] } },
  ]));
  try {
    process.env.HOME = home; process.env.USERPROFILE = home;
    process.env.CODEX_HOME = codexHome; process.env.CLAUDE_CONFIG_DIR = claudeDir;
    assert.equal(sourceRoot('codex'), codexHome);
    assert.equal(sourceRoot('claude-code'), join(claudeDir, 'projects'));
    assert.equal(sourceRoot('codex', home), join(home, '.codex'), 'an explicit home ignores the variables');
    const titles = (await listLocalSessions()).map((s) => s.title).sort();
    assert.deepEqual(titles, ['Claude in a moved folder.', 'Codex in a moved folder.']);
    process.env.CODEX_HOME = 'relative/codex'; process.env.CLAUDE_CONFIG_DIR = '  ';
    assert.equal(sourceRoot('codex'), join(home, '.codex'), 'a relative path is ignored');
    assert.equal(sourceRoot('claude-code'), join(home, '.claude', 'projects'), 'an empty value is ignored');
  } finally { restore(); }
});
