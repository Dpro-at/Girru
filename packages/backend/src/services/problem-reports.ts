/**
 * Report a problem (boards RP1–RP3). A signed-in person links their own GitHub
 * account once (device flow of the Girru reports GitHub App) and sends a
 * problem report as an issue in the public reports repository, which keeps its
 * own numbers (shown as R-<n>) apart from the project's own issues.
 *
 * What is sent is built and cleaned here, on this computer: keys, tokens,
 * passwords, emails, phone numbers, home folders and IP addresses are removed,
 * long lines are cut, and nothing is sent without a preview the person saw
 * (one-use preview id). Our servers are not involved: the report goes from this
 * computer to GitHub with the person's own GitHub sign-in, which is kept
 * encrypted in the credential store. Agents may prepare a draft; only the
 * person sends it from the window.
 */
import { randomUUID } from 'node:crypto';
import { redactImportText } from '../memory/import/redact.js';
import { getCredentialManager } from '../credentials/manager.js';
import { getCredentialStorage } from '../credentials/storage.js';
import { CredentialType } from '../credentials/types.js';

export const SKILL_ID = 'girru-problem-reports';
const API = 'https://api.github.com';
const LOGIN = 'https://github.com/login';
const REPO_RE = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
/** The reports repository; GIRRU_REPORTS_REPO may point a test build elsewhere. */
export const reportsRepo = () => { const r = process.env.GIRRU_REPORTS_REPO?.trim(); return r && REPO_RE.test(r) ? r : 'Dpro-at/girru-reports'; };
/** The public client id of the Girru reports GitHub App (device flow; no secret is used or kept). */
const BUILT_IN_CLIENT_ID = '';
export const clientId = () => { const v = process.env.GIRRU_REPORTS_GITHUB_CLIENT_ID?.trim() || BUILT_IN_CLIENT_ID; return /^[A-Za-z0-9._-]{8,64}$/.test(v) ? v : ''; };

export class ProblemReportError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

type Res = { ok: boolean; status: number; url?: string; json(): Promise<unknown> };
type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }) => Promise<Res>;
let fetcher: Fetch = (url, init) => fetch(url, { ...init, redirect: 'error' });
let clock = () => Date.now();
/** Tests only: a fake GitHub and clock; clears every in-memory state. */
export function setProblemReportsForTests(f: Fetch | null, now?: () => number) {
  fetcher = f ?? ((url, init) => fetch(url, { ...init, redirect: 'error' }));
  clock = now ?? (() => Date.now());
  links.clear(); previews.clear(); sent.clear(); drafts.clear();
}

const record = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v : '').replace(/\r\n?/g, '\n').slice(0, max);

// ---------------------------------------------------------------- cleaning

const HOME_RE = /(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)[^/\\\s"'`]+/g;
const IPV4_RE = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;
const IPV6_RE = /\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b/gi;
const LONG_SECRET_RE = /\b[A-Za-z0-9+/_=-]{40,}\b/g;
const KEEP_IP = new Set(['127.0.0.1', '0.0.0.0']);

/** The text with private parts replaced by `[removed: …]`, and how many were removed. */
export function cleanText(input: string): { text: string; removed: number } {
  const r = redactImportText(input, { emails: true, phones: true });
  let removed = r.total;
  let text = r.text.replace(/\[REDACTED:([a-z_]+)\]/g, (_m, t: string) => `[removed: ${t.replace(/_/g, ' ')}]`);
  const swap = (re: RegExp, label: string, keep?: (m: string) => boolean) => {
    text = text.replace(re, (m) => { if (keep?.(m)) return m; removed++; return `[removed: ${label}]`; });
  };
  swap(HOME_RE, 'home folder');
  swap(IPV4_RE, 'ip address', (m) => KEEP_IP.has(m));
  swap(IPV6_RE, 'ip address');
  swap(LONG_SECRET_RE, 'long code');
  return { text, removed };
}

// ---------------------------------------------------------------- building

export type ReportInput = {
  what: string; page: string; version: string; system: string;
  errors: string[]; log: string[]; includeErrors: boolean; includeLog: boolean;
};

export function readInput(body: unknown): ReportInput {
  const b = record(body) ? body : {};
  const list = (v: unknown, n: number, each: number) => (Array.isArray(v) ? v : []).slice(-n).map((x) => str(x, each)).filter(Boolean);
  const input: ReportInput = {
    what: str(b.what, 4000).trim(),
    page: str(b.page, 40).replace(/[^A-Za-z0-9 ._›/-]/g, ''),
    version: str(b.version, 40).replace(/[^A-Za-z0-9 ._+-]/g, ''),
    system: str(b.system, 80).replace(/[^A-Za-z0-9 ._()+,-]/g, ''),
    errors: list(b.errors, 20, 1000),
    log: list(b.log, 400, 400),
    includeErrors: b.includeErrors !== false,
    includeLog: b.includeLog !== false,
  };
  if (input.what.length < 3) throw new ProblemReportError(400, 'report_what_missing');
  return input;
}

const fence = (s: string) => s.replace(/```/g, "'''");

/** The issue exactly as it will be sent: title, Markdown body, and how many parts were removed. */
export function buildReport(input: ReportInput): { title: string; body: string; removed: number } {
  let removed = 0;
  const clean = (s: string) => { const c = cleanText(s); removed += c.removed; return c.text; };
  const what = clean(input.what);
  const first = what.split('\n').find((l) => l.trim())?.trim() ?? 'Problem report';
  const title = first.length > 80 ? `${first.slice(0, 77)}…` : first;
  const parts = [
    '### What happened', fence(what), '',
    '### Where',
    `- Page: ${input.page || 'unknown'}`,
    `- Girru: ${input.version || 'unknown'}${input.system ? ` · ${input.system}` : ''}`,
  ];
  if (input.includeErrors && input.errors.length) parts.push('', '### Errors', '```text', ...input.errors.map((e) => fence(clean(e))), '```');
  if (input.includeLog && input.log.length) parts.push('', '<details><summary>Log of the last 10 minutes (cleaned)</summary>', '', '```text', ...input.log.map((l) => fence(clean(l))), '```', '', '</details>');
  parts.push('', '<sub>Sent from Girru. Cleaned on the sender’s computer: keys, passwords, emails, home folders and IP addresses are removed.</sub>');
  return { title, body: parts.join('\n'), removed };
}

// ---------------------------------------------------------------- GitHub sign-in

type Stored = { token: string; login: string };
async function stored(userId: string): Promise<{ id: string; value: Stored } | null> {
  const storage = getCredentialStorage();
  await storage.initialize();
  const rows = (await storage.getByUser(userId)).filter((c) => c.skillId === SKILL_ID);
  for (const row of rows) {
    try { const v = JSON.parse(await storage.decrypt(row)); if (typeof v?.token === 'string' && typeof v?.login === 'string') return { id: row.id, value: v }; } catch { /* next */ }
  }
  return null;
}
async function forget(userId: string) {
  const storage = getCredentialStorage();
  await storage.initialize();
  for (const row of (await storage.getByUser(userId)).filter((c) => c.skillId === SKILL_ID)) await storage.delete(row.id);
}
async function keep(userId: string, value: Stored) {
  await forget(userId);
  await getCredentialManager().create({ name: `${SKILL_ID}:${userId}`, type: CredentialType.OAUTH_TOKEN, value: JSON.stringify(value), skillId: SKILL_ID, userId, description: 'GitHub sign-in for problem reports' });
}

const headers = (token?: string): Record<string, string> => ({ Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Girru', ...(token ? { Authorization: `Bearer ${token}` } : {}) });
async function call(url: string, method: string, token?: string, body?: unknown): Promise<{ status: number; data: unknown }> {
  let r: Res;
  try {
    r = await fetcher(url, { method, headers: { ...headers(token), ...(url.startsWith(LOGIN) ? { Accept: 'application/json' } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15_000) });
  } catch { throw new ProblemReportError(503, 'github_unreachable'); }
  return { status: r.status, data: await r.json().catch(() => null) };
}

const links = new Map<string, { device: string; until: number }>();

export async function linkStatus(userId: string) {
  const s = await stored(userId);
  return { ready: !!clientId(), repo: reportsRepo(), linked: s ? { login: s.value.login } : null };
}

/** Starts the GitHub device flow: the person types `code` at `url`. */
export async function startLink(userId: string) {
  const id = clientId();
  if (!id) throw new ProblemReportError(503, 'reports_not_ready');
  const { status, data } = await call(`${LOGIN}/device/code`, 'POST', undefined, { client_id: id });
  if (status !== 200 || !record(data) || typeof data.device_code !== 'string' || typeof data.user_code !== 'string') throw new ProblemReportError(502, 'github_refused');
  const expiresIn = Math.min(Number(data.expires_in) || 900, 900);
  links.set(userId, { device: data.device_code, until: clock() + expiresIn * 1000 });
  const url = typeof data.verification_uri === 'string' && data.verification_uri.startsWith('https://github.com/') ? data.verification_uri : 'https://github.com/login/device';
  return { code: data.user_code, url, expiresIn, interval: Math.max(5, Number(data.interval) || 5) };
}

/** One check of the device flow: waiting, linked or stopped. */
export async function pollLink(userId: string): Promise<{ state: 'waiting' | 'stopped' } | { state: 'linked'; login: string }> {
  const flow = links.get(userId);
  if (!flow || clock() > flow.until) { links.delete(userId); return { state: 'stopped' }; }
  const { data } = await call(`${LOGIN}/oauth/access_token`, 'POST', undefined, { client_id: clientId(), device_code: flow.device, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' });
  if (record(data) && typeof data.access_token === 'string') {
    links.delete(userId);
    const me = await call(`${API}/user`, 'GET', data.access_token);
    const login = record(me.data) && typeof me.data.login === 'string' ? me.data.login : '';
    if (me.status !== 200 || !/^[A-Za-z0-9-]{1,39}$/.test(login)) throw new ProblemReportError(502, 'github_refused');
    await keep(userId, { token: data.access_token, login });
    return { state: 'linked', login };
  }
  const error = record(data) ? data.error : undefined;
  if (error === 'authorization_pending' || error === 'slow_down') return { state: 'waiting' };
  links.delete(userId);
  return { state: 'stopped' };
}

export async function unlink(userId: string) { links.delete(userId); await forget(userId); return { linked: null }; }

// ---------------------------------------------------------------- preview and send

const previews = new Map<string, { userId: string; input: ReportInput; until: number }>();
const sent = new Map<string, number[]>();
export const SEND_LIMIT = 5;

/** What will be sent, and a one-use id that sending needs (valid 30 minutes). */
export function preview(userId: string, input: ReportInput) {
  for (const [k, v] of previews) if (v.until < clock()) previews.delete(k);
  const id = randomUUID();
  previews.set(id, { userId, input, until: clock() + 30 * 60_000 });
  return { previewId: id, repo: reportsRepo(), ...buildReport(input) };
}

export async function send(userId: string, previewId: unknown) {
  const p = typeof previewId === 'string' ? previews.get(previewId) : undefined;
  if (!p || p.userId !== userId || p.until < clock()) throw new ProblemReportError(409, 'report_preview_needed');
  const s = await stored(userId);
  if (!s) throw new ProblemReportError(403, 'github_link_needed');
  const recent = (sent.get(userId) ?? []).filter((t) => clock() - t < 3_600_000);
  if (recent.length >= SEND_LIMIT) throw new ProblemReportError(429, 'report_limit');
  previews.delete(previewId as string);
  const { title, body } = buildReport(p.input);
  const { status, data } = await call(`${API}/repos/${reportsRepo()}/issues`, 'POST', s.value.token, { title, body });
  if (status === 401) { await forget(userId); throw new ProblemReportError(403, 'github_link_needed'); }
  if (status !== 201 || !record(data) || typeof data.number !== 'number') throw new ProblemReportError(502, status === 403 || status === 404 || status === 410 ? 'reports_closed' : 'github_refused');
  sent.set(userId, [...recent, clock()]);
  drafts.delete(userId);
  return { id: `R-${data.number}`, url: `https://github.com/${reportsRepo()}/issues/${data.number}` };
}

/** The person's own reports in the reports repository, newest first. */
export async function mine(userId: string) {
  const s = await stored(userId);
  if (!s) return { linked: null, items: [] };
  const { status, data } = await call(`${API}/repos/${reportsRepo()}/issues?creator=${encodeURIComponent(s.value.login)}&state=all&per_page=20`, 'GET', s.value.token);
  if (status === 401) { await forget(userId); return { linked: null, items: [] }; }
  const rows = status === 200 && Array.isArray(data) ? data.filter(record).filter((x) => !x.pull_request && typeof x.number === 'number') : [];
  return {
    linked: { login: s.value.login },
    items: rows.map((x) => ({ id: `R-${x.number}`, title: str(x.title, 200), open: x.state === 'open', url: `https://github.com/${reportsRepo()}/issues/${x.number}`, createdAt: str(x.created_at, 40) })),
  };
}

// ---------------------------------------------------------------- drafts (agents)

const drafts = new Map<string, { what: string; page: string; at: number }>();
/** An agent's draft for the person to see, change and send in the window. Never sent from here. */
export function saveDraft(userId: string, body: unknown) {
  const b = record(body) ? body : {};
  const what = str(b.what, 4000).trim();
  if (what.length < 3) throw new ProblemReportError(400, 'report_what_missing');
  drafts.set(userId, { what, page: str(b.page, 40).replace(/[^A-Za-z0-9 ._›/-]/g, ''), at: clock() });
  return { saved: true };
}
export function readDraft(userId: string) {
  const d = drafts.get(userId);
  if (!d || clock() - d.at > 24 * 3_600_000) { drafts.delete(userId); return { draft: null }; }
  return { draft: { what: d.what, page: d.page } };
}
export function dropDraft(userId: string) { drafts.delete(userId); return { draft: null }; }
