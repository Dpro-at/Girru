// QSL-01 Q4b: the other encrypted columns (tool approvals, phones and this computer's phone
// identity, team results, task contracts, task runs and step results) move to gq1 records
// bound to their row. Off by default. On a synthetic database in a throwaway folder:
// every value opens after the move and after the rollback, values copied to another row
// fail, unfinished runs are left alone, and with the switch on the services write and read
// gq1. No network.
// Run: node --import tsx --test test/qsl-at-rest-rows.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-q4b-'));
process.env.HOME = dir;
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
process.env.NODE_ENV = 'test';
delete process.env.GIRRU_AT_REST_GQ1;
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {}; console.log = quiet; console.info = quiet; console.warn = quiet; console.error = quiet;

const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const raw = db.getDb();
raw.pragma('foreign_keys = OFF'); // synthetic rows without their parents
const C = await import(join(backendDir, 'src/credentials/encryption.ts'));
const { resealAtRest } = await import(join(backendDir, 'src/services/at-rest-reseal.ts'));
const team = await import(join(backendDir, 'src/services/team-results.ts'));
const phone = await import(join(backendDir, 'src/phone/store.ts'));
const contracts = await import(join(backendDir, 'src/services/task-contracts.ts'));
after(() => rmSync(dir, { recursive: true, force: true }));
const enc = C.getEncryptionService();

/** Inserts one row, filling every other NOT NULL column without a default with a harmless value. */
function insert(table, values) {
  const cols = raw.prepare(`PRAGMA table_info(${table})`).all();
  const row = { ...values };
  for (const c of cols) {
    if (c.name in row || !c.notnull || c.dflt_value !== null || c.pk === 1 && /INT/i.test(c.type)) continue;
    row[c.name] = /INT|REAL|NUM/i.test(c.type) ? 0 : `synthetic-${c.name}-${randomBytes(4).toString('hex')}`;
  }
  const names = Object.keys(row);
  raw.prepare(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...names.map((n) => row[n]));
}

// [table, key columns, value/iv/tag columns, place, extra columns]
const runFinished = randomUUID(), runActive = randomUUID(), taskFinished = `task-${randomUUID()}`, taskActive = `task-${randomUUID()}`;
const SPECS = [];
const plainOf = new Map();
async function put(table, key, cols, place, extra = {}) {
  const text = `secret ${table}.${cols[0]} ${randomBytes(6).toString('hex')}`;
  const e = await enc.encrypt(text); // the older format, as written before Q4b
  const id = JSON.stringify(key);
  const existing = raw.prepare(`SELECT 1 FROM ${table} WHERE ${Object.keys(key).map((k) => `${k} = ?`).join(' AND ')}`).get(...Object.values(key));
  if (existing) raw.prepare(`UPDATE ${table} SET ${cols[0]} = ?, ${cols[1]} = ?, ${cols[2]} = ? WHERE ${Object.keys(key).map((k) => `${k} = ?`).join(' AND ')}`).run(e.encrypted, e.iv, e.authTag, ...Object.values(key));
  else insert(table, { ...key, ...extra, [cols[0]]: e.encrypted, [cols[1]]: e.iv, [cols[2]]: e.authTag });
  const spec = { table, key, cols, place, id };
  SPECS.push(spec); plainOf.set(`${table}|${cols[0]}|${id}`, text);
  return spec;
}
const read = (s) => raw.prepare(`SELECT ${s.cols.join(', ')} FROM ${s.table} WHERE ${Object.keys(s.key).map((k) => `${k} = ?`).join(' AND ')}`).get(...Object.values(s.key));
const opens = async (s) => { const r = read(s); return enc.decrypt(r[s.cols[0]], r[s.cols[1]], r[s.cols[2]], s.place); };
const P = C.rowPlace;

test('setup: every covered column holds an older-format value', async () => {
  const a = randomUUID(), d = `device-${randomUUID()}`, t = randomUUID();
  await put('tool_approvals', { id: a }, ['params_encrypted', 'params_iv', 'params_tag'], P('tool_approvals', 'params', a), { status: 'executed' });
  await put('phone_devices', { id: d }, ['notify_key_enc', 'notify_key_iv', 'notify_key_tag'], P('phone_devices', 'notify_key', d));
  await put('phone_devices', { id: d }, ['push_enc', 'push_iv', 'push_tag'], P('phone_devices', 'push', d));
  await put('phone_identity', { id: 'computer' }, ['private_key_enc', 'private_key_iv', 'private_key_tag'], P('phone_identity', 'private_key', 'computer'));
  await put('team_delegation_results', { id: t }, ['result_encrypted', 'result_iv', 'result_tag'], P('team_delegation_results', 'result', t), { status: 'answered' });
  await put('task_contracts', { task_id: taskFinished }, ['contract_encrypted', 'contract_iv', 'contract_tag'], P('task_contracts', 'contract', taskFinished));
  await put('task_contracts', { task_id: taskActive }, ['contract_encrypted', 'contract_iv', 'contract_tag'], P('task_contracts', 'contract', taskActive));
  for (const [run, task, status] of [[runFinished, taskFinished, 'completed'], [runActive, taskActive, 'running']]) {
    await put('task_runs', { id: run }, ['input_encrypted', 'input_iv', 'input_tag'], P('task_runs', 'input', run), { task_id: task, status });
    await put('task_runs', { id: run }, ['contract_encrypted', 'contract_iv', 'contract_tag'], P('task_runs', 'contract', run));
    await put('task_run_steps', { run_id: run, step_index: 0 }, ['result_encrypted', 'result_iv', 'result_tag'], P('task_run_steps', 'result', run, 0), { kind: 'tool', status: 'completed' });
  }
  for (const s of SPECS) { const r = read(s); assert.notEqual(r[s.cols[1]], C.GQ1_MARKER); assert.equal(await opens(s), plainOf.get(`${s.table}|${s.cols[0]}|${s.id}`)); }
});

const busy = (s) => [runActive, taskActive].includes(s.key.id ?? s.key.run_id ?? s.key.task_id);

test('re-seal to gq1: every value opens, unfinished runs are left alone, a second run changes nothing', async () => {
  assert.equal(SPECS.length, 13, 'all thirteen synthetic columns are in place');
  const r = await resealAtRest('gq1');
  const moved = SPECS.filter((s) => !busy(s)).length, left = SPECS.length - moved;
  assert.equal(r.rows.changed, moved);
  assert.equal(r.rows.skipped, left);
  assert.equal(r.rows.failed, 0);
  for (const s of SPECS) {
    const row = read(s);
    assert.equal(C.isGq1Stored(row[s.cols[1]], row[s.cols[2]]), !busy(s), `${s.table}.${s.cols[0]} ${busy(s) ? 'left alone' : 'moved'}`);
    assert.equal(await opens(s), plainOf.get(`${s.table}|${s.cols[0]}|${s.id}`));
  }
  const again = await resealAtRest('gq1');
  assert.equal(again.rows.changed, 0);
});

test('a gq1 value copied to another row or column does not open there', async () => {
  const moved = SPECS.filter((s) => !busy(s));
  const [x, y] = moved;
  const rx = read(x);
  await assert.rejects(() => enc.decrypt(rx[x.cols[0]], rx[x.cols[1]], rx[x.cols[2]], y.place));
  const notify = moved.find((s) => s.cols[0] === 'notify_key_enc'), push = moved.find((s) => s.cols[0] === 'push_enc');
  const rn = read(notify);
  await assert.rejects(() => enc.decrypt(rn.notify_key_enc, rn.notify_key_iv, rn.notify_key_tag, push.place), 'same row, other column');
  await assert.rejects(() => enc.decrypt(rn.notify_key_enc, rn.notify_key_iv, rn.notify_key_tag), 'a gq1 value needs its place');
});

test('a finished run is moved at the next start', async () => {
  raw.prepare("UPDATE task_runs SET status = 'completed' WHERE id = ?").run(runActive);
  const r = await resealAtRest('gq1');
  assert.equal(r.rows.skipped, 0);
  for (const s of SPECS) { const row = read(s); assert.ok(C.isGq1Stored(row[s.cols[1]], row[s.cols[2]])); assert.equal(await opens(s), plainOf.get(`${s.table}|${s.cols[0]}|${s.id}`)); }
});

test('rollback: the older format again, readable without a place', async () => {
  const r = await resealAtRest('legacy');
  assert.equal(r.rows.changed, SPECS.length);
  assert.equal(r.rows.failed, 0);
  for (const s of SPECS) {
    const row = read(s);
    assert.ok(!C.isGq1Stored(row[s.cols[1]], row[s.cols[2]]));
    assert.equal(await enc.decrypt(row[s.cols[0]], row[s.cols[1]], row[s.cols[2]]), plainOf.get(`${s.table}|${s.cols[0]}|${s.id}`));
  }
});

test('a damaged value is kept as it is and counted', async () => {
  const s = SPECS[0];
  const before = read(s);
  raw.prepare(`UPDATE ${s.table} SET ${s.cols[0]} = ? WHERE id = ?`).run('00'.repeat(20), s.key.id);
  const r = await resealAtRest('gq1');
  assert.equal(r.rows.failed, 1);
  assert.equal(read(s)[s.cols[0]], '00'.repeat(20));
  raw.prepare(`UPDATE ${s.table} SET ${s.cols[0]} = ? WHERE id = ?`).run(before[s.cols[0]], s.key.id);
  await resealAtRest('legacy');
});

test('switch on: the services write gq1 bound to their row and read it back', async () => {
  process.env.GIRRU_AT_REST_GQ1 = 'on';
  try {
    const id = await team.startTeamResult({ owner: 'q4b-owner', session: 's1', coordinator: 'c1', agent: 'a1', model: 'm1' });
    await team.finishTeamResult(id, { content: [{ type: 'text', text: 'synthetic result' }] });
    const tr = raw.prepare('SELECT result_iv, result_tag FROM team_delegation_results WHERE id = ?').get(id);
    assert.ok(C.isGq1Stored(tr.result_iv, tr.result_tag));
    const listed = await team.teamResults('q4b-owner', 's1', 'c1');
    assert.equal(listed.find((x) => x.id === id).result.content[0].text, 'synthetic result');

    const task = `task-${randomUUID()}`;
    const contract = { v: 1, goal: 'synthetic goal', maxVerificationRetries: 0 };
    await contracts.storeTaskContract(task, contract, null);
    const tc = raw.prepare('SELECT contract_iv, contract_tag FROM task_contracts WHERE task_id = ?').get(task);
    assert.ok(C.isGq1Stored(tc.contract_iv, tc.contract_tag));
    assert.equal((await contracts.getTaskContract(task)).goal, 'synthetic goal');

    raw.prepare("DELETE FROM phone_identity WHERE id = 'computer'").run();
    const identity = await phone.loadIdentity(true);
    const pi = raw.prepare("SELECT private_key_iv, private_key_tag FROM phone_identity WHERE id = 'computer'").get();
    assert.ok(C.isGq1Stored(pi.private_key_iv, pi.private_key_tag));
    assert.equal((await phone.loadIdentity(false)).id, identity.id);
  } finally { delete process.env.GIRRU_AT_REST_GQ1; }
});
