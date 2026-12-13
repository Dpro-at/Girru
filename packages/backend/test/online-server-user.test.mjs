// REMOTE-DB-01, board DB2: Girru's own limited user on the owner's server.
// The script runs for real in a throwaway folder with stub system tools; the SSH
// session is a fake, so no socket is opened and nothing on this Mac changes.
// Run: node --import tsx --test test/online-server-user.test.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, statSync, rmSync, existsSync, chmodSync, symlinkSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const backendDir = process.cwd();
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-online-user-'))); // /var is a link on macOS; the script refuses linked folders
const data = join(dir, '.data');
mkdirSync(join(data, 'encryption'), { recursive: true });
process.env.HOME = dir;
process.env.AGENT_PLAYER_CONFIG_DIR = join(dir, 'cli-config');
process.env.AGENT_PLAYER_DATA_DIR = data;
process.env.DATABASE_PATH = join(data, 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex');
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.BACKUP_ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only (QSL-01 Q5)
process.env.MASTER_ENCRYPTION_KEY = randomBytes(32).toString('base64');
process.env.NODE_ENV = 'test';
const quiet = () => {}; console.log = quiet; console.info = quiet; console.warn = quiet;
after(() => rmSync(dir, { recursive: true, force: true }));

const U = await import(join(backendDir, 'src/services/online/server-user.ts'));
const KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGirruTestKeyOnlyForTheScriptAAAAAAAAAAAAAA girru-online';

test('the folder must be a full path named girru-online, outside system folders, with no tricks', () => {
  for (const bad of ['/', 'srv/girru-online', '/srv/other', '/etc/girru-online', '/root/girru-online', '/usr/girru-online', "/srv/x'; rm -rf /; '/girru-online", '/srv/../etc/girru-online', '/srv/a b/girru-online', '/srv/$(id)/girru-online'])
    assert.throws(() => U.makeUserScript(bad, KEY), /server_user_bad_folder/, bad);
  assert.throws(() => U.makeUserScript('/srv/girru-online', "ssh-ed25519 AAAA' ; id ; '"), /server_user_failed/);
  const s = U.makeUserScript('/srv/girru-online', KEY);
  assert.match(s, /restrict,command=/);
  assert.match(s, /D='\/srv\/girru-online'/);
});

test('the script makes a user that owns only the folder and can only move files', () => {
  const home = join(dir, 'srv', 'girru-online');
  const bin = join(dir, 'stub-bin');
  const log = join(dir, 'calls.log');
  mkdirSync(bin, { recursive: true });
  const stub = (name, body) => { writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> '${log}'\n${body}\n`); chmodSync(join(bin, name), 0o755); };
  stub('id', 'exit 1');              // the user is not there yet
  stub('useradd', 'exit 0');
  stub('chown', 'exit 0');
  stub('getent', 'exit 2');
  const script = U.makeUserScript(home, KEY, process.getuid());
  const r = spawnSync('/bin/sh', ['-s'], { input: script, env: { PATH: `${bin}:/usr/bin:/bin` }, encoding: 'utf8' });
  if (!existsSync('/usr/libexec/sftp-server') && !existsSync('/usr/lib/openssh/sftp-server') && !existsSync('/usr/libexec/openssh/sftp-server') && !existsSync('/usr/lib/ssh/sftp-server')) {
    assert.match(r.stdout, /GIRRU_NO_SFTP/); return;
  }
  assert.match(r.stdout, /GIRRU_OK/, r.stderr);
  const calls = readFileSync(log, 'utf8');
  assert.match(calls, new RegExp(`useradd --system --home-dir ${home} --shell /bin/sh girru-online`));
  assert.match(calls, new RegExp(`chown -h girru-online ${home}/changes`));
  assert.match(calls, new RegExp(`chown -h girru-online ${home}/full`));
  assert.ok(!calls.includes('chown -hR') && !calls.includes('chown -R'), 'root never changes owners through the user\'s files');
  assert.ok(!new RegExp(`chown [^\\n]*${home}(/\\.ssh)?\\n`).test(calls), 'the folder and its key stay root\'s');
  const keys = readFileSync(join(home, '.ssh', 'authorized_keys'), 'utf8');
  assert.match(keys, /^restrict,command="\/[^"]*sftp-server" ssh-ed25519 /);
  assert.equal(keys.trim().split('\n').length, 1, 'only Girru\'s new key');
  assert.equal(statSync(join(home, '.ssh', 'authorized_keys')).mode & 0o777, 0o644);
  assert.equal(statSync(join(home, '.ssh')).mode & 0o777, 0o755);
  assert.equal(statSync(home).mode & 0o777, 0o755);
  assert.equal(statSync(join(home, 'changes')).mode & 0o777, 0o700);
});

test('a user of that name living elsewhere is never taken over', () => {
  const home = join(dir, 'srv2', 'girru-online');
  const bin = join(dir, 'stub-bin2');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'id'), '#!/bin/sh\nexit 0\n'); chmodSync(join(bin, 'id'), 0o755);
  writeFileSync(join(bin, 'getent'), '#!/bin/sh\necho "girru-online:x:990:990::/home/someone:/bin/sh"\n'); chmodSync(join(bin, 'getent'), 0o755);
  const r = spawnSync('/bin/sh', ['-s'], { input: U.makeUserScript(home, KEY, process.getuid()), env: { PATH: `${bin}:/usr/bin:/bin` }, encoding: 'utf8' });
  if (r.stdout.includes('GIRRU_NO_SFTP')) return;
  assert.match(r.stdout, /GIRRU_USER_ELSEWHERE/);
  assert.equal(existsSync(join(home, '.ssh')), false);
});

test('a planted link or a folder others can change stops the script before anything is written', () => {
  const bin = join(dir, 'stub-bin3');
  mkdirSync(bin, { recursive: true });
  for (const [n, b] of [['id', 'exit 1'], ['useradd', 'exit 0'], ['chown', 'exit 0'], ['getent', 'exit 2']]) { writeFileSync(join(bin, n), `#!/bin/sh\n${b}\n`); chmodSync(join(bin, n), 0o755); }
  const run = (home) => spawnSync('/bin/sh', ['-s'], { input: U.makeUserScript(home, KEY, process.getuid()), env: { PATH: `${bin}:/usr/bin:/bin` }, encoding: 'utf8' }).stdout;
  // The home itself is a link to somewhere else.
  const target = join(dir, 'precious'); mkdirSync(join(target, '.ssh'), { recursive: true });
  writeFileSync(join(target, '.ssh', 'authorized_keys'), 'KEEP\n');
  mkdirSync(join(dir, 'l1'), { recursive: true });
  symlinkSync(target, join(dir, 'l1', 'girru-online'));
  const out1 = run(join(dir, 'l1', 'girru-online'));
  if (out1.includes('GIRRU_NO_SFTP')) return;
  assert.match(out1, /GIRRU_UNSAFE_FOLDER/);
  assert.equal(readFileSync(join(target, '.ssh', 'authorized_keys'), 'utf8'), 'KEEP\n');
  // authorized_keys is a link.
  const h2 = join(dir, 'l2', 'girru-online'); mkdirSync(join(h2, '.ssh'), { recursive: true });
  symlinkSync(join(target, '.ssh', 'authorized_keys'), join(h2, '.ssh', 'authorized_keys'));
  assert.match(run(h2), /GIRRU_OK/, 'the link is replaced, never written through');
  assert.equal(readFileSync(join(target, '.ssh', 'authorized_keys'), 'utf8'), 'KEEP\n');
  assert.match(readFileSync(join(h2, '.ssh', 'authorized_keys'), 'utf8'), /^restrict,/);
  // A data folder that is a link.
  const h3 = join(dir, 'l3', 'girru-online'); mkdirSync(h3, { recursive: true });
  symlinkSync(target, join(h3, 'changes'));
  assert.match(run(h3), /GIRRU_UNSAFE_FOLDER/);
  // A work folder that is already there but not the user's (the stub user owns nothing).
  const h4 = join(dir, 'l4', 'girru-online'); mkdirSync(join(h4, 'changes'), { recursive: true });
  assert.match(run(h4), /GIRRU_UNSAFE_FOLDER/);
  // A parent anyone can write in (no sticky bit).
  const open = join(dir, 'open'); mkdirSync(open); chmodSync(open, 0o777);
  assert.match(run(join(open, 'girru-online')), /GIRRU_UNSAFE_FOLDER/);
});

const fakeSession = (answers, seen = []) => ({
  mkdirp: async () => {}, put: async () => {}, get: async () => {}, list: async () => [], remove: async () => {}, close: async () => {},
  exec: async (cmd, input) => { seen.push({ cmd, input }); const a = answers(cmd, input); if (a instanceof Error) throw a; return a; },
});

test('how much the sign-in can do is asked, never assumed', async () => {
  assert.equal(await U.serverPower(fakeSession(() => ({ code: 0, out: '0\n', err: '' }))), 'root');
  assert.equal(await U.serverPower(fakeSession(() => ({ code: 0, out: '1000\nsudo-ok\n', err: '' }))), 'sudo');
  assert.equal(await U.serverPower(fakeSession(() => ({ code: 1, out: '1000\n', err: '' }))), 'limited');
  assert.equal(await U.serverPower(fakeSession(() => new Error('exec not allowed'))), 'limited', 'shared hosting that allows no commands');
  assert.equal(await U.serverPower({ close: async () => {} }), 'limited');
});

test('making the user: root runs the script directly, sudo through sudo, limited is refused', async () => {
  const seen = [];
  const made = await U.makeGirruUser(fakeSession(() => ({ code: 0, out: 'GIRRU_OK\n', err: '' }), seen), '/srv/girru-online', 'root');
  assert.equal(made.username, 'girru-online');
  assert.match(made.privateKey, /BEGIN OPENSSH PRIVATE KEY/);
  assert.match(made.publicKey, /^ssh-ed25519 /);
  assert.equal(seen[0].cmd, 'sh -s');
  assert.ok(seen[0].input.includes(made.publicKey), 'the new public key goes in on stdin');
  assert.ok(!seen[0].cmd.includes('ssh-ed25519'), 'nothing is put on the command line');
  const s2 = [];
  await U.makeGirruUser(fakeSession(() => ({ code: 0, out: 'GIRRU_OK\n', err: '' }), s2), '/srv/girru-online', 'sudo');
  assert.equal(s2[0].cmd, 'sudo -n sh -s');
  await assert.rejects(U.makeGirruUser(fakeSession(() => ({ code: 0, out: 'GIRRU_OK', err: '' })), '/srv/girru-online', 'limited'), /server_user_not_allowed/);
  await assert.rejects(U.makeGirruUser(fakeSession(() => ({ code: 3, out: 'GIRRU_NO_SFTP\n', err: '' })), '/srv/girru-online', 'root'), /server_user_no_sftp_program/);
  await assert.rejects(U.makeGirruUser(fakeSession(() => ({ code: 5, out: 'GIRRU_USER_ELSEWHERE\n', err: '' })), '/srv/girru-online', 'root'), /server_user_user_elsewhere/);
});

test('on a place: the user is made, the new key must sign in, and only the new key is kept', async () => {
  const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
  await getDatabase().initialize();
  const Dest = await import(join(backendDir, 'src/services/backup-destinations.ts'));
  const { getCredentialVault } = await import(join(backendDir, 'src/encryption/credential-vault.ts'));
  const signIns = [];
  let newKeyWorks = true;
  Dest.__setRemoteTransports({ sftp: { connect: async (o) => {
    signIns.push({ username: o.username, hasKey: !!o.privateKey, pinned: o.pinnedHostKey });
    if (o.username === 'girru-online' && !newKeyWorks) throw new Error('Permission denied (publickey)');
    return { hostKey: 'HOSTKEY', session: fakeSession(cmd => cmd.startsWith('id -u') ? { code: 0, out: '0\n', err: '' } : { code: 0, out: 'GIRRU_OK\n', err: '' }) };
  } } });
  const place = { id: '00000000-0000-4000-8000-000000000001', type: 'sftp', label: 'flowxtra', config: { host: 'vps.example.net', port: '2222', username: 'root', path: '/srv' }, credentialId: null, enabled: true, createdAt: new Date().toISOString() };
  const next = await Dest.makeGirruUserOn(place, 'owner-1');
  assert.equal(next.config.username, 'girru-online');
  assert.equal(next.config.path, '/srv');
  assert.equal(next.config.hostKeyHash, 'HOSTKEY', 'the server key seen first stays pinned');
  assert.ok(next.credentialId);
  const v = getCredentialVault(); if (!v.rows) await v.initialize();
  const kept = await v.retrieve(next.credentialId);
  assert.deepEqual(Object.keys(kept.data), ['privateKey']);
  assert.equal(place.config.username, 'root', 'a Backups place using the strong sign-in is left as it is');
  assert.equal(signIns.at(-1).username, 'girru-online');
  assert.equal(signIns.at(-1).pinned, 'HOSTKEY');

  newKeyWorks = false;
  await assert.rejects(Dest.makeGirruUserOn({ ...place, config: { ...place.config } }, 'owner-1'), /could not sign in|Permission denied/);
});
