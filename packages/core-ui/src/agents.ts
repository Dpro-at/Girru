import { SessionFailure } from './session-failure';
import { createSuggestionAdapter, validatedDisplayName } from './naming';
import type { NamingLanguage } from './naming';
import type { SessionClient, WireResponse } from './session';
import { orgFields, type Placed } from './org-contract.js';
import { tr } from './i18n';

export type AgentProfile = { role?: 'main' | 'manager' | 'specialist' | 'evaluator' | null; department?: string | null; description?: string; emoji?: string; isPrimary?: boolean; model?: string; provider?: string;
  /** AGENTS-ORG-01: the owner's choice (null: Girru places it), whose sub-agent it is, its manager in the chart and how it got there. */
  reportsTo?: string | null; subAgentOf?: string | null; manager?: string | null; placed?: Placed };
export type PublicAgent = Readonly<{ id: string; version: number } & AgentProfile & ({ name: string; nameUnavailable?: never } | { name?: never; nameUnavailable: true })>;
const ROLES = ['main', 'manager', 'specialist', 'evaluator'];
/** Profile fields shown on the team page and the agent card (all optional, bounded). */
export function agentProfile(x: Record<string, unknown>): AgentProfile {
  return {
    ...(x.role === null || ROLES.includes(x.role as string) ? { role: x.role as AgentProfile['role'] } : {}),
    ...(x.department === null || (typeof x.department === 'string' && /^[a-z0-9][a-z0-9 _-]{0,63}$/.test(x.department)) ? { department: x.department as string | null } : {}),
    ...(typeof x.description === 'string' ? { description: x.description.slice(0, 1000) } : {}),
    ...(typeof x.emoji === 'string' && [...x.emoji].length <= 4 ? { emoji: x.emoji } : {}),
    ...(typeof x.isPrimary === 'boolean' ? { isPrimary: x.isPrimary } : {}),
    ...(typeof x.model === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:\/-]{0,127}$/.test(x.model) ? { model: x.model } : {}),
    ...(typeof x.provider === 'string' && /^[a-z][a-z-]{0,19}$/.test(x.provider) ? { provider: x.provider } : {}),
    ...orgFields(x),
  };
}
export type AgentRequest = { method: 'GET'; path: string } | { method: 'PUT'; path: string; body: { name: string; expectedVersion: number } | { expectedVersion: number; role?: string | null; department?: string | null; description?: string } };
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
import { validAgentId } from './agent-id.js';
export { validAgentId } from './agent-id.js';
export const validVersion = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) > 0;
export function publicAgent(x: unknown): PublicAgent {
  if (!record(x) || !validAgentId(x.id) || !validVersion(x.version)) throw Error('Invalid agent response');
  const profile = agentProfile(x);
  return Object.freeze(typeof x.name === 'string' && validatedDisplayName(x.name) === x.name && x.nameUnavailable !== true
    ? { id: x.id, name: x.name, version: x.version, ...profile }
    : { id: x.id, version: x.version, nameUnavailable: true as const, ...profile });
}
export function agentResponse(path: string, response: WireResponse): WireResponse {
  if (path !== '/api/agents' && !/^\/api\/agents\/[^/]+$/.test(path) || path === '/api/agents/name-suggestion') return response;
  const b = response.body;
  if (response.status === 200) {
    if (!record(b)) throw Error('Invalid agent response');
    // DELETE /api/agents/:id answers { success: true } without an agent.
    if (path !== '/api/agents' && b.success === true && b.agent === undefined) return { status: 200, body: { success: true } };
    if (path === '/api/agents') {
      if (!Array.isArray(b.agents) || b.agents.length > 10000) throw Error('Invalid agent list');
      const agents = b.agents.map(publicAgent);
      if (new Set(agents.map(a => a.id)).size !== agents.length) throw Error('Duplicate agent');
      return { status: 200, body: { agents } };
    }
    const agent = publicAgent(b.agent);
    if (agent.id !== path.slice('/api/agents/'.length)) throw Error('Agent mismatch');
    return { status: 200, body: { agent } };
  }
  const code = record(b) ? b.code : undefined;
  if (response.status === 409 && code === 'version_conflict') {
    const agent = publicAgent((b as Record<string, unknown>).agent);
    if (agent.id !== path.slice('/api/agents/'.length) || (b as Record<string, unknown>).currentVersion !== agent.version) throw Error('Invalid conflict');
    return { status: 409, body: { code, currentVersion: agent.version, agent } };
  }
  return { status: response.status, body: (response.status === 409 && code === 'name_taken') || (response.status === 400 && ['invalid_version', 'invalid_model'].includes(code as string)) || (response.status === 403 && code === 'reserved_agent') ? { code } : null };
}
export type AgentsState = Readonly<{
  agents: readonly PublicAgent[]; selected?: PublicAgent; draft: string;
  phase: 'idle' | 'listing' | 'reading' | 'ready' | 'generating' | 'saving' | 'saved' | 'review' | 'unknown' | 'reconciling' | 'error' | 'denied';
  notice?: string; needsReview: boolean; unknown: boolean; refreshRequired: boolean; owner: boolean;
}>;
type Attempt = { name: string };
// Per injected client/account, retained across destination remounts; never persisted.
const ledgers = new WeakMap<SessionClient, Map<string, Attempt>>();
export class AgentsController {
  #state: AgentsState = Object.freeze({ agents: [], draft: '', phase: 'idle', needsReview: false, unknown: false, refreshRequired: false, owner: false });
  #listeners = new Set<() => void>();
  #disposed = false; #ticket = 0; #abort?: AbortController; #identity = ''; #unsubscribe: () => void;
  #ledger: Map<string, Attempt>;
  constructor(readonly client: SessionClient) {
    this.#ledger = ledgers.get(client) ?? new Map(); ledgers.set(client, this.#ledger);
    this.#unsubscribe = client.subscribe(this.#sync); this.#sync();
  }
  getSnapshot = () => this.#state;
  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn); }; };
  #publish(patch: Partial<AgentsState>) { this.#state = Object.freeze({ ...this.#state, ...patch }); this.#listeners.forEach(fn => fn()); }
  #sync = () => {
    const s = this.client.getSnapshot(); const identity = `${s.mode}:${s.epoch}:${s.phase}:${s.user?.id ?? ''}:${s.user?.role ?? ''}`;
    if (identity === this.#identity) return;
    this.#identity = identity; this.#invalidate();
    this.#publish({ agents: [], selected: undefined, draft: '', phase: s.phase === 'authenticated' ? 'idle' : 'denied', needsReview: false, unknown: false, refreshRequired: false, notice: undefined, owner: s.phase === 'authenticated' && s.user?.role === 'owner' });
  };
  #invalidate() { this.#ticket++; this.#abort?.abort(); }
  #begin(phase: AgentsState['phase']) { this.#invalidate(); this.#abort = new AbortController(); this.#publish({ phase, notice: undefined }); return this.#ticket; }
  #key(id: string) { return `${this.client.getSnapshot().mode}:${this.client.getSnapshot().user?.id ?? ''}:${id}`; }
  #active() { return !this.#disposed && this.client.getSnapshot().phase === 'authenticated'; }
  #busy() { return ['listing', 'reading', 'saving', 'reconciling'].includes(this.#state.phase); }
  #fail(status?: number) {
    if (status === 401 || status === 403) this.#publish({ agents: [], selected: undefined, draft: '', phase: 'denied', needsReview: false, unknown: false, refreshRequired: false, notice: tr('agents-text.accessDeniedReadAgain') });
    else this.#publish({ phase: 'error', notice: tr('agents-text.readUnavailable') });
  }
  dispose() { this.#disposed = true; this.#invalidate(); this.#unsubscribe(); this.#publish({ agents: [], selected: undefined, draft: '', owner: false, phase: 'denied', notice: undefined, needsReview: false, unknown: false, refreshRequired: false }); }
  async list() {
    if (!this.#active() || this.#busy()) return;
    const ticket = this.#begin('listing'); this.#publish({ agents: [], selected: undefined, draft: '', unknown: false, refreshRequired: false, needsReview: false });
    try {
      const r = await this.client.request({ method: 'GET', path: '/api/agents' }, this.#abort!.signal);
      if (ticket !== this.#ticket) return;
      if (r.status !== 200) return this.#fail(r.status);
      const b = agentResponse('/api/agents', r).body as { agents: PublicAgent[] };
      this.#publish({ agents: Object.freeze(b.agents), phase: 'ready' });
    } catch { if (ticket === this.#ticket) this.#fail(); }
  }
  async select(id: string) {
    if (!this.#active() || !validAgentId(id)) return;
    const ticket = this.#begin('reading'); this.#publish({ selected: undefined, draft: '', unknown: false, refreshRequired: false, needsReview: false });
    try {
      const r = await this.client.request({ method: 'GET', path: `/api/agents/${id}` }, this.#abort!.signal);
      if (ticket !== this.#ticket) return;
      if (r.status !== 200) return this.#fail(r.status);
      const a = publicAgent((r.body as { agent: unknown }).agent); if (a.id !== id) throw Error();
      const pending = this.#ledger.get(this.#key(id));
      this.#publish({ selected: a, draft: pending?.name ?? a.name ?? '', phase: pending ? 'unknown' : 'ready', unknown: !!pending,
        notice: pending ? tr('agents-text.earlierSaveUnconfirmed') : a.nameUnavailable ? tr('agents-text.nameUnavailableDisabled') : undefined });
    } catch { if (ticket === this.#ticket) this.#fail(); }
  }
  edit(draft: string) {
    if (!this.#state.owner || !this.#state.selected || this.#state.selected.nameUnavailable || this.#busy() || this.#state.unknown) return;
    this.#invalidate(); this.#publish({ draft, phase: this.#state.needsReview ? 'review' : 'ready' });
  }
  cancel() {
    if (!this.#state.selected || this.#state.selected.nameUnavailable || this.#busy() || this.#state.unknown) return;
    this.#invalidate(); this.#publish({ draft: this.#state.selected.name, phase: this.#state.needsReview ? 'review' : 'ready', notice: tr('agents-text.draftCancelled') });
  }
  async generate(language: NamingLanguage = 'en') {
    if (!this.#state.owner || !this.#state.selected || this.#state.selected.nameUnavailable || this.#busy() || this.#state.unknown) return;
    const ticket = this.#begin('generating');
    const suggest = createSuggestionAdapter(r => this.client.request(r, this.#abort!.signal));
    const result = await suggest(language, this.#state.draft);
    if (ticket !== this.#ticket) return;
    if (!result.ok && (result.error === 'forbidden' || result.error === 'unauthenticated')) return this.#fail(result.error === 'forbidden' ? 403 : 401);
    this.#publish(result.ok ? { draft: result.value.name, phase: this.#state.needsReview ? 'review' : 'ready', notice: tr('agents-text.generatedDraftOnly') } : { phase: 'error', notice: tr('agents-text.suggestionUnavailable') });
  }
  review() {
    if (!this.#state.selected || !this.#state.needsReview || this.#state.unknown || this.#state.refreshRequired || this.#busy()) return;
    this.#publish({ needsReview: false, phase: 'ready', notice: tr('agents-text.latestReviewed') });
  }
  async save() {
    const a = this.#state.selected; const name = validatedDisplayName(this.#state.draft);
    if (!a || a.nameUnavailable || !name || !this.#state.owner || this.#busy() || this.#state.phase === 'generating' || this.#state.unknown || this.#state.needsReview || this.#state.refreshRequired || name === a.name) return;
    const ticket = this.#begin('saving'); const key = this.#key(a.id);
    const attempt = { name }; this.#ledger.set(key, attempt);
    try {
      const path = `/api/agents/${a.id}`;
      const r = agentResponse(path, await this.client.request({ method: 'PUT', path, body: { name, expectedVersion: a.version } }, this.#abort!.signal));
      if (ticket !== this.#ticket) return;
      const b = r.body as { agent?: unknown; code?: string } | null;
      if (r.status === 200) {
        const current = publicAgent(b?.agent);
        if (current.id !== a.id || current.name !== name || current.version <= a.version) throw Error();
        this.#ledger.delete(key); this.#ack(current);
        this.#publish({ draft: current.name ?? '', phase: 'saved', notice: tr('agents-text.saveConfirmed'), unknown: false }); return;
      }
      if (r.status === 409 && b?.code === 'version_conflict') {
        const current = publicAgent(b.agent); if (current.version <= a.version) throw Error();
        this.#ledger.delete(key); this.#ack(current);
        this.#publish({ phase: 'review', needsReview: true, notice: tr('agents-text.versionConflict') }); return;
      }
      if ([400, 401, 403, 404, 409, 421, 429].includes(r.status)) {
        this.#ledger.delete(key);
        if (r.status === 401 || r.status === 403) { this.#fail(r.status); if (b?.code === 'reserved_agent') this.#publish({ notice: tr('agents-text.reservedRefused') }); return; }
        this.#publish({ phase: 'review', needsReview: true, notice: b?.code === 'name_taken' ? tr('agents-text.nameTaken') : b?.code === 'invalid_version' ? tr('agents-text.versionRejected') : tr('agents-text.saveRefused'), unknown: false });
        // An explicit reconciliation read is required even when the error has no current agent.
        this.#publish({ refreshRequired: true }); return;
      }
      throw Error();
    } catch (error) {
      if (error instanceof SessionFailure && error.code === 'blocked') {
        if (this.#ledger.get(key) === attempt) this.#ledger.delete(key);
        if (ticket === this.#ticket) this.#publish({ phase: 'ready', unknown: false, needsReview: false, refreshRequired: false, notice: tr('agents-text.saveRefusedBeforeSending') });
        return;
      }
      if (ticket === this.#ticket) this.#publish({ phase: 'unknown', unknown: true, needsReview: true, notice: tr('agents-text.saveOutcomeUnknown') });
    }
  }
  /** AG1 owner actions on one agent: one request each, then the team is read again. */
  async setPrimary(id: string) { return this.#act(id, 'POST', `/api/agents/${id}/set-primary`, n => tr('agents-text.nowMain', { name: n })); }
  async duplicate(id: string) { return this.#act(id, 'POST', `/api/agents/${id}/duplicate`, n => tr('agents-text.copyJoined', { name: n })); }
  async remove(id: string) { return this.#act(id, 'DELETE', `/api/agents/${id}`, n => tr('agents-text.removed', { name: n })); }
  /**
   * OC2: who an agent reports to (null: Girru places it). One request, then the team is read again.
   * Returns the previous choice so the caller can offer Undo.
   */
  async setReportsTo(id: string, reportsTo: string | null): Promise<{ ok: boolean; notice: string; before?: string | null }> {
    const agent = this.#state.agents.find(a => a.id === id);
    if (!this.#state.owner || !this.#active() || !validAgentId(id) || !agent || this.#busy() || (reportsTo !== null && !validAgentId(reportsTo))) return { ok: false, notice: tr('agents-text.waitForTeam') };
    const target = reportsTo ? this.#state.agents.find(a => a.id === reportsTo) : undefined;
    try {
      const r = await this.client.request({ method: 'PUT', path: `/api/agents/${id}/reports-to`, body: { reportsTo, expectedVersion: agent.version } } as never);
      if (r.status !== 200) {
        if (r.status === 401 || r.status === 403) { this.#fail(r.status); return { ok: false, notice: tr('agents-text.accessDenied') }; }
        const code = (r.body as { code?: string } | null)?.code;
        const notice = code === 'circle' ? tr('agents-text.circle', { name: target?.name ?? tr('agents-text.thatAgentCap'), other: agent.name ?? tr('agents-text.thisAgent') }) : code === 'main_fixed' ? tr('agents-text.mainOnTop')
          : code === 'sub_agent' ? tr('agents-text.subStays') : code === 'version_conflict' ? tr('agents-text.teamChanged') : tr('agents-text.nothingChanged');
        await this.list(); this.#publish({ notice }); return { ok: false, notice };
      }
      const notice = reportsTo ? tr('agents-text.reportsTo', { name: agent.name ?? tr('agents-text.theAgentCap'), other: target?.name ?? tr('agents-text.thatAgent') }) : tr('agents-text.placesAgain', { name: agent.name ?? tr('agents-text.theAgent') });
      await this.list(); this.#publish({ notice });
      return { ok: true, notice, before: agent.placed === 'set' ? agent.reportsTo ?? null : null };
    } catch (error) {
      const blocked = error instanceof SessionFailure && error.code === 'blocked';
      if (!blocked) await this.list();
      const notice = blocked ? tr('agents-text.nothingSent') : tr('agents-text.resultUnknown');
      this.#publish({ notice }); return { ok: false, notice };
    }
  }
  /** Chart › By department: move one agent to a department (null: none). Returns the old one for Undo. */
  async setDepartment(id: string, department: string | null): Promise<{ ok: boolean; notice: string; before?: string | null }> {
    const agent = this.#state.agents.find(a => a.id === id);
    if (!this.#state.owner || !this.#active() || !agent || this.#busy() || (department !== null && !/^[a-z0-9][a-z0-9 _-]{0,63}$/.test(department))) return { ok: false, notice: tr('agents-text.waitForTeam') };
    const label = department ? department[0].toUpperCase() + department.slice(1) : tr('agents-text.noDepartment');
    try {
      const path = `/api/agents/${id}`;
      const r = agentResponse(path, await this.client.request({ method: 'PUT', path, body: { expectedVersion: agent.version, department } }));
      if (r.status !== 200) {
        if (r.status === 401 || r.status === 403) { this.#fail(r.status); return { ok: false, notice: tr('agents-text.accessDenied') }; }
        const notice = r.status === 409 ? tr('agents-text.teamChanged') : tr('agents-text.nothingChanged');
        await this.list(); this.#publish({ notice }); return { ok: false, notice };
      }
      const notice = tr('agents-text.movedTo', { name: agent.name ?? tr('agents-text.theAgentCap'), department: label });
      await this.list(); this.#publish({ notice });
      return { ok: true, notice, before: agent.department ?? null };
    } catch (error) {
      const blocked = error instanceof SessionFailure && error.code === 'blocked';
      if (!blocked) await this.list();
      const notice = blocked ? tr('agents-text.nothingSent') : tr('agents-text.resultUnknown');
      this.#publish({ notice }); return { ok: false, notice };
    }
  }
  /** SA1: add a sub-agent to `parent`. */
  async addSubAgent(parent: string, body: { name?: string; startsAs: 'copy' | 'specialty' | 'empty'; specialtyId?: string; description?: string; tools: string[]; model?: string; provider?: string }): Promise<{ ok: boolean; notice: string; id?: string }> {
    if (!this.#state.owner || !this.#active() || !validAgentId(parent)) return { ok: false, notice: tr('agents-text.onlyOwnerAddsSubs') };
    try {
      const r = await this.client.request({ method: 'POST', path: `/api/agents/${parent}/sub-agents`, body } as never);
      const b = r.body as { agent?: { id: string; name?: string | null }; code?: string; error?: string } | null;
      if (r.status !== 201 || !b?.agent) {
        if (r.status === 401 || r.status === 403) return { ok: false, notice: tr('agents-text.onlyOwnerAddsSubs') };
        const notice = b?.code === 'invalid_tools' ? (b.error ?? tr('agents-text.subOnlyParentTools')) : b?.code === 'one_level' ? tr('agents-text.subOneLevel') : b?.code === 'not_found' ? tr('agents-text.agentOrSpecialtyGone') : tr('agents-text.subNotAdded');
        return { ok: false, notice };
      }
      await this.list();
      return { ok: true, notice: tr('agents-text.subJoined', { name: b.agent.name ?? tr('agents-text.theSubAgent') }), id: b.agent.id };
    } catch (error) {
      return { ok: false, notice: error instanceof SessionFailure && error.code === 'blocked' ? tr('agents-text.nothingSent') : tr('agents-text.resultUnknownReadTeam') };
    }
  }
  async #act(id: string, method: 'POST' | 'DELETE', path: string, done: (name: string) => string): Promise<{ ok: boolean; notice: string; id?: string }> {
    const agent = this.#state.agents.find(a => a.id === id) ?? (this.#state.selected?.id === id ? this.#state.selected : undefined); const name = agent?.name ?? tr('agents-text.theAgentCap');
    if (!this.#state.owner || !this.#active() || !validAgentId(id) || this.#busy()) return { ok: false, notice: tr('agents-text.waitForTeam') };
    if (method === 'DELETE' && agent?.isPrimary && this.#state.agents.length > 1) return { ok: false, notice: tr('agents-text.makeAnotherMainFirst') };
    try {
      const r = await this.client.request({ method, path } as never);
      const b = r.body as { agent?: { id?: string } } | null;
      if (r.status !== 200 && r.status !== 201) {
        if (r.status === 401 || r.status === 403) { this.#fail(r.status); return { ok: false, notice: tr('agents-text.accessDenied') }; }
        const notice = r.status === 404 ? tr('agents-text.agentGone') : method === 'DELETE' ? tr('agents-text.notRemoved', { name }) : tr('agents-text.nothingChangedTryAgain');
        this.#publish({ notice }); return { ok: false, notice };
      }
      const notice = done(name);
      await this.list(); this.#publish({ notice });
      return { ok: true, notice, ...(b?.agent?.id ? { id: b.agent.id } : {}) };
    } catch (error) {
      const notice = error instanceof SessionFailure && error.code === 'blocked' ? tr('agents-text.nothingSent') : tr('agents-text.resultUnknown');
      if (!(error instanceof SessionFailure && error.code === 'blocked')) await this.list();
      this.#publish({ notice }); return { ok: false, notice };
    }
  }
  #ack(a: PublicAgent) { this.#publish({ selected: a, agents: Object.freeze(this.#state.agents.map(x => x.id === a.id ? a : x)) }); }
  async reconcile() {
    const a = this.#state.selected;
    if (!a || !this.#active() || (!this.#state.unknown && !this.#state.refreshRequired) || this.#busy()) return;
    const ticket = this.#begin('reconciling'); const key = this.#key(a.id); const attempt = this.#ledger.get(key);
    try {
      const r = await this.client.request({ method: 'GET', path: `/api/agents/${a.id}` }, this.#abort!.signal);
      if (ticket !== this.#ticket) return;
      if (r.status === 404) {
        this.#ledger.delete(key);
        this.#publish({ agents: Object.freeze(this.#state.agents.filter(x => x.id !== a.id)), selected: undefined, draft: '', phase: 'idle', unknown: false, refreshRequired: false, needsReview: false, notice: tr('agents-text.agentGoneReconcile') });
        return;
      }
      if (r.status !== 200) { if (r.status === 401 || r.status === 403) this.#fail(r.status); else throw Error(); return; }
      const current = publicAgent((r.body as { agent: unknown }).agent); if (current.id !== a.id || current.version < a.version) throw Error();
      this.#ack(current); this.#ledger.delete(key);
      this.#publish({ phase: 'review', unknown: false, refreshRequired: false, needsReview: true, notice: attempt
        ? (current.name === attempt.name ? tr('agents-text.nameMatches') : tr('agents-text.nameDiffers'))
        : tr('agents-text.latestAfterRefusal') });
    } catch { if (ticket === this.#ticket) this.#publish({ phase: this.#state.unknown ? 'unknown' : 'review', notice: tr('agents-text.reconcileUnavailable') }); }
  }
}
