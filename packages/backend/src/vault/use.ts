/**
 * Using a Vault item without seeing it (VAULT-01 board V5).
 *
 * Girru puts the secret in and gives back only the result, with every copy of the secret
 * hidden. Requests go only to the item's own host over HTTPS (no redirects followed); SSH goes
 * only to the item's own host. The gate (gate.ts) decides first.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { authorizeUse, type GateResult } from './gate.js';
import { logUse, worksWithHost, type ItemDetails } from './store.js';
import { dataPath } from '../config/data-root.js';

const MAX_OUT = 1024 * 1024;
const HIDDEN = '[hidden by the Vault]';

/** Hides every copy of the secret values (plain, base64, URL-encoded) in a text. */
export function hideSecrets(text: string, secret: Record<string, string>): string {
  let out = text;
  for (const raw of Object.values(secret)) {
    if (!raw || raw.length < 4) continue;
    const forms = new Set([raw, Buffer.from(raw).toString('base64'), Buffer.from(raw).toString('base64url'), encodeURIComponent(raw), JSON.stringify(raw).slice(1, -1)]);
    for (const line of raw.split('\n')) if (line.trim().length >= 16) forms.add(line.trim());
    for (const f of forms) if (f.length >= 4) out = out.split(f).join(HIDDEN);
  }
  return out;
}

type Place = 'bearer' | 'header' | 'basic' | 'query';
function defaultPlace(d: ItemDetails): { place: Place; name?: string } {
  if (d.kind === 'login') return { place: 'basic' };
  const p = (d.fields.provider ?? '').toLowerCase();
  if (p === 'anthropic' || p === 'claude') return { place: 'header', name: 'x-api-key' };
  if (p === 'gemini' || p === 'google') return { place: 'header', name: 'x-goog-api-key' };
  return { place: 'bearer' };
}
const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/;
const BLOCKED_HEADERS = new Set(['host', 'authorization', 'cookie', 'proxy-authorization', 'content-length', 'connection', 'transfer-encoding']);

export interface HttpUse { itemId: unknown; url: unknown; method?: unknown; headers?: unknown; body?: unknown; place?: unknown; name?: unknown; purpose?: unknown }
export type UseAnswer = { ok: true; text: string; data?: unknown } | { ok: false; waiting?: boolean; locked?: boolean; message: string };

function gateAnswer(g: GateResult): UseAnswer | null {
  if (g.ok) return null;
  return { ok: false, waiting: g.waiting, locked: 'locked' in g ? g.locked : undefined, message: g.message };
}

/** An HTTPS request to the item's own host with the secret put in by Girru. */
export async function useHttp(agentId: string, a: HttpUse, fetchImpl: typeof fetch = fetch): Promise<UseAnswer> {
  let url: URL;
  try { url = new URL(String(a.url)); } catch { return { ok: false, message: 'Give a full https:// address.' }; }
  const method = typeof a.method === 'string' ? a.method.toUpperCase() : 'GET';
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return { ok: false, message: 'Use GET, POST, PUT, PATCH or DELETE.' };
  const purpose = typeof a.purpose === 'string' && a.purpose ? a.purpose : `${method} ${url.hostname}`;
  const g = authorizeUse(agentId, a.itemId, purpose);
  const stop = gateAnswer(g); if (stop || !g.ok) return stop!;
  const { details: d, secret } = g;
  if (!['aikey', 'token', 'login'].includes(d.kind)) return { ok: false, message: `A ${d.kind} item is not sent over the web.` };
  const host = worksWithHost(d);
  if (url.protocol !== 'https:' || !host || url.hostname.toLowerCase() !== host || url.username || url.password) {
    logUse({ itemId: a.itemId as string, agentId, action: `${method} ${url.hostname}`, how: 'refused' });
    return { ok: false, message: `This item may only be sent to https://${host || '(no site set)'}.` };
  }
  // The address goes out to the item's own host as stored by the owner; only the path, query and port the agent gave
  // are kept (the host check above already refused any other host).
  // Never re-parse the path as a relative address ("//other.host/x" would change the host).
  const out = new URL(`https://${host}`);
  out.port = url.port; out.pathname = url.pathname; out.search = url.search;
  if (out.protocol !== 'https:' || out.hostname.toLowerCase() !== host) return { ok: false, message: `This item may only be sent to https://${host}.` };
  url = out;
  const headers: Record<string, string> = {};
  if (a.headers !== undefined) {
    if (!a.headers || typeof a.headers !== 'object' || Array.isArray(a.headers)) return { ok: false, message: 'headers is an object of names and values.' };
    for (const [k, v] of Object.entries(a.headers as Record<string, unknown>)) {
      if (!HEADER_NAME.test(k) || BLOCKED_HEADERS.has(k.toLowerCase()) || typeof v !== 'string' || v.length > 2000) return { ok: false, message: `The header ${k} can’t be set.` };
      headers[k] = v;
    }
  }
  const value = secret.key ?? secret.value ?? secret.password ?? '';
  const chosen = a.place === undefined ? defaultPlace(d) : { place: a.place as Place, name: typeof a.name === 'string' ? a.name : undefined };
  if (chosen.place === 'bearer') headers.Authorization = `Bearer ${value}`;
  else if (chosen.place === 'basic') headers.Authorization = `Basic ${Buffer.from(`${d.fields.user ?? ''}:${value}`).toString('base64')}`;
  else if (chosen.place === 'header') {
    if (!chosen.name || !HEADER_NAME.test(chosen.name) || BLOCKED_HEADERS.has(chosen.name.toLowerCase())) return { ok: false, message: 'Name the header for the key.' };
    headers[chosen.name] = value;
  } else if (chosen.place === 'query') {
    if (!chosen.name || !/^[A-Za-z0-9_-]{1,64}$/.test(chosen.name)) return { ok: false, message: 'Name the query part for the key.' };
    url.searchParams.set(chosen.name, value);
  } else return { ok: false, message: 'place is bearer, header, basic or query.' };
  let body: string | undefined;
  if (a.body !== undefined) {
    if (typeof a.body !== 'string' || a.body.length > MAX_OUT) return { ok: false, message: 'body is text up to 1 MB.' };
    body = a.body;
  }
  logUse({ itemId: a.itemId as string, agentId, action: purpose, how: g.how });
  try {
    const r = await fetchImpl(url, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(30_000) });
    const buf = Buffer.from(await r.arrayBuffer());
    const text = hideSecrets(buf.subarray(0, MAX_OUT).toString('utf8'), secret);
    return { ok: true, text: `HTTP ${r.status}${buf.length > MAX_OUT ? ' (cut at 1 MB)' : ''}\n${text}`, data: { status: r.status } };
  } catch (e) {
    return { ok: false, message: hideSecrets(`The request failed: ${(e as Error).message}`, secret) };
  }
}

/** One command over SSH to the item's own host, with the item's key. */
export async function useSsh(agentId: string, a: { itemId: unknown; command: unknown; purpose?: unknown }, run: typeof execFile = execFile): Promise<UseAnswer> {
  if (typeof a.command !== 'string' || !a.command.trim() || a.command.length > 4000) return { ok: false, message: 'Give the command to run.' };
  const g = authorizeUse(agentId, a.itemId, typeof a.purpose === 'string' && a.purpose ? a.purpose : `ssh: ${a.command.slice(0, 80)}`);
  const stop = gateAnswer(g); if (stop || !g.ok) return stop!;
  const { details: d, secret } = g;
  if (d.kind !== 'ssh') return { ok: false, message: 'This item is not an SSH key.' };
  const host = (d.fields.host ?? '').trim(), user = (d.fields.user ?? '').trim();
  if (!/^[A-Za-z0-9.-]{1,253}$/.test(host) || !/^[A-Za-z0-9._-]{1,64}$/.test(user)) return { ok: false, message: 'Set the host and user name of this SSH item first.' };
  logUse({ itemId: a.itemId as string, agentId, action: `ssh ${host}`, how: g.how });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-vault-'));
  const keyFile = path.join(tmp, 'id');
  try {
    fs.chmodSync(tmp, 0o700);
    fs.writeFileSync(keyFile, `${(secret.privateKey ?? '').trim()}\n`, { mode: 0o600 });
    const known = dataPath('vault', 'known_hosts');
    const args = ['-i', keyFile, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', `UserKnownHostsFile=${known}`, '-o', 'ConnectTimeout=15', `${user}@${host}`, '--', a.command];
    const out = await new Promise<{ code: number; text: string }>((resolve) => {
      run('ssh', args, { timeout: 60_000, maxBuffer: MAX_OUT }, (err, stdout, stderr) => {
        resolve({ code: err ? (typeof (err as { code?: unknown }).code === 'number' ? (err as { code: number }).code : 1) : 0, text: `${stdout ?? ''}${stderr ? `\n${stderr}` : ''}` });
      });
    });
    return { ok: out.code === 0, ...(out.code === 0 ? { text: hideSecrets(out.text, secret) } : { message: hideSecrets(`Exit ${out.code}\n${out.text}`, secret) }) } as UseAnswer;
  } finally {
    try { fs.writeFileSync(keyFile, Buffer.alloc(64)); } catch { /* gone */ }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
