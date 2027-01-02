// The desktop Memory window (boards M21–M36): which place is open in the
// sidebar, groups of projects, Trash, a project's Design and Databases views,
// and one undo list for every reversible change (Move to Trash, Move, Edit,
// Pin, groups). Routes that the backend has not shipped yet answer 404; the
// window then says "not available yet" instead of an error.
import { tr } from './i18n';
import { Store, codeOf, drawerName } from './memory-store';
import type { Requester } from './memory-store';
import { queryString } from './memory-pages-contract.js';
import type { ExplorerItem, ExplorerPage, PinnedFact, WeeklySummary } from './memory-pages-contract.js';
import type { DatabaseLevel, ProjectDatabases, ProjectDesign, ProjectGroup, TrashItem, TrashList } from './memory-desktop-contract.js';

/** A sidebar place: Needs you, All memories, a drawer kind, a project, a group, an agent, one person (P9), Archived or Trash. */
export type Place = 'needs' | 'helper' | 'all' | 'owner' | 'experience' | 'tasks' | 'people' | 'agents' | 'archived' | 'trash' | `project:${string}` | `group:${string}` | `agent:${string}` | `people:${string}`;
export type ProjectView = 'memories' | 'design' | 'databases' | 'files';
/** Views that fill the content area from the ⋯ menu (Project files: from the Coding apps group, P6). */
export type Extra = 'map' | 'handoffs' | 'files' | 'project-files' | null;
export type Toast = { id: number; text: string; undo: boolean; show?: Place };
export type Missing = 'missing';

export type DesktopState = Readonly<{
  place: Place; projectView: ProjectView; extra: Extra;
  groups: readonly ProjectGroup[] | null | Missing;
  trash: TrashList | null | Missing; trashOpen: string | null;
  design: ProjectDesign | null | Missing; logoOpen: string | null;
  databases: ProjectDatabases | null | Missing; databaseOpen: string | null;
  /** A group's projects with their newest memories. */
  groupItems: Readonly<Record<string, readonly ExplorerItem[]>>;
  /** Pinned facts of the open project (or the company for All memories). */
  pinned: readonly PinnedFact[];
  toast: Toast | null; undoDepth: number; busy: boolean;
  needsMode: 'one' | 'list';
  collapsed: readonly string[];
  /** Projects you joined to a group while groups wait for the backend (shown, never sent). */
  details: 'memory' | 'project' | 'group' | null;
}>;

type Undo = { label: string; run: () => Promise<boolean> };
const placeScope = (p: Place): string | null => p === 'all' ? 'company' : p === 'owner' || p === 'experience' ? p : p === 'tasks' ? 'kind:task' : p === 'people' ? 'kind:people'
  : p.startsWith('project:') || p.startsWith('agent:') || p.startsWith('people:') ? p : null;
export { placeScope };

/** "flowxtra" → a stable tile colour for a project (or an agent avatar). */
export function tileColour(key: string): string {
  const colours = ['#2F6FED', '#0E9F8E', '#C2410C', '#7C3AED', '#B45309', '#0891B2', '#BE185D', '#4D7C0F', '#6D28D9', '#0F766E'];
  let h = 0; for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return colours[h % colours.length];
}
const letters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
/** The letter on a name's tile. A name that starts with an emoji gets the whole emoji, not half of it. */
export const initial = (name: string) => (letters.segment(name.trim()).containing(0)?.segment ?? '?').toUpperCase();

export class MemoryDesktopController extends Store<DesktopState> {
  #undo: Undo[] = [];
  #toastId = 0;
  #ticket = 0;
  constructor(client: Requester, private readonly onRestore: () => void = () => {}) {
    super({ place: 'all', projectView: 'memories', extra: null, groups: null, trash: null, trashOpen: null, design: null, logoOpen: null, databases: null, databaseOpen: null,
      groupItems: {}, pinned: [], toast: null, undoDepth: 0, busy: false, needsMode: 'one', collapsed: [], details: null }, client);
  }

  // ---- places ----
  open(place: Place) {
    const s = this.getSnapshot();
    if (place === s.place && !s.extra) return;
    ++this.#ticket;
    this.publish({ place, extra: null, projectView: 'memories', design: null, databases: null, logoOpen: null, databaseOpen: null, trashOpen: null, details: null, pinned: [] });
    if (place === 'trash') void this.loadTrash();
    if (place.startsWith('group:')) void this.loadGroupItems(place.slice(6));
    if (place.startsWith('project:') || place === 'all') void this.loadPinned();
  }
  setView(projectView: ProjectView) {
    this.publish({ projectView, extra: null });
    const slug = this.project();
    if (!slug) return;
    if (projectView === 'design' && this.getSnapshot().design === null) void this.loadDesign(slug);
    if (projectView === 'databases' && this.getSnapshot().databases === null) void this.loadDatabases(slug);
  }
  setExtra(extra: Extra) { this.publish({ extra }); }
  setNeedsMode(needsMode: 'one' | 'list') { this.publish({ needsMode }); }
  showDetails(details: DesktopState['details']) { this.publish({ details }); }
  toggleCollapsed(key: string) { const c = this.getSnapshot().collapsed; this.publish({ collapsed: c.includes(key) ? c.filter(x => x !== key) : [...c, key] }); }
  project(): string | null { const p = this.getSnapshot().place; return p.startsWith('project:') ? p.slice(8) : null; }

  // ---- notices and undo ----
  say(text: string, undo = false, show?: Place) { this.publish({ toast: { id: ++this.#toastId, text, undo, show } }); }
  dismiss(id: number) { if (this.getSnapshot().toast?.id === id) this.publish({ toast: null }); }
  /** Records a reversible change: the notice offers Undo and ⌘Z runs it. */
  remember(label: string, run: () => Promise<boolean>, show?: Place) {
    this.#undo.push({ label, run }); if (this.#undo.length > 30) this.#undo.shift();
    this.publish({ undoDepth: this.#undo.length });
    this.say(label, true, show);
  }
  async undo(): Promise<boolean> {
    const u = this.#undo.pop();
    this.publish({ undoDepth: this.#undo.length });
    if (!u) { this.say(tr('memory-desktop-text.nothingToUndo')); return false; }
    this.publish({ busy: true });
    const ok = await u.run().catch(() => false);
    this.publish({ busy: false });
    this.say(ok ? tr('memory-desktop-text.undone', { label: u.label.replace(/\.$/, '') }) : tr('memory-desktop-text.undoFailed'));
    return ok;
  }

  // ---- About you (facts about the owner only) ----
  #cleanupChecked = false;
  /**
   * Once per window: the backend's one-time About you cleanup. When it moved
   * notes and that was not shown yet, one notice says so with Undo (⌘Z too);
   * Undo brings back exactly what it moved.
   */
  async aboutYouCleanup(): Promise<boolean> {
    if (this.#cleanupChecked) return false;
    this.#cleanupChecked = true;
    let s: { notice?: boolean; total?: number } | null = null;
    try { const r = await this.req('GET', '/api/memory/about-you/cleanup'); s = r.status === 200 ? r.body as { notice?: boolean; total?: number } : null; } catch { return false; }
    if (!s?.notice || !s.total) return false;
    const n = s.total;
    this.remember(tr('memory-desktop-text.movedOutOfAboutYou', { count: n }), async () => {
      try { const r = await this.req('POST', '/api/memory/about-you/cleanup/undo'); if (r.status !== 200) return false; } catch { return false; }
      this.onRestore();
      if (this.getSnapshot().place === 'trash') void this.loadTrash();
      return true;
    }, 'owner');
    try { await this.req('POST', '/api/memory/about-you/cleanup/seen'); } catch { /* shown again next time */ }
    return true;
  }
  /** "Ask my AI apps": each connected coding app says what it knows about the owner; new facts land in About you. */
  async askApps(): Promise<number> {
    this.publish({ busy: true });
    this.say(tr('memory-desktop-text.askingApps'));
    try {
      const r = await this.req('POST', '/api/memory/about-you/ask-apps');
      this.publish({ busy: false });
      if (r.status !== 200) { this.say(tr('memory-desktop-text.askAppsFailed')); return 0; }
      const out = r.body as { saved?: number; apps?: Array<{ name: string; state: string; saved: number }> };
      const apps = out.apps ?? [];
      const answered = apps.filter(a => a.state === 'saved').map(a => a.name);
      const saved = out.saved ?? 0;
      if (!apps.length || apps.every(a => a.state === 'not_connected')) this.say(tr('memory-desktop-text.noAppConnected'));
      else if (saved > 0) this.say(tr('memory-desktop-text.addedFacts', { count: saved, apps: answered.join(tr('memory-desktop-text.joinAnd')) }));
      else this.say(answered.length ? tr('memory-desktop-text.appsToldNothingNew') : tr('memory-desktop-text.appsNoAnswer'));
      return saved;
    } catch { this.publish({ busy: false }); this.say(tr('memory-desktop-text.askAppsOffline')); return 0; }
  }

  // ---- Move to Trash (one or several memories) ----
  async trash(items: ReadonlyArray<{ id: string; text: string }>): Promise<boolean> {
    if (!items.length) return false;
    this.publish({ busy: true });
    const done: string[] = [];
    for (const i of items) {
      try { const r = await this.req('DELETE', `/api/memory/${encodeURIComponent(i.id)}`); if (r.status === 200) done.push(i.id); } catch { /* counted below */ }
    }
    this.publish({ busy: false });
    if (!done.length) { this.say(tr('memory-desktop-text.nothingTrashed')); return false; }
    const first = items.find(i => i.id === done[0])!;
    this.remember(done.length === 1 ? tr('memory-desktop-text.movedOneToTrash', { text: first.text.slice(0, 60) }) : tr('memory-desktop-text.movedManyToTrash', { count: done.length }), () => this.restoreMany(done), 'trash');
    if (this.getSnapshot().place === 'trash') void this.loadTrash();
    return true;
  }
  private async restoreMany(ids: readonly string[]): Promise<boolean> {
    let ok = 0;
    for (const id of ids) {
      try {
        const r = await this.req('POST', `/api/memory/${encodeURIComponent(id)}/restore`);
        // 409 not_in_trash: it is already back.
        if (r.status === 200 || codeOf(r) === 'not_in_trash') ok++;
        else if (r.status === 404 && codeOf(r) !== 'not_found') { this.say(tr('memory-desktop-text.restoreNotYet')); return false; }
      } catch { /* counted */ }
    }
    if (ok > 0) this.onRestore();
    if (this.getSnapshot().place === 'trash') void this.loadTrash();
    return ok === ids.length;
  }

  // ---- Trash ----
  async loadTrash() {
    const t = this.#ticket;
    try {
      const r = await this.req('GET', '/api/memory/trash');
      if (t !== this.#ticket && this.getSnapshot().place !== 'trash') return;
      this.publish({ trash: r.status === 200 ? r.body as TrashList : r.status === 404 ? 'missing' : null });
      if (r.status !== 200 && r.status !== 404) this.say(tr('memory-desktop-text.trashReadFailed'));
    } catch { this.publish({ trash: null }); this.say(tr('memory-desktop-text.trashReadOffline')); }
  }
  openTrashItem(id: string | null) { this.publish({ trashOpen: id }); }
  async restore(item: TrashItem): Promise<boolean> {
    this.publish({ busy: true });
    let ok = false;
    try {
      const r = item.kind === 'project'
        ? await this.req('POST', `/api/memory/trash/projects/${encodeURIComponent(item.id.slice(8))}/restore`)
        : await this.req('POST', `/api/memory/${encodeURIComponent(item.id)}/restore`);
      ok = r.status === 200;
    } catch { /* below */ }
    this.publish({ busy: false });
    if (!ok) { this.say(tr('memory-desktop-text.restoreFailed')); return false; }
    this.say(item.kind === 'project' ? tr('memory-desktop-text.projectBack') : tr('memory-desktop-text.restoredTo', { place: drawerName(item.drawer) }));
    this.publish({ trashOpen: null });
    this.onRestore();
    await this.loadTrash();
    return true;
  }
  /** Forget now (one) or Empty Trash (all): the only memory actions that ask first. */
  async forgetForGood(ids?: readonly string[]): Promise<boolean> {
    this.publish({ busy: true });
    try {
      // Trash rows of whole projects are `project:<slug>`; the backend takes them as `projects`.
      const memories = ids?.filter(i => !i.startsWith('project:')) ?? []; const projects = ids?.filter(i => i.startsWith('project:')).map(i => i.slice(8)) ?? [];
      const r = await this.req('POST', '/api/memory/trash/empty', ids ? { confirm: 'EMPTY', ...(memories.length ? { ids: memories } : {}), ...(projects.length ? { projects } : {}) } : { confirm: 'EMPTY' });
      this.publish({ busy: false });
      if (r.status !== 200) { this.say(tr('memory-desktop-text.nothingForgotten')); return false; }
      const out = r.body as { forgotten: number; projects: number };
      this.say(out.projects ? tr('memory-desktop-text.forgotWithProjects', { count: out.forgotten, projects: tr('memory-desktop-text.projectCount', { count: out.projects }) }) : tr('memory-desktop-text.forgot', { count: out.forgotten }));
      this.publish({ trashOpen: null });
      await this.loadTrash();
      return true;
    } catch { this.publish({ busy: false }); this.say(tr('memory-desktop-text.nothingForgottenOffline')); return false; }
  }
  /** ⋯ › Move the whole project to Trash (undo restores it). */
  async trashProject(slug: string, name: string): Promise<boolean> {
    try {
      const r = await this.req('POST', `/api/memory/trash/projects/${encodeURIComponent(slug)}`);
      if (r.status === 404) { this.say(tr('memory-desktop-text.trashProjectNotYet')); return false; }
      if (r.status !== 200) { this.say(tr('memory-desktop-text.trashProjectFailed')); return false; }
      this.remember(tr('memory-desktop-text.movedProjectToTrash', { name }), async () => (await this.req('POST', `/api/memory/trash/projects/${encodeURIComponent(slug)}/restore`)).status === 200, 'trash');
      this.open('all');
      return true;
    } catch { this.say(tr('memory-desktop-text.trashProjectOffline')); return false; }
  }

  // ---- Move, edit, pin: done elsewhere, undone here ----
  moved(id: string, from: string, to: string, text: string) {
    this.remember(tr('memory-desktop-text.movedTextTo', { text: text.slice(0, 50), place: drawerName(to) }), async () => (await this.req('POST', `/api/memory/${encodeURIComponent(id)}/move`, { drawer: from })).status === 200);
  }
  movedMany(from: ReadonlyArray<{ id: string; drawer: string }>, to: string) {
    if (!from.length) return;
    this.remember(tr('memory-desktop-text.movedManyTo', { count: from.length, place: drawerName(to) }), async () => {
      let ok = 0;
      for (const f of from) { try { if ((await this.req('POST', `/api/memory/${encodeURIComponent(f.id)}/move`, { drawer: f.drawer })).status === 200) ok++; } catch { /* counted */ } }
      return ok === from.length;
    });
  }
  async editPinned(fact: PinnedFact, text: string): Promise<boolean> {
    try {
      const r = await this.req('PATCH', `/api/memory/scopes/pinned/${encodeURIComponent(fact.id)}`, { text });
      if (r.status !== 200) { this.say(tr('memory-desktop-text.pinnedNotChanged')); return false; }
      this.remember(tr('memory-desktop-text.pinnedChanged'), async () => (await this.req('PATCH', `/api/memory/scopes/pinned/${encodeURIComponent(fact.id)}`, { text: fact.text })).status === 200 && (await this.loadPinned(), true));
      void this.loadPinned();
      return true;
    } catch { return false; }
  }
  edited(id: string, before: { content: string; importance: number }) {
    this.remember(tr('memory-desktop-text.savedChange'), async () => (await this.req('PUT', `/api/memory/${encodeURIComponent(id)}`, before)).status === 200);
  }
  /** History › Bring back: an older text becomes current again (a new version; undo goes back). */
  async bringBack(id: string, now: string, older: string): Promise<boolean> {
    try {
      const r = await this.req('PUT', `/api/memory/${encodeURIComponent(id)}`, { content: older });
      if (r.status !== 200) { this.say(tr('memory-desktop-text.bringBackFailed')); return false; }
      this.remember(tr('memory-desktop-text.broughtBack'), async () => (await this.req('PUT', `/api/memory/${encodeURIComponent(id)}`, { content: now })).status === 200);
      return true;
    } catch { this.say(tr('memory-desktop-text.bringBackOffline')); return false; }
  }
  /** Pin a memory for every agent of its project (or the company). */
  async pin(text: string, drawerId: string): Promise<boolean> {
    const scope = drawerId.startsWith('project:') ? drawerId : 'company';
    try {
      const r = await this.req('POST', '/api/memory/scopes/pinned', { scope, text: text.slice(0, 1000) });
      if (r.status !== 200 && r.status !== 201) { this.say(tr('memory-desktop-text.pinFailed')); return false; }
      const fact = (r.body as { fact: PinnedFact }).fact;
      this.remember((scope === 'company' ? tr('memory-desktop-text.pinnedForEveryAgent') : tr('memory-desktop-text.pinnedForEveryAgentOf', { place: drawerName(scope) })), async () => (await this.req('DELETE', `/api/memory/scopes/pinned/${encodeURIComponent(fact.id)}`)).status === 200);
      void this.loadPinned();
      return true;
    } catch { this.say(tr('memory-desktop-text.pinOffline')); return false; }
  }
  async unpin(fact: PinnedFact): Promise<boolean> {
    try {
      const r = await this.req('DELETE', `/api/memory/scopes/pinned/${encodeURIComponent(fact.id)}`);
      if (r.status !== 200) { this.say(tr('memory-desktop-text.unpinFailed')); return false; }
      this.remember(tr('memory-desktop-text.unpinned'), async () => { const b = await this.req('POST', '/api/memory/scopes/pinned', { scope: fact.scope, text: fact.text }); return b.status === 200 || b.status === 201; });
      void this.loadPinned();
      return true;
    } catch { return false; }
  }
  async loadPinned() {
    const place = this.getSnapshot().place;
    const scope = place === 'all' ? 'company' : place.startsWith('project:') ? place : null;
    if (!scope) return;
    const r = await this.read<{ facts: PinnedFact[] }>('/api/memory/scopes/pinned' + queryString({ scope }));
    if (this.getSnapshot().place === place) this.publish({ pinned: r?.facts ?? [] });
  }

  /** ⋯ › Weekly summary (was on the old Home). */
  weekly() { return this.read<WeeklySummary>('/api/memory/weekly-summary'); }

  // ---- groups of projects ----
  async loadGroups() {
    try {
      const r = await this.req('GET', '/api/memory/groups');
      this.publish({ groups: r.status === 200 ? (r.body as { groups: ProjectGroup[] }).groups : r.status === 404 ? 'missing' : this.getSnapshot().groups });
    } catch { /* keeps what it had */ }
  }
  groupOf(slug: string): ProjectGroup | null { const g = this.getSnapshot().groups; return Array.isArray(g) ? (g as readonly ProjectGroup[]).find(x => x.projects.includes(slug)) ?? null : null; }
  private notYet(): boolean {
    if (this.getSnapshot().groups !== 'missing') return false;
    this.say(tr('memory-desktop-text.groupsNotYet'));
    return true;
  }
  async createGroup(name: string, projects: readonly string[]): Promise<boolean> {
    if (this.notYet() || !name.trim()) return false;
    // A project is in at most one group: take it out of its old group first.
    for (const slug of projects) { const old = this.groupOf(slug); if (old) await this.setProjects(old.id, old.projects.filter(p => p !== slug)); }
    try {
      const r = await this.req('POST', '/api/memory/groups', { name: name.trim().slice(0, 80), projects: [...projects] });
      if (r.status !== 200 && r.status !== 201) { this.say(codeOf(r) === 'name_taken' ? tr('memory-desktop-text.groupNameTaken') : tr('memory-desktop-text.groupNotMade')); return false; }
      const g = (r.body as { group: ProjectGroup }).group;
      await this.loadGroups();
      this.remember(tr('memory-desktop-text.madeGroup', { name: g.name }), async () => { const d = await this.req('DELETE', `/api/memory/groups/${encodeURIComponent(g.id)}`); await this.loadGroups(); return d.status === 200; }, `group:${g.id}`);
      return true;
    } catch { this.say(tr('memory-desktop-text.groupNotMadeOffline')); return false; }
  }
  private async setProjects(id: string, projects: readonly string[]) {
    const r = await this.req('PUT', `/api/memory/groups/${encodeURIComponent(id)}/projects`, { projects: [...projects] });
    return r.status === 200;
  }
  /** Drag a project onto a group (or out: groupId null). */
  async moveToGroup(slug: string, groupId: string | null): Promise<boolean> {
    if (this.notYet()) return false;
    const groups = this.getSnapshot().groups as ProjectGroup[];
    const old = this.groupOf(slug); const target = groupId ? groups.find(g => g.id === groupId) : null;
    if ((old?.id ?? null) === (groupId ?? null)) return false;
    try {
      if (old && !(await this.setProjects(old.id, old.projects.filter(p => p !== slug)))) { this.say(tr('memory-desktop-text.projectNotMoved')); return false; }
      if (target && !(await this.setProjects(target.id, [...target.projects, slug]))) { this.say(tr('memory-desktop-text.projectNotMoved')); await this.loadGroups(); return false; }
      await this.loadGroups();
      this.remember(target ? tr('memory-desktop-text.movedProjectToGroup', { project: slug, group: target.name }) : tr('memory-desktop-text.tookProjectOut', { project: slug, group: String(old?.name) }), async () => {
        const back = old ? await this.moveToGroupQuiet(slug, old.id) : await this.moveToGroupQuiet(slug, null);
        return back;
      });
      return true;
    } catch { this.say(tr('memory-desktop-text.projectNotMovedOffline')); return false; }
  }
  private async moveToGroupQuiet(slug: string, groupId: string | null): Promise<boolean> {
    await this.loadGroups();
    const all = this.getSnapshot().groups; if (!Array.isArray(all)) return false;
    const groups = all as readonly ProjectGroup[];
    const old = this.groupOf(slug); const target = groupId ? groups.find(g => g.id === groupId) : null;
    if (old) await this.setProjects(old.id, old.projects.filter(p => p !== slug));
    if (target) await this.setProjects(target.id, [...target.projects.filter(p => p !== slug), slug]);
    await this.loadGroups();
    return true;
  }
  async updateGroup(id: string, patch: { name?: string; shareWithin?: boolean }): Promise<boolean> {
    if (this.notYet()) return false;
    const before = (this.getSnapshot().groups as ProjectGroup[]).find(g => g.id === id);
    try {
      const r = await this.req('PATCH', `/api/memory/groups/${encodeURIComponent(id)}`, patch);
      if (r.status !== 200) { this.say(codeOf(r) === 'name_taken' ? tr('memory-desktop-text.groupNameTaken') : tr('memory-desktop-text.groupNotChanged')); return false; }
      await this.loadGroups();
      if (before) this.remember(patch.name ? tr('memory-desktop-text.renamedGroup', { name: patch.name }) : patch.shareWithin ? tr('memory-desktop-text.groupShareOn') : tr('memory-desktop-text.groupShareOff'),
        async () => (await this.req('PATCH', `/api/memory/groups/${encodeURIComponent(id)}`, patch.name ? { name: before.name } : { shareWithin: before.shareWithin })).status === 200 && (await this.loadGroups(), true));
      return true;
    } catch { return false; }
  }
  /** Ungroup: the projects stay, only the group goes (undo makes it again). */
  async ungroup(id: string): Promise<boolean> {
    if (this.notYet()) return false;
    const g = (this.getSnapshot().groups as ProjectGroup[]).find(x => x.id === id);
    if (!g) return false;
    try {
      const r = await this.req('DELETE', `/api/memory/groups/${encodeURIComponent(id)}`);
      if (r.status !== 200) { this.say(tr('memory-desktop-text.groupNotRemoved')); return false; }
      await this.loadGroups();
      if (this.getSnapshot().place === `group:${id}`) this.open('all');
      this.remember(tr('memory-desktop-text.ungrouped', { name: g.name }), async () => {
        const b = await this.req('POST', '/api/memory/groups', { name: g.name, shareWithin: g.shareWithin, projects: g.projects, ...(g.label ? { label: g.label } : {}) });
        await this.loadGroups(); return b.status === 200 || b.status === 201;
      });
      return true;
    } catch { return false; }
  }
  private async loadGroupItems(id: string) {
    const g = Array.isArray(this.getSnapshot().groups) ? (this.getSnapshot().groups as ProjectGroup[]).find(x => x.id === id) : null;
    if (!g) return;
    const pages = await Promise.all(g.projects.slice(0, 20).map(slug => this.read<ExplorerPage>('/api/memory/scopes/memories' + queryString({ scope: `project:${slug}`, limit: 8 }))));
    if (this.getSnapshot().place !== `group:${id}`) return;
    this.publish({ groupItems: Object.fromEntries(g.projects.slice(0, 20).map((slug, i) => [slug, pages[i]?.items ?? []])) });
  }

  // ---- a project's Design and Databases ----
  async loadDesign(slug: string) {
    try {
      const r = await this.req('GET', `/api/memory/projects/${encodeURIComponent(slug)}/design`);
      if (this.project() !== slug) return;
      this.publish({ design: r.status === 200 ? r.body as ProjectDesign : r.status === 404 ? 'missing' : null });
    } catch { this.publish({ design: null }); }
  }
  openLogo(id: string | null) { this.publish({ logoOpen: id }); }
  private async patchDesign(slug: string, patch: Record<string, unknown>, undoPatch: Record<string, unknown> | null, label: string): Promise<boolean> {
    try {
      const r = await this.req('PATCH', `/api/memory/projects/${encodeURIComponent(slug)}/design`, patch);
      if (r.status !== 200) { this.say(codeOf(r) === 'no_change' ? tr('memory-desktop-text.nothingChanged') : tr('memory-desktop-text.designNotChanged')); return false; }
      this.publish({ design: r.body as ProjectDesign });
      if (undoPatch) this.remember(label, async () => { const u = await this.req('PATCH', `/api/memory/projects/${encodeURIComponent(slug)}/design`, undoPatch); if (u.status === 200) this.publish({ design: u.body as ProjectDesign }); return u.status === 200; });
      else this.say(label);
      return true;
    } catch { this.say(tr('memory-desktop-text.designNotChangedOffline')); return false; }
  }
  /** Logo inspector: set as the main logo (undo puts the old main back) or "not a logo" (the file never changes). */
  setMainLogo(slug: string, id: string | null) {
    const d = this.getSnapshot().design; const before = d && d !== 'missing' ? d.logos.find(l => l.main)?.id ?? null : null;
    return this.patchDesign(slug, { mainLogo: id }, { mainLogo: before }, id ? tr('memory-desktop-text.setMainLogo') : tr('memory-desktop-text.mainLogoAuto'));
  }
  notLogo(slug: string, id: string) { this.publish({ logoOpen: null }); return this.patchDesign(slug, { notLogo: id }, null, tr('memory-desktop-text.notLogo')); }
  setMainColour(slug: string, value: string) {
    const d = this.getSnapshot().design; const before = d && d !== 'missing' ? d.colours.find(c => c.main)?.value : undefined;
    return this.patchDesign(slug, { mainColour: value }, before ? { mainColour: before } : null, tr('memory-desktop-text.mainColour', { value }));
  }
  setWriteFile(slug: string, on: boolean) { return this.patchDesign(slug, { writeFile: on }, { writeFile: !on }, on ? tr('memory-desktop-text.designFileOn') : tr('memory-desktop-text.designFileOff')); }
  /** The last automatic design change goes back (the notice's Undo for "Found the design"). */
  async undoDesign(slug: string): Promise<boolean> {
    try {
      const r = await this.req('POST', `/api/memory/projects/${encodeURIComponent(slug)}/design/undo`);
      if (r.status !== 200) { this.say(tr('memory-desktop-text.nothingToUndoDesign')); return false; }
      this.publish({ design: r.body as ProjectDesign }); this.say(tr('memory-desktop-text.designUndone'));
      return true;
    } catch { return false; }
  }
  /** Needs you: two main colours found in a project (board M31 J4). */
  async designConflicts(): Promise<Array<{ project: string; question: string; options: Array<{ name: string; value: string; source: string }> }>> {
    const r = await this.read<{ conflicts: Array<{ project: string; question: string; options: Array<{ name: string; value: string; source: string }> }> }>('/api/memory/projects/design-conflicts');
    return r?.conflicts ?? [];
  }
  async loadDatabases(slug: string) {
    try {
      const r = await this.req('GET', `/api/memory/projects/${encodeURIComponent(slug)}/databases`);
      if (this.project() !== slug) return;
      this.publish({ databases: r.status === 200 ? r.body as ProjectDatabases : r.status === 404 ? 'missing' : null });
    } catch { this.publish({ databases: null }); }
  }
  openDatabase(id: string | null) { this.publish({ databaseOpen: id }); }
  /** What one agent may do with this project's databases (null = back to the default). */
  async setLevel(slug: string, agentId: string, level: DatabaseLevel | null): Promise<boolean> {
    const d = this.getSnapshot().databases;
    const before = d && d !== 'missing' ? d.access.find(a => a.agentId === agentId)?.level ?? null : null;
    try {
      const r = await this.req('PATCH', `/api/memory/projects/${encodeURIComponent(slug)}/databases`, { agentId, level });
      if (r.status !== 200) { this.say(tr('memory-desktop-text.permissionNotChanged')); return false; }
      await this.loadDatabases(slug);
      this.remember(tr('memory-desktop-text.permissionChanged'), async () => (await this.req('PATCH', `/api/memory/projects/${encodeURIComponent(slug)}/databases`, { agentId, level: before })).status === 200 && (await this.loadDatabases(slug), true));
      return true;
    } catch { return false; }
  }

}
