/**
 * FIRSTRUN-01: the steps after the owner account (AI tools · Local model · Team),
 * then a Welcome chat in which the Main agent greets the owner.
 *
 * State lives in onboarding_state (migration 050) with `answers.firstRun = true`.
 * Only an owner created by the setup route gets that row, so owners who existed
 * before this feature never see the setup steps again.
 *
 * Most install and sign-in commands remain fixed strings opened in Girru's Terminal.
 * Settings may install or remove Gemini CLI directly through the fixed, owner-only
 * `changeAiTool` action; no command text is accepted from the page.
 * Sign-in is checked by the presence of each tool's own files (and, for Claude Code
 * on macOS, its keychain item); no file content or value that holds a credential is
 * read or returned.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { lockName, one, run, sql, type Step } from '../repositories/sql-steps.js';
import { bundledCli, subscriptionSearchDirs } from '../services/subscription-chat.js';
import { powershellCall, windowsAppCli } from '../services/windows-app-clis.js';
/** A path typed into the owner's shell: single quotes, so spaces in an app's folder name stay one word. */
const shellQuote = (p: string) => `'${p.replace(/'/g, `'\\''`)}'`;
import { storeP7Enabled } from '../services/store-p7.js';
import { listLocalModels } from '../llm/local-models.js';
import { firstRunDiscovery } from './discovery.js';
import { enableFirstRunAutomaticImport } from '../memory/import/automatic-project-import.js';
import { companyKind } from '../services/department-groups.js';

export const FIRST_RUN_STEPS = ['discovery', 'tools', 'model', 'team', 'building', 'phone'] as const;
export type FirstRunStep = (typeof FIRST_RUN_STEPS)[number];
export type WorkspaceType = 'individual' | 'company';
export type FirstRunState = Readonly<{ pending: boolean; step: FirstRunStep; workspaceType?: WorkspaceType; companyName?: string; companyKind?: string }>;

export const validCompanyName = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && [...value].length <= 100 && value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value);
/** "What does your company do?" (ONBOARD-COMPANYTYPE-01): '' = general office and online work, a known kind id, or `custom:<text>`. */
export const validCompanyKind = (value: unknown): value is string => value === '' || (typeof value === 'string' && (value.startsWith('custom:')
  ? value.slice(7) === value.slice(7).trim() && /^[\p{L}\p{N} _-]{1,64}$/u.test(value.slice(7))
  : companyKind(value) !== undefined));

type Row = { answers: string; completed: number };
const answersOf = (raw: string | undefined): Record<string, unknown> => {
  try { const v = JSON.parse(raw ?? '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
};
const stepOf = (v: unknown): FirstRunStep => (FIRST_RUN_STEPS as readonly unknown[]).includes(v) ? v as FirstRunStep : 'tools';

/** Inside the owner-creation transaction: the new owner goes through the setup steps once. */
export function* startFirstRunStep(userId: string, workspaceType?: WorkspaceType, companyName?: string, kind?: string): Step<void> {
  yield* run(`INSERT INTO onboarding_state (user_id, current_step, answers, completed, skipped, updated_at)
    VALUES (?, 1, ?, 0, 0, CURRENT_TIMESTAMP)`, userId, JSON.stringify({ firstRun: true, firstRunStep: 'discovery', ...(workspaceType ? { workspaceType, companyName: workspaceType === 'company' ? companyName : undefined, companyKind: workspaceType === 'company' && validCompanyKind(kind) ? kind : undefined } : {}) }));
}

export async function firstRunState(userId: string): Promise<FirstRunState> {
  const row = await sql().read(one<Row>('SELECT answers, completed FROM onboarding_state WHERE user_id = ?', userId));
  const a = answersOf(row?.answers);
  return { pending: !!row && row.completed === 0 && a.firstRun === true, step: stepOf(a.firstRunStep), ...(['individual', 'company'].includes(a.workspaceType as string) ? { workspaceType: a.workspaceType as WorkspaceType, ...(a.workspaceType === 'company' && validCompanyName(a.companyName) ? { companyName: a.companyName } : {}), ...(a.workspaceType === 'company' && validCompanyKind(a.companyKind) ? { companyKind: a.companyKind } : {}) } : {}) };
}

/** Remembers the step reached, so a restart continues where the owner left. */
export async function saveFirstRunStep(userId: string, step: FirstRunStep, workspaceType?: WorkspaceType, companyName?: string, kind?: string): Promise<FirstRunState> {
  const discoveryStatus = (await firstRunDiscovery(userId)).status;
  /* A scan that is still running may carry on in the background (the owner pressed Continue); only a scan that never started or failed blocks the next step. */
  const discoveryDone = discoveryStatus === 'done' || discoveryStatus === 'scanning';
  await sql().tx(function* () {
    yield* lockName(`onboarding_state:${userId}`);
    const row = yield* one<Row>('SELECT answers, completed FROM onboarding_state WHERE user_id = ?', userId);
    const a = answersOf(row?.answers);
    if (!row || row.completed !== 0 || a.firstRun !== true) return;
    if (a.firstRunStep === 'discovery' && step !== 'discovery' && !discoveryDone) throw Object.assign(new Error('Discovery must complete first'), {code:'discovery_required'});
    yield* run('UPDATE onboarding_state SET answers = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?', JSON.stringify({ ...a, ...(a.firstRunStep === 'discovery' && step !== 'discovery' && discoveryDone ? {firstRunDiscovery:true} : {}), firstRunStep: step, ...(workspaceType ? { workspaceType, companyName: workspaceType === 'company' ? companyName : undefined, companyKind: workspaceType === 'company' ? kind ?? a.companyKind : undefined } : {}) }), userId);
  });
  return firstRunState(userId);
}

// ---- AI tools ---------------------------------------------------------------

export type AiToolId = 'claude' | 'codex' | 'gemini';
export type AiTool = Readonly<{ id: AiToolId; name: string; installed: boolean; signedIn: boolean; install: string | null; signIn: string; needs?: 'node' | 'native' | 'app'; removable?: boolean }>;
type Env = { home: string; platform: NodeJS.Platform; dirs: string[]; keychain?: (service: string, home: string) => Promise<boolean>; claudeStatus?: (bin: string, home: string) => Promise<boolean | null>; runTool?: (file:string,args:readonly string[],home:string,platform:NodeJS.Platform)=>Promise<void> };

async function exists(file: string): Promise<boolean> { try { await fs.access(file); return true; } catch { return false; } }
async function findBinary(env: Env, names: readonly string[], only?: readonly string[]): Promise<string | null> {
  const exts = only ?? (env.platform === 'win32' ? ['.exe', '.cmd', ''] : ['']);
  for (const dir of env.dirs) for (const n of names) for (const e of exts) { const f = path.join(dir, n + e); if (await exists(f)) return f; }
  return null;
}
/**
 * True when the macOS keychain this HOME uses holds an item for `service`. Only the item's presence
 * is asked (no -w / -g), so no secret is read and the system never asks for the password.
 */
export function keychainItem(service: string, home: string): Promise<boolean> {
  return new Promise(resolve => {
    execFile('/usr/bin/security', ['find-generic-password', '-s', service], { env: { ...process.env, HOME: home }, timeout: 5000, windowsHide: true }, error => resolve(!error));
  });
}
/**
 * Claude Code is signed in when its login is saved: ~/.claude/.credentials.json (Linux, Windows), or the
 * "Claude Code-credentials" keychain item on macOS. ~/.claude.json alone is not enough: Claude writes the
 * account there before it saves the login, so a save that failed ("Couldn't save your login") left the
 * row showing "signed in". Only presence is checked, never a value.
 */
/**
 * What Claude Code itself says: `claude auth status --json` → loggedIn (true/false). This is the answer
 * the CLI uses, wherever it keeps the login (keychain, file, environment). Only that one field is read;
 * the email and organisation in the same output are dropped. null when the CLI cannot answer
 * (older version, timeout), then the saved-login check below decides.
 */
export function claudeAuthStatus(bin: string, home: string): Promise<boolean | null> {
  // A Windows .cmd/.bat shim (an npm install) is never started: Node refuses it without a shell (EINVAL),
  // and a shell is not used for tools. The saved-login check below answers instead.
  if (/\.(cmd|bat)$/i.test(bin)) return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      execFile(bin, ['auth', 'status', '--json'], { env: { ...process.env, HOME: home }, timeout: 10000, maxBuffer: 64 * 1024, windowsHide: true }, (_error, stdout) => {
        try { const v = JSON.parse(String(stdout)); resolve(typeof v?.loggedIn === 'boolean' ? v.loggedIn : null); } catch { resolve(null); }
      });
    } catch { resolve(null); }
  });
}
async function claudeSignedIn(home: string, platform: NodeJS.Platform, keychain: (service: string, home: string) => Promise<boolean>): Promise<boolean> {
  if (await exists(path.join(home, '.claude', '.credentials.json'))) return true;
  if (platform !== 'darwin') return false;
  try { const v = JSON.parse(await fs.readFile(path.join(home, '.claude.json'), 'utf8')); if (!v || typeof v !== 'object' || !v.oauthAccount) return false; } catch { return false; }
  return keychain('Claude Code-credentials', home);
}

/**
 * SUB1 (STORE-MAP-01 P7): Antigravity's CLI `agy` signs in with the Google
 * account kept in ~/.gemini (the active account's presence only, never its value).
 */
async function antigravitySignedIn(home: string): Promise<boolean> {
  if (await exists(path.join(home, '.gemini', 'oauth_creds.json'))) return true;
  try { const v = JSON.parse(await fs.readFile(path.join(home, '.gemini', 'google_accounts.json'), 'utf8')); return !!v && typeof v === 'object' && typeof v.active === 'string' && !!v.active; } catch { return false; }
}

export async function aiTools(env?: Partial<Env>): Promise<AiTool[]> {
  const home = env?.home ?? os.homedir(), platform = env?.platform ?? process.platform;
  const e: Env = { home, platform, dirs: env?.dirs ?? await subscriptionSearchDirs(home) };
  const win = platform === 'win32';
  const npm = await findBinary(e, ['npm']), brew = win ? null : await findBinary(e, ['brew']);
  const pkg = (npmName: string, brewName: string) => npm ? `npm install -g ${npmName}` : brew ? `brew install ${brewName}` : `npm install -g ${npmName}`;
  // WIN-CLI-01: chat starts only claude.exe / codex.exe on Windows, so only those count as ready here;
  // an npm shim (.cmd/.ps1) alone is reported, never shown as signed in.
  const exe = win ? ['.exe'] : undefined, shim = (n: string) => win ? findBinary(e, [n], ['.cmd', '.ps1']) : Promise.resolve(null);
  const claude = await findBinary(e, ['claude'], exe), codex = await findBinary(e, ['codex'], exe), gemini = await findBinary(e, ['gemini']);
  const claudeShim = !claude && !!await shim('claude');
  const call = (file: string) => win ? powershellCall(file) : shellQuote(file);
  const codexHome = process.env.CODEX_HOME && !env?.home ? process.env.CODEX_HOME : path.join(home, '.codex');
  // SUB1 (P7): the Google app is Antigravity (`agy`); the Gemini CLI no longer serves personal accounts.
  const agy = storeP7Enabled() ? await findBinary(e, ['agy']) : null;
  const google: AiTool = storeP7Enabled()
    // Google's own installers (antigravity.google › Docs › Getting started › CLI): `agy` lands in ~/.local/bin, or %LOCALAPPDATA%\\agy\\bin on Windows.
    ? { id: 'gemini', name: 'Antigravity', installed: !!agy, signedIn: !!agy && await antigravitySignedIn(home),
      install: agy ? null : win ? 'irm https://antigravity.google/cli/install.ps1 | iex' : 'curl -fsSL https://antigravity.google/cli/install.sh | bash', signIn: 'agy' }
    : { id: 'gemini', name: 'Gemini CLI', installed: !!gemini, signedIn: !!gemini && await exists(path.join(home, '.gemini', 'oauth_creds.json')), removable: !!gemini,
      install: gemini ? null : pkg('@google/gemini-cli', 'gemini-cli'), signIn: 'gemini', ...(!gemini && !npm && !brew ? { needs: 'node' as const } : {}) };
  return [
    { id: 'claude', name: 'Claude Code', installed: !!claude, signedIn: !!claude && ((await (env?.claudeStatus ?? claudeAuthStatus)(claude, home)) ?? await claudeSignedIn(home, platform, env?.keychain ?? keychainItem)),
      install: claude ? null : win ? 'irm https://claude.ai/install.ps1 | iex' : 'curl -fsSL https://claude.ai/install.sh | bash',
      signIn: claude && win && windowsAppCli(claude) ? call(claude) : 'claude', ...(claudeShim ? { needs: 'native' as const } : {}) },
    { id: 'codex', name: 'ChatGPT Codex', installed: !!codex, signedIn: !!codex && await exists(path.join(codexHome, 'auth.json')),
      // On Windows an npm install only gives a shim chat cannot start: point to the Codex app instead.
      install: codex || win ? null : pkg('@openai/codex', 'codex'), signIn: codex && (bundledCli(codex) || (win && windowsAppCli(codex))) ? `${call(codex)} login` : 'codex login',
      ...(!codex && win ? { needs: 'app' as const } : !codex && !npm && !brew ? { needs: 'node' as const } : {}) },
    google,
  ];
}

/**
 * Install or remove the supported Gemini CLI without accepting a command from the page.
 * The route is owner + loopback only; executable and arguments are resolved here and
 * fixed, so this is not a general remote shell. Output is bounded and never returned.
 */
export async function changeAiTool(id: AiToolId, action: 'install'|'uninstall', env?: Partial<Env>): Promise<AiTool> {
  if (id !== 'gemini' || storeP7Enabled()) throw Object.assign(new Error('Tool action is not supported'), {code:'tool_action_unsupported'});
  const home=env?.home??os.homedir(),platform=env?.platform??process.platform,e:Env={home,platform,dirs:env?.dirs??await subscriptionSearchDirs(home)};
  const npm=await findBinary(e,['npm']),brew=platform==='win32'?null:await findBinary(e,['brew']),gemini=await findBinary(e,['gemini']);
  if(action==='install'&&gemini)return (await aiTools(env)).find(t=>t.id===id)!;
  if(action==='uninstall'&&!gemini)return (await aiTools(env)).find(t=>t.id===id)!;
  let file:string|null=null,args:string[]=[];
  const brewed=!!gemini&&/(^|[\\/])(Cellar|homebrew)([\\/]|$)/i.test(gemini);
  if(action==='install'){
    if(npm){file=npm;args=['install','-g','@google/gemini-cli'];}
    else if(brew){file=brew;args=['install','gemini-cli'];}
  }else if(brewed&&brew){file=brew;args=['uninstall','gemini-cli'];}
  else if(npm){file=npm;args=['uninstall','-g','@google/gemini-cli'];}
  else if(brew){file=brew;args=['uninstall','gemini-cli'];}
  if(!file)throw Object.assign(new Error('A package manager is required'),{code:'package_manager_required'});
  const run=env?.runTool??((executable:string,fixedArgs:readonly string[],toolHome:string,toolPlatform:NodeJS.Platform)=>new Promise<void>((resolve,reject)=>execFile(executable,[...fixedArgs],{env:{...process.env,HOME:toolHome},timeout:10*60_000,maxBuffer:256*1024,windowsHide:true,shell:toolPlatform==='win32'&&/\.(cmd|bat)$/i.test(executable)},error=>error?reject(Object.assign(new Error('Tool action failed'),{code:'tool_action_failed'})):resolve())));
  await run(file,args,home,platform);
  return (await aiTools(env)).find(t=>t.id===id)!;
}

// ---- Local model --------------------------------------------------------------

export type LocalChoice = Readonly<{ id: string; label: string; sizeGb: number; note: string; minMemoryGb: number; installed?: boolean }>;
/**
 * The memory each model needs leaves room for Girru, the AI tools and the owner's
 * own programs: a model sized to all the memory froze a 32 GB Mac (Mohamed 2026-10-31),
 * so the recommendation stays one size below.
 */
export const LOCAL_CHOICES: readonly LocalChoice[] = [
  { id: 'qwen3:4b', label: 'Qwen 3 · 4B', sizeGb: 3, note: 'Quick, simpler answers. For 8 to 16 GB of memory.', minMemoryGb: 8 },
  { id: 'qwen3.5:9b', label: 'Qwen 3.5 · 9B', sizeGb: 6, note: 'Good answers. For 24 GB of memory or more.', minMemoryGb: 24 },
  { id: 'qwen3:14b', label: 'Qwen 3 · 14B', sizeGb: 9, note: 'Better answers. For 48 GB of memory or more.', minMemoryGb: 48 },
];
/** The recommended model to download for this much memory (D3). */
export function recommendedLocal(memoryGb: number): LocalChoice {
  return [...LOCAL_CHOICES].reverse().find(c => memoryGb >= c.minMemoryGb) ?? LOCAL_CHOICES[0];
}

export type LocalModelStep = Readonly<{ memoryGb: number; recommended: string; choices: readonly LocalChoice[]; ollama: boolean; installed: readonly string[]; install: string | null; download: string | null }>;
export async function localModelStep(env?: Partial<Env> & { memoryBytes?: number; models?: () => Promise<{ name: string; size?: number; chat?: boolean }[]> }): Promise<LocalModelStep> {
  const home = env?.home ?? os.homedir(), platform = env?.platform ?? process.platform;
  const e: Env = { home, platform, dirs: env?.dirs ?? await subscriptionSearchDirs(home) };
  const memoryGb = Math.round((env?.memoryBytes ?? os.totalmem()) / 1024 ** 3);
  const ollama = !!(await findBinary(e, ['ollama'])) || (platform === 'darwin' && await exists('/Applications/Ollama.app'));
  // Chat models only: an embedding model (memory search) cannot answer.
  let models: { name: string; size?: number; chat?: boolean }[] = [];
  try { models = (await (env?.models ?? listLocalModels)()).filter(m => m.chat ?? !/embed/i.test(m.name)); } catch { /* Ollama not running yet */ }
  const installed = models.map(m => m.name);
  const listed = (name: string) => LOCAL_CHOICES.find(c => name === c.id || name.startsWith(c.id + '-'));
  // A model already on this computer is offered first, so nothing is downloaded twice.
  const own: LocalChoice[] = models.filter(m => !listed(m.name)).map(m => ({ id: m.name, label: m.name, sizeGb: Math.round((m.size ?? 0) / 1e9 * 10) / 10, note: 'Already on this computer.', minMemoryGb: 0, installed: true }));
  const choices = [...own, ...LOCAL_CHOICES.map(c => installed.some(n => listed(n) === c) ? { ...c, installed: true } : c)];
  const ready = choices.filter(c => c.installed);
  const recommended = (ready.find(c => memoryGb >= c.minMemoryGb) ?? recommendedLocal(memoryGb)).id;
  const brew = platform === 'darwin' ? await findBinary(e, ['brew']) : null;
  const install = ollama ? null : platform === 'linux' ? 'curl -fsSL https://ollama.com/install.sh | sh' : platform === 'win32' ? 'winget install Ollama.Ollama' : brew ? 'brew install ollama && brew services start ollama' : null;
  return { memoryGb, recommended, choices, ollama, installed, install,
    download: !ollama && !install ? 'https://ollama.com/download' : null };
}
/** The command typed for one model: install Ollama first when it is missing (and installable from the terminal). */
export function localModelCommand(step: LocalModelStep, modelId: string): string | null {
  if (!LOCAL_CHOICES.some(c => c.id === modelId)) return null;
  if (!step.ollama && !step.install) return null;
  return step.install ? `${step.install} && ollama pull ${modelId}` : `ollama pull ${modelId}`;
}

// ---- Finish: the Welcome chat -------------------------------------------------------

export const WELCOME_CHOICES = ['Here in Girru', 'On my phone', 'Telegram', 'WhatsApp', 'Another channel'] as const;

/** Plain words for the team, e.g. "Nora (marketing), Omar (sales) and Lina (support)". */
export function teamLine(agents: readonly { name: string; department: string | null }[], max = 6): string {
  const names = agents.slice(0, max).map(a => a.department ? `**${a.name}** (${a.department})` : `**${a.name}**`);
  if (agents.length > max) names.push(`${agents.length - max} more`);
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
export function welcomeText(ownerName: string, mainName: string, team: readonly { name: string; department: string | null }[]): string {
  const first = ownerName.trim().split(/\s+/)[0] || 'there';
  const intro = team.length
    ? `Hi ${first}, I'm ${mainName}, your Main agent. Your team is ready: ${teamLine(team)}. Everyone asks you before doing anything outside Girru.`
    : `Hi ${first}, I'm ${mainName}, your Main agent. Everyone asks you before doing anything outside Girru.`;
  return `${intro}\n\nA few quick questions, then we start. **Where do you want to talk to me?**\n\nNext, one at a time: what should I call you, should I keep the name ${mainName}, and which language you want me to use.`;
}

/**
 * Ends the setup steps. The workspace then opens on an empty new chat — no greeting
 * is seeded (START-SCREEN). Automatic project import still turns on. Repeat calls are a no-op.
 */
export async function finishFirstRun(userId: string): Promise<{ conversationId: string | null }> {
  const state = await sql().read(one<Row>('SELECT answers, completed FROM onboarding_state WHERE user_id = ?', userId));
  const a = answersOf(state?.answers);
  if (!state || a.firstRun !== true) return { conversationId: null };
  if (a.firstRunStep === 'discovery') throw Object.assign(new Error('Discovery must complete first'), {code:'discovery_required'});
  if (state.completed === 1) return { conversationId: null };
  await sql().tx(function* () {
    yield* lockName(`onboarding_state:${userId}`);
    yield* run('UPDATE onboarding_state SET completed = 1, completed_at = CURRENT_TIMESTAMP, answers = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?',
      JSON.stringify({ ...a }), userId);
  });
  if (a.firstRunDiscovery === true) await enableFirstRunAutomaticImport(userId);
  return { conversationId: null };
}
