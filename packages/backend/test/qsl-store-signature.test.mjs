// QSL-01 Q2: the signed Store index. Pure checks, the offline key file, and readStoreRepo with a pinned key.
// No network: GitHub is a fake. Run: node --import tsx --test test/qsl-store-signature.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-store-sig-'));
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.HOME = dir;
process.env.GIRRU_GENVR_BUNDLED = '0'; delete process.env.GIRRU_APP_RUNTIMES_DIR;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = 'x'.repeat(64); // throwaway, test only
process.env.NODE_ENV = 'test';
delete process.env.GIRRU_STORE_URL; delete process.env.GIRRU_STORE_REPO;
mkdirSync(join(dir, '.data'), { recursive: true });
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {}; console.log = quiet; console.warn = quiet; console.error = quiet;

const q = await import(join(backendDir, 'src/security/qsl/index.ts'));
const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
await getDatabase().initialize();
const { readStoreRepo } = await import(join(backendDir, 'src/services/store-repo.ts'));

const pair = q.generateCompositeKeyPair('ED25519+MLDSA65');
const other = q.generateCompositeKeyPair('ED25519+MLDSA65');
const KEYS = [{ keyId: 'store-test', publicKey: q.encodeCompositePublicKey(pair.publicKey) }];
const t0 = new Date('2026-12-09T12:00:00Z');
const day = (n) => new Date(t0.getTime() + n * 86_400_000);
const INDEX = JSON.stringify({ schema: 1, featured: null, collections: [], items: [{ id: 'notes', kind: 'app', source: 'girru', name: 'Notes', summary: 's', description: 'd', icon: null, maker: 'Girru', verified: true, version: null, updated: '2026-12-01', category: 'developer', permissions: [], worksWith: [], languages: ['English'] }] });
const SETUPS = JSON.stringify({ schema: 1, items: [] });
const sign = ({ seq = 1, issued = t0, days = 30, index = INDEX, setups = SETUPS, key = pair.privateKey, keyId = 'store-test' } = {}) =>
  q.signStoreStatement(key, q.buildStoreStatement({ keyId, seq, issued, validDays: days, indexText: index, setupsText: setups }));
const check = (over = {}) => q.checkStoreSignature({ indexText: INDEX, setupsText: SETUPS, sigText: sign(), keys: KEYS, state: null, now: t0, ...over });
const refused = (reason) => (e) => e instanceof q.StoreSignatureError && e.reason === reason;

test('no pinned key: nothing is checked (the Store works as before)', () => {
  assert.deepEqual(check({ keys: [], sigText: null }), { mode: 'not_checked' });
});

test('a valid signature is accepted and returns the state to remember', () => {
  const r = check();
  assert.equal(r.mode, 'signed'); assert.equal(r.state.seq, 1); assert.match(r.state.digest, /^[a-f0-9]{64}$/);
});

test('changed index.json, changed or missing setups.json → file_mismatch', () => {
  assert.throws(() => check({ indexText: INDEX.replace('Notes', 'Evil') }), refused('file_mismatch'));
  assert.throws(() => check({ setupsText: '{"schema":1,"items":[{"kind":"setup"}]}' }), refused('file_mismatch'));
  assert.throws(() => check({ setupsText: null }), refused('file_mismatch'));
  assert.equal(check({ setupsText: null, sigText: sign({ setups: null }) }).mode, 'signed', 'a statement may say setups.json does not exist');
});

test('another key, an unknown key id, a revoked key, or an edited statement are refused', () => {
  assert.throws(() => check({ sigText: sign({ key: other.privateKey }) }), refused('bad_signature'));
  assert.throws(() => check({ sigText: sign({ keyId: 'store-other' }) }), refused('unknown_key'));
  assert.throws(() => check({ keys: [{ ...KEYS[0], revoked: true }] }), refused('revoked_key'));
  const edited = JSON.parse(sign()); edited.seq = 99;
  assert.throws(() => check({ sigText: JSON.stringify(edited) }), refused('bad_signature'));
  const extra = JSON.parse(sign()); extra.note = 'x';
  assert.throws(() => check({ sigText: JSON.stringify(extra) }), refused('bad_statement'));
  assert.throws(() => check({ sigText: 'not json' }), refused('bad_statement'));
});

test('stripping the post-quantum half (or the classic half) of the signature fails', () => {
  const s = JSON.parse(sign());
  const inner = JSON.parse(Buffer.from(s.sig.slice(5), 'base64url').toString());
  const swapped = { ...inner, q: JSON.parse(Buffer.from(JSON.parse(sign({ key: other.privateKey })).sig.slice(5), 'base64url').toString()).q };
  s.sig = 'gqs1:' + Buffer.from(JSON.stringify(swapped)).toString('base64url');
  assert.throws(() => check({ sigText: JSON.stringify(s) }), refused('bad_signature'));
});

test('expired, not yet valid, or longer than the allowed lifetime → refused', () => {
  assert.throws(() => check({ now: day(31) }), refused('expired'));
  assert.throws(() => check({ now: day(-3) }), refused('not_yet_valid'));
  assert.throws(() => q.buildStoreStatement({ keyId: 'store-test', seq: 1, issued: t0, validDays: 401, indexText: INDEX, setupsText: null }), /validDays/);
});

test('rollback to an older statement, or another statement with the same number, is refused', () => {
  const s5 = sign({ seq: 5 });
  const state = check({ sigText: s5 }).state;
  assert.throws(() => check({ sigText: sign({ seq: 4 }), state }), refused('rollback'));
  assert.throws(() => check({ sigText: sign({ seq: 5, days: 20 }), state }), refused('replaced'));
  assert.equal(check({ sigText: s5, state }).mode, 'signed', 'the same statement again is fine');
  assert.equal(check({ sigText: sign({ seq: 6 }), state }).state.seq, 6);
});

test('after one signed index, an unsigned one is refused; before, it is allowed during the change-over', () => {
  assert.deepEqual(check({ sigText: null }), { mode: 'unsigned' });
  assert.throws(() => check({ sigText: null, state: { seq: 1, digest: 'a'.repeat(64) } }), refused('unsigned_after_signed'));
});

test('offline key file: right passphrase opens it and signs; wrong passphrase or an edited file fails', async () => {
  const { fileText, publicKey } = await q.createSigningKeyFile('store-test', 'correct horse battery');
  assert.doesNotMatch(fileText, /PRIVATE KEY|BEGIN/);
  const opened = await q.openSigningKeyFile(fileText, 'correct horse battery');
  assert.equal(opened.publicKey, publicKey);
  const sigText = q.signStoreStatement(opened.privateKey, q.buildStoreStatement({ keyId: 'store-test', seq: 1, issued: t0, validDays: 30, indexText: INDEX, setupsText: null }));
  assert.equal(q.checkStoreSignature({ indexText: INDEX, setupsText: null, sigText, keys: [{ keyId: 'store-test', publicKey }], state: null, now: t0 }).mode, 'signed');
  await assert.rejects(q.openSigningKeyFile(fileText, 'wrong horse battery'), (e) => e.code === 'bad_tag');
  const f = JSON.parse(fileText); f.publicKey = KEYS[0].publicKey;
  await assert.rejects(q.openSigningKeyFile(JSON.stringify(f), 'correct horse battery'), (e) => e.code === 'bad_tag');
  await assert.rejects(q.createSigningKeyFile('store-test', 'short'), /passphrase/);
});

// readStoreRepo with a pinned key: a fake GitHub serving index.json, setups.json and index.sig.json.
const github = (files) => async (url) => {
  const name = url.split('/').pop();
  if (!(name in files)) throw new Error(`unexpected ${url}`);
  const body = files[name];
  return body === null ? { ok: false, status: 404, text: async () => '' } : { ok: true, status: 200, text: async () => body };
};
const read = (files, now, extra = {}) => readStoreRepo({ now, fresh: true, fetch: github(files), trustedKeys: KEYS, ...extra });

test('Store: unsigned index allowed only before the first signed one; then tampering and rollback keep the last good copy', async () => {
  let r = await read({ 'index.json': INDEX, 'setups.json': null, 'index.sig.json': null }, t0);
  assert.deepEqual(r.index.items.map((i) => i.id), ['girru:notes']);
  r = await read({ 'index.json': INDEX, 'setups.json': SETUPS, 'index.sig.json': sign({ seq: 3 }) }, day(1));
  assert.equal(r.fresh, true); assert.equal(r.asOf, day(1).toISOString());
  const evil = INDEX.replace('"Notes"', '"Evil"');
  r = await read({ 'index.json': evil, 'setups.json': SETUPS, 'index.sig.json': sign({ seq: 3 }) }, day(2));
  assert.equal(r.fresh, false, 'tampered index refused'); assert.equal(r.index.items[0].name, 'Notes'); assert.equal(r.asOf, day(1).toISOString());
  r = await read({ 'index.json': evil, 'setups.json': SETUPS, 'index.sig.json': null }, day(2));
  assert.equal(r.fresh, false, 'unsigned after signed refused'); assert.equal(r.index.items[0].name, 'Notes');
  r = await read({ 'index.json': INDEX, 'setups.json': SETUPS, 'index.sig.json': sign({ seq: 2 }) }, day(2));
  assert.equal(r.fresh, false, 'older statement refused');
  r = await read({ 'index.json': evil, 'setups.json': SETUPS, 'index.sig.json': sign({ seq: 4, index: evil }) }, day(2));
  assert.equal(r.fresh, true, 'a newer properly signed index is taken'); assert.equal(r.index.items[0].name, 'Evil');
  r = await read({ 'index.json': INDEX, 'setups.json': SETUPS, 'index.sig.json': sign({ seq: 4 }) }, day(3));
  assert.equal(r.fresh, false, 'same number, other files refused');
});

test('Store: without a pinned key nothing extra is fetched (index.sig.json is not read)', async () => {
  const r = await readStoreRepo({ now: day(10), fresh: true, fetch: github({ 'index.json': INDEX, 'setups.json': null }), trustedKeys: [] });
  assert.equal(r.fresh, true);
});
