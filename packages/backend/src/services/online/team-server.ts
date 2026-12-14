/**
 * TEAM-ACCESS-01: a closed login on the owner's server for each team member.
 *
 * Unlike Girru's own user (server-user.ts), a member must not read anything else on the owner's server, so a member
 * login is locked into the online folder (an SSH "chroot" for the group girru-team, file moving only):
 *
 *   online folder (root, 755)       ← the member's whole world; changes/ and full/ stay girru-online's (700)
 *   team/            root 711        ← nobody lists it
 *   team/o/          girru-online 700: the project keys, owner only
 *   team/p/          root 711        ← nobody lists the projects
 *   team/p/<p>/      girru-online : group of <p>, 2750 → only people given <p> open it; only the owner's login adds
 *   team/p/<p>/<login>/  <login> : group of <p>, 2750 → the member writes only here, only with Read and write
 *   team/m/<login>/  root : <login>, 750, with .ssh (root) and pkg/ (girru-online : <login>, 2750)
 *
 * The SSH setting is one file, /etc/ssh/sshd_config.d/girru-team.conf, checked with `sshd -t` before SSH reloads; if
 * the check fails the file is removed again and no member login is made. Values in the scripts are checked against
 * strict patterns and the scripts go in on stdin.
 */
import { createHash } from 'node:crypto';
import type { SftpSession } from '../net/sftp-client.js';
import { GIRRU_USER, type ServerPower } from './server-user.js';
import type { Level } from './team-access.js';
import { validLogin } from './team-access.js';
import { validProject } from './team-streams.js';

export const TEAM_GROUP = 'girru-team';
export const SSHD_FILE = '/etc/ssh/sshd_config.d/girru-team.conf';
const FOLDER_RE = /^\/(?:[A-Za-z0-9._-]+\/)*girru-online$/;
const PUBKEY_RE = /^ssh-ed25519 [A-Za-z0-9+/]+=*(?: [A-Za-z0-9._@-]+)?$/;

export class TeamServerError extends Error {
  constructor(public code: 'no_commands' | 'not_allowed' | 'bad_input' | 'no_include' | 'sshd_check' | 'no_user_tool' | 'user_elsewhere' | 'failed', detail = '') { super(`team_server_${code}${detail ? ': ' + detail.slice(0, 160) : ''}`); }
}
/** The server group of one project (a short, safe name made from its id). */
export const projectGroup = (project: string) => 'gp' + createHash('sha256').update('girru-team-group:' + project).digest('hex').slice(0, 12);

function checkFolder(folder: string) {
  if (!FOLDER_RE.test(folder) || folder.split('/').includes('..') || /^\/(?:etc|bin|sbin|usr|lib|lib64|boot|dev|proc|sys|root|var\/lib)(?:\/|$)/.test(folder)) throw new TeamServerError('bad_input', 'folder');
}

/** Once per server: the group, the folders and the SSH setting that locks member logins into the online folder. */
export function teamSetupScript(folder: string, opts: { rootUid?: number; sshdConfig?: string; dropIn?: string } = {}): string {
  checkFolder(folder);
  const rootUid = opts.rootUid ?? 0, conf = opts.sshdConfig ?? '/etc/ssh/sshd_config', drop = opts.dropIn ?? SSHD_FILE;
  const PATH_RE = /^\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/;
  if (!Number.isSafeInteger(rootUid) || rootUid < 0 || !PATH_RE.test(conf) || !PATH_RE.test(drop) || conf.includes('..') || drop.includes('..')) throw new TeamServerError('bad_input', 'setup');
  return `set -eu
umask 022
D='${folder}'
G='${TEAM_GROUP}'
O='${GIRRU_USER}'
F='${drop}'
C='${conf}'
R='${rootUid}'
[ -d "$D" ] && [ ! -L "$D" ] || { echo GIRRU_TEAM_NO_FOLDER; exit 3; }
[ -n "$(find "$D" -maxdepth 0 \\( -user 0 -o -user "$R" \\) ! -perm -0022 2>/dev/null)" ] || { echo GIRRU_TEAM_UNSAFE; exit 6; }
grep -Eqs "^[[:space:]]*Include[[:space:]]+$(dirname "$F")/" "$C" || { echo GIRRU_TEAM_NO_INCLUDE; exit 7; }
getent group "$G" >/dev/null 2>&1 || groupadd --system "$G" 2>/dev/null || addgroup -S "$G" || { echo GIRRU_NO_USERADD; exit 4; }
for sub in team team/p team/m team/x; do [ -L "$D/$sub" ] && { echo GIRRU_TEAM_UNSAFE; exit 6; }; mkdir -p "$D/$sub"; chown -h 0:0 "$D/$sub"; chmod 711 "$D/$sub"; done
chmod 700 "$D/team/x"
[ -L "$D/team/o" ] && { echo GIRRU_TEAM_UNSAFE; exit 6; }
[ -d "$D/team/o" ] || { mkdir "$D/team/o"; chown -h "$O" "$D/team/o"; }
chmod 700 "$D/team/o"
T=$(mktemp "$F.XXXXXX")
cat > "$T" <<GIRRU_EOF
# Girru team members: file moving only, locked into the online folder. Made by Girru; removed with the team.
Match Group $G
    ChrootDirectory $D
    ForceCommand internal-sftp -u 0027 -d /team/m/%u
    AllowTcpForwarding no
    AllowAgentForwarding no
    X11Forwarding no
    PermitTunnel no
    PermitTTY no
Match all
GIRRU_EOF
chmod 644 "$T"
OLD=''
[ -f "$F" ] && { OLD=$(mktemp); cp -p "$F" "$OLD"; }
mv -f "$T" "$F"
if ! sshd -t >/dev/null 2>&1 && ! /usr/sbin/sshd -t >/dev/null 2>&1; then
  if [ -n "$OLD" ]; then mv -f "$OLD" "$F"; else rm -f "$F"; fi
  echo GIRRU_TEAM_SSHD_CHECK; exit 8
fi
[ -n "$OLD" ] && rm -f "$OLD"
systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || service ssh reload 2>/dev/null || service sshd reload 2>/dev/null || { [ -f /run/sshd.pid ] && kill -HUP "$(cat /run/sshd.pid)"; } || true
echo GIRRU_OK
`;
}

/** Make or update one member's login: their key, the groups of their projects, and their write folders. */
/** `publicKey` null: keep the login's key (only the projects change). */
export function memberLoginScript(folder: string, login: string, publicKey: string | null, projects: Record<string, Level>): string {
  checkFolder(folder);
  if (!validLogin(login)) throw new TeamServerError('bad_input', 'login');
  if (publicKey !== null && !PUBKEY_RE.test(publicKey)) throw new TeamServerError('bad_input', 'key');
  const rows = Object.entries(projects);
  if (rows.some(([p, l]) => !validProject(p) || (l !== 'read' && l !== 'write'))) throw new TeamServerError('bad_input', 'projects');
  const groups = [TEAM_GROUP, ...rows.map(([p]) => projectGroup(p))].join(',');
  const perProject = rows.map(([p, l]) => `project '${p}' '${projectGroup(p)}' '${l}'`).join('\n');
  return `set -eu
umask 022
D='${folder}'
U='${login}'
K='${publicKey ?? ''}'
O='${GIRRU_USER}'
H="$D/team/m/$U"
getent group '${TEAM_GROUP}' >/dev/null 2>&1 || { echo GIRRU_TEAM_NOT_SET_UP; exit 3; }
if id -u "$U" >/dev/null 2>&1; then
  [ "$(getent passwd "$U" | cut -d: -f6)" = "$H" ] || { echo GIRRU_USER_ELSEWHERE; exit 5; }
else
  useradd --system --home-dir "$H" --no-create-home --shell /usr/sbin/nologin "$U" 2>/dev/null || adduser -S -D -H -h "$H" -s /sbin/nologin "$U" || { echo GIRRU_NO_USERADD; exit 4; }
fi
for x in "$H" "$H/.ssh" "$H/pkg"; do [ -L "$x" ] && { echo GIRRU_TEAM_UNSAFE; exit 6; }; done
mkdir -p "$H/.ssh" "$H/pkg"
chown -h "0:$U" "$H"; chmod 750 "$H"
chown -h 0:0 "$H/.ssh"; chmod 755 "$H/.ssh"
if [ -n "$K" ]; then T=$(mktemp "$H/.ssh/.girru.XXXXXX"); printf 'restrict %s\\n' "$K" > "$T"; chmod 644 "$T"; mv -f "$T" "$H/.ssh/authorized_keys"; else [ -f "$H/.ssh/authorized_keys" ] || { echo GIRRU_TEAM_NO_KEY; exit 9; }; fi
chown -h "$O:$U" "$H/pkg"; chmod 2750 "$H/pkg"
# Closed for writing: the member's folder is moved, whole, into team/x (root only). Root never changes owners or
# permissions inside a folder a member controlled (a planted hard link would hand them a system file). What they wrote
# was already read by everyone, and later members get it through the project copy.
close_tree() {
  [ -d "$1" ] && [ ! -L "$1" ] || return 0
  mkdir -p "$D/team/x"; chmod 700 "$D/team/x"
  mv -- "$1" "$D/team/x/$U.$2.$(date +%s).$$"
}
project() {
  P="$D/team/p/$1"
  getent group "$2" >/dev/null 2>&1 || groupadd --system "$2" 2>/dev/null || addgroup -S "$2"
  id -nG "$O" | tr ' ' '\\n' | grep -qx "$2" || usermod -aG "$2" "$O" 2>/dev/null || addgroup "$O" "$2"
  [ -L "$P" ] && { echo GIRRU_TEAM_UNSAFE; exit 6; }
  [ -d "$P" ] || mkdir "$P"
  chown -h "$O:$2" "$P"; chmod 2750 "$P"
  W="$P/$U"
  [ -L "$W" ] && { echo GIRRU_TEAM_UNSAFE; exit 6; }
  # Read and write: a folder of the member's own; Read: no folder of theirs in the project.
  if [ "$3" = write ]; then [ -d "$W" ] || { mkdir "$W"; chown -h "$U:$2" "$W"; chmod 2750 "$W"; }; else close_tree "$W" "$2"; fi
}
${perProject}
usermod -G '${groups}' "$U" 2>/dev/null || { echo GIRRU_NO_USERADD; exit 4; }
echo GIRRU_OK
`;
}

/** Remove a member: the login goes (the main lock), their write folders are closed; what they wrote stays. */
export function removeMemberScript(folder: string, login: string): string {
  checkFolder(folder);
  if (!validLogin(login)) throw new TeamServerError('bad_input', 'login');
  return `set -eu
D='${folder}'
U='${login}'
H="$D/team/m/$U"
if id -u "$U" >/dev/null 2>&1; then
  [ "$(getent passwd "$U" | cut -d: -f6)" = "$H" ] || { echo GIRRU_USER_ELSEWHERE; exit 5; }
  pkill -KILL -u "$U" 2>/dev/null || true
  userdel "$U" 2>/dev/null || deluser "$U" 2>/dev/null || { echo GIRRU_NO_USERADD; exit 4; }
fi
mkdir -p "$D/team/x"; chmod 700 "$D/team/x"
for W in "$D"/team/p/*/"$U"; do
  [ -d "$W" ] && [ ! -L "$W" ] || continue
  mv -- "$W" "$D/team/x/$U.$(basename "$(dirname "$W")").$(date +%s).$$"
done
[ -d "$H" ] && [ ! -L "$H" ] && rm -rf -- "$H"
echo GIRRU_OK
`;
}

async function run(session: SftpSession, power: ServerPower, script: string): Promise<void> {
  if (!session.exec) throw new TeamServerError('no_commands');
  if (power === 'limited') throw new TeamServerError('not_allowed');
  const r = await session.exec(power === 'root' ? 'sh -s' : 'sudo -n sh -s', script);
  if (r.out.includes('GIRRU_OK') && r.code === 0) return;
  if (r.out.includes('GIRRU_TEAM_NO_INCLUDE')) throw new TeamServerError('no_include');
  if (r.out.includes('GIRRU_TEAM_SSHD_CHECK')) throw new TeamServerError('sshd_check');
  if (r.out.includes('GIRRU_NO_USERADD')) throw new TeamServerError('no_user_tool');
  if (r.out.includes('GIRRU_USER_ELSEWHERE')) throw new TeamServerError('user_elsewhere');
  throw new TeamServerError('failed', r.out.split('\n').find(l => l.startsWith('GIRRU_')) ?? r.err);
}
export const setUpTeamServer = (s: SftpSession, power: ServerPower, folder: string) => run(s, power, teamSetupScript(folder));
export const setMemberLogin = (s: SftpSession, power: ServerPower, folder: string, login: string, publicKey: string | null, projects: Record<string, Level>) => run(s, power, memberLoginScript(folder, login, publicKey, projects));
export const removeMemberLogin = (s: SftpSession, power: ServerPower, folder: string, login: string) => run(s, power, removeMemberScript(folder, login));
