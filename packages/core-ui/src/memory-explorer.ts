// MEM-UI-01 P3 (board M3, v2 in M10): the explorer. One scope at a time
// (everything, a drawer, a project, a person or an agent); the server
// searches, filters, counts and pages. Enter searches by meaning. The side
// panel shows the open memory's topic history with Edit, Move drawer and
// Forget (asks first). Many memories can be selected across pages for a
// bulk move or forget (each confirmed once).
import { Store, codeOf, drawerName } from './memory-store';
import type { Requester } from './memory-store';
import { queryString } from './memory-pages-contract.js';
import type { ExplorerItem, ExplorerPage, MemoryDetail } from './memory-pages-contract.js';
import type { Drawer, MemoryItem, MemoryType, MemoryVersion } from './agent-card-contract.js';
import { tr } from './i18n';

export type NewMemory = { type: MemoryType; content: string; importance: number; drawer: Drawer; topicKey: string };
export type ExplorerState = Readonly<{
  phase: 'idle' | 'loading' | 'ready' | 'error'; notice?: string; busy: boolean;
  scope: string; query: string; meaning: boolean;
  /** S1b: the project a meaning search looked in first (its key), or null for all memory. */
  meaningIn: string | null; type: string; topic: '' | 'has' | 'none';
  /** MEM-GAPS-02 filters: who saved it, how important, how recent (days). */
  source: string; agent: string; importance: '' | '8-10' | '5-7' | '1-4'; since: '' | '7' | '30' | '90';
  /** MEM-UNIFY-01 source tab: '' (All), girru, claude-code, codex, antigravity, files. */
  app: string;
  items: readonly ExplorerItem[]; total: number; nextCursor: string | null; facets: ExplorerPage['facets'];
  open: string | null; versions: readonly MemoryVersion[] | null; full: string | null; detail: MemoryDetail | null;
  editing: boolean; draft: string; draftImportance: number;
  moving: boolean; moveTo: string;
  confirmForget: boolean;
  checked: readonly string[]; bulk: 'move' | 'forget' | null; bulkTo: string; result?: string;
  adding: NewMemory | null;
  /** STORE-MAP-01 P3 (FD3): trust filter, replaced facts shown, and a change made while editing. */
  trust: '' | 'checked' | 'unchecked' | 'imported'; replaced: boolean; conflict: { content: string; version: number } | null;
  /** MEM-SEARCH-TIME-01: the last meaning search's time and which search ran; "As <agent>" (id, '' = you) and the file parts it found. */
  searchInfo: SearchInfo | null; as: string; docs: readonly SearchDoc[];
}>;
export type SearchInfo = { tookMs: number; mode: 'meaning' | 'words'; slow?: 'helper-loading' | 'first-search' | 'slow'; as?: { id: string; name: string } };
export type SearchDoc = { file: string; page?: number | null; heading?: string | null; text: string };
const SLOW_KEYS: Record<string, string> = { 'helper-loading': 'memory-explorer-text.slowHelperLoading', 'first-search': 'memory-explorer-text.slowFirstSearch', slow: 'memory-explorer-text.slowBusy' };
/** "18 ms", "0.9 s", and the reason in brackets only when it was slow. */
export function searchTime(i: SearchInfo): string {
  const t = i.tookMs < 1000 ? `${i.tookMs} ms` : `${(i.tookMs / 1000).toFixed(1)} s`;
  return i.slow ? `${t} (${SLOW_KEYS[i.slow] ? tr(SLOW_KEYS[i.slow]) : tr('memory-explorer-text.slow')})` : t;
}
const asInfo = (b: unknown): SearchInfo | null => {
  const x = b as Partial<SearchInfo> | null;
  if (!x || typeof x.tookMs !== 'number' || (x.mode !== 'meaning' && x.mode !== 'words')) return null;
  return { tookMs: x.tookMs, mode: x.mode, ...(typeof x.slow === 'string' ? { slow: x.slow } : {}), ...(x.as && typeof x.as.id === 'string' ? { as: { id: x.as.id, name: String(x.as.name ?? x.as.id) } } : {}) };
};

const asItem = (m: MemoryItem): ExplorerItem => ({
  id: m.id, type: m.type, preview: m.content.slice(0, 400), drawerId: m.drawer.key ? `${m.drawer.kind}:${m.drawer.key}` : m.drawer.kind, topicKey: m.topicKey ?? null,
  importance: m.importance, layer: m.layer ?? 'factual', createdAt: m.createdAt.slice(0, 19), sourceAgentId: null,
});
/** The project's own memories first, the rest after, each in the search's order. */
export function projectFirst(items: ExplorerItem[], project: string | null): ExplorerItem[] {
  if (!project) return items;
  const mine = `project:${project}`;
  return [...items.filter(i => i.drawerId === mine), ...items.filter(i => i.drawerId !== mine)];
}
const EMPTY_FACETS = { type: {}, layer: {}, drawer: {} };

export class MemoryExplorerController extends Store<ExplorerState> {
  #ticket = 0;
  constructor(client: Requester,readonly fixedScope?:string) {
    super({ phase: 'idle', busy: false, scope: fixedScope??'company', query: '', meaning: false, meaningIn: null, type: '', topic: '', source: '', agent: '', importance: '', since: '', app: '', items: [], total: 0, nextCursor: null, facets: EMPTY_FACETS,
      open: null, versions: null, full: null, detail: null, editing: false, draft: '', draftImportance: 5, moving: false, moveTo: '', confirmForget: false,
      checked: [], bulk: null, bulkTo: '', adding: null, trust: '', replaced: false, conflict: null, searchInfo: null, as: '', docs: [] }, client);
  }

  private path(cursor?: string | null) {
    const s = this.getSnapshot();
    const from = s.since ? new Date(Date.now() - Number(s.since) * 86400000).toISOString().slice(0, 10) : undefined;
    return '/api/memory/scopes/memories' + queryString({ scope: s.scope, q: s.query.trim().slice(0, 200), type: s.type, topic: s.topic, source: s.source, app: s.app, agent: s.agent, importance: s.importance, from, trust: s.trust, replaced: s.replaced ? 'show' : undefined, cursor: cursor ?? undefined, limit: 50 });
  }

  /** First page of the current scope, search and filters (words; the server counts). */
  async load() {
    const t = ++this.#ticket;
    this.publish({ phase: this.getSnapshot().phase === 'ready' ? 'ready' : 'loading', busy: true, notice: undefined, meaning: false, meaningIn: null, searchInfo: null, docs: [] });
    try {
      const r = await this.req('GET', this.path());
      if (t !== this.#ticket) return;
      if (r.status !== 200) { this.publish({ phase: 'error', busy: false, notice: r.status === 401 || r.status === 403 ? tr('memory-explorer-text.onlyOwner') : tr('memory-explorer-text.notLoaded') }); return; }
      const page = r.body as ExplorerPage;
      this.publish({ phase: 'ready', busy: false, items: page.items, total: page.total, nextCursor: page.nextCursor, facets: page.facets });
    } catch { if (t === this.#ticket) this.publish({ phase: 'error', busy: false, notice: tr('memory-explorer-text.notLoadedOffline') }); }
  }
  async more() {
    const s = this.getSnapshot();
    if (!s.nextCursor || s.busy || s.meaning) return;
    const t = this.#ticket;
    this.publish({ busy: true });
    try {
      const r = await this.req('GET', this.path(s.nextCursor));
      if (t !== this.#ticket) return;
      if (r.status !== 200) { this.publish({ busy: false, notice: tr('memory-explorer-text.moreNotLoaded') }); return; }
      const page = r.body as ExplorerPage;
      const seen = new Set(s.items.map(i => i.id));
      this.publish({ busy: false, items: [...s.items, ...page.items.filter(i => !seen.has(i.id))], nextCursor: page.nextCursor });
    } catch { this.publish({ busy: false, notice: tr('memory-explorer-text.moreNotLoadedOffline') }); }
  }
  /** Enter: search all memory by meaning (the server's meaning index). */
  async searchMeaning() {
    if(this.fixedScope){await this.load();return;}
    const q = this.getSnapshot().query.trim();
    if (q.length < 2) return;
    const t = ++this.#ticket;
    this.publish({ busy: true, notice: undefined });
    try {
      // S1b: inside a project the search looks in that project first; its memories lead the list.
      const scope = this.getSnapshot().scope;
      const project = scope.startsWith('project:') ? scope.slice(8) : null;
      // MEM-SEARCH-TIME-01: "As <agent>" runs that agent's own memory search (its places, its limit, file parts too).
      const as = this.getSnapshot().as;
      const body: Record<string, unknown> = { query: q.slice(0, 500), ...(as ? {} : { limit: 50 }), ...(project ? { project } : {}), ...(as ? { asAgent: as } : {}) };
      const r = await this.req('POST', '/api/memory/search', body);
      if (t !== this.#ticket) return;
      if (r.status !== 200) { this.publish({ busy: false, notice: as && r.status === 404 ? tr('memory-explorer-text.agentGone') : tr('memory-explorer-text.meaningNoAnswer'), ...(as && r.status === 404 ? { as: '' } : {}) }); return; }
      const raw = ((r.body as { memories?: MemoryItem[] }).memories ?? []).map(asItem);
      const found = as ? raw : projectFirst(raw, project);
      const docs = ((r.body as { documents?: SearchDoc[] }).documents ?? []).filter(d => d && typeof d.file === 'string' && typeof d.text === 'string');
      this.publish({ phase: 'ready', busy: false, meaning: true, meaningIn: project, items: found, total: found.length, nextCursor: null, searchInfo: asInfo(r.body), docs });
    } catch { this.publish({ busy: false, notice: tr('memory-explorer-text.meaningNoAnswerOffline') }); }
  }

  setScope(scope: string) { if(this.fixedScope&&scope!==this.fixedScope)return; this.publish({ scope, open: null, versions: null, checked: [], bulk: null, result: undefined }); void this.load(); }
  setQuery(query: string) { this.publish({ query }); }
  /** MEM-SEARCH-TIME-01: search as you ('') or as one agent; searches again when a search is shown. */
  setAs(agentId: string) { this.publish({ as: agentId }); if (this.getSnapshot().meaning) void this.searchMeaning(); }
  setType(type: string) { this.publish({ type }); void this.load(); }
  setTopic(topic: '' | 'has' | 'none') { this.publish({ topic }); void this.load(); }

  /** Opens a memory in the side panel with its topic history. */
  async openMemory(id: string) {
    this.publish({ open: id, versions: null, full: null, detail: null, editing: false, moving: false, confirmForget: false, result: undefined });
    // M3: used in N replies, the map entities it names, and who reads it.
    void this.read<{ memory: MemoryDetail }>(`/api/memory/scopes/memories/${encodeURIComponent(id)}`).then(d => { if (d && this.getSnapshot().open === id) this.publish({ detail: d.memory }); });
    try {
      const r = await this.req('GET', `/api/memory/${id}/versions`);
      if (this.getSnapshot().open !== id) return;
      const versions = r.status === 200 ? [...(r.body as { versions: MemoryVersion[] }).versions].sort((a, b) => b.version - a.version) : [];
      const live = versions.find(v => v.change !== 'delete' && v.change !== 'forget');
      this.publish({ versions, full: live?.content ?? this.item(id)?.preview ?? null });
    } catch { if (this.getSnapshot().open === id) this.publish({ versions: [] }); }
  }
  close() { this.publish({ open: null, versions: null, full: null, detail: null, editing: false, moving: false, confirmForget: false }); }
  /** MEM-TRUST-01 (B3): after an Undo the list and the open memory's panel are read again, so neither keeps the undone text. */
  async afterUndo() {
    const open = this.getSnapshot().open;
    await this.load();
    if (!open) return;
    if (this.item(open)) await this.openMemory(open);
    else this.close();
  }
  setSource(source: string) { this.publish({ source }); void this.load(); }
  /** MEM-UNIFY-01: one source tab ('' = All). */
  setApp(app: string) { this.publish({ app }); void this.load(); }
  setAgent(agent: string) { this.publish({ agent }); void this.load(); }
  setTrust(trust: ExplorerState['trust']) { this.publish({ trust }); void this.load(); }
  showReplaced(replaced: boolean) { this.publish({ replaced }); return this.load(); }
  /** Clears every filter at once (the filter popover's Clear). */
  clearFilters() { this.publish({ type: '', topic: '', source: '', agent: '', importance: '', since: '' }); void this.load(); }
  setImportance(importance: ExplorerState['importance']) { this.publish({ importance }); void this.load(); }
  setSince(since: ExplorerState['since']) { this.publish({ since }); void this.load(); }
  /** After a move made elsewhere (the M13 dialog): the row shows its new drawer. */
  moved(id: string, drawer: string) { const s = this.getSnapshot(); this.publish({ result: tr('memory-explorer-text.movedTo', { drawer: drawerName(drawer) }), items: s.items.map(x => (x.id === id ? { ...x, drawerId: drawer } : x)) }); if (s.open === id) void this.openMemory(id); }
  /** Memories that left this list (moved to Trash elsewhere): drop them and close the panel if one was open. */
  removed(ids: readonly string[]) { const s = this.getSnapshot(); const gone = new Set(ids); this.publish({ items: s.items.filter(i => !gone.has(i.id)), total: Math.max(0, s.total - s.items.filter(i => gone.has(i.id)).length), checked: s.checked.filter(i => !gone.has(i)), ...(s.open && gone.has(s.open) ? { open: null, versions: null, full: null, detail: null } : {}) }); }
  item(id: string | null) { return id ? this.getSnapshot().items.find(i => i.id === id) ?? null : null; }

  startEdit() { const s = this.getSnapshot(); const i = this.item(s.open); if (i) this.publish({ editing: true, moving: false, confirmForget: false, draft: s.full ?? i.preview, draftImportance: Math.max(1, i.importance) }); }
  editDraft(draft: string) { this.publish({ draft }); }
  editImportance(n: number) { this.publish({ draftImportance: Math.max(1, Math.min(10, n)) }); }
  cancelEdit() { this.publish({ editing: false, conflict: null }); }
  /**
   * Save the edit. While P3 is on the save carries the version the editor saw;
   * a memory changed meanwhile is refused and the newer text is shown (FD3e).
   * `force` saves this text as the newest version anyway ("Save mine as the newest").
   */
  async saveEdit(force = false): Promise<boolean> {
    const s = this.getSnapshot(); const i = this.item(s.open);
    if (!i || !s.draft.trim()) return false;
    const body: Record<string, unknown> = {};
    if (s.draft !== s.full) body.content = s.draft;
    if (s.draftImportance !== i.importance) body.importance = s.draftImportance;
    if (!Object.keys(body).length) { this.publish({ editing: false, conflict: null }); return false; }
    const seen = force && s.conflict ? s.conflict.version : s.detail?.validity?.version;
    if (seen !== undefined && s.detail?.validity) body.expectedVersion = seen;
    this.publish({ busy: true, notice: undefined });
    try {
      const r = await this.req('PUT', `/api/memory/${i.id}`, body);
      const changed = r.status === 409 ? (r.body as { code?: string; current?: { content: string; version: number } } | null) : null;
      if (changed?.code === 'version_conflict' && changed.current) { this.publish({ busy: false, conflict: changed.current }); return false; }
      if (r.status !== 200) { this.publish({ busy: false, notice: tr('memory-explorer-text.changeNotSaved') }); return false; }
      const { memory: m, readable } = r.body as { memory: MemoryItem; readable?: { title: string; lines: string } };
      // MEM-TRUST-01 (B2): the row shows its title and lines, so both follow the saved text (the server's own wording; none -> the preview).
      this.publish({ busy: false, editing: false, conflict: null, items: s.items.map(x => (x.id === i.id ? { ...x, preview: m.content.slice(0, 400), importance: m.importance, title: readable?.title ?? '', lines: readable?.lines ?? '' } : x)) });
      await this.openMemory(i.id);
      return true;
    } catch { this.publish({ busy: false, notice: tr('memory-explorer-text.changeNotSavedOffline') }); return false; }
  }

  /** STORE-MAP-01 P3 (FD1b): "Remember › New project…" makes a real project; resolves with its key. */
  async makeProject(name: string): Promise<string | null> {
    try {
      const r = await this.req('POST', '/api/memory/scopes/projects', { name: name.trim().slice(0, 80) });
      if (r.status !== 201 && r.status !== 200) { this.publish({ notice: tr('memory-explorer-text.projectNotMade') }); return null; }
      return (r.body as { project: { key: string } }).project.key;
    } catch { this.publish({ notice: tr('memory-explorer-text.projectNotMadeOffline') }); return null; }
  }
  /** FD3e: drop my text and show the version saved meanwhile. */
  async keepTheirs() { const id = this.getSnapshot().open; this.publish({ editing: false, conflict: null }); if (id) await this.openMemory(id); }
  /** FD3: "Mark as checked" and its undo (P3). */
  async setChecked(id: string, checked: boolean) {
    this.publish({ busy: true, notice: undefined });
    try {
      const r = await this.req('PUT', `/api/memory/scopes/memories/${encodeURIComponent(id)}/checked`, { checked });
      if (r.status !== 200) { this.publish({ busy: false, notice: tr('memory-explorer-text.didNotWork') }); return false; }
      const trust = (r.body as { trust: ExplorerItem['trust'] }).trust;
      const s = this.getSnapshot();
      this.publish({ busy: false, items: s.items.map(x => (x.id === id ? { ...x, trust } : x)), detail: s.detail && s.detail.id === id && s.detail.validity ? { ...s.detail, validity: { ...s.detail.validity, trust: trust ?? null } } : s.detail });
      return true;
    } catch { this.publish({ busy: false, notice: tr('memory-explorer-text.didNotWorkOffline') }); return false; }
  }

  startMove() { this.publish({ moving: true, editing: false, confirmForget: false, moveTo: '' }); }
  setMoveTo(moveTo: string) { this.publish({ moveTo }); }
  cancelMove() { this.publish({ moving: false }); }
  async move() {
    const s = this.getSnapshot(); const i = this.item(s.open);
    if (!i || !s.moveTo) return;
    this.publish({ busy: true, notice: undefined });
    const r = await this.moveOne(i.id, s.moveTo);
    if (r !== true) { this.publish({ busy: false, notice: r }); return; }
    this.publish({ busy: false, moving: false, result: tr('memory-explorer-text.movedTo', { drawer: drawerName(s.moveTo) }), items: s.items.map(x => (x.id === i.id ? { ...x, drawerId: s.moveTo } : x)) });
  }
  private async moveOne(id: string, drawer: string): Promise<true | string> {
    try {
      const r = await this.req('POST', `/api/memory/${id}/move`, { drawer });
      if (r.status === 200) return true;
      const code = codeOf(r);
      return code === 'same_drawer' ? tr('memory-explorer-text.sameDrawer') : code === 'topic_key_taken' ? tr('memory-explorer-text.topicKeyTaken') : code === 'invalid_drawer' ? tr('memory-explorer-text.invalidDrawer') : tr('memory-explorer-text.notMoved');
    } catch { return tr('memory-explorer-text.notMovedOffline'); }
  }

  askForget() { this.publish({ confirmForget: true, editing: false, moving: false }); }
  cancelForget() { this.publish({ confirmForget: false }); }
  /** Forgets the open memory completely (text, history, copies). Cannot be undone. */
  async forget() {
    const s = this.getSnapshot(); const i = this.item(s.open);
    if (!i || !s.confirmForget) return;
    this.publish({ busy: true, notice: undefined });
    try {
      const r = await this.req('POST', `/api/memory/${i.id}/forget`);
      if (r.status !== 200) { this.publish({ busy: false, notice: tr('memory-explorer-text.notForgotten') }); return; }
      this.publish({ busy: false, confirmForget: false, open: null, versions: null, full: null, items: s.items.filter(x => x.id !== i.id), total: Math.max(0, s.total - 1), result: tr('memory-explorer-text.forgottenForGood') });
    } catch { this.publish({ busy: false, notice: tr('memory-explorer-text.notForgottenOffline') }); }
  }

  // ---- bulk across pages ----
  toggleCheck(id: string) { const c = this.getSnapshot().checked; this.publish({ checked: c.includes(id) ? c.filter(x => x !== id) : [...c, id], bulk: null }); }
  checkAllShown(on: boolean) { const s = this.getSnapshot(); const shown = s.items.map(i => i.id); this.publish({ checked: on ? [...new Set([...s.checked, ...shown])] : s.checked.filter(x => !shown.includes(x)), bulk: null }); }
  askBulk(bulk: 'move' | 'forget') { this.publish({ bulk, bulkTo: '' }); }
  setBulkTo(bulkTo: string) { this.publish({ bulkTo }); }
  cancelBulk() { this.publish({ bulk: null }); }
  async runBulk() {
    const s = this.getSnapshot();
    if (!s.bulk || !s.checked.length || (s.bulk === 'move' && !s.bulkTo)) return;
    this.publish({ busy: true, notice: undefined });
    let done = 0, failed = 0;
    for (const id of s.checked) {
      const ok = s.bulk === 'move' ? (await this.moveOne(id, s.bulkTo)) === true
        : await this.req('POST', `/api/memory/${id}/forget`).then(r => r.status === 200, () => false);
      if (ok) done++; else failed++;
    }
    this.publish({ busy: false, bulk: null, checked: [], result: `${s.bulk === 'move' ? tr('memory-explorer-text.bulkMoved', { count: done, drawer: drawerName(s.bulkTo) }) : tr('memory-explorer-text.bulkForgotten', { count: done })}${failed ? ` ${tr('memory-explorer-text.bulkFailed', { count: failed })}` : ''}` });
    await this.load();
  }

  // ---- add ----
  startAdd() {
    const scope = this.getSnapshot().scope;
    const i = scope.indexOf(':');
    const kind = (i < 0 ? scope : scope.slice(0, i));
    const drawer: Drawer = ['owner', 'experience'].includes(kind) ? { kind: kind as Drawer['kind'] } : ['project', 'task', 'people'].includes(kind) ? { kind: kind as Drawer['kind'], key: scope.slice(i + 1) } : { kind: 'owner' };
    this.publish({ adding: { type: 'fact', content: '', importance: 6, drawer, topicKey: '' }, open: null });
  }
  editAdd(p: Partial<NewMemory>) { const a = this.getSnapshot().adding; if (a) this.publish({ adding: { ...a, ...p } }); }
  cancelAdd() { this.publish({ adding: null }); }
  async saveAdd() {
    const a = this.getSnapshot().adding;
    if (!a || !a.content.trim()) return;
    const keyed = a.drawer.kind === 'project' || a.drawer.kind === 'task' || a.drawer.kind === 'people';
    const key = a.drawer.kind === 'project' ? a.drawer.key?.trim().toLowerCase().replace(/\s+/g, '-') : a.drawer.key?.trim().replace(/\s+/g, '-');
    if (keyed && !key) { this.publish({ notice: tr('memory-explorer-text.giveShortName') }); return; }
    const topic = a.topicKey.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
    this.publish({ busy: true, notice: undefined });
    try {
      const r = await this.req('POST', '/api/memory', { type: a.type, content: a.content.trim(), importance: a.importance, drawer: keyed ? { kind: a.drawer.kind, key } : { kind: a.drawer.kind }, ...(topic ? { topicKey: topic } : {}) });
      if (r.status !== 200) { this.publish({ busy: false, notice: r.status === 400 ? tr('memory-explorer-text.checkDrawerTopic') : tr('memory-explorer-text.notSaved') }); return; }
      this.publish({ busy: false, adding: null, result: topic ? tr('memory-explorer-text.savedUnderTopic', { topic }) : tr('memory-explorer-text.saved') });
      await this.load();
    } catch { this.publish({ busy: false, notice: tr('memory-explorer-text.notSavedOffline') }); }
  }
}
