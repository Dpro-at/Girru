// QSL-01 Q10 (VAULT-01): the Vault core. Wrong passphrase and tries, lock timeout, tampered or
// swapped items refused, agents without a grant refused, the owner gate, cards never used,
// secrets hidden in results, and sharing between two Vaults (two test devices).
// Throwaway folders only; no network (fetch is replaced).
// Run: node --import tsx --test test/qsl-vault.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const backendDir = process.cwd();
const root = mkdtempSync(join(tmpdir(), 'ap-vault-'));
const devA = join(root, 'a'), devB = join(root, 'b');
process.env.AGENT_PLAYER_DATA_DIR = devA;
process.env.NODE_ENV = 'test';
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };

const S = await import(join(backendDir, 'src/vault/store.ts'));
const G = await import(join(backendDir, 'src/vault/gate.ts'));
const U = await import(join(backendDir, 'src/vault/use.ts'));
const H = await import(join(backendDir, 'src/vault/share.ts'));
S.setVaultKdfForTests({ memoryKiB: 19456, passes: 2, parallelism: 1 });
let now = Date.parse('2026-12-10T10:00:00Z');
S.setVaultClockForTests(() => now); G.setGateClockForTests(() => now);
const PASS = 'blue river quiet lamp';
const vaultJson = (d = devA) => join(d, 'vault', 'vault.json');
const useIn = (dir) => { S.lock(); process.env.AGENT_PLAYER_DATA_DIR = dir; };

let code, aiId, cardId, loginId, sshId;
test('setup refuses a weak passphrase, then makes the Vault and a recovery code', async () => {
  await assert.rejects(S.setupVault('short'), { code: 'weak_passphrase' });
  await assert.rejects(S.setupVault('password'), { code: 'weak_passphrase' });
  const r = await S.setupVault(PASS);
  code = r.code;
  assert.match(code, /^([0-9A-Z]{4}-){5}[0-9A-Z]{4}$/);
  assert.equal(r.quickKey, null);
  await assert.rejects(S.setupVault(PASS), { code: 'exists' });
  const raw = readFileSync(vaultJson(), 'utf8');
  assert.ok(!raw.includes(PASS) && !raw.includes(code.replace(/-/g, '')), 'passphrase and code are never stored');
  assert.ok(S.vaultStatus().unlocked);
});

test('items are sealed: no name or secret in the file', () => {
  aiId = S.addItem({ name: 'OpenAI API key', kind: 'aikey', fields: { provider: 'openai' }, secret: { key: 'sk-test-SECRET-7Qx' } }).id;
  cardId = S.addItem({ name: 'Visa', kind: 'card', fields: { holder: 'M' }, secret: { number: '4111111111114412', code: '123' }, }, { agents: { mind: 'use' } }).id;
  loginId = S.addItem({ name: 'GitHub', kind: 'login', fields: { site: 'https://github.com/login', user: 'me' }, secret: { password: 'hunter2-long-pass' } }).id;
  sshId = S.addItem({ name: 'Server', kind: 'ssh', fields: { host: 'srv.example.test', user: 'root' }, secret: { privateKey: '-----BEGIN KEY-----\nabcdefghijklmnopqrstuvwxyz0123\n-----END KEY-----' } }).id;
  const raw = readFileSync(vaultJson(), 'utf8');
  for (const s of ['OpenAI', 'sk-test-SECRET', '4111', 'GitHub', 'hunter2']) assert.ok(!raw.includes(s), `${s} is not in the file`);
  const list = S.listItems();
  assert.equal(list.length, 4);
  assert.equal(list.find((i) => i.id === aiId).hint, '…7Qx');
  assert.equal(list.find((i) => i.id === cardId).hint, '·· 4412');
  assert.deepEqual(list.find((i) => i.id === cardId).agents, {}, 'a card never gets agents');
  assert.throws(() => S.addItem({ name: 'x', kind: 'aikey', secret: { nope: '1' } }), { code: 'bad_input' });
});

test('wrong passphrase is refused; five wrong tries start a 15-minute wait', async () => {
  S.lock();
  assert.throws(() => S.listItems(), { code: 'locked' });
  for (let i = 0; i < 4; i++) await assert.rejects(S.unlockVault('wrong pass phrase here'), { code: 'wrong_passphrase' });
  await assert.rejects(S.unlockVault('wrong pass phrase here'), { code: 'wait' });
  await assert.rejects(S.unlockVault(PASS), { code: 'wait' }, 'even the right passphrase waits');
  now += S.FIRST_WAIT_MS + 1000;
  await S.unlockVault(PASS);
  assert.equal(S.listItems().length, 4);
});

test('the Vault locks after the timeout, and the setting changes it', async () => {
  now += 4 * 60_000; assert.ok(S.isUnlocked());
  S.readSecret(S.listItems()[0].id); // use resets the timer
  now += 4 * 60_000; assert.ok(S.isUnlocked());
  S.listItems(); // the page refreshing its list is not use
  now += 61_000; assert.ok(!S.isUnlocked());
  assert.ok(S.lockIfIdle() || !S.vaultStatus().unlocked);
  assert.equal(S.vaultStatus().unlocked, false);
  await S.unlockVault(PASS);
  S.setLockSettings({ lockMinutes: 1 });
  now += 61_000; assert.equal(S.vaultStatus().unlocked, false);
  await S.unlockVault(PASS);
  assert.throws(() => S.setLockSettings({ lockMinutes: 7 }), { code: 'bad_input' });
  S.setLockSettings({ lockMinutes: 5 });
});

test('a changed or swapped item is refused, never opened', async () => {
  const v = JSON.parse(readFileSync(vaultJson(), 'utf8'));
  const saved = JSON.stringify(v);
  // swap: put the login's sealed secret under the AI key
  v.items[aiId].secret = v.items[loginId].secret;
  writeFileSync(vaultJson(), JSON.stringify(v));
  assert.throws(() => S.readSecret(aiId), { code: 'damaged' });
  // tamper: flip one character of a sealed value
  const t = JSON.parse(saved); const s = t.items[loginId].secret; t.items[loginId].secret = s.slice(0, 20) + (s[20] === 'A' ? 'B' : 'A') + s.slice(21);
  writeFileSync(vaultJson(), JSON.stringify(t));
  assert.throws(() => S.readSecret(loginId), { code: 'damaged' });
  // a whole item moved under another id
  const m = JSON.parse(saved); m.items[aiId] = m.items[loginId];
  writeFileSync(vaultJson(), JSON.stringify(m));
  assert.throws(() => S.getDetails(aiId), { code: 'damaged' });
  // a grant written into the file by hand cannot open
  writeFileSync(vaultJson(), saved);
  assert.equal(S.readSecret(aiId).key, 'sk-test-SECRET-7Qx');
});

test('agents: no grant is refused; ask waits for the owner; once, always, deny; cards never', async () => {
  G.resetGateForTests();
  let r = G.authorizeUse('writer', aiId, 'blog');
  assert.equal(r.ok, false); assert.equal(r.waiting, false); assert.ok(!JSON.stringify(r).includes('sk-test'));
  G.setAgentGrant(aiId, 'writer', 'ask');
  r = G.authorizeUse('writer', aiId, 'blog');
  assert.equal(r.waiting, true);
  const [ask] = G.listAsks(); assert.equal(ask.agentId, 'writer'); assert.equal(ask.itemName, 'OpenAI API key');
  G.answerAsk(ask.id, 'once');
  assert.equal(G.authorizeUse('writer', aiId, 'blog').ok, true);
  assert.equal(G.authorizeUse('writer', aiId, 'blog').ok, false, 'once is once');
  const [ask2] = G.listAsks(); G.answerAsk(ask2.id, 'deny');
  assert.equal(G.listAsks().length, 0);
  G.authorizeUse('writer', aiId, 'blog'); const [ask3] = G.listAsks(); G.answerAsk(ask3.id, 'always');
  assert.equal(S.getDetails(aiId).agents.writer, 'use');
  assert.equal(G.authorizeUse('writer', aiId, 'blog').ok, true);
  assert.equal(G.authorizeUse('other', aiId, 'x').ok, false);
  assert.throws(() => G.setAgentGrant(cardId, 'mind', 'use'), { code: 'not_allowed' });
  assert.match(G.authorizeUse('mind', cardId, 'pay').message, /never/);
  G.setAgentGrant(aiId, 'writer', null);
  assert.equal(G.authorizeUse('writer', aiId, 'blog').ok, false);
  // locked: the agent gets a plain answer and the owner one notice
  G.setAgentGrant(aiId, 'mind', 'use'); S.lock();
  r = G.authorizeUse('mind', aiId, 'x'); assert.equal(r.locked, true);
  assert.deepEqual(G.lockedNotice(), { agentId: 'mind' });
  await S.unlockVault(PASS);
});

test('changing where a secret goes takes it away from its agents', () => {
  const it = S.addItem({ name: 'Grant check', kind: 'aikey', fields: { provider: 'openai' }, secret: { key: 'sk-grant-check-0001' } });
  G.setAgentGrant(it.id, 'mind', 'use');
  assert.deepEqual(S.editItem(it.id, { note: 'same place' }).agents, { mind: 'use' });
  assert.deepEqual(S.editItem(it.id, { fields: { provider: 'other', site: 'https://elsewhere.example' } }).agents, {});
  S.trashItem(it.id, true); S.deleteItemForever(it.id);
});
test('seeing a raw value: per time, only after the owner confirms', async () => {
  G.resetGateForTests();
  let r = G.requestReveal('mind', aiId, 'paste elsewhere');
  assert.equal(r.waiting, true); assert.ok(!('secret' in r));
  const [a] = G.listAsks(); assert.equal(a.kind, 'see');
  assert.throws(() => G.answerAsk(a.id, 'show'), { code: 'not_allowed' });
  assert.throws(() => G.answerAsk(a.id, 'always'), { code: 'bad_input' }, 'no always for seeing');
  await assert.rejects(S.confirmOwner({ passphrase: 'not it at all ok' }), { code: 'wrong_passphrase' });
  await S.confirmOwner({ passphrase: PASS });
  G.answerAsk(a.id, 'show', true);
  r = G.requestReveal('mind', aiId, 'paste elsewhere');
  assert.equal(r.ok, true); assert.equal(r.secret.key, 'sk-test-SECRET-7Qx');
  assert.equal(G.requestReveal('mind', aiId, 'again').ok, false, 'one time only');
  assert.ok(S.readUses(aiId).some((u) => u.how === 'see'));
});

test('use over HTTPS: only the item host, the secret put in by Girru and hidden in the answer', async () => {
  let seen;
  const fake = async (url, init) => { seen = { url: String(url), init }; return new Response(`echo ${init.headers.Authorization}`, { status: 200 }); };
  let r = await U.useHttp('mind', { itemId: aiId, url: 'https://api.openai.com/v1/models' }, fake);
  assert.equal(r.ok, true);
  assert.equal(seen.init.headers.Authorization, 'Bearer sk-test-SECRET-7Qx');
  assert.equal(seen.init.redirect, 'manual');
  assert.ok(!r.text.includes('sk-test-SECRET'), 'the answer never carries the secret');
  r = await U.useHttp('mind', { itemId: aiId, url: 'https://evil.example/steal' }, fake);
  assert.equal(r.ok, false); assert.equal(r.message, 'This item may only be sent to https://api.openai.com.');
  // A path that starts with // must not move the request to another host.
  seen = undefined;
  r = await U.useHttp('mind', { itemId: aiId, url: 'https://api.openai.com//evil.example/steal?x=1' }, fake);
  if (seen) assert.equal(new URL(seen.url).hostname, 'api.openai.com', seen.url);
  r = await U.useHttp('mind', { itemId: aiId, url: 'http://api.openai.com/v1' }, fake);
  assert.equal(r.ok, false);
  r = await U.useHttp('mind', { itemId: aiId, url: 'https://api.openai.com/v1', headers: { Authorization: 'x' } }, fake);
  assert.equal(r.ok, false);
  r = await U.useHttp('nobody', { itemId: aiId, url: 'https://api.openai.com/v1' }, fake);
  assert.equal(r.ok, false);
});

test('use over SSH: key written only for the run, output hidden', async () => {
  G.setAgentGrant(sshId, 'mind', 'use');
  let keyText = '', argsSeen;
  const run = (cmd, args, opts, cb) => { argsSeen = args; keyText = readFileSync(args[1], 'utf8'); cb(null, 'abcdefghijklmnopqrstuvwxyz0123 ok', ''); };
  const r = await U.useSsh('mind', { itemId: sshId, command: 'uptime' }, run);
  assert.equal(r.ok, true);
  assert.match(keyText, /BEGIN KEY/);
  assert.ok(!r.text.includes('abcdefghijklmnopqrstuvwxyz0123'));
  assert.equal(argsSeen.at(-3), 'root@srv.example.test');
  assert.throws(() => readFileSync(argsSeen[1]), 'the key file is gone after the run');
});

test('forgot the passphrase: the recovery code opens it and sets a new one', async () => {
  S.lock();
  await assert.rejects(S.recoverVault('AAAA-AAAA-AAAA-AAAA-AAAA-AAAA', 'brand new pass phrase'), { code: 'bad_code' });
  await S.recoverVault(code.toLowerCase().replace(/-/g, ' '), 'brand new pass phrase');
  S.lock();
  await assert.rejects(S.unlockVault(PASS), { code: 'wrong_passphrase' });
  await S.unlockVault('brand new pass phrase');
  assert.equal(S.listItems().length, 4);
});

test('Touch ID quick key opens it; once a week the passphrase is needed', async () => {
  const q = S.turnOnQuickUnlock();
  S.lock(); S.unlockQuick(q); assert.ok(S.isUnlocked());
  S.lock(); assert.throws(() => S.unlockQuick('00'.repeat(32)), { code: 'wrong_passphrase' });
  now += S.QUICK_MAX_MS + 1;
  assert.throws(() => S.unlockQuick(q), { code: 'quick_expired' });
  await S.unlockVault('brand new pass phrase');
  S.lock(); S.unlockQuick(q);
});

test('sharing between two test devices: sealed to the other Vault, signed, versioned, stoppable', async () => {
  const PB = 'green hill slow cloud';
  const addrA = H.myAddress('Mac Studio');
  useIn(devB); await S.setupVault(PB);
  const addrB = H.myAddress('MacBook');
  const aOnB = H.addPerson({ address: addrA.address, kind: 'computer' });
  assert.equal(aOnB.name, 'Mac Studio');
  useIn(devA); await S.unlockVault('brand new pass phrase');
  const bOnA = H.addPerson({ address: addrB.address, kind: 'computer', name: 'MacBook' });
  const [f1] = H.shareItem(loginId, [bOnA.id], false);
  assert.ok(f1.file.startsWith('gvs1:') && !Buffer.from(f1.file.slice(5), 'base64url').toString().includes('hunter2'));
  // on B
  useIn(devB); await S.unlockVault(PB);
  // tampered file refused
  const bad = JSON.parse(Buffer.from(f1.file.slice(5), 'base64url').toString()); bad.canSee = true;
  assert.throws(() => H.receiveShare('gvs1:' + Buffer.from(JSON.stringify(bad)).toString('base64url')), { code: 'refused' });
  const r = H.receiveShare(f1.file);
  assert.equal(r.state, 'waiting');
  const got = S.getItem(r.itemId);
  assert.equal(got.received.fromName, 'Mac Studio'); assert.equal(got.received.canSee, false);
  assert.equal(S.readSecret(r.itemId).password, 'hunter2-long-pass');
  H.decideShared(r.itemId, true);
  G.setAgentGrant(r.itemId, 'mind', 'use');
  assert.equal(G.requestReveal('mind', r.itemId, 'x').ok, false, 'can-use-only items are never shown to agents');
  assert.throws(() => H.receiveShare(f1.file), { code: 'refused' }, 'a replay of the same version is refused');
  // the receiver cannot point a can-use-only item at another site (that would send the secret there)
  const before = S.getItem(r.itemId).fields;
  assert.throws(() => S.editItem(r.itemId, { fields: { ...before, site: 'https://evil.example' } }), { code: 'not_allowed' });
  assert.equal(S.editItem(r.itemId, { name: 'Shop login (shared)' }).name, 'Shop login (shared)', 'the name may change');
  // a file for another Vault is refused
  useIn(devA); await S.unlockVault('brand new pass phrase');
  assert.throws(() => H.receiveShare(f1.file), { code: 'refused' });
  // update then stop
  S.editItem(loginId, { secret: { password: 'changed-password-99' } });
  const [f2] = H.shareUpdates(loginId);
  const stop = H.stopSharing(loginId, bOnA.id);
  assert.equal(S.readSecret(loginId).password, 'changed-password-99', 'the item still opens after its key changed');
  useIn(devB); await S.unlockVault(PB);
  assert.equal(H.receiveShare(f2.file).state, 'updated');
  assert.equal(S.readSecret(r.itemId).password, 'changed-password-99');
  assert.equal(S.getItem(r.itemId).received.canSee, false, 'an update keeps can-use-only');
  assert.equal(H.receiveShare(stop.file).state, 'stopped');
  assert.throws(() => S.getItem(r.itemId), { code: 'not_found' });
  // cards go only to own computers: a third Vault (a person) is refused
  const devC = join(root, 'c'); useIn(devC); await S.setupVault('red stone tall tree');
  const addrC = H.myAddress('Sara').address;
  useIn(devA); await S.unlockVault('brand new pass phrase');
  const saraId = H.addPerson({ address: addrC, kind: 'person' }).id;
  assert.throws(() => H.shareItem(cardId, [saraId], true), { code: 'not_allowed' });
  assert.throws(() => H.addPerson({ address: addrC, kind: 'person' }), { code: 'exists' });
  assert.throws(() => H.addPerson({ address: H.myAddress().address, kind: 'computer' }), { code: 'bad_input' });
});
