import { addedWriteFolder } from './added-folders.js';
import { denyReason } from './file-sandbox.js';
import { mindWorksAtHome } from './mind-reach.js';
import { holdsSecretFolders, homeReadRefusal } from '../folder-guard.js';
import { isHandOff } from './given-paths.js';
import { givenFolder } from '../../services/agent-paths.js';
import { heldText, othersHoldInside } from '../../services/file-reservations.js';
/**
 * CP15 (Mohamed, 2026-11-10): agents run commands in the chat's project folder, for every engine
 * (Claude Code, Codex, Gemini, API and local models).
 *
 *  - Off until the owner turns on Settings › Permissions › "Agents can run commands on this computer".
 *  - run_command runs only a short list of known read-and-sync commands (git status/log/diff/pull…, ls, cat,
 *    grep…), started directly without a shell, with paths inside the project folder and git hooks turned off.
 *    Security review: a list of blocked words can always be got around, so the boundary is this allowlist.
 *  - Everything else (builds, tests, pipes, deleting, pushing, anything outside the folder) goes through
 *    run_command_owner, which shows the exact command and runs it only after the owner presses Run.
 *  - The child gets a minimal environment (no server secrets) and never the server's own folder.
 */
import {spawn, spawnSync, type ChildProcess} from 'node:child_process';
import path from 'node:path';
import {chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync} from 'node:fs';
import {dataPath} from '../../config/data-root.js';
import os from 'node:os';
import type {Tool, ToolExecutionContext, ToolResult} from '../types.js';
import {minimalChildEnv, safeChildCwd} from '../exec-policy.js';
import {getPref} from '../../repositories/user-prefs.js';
import {splitCommand} from '../shell-split.js';

export {splitCommand};

export const AGENT_COMMANDS_PREF = 'agent-commands';
const MAX_TIMEOUT = 120_000, MAX_OUTPUT = 64 * 1024;

/** The owner's switch for this computer. */
export async function agentCommandsOn(userId: string | undefined | null): Promise<boolean> {
  if (!userId) return false;
  try { return (await getPref(userId, AGENT_COMMANDS_PREF)) === true; } catch { return false; }
}

// splitCommand lives in ../shell-split.ts (dependency-free) and is re-exported above.

// Security review: every command accepts only flags listed here (exact words); anything else needs the owner.
const NUM = /^-\d{1,6}$|^-n\d{1,6}$|^--max-count=\d{1,6}$/;
const FLAGS: Record<string, string[]> = {
  ls: ['-l', '-a', '-la', '-al', '-lh', '-lah', '-R', '-1', '-A'], cat: [], wc: ['-l', '-w', '-c'], pwd: [], date: [], whoami: [],
  head: ['#n'], tail: ['#n'], grep: ['-n', '-i', '-r', '-l', '-c', '-w', '-v', '-E', '-F', '-I', '-rn', '-rin', '-ri'], rg: ['-n', '-i', '-l', '-c', '-w', '-F', '--hidden'],
};
const GIT_FLAGS: Record<string, string[]> = {
  status: ['-s', '--short', '-b', '--branch', '-sb', '--porcelain'],
  log: ['#n', '--oneline', '--stat', '--graph', '--decorate', '--all', '-p', '--name-only', '--name-status', '--pretty=oneline', '--pretty=short', '--pretty=medium', '--pretty=full'],
  diff: ['--stat', '--name-only', '--name-status', '--cached', '--staged', '--shortstat', '-p'], show: ['--stat', '--name-only', '--name-status', '--oneline', '-p', '--shortstat'],
  'rev-parse': ['--short', '--abbrev-ref', '--show-toplevel', '--is-inside-work-tree', '--verify'], 'ls-files': ['-m', '-o', '-c', '--others', '--modified', '--cached', '--exclude-standard'],
  blame: ['-s'], describe: ['--tags', '--always'], shortlog: ['-s', '-n', '-e', '-sn', '-sne'], grep: ['-n', '-i', '-l', '-c', '-w', '-I', '--count'],
  fetch: ['--all', '--prune', '-p', '--tags', '--dry-run'], pull: ['--ff-only', '--no-rebase'], 'ls-remote': ['--heads', '--tags'],
  remote: ['-v'], branch: ['-a', '-r', '-v', '-vv', '--show-current', '--list'], tag: ['-l', '--list'], stash: [],
};
// "version" is executable input to Node/Python/Java, and a modifying subcommand in some package managers.
const VERSION_FLAGS: Readonly<Record<string, readonly string[]>> = {
  node: ['--version', '-v'], npm: ['--version', '-v'], pnpm: ['--version', '-v'], yarn: ['--version', '-v'],
  python: ['--version', '-V'], python3: ['--version', '-V'], go: ['version'], cargo: ['--version', '-V'],
  java: ['--version', '-version'], dotnet: ['--version'], git: ['--version', 'version'],
};
// Resolve to fixed executable names, never an executable path supplied in a request.
const EXECUTABLES: Readonly<Record<string, string>> = Object.freeze({
  echo: 'echo', git: 'git', ls: 'ls', cat: 'cat', wc: 'wc', pwd: 'pwd', date: 'date', whoami: 'whoami',
  head: 'head', tail: 'tail', grep: 'grep', rg: 'rg', node: 'node', npm: 'npm', pnpm: 'pnpm', yarn: 'yarn',
  python: 'python', python3: 'python3', go: 'go', cargo: 'cargo', java: 'java', dotnet: 'dotnet',
});
const GIT_WORD = /^[A-Za-z0-9._\/~^@+-]{1,200}$/;

/** Key, password and app-config folders of the home folder stay closed to commands, as to the read tool. */
const closedPlace = (abs: string, cwd: string) => !homeReadRefusal(cwd) && !!homeReadRefusal(abs);

/** A path the command may read: inside the project folder after links are followed. */
function insideFolder(value: string, cwd: string): boolean {
  if (value.startsWith('~') || /^[A-Za-z]:/.test(value) || value.startsWith('\\\\')) return false;
  let abs = path.resolve(cwd, value);
  try { abs = realpathSync(abs); } catch { /* not there yet: checked as written */ }
  const rel = path.relative(cwd, abs);
  if (rel === '') return true;
  // TEAM-FILES-01: a command opens no file the read tool refuses (.env, keys, databases, Girru's data).
  return !rel.startsWith('..') && !path.isAbsolute(rel) && !closedPlace(abs, cwd) && !denyReason(rel, abs) && !denyReason(path.relative(cwd, path.resolve(cwd, value)));
}

const closedFile = (name: string, bases: readonly string[]) => !!name && (!!denyReason(name.replace(/^[./]+(?=[^./])/, (x) => x.replace(/^(\.\/)+/, '')))
  || bases.some((b) => { const abs = path.resolve(b, name); return closedPlace(abs, b) || !!denyReason(path.relative(b, abs), abs); }));
/**
 * TEAM-FILES-01: a search or a diff walks over files nobody named. Parts that come from a closed file are left out
 * of what the agent gets: whole file sections of a diff, and matching lines of a search ("path:line").
 */
export function withoutClosedFiles(words: readonly string[], raw: string, bases: readonly string[] = []): string {
  // Colour codes in front of a line would hide where a file starts.
  const out = raw.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
  const known = new Map<string, boolean>();
  const closedName = (name: string) => { let c = known.get(name); if (c === undefined) known.set(name, c = closedFile(name, bases)); return c; };
  const sub = words[0] === 'git' ? words.find((w, i) => i > 0 && words[i - 1] !== '-c' && w !== '-c') ?? '' : words[0];
  let hidden = false;
  const note = (text: string) => hidden ? `${text}${text.endsWith('\n') || !text ? '' : '\n'}(Some results were left out: they come from files closed to agents, such as keys or .env.)\n` : text;
  if (['diff', 'show', 'log'].includes(sub) && words[0] === 'git') {
    let skip = false;
    return note(out.split('\n').filter((l) => {
      if (/^diff --(git|cc|combined) /.test(l)) { skip = l.split(/[\s"]+/).slice(2).some((t) => closedName(t.replace(/^[a-z]\//, ''))); if (skip) hidden = true; }
      else if (skip && (/^commit [0-9a-f]{7,64}\b/.test(l) || /^[0-9a-f]{7,40} /.test(l))) skip = false;
      return !skip;
    }).join('\n'));
  }
  if (sub === 'grep' || sub === 'rg') {
    // One named file prints no names, and that name was already checked.
    const named = words[0] === 'git' || words[0] === 'rg' || words.slice(1).some((w) => /^-[a-zA-Z]*r/.test(w)) || words.slice(1).filter((w) => !w.startsWith('-')).length > 2;
    if (!named) return out;
    return note(out.split('\n').filter((l) => {
      const closed = l.split(':').slice(0, words[0] === 'git' ? 2 : 1).some((n) => closedName(n));
      if (closed) hidden = true;
      return !closed;
    }).join('\n'));
  }
  return out;
}

/** Splits flags from other words; null when a flag is not listed. '#n' allows -N, -nN, --max-count=N and "-n N". */
function checkFlags(args: string[], allowed: string[]): string[] | null {
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('-')) { rest.push(a); continue; }
    if (allowed.includes('#n') && (NUM.test(a) || (a === '-n' && /^\d{1,6}$/.test(args[i + 1] ?? '') && ++i))) continue;
    if (a === '--') return null;
    if (!allowed.includes(a)) return null;
  }
  return rest;
}

/** Security review: the project's own git settings (local and worktree scope) may hold only these known-safe keys;
 *  any other key could start a program, so git commands then wait for the owner's Run. The owner's global settings stay as they are. */
const SAFE_GIT_KEY = /^(core\.(bare|repositoryformatversion|filemode|logallrefupdates|ignorecase|precomposeunicode|symlinks|autocrlf|eol|safecrlf|quotepath)|remote\.[^=]+\.(url|fetch|pushurl|tagopt|prune)|branch\.[^=]+\.(remote|merge|description|vscode-merge-base|github-pr-owner-number)|user\.(name|email)|lfs\.repositoryformatversion|submodule\.active|extensions\.worktreeconfig|pull\.ff|fetch\.prune|init\.defaultbranch|color\.[a-z.]+)$/i;
/** Takes exact key names (from `git config --name-only -z`), never `key=value` lines: a value can never pass as a key. */
export function gitConfigIsPlain(names: string[]): boolean {
  return names.every(n => !/[=\s]/.test(n) && SAFE_GIT_KEY.test(n));
}
/** The key names git really uses from the project (local and worktree scope, includes followed), NUL-separated so
 *  no value can be read as a key; null when it cannot be read. */
function localGitConfig(cwd: string): string[] | null {
  try {
    const r = spawnSync('git', ['config', '--list', '--show-scope', '--includes', '--name-only', '-z'], {cwd, encoding: 'utf8', timeout: 5000, env: {...minimalChildEnv(), GIT_CONFIG_NOSYSTEM: '1'}, windowsHide: true});
    if (r.status !== 0) return null;
    const parts = r.stdout.split('\0'); if (parts.at(-1) === '') parts.pop();
    if (parts.length % 2) return null;
    const names: string[] = [];
    for (let i = 0; i < parts.length; i += 2) if (parts[i] !== 'global' && parts[i] !== 'system') names.push(parts[i + 1]);
    return names;
  } catch { return null; }
}

function gitRemotes(cwd: string): string[] {
  try { const r = spawnSync('git', ['remote'], {cwd, encoding: 'utf8', timeout: 5000, env: minimalChildEnv(), windowsHide: true}); return r.status === 0 ? r.stdout.split(/\r?\n/).map(x => x.trim()).filter(Boolean) : []; } catch { return []; }
}

/** The allowlist: the words to start without a shell, or null when the command needs the owner's Run. */
export function allowedCommand(command: string, cwd: string, remotes: (cwd: string) => string[] = gitRemotes, localConfig: (cwd: string) => string[] | null = localGitConfig): string[] | null {
  const words = splitCommand(command);
  if (!words) return null;
  const [cmd, ...args] = words;
  if (Object.hasOwn(VERSION_FLAGS, cmd) && args.length === 1 && VERSION_FLAGS[cmd].includes(args[0])) return words;
  if (cmd === 'echo') return args.some(a => a.startsWith('-')) ? null : words;
  if (cmd !== 'git') {
    const rest = Object.hasOwn(FLAGS, cmd) ? checkFlags(args, FLAGS[cmd]) : null;
    if (!rest) return null;
    // grep/rg take the pattern first; every other word is a path in the folder.
    const paths = cmd === 'grep' || cmd === 'rg' ? rest.slice(1) : rest;
    return paths.every(p => insideFolder(p, cwd)) ? words : null;
  }
  const [sub, ...gitArgs] = args;
  if (!sub || !Object.hasOwn(GIT_FLAGS, sub)) return null;
  const rest = checkFlags(gitArgs, GIT_FLAGS[sub]);
  if (!rest) return null;
  // Drawn graph lines in front of a patch would hide where one file ends (withoutClosedFiles).
  if (sub === 'log' && gitArgs.includes('--graph') && gitArgs.includes('-p')) return null;
  if (sub === 'stash' ? !(rest.length === 1 && rest[0] === 'list') : sub === 'remote' || sub === 'branch' || sub === 'tag' ? rest.length > 0 : false) return null;
  if (sub === 'grep') { if (!rest.length || !rest.slice(1).every(p => GIT_WORD.test(p) && !p.includes('..') && insideFolder(p, cwd))) return null; }
  else if (!rest.every(w => GIT_WORD.test(w) && !w.includes('..') && !w.includes('//') && insideFolder(w, cwd))) return null;
  // Network commands: only the project's own remotes by name, never an address.
  if ((sub === 'fetch' || sub === 'pull' || sub === 'ls-remote') && rest.length && !remotes(cwd).includes(rest[0])) return null;
  const config = localConfig(cwd);
  if (!config || !gitConfigIsPlain(config)) return null;
  // Hooks, file monitors, pagers and external diff programs never run from an agent's git command.
  const noDiffTools = ['diff', 'show', 'log'].includes(sub) ? ['--no-ext-diff', '--no-textconv'] : sub === 'blame' || sub === 'grep' ? ['--no-textconv'] : [];
  return ['git', '-c', `core.hooksPath=${os.devNull}`, '-c', 'core.fsmonitor=false', '-c', 'protocol.ext.allow=never', '-c', 'core.pager=cat', '-c', 'color.ui=false', '-c', 'color.diff=false', '-c', 'color.grep=false', '-c', 'diff.external=', '-c', 'core.gitProxy=', '-c', 'pull.rebase=false', '-c', 'submodule.recurse=false', '-c', 'fetch.recurseSubmodules=false', '-c', 'diff.ignoreSubmodules=all', '-c', 'status.submoduleSummary=false', sub, ...noDiffTools, ...(sub === 'pull' ? ['--no-rebase', '--no-recurse-submodules', '--no-progress'] : sub === 'fetch' ? ['--no-recurse-submodules', '--no-progress'] : sub === 'status' || sub === 'diff' ? ['--ignore-submodules=all'] : []), ...gitArgs];
}

/** Security review: allowed commands that only read (no fetch, pull or ls-remote): these run even in "Ask me". */
export function readOnlyCommand(command: string, cwd: string): boolean {
  const words = allowedCommand(command, cwd);
  if (!words) return false;
  if (words[0] !== 'git') return true;
  const sub = words.find((w, i) => i > 0 && words[i - 1] !== '-c' && w !== '-c');
  return !['fetch', 'pull', 'ls-remote'].includes(sub ?? '');
}

/** True when the command needs the owner's Run (not on the allowlist). */
export function riskyCommand(command: string, cwd: string): boolean {
  return allowedCommand(command, cwd) === null;
}

/** The top folder of the repository git would use from here; null when there is none. */
function gitTop(cwd: string): string | null {
  try { const r = spawnSync('git', ['rev-parse', '--show-toplevel'], {cwd, encoding: 'utf8', timeout: 5000, env: commandEnv(), windowsHide: true}); return r.status === 0 ? realpathSync(r.stdout.replace(/\r?\n$/, '')) : null; } catch { return null; }
}
const isInside = (child: string, parent: string) => { const r = path.relative(parent, child); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };

const realishFolder = (p: string) => { try { return realpathSync(p); } catch { return p; } };

/** Review fix: only the chat's own project folder; never the server's folder, its parents, the home folder or the disk root. */
function projectCwd(context: ToolExecutionContext | undefined): string | null {
  const root = context?.fileReadRoot || context?.workspaceDir;
  if (!root) return null;
  try {
    const cwd = realpathSync(safeChildCwd(root));
    const server = realpathSync(process.cwd());
    const inside = (a: string, b: string) => { const r = path.relative(b, a); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
    if (inside(server, cwd) || cwd === realpathSync(os.homedir()) || cwd === path.parse(cwd).root) return null;
    return statSync(cwd).isDirectory() ? cwd : null;
  } catch { return null; }
}

/** The longest command an agent may send in one call. */
export const MAX_COMMAND = 8000;

function readParams(params: unknown): {command: string; timeout: number; folder?: string} | null {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return null;
  const p = params as Record<string, unknown>;
  if (Object.keys(p).some(k => k !== 'command' && k !== 'timeout' && k !== 'folder')) return null;
  if (p.folder !== undefined && (typeof p.folder !== 'string' || !p.folder || p.folder.length > 4096 || p.folder.includes('\0'))) return null;
  if (typeof p.command !== 'string' || !p.command.trim() || p.command.length > MAX_COMMAND || /\x00/.test(p.command)) return null;
  const t = p.timeout === undefined ? 60_000 : p.timeout;
  if (typeof t !== 'number' || !Number.isSafeInteger(t) || t < 1) return null;
  return {command: p.command, timeout: Math.min(t, MAX_TIMEOUT), ...(typeof p.folder === 'string' ? {folder: p.folder} : {})};
}

/** Review fix: only Girru's own styling reaches the Terminal; control characters from a command or its output are dropped. */
export const plainText = (s: string) => s.replace(/\r\n/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '');
const text = (s: string, error?: string): ToolResult => ({content: [{type: 'text', text: s}], ...(error ? {error} : {})});

interface CommandResult {code: number | null; out: string; timedOut: boolean; ms: number}
const commandEnv = () => ({...minimalChildEnv(), GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1', GIT_LITERAL_PATHSPECS: '1'});

/**
 * SEC-RUN-VERSION-01: a --version check of a toolchain launcher (yarn, pnpm, cargo, node...).
 * Launchers read project files (.yarnrc yarnPath, rust-toolchain path, packageManager,
 * .tool-versions) that can name another program to run, so these never start in the project.
 */
export function isToolchainVersionCheck(command: readonly string[]): boolean {
  return Array.isArray(command) && command.length === 2 && command[0] !== 'git'
    && Object.hasOwn(VERSION_FLAGS, command[0]) && VERSION_FLAGS[command[0]].includes(command[1]);
}

/** Direct argv only. This entry point cannot fall back to interpreting a command string. */
export function runShell(command: string[], cwd: string, timeout: number): Promise<CommandResult> {
  let neutral: string | null = null;
  // Inside Girru's own data folder (0700), never the shared temp folder, where a parent .yarnrc could be planted.
  try {
    if (isToolchainVersionCheck(command)) {
      const base = dataPath('run', 'version-checks');
      mkdirSync(base, {recursive: true, mode: 0o700});
      chmodSync(base, 0o700);
      neutral = mkdtempSync(path.join(base, 'check-'));
    }
  }
  catch { return Promise.resolve({code: null, out: 'Could not prepare a folder for the version check', timedOut: false, ms: 0}); }
  const done = collectOutput(() => {
    if (!Array.isArray(command) || !Object.hasOwn(EXECUTABLES, command[0])) throw Error('Command executable is not allowed');
    const env = neutral ? {...commandEnv(), YARN_IGNORE_PATH: '1', COREPACK_ENABLE_AUTO_PIN: '0', COREPACK_ENABLE_STRICT: '0'} : commandEnv();
    return spawn(EXECUTABLES[command[0]], command.slice(1), {cwd: neutral ?? cwd, env, windowsHide: true, windowsVerbatimArguments: false, detached: process.platform !== 'win32', shell: false});
  }, timeout);
  if (!neutral) return done;
  const dir = neutral;
  return done.finally(() => { try { rmSync(dir, {recursive: true, force: true}); } catch { /* temp folder */ } });
}

/** Only the owner tool, reached after the registry consumes an approval ticket, uses a shell. */
export function runOwnerShell(command: string, cwd: string, timeout: number): Promise<CommandResult> {
  return collectOutput(() => process.platform === 'win32'
    ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', command], {cwd, env: commandEnv(), windowsHide: true, windowsVerbatimArguments: true, shell: false})
    : spawn('/bin/sh', ['-c', command], {cwd, env: commandEnv(), detached: true, shell: false}), timeout);
}

/** Shared output/timeout handling receives a process factory, never command text or execution policy. */
function collectOutput(start: () => ChildProcess, timeout: number): Promise<CommandResult> {
  const started = Date.now();
  return new Promise(resolve => {
    const win = process.platform === 'win32';
    let child;
    try { child = start(); }
    catch (e) { resolve({code: null, out: String((e as Error).message), timedOut: false, ms: 0}); return; }
    let out = '', timedOut = false, done = false;
    const finish = (code: number | null, extra = '') => { if (done) return; done = true; clearTimeout(timer); resolve({code, out: out + extra, timedOut, ms: Date.now() - started}); };
    const add = (b: Buffer) => { if (out.length < MAX_OUTPUT) out += b.toString('utf8').slice(0, MAX_OUTPUT - out.length); };
    child.stdout?.on('data', add); child.stderr?.on('data', add);
    // The timeout stops the whole process group (children too), and a child left holding the output cannot keep the call open.
    const killAll = () => {
      try { if (win && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {windowsHide: true}); else if (child.pid) process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* gone */ } }
    };
    const timer = setTimeout(() => { timedOut = true; killAll(); setTimeout(() => finish(null), 2000).unref(); }, timeout);
    child.on('error', e => finish(null, String(e.message)));
    child.on('exit', code => { setTimeout(() => { killAll(); finish(code); }, 500).unref(); });
    child.on('close', code => finish(code));
  });
}

interface CommandPlan {command: string; timeout: number; cwd: string; byFolder?: boolean}
async function prepareCommand(params: unknown, context: ToolExecutionContext | undefined): Promise<CommandPlan | ToolResult> {
  if (!await agentCommandsOn(context?.accessOwnerId ?? context?.userId)) return text('Running commands is off on this computer. The owner can turn it on in Settings › Permissions › Agents can run commands.', 'agent_commands_off');
  const raw = params && typeof params === 'object' ? (params as Record<string, unknown>).command : undefined;
  if (typeof raw === 'string' && raw.length > MAX_COMMAND) return text(`This command is ${raw.length} characters; one command may be at most ${MAX_COMMAND}. Split the work into smaller commands (for example, write a file in one command and use it in the next), then call again.`, 'command_too_long');
  const plan = readParams(params);
  if (!plan) return text('Give one command as text (and an optional timeout in milliseconds).', 'invalid_command');
  // CHAT-FOLDER-ASK-01: `folder` runs the command in one of the project's added folders that allow writing.
  if (plan.folder !== undefined) {
    const wanted = realishFolder(plan.folder), added = await addedWriteFolder(context, plan.folder);
    // TEAM-FILES-01: also a folder given to this agent to edit, and for the main agent any folder in the home folder.
    const ok = added === wanted || !!await givenFolder(context, plan.folder, 'edit') || (path.isAbsolute(plan.folder) && !!context && await mindWorksAtHome(context) && !homeReadRefusal(plan.folder) && !holdsSecretFolders(plan.folder));
    const cwd = ok ? projectCwd({...context, workspaceDir: wanted, fileReadRoot: wanted}) : null;
    if (!cwd) return text('That folder is not one of this chat’s added folders with write access. Ask with chat_add_folder first.', 'folder_not_added');
    return {command: plan.command, timeout: plan.timeout, cwd, byFolder: true};
  }
  const cwd = projectCwd(context);
  if (!cwd) return text('This chat has no project folder, so commands cannot run here. Choose a folder for the chat first.', 'no_project_folder');
  return {command: plan.command, timeout: plan.timeout, cwd};
}

async function reportCommand(plan: CommandPlan, r: CommandResult, context: ToolExecutionContext | undefined, ownerApproved: boolean): Promise<ToolResult> {
  const {cwd} = plan;
  // CP15: every command and its output also show in Girru's Terminal, in the "Agent commands" tab.
  try {
    const owner = context?.accessOwnerId ?? context?.userId;
    if (owner) { const {terminalManager} = await import('../../api/routes/terminal.js'); const out = plainText(r.out.slice(0, 16_000)); terminalManager.appendLog(owner, `\x1b[2m${new Date().toLocaleTimeString()} · ${plainText(path.basename(cwd))}${ownerApproved ? ' · run by the owner' : ''}\x1b[0m\n$ ${plainText(plan.command)}\n${out}${out.endsWith('\n') || !out ? '' : '\n'}\x1b[2m${r.timedOut ? 'stopped (time limit)' : `exit ${r.code ?? '?'}`}\x1b[0m\n\n`); }
  } catch { /* the Terminal is optional */ }
  const head = r.timedOut ? `Stopped after ${Math.round(plan.timeout / 1000)} s.` : `Exit code ${r.code ?? 'unknown'} · ${r.ms} ms.`;
  return text(`${head}\n${r.out || '(no output)'}`, r.timedOut ? 'timeout' : r.code === 0 ? undefined : 'nonzero_exit');
}

const schema = {type: 'object', properties: {command: {type: 'string', description: 'One command, run in the chat’s project folder.'}, folder: {type: 'string', description: 'Optional: full path of one of the chat’s added folders with write access, to run the command there instead.'}, timeout: {type: 'number', description: 'Milliseconds, at most 120000. Default 60000.'}}, required: ['command'], additionalProperties: false} as const;

export const runCommandTool: Tool = {
  name: 'run_command',
  description: 'Run a read or sync command in this chat’s project folder and get its output, at once: git status/log/diff/show/branch/fetch/pull/rev-parse/ls-files/grep, ls, cat, head, tail, wc, grep, rg, and --version checks. No pipes or shell features. Anything else (builds, tests, installs, deleting, pushing, pipes, paths outside the folder) goes through run_command_owner.',
  input_schema: schema as any,
  async execute(params, context) {
    const plan = await prepareCommand(params, context);
    if (!('command' in plan)) return plan;
    const words = allowedCommand(plan.command, plan.cwd);
    if (!words) return text(`This command needs the owner: call run_command_owner with the same command, and Girru shows it with a Run button.\n${plan.command}`, 'owner_run_required');
    const top = words[0] === 'git' ? gitTop(plan.cwd) : null;
    // TEAM-FILES-01: a folder inside a bigger repository opens only that folder, not the repository around it.
    if (top && plan.byFolder && !isInside(top, plan.cwd)) return text(`This folder is part of a bigger git repository (${top}), and git would reach all of it. Ask the owner with run_command_owner.`, 'owner_run_required');
    // A pull changes files: only where this agent may edit, and not while another agent is editing there.
    if (!readOnlyCommand(plan.command, plan.cwd) && words.includes('pull')) {
      if (isHandOff(context) && !await givenFolder(context, top ?? plan.cwd, 'edit')) return text('You may read this project but not change it, and a pull changes files. Say in your answer that it needs one.', 'folder_not_given');
      const held = await othersHoldInside(context!, top ?? plan.cwd);
      if (held) return text(`${heldText(held)} The pull was not run, because it could change that file.`, 'file_held');
    }
    const r = await runShell(words, plan.cwd, plan.timeout);
    return reportCommand(plan, {...r, out: withoutClosedFiles(words, r.out, top ? [plan.cwd, top] : [plan.cwd])}, context, false);
  },
};

export const runCommandOwnerTool: Tool = {
  name: 'run_command_owner',
  requiresApproval: true,
  // Commands off, a command too long or no project folder: say so at once, never show a Run card that cannot run.
  async beforeApproval(params, context) { const plan = await prepareCommand(params, context); return 'command' in plan ? null : plan; },
  description: 'Ask the owner to run any other command (builds, tests, installs, pipes, delete, push, outside the folder) in this chat’s project folder. Girru shows the exact command with a Run button; it runs only after the owner presses it.',
  input_schema: schema as any,
  async execute(params, context) {
    const plan = await prepareCommand(params, context);
    if (!('command' in plan)) return plan;
    return reportCommand(plan, await runOwnerShell(plan.command, plan.cwd, plan.timeout), context, true);
  },
};
