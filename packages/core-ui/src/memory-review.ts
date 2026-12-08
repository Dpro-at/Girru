// MEM-UI-01 P2 (board M2): the review inbox. Everything that waits for the
// owner in one list — conflicts, important facts, agent changes, imports,
// file edits and new links in the knowledge map. A conflict is decided keep
// new / keep old / keep both (POST …/decide with the review hash of what was
// shown); other proposals are approved or rejected with their review hash;
// links are approved or rejected. Bulk actions skip conflicts (one by one).
import { tr } from './i18n';
import { Store, codeOf, drawerName, oneLine, agentLabel } from './memory-store';
import type { Requester } from './memory-store';
import { parseProposal } from './memory';
import type { Proposal, ProposalSummary } from './memory';
import type { DecideResult, GraphLink, ReviewGroup, ReviewGroupBy, RoutinePreview } from './memory-pages-contract.js';
import { queryString } from './memory-pages-contract.js';
import { chatProposalsPath } from './chat-memory-contract.js';

export type ReviewKind = 'conflict' | 'important' | 'agent' | 'imported' | 'file' | 'link';
export type ReviewFilter = 'all' | ReviewKind;
export type ReviewItem = { key: string; kind: ReviewKind; id: string; drawerId: string; agent: string; createdAt: string; summary?: ProposalSummary & { counts?: { add: number; update: number; delete: number } }; link?: GraphLink };
export type ReviewState = Readonly<{
  phase: 'idle' | 'loading' | 'ready' | 'error'; notice?: string;
  items: readonly ReviewItem[]; texts: Readonly<Record<string, string>>;
  filter: ReviewFilter; open: string | null; checked: readonly string[];
  detail: Proposal | null; detailBusy: boolean; busy: boolean;
  editing: string | null; confirmBulk: 'approve' | 'reject' | null; result?: string;
  agents: Readonly<Record<string, string>>;
  /** NEEDS-ONE-01: project names by slug, so a question says "Flowxtra", never the project's id. */
  projects: Readonly<Record<string, string>>;
  /** Projects an answer may be kept in (not archived, merged or in Trash), by slug. */
  openProjects: readonly string[];
  /** MEM-GAPS-02: waiting reviews grouped by scope / department / agent (one group opens as a filter). */
  groupBy: 'kind' | ReviewGroupBy; groups: readonly ReviewGroup[] | null; group: string | null;
  /** "Accept all routine": the previewed list (approved only with its hash). */
  routine: RoutinePreview | null;
}>;

/** A filter id with its shown label (read in the current language each time). */
const labelled = (id: ReviewFilter, key: string): [ReviewFilter, string] => { const t: [ReviewFilter, string] = [id, '']; Object.defineProperty(t, 1, { get: () => tr(key), enumerable: true }); return t; };
export const FILTERS: ReadonlyArray<[ReviewFilter, string]> = [labelled('all', 'memory-review-text.filterAll'), labelled('important', 'memory-review-text.filterImportant'), labelled('conflict', 'memory-review-text.filterConflicts'), labelled('link', 'memory-review-text.filterNewLinks'), labelled('imported', 'memory-review-text.filterImported'), labelled('file', 'memory-review-text.filterFileEdits'), labelled('agent', 'memory-review-text.filterAgentChanges')];
export const KIND_WORD: Record<ReviewKind, string> = {
  get conflict() { return tr('memory-review-text.kindConflict'); },
  get important() { return tr('memory-review-text.kindImportant'); },
  get agent() { return tr('memory-review-text.kindAgent'); },
  get imported() { return tr('memory-review-text.kindImported'); },
  get file() { return tr('memory-review-text.kindFile'); },
  get link() { return tr('memory-review-text.kindLink'); },
};
const ORDER: ReviewKind[] = ['conflict', 'important', 'agent', 'link', 'file', 'imported'];

/** Conflicts; important new facts (learned, or saved by an agent); agent edits and forgets; imports; file edits. */
export function kindOf(p: ProposalSummary & { counts?: { add: number; update: number; delete: number } }): ReviewKind {
  if (p.conflictWith) return 'conflict';
  if (p.source === 'import') return 'imported';
  if (p.source === 'file' || p.source === 'upload') return 'file';
  if (p.source === 'agent' && (!p.counts || p.counts.update + p.counts.delete > 0)) return 'agent';
  return 'important';
}
/** STORE-MAP-01 P6: a suggestion kept from a file in a project folder (shown as a label, not a reason). */
export const REPOSITORY_FILE = 'repository-file';
/** Reasons in plain words (machine details such as ids are left out). */
/** STORE-MAP-01 P8 (D27): a lesson suggested from a run's working notes (shown as a label, not a reason). */
export const RUN_NOTES = 'run-notes';
/** STORE-MAP-01 P9 (board P9d): flagged memories show these as chips (Personal data, Sensitive, From a channel), not as reasons. */
export const PERSONAL_DATA = 'personal-data';
export const SPECIAL_CATEGORY = 'special-category';
export const OUTSIDER = 'outsider';
const CHIP_REASONS = new Set([REPOSITORY_FILE, RUN_NOTES, PERSONAL_DATA, SPECIAL_CATEGORY]);
export const plainReasons = (reasons: readonly string[]) => reasons.filter(r => !CHIP_REASONS.has(r) && /^[a-z][a-z _-]{0,40}$/i.test(r));
/** A waiting memory about a sensitive topic: never saved by itself, and "Select all" leaves it out. */
export const isSensitive = (p: { reasons: readonly string[] } | undefined) => !!p?.reasons.includes(SPECIAL_CATEGORY);
/** The proposal's text for the list: what it adds or changes to. */
export function proposalText(p: Proposal): string {
  const c = p.changes[0];
  if (!c) return p.note ?? '';
  const text = 'after' in c ? c.after.content : c.before.content;
  const line = c.op === 'delete' ? tr('memory-review-text.forgetText', { text: oneLine(text) }) : oneLine(text);
  return p.changes.length > 1 ? tr('memory-review-text.withMore', { text: line, count: p.changes.length - 1 }) : line;
}
const linkText = (l: GraphLink) => `${l.from.name} — ${l.type.replace(/_/g, ' ')} → ${l.to.name}`;

export class MemoryReviewController extends Store<ReviewState> {
  #ticket = 0;
  /** NEEDS-ONE-01: with a chat's id, only the questions that chat raised (no map links: they belong to no chat). */
  constructor(client: Requester, private readonly onChanged: () => void = () => {}, readonly conversationId: string | null = null) {
    super({ phase: 'idle', items: [], texts: {}, filter: 'all', open: null, checked: [], detail: null, detailBusy: false, busy: false, editing: null, confirmBulk: null, agents: {}, projects: {}, openProjects: [], groupBy: 'kind', groups: null, group: null, routine: null }, client);
  }

  visible(): ReviewItem[] {
    const s = this.getSnapshot();
    if (s.groupBy !== 'kind') {
      const g = s.groups?.find(x => x.key === s.group);
      return g ? s.items.filter(i => !i.link && g.proposalIds.includes(i.id)) : [...s.items];
    }
    return s.filter === 'all' ? [...s.items] : s.items.filter(i => i.kind === s.filter);
  }

  /** Group the waiting reviews by type (the filters), scope, department or agent. */
  async setGroupBy(groupBy: ReviewState['groupBy']) {
    this.publish({ groupBy, group: null, groups: null, checked: [] });
    if (groupBy === 'kind') return;
    const r = await this.read<{ groups: ReviewGroup[] }>('/api/memory/proposals/groups' + queryString({ by: groupBy }));
    if (this.getSnapshot().groupBy === groupBy) this.publish({ groups: r?.groups ?? [] });
  }
  setGroup(group: string | null) { this.publish({ group, checked: [] }); }
  /** A group's name: a drawer, a department or an agent. */
  groupName(key: string): string {
    const s = this.getSnapshot();
    if (s.groupBy === 'agent') return key.startsWith('agent:') ? agentLabel(key, s.agents) : key === 'owner' || key === 'you' ? tr('memory-review-text.you') : key;
    if (s.groupBy === 'department') return key === 'company' ? tr('memory-review-text.companyNoProject') : key.replace(/^department:/, '');
    return key === 'company' ? tr('memory-review-text.company') : this.where(key);
  }
  /** A drawer in plain words: "About you", "Projects · Flowxtra" (the project's name, not its id). */
  where(drawerId: string): string {
    if (drawerId.startsWith('project:')) { const name = this.getSnapshot().projects[drawerId.slice(8)]; if (name) return tr('memory-review-text.projectsOf', { name }); }
    return drawerName(drawerId);
  }
  /** A project's name from its drawer ("project:<slug>"), when known. */
  projectName(drawerId: string): string | undefined {
    return drawerId.startsWith('project:') ? this.getSnapshot().projects[drawerId.slice(8)] : undefined;
  }

  /** Step 1: what "accept all routine" would approve (the open group, or everything). */
  async previewRoutine() {
    const s = this.getSnapshot();
    const body: Record<string, string> = {};
    if (s.group && s.groupBy === 'scope') body.scope = s.group;
    if (s.group && s.groupBy === 'department') body.scope = s.group;
    if (s.group && s.groupBy === 'agent' && s.group.startsWith('agent:')) body.agent = s.group.slice(6);
    this.publish({ busy: true, notice: undefined, result: undefined });
    try {
      const r = await this.req('POST', '/api/memory/proposals/accept-routine/preview', body);
      this.publish({ busy: false, ...(r.status === 200 ? { routine: r.body as RoutinePreview } : { notice: tr('memory-review-text.routineFailed') }) });
    } catch { this.publish({ busy: false, notice: tr('memory-review-text.routineOffline') }); }
  }
  cancelRoutine() { this.publish({ routine: null }); }
  /** Step 2: approves exactly the previewed routine facts (the server stops when the list changed). */
  async acceptRoutine() {
    const p = this.getSnapshot().routine;
    if (!p || !p.count) return;
    this.publish({ busy: true, notice: undefined });
    try {
      const body = { ...(p.filter.scope ? { scope: p.filter.scope } : {}), ...(p.filter.agent ? { agent: p.filter.agent } : {}), expectedPreviewHash: p.previewHash, confirm: true };
      const r = await this.req('POST', '/api/memory/proposals/accept-routine', body);
      if (r.status !== 200) { this.publish({ busy: false, routine: null, notice: codeOf(r) === 'preview_changed' ? tr('memory-review-text.routineChanged') : tr('memory-review-text.nothingAccepted') }); return; }
      const x = r.body as { approved: string[]; skipped: Array<{ id: string }> };
      this.publish({ busy: false, routine: null, result: x.skipped.length ? tr('memory-review-text.routineAcceptedSkipped', { count: x.approved.length, skipped: x.skipped.length }) : tr('memory-review-text.routineAccepted', { count: x.approved.length }) });
      this.onChanged();
      await this.load();
      if (this.getSnapshot().groupBy !== 'kind') await this.setGroupBy(this.getSnapshot().groupBy);
    } catch { this.publish({ busy: false, notice: tr('memory-review-text.routineUnknown') }); }
  }
  count(f: ReviewFilter) { const s = this.getSnapshot(); return f === 'all' ? s.items.length : s.items.filter(i => i.kind === f).length; }

  async load() {
    const t = ++this.#ticket;
    if (this.getSnapshot().phase !== 'ready') this.publish({ phase: 'loading', notice: undefined });
    try {
      const chat = this.conversationId;
      const [p, l, a, tree] = await Promise.all([
        this.req('GET', chat ? chatProposalsPath(chat) : '/api/memory/proposals?status=pending'),
        chat ? Promise.resolve(null) : this.read<{ links: GraphLink[] }>('/api/memory/graph/links?status=pending&limit=500'),
        this.read<{ agents: Array<{ id: string; name?: string }> }>('/api/agents'),
        this.read<{ projects?: Array<{ slug: string; name: string; archived?: boolean; mergedInto?: string | null; trashedAt?: string; notProject?: boolean }> }>('/api/memory/scopes/tree'),
      ]);
      if (t !== this.#ticket) return;
      if (p.status !== 200) { this.publish({ phase: 'error', notice: p.status === 401 || p.status === 403 ? tr('memory-review-text.ownerOnly') : tr('memory-review-text.loadFailed') }); return; }
      const proposals = (p.body as { proposals: ReviewItem['summary'][] }).proposals.filter((x): x is NonNullable<ReviewItem['summary']> => !!x && x.status === 'pending');
      const items: ReviewItem[] = [
        ...proposals.map(x => ({ key: `p:${x.id}`, kind: kindOf(x), id: x.id, drawerId: x.drawerId, agent: x.agentId, createdAt: x.createdAt, summary: x })),
        ...(l?.links ?? []).map(x => ({ key: `l:${x.id}`, kind: 'link' as const, id: x.id, drawerId: '', agent: '', createdAt: x.createdAt, link: x })),
      ].sort((x, y) => ORDER.indexOf(x.kind) - ORDER.indexOf(y.kind) || x.createdAt.localeCompare(y.createdAt));
      const texts: Record<string, string> = { ...this.getSnapshot().texts };
      for (const i of items) if (i.link) texts[i.key] = linkText(i.link);
      const keys = new Set(items.map(i => i.key));
      const s = this.getSnapshot();
      const open = s.open && keys.has(s.open) ? s.open : items[0]?.key ?? null;
      this.publish({ phase: 'ready', items, texts, open, checked: s.checked.filter(k => keys.has(k)), agents: a ? Object.fromEntries(a.agents.map(x => [x.id, x.name ?? x.id])) : s.agents,
        ...(Array.isArray(tree?.projects) ? (() => {
          const known = tree.projects.filter(x => x && typeof x.slug === 'string' && typeof x.name === 'string');
          return { projects: Object.fromEntries(known.map(x => [x.slug, x.name])), openProjects: known.filter(x => !x.archived && !x.mergedInto && !x.trashedAt && !x.notProject).map(x => x.slug) };
        })() : {}) });
      if (open && open !== s.open) void this.openItem(open);
      else if (open && !this.getSnapshot().detail) void this.openItem(open);
      void this.loadTexts(t, items.filter(i => i.summary && !texts[i.key]));
    } catch { this.publish({ phase: 'error', notice: tr('memory-review-text.loadOffline') }); }
  }

  /** Each proposal's text, six at a time (the list shows "…" until then). */
  private async loadTexts(t: number, items: ReviewItem[]) {
    const queue = [...items];
    const worker = async () => {
      for (let i = queue.shift(); i; i = queue.shift()) {
        const p = await this.proposal(i.id);
        if (t !== this.#ticket) return;
        if (p) this.publish({ texts: { ...this.getSnapshot().texts, [i.key]: proposalText(p) } });
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
  }

  private async proposal(id: string): Promise<Proposal | null> {
    try {
      const r = await this.req('GET', `/api/memory/proposals/${encodeURIComponent(id)}`);
      return r.status === 200 ? parseProposal(r.body) : null;
    } catch { return null; }
  }

  setFilter(filter: ReviewFilter) {
    this.publish({ filter, confirmBulk: null });
    const first = this.visible()[0];
    if (first && !this.visible().some(i => i.key === this.getSnapshot().open)) void this.openItem(first.key);
  }

  async openItem(key: string, keepResult = false) {
    this.publish({ open: key, editing: null, notice: undefined, ...(keepResult ? {} : { result: undefined }) });
    const item = this.getSnapshot().items.find(i => i.key === key);
    if (!item?.summary) { this.publish({ detail: null }); return; }
    this.publish({ detailBusy: true, detail: null });
    const p = await this.proposal(item.id);
    if (this.getSnapshot().open !== key) return;
    this.publish({ detailBusy: false, detail: p, ...(p ? { texts: { ...this.getSnapshot().texts, [key]: proposalText(p) } } : { notice: tr('memory-review-text.itemUnreadable') }) });
  }
  /** J / K: next or previous item in the shown list. */
  step(delta: 1 | -1) {
    const v = this.visible(); const i = v.findIndex(x => x.key === this.getSnapshot().open);
    const next = v[Math.max(0, Math.min(v.length - 1, i + delta))];
    if (next) void this.openItem(next.key);
  }
  toggleCheck(key: string) { const c = this.getSnapshot().checked; this.publish({ checked: c.includes(key) ? c.filter(k => k !== key) : [...c, key], confirmBulk: null }); }
  /** Selects every shown question except sensitive ones (P9d: they start unchecked; tick them one by one). */
  checkAll(on: boolean) { this.publish({ checked: on ? this.visible().filter(i => !isSensitive(i.summary)).map(i => i.key) : [], confirmBulk: null }); }
  startEdit() { const d = this.getSnapshot().detail; const c = d?.changes[0]; if (c && 'after' in c) this.publish({ editing: c.after.content }); }
  editText(editing: string) { this.publish({ editing }); }
  cancelEdit() { this.publish({ editing: null }); }

  private done(key: string, result: string) {
    const s = this.getSnapshot();
    const v = this.visible(); const i = v.findIndex(x => x.key === key);
    const items = s.items.filter(x => x.key !== key);
    const next = v[i + 1] ?? v[i - 1];
    this.publish({ items, checked: s.checked.filter(k => k !== key), result, editing: null, detail: null, open: next && next.key !== key ? next.key : null });
    if (next && next.key !== key) void this.openItem(next.key, true);
    this.onChanged();
  }

  /** A conflict: keep new, keep old or keep both (decided on what was shown). */
  async decide(decision: 'keep_new' | 'keep_old' | 'keep_both') {
    const s = this.getSnapshot(); const d = s.detail;
    if (!d || !d.conflictWith || s.busy || !s.open) return;
    const key = s.open; const edited = decision === 'keep_new' && s.editing !== null ? s.editing.trim() : null;
    this.publish({ busy: true, notice: undefined });
    try {
      const r = await this.req('POST', `/api/memory/proposals/${encodeURIComponent(d.id)}/decide`, { decision, expectedReviewHash: d.reviewHash });
      if (r.status !== 200) { this.publish({ busy: false, notice: decisionNotice(codeOf(r)) }); if (codeOf(r) === 'already_decided') void this.load(); return; }
      const res = r.body as DecideResult;
      // "Edit first": the kept new text is then corrected (a new version of the same memory).
      const c = d.changes[0];
      if (edited && c && c.op === 'update' && edited !== c.after.content) {
        const e = await this.req('PUT', `/api/memory/${c.id}`, { content: edited });
        if (e.status !== 200) { this.publish({ busy: false }); this.done(key, tr('memory-review-text.keptNewEditLost')); return; }
      }
      this.publish({ busy: false });
      this.done(key, res.decision === 'keep_new' ? (edited ? tr('memory-review-text.keptNewEdited') : tr('memory-review-text.keptNew')) : res.decision === 'keep_old' ? tr('memory-review-text.keptOld') : tr('memory-review-text.keptBoth'));
    } catch { this.publish({ busy: false, notice: tr('memory-review-text.decisionUnknown') }); }
  }

  /** Approve or reject the open proposal or link. */
  async approve(action: 'approve' | 'reject') {
    const s = this.getSnapshot();
    const item = s.items.find(i => i.key === s.open);
    if (!item || s.busy) return;
    this.publish({ busy: true, notice: undefined });
    const ok = await this.decideOne(item, action, item.summary ? s.detail?.reviewHash : undefined);
    this.publish({ busy: false });
    if (ok === true) this.done(item.key, action === 'approve' ? tr('memory-review-text.approved') : tr('memory-review-text.rejected'));
    else this.publish({ notice: ok });
  }

  private async decideOne(item: ReviewItem, action: 'approve' | 'reject', reviewHash?: string): Promise<true | string> {
    try {
      if (item.link) {
        const r = await this.req('POST', `/api/memory/graph/links/${encodeURIComponent(item.id)}/${action}`);
        return r.status === 200 ? true : tr('memory-review-text.linkNotChanged');
      }
      const hash = reviewHash ?? item.summary?.reviewHash;
      if (!hash) return tr('memory-review-text.openFirst');
      const r = await this.req('POST', `/api/memory/proposals/${encodeURIComponent(item.id)}/${action}`, { expectedReviewHash: hash });
      return r.status === 200 ? true : decisionNotice(codeOf(r));
    } catch { return tr('memory-review-text.noConnectionUnknown'); }
  }

  /**
   * NEEDS-ONE-01: one choice on one question from outside the inbox (a chat card): reads it again (its
   * current review hash), then decides it with the same actions as Approvals › Memory questions.
   */
  async choose(key: string, choice: 'approve' | 'reject' | 'keep_new' | 'keep_old'): Promise<boolean> {
    if (this.getSnapshot().busy) return false;
    await this.openItem(key);
    const s = this.getSnapshot();
    if (s.open !== key || (!s.detail && !s.items.find(i => i.key === key)?.link)) { if (!s.detail) void this.load(); return false; }
    const before = s.items.length;
    if (choice === 'keep_new' || choice === 'keep_old') { if (!s.detail?.conflictWith) return false; await this.decide(choice); }
    else await this.approve(choice);
    return this.getSnapshot().items.length < before;
  }

  askBulk(action: 'approve' | 'reject') { this.publish({ confirmBulk: action }); }
  cancelBulk() { this.publish({ confirmBulk: null }); }
  /** Approve or reject the checked items (conflicts are skipped: each needs its own decision). */
  async bulk() {
    const s = this.getSnapshot(); const action = s.confirmBulk;
    if (!action || s.busy) return;
    const chosen = s.items.filter(i => s.checked.includes(i.key));
    const doable = chosen.filter(i => i.kind !== 'conflict');
    this.publish({ busy: true, confirmBulk: null, notice: undefined });
    let done = 0, failed = 0;
    for (const i of doable) { if ((await this.decideOne(i, action)) === true) done++; else failed++; }
    const skipped = chosen.length - doable.length;
    this.publish({ busy: false, checked: [], result: [action === 'approve' ? tr('memory-review-text.bulkApproved', { count: done }) : tr('memory-review-text.bulkRejected', { count: done }), failed ? tr('memory-review-text.bulkFailed', { count: failed }) : '', skipped ? tr('memory-review-text.bulkSkipped', { count: skipped }) : ''].filter(Boolean).join(' ') });
    await this.load();
    this.onChanged();
  }
  label(i: ReviewItem): string {
    if (i.link) return tr('memory-review-text.map');
    return `${this.where(i.drawerId)} · ${agentLabel(i.agent, this.getSnapshot().agents)}`;
  }
}

export function decisionNotice(code: string | undefined): string {
  switch (code) {
    case 'already_decided': return tr('memory-review-text.alreadyDecided');
    case 'stale': return tr('memory-review-text.stale');
    case 'review_changed': return tr('memory-review-text.reviewChanged');
    case 'review_hash_required': return tr('memory-review-text.openFirst');
    default: return tr('memory-review-text.decisionNotSaved');
  }
}
