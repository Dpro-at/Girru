// "Found on this computer" (DISCOVER-01, board M17): what coding agents left on
// this computer, by project folder and kind; import / update / ignore / remove / keep.
import type { SessionClient } from './session';
import { DISCOVERY_PATH, MAX_DISCOVERY_IMPORT } from './discovery-contract.js';
import type { DiscoveryItem, DiscoveryKind, DiscoveryPlace, DiscoveryPreview, DiscoveryResult, DiscoveryState, DiscoveryView, FileKind, MergeSuggestion } from './discovery-contract.js';
import { tr } from './i18n';

export type DiscoveryUiState = Readonly<{
  phase: 'idle' | 'loading' | 'ready' | 'error';
  view: DiscoveryView | null;
  rootId: string | null;
  kind: 'all' | DiscoveryKind;
  state: 'all' | DiscoveryState;
  selected: readonly string[];
  preview: DiscoveryPreview | null;
  previewLoading: string | null;
  secret: 'credentials' | 'leave';
  busy: boolean;
  scanning: boolean;
  permissionPending: boolean;
  notice: string | null;
  result: string | null;
  /** DISCOVER-02: the folder tree, the owner's pending ticks (id → wanted), counts, and the merge panel. */
  places: { top: readonly DiscoveryPlace[] | null; children: Readonly<Record<string, readonly DiscoveryPlace[]>>; open: readonly string[]; ticks: Readonly<Record<string, boolean>>; counts: Readonly<Record<string, string>> };
  merge: { ids: readonly string[]; name: string } | null;
}>;
const record = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
export const KIND_LABEL: Record<DiscoveryKind, string> = { get memory() { return tr('discovery.kindMemoryFiles'); }, get note() { return tr('discovery.projectNotes'); }, get tool() { return tr('discovery.kindTools'); }, get skill() { return tr('discovery.kindSkills'); }, get mcp() { return tr('discovery.kindMcpServers'); }, get ssh() { return tr('discovery.kindSshHosts'); }, get design() { return tr('discovery.kindDesign'); }, get database() { return tr('discovery.kindDatabases'); } };
export const FILE_KIND_LABEL: Record<FileKind, string> = { get notes() { return tr('discovery.fileKindNotes'); }, get tools() { return tr('discovery.fileKindTools'); }, get skills() { return tr('discovery.kindSkills'); }, get mcp() { return tr('discovery.kindMcpServers'); }, get ssh() { return tr('discovery.kindSshHosts'); }, get design() { return tr('discovery.fileKindDesign'); }, get databases() { return tr('discovery.fileKindDatabases'); } };
export const KIND_SHORT: Record<DiscoveryKind, string> = { get memory() { return tr('discovery.shortMemory'); }, get note() { return tr('discovery.note'); }, get tool() { return tr('discovery.shortTool'); }, get skill() { return tr('discovery.shortSkill'); }, mcp: 'MCP', ssh: 'SSH', get design() { return tr('discovery.shortDesign'); }, get database() { return tr('discovery.shortDatabase'); } };
export const STATE_LABEL: Record<DiscoveryState, string> = { get new() { return tr('discovery.stateNew'); }, get changed() { return tr('discovery.stateChanged'); }, get decision() { return tr('discovery.stateDecision'); }, get imported() { return tr('discovery.stateImported'); }, get ignored() { return tr('discovery.stateIgnored'); }, get gone() { return tr('discovery.stateGone'); } };
/** Error codes the server sends → the key of the sentence shown for each. */
const CODE_TEXT: Record<string, string> = {
  preview_changed: 'discovery.codePreviewChanged',
  import_running: 'discovery.codeImportRunning',
  name_conflict: 'discovery.codeNameConflict',
  version_conflict: 'discovery.codeVersionConflict',
  skill_in_use: 'discovery.codeSkillInUse',
  not_removable: 'discovery.codeNotRemovable',
  inline_secret_requires_manual_setup: 'discovery.codeInlineSecret',
  memory_refused: 'discovery.codeMemoryRefused',
  not_imported: 'discovery.codeNotImported',
  skill_name_taken: 'discovery.codeSkillNameTaken',
  system_folder: 'discovery.codeSystemFolder',
  not_found: 'discovery.codeNotFound',
};
export const codeText = (code?: string) => (code ? (Object.hasOwn(CODE_TEXT, code) ? tr(CODE_TEXT[code]) : code.replace(/_/g, ' ')) : tr('discovery.codeNotDone'));

const permissionNotice = () => tr('discovery.permissionNotice');

/** Board MS: one imported memory's source. fileState null = this computer was not looked at yet. */
export type MemorySource = Readonly<{ memoryId: string; itemId: string; app: string | null; kind: string; project: string | null; file: string | null; state: 'imported' | 'ignored' | 'kept'; fileState: 'same' | 'changed' | 'gone' | null; checkedAt: string | null; updatedAt: string }>;
export class DiscoveryController {
  #state: DiscoveryUiState = Object.freeze({ phase: 'idle', view: null, rootId: null, kind: 'all', state: 'all', selected: [], preview: null, previewLoading: null, secret: 'credentials', busy: false, scanning: false, permissionPending: false, notice: null, result: null, places: { top: null, children: {}, open: [], ticks: {}, counts: {} }, merge: null });
  #listeners = new Set<() => void>(); #disposed = false; #ticket = 0;
  constructor(private readonly client: SessionClient) {}
  getSnapshot = () => this.#state;
  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn); }; };
  private publish(p: Partial<DiscoveryUiState>) { if (!this.#disposed) { this.#state = Object.freeze({ ...this.#state, ...p }); this.#listeners.forEach(fn => fn()); } }
  private async request(method: string, path: string, body?: unknown) { return this.client.request({ method, path, ...(body === undefined ? {} : { body }) } as never); }
  private take(view: unknown) {
    if (!record(view) || !Array.isArray(view.items)) return false;
    const v = view as DiscoveryView;
    const ids = new Set(v.items.map(i => i.id));
    const rootId = this.#state.rootId && v.roots.some(r => r.id === this.#state.rootId) ? this.#state.rootId : v.roots.find(r => r.id !== 'computer' && r.fresh > 0)?.id ?? v.roots[0]?.id ?? null;
    this.publish({ phase: 'ready', permissionPending: false, view: v, rootId, selected: this.#state.selected.filter(id => ids.has(id)) });
    return true;
  }
  async load() {
    if (this.#disposed) return; this.publish({ phase: this.#state.view ? 'ready' : 'loading', notice: null });
    try {
      // The first read after a start can take longer than one request waits: the server keeps reading, so ask again.
      for (let attempt = 0; attempt < 6 && !this.#disposed; attempt++) {
        const r = await this.request('GET', DISCOVERY_PATH);
        if (r.status === 200 && this.take(r.body)) return;
        if (r.status === 423) { this.publish({ phase: this.#state.view ? 'ready' : 'error', permissionPending: true, notice: permissionNotice() }); return; }
        if (r.status !== 504 && r.status !== 503) { this.publish({ phase: 'error', notice: r.status === 403 ? tr('discovery.onlyOwnerReads') : tr('discovery.couldNotRead') }); return; }
        await new Promise(res => setTimeout(res, 1500));
      }
      this.publish({ phase: 'error', notice: tr('discovery.readingTakesLong') });
    } catch { this.publish({ phase: 'error', notice: tr('discovery.couldNotReadNoConnection') }); }
  }
  async scan() {
    if (this.#state.scanning) return; this.publish({ scanning: true, notice: null, result: null });
    try { const r = await this.request('POST', `${DISCOVERY_PATH}/scan`); if (r.status === 423) this.publish({ phase: this.#state.view ? 'ready' : 'error', permissionPending: true, notice: permissionNotice() }); else if (r.status !== 200 || !this.take(r.body)) this.publish({ notice: tr('discovery.scanNotFinished') }); }
    catch { this.publish({ notice: tr('discovery.scanNotFinishedNoConnection') }); }
    finally { this.publish({ scanning: false }); }
  }
  setRoot(id: string) { this.publish({ rootId: id, selected: [] }); }
  setKind(kind: 'all' | DiscoveryKind) { this.publish({ kind }); }
  setState(state: 'all' | DiscoveryState) { this.publish({ state }); }
  setSecret(secret: 'credentials' | 'leave') { this.publish({ secret }); }
  /** Items of the chosen project folder with the chosen kind and state. */
  shown(): DiscoveryItem[] {
    const s = this.#state; if (!s.view) return [];
    return s.view.items.filter(i => (i.rootId ?? 'computer') === s.rootId && (s.kind === 'all' || i.kind === s.kind) && (s.state === 'all' || i.state === s.state));
  }
  /** Counts for the chips, within the chosen project folder. */
  counts() {
    const items = (this.#state.view?.items ?? []).filter(i => (i.rootId ?? 'computer') === this.#state.rootId);
    const kind: Record<string, number> = { all: items.length }, state: Record<string, number> = {};
    for (const i of items) { kind[i.kind] = (kind[i.kind] ?? 0) + 1; if (this.#state.kind === 'all' || i.kind === this.#state.kind) state[i.state] = (state[i.state] ?? 0) + 1; }
    return { kind, state };
  }
  toggle(id: string) {
    const s = this.#state.selected;
    if (s.includes(id)) this.publish({ selected: s.filter(x => x !== id) });
    else if (s.length < MAX_DISCOVERY_IMPORT) this.publish({ selected: [...s, id] });
  }
  clear() { this.publish({ selected: [] }); }
  async open(id: string) {
    const ticket = ++this.#ticket; this.publish({ previewLoading: id, preview: null, notice: null, secret: 'credentials' });
    try {
      const r = await this.request('GET', `${DISCOVERY_PATH}/items/${id}`);
      if (ticket !== this.#ticket) return;
      if (r.status === 200 && record(r.body) && record(r.body.item)) this.publish({ preview: r.body.item as DiscoveryPreview, previewLoading: null });
      else this.publish({ previewLoading: null, notice: tr('discovery.itemNotOpened') });
    } catch { if (ticket === this.#ticket) this.publish({ previewLoading: null, notice: tr('discovery.itemNotOpenedNoConnection') }); }
  }
  close() { this.#ticket++; this.publish({ preview: null, previewLoading: null }); }
  private summary(results: DiscoveryResult[]) {
    const ok = results.filter(r => r.ok).length, bad = results.filter(r => !r.ok);
    const notes = results.some(r => r.ok && r.jobId);
    return `${tr('discovery.summaryImported', { ok: String(ok) })}${notes ? tr('discovery.summaryNotesNow') : ''}${bad.length ? tr('discovery.summaryNot', { count: bad.length, reasons: [...new Set(bad.map(b => codeText(b.code)))].join('; ') }) : ''}`;
  }
  /** Import the opened item (with the owner's choice for an MCP secret). */
  async importOpen() {
    const p = this.#state.preview; if (!p || p.blocked || this.#state.busy) return;
    await this.importWith([{ id: p.id, previewHash: p.previewHash, ...(p.kind === 'mcp' && p.secrets.length ? { secret: this.#state.secret } : {}) }]);
  }
  /** Import the given items: each is previewed first (an MCP secret is left out unless chosen in its preview). */
  async importIds(ids: readonly string[]) {
    if (!ids.length || this.#state.busy) return;
    this.publish({ busy: true, notice: null, result: null });
    const items: { id: string; previewHash: string; secret?: 'leave' }[] = [];
    try {
      for (const id of ids.slice(0, MAX_DISCOVERY_IMPORT)) {
        const r = await this.request('GET', `${DISCOVERY_PATH}/items/${id}`);
        if (r.status === 200 && record(r.body) && record(r.body.item)) { const p = r.body.item as DiscoveryPreview; items.push({ id, previewHash: p.previewHash, ...(p.kind === 'mcp' && p.secrets.length ? { secret: 'leave' as const } : {}) }); }
      }
    } catch { /* counted below */ }
    this.publish({ busy: false });
    if (!items.length) { this.publish({ notice: tr('discovery.nothingImported') }); return; }
    await this.importWith(items);
  }
  /** Board MS (MS1): where imported memories came from (app, file, and the file against the last look). */
  async sources(memoryIds: readonly string[]): Promise<MemorySource[] | null> {
    if (!memoryIds.length) return [];
    try { const r = await this.request('POST', `${DISCOVERY_PATH}/memory-sources`, { ids: memoryIds.slice(0, 500) }); return r.status === 200 && record(r.body) && Array.isArray(r.body.sources) ? r.body.sources as MemorySource[] : null; }
    catch { return null; }
  }
  private async importWith(items: { id: string; previewHash: string; secret?: 'credentials' | 'leave' }[]) {
    this.publish({ busy: true, notice: null, result: null });
    try {
      const r = await this.request('POST', `${DISCOVERY_PATH}/import`, { items });
      if (r.status === 200 && record(r.body) && Array.isArray(r.body.results)) {
        this.publish({ result: this.summary(r.body.results as DiscoveryResult[]), selected: [] });
        if (this.#state.preview && items.some(i => i.id === this.#state.preview!.id)) this.publish({ preview: null });
        await this.reload();
      } else this.publish({ notice: tr('discovery.importRefused') });
    } catch { this.publish({ notice: tr('discovery.connectionLostScan') }); }
    finally { this.publish({ busy: false }); }
  }
  private async reload() { try { const r = await this.request('GET', DISCOVERY_PATH); if (r.status === 200) this.take(r.body); } catch { /* the next load shows it */ } }
  private async act(path: string, body: unknown, done: string, method?: string) {
    if (this.#state.busy) return false;
    this.publish({ busy: true, notice: null, result: null });
    try {
      const r = await this.request(method ?? (body === undefined ? 'POST' : path.endsWith('/settings') || path.includes('/roots/') ? 'PUT' : 'POST'), path, body);
      if (r.status === 200) { this.publish({ result: done }); await this.reload(); return true; }
      this.publish({ notice: tr('discovery.notDone', { reason: codeText(record(r.body) ? String(r.body.code ?? '') : '') }) }); return false;
    } catch { this.publish({ notice: tr('discovery.connectionLost') }); return false; }
    finally { this.publish({ busy: false }); }
  }
  ignore(id: string, on: boolean) { return this.act(`${DISCOVERY_PATH}/items/${id}/ignore`, { on }, on ? tr('discovery.resultIgnored') : tr('discovery.resultNotIgnored')); }
  async remove(id: string) { const ok = await this.act(`${DISCOVERY_PATH}/items/${id}/remove`, undefined, tr('discovery.resultRemoved')); if (ok) this.close(); }
  keep(id: string) { return this.act(`${DISCOVERY_PATH}/items/${id}/keep`, undefined, tr('discovery.resultKept')); }
  setWatch(watch: boolean, intervalMinutes: 15 | 30 | 60) { return this.act(`${DISCOVERY_PATH}/settings`, { watch, intervalMinutes }, watch ? tr('discovery.resultWatching', { intervalMinutes: String(intervalMinutes) }) : tr('discovery.resultWatchingOff')); }
  setRootWatch(id: string, watch: boolean) { return this.act(`${DISCOVERY_PATH}/roots/${id}`, { watch }, watch ? tr('discovery.resultFolderWatched') : tr('discovery.resultFolderNotWatched')); }
  // ---- DISCOVER-02: folders you allow ----
  private setPlaces(p: Partial<DiscoveryUiState['places']>) { this.publish({ places: { ...this.#state.places, ...p } }); }
  async loadPlaces() {
    try { const r = await this.request('GET', `${DISCOVERY_PATH}/places`); if (r.status === 200 && record(r.body) && Array.isArray(r.body.places)) this.setPlaces({ top: r.body.places as DiscoveryPlace[] }); }
    catch { /* the tree stays as it was */ }
  }
  async openPlace(id: string) {
    const open = this.#state.places.open;
    if (open.includes(id)) { this.setPlaces({ open: open.filter(x => x !== id) }); return; }
    this.setPlaces({ open: [...open, id] });
    try { const r = await this.request('GET', `${DISCOVERY_PATH}/places?parent=${id}`); if (r.status === 200 && record(r.body) && Array.isArray(r.body.places)) this.setPlaces({ children: { ...this.#state.places.children, [id]: r.body.places as DiscoveryPlace[] } }); }
    catch { /* stays closed in effect */ }
  }
  /** Ticked now: the owner's pending choice, else what is saved (an allowed folder above counts, unless left out). */
  ticked(p: DiscoveryPlace) { const t = this.#state.places.ticks[p.id]; return t ?? (p.state === 'allow' || (p.inherited === 'allow' && p.state !== 'exclude')); }
  tick(p: DiscoveryPlace, on: boolean) {
    const saved = p.state === 'allow' || (p.inherited === 'allow' && p.state !== 'exclude');
    const ticks = { ...this.#state.places.ticks }; if (on === saved) delete ticks[p.id]; else ticks[p.id] = on;
    this.setPlaces({ ticks });
  }
  private allPlaces(): DiscoveryPlace[] { return [...(this.#state.places.top ?? []), ...Object.values(this.#state.places.children).flat()]; }
  /** What "Allow N folders" sends: new folders allowed, allowed ones taken back, subfolders left out or brought back. */
  pendingPlaces() {
    const allow: string[] = [], deny: string[] = [], exclude: string[] = [];
    for (const p of this.allPlaces()) {
      const want = this.#state.places.ticks[p.id]; if (want === undefined) continue;
      if (want) { if (p.state === 'exclude') deny.push(p.id); else if (p.inherited !== 'allow') allow.push(p.id); }
      else if (p.state === 'allow') deny.push(p.id); else if (p.inherited === 'allow') exclude.push(p.id);
    }
    return { allow: [...new Set(allow)], deny: [...new Set(deny)], exclude: [...new Set(exclude)] };
  }
  async applyPlaces() {
    const p = this.pendingPlaces(); const body = Object.fromEntries(Object.entries(p).filter(([, v]) => v.length));
    if (!Object.keys(body).length) return;
    const ok = await this.act(`${DISCOVERY_PATH}/places`, body, [p.allow.length ? tr('discovery.foldersAllowed', { count: p.allow.length }) : '', p.deny.length ? tr('discovery.foldersChangedBack', { count: p.deny.length }) : '', p.exclude.length ? tr('discovery.foldersLeftOut', { count: p.exclude.length }) : ''].filter(Boolean).join(' '), 'PUT');
    if (ok) { this.setPlaces({ ticks: {} }); await this.refreshPlaces(); }
  }
  private async refreshPlaces() {
    await this.loadPlaces();
    for (const id of this.#state.places.open) { try { const r = await this.request('GET', `${DISCOVERY_PATH}/places?parent=${id}`); if (r.status === 200 && record(r.body) && Array.isArray(r.body.places)) this.setPlaces({ children: { ...this.#state.places.children, [id]: r.body.places as DiscoveryPlace[] } }); } catch { /* keep */ } }
  }
  async addPlace(folder: string) {
    const f = folder.trim(); if (!f) return;
    const ok = await this.act(`${DISCOVERY_PATH}/places`, { path: f }, tr('discovery.folderAllowed'), 'POST');
    if (ok) await this.refreshPlaces();
  }
  async count(id: string) {
    this.setPlaces({ counts: { ...this.#state.places.counts, [id]: tr('discovery.counting') } });
    try {
      const r = await this.request('POST', `${DISCOVERY_PATH}/places/${id}/count`);
      const b = r.body as { files?: number; bytes?: number; capped?: boolean };
      const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`);
      this.setPlaces({ counts: { ...this.#state.places.counts, [id]: r.status === 200 ? tr(b.capped ? 'discovery.countOverFiles' : 'discovery.countFiles', { files: (b.files ?? 0).toLocaleString('en'), size: size(b.bytes ?? 0) }) : tr('discovery.couldNotCount') } });
    } catch { this.setPlaces({ counts: { ...this.#state.places.counts, [id]: tr('discovery.couldNotCount') } }); }
  }
  setFileKind(kind: FileKind, on: boolean) { return this.act(`${DISCOVERY_PATH}/kinds`, { [kind]: on }, on ? tr('discovery.resultReadNext') : tr('discovery.resultNoLongerRead'), 'PUT'); }
  hideKind(rootId: string, kind: DiscoveryKind, on: boolean) { return this.act(`${DISCOVERY_PATH}/roots/${rootId}/hidden`, { kind, on }, on ? tr('discovery.resultKindHidden', { kind: KIND_LABEL[kind] }) : tr('discovery.resultShownAgain'), 'PUT'); }
  async ignoreMany(ids: readonly string[]) {
    let n = 0; for (const id of ids) { try { const r = await this.request('POST', `${DISCOVERY_PATH}/items/${id}/ignore`, { on: true }); if (r.status === 200) n++; } catch { /* counted */ } }
    this.publish({ selected: [], result: tr('discovery.resultNotShownAgain', { n: String(n) }) }); await this.reload();
  }
  // ---- merged projects ----
  startMerge(ids: readonly string[], name = '') { this.close(); this.publish({ merge: { ids: [...new Set(ids)], name } }); }
  setMerge(p: Partial<{ ids: string[]; name: string }>) { if (this.#state.merge) this.publish({ merge: { ...this.#state.merge, ...p } }); }
  cancelMerge() { this.publish({ merge: null }); }
  async merge() {
    const m = this.#state.merge; if (!m || m.ids.length < 2 || !m.name.trim()) return;
    const ok = await this.act(`${DISCOVERY_PATH}/groups`, { name: m.name.trim(), roots: [...m.ids] }, tr('discovery.resultMerged', { name: m.name.trim() }), 'POST');
    if (ok) { const g = this.#state.view?.roots.find(r => r.name === m.name.trim() && r.group); this.publish({ merge: null, ...(g ? { rootId: g.id } : {}) }); }
  }
  separate(groupId: string) { return this.act(`${DISCOVERY_PATH}/groups/${groupId}`, undefined, tr('discovery.resultSeparated'), 'DELETE'); }
  dismissSuggestion(s: MergeSuggestion) { return this.act(`${DISCOVERY_PATH}/suggestions/${s.key}/dismiss`, undefined, tr('discovery.resultNotSuggested'), 'POST'); }
  dispose() { this.#disposed = true; this.#ticket++; this.#listeners.clear(); }
}
