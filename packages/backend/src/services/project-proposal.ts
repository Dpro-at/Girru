/**
 * PROJECT-CHAT-01: a project made from one folder.
 *
 * `inspectFolder` reads a folder the owner named, read only: the names at its
 * top level and a few small known files (README, package files). It never
 * follows a link, never reads a secret-looking file (.env, keys, certificates,
 * credentials) and never leaves the folder. `proposeProject` turns that into a
 * name, a description, departments (from the workspace's real list) and
 * readers (real agents). An agent may pass its own values (it read the folder
 * too); they are checked against the same lists and gaps are filled here.
 *
 * The proposal is deterministic: no model call. The model in the loop is the
 * agent that called project_propose; the New project page uses the same rules
 * without one.
 *
 * `createProjectWithProfile` / `updateProjectProfile` save the project and keep
 * its memory in step: the first department is where its memory sits, and a
 * readers list narrows who may read the project's memory (a project access
 * rule: everyone else denied, each reader allowed). An empty list means every
 * agent, with no project rule.
 */

import fs from 'node:fs';
import path from 'node:path';
import { all, sql } from '../repositories/sql-steps.js';
import { checkFolder, createProject, findProject, listProjects, patchProject, ProjectInputError, type Project } from '../repositories/chat-conversations.js';
import { GENERAL_DEPARTMENT, listDepartmentsStep, normName, upsertProjectRowStep } from '../memory/scopes/store.js';
import { projectKeyOf } from '../memory/project-keys.js';
import { redactImportText } from '../memory/import/redact.js';

const MAX_NAMES = 300;
const MAX_FILE_BYTES = 64 * 1024;
const README_CHARS = 4000;
const SMALL_LOCAL_AGENT = 'small-local-agent';

/** Files that are never read or listed: environment files, keys, certificates, credentials. */
export const SECRET_NAME = /^\.env(\..*)?$|\.(pem|key|p12|pfx|jks|keystore|crt|cer|der|asc|gpg|kdbx|ppk)$|^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$|^\.?(credentials|secrets?)(\..*)?$|^\.npmrc$|^\.netrc$|^\.pgpass$|^\.htpasswd$|^service-account.*\.json$/i;
const README = /^readme(\.(md|markdown|txt|rst))?$/i;
const PACKAGE_FILES = ['package.json', 'composer.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'pubspec.yaml', 'Gemfile', 'requirements.txt'] as const;

export interface FolderFacts {
  folder: string;
  /** The folder's own name. */
  base: string;
  /** Top-level names (folders end with "/"), secrets left out, at most 300. */
  names: string[];
  /** The README's first part, secrets redacted ('' when there is none). */
  readme: string;
  /** From package.json / composer.json / pyproject.toml / Cargo.toml (when present). */
  packageName: string;
  packageDescription: string;
  /** Dependency and keyword words, lower case (for the kinds below). */
  words: string[];
  /** What the folder looks like: code, web, mobile, backend, data, design, content, infra, docs, security. */
  kinds: string[];
}

/** Reads a regular file under `root` (no link), at most MAX_FILE_BYTES; null otherwise. */
function readSmall(root: string, name: string): string | null {
  if (SECRET_NAME.test(name) || name.includes('/') || name.includes('\\')) return null;
  const file = path.join(root, name);
  if (path.dirname(file) !== root) return null;
  // Open first (never following a link; never waiting on a pipe or device), then check what was opened.
  let fd: number;
  try { fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0)); } catch { return null; }
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) return null; // folders, pipes and devices are never read
    // Where the system has no O_NOFOLLOW (Windows), the name must still be the same plain file, not a link.
    const named = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!named || named.isSymbolicLink() || !named.isFile() || named.dev !== st.dev || named.ino !== st.ino) return null;
    const buf = Buffer.alloc(Math.min(st.size, MAX_FILE_BYTES));
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    return buf.subarray(0, n).toString('utf8');
  } finally { fs.closeSync(fd); }
}

const clean = (s: string, max: number) => redactImportText(s).text.replace(/\s+/g, ' ').trim().slice(0, max);
const tomlField = (text: string, key: string) => new RegExp(`^\\s*${key}\\s*=\\s*"([^"\\n]{1,300})"`, 'm').exec(text)?.[1] ?? '';

/** The README's title and first paragraph, without badges, links markup or code. */
export function readmeSummary(text: string): { title: string; paragraph: string } {
  const lines = text.replace(/\r\n?/g, '\n').replace(/```[\s\S]*?```/g, '').split('\n');
  let title = '';
  const para: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!title && /^#\s+/.test(line)) { title = line.replace(/^#\s+/, '').replace(/[*_`]/g, '').trim(); continue; }
    if (/^(#|!\[|\[!\[|<|---|===|\|)/.test(line)) { if (para.length) break; continue; }
    if (!line) { if (para.length) break; continue; }
    para.push(line.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, ''));
  }
  return { title: title.slice(0, 80), paragraph: para.join(' ').replace(/\s+/g, ' ').trim() };
}

const KIND_SIGNS: Record<string, RegExp> = {
  web: /^(react|next|vue|nuxt|svelte|astro|vite|angular|tailwindcss|gatsby|remix|@remix-run\/.*|webpack)$/,
  backend: /^(express|fastify|koa|nestjs|@nestjs\/core|django|flask|fastapi|laravel\/framework|rails|spring|gin)$/,
  mobile: /^(react-native|expo|flutter|@capacitor\/core|ionic)$/,
  data: /^(pandas|numpy|scipy|jupyter|scikit-learn|torch|tensorflow|polars|dbt-core)$/,
  content: /^(remotion|@remotion\/.*|contentlayer|gray-matter|marked)$/,
  security: /^(helmet|owasp|semgrep|bandit)$/,
};

/** Read-only look at a folder the owner named (see the file header for what is never read). */
export function inspectFolder(raw: string): FolderFacts {
  const root = checkFolder(raw);
  let entries: fs.Dirent[] = [];
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { throw new ProjectInputError('That folder cannot be read'); }
  const names = entries.filter((e) => !SECRET_NAME.test(e.name)).slice(0, MAX_NAMES).map((e) => (e.isDirectory() ? `${e.name}/` : e.name)).sort((a, b) => a.localeCompare(b));
  const has = (re: RegExp) => names.some((n) => re.test(n));
  const readmeName = entries.find((e) => README.test(e.name))?.name;
  const readme = readmeName ? redactImportText(readSmall(root, readmeName) ?? '').text.slice(0, README_CHARS) : '';
  let packageName = '', packageDescription = '';
  const words = new Set<string>();
  for (const f of PACKAGE_FILES) {
    if (!entries.some((e) => e.name === f)) continue;
    const text = readSmall(root, f);
    if (!text) continue;
    if (f === 'package.json' || f === 'composer.json') {
      try {
        const j = JSON.parse(text) as Record<string, unknown>;
        if (!packageName && typeof j.name === 'string') packageName = j.name;
        if (!packageDescription && typeof j.description === 'string') packageDescription = j.description;
        for (const k of ['dependencies', 'devDependencies', 'require', 'require-dev']) if (j[k] && typeof j[k] === 'object') for (const d of Object.keys(j[k] as object).slice(0, 200)) words.add(d.toLowerCase());
        if (Array.isArray(j.keywords)) for (const k of j.keywords.slice(0, 30)) if (typeof k === 'string') words.add(k.toLowerCase());
      } catch { /* not JSON: its name still counts as code */ }
    } else if (f === 'pyproject.toml' || f === 'Cargo.toml') {
      packageName ||= tomlField(text, 'name');
      packageDescription ||= tomlField(text, 'description');
      for (const m of text.matchAll(/^\s*([A-Za-z0-9_.-]{2,60})\s*=/gm)) words.add(m[1].toLowerCase());
    } else if (f === 'requirements.txt') {
      for (const line of text.split('\n').slice(0, 200)) { const m = /^\s*([A-Za-z0-9_.-]{2,60})/.exec(line); if (m) words.add(m[1].toLowerCase()); }
    } else if (f === 'pubspec.yaml') { words.add('flutter'); packageName ||= /^name:\s*([A-Za-z0-9_-]{1,80})/m.exec(text)?.[1] ?? ''; }
  }
  const kinds = new Set<string>();
  const code = PACKAGE_FILES.some((f) => names.includes(f)) || has(/^(src|lib|app|cmd|pkg)\/$/) || has(/\.(ts|tsx|js|py|go|rs|php|rb|java|kt|swift|cs|cpp|c)$/);
  if (code) kinds.add('code');
  for (const [kind, re] of Object.entries(KIND_SIGNS)) if ([...words].some((w) => re.test(w))) kinds.add(kind);
  if (has(/\.xcodeproj\/$|^android\/$|^ios\/$/)) kinds.add('mobile');
  if (has(/^(Dockerfile|docker-compose\.ya?ml|compose\.ya?ml)$|^(terraform|k8s|kubernetes|helm|ansible|infra)\/$|\.tf$/)) kinds.add('infra');
  if (has(/\.ipynb$|\.csv$|^(data|notebooks)\/$/)) kinds.add('data');
  if (has(/\.(fig|sketch|psd|ai|xd)$|^(brand|design|designs|logos?|assets)\/$/)) kinds.add('design');
  if (has(/^(posts|blog|content|social|newsletter|videos?|campaigns?)\/$/)) kinds.add('content');
  if (!code && names.length && names.every((n) => n.endsWith('/') || /\.(md|txt|pdf|docx?|rtf)$/i.test(n))) kinds.add('docs');
  return { folder: root, base: path.basename(root), names, readme, packageName: clean(packageName, 80), packageDescription: clean(packageDescription, 300), words: [...words].slice(0, 300), kinds: [...kinds] };
}

/** A readable project name from a package or folder name: "little-shop_app" → "Little shop app". */
export function readableName(raw: string): string {
  const s = raw.replace(/^@[^/]+\//, '').replace(/[-_.]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
  return (s.charAt(0).toUpperCase() + s.slice(1)).slice(0, 80);
}

/** Which department names fit which kind of folder (matched inside the department's name). */
const DEPARTMENT_WORDS: Record<string, string[]> = {
  code: ['develop', 'engineer', 'software', 'tech', 'product', 'programming'],
  web: ['web', 'frontend', 'develop', 'engineer'],
  backend: ['backend', 'develop', 'engineer'],
  mobile: ['mobile', 'app', 'develop', 'engineer'],
  data: ['data', 'analytic', 'research'],
  design: ['design', 'brand', 'creative'],
  content: ['marketing', 'content', 'social', 'media'],
  infra: ['infrastructure', 'devops', 'operations', 'platform'],
  security: ['security'],
  docs: ['research', 'operations', 'education'],
};

export interface Named { id: string; name: string }
export interface ProjectOptions { departments: Named[]; agents: Array<Named & { departmentId: string | null; primary: boolean }> }

/** The workspace's departments (General first) and agents, for the proposal and the project's settings. */
export async function projectOptions(userId: string): Promise<ProjectOptions> {
  return sql().read((function* () {
    const departments = (yield* listDepartmentsStep(userId)).map((d) => ({ id: d.id, name: d.name }));
    const rows = yield* all<{ id: string; name: string; department_id: string | null; department: string | null; is_primary: number }>('SELECT id, name, department_id, department, is_primary FROM agents_config ORDER BY is_primary DESC, name, id LIMIT 500');
    const byName = new Map(departments.map((d) => [normName(d.name), d.id]));
    const agents = rows.filter((r) => r.id !== SMALL_LOCAL_AGENT).map((r) => ({
      id: r.id, name: r.name, primary: Number(r.is_primary) === 1,
      departmentId: (r.department_id && departments.some((d) => d.id === r.department_id) ? r.department_id : null) ?? (r.department ? byName.get(normName(r.department)) ?? null : null),
    }));
    return { departments, agents };
  })());
}

export interface ProposalInput { folder: string; name?: unknown; description?: unknown; departments?: unknown; readers?: unknown }
export interface ProjectProposal {
  folder: string;
  name: string;
  description: string;
  departments: Named[];
  /** The agents that may read it; `everyone` true = every agent (no project rule). */
  readers: Named[];
  everyone: boolean;
  /** A project that already works in this folder (then nothing new is made). */
  existing: Named | null;
  /** Departments or agents the caller named that do not exist (left out). */
  unknown: string[];
  /** What the folder showed (for the agent's own check), never file contents beyond the README summary. */
  facts: { kinds: string[]; files: string[]; readme: string };
  options: ProjectOptions;
}

/** Ids or names → known entries (an id matches first, then the name, any case); the rest go to `unknown`. */
function pick(list: unknown, known: Named[], unknown: string[]): Named[] | null {
  if (list === undefined || list === null) return null;
  if (!Array.isArray(list)) throw new ProjectInputError('departments and readers must be lists');
  const out: Named[] = [];
  for (const v of list.slice(0, 100)) {
    if (typeof v !== 'string' || !v.trim()) continue;
    const hit = known.find((k) => k.id === v.trim()) ?? known.find((k) => normName(k.name) === normName(v));
    if (hit) { if (!out.some((o) => o.id === hit.id)) out.push(hit); } else unknown.push(v.trim().slice(0, 80));
  }
  return out;
}

/** Name, description, departments and readers for a folder (see the file header). */
export async function proposeProject(userId: string, input: ProposalInput): Promise<ProjectProposal> {
  if (typeof input.folder !== 'string' || !input.folder.trim()) throw new ProjectInputError('Name the project folder');
  const facts = inspectFolder(input.folder);
  const options = await projectOptions(userId);
  const unknown: string[] = [];
  const { title, paragraph } = readmeSummary(facts.readme);

  const given = typeof input.name === 'string' ? input.name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  const name = given || (title && title.length <= 60 ? title : '') || (facts.packageName ? readableName(facts.packageName) : '') || readableName(facts.base) || 'New project';
  const givenDescription = typeof input.description === 'string' ? input.description.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
  const firstSentences = (s: string) => (s.match(/^(.{20,}?[.!?])(\s|$)/)?.[1] ?? s).slice(0, 300);
  const description = givenDescription || facts.packageDescription || (paragraph ? firstSentences(paragraph) : '') || describeKinds(facts.kinds);

  let departments = pick(input.departments, options.departments, unknown);
  if (!departments?.length) {
    const words = facts.kinds.flatMap((k) => DEPARTMENT_WORDS[k] ?? []);
    departments = options.departments.filter((d) => d.id !== GENERAL_DEPARTMENT && words.some((w) => normName(d.name).includes(w))).slice(0, 3);
    if (!departments.length) departments = options.departments.filter((d) => d.id === GENERAL_DEPARTMENT);
  }
  const agents = options.agents.map((a) => ({ id: a.id, name: a.name }));
  let readers = pick(input.readers, agents, unknown);
  if (readers === null || (!readers.length && Array.isArray(input.readers) && input.readers.length)) {
    const ids = new Set(departments.map((d) => d.id));
    readers = options.agents.filter((a) => a.primary || (a.departmentId !== null && ids.has(a.departmentId))).map((a) => ({ id: a.id, name: a.name }));
  }
  const everyone = !readers.length || agents.every((a) => readers!.some((r) => r.id === a.id));
  if (everyone) readers = agents;

  const same = (await listProjects(userId)).find((p) => p.folder === facts.folder);
  return {
    folder: facts.folder, name, description, departments, readers, everyone,
    existing: same ? { id: same.id, name: same.name } : null,
    unknown: [...new Set(unknown)].slice(0, 20),
    facts: { kinds: facts.kinds, files: facts.names.slice(0, 60), readme: paragraph.slice(0, 600) },
    options,
  };
}

function describeKinds(kinds: string[]): string {
  if (kinds.includes('mobile')) return 'A mobile app.';
  if (kinds.includes('web')) return 'A web project.';
  if (kinds.includes('data')) return 'A data project.';
  if (kinds.includes('design')) return 'Design files.';
  if (kinds.includes('content')) return 'Content and media.';
  if (kinds.includes('code')) return 'A software project.';
  if (kinds.includes('docs')) return 'Documents.';
  return '';
}

/** The memory side of a project's profile: its department and who may read it. */
async function applyMemoryProfile(userId: string, p: Project, before: { departments: string[]; readers: string[] }): Promise<{ readersApplied: boolean }> {
  const key = projectKeyOf(p);
  const home = p.departments[0] ?? GENERAL_DEPARTMENT;
  if (home !== (before.departments[0] ?? GENERAL_DEPARTMENT)) {
    await sql().tx(function* () { yield* upsertProjectRowStep(userId, key, { department_id: home === GENERAL_DEPARTMENT ? null : home }, userId); });
  }
  const same = before.readers.length === p.readers.length && before.readers.every((r) => p.readers.includes(r));
  if (same) return { readersApplied: true };
  const { previewAccessChanges, applyAccessChanges } = await import('../memory/scopes/access.js');
  const scope = `project:${key}`;
  const changes: Array<Record<string, unknown>> = [];
  if (!p.readers.length) changes.push({ op: 'clear_rule', scope, agentId: null, drawerKind: 'project' });
  else {
    changes.push({ op: 'set_rule', scope, agentId: null, drawerKind: 'project', read: 'deny', write: 'deny', reason: 'Only the project readers' });
    for (const a of p.readers) changes.push({ op: 'set_rule', scope, agentId: a, drawerKind: 'project', read: 'allow', write: 'allow', reason: 'Project reader' });
  }
  for (const a of before.readers) if (!p.readers.includes(a)) changes.push({ op: 'clear_rule', scope, agentId: a, drawerKind: 'project' });
  try {
    const preview = await previewAccessChanges(userId, changes, userId);
    await applyAccessChanges(userId, changes, preview.previewHash, userId);
  } catch {
    return { readersApplied: false };
  }
  try { const { invalidateScopeTree } = await import('../memory/scopes/tree.js'); invalidateScopeTree(userId); } catch { /* the tree rebuilds on its own */ }
  return { readersApplied: true };
}

/** Readers stored as ids; the whole team is stored as [] (no project rule). */
async function readerIds(userId: string, readers: unknown): Promise<string[] | undefined> {
  if (readers === undefined) return undefined;
  const options = await projectOptions(userId);
  const unknown: string[] = [];
  const picked = pick(readers, options.agents, unknown) ?? [];
  if (unknown.length) throw new ProjectInputError(`Unknown agent: ${unknown[0]}`);
  return picked.length && !options.agents.every((a) => picked.some((r) => r.id === a.id)) ? picked.map((r) => r.id) : [];
}

async function departmentIds(userId: string, list: unknown): Promise<string[] | undefined> {
  if (list === undefined) return undefined;
  const options = await projectOptions(userId);
  const unknown: string[] = [];
  const picked = pick(list, options.departments, unknown) ?? [];
  if (unknown.length) throw new ProjectInputError(`Unknown department: ${unknown[0]}`);
  return picked.map((d) => d.id);
}

export interface ProfileInput { name?: unknown; folder?: unknown; repoUrl?: string | null; folders?: unknown; description?: unknown; departments?: unknown; readers?: unknown }

/**
 * Creates a project from a folder. A missing name or description is filled by
 * the proposal's rules. Departments and readers change who reads the project's
 * memory, so they are only what the caller passes (the chat card and New
 * project pass the confirmed proposal); left out = General and every agent.
 * Returns the project and whether its readers were applied.
 */
export async function createProjectWithProfile(userId: string, input: ProfileInput): Promise<{ project: Project; readersApplied: boolean }> {
  if (typeof input.folder !== 'string' || !input.folder.trim()) throw new ProjectInputError('Choose a working folder for this project. Use General chat without a folder.');
  const auto = await proposeProject(userId, { folder: input.folder, name: input.name, description: input.description, departments: [], readers: [] });
  const departments = (await departmentIds(userId, input.departments)) ?? [];
  const readers = (await readerIds(userId, input.readers)) ?? [];
  const project = await createProject(userId, {
    name: typeof input.name === 'string' && input.name.trim() ? input.name : auto.name,
    folder: input.folder, repoUrl: input.repoUrl, folders: input.folders,
    description: typeof input.description === 'string' ? input.description : auto.description,
    departments, readers,
  });
  const { readersApplied } = await applyMemoryProfile(userId, project, { departments: [], readers: [] });
  // M44: the project's memory files and task file are written at once, before any work in it.
  await (await import('../memory/bridge/layout.js')).autoLayout(userId, project.id).catch(() => false);
  if (!readersApplied) return { project: (await patchProject(userId, project.id, { readers: [] }))!, readersApplied };
  return { project, readersApplied };
}

/** Changes a project; a new department or readers list also changes its memory (see the file header). */
export async function updateProjectProfile(userId: string, id: string, patch: ProfileInput): Promise<{ project: Project; readersApplied: boolean } | undefined> {
  const before = await findProject(userId, id);
  if (!before) return undefined;
  const departments = await departmentIds(userId, patch.departments);
  const readers = await readerIds(userId, patch.readers);
  const project = await patchProject(userId, id, {
    name: typeof patch.name === 'string' ? patch.name : undefined,
    folder: patch.folder === null ? null : typeof patch.folder === 'string' ? patch.folder : undefined,
    repoUrl: patch.repoUrl, folders: patch.folders,
    description: patch.description === null ? null : typeof patch.description === 'string' ? patch.description : undefined,
    departments, readers,
  });
  if (!project) return undefined;
  if (departments === undefined && readers === undefined) return { project, readersApplied: true };
  const { readersApplied } = await applyMemoryProfile(userId, project, before);
  if (!readersApplied) return { project: (await patchProject(userId, id, { readers: before.readers }))!, readersApplied };
  return { project, readersApplied };
}
