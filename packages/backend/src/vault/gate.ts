/**
 * The owner gate for agents (VAULT-01 board V5).
 *
 * An agent never receives a secret by default. It asks Girru to *use* an item (Girru puts the
 * secret into a request to the item's own host, or into an SSH connection) and gets back only
 * the result, with the secret hidden. Per item the owner lists the agents that may do this:
 *   - "use":  it may use the item without asking (it still never sees it);
 *   - "ask":  each use waits for the owner (Don't allow / Allow once / Always for this agent).
 * Seeing a raw value is a separate, rare request: one time only, after the owner confirms with
 * Touch ID or the passphrase. There is no "always" for seeing. Cards are never used or seen.
 * Coding apps on MCP count as one agent ("mcp") with grants of its own.
 */
import { randomBytes } from 'node:crypto';
import { getDetails, isUnlocked, logUse, readSecret, saveDetails, touch, VaultError, worksWithHost, type GrantMode, type ItemDetails } from './store.js';

const AGENT = /^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,127}$/;
export interface Ask { id: string; agentId: string; itemId: string; itemName: string; kind: 'use' | 'see'; purpose: string; at: number }
const ASK_MS = 15 * 60_000, ONCE_MS = 10 * 60_000, LOCKED_NOTICE_MS = 5 * 60_000;
const asks = new Map<string, Ask>();
const onceTokens = new Map<string, number>(); // `${kind}:${agent}:${item}` → expiry
let lockedAsk: { agentId: string; at: number } | null = null;
let clock: () => number = () => Date.now();
export function setGateClockForTests(fn: (() => number) | null): void { clock = fn ?? (() => Date.now()); }
export function resetGateForTests(): void { asks.clear(); onceTokens.clear(); lockedAsk = null; }

const key = (kind: string, agent: string, item: string) => `${kind}:${agent}:${item}`;
function prune(now: number): void {
  for (const [id, a] of asks) if (now - a.at > ASK_MS) asks.delete(id);
  for (const [k, t] of onceTokens) if (t < now) onceTokens.delete(k);
}
const cleanPurpose = (p: unknown) => (typeof p === 'string' ? p.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200) : '');

export type GateResult =
  | { ok: true; details: ItemDetails; secret: Record<string, string>; how: 'auto' | 'once' }
  | { ok: false; waiting: true; askId: string; message: string }
  | { ok: false; waiting: false; locked?: true; message: string };

/** The lock is up: one notice for the owner ("<agent> needs the Vault"), the agent gets a plain answer. */
function lockedAnswer(agentId: string): GateResult {
  lockedAsk = { agentId, at: clock() };
  return { ok: false, waiting: false, locked: true, message: 'The Vault is locked. The owner was asked to unlock it; try again after that.' };
}
export function lockedNotice(): { agentId: string } | null {
  return lockedAsk && clock() - lockedAsk.at < LOCKED_NOTICE_MS ? { agentId: lockedAsk.agentId } : null;
}
export function clearLockedNotice(): void { lockedAsk = null; }

/** May this agent use this item now? Opens the secret only when it may. */
export function authorizeUse(agentId: unknown, itemId: unknown, purpose: unknown): GateResult {
  if (typeof agentId !== 'string' || !AGENT.test(agentId)) return { ok: false, waiting: false, message: 'Unknown agent.' };
  if (!isUnlocked()) return lockedAnswer(agentId);
  let d: ItemDetails;
  try { d = getDetails(itemId); } catch { return { ok: false, waiting: false, message: 'No such item, or it is not shared with you.' }; }
  const id = itemId as string; const now = clock(); prune(now);
  const refuse = (message: string): GateResult => { logUse({ itemId: id, agentId, action: cleanPurpose(purpose) || 'use', how: 'refused' }); return { ok: false, waiting: false, message }; };
  if (d.trashedAt) return refuse('No such item, or it is not shared with you.');
  if (d.kind === 'card') return refuse('Cards are for the owner only: agents never use them.');
  const mode: GrantMode | undefined = d.agents[agentId];
  if (!mode) return refuse('No such item, or it is not shared with you.');
  if (mode === 'use') { touch(); return { ok: true, details: d, secret: readSecret(id), how: 'auto' }; }
  const t = onceTokens.get(key('use', agentId, id));
  if (t && t >= now) { onceTokens.delete(key('use', agentId, id)); touch(); return { ok: true, details: d, secret: readSecret(id), how: 'once' }; }
  const ask = openAsk(agentId, id, d.name, 'use', purpose, now);
  logUse({ itemId: id, agentId, action: ask.purpose || 'use', how: 'waiting' });
  return { ok: false, waiting: true, askId: ask.id, message: `Waiting for the owner to allow "${d.name}". Try again after they answer.` };
}

function openAsk(agentId: string, itemId: string, itemName: string, kind: 'use' | 'see', purpose: unknown, now: number): Ask {
  for (const a of asks.values()) if (a.agentId === agentId && a.itemId === itemId && a.kind === kind) return a;
  const a: Ask = { id: randomBytes(12).toString('base64url'), agentId, itemId, itemName, kind, purpose: cleanPurpose(purpose), at: now };
  asks.set(a.id, a);
  return a;
}

/** An agent asks to see a raw value (rare). Returns the value only after the owner showed it once. */
export function requestReveal(agentId: unknown, itemId: unknown, purpose: unknown): { ok: true; secret: Record<string, string> } | { ok: false; waiting: boolean; askId?: string; message: string } {
  if (typeof agentId !== 'string' || !AGENT.test(agentId)) return { ok: false, waiting: false, message: 'Unknown agent.' };
  if (!isUnlocked()) { const r = lockedAnswer(agentId); return { ok: false, waiting: false, message: (r as { message: string }).message }; }
  let d: ItemDetails;
  try { d = getDetails(itemId); } catch { return { ok: false, waiting: false, message: 'No such item, or it is not shared with you.' }; }
  const id = itemId as string; const now = clock(); prune(now);
  if (d.trashedAt || !d.agents[agentId]) { logUse({ itemId: id, agentId, action: 'see', how: 'refused' }); return { ok: false, waiting: false, message: 'No such item, or it is not shared with you.' }; }
  if (d.kind === 'card') { logUse({ itemId: id, agentId, action: 'see', how: 'refused' }); return { ok: false, waiting: false, message: 'Cards are for the owner only: agents never see them.' }; }
  if (d.received && !d.received.canSee) { logUse({ itemId: id, agentId, action: 'see', how: 'refused' }); return { ok: false, waiting: false, message: 'This shared item can be used, not seen.' }; }
  const t = onceTokens.get(key('see', agentId, id));
  if (t && t >= now) {
    onceTokens.delete(key('see', agentId, id));
    logUse({ itemId: id, agentId, action: cleanPurpose(purpose) || 'see', how: 'see' });
    return { ok: true, secret: readSecret(id) };
  }
  const ask = openAsk(agentId, id, d.name, 'see', purpose, now);
  return { ok: false, waiting: true, askId: ask.id, message: `Asked the owner to show "${d.name}" once. Try again after they answer.` };
}

export function listAsks(): Ask[] { prune(clock()); return [...asks.values()].sort((a, b) => a.at - b.at); }

/**
 * The owner answers. For "use": deny | once | always. For "see": deny | show (the caller has
 * already confirmed the owner with Touch ID or the passphrase).
 */
export function answerAsk(askId: unknown, answer: unknown, ownerConfirmed = false): { done: true } {
  const a = typeof askId === 'string' ? asks.get(askId) : undefined;
  if (!a) throw new VaultError('not_found', 'That request is no longer waiting');
  const now = clock();
  if (answer === 'deny') { asks.delete(a.id); logUse({ itemId: a.itemId, agentId: a.agentId, action: a.purpose || a.kind, how: 'denied' }); return { done: true }; }
  if (a.kind === 'use' && answer === 'once') { onceTokens.set(key('use', a.agentId, a.itemId), now + ONCE_MS); asks.delete(a.id); logUse({ itemId: a.itemId, agentId: a.agentId, action: a.purpose || 'use', how: 'once' }); return { done: true }; }
  if (a.kind === 'use' && answer === 'always') {
    const d = getDetails(a.itemId);
    saveDetails(a.itemId, { ...d, agents: { ...d.agents, [a.agentId]: 'use' } });
    asks.delete(a.id); logUse({ itemId: a.itemId, agentId: a.agentId, action: a.purpose || 'use', how: 'always' });
    return { done: true };
  }
  if (a.kind === 'see' && answer === 'show') {
    if (!ownerConfirmed) throw new VaultError('not_allowed', 'Confirm with Touch ID or the passphrase');
    onceTokens.set(key('see', a.agentId, a.itemId), now + ONCE_MS); asks.delete(a.id);
    return { done: true };
  }
  throw new VaultError('bad_input', 'Not an answer to this request');
}

/** The owner sets what one agent may do with one item (null = take it off). */
export function setAgentGrant(itemId: unknown, agentId: unknown, mode: unknown): ItemDetails {
  if (typeof agentId !== 'string' || !AGENT.test(agentId)) throw new VaultError('bad_input', 'Pick an agent');
  if (mode !== null && mode !== 'use' && mode !== 'ask') throw new VaultError('bad_input', 'Pick use, ask or none');
  const d = getDetails(itemId);
  if (d.kind === 'card' && mode !== null) throw new VaultError('not_allowed', 'Cards can’t be used by agents');
  const agents = { ...d.agents };
  if (mode === null) delete agents[agentId]; else agents[agentId] = mode;
  const next = { ...d, agents, updatedAt: new Date(clock()).toISOString() };
  saveDetails(itemId as string, next);
  for (const k of [...onceTokens.keys()]) if (k.endsWith(`:${agentId}:${itemId}`)) onceTokens.delete(k);
  return next;
}

/** Items this agent may use: names, kinds and hosts only. */
export function itemsForAgent(agentId: string, list: Array<{ id: string } & ItemDetails>): Array<{ id: string; name: string; kind: string; host: string; mode: GrantMode }> {
  return list.filter((d) => !d.trashedAt && d.kind !== 'card' && d.agents[agentId])
    .map((d) => ({ id: d.id, name: d.name, kind: d.kind, host: worksWithHost(d), mode: d.agents[agentId] }));
}
