/**
 * REMOTE-DB-01, board DB2 "Give Girru its own user": when the owner's server sign-in
 * can do everything (root, or sudo without a password), Girru offers to make the user
 * `girru-online` that can only move files in the online folder:
 *
 *   - its home is the online folder, which root owns; the user owns only changes/
 *     and full/ inside it, so it can never change its own key;
 *   - its only key is a new one Girru makes, with `restrict` and a forced SFTP
 *     command, so it can run no commands, open no shell and forward nothing;
 *   - nothing else on the server changes (no SSH settings, no restart).
 *
 * The user's home is always a folder named girru-online, so Girru never takes over
 * a folder that holds anything else.
 *
 * The values put into the script are checked against strict patterns and the script
 * goes in on stdin, so nothing the owner typed is ever read as a command.
 */
import type { SftpSession } from '../net/sftp-client.js';

export const GIRRU_USER = 'girru-online';
export type ServerPower = 'root' | 'sudo' | 'limited';

const FOLDER_RE = /^\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/;
const PUBKEY_RE = /^ssh-ed25519 [A-Za-z0-9+/]+=*(?: [A-Za-z0-9._@-]+)?$/;

export class ServerUserError extends Error {
  constructor(public code: 'no_commands' | 'not_allowed' | 'bad_folder' | 'no_sftp_program' | 'no_user_tool' | 'user_elsewhere' | 'unsafe_folder' | 'failed', detail = '') { super(`server_user_${code}${detail ? ': ' + detail.slice(0, 160) : ''}`); }
}

/** Can this sign-in do everything on the server? (Only asks; changes nothing.) */
export async function serverPower(session: SftpSession): Promise<ServerPower> {
  if (!session.exec) return 'limited';
  try {
    const r = await session.exec('id -u; sudo -n true >/dev/null 2>&1 && echo sudo-ok');
    if (r.code !== 0 && !r.out) return 'limited';
    const lines = r.out.split('\n').map(s => s.trim());
    if (lines[0] === '0') return 'root';
    return lines.includes('sudo-ok') ? 'sudo' : 'limited';
  } catch { return 'limited'; }
}

/** The script that makes the user. Exported for the test; values must already be checked. */
export function makeUserScript(folder: string, publicKey: string, rootUid = 0): string {
  if (!FOLDER_RE.test(folder) || folder.split('/').includes('..') || folder === '/' || !folder.endsWith('/' + GIRRU_USER) || /^\/(?:etc|bin|sbin|usr|lib|lib64|boot|dev|proc|sys|root|var\/lib)(?:\/|$)/.test(folder)) throw new ServerUserError('bad_folder');
  if (!PUBKEY_RE.test(publicKey)) throw new ServerUserError('failed', 'bad key');
  if (!Number.isSafeInteger(rootUid) || rootUid < 0) throw new ServerUserError('failed', 'bad uid');
  // Layout: the folder, .ssh and the key file belong to root and only root can write
  // them; the user owns just changes/ and full/. So the user can never change its own
  // key or plant a link where root writes, and root never writes where the user can.
  return `set -eu
umask 022
U='${GIRRU_USER}'
D='${folder}'
K='${publicKey}'
R='${rootUid}'
S=''
for p in /usr/lib/openssh/sftp-server /usr/libexec/openssh/sftp-server /usr/lib/ssh/sftp-server /usr/libexec/sftp-server /usr/lib/sftp-server; do
  if [ -x "$p" ]; then S="$p"; break; fi
done
[ -n "$S" ] || { echo GIRRU_NO_SFTP; exit 3; }
unsafe() { echo GIRRU_UNSAFE_FOLDER; exit 6; }
# A folder root writes in: not a link, owned by root, and nobody else may write in it
# (a shared folder like /tmp is fine only with the sticky bit).
safe_dir() {
  [ -L "$1" ] && return 1
  [ -e "$1" ] || return 0
  [ -d "$1" ] || return 1
  [ -n "$(find "$1" -maxdepth 0 \\( -user 0 -o -user "$R" \\) ! -perm -0020 ! -perm -0002 2>/dev/null)" ] && return 0
  [ -n "$(find "$1" -maxdepth 0 \\( -user 0 -o -user "$R" \\) -perm -1000 2>/dev/null)" ] && return 0
  return 1
}
p="$D"
while :; do safe_dir "$p" || unsafe; [ "$p" = "/" ] && break; p=$(dirname "$p"); done
if id -u "$U" >/dev/null 2>&1; then
  H=$(getent passwd "$U" 2>/dev/null | cut -d: -f6 || true)
  [ "$H" = "$D" ] || { echo GIRRU_USER_ELSEWHERE; exit 5; }
else
  if command -v useradd >/dev/null 2>&1; then useradd --system --home-dir "$D" --shell /bin/sh "$U"
  elif command -v adduser >/dev/null 2>&1; then adduser -S -D -H -h "$D" -s /bin/sh "$U"
  else echo GIRRU_NO_USERADD; exit 4; fi
fi
mkdir -p "$D"
safe_dir "$D" || unsafe
chmod 755 "$D"
mkdir -p "$D/.ssh"
safe_dir "$D/.ssh" || unsafe
chmod 755 "$D/.ssh"
T=$(mktemp "$D/.ssh/.girru.XXXXXX")
printf 'restrict,command="%s" %s\\n' "$S" "$K" > "$T"
chmod 644 "$T"
mv -f "$T" "$D/.ssh/authorized_keys"
# Ownership is given only to a folder made just now; an existing one must already be
# the user's, and what is inside it is never touched by root.
for sub in changes full; do
  [ -L "$D/$sub" ] && unsafe
  if [ -e "$D/$sub" ]; then
    [ -d "$D/$sub" ] && [ -n "$(find "$D/$sub" -maxdepth 0 -user "$U" 2>/dev/null)" ] || unsafe
  else
    mkdir "$D/$sub"
    chown -h "$U" "$D/$sub"
    chmod 700 "$D/$sub"
  fi
done
echo GIRRU_OK
`;
}

export interface MadeUser { username: string; privateKey: string; publicKey: string; folder: string }

/** Make (or refresh the key of) Girru's own user on the server; returns its new sign-in. */
export async function makeGirruUser(session: SftpSession, folder: string, power: ServerPower): Promise<MadeUser> {
  if (!session.exec) throw new ServerUserError('no_commands');
  if (power === 'limited') throw new ServerUserError('not_allowed');
  // ssh2 is CommonJS: its parts sit on the default export when loaded from ESM.
  const mod = await import('ssh2') as unknown as { utils?: typeof import('ssh2').utils; default?: { utils: typeof import('ssh2').utils } };
  const utils = mod.utils ?? mod.default!.utils;
  const keys = utils.generateKeyPairSync('ed25519', { comment: GIRRU_USER });
  const script = makeUserScript(folder, keys.public.trim());
  const r = await session.exec(power === 'root' ? 'sh -s' : 'sudo -n sh -s', script);
  if (r.out.includes('GIRRU_OK') && r.code === 0) return { username: GIRRU_USER, privateKey: keys.private, publicKey: keys.public.trim(), folder };
  if (r.out.includes('GIRRU_NO_SFTP')) throw new ServerUserError('no_sftp_program');
  if (r.out.includes('GIRRU_NO_USERADD')) throw new ServerUserError('no_user_tool');
  if (r.out.includes('GIRRU_USER_ELSEWHERE')) throw new ServerUserError('user_elsewhere');
  if (r.out.includes('GIRRU_UNSAFE_FOLDER')) throw new ServerUserError('unsafe_folder');
  throw new ServerUserError('failed', r.err);
}
