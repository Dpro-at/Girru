// QSL-01 Q3: root secrets sealed with the keychain key (secrets.sealed). No real keychain: the key is a
// random test buffer, as the desktop app would hand it over IPC. Run: node --import tsx --test test/qsl-secrets-keychain.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fork } from 'node:child_process';

const backendDir = process.cwd();
const { bootstrapSecrets, SecretsBootstrapError, JOIN_CARRIED_SECRETS, JOIN_CARRIED_OPTIONAL, REQUIRED_SECRETS } = await import(path.join(backendDir, 'src/config/secrets-bootstrap.ts'));
const { CARRIED_SECRETS, CARRIED_OPTIONAL } = await import(path.join(backendDir, 'src/services/backups.ts'));

const quiet = () => {};
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ap-secrets-kc-'));
const run = (dataDir, irk, env = {}) => { bootstrapSecrets({ dataDir, irk, env, log: quiet }); return env; };
const allFiles = (dir) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile());
/** Every value must be absent from every file in the data folder, as text or raw bytes. */
function assertNoPlainSecrets(dir, env) {
  for (const f of allFiles(dir)) {
    const bytes = fs.readFileSync(f);
    for (const { name } of REQUIRED_SECRETS) {
      const v = env[name];
      assert.ok(!bytes.includes(Buffer.from(v)), `${name} found in ${path.basename(f)}`);
      if (/^[0-9a-f]+$/.test(v)) assert.ok(!bytes.includes(Buffer.from(v, 'hex')), `${name} bytes found in ${path.basename(f)}`);
    }
  }
}
const err = (re) => (e) => e instanceof SecretsBootstrapError && re.test(e.message);

test('fresh profile with a keychain key: sealed file only, no plain value on disk, restart reads the same values', () => {
  const dir = fresh(), irk = crypto.randomBytes(32);
  const env = run(dir, irk);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['secrets.sealed']);
  assert.equal(fs.statSync(path.join(dir, 'secrets.sealed')).mode & 0o777, 0o600);
  assertNoPlainSecrets(dir, env);
  const again = run(dir, irk);
  for (const { name } of REQUIRED_SECRETS) assert.equal(again[name], env[name], name);
  assert.deepEqual(fs.readdirSync(dir), ['secrets.sealed'], 'a restart writes nothing new');
});

test('an existing plain secrets.env moves into the sealed file and is wiped; values are kept', () => {
  const dir = fresh(), irk = crypto.randomBytes(32);
  const plain = run(dir, null);
  assert.ok(fs.existsSync(path.join(dir, 'secrets.env')));
  const report = bootstrapSecrets({ dataDir: dir, irk, env: {}, log: quiet });
  assert.equal(report.custody, 'keychain');
  assert.deepEqual(fs.readdirSync(dir), ['secrets.sealed']);
  assertNoPlainSecrets(dir, plain);
  const after = run(dir, irk);
  for (const { name } of REQUIRED_SECRETS) assert.equal(after[name], plain[name], name);
});

test('another key, a changed file, or no keychain refuse to start (fail closed, nothing regenerated)', () => {
  const dir = fresh(), irk = crypto.randomBytes(32);
  run(dir, irk);
  const before = fs.readFileSync(path.join(dir, 'secrets.sealed'), 'utf8');
  assert.throws(() => run(dir, crypto.randomBytes(32)), err(/cannot be opened/));
  assert.throws(() => run(dir, null), err(/keychain/));
  const t = before.trim(); fs.writeFileSync(path.join(dir, 'secrets.sealed'), t.slice(0, -3) + (t.at(-3) === 'A' ? 'B' : 'A') + t.slice(-2));
  assert.throws(() => run(dir, irk), err(/cannot be opened/));
  fs.writeFileSync(path.join(dir, 'secrets.sealed'), before);
  assert.equal(fs.readFileSync(path.join(dir, 'secrets.sealed'), 'utf8'), before);
  assert.doesNotThrow(() => run(dir, irk));
});

test('a plain file left beside the sealed one: same values are removed, different values refuse and keep both', () => {
  const dir = fresh(), irk = crypto.randomBytes(32);
  const env = run(dir, irk);
  fs.writeFileSync(path.join(dir, 'secrets.env'), `JWT_SECRET=${env.JWT_SECRET}\n`, { mode: 0o600 });
  run(dir, irk);
  assert.ok(!fs.existsSync(path.join(dir, 'secrets.env')));
  fs.writeFileSync(path.join(dir, 'secrets.env'), `JWT_SECRET=${'a'.repeat(64)}\n`, { mode: 0o600 });
  assert.throws(() => run(dir, irk), err(/disagree on JWT_SECRET/));
  assert.ok(fs.existsSync(path.join(dir, 'secrets.env')), 'nothing is destroyed on a conflict');
});

test('keys carried by a backup join are sealed in; the carried file is wiped, the old sealed file kept', () => {
  const dir = fresh(), irk = crypto.randomBytes(32);
  const env = run(dir, irk);
  const carried = Object.fromEntries(JOIN_CARRIED_SECRETS.map((n) => [n, crypto.randomBytes(32).toString('hex')]));
  fs.writeFileSync(path.join(dir, 'secrets.carried.json'), JSON.stringify({ secrets: carried }), { mode: 0o600 });
  const after = run(dir, irk);
  for (const n of JOIN_CARRIED_SECRETS) assert.equal(after[n], carried[n]);
  assert.equal(after.JWT_SECRET, env.JWT_SECRET, 'the sign-in secret stays per computer');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['secrets.before-join.sealed', 'secrets.sealed']);
  assertNoPlainSecrets(dir, after);
});

test('values from the environment still win and are not written', () => {
  const dir = fresh(), irk = crypto.randomBytes(32), jwt = crypto.randomBytes(40).toString('hex');
  run(dir, irk, { JWT_SECRET: jwt });
  assert.ok(!fs.readFileSync(path.join(dir, 'secrets.sealed')).includes(Buffer.from(jwt)));
});

test('the join list matches backups.ts', () => { assert.deepEqual([...JOIN_CARRIED_SECRETS], [...CARRIED_SECRETS]); assert.deepEqual([...JOIN_CARRIED_OPTIONAL], [...CARRIED_OPTIONAL]); });

test('IPC: the backend asks once and takes a 32-byte key; without the desktop flag it never asks', async () => {
  const script = path.join(fresh(), 'child.mjs');
  fs.writeFileSync(script, `const { requestKeychainKey } = await import(${JSON.stringify(path.join(backendDir, 'src/config/secrets-keychain.ts'))});\nconst k = await requestKeychainKey();\nprocess.send({ type: 'result', hex: k ? k.toString('hex') : null });\n`);
  const ask = (env, answer) => new Promise((resolve, reject) => {
    const child = fork(script, [], { execArgv: ['--import', 'tsx'], env: { ...process.env, ...env }, cwd: backendDir });
    let asked = 0;
    child.on('message', (m) => {
      if (m.type === 'secrets-key-request') { asked++; child.send({ type: 'secrets-key-response', key: answer }); }
      if (m.type === 'result') { child.kill(); resolve({ asked, hex: m.hex }); }
    });
    child.on('error', reject);
  });
  const key = crypto.randomBytes(32);
  assert.deepEqual(await ask({ GIRRU_SECRETS_CUSTODY: 'desktop' }, key.toString('base64')), { asked: 1, hex: key.toString('hex') });
  assert.deepEqual(await ask({ GIRRU_SECRETS_CUSTODY: 'desktop' }, crypto.randomBytes(16).toString('base64')), { asked: 1, hex: null }, 'a wrong-size key is refused');
  assert.deepEqual(await ask({ GIRRU_SECRETS_CUSTODY: '' }, key.toString('base64')), { asked: 0, hex: null });
});
