// TEAM-ACCESS-01: the member's closed login on the owner's server. The scripts run for real in a throwaway folder
// with stub system tools (no user is made, SSH is not touched); nothing on this Mac changes.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, statSync, rmSync, existsSync, chmodSync, chownSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-team-srv-')));
after(() => rmSync(dir, { recursive: true, force: true }));
// macOS inherits the parent group even in a private temporary directory. A non-member
// cannot set setgid there, so give the fixture the test user's group before creating children.
if (process.platform === 'darwin') chownSync(dir, process.getuid(), process.getgid());
const S = await import('../src/services/online/team-server.ts');
const KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGirruTeamTestKeyOnlyForTheScriptAAAAAAAAAAAA sara';
function tools(name, sshdOk = true, userExists = false, home = join(dir, 'x')) {
  const bin = join(dir, 'bin-' + name), log = join(dir, name + '.log');
  mkdirSync(bin, { recursive: true });
  const stub = (n, body) => { writeFileSync(join(bin, n), `#!/bin/sh\necho "${n} $*" >> '${log}'\n${body}\n`); chmodSync(join(bin, n), 0o755); };
  stub('getent', `case "$1" in group) exit 0;; passwd) echo "$2:x:1:1::${home}:/bin/sh";; esac`);
  stub('id', userExists ? 'echo girru-online gpx' : 'case "$1" in -u) exit 1;; *) echo girru-online;; esac');
  for (const n of ['groupadd', 'useradd', 'usermod', 'userdel', 'chown', 'systemctl', 'pkill']) stub(n, 'exit 0');
  stub('sshd', sshdOk ? 'exit 0' : 'exit 1');
  return { run: (script) => spawnSync('/bin/sh', ['-s'], { input: script, env: { PATH: `${bin}:/usr/bin:/bin` }, encoding: 'utf8' }), log: () => existsSync(log) ? readFileSync(log, 'utf8') : '' };
}
function server(name) {
  const D = join(dir, name, 'girru-online'), etc = join(dir, name, 'etc');
  mkdirSync(D, { recursive: true }); chmodSync(D, 0o755); mkdirSync(join(etc, 'sshd_config.d'), { recursive: true });
  writeFileSync(join(etc, 'sshd_config'), `Include ${etc}/sshd_config.d/*.conf\nPasswordAuthentication no\n`);
  return { D, opts: { rootUid: process.getuid(), sshdConfig: join(etc, 'sshd_config'), dropIn: join(etc, 'sshd_config.d', 'girru-team.conf') } };
}

test('bad values never reach a script', () => {
  assert.throws(() => S.teamSetupScript('/srv/other'), /team_server_bad_input/);
  assert.throws(() => S.memberLoginScript('/srv/girru-online', 'root', KEY, {}), /team_server_bad_input/);
  assert.throws(() => S.memberLoginScript('/srv/girru-online', 'gtsara01', "ssh-ed25519 AAAA' ; id ; '", {}), /team_server_bad_input/);
  assert.throws(() => S.memberLoginScript('/srv/girru-online', 'gtsara01', KEY, { "p1'; rm -rf /": 'write' }), /team_server_bad_input/);
  assert.match(S.projectGroup('p1'), /^gp[0-9a-f]{12}$/);
});

test('set up: folders closed to listing, owner-only keys folder, SSH file checked, members locked in the folder', () => {
  const { D, opts } = server('a'), t = tools('a');
  const r = t.run(S.teamSetupScript(D, opts));
  assert.match(r.stdout, /GIRRU_OK/, r.stderr + r.stdout);
  for (const sub of ['team', 'team/p', 'team/m']) assert.equal(statSync(join(D, sub)).mode & 0o777, 0o711, sub);
  assert.equal(statSync(join(D, 'team/o')).mode & 0o777, 0o700);
  const conf = readFileSync(opts.dropIn, 'utf8');
  assert.match(conf, new RegExp(`ChrootDirectory ${D}\\n`)); assert.match(conf, /ForceCommand internal-sftp -u 0027/); assert.match(conf, /\nMatch all\n$/);
  assert.match(t.log(), /sshd -t/); assert.match(t.log(), /systemctl reload/);
});

test('a failing SSH check puts the setting back and stops; no Include stops before anything changes', () => {
  const { D, opts } = server('b');
  writeFileSync(opts.dropIn, 'old\n');
  const r = tools('b', false).run(S.teamSetupScript(D, opts));
  assert.match(r.stdout, /GIRRU_TEAM_SSHD_CHECK/); assert.equal(readFileSync(opts.dropIn, 'utf8'), 'old\n');
  const c = server('c'); writeFileSync(c.opts.sshdConfig, 'PasswordAuthentication no\n');
  const t = tools('c'); assert.match(t.run(S.teamSetupScript(c.D, c.opts)).stdout, /GIRRU_TEAM_NO_INCLUDE/);
  assert.ok(!existsSync(join(c.D, 'team')) && !t.log().includes('groupadd'));
});

test('a member login: own key, project folders by group, a write folder only with Read and write; removal closes it', () => {
  const { D, opts } = server('d'), t = tools('d');
  assert.match(t.run(S.teamSetupScript(D, opts)).stdout, /GIRRU_OK/);
  const r = t.run(S.memberLoginScript(D, 'gtsara01', KEY, { p1: 'write', p2: 'read' }));
  assert.match(r.stdout, /GIRRU_OK/, r.stderr + r.stdout);
  const H = join(D, 'team/m/gtsara01');
  assert.match(readFileSync(join(H, '.ssh/authorized_keys'), 'utf8'), /^restrict ssh-ed25519 /);
  assert.equal(statSync(H).mode & 0o777, 0o750); assert.equal(statSync(join(H, 'pkg')).mode & 0o7777, 0o2750);
  for (const p of ['p1', 'p2']) assert.equal(statSync(join(D, 'team/p', p)).mode & 0o7777, 0o2750);
  const calls = t.log();
  assert.match(calls, new RegExp(`chown -h gtsara01:${S.projectGroup('p1')} ${D}/team/p/p1/gtsara01`), 'writes in p1');
  assert.ok(!existsSync(join(D, 'team/p/p2/gtsara01')), 'no folder of hers in a Read project');
  assert.ok(!/chown -hR|chmod -R/.test(calls), 'root never walks a member folder');
  assert.match(calls, new RegExp(`usermod -G girru-team,${S.projectGroup('p1')},${S.projectGroup('p2')} gtsara01`));
  assert.match(calls, /useradd --system --home-dir \S+gtsara01 --no-create-home --shell \/usr\/sbin\/nologin gtsara01/);
  assert.match(tools('d1', true, true).run(S.removeMemberScript(D, 'gtsara01')).stdout, /GIRRU_USER_ELSEWHERE/, 'a user living elsewhere is never removed');
  assert.ok(existsSync(H));
  const t2 = tools('d2', true, true, H), gone = t2.run(S.removeMemberScript(D, 'gtsara01'));
  assert.match(gone.stdout, /GIRRU_OK/, gone.stderr);
  assert.match(t2.log(), /userdel gtsara01/); assert.ok(!/chown -hR/.test(t2.log()));
  assert.ok(!existsSync(H), 'her login folder is gone'); assert.ok(!existsSync(join(D, 'team/p/p1/gtsara01')), 'her folder left the project'); assert.equal(readdirSync(join(D, 'team/x')).filter(n => n.startsWith('gtsara01.p1.')).length, 1, 'kept aside, root only');
});
