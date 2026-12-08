// MEM-UI-01 P8 (board M9): who may read and write memory, set once per level
// (company → department → project) with agent exceptions (optionally until a
// date). Changes collect in a draft; the server previews how many agents and
// projects change; "Apply" sends exactly the previewed changes with the
// preview's hash and confirm: true. "Check one agent" explains its access.
import { Store, codeOf } from './memory-store';
import type { Requester } from './memory-store';
import { DRAWER_KINDS, queryString } from './memory-pages-contract.js';
import type { AccessChange, AccessColumn, AccessCounts, AccessMode, AccessOverview, AccessPreview, AccessRule, DrawerKind, EffectiveAccess, ScopeAgents, TemplateDetail } from './memory-pages-contract.js';
import { tr } from './i18n';

export type Cell = { read: boolean; write: boolean; own: boolean };
export type Level = { key: string; scope: string; agentId: string | null; label: string; note: string };
export type ExceptionDraft = { agentId: string; kind: DrawerKind; access: 'read' | 'write' | 'none'; until: string; reason: string };
export type AccessState = Readonly<{
  phase: 'idle' | 'loading' | 'ready' | 'error'; notice?: string; busy: boolean;
  overview: AccessOverview | null; agents: ReadonlyArray<{ id: string; name: string }>;
  changes: readonly AccessChange[]; preview: AccessPreview | null; showSample: boolean; result?: string;
  checkAgent: string; effective: EffectiveAccess | null;
  exception: ExceptionDraft | null;
  /** MEM-GAPS-02: who reads one column of the open scope; "read by N agents" per project; one template's agents. */
  whoColumn: AccessColumn; who: ScopeAgents | null; counts: AccessCounts | null; template: TemplateDetail | null;
}>;

const ruleKey = (scope: string, agentId: string | null | undefined, kind: string) => `${scope}|${agentId ?? ''}|${kind}`;
/** The chain of scopes above (and including) a scope: company, its department, the project. */
export function chain(scope: string, departmentOf: (slug: string) => string): string[] {
  if (scope === 'company') return ['company'];
  if (scope.startsWith('department:')) return ['company', scope];
  const d = departmentOf(scope.slice(8));
  return ['company', ...(d && d !== 'general' ? [`department:${d}`] : []), scope];
}

export class MemoryAccessController extends Store<AccessState> {
  constructor(client: Requester) {
    super({ phase: 'idle', busy: false, overview: null, agents: [], changes: [], preview: null, showSample: false, checkAgent: '', effective: null, exception: null, whoColumn: 'project', who: null, counts: null, template: null }, client);
  }

  async load(scope?: string) {
    if (this.getSnapshot().phase !== 'ready') this.publish({ phase: 'loading', notice: undefined });
    const [o, a, counts] = await Promise.all([this.read<AccessOverview>('/api/memory/access'), this.read<{ agents: Array<{ id: string; name?: string }> }>('/api/agents'),
      this.read<AccessCounts>('/api/memory/access/counts' + queryString({ column: 'project', mode: 'read' }))]);
    if (!o) { this.publish({ phase: 'error', notice: tr('memory-access-text.notLoaded') }); return; }
    this.publish({ phase: 'ready', overview: o, counts, agents: (a?.agents ?? []).map(x => ({ id: x.id, name: x.name ?? x.id })).sort((x, y) => x.name.localeCompare(y.name)) });
    if (scope) await this.loadWho(scope);
  }

  /** Who reads one column (a drawer kind, company or department facts) in this scope, today. */
  async loadWho(scope: string, column: AccessColumn = this.getSnapshot().whoColumn) {
    this.publish({ whoColumn: column });
    const r = await this.read<ScopeAgents>('/api/memory/access/agents' + queryString({ scope, column, mode: 'read', limit: 50 }));
    if (this.getSnapshot().whoColumn === column) this.publish({ who: r });
  }
  async openTemplate(id: string) {
    const r = await this.read<TemplateDetail>(`/api/memory/access/templates/${encodeURIComponent(id)}` + queryString({ limit: 50 }));
    this.publish(r ? { template: r } : { notice: tr('memory-access-text.templateGone') });
  }
  closeTemplate() { this.publish({ template: null }); }

  /** Rules as they would be after the draft (the saved rules with the pending changes on top). */
  private rules(): Map<string, { read: AccessMode; write: AccessMode; endsAt: string | null }> {
    const s = this.getSnapshot();
    const out = new Map<string, { read: AccessMode; write: AccessMode; endsAt: string | null }>();
    for (const r of s.overview?.rules ?? []) if (!r.expired) out.set(ruleKey(r.scope, r.agentId, r.drawerKind), { read: r.read, write: r.write, endsAt: r.endsAt });
    for (const c of s.changes) {
      if (c.op === 'set_rule') out.set(ruleKey(c.scope, c.agentId, c.drawerKind), { read: c.read ?? 'inherit', write: c.write ?? 'inherit', endsAt: c.endsAt ?? null });
      if (c.op === 'clear_rule') out.delete(ruleKey(c.scope, c.agentId, c.drawerKind));
    }
    return out;
  }

  /** Presentation-only preview of scope rules, parity-checked against the backend
   * projectRuleCell. This does not include agent grants/templates/delegation and
   * must never authorize reads/writes. Check one agent uses the backend result.
   */
  cell(levels: readonly Level[], index: number, kind: DrawerKind): Cell {
    const rules = this.rules();
    let read = true, write = true, own = false;
    const lvl = levels[index];
    // Base levels from the top down to this one; an agent row also starts from all base levels.
    const base = lvl.agentId ? levels.filter(l => !l.agentId) : levels.slice(0, index + 1);
    for (const l of base) {
      const r = rules.get(ruleKey(l.scope, null, kind));
      if (r) { if (r.read !== 'inherit') read = r.read === 'allow'; if (r.write !== 'inherit') write = r.write === 'allow'; if (l === lvl) own = true; }
    }
    if (lvl.agentId) {
      for (const l of levels.filter(x => !x.agentId)) {
        const r = rules.get(ruleKey(l.scope, lvl.agentId, kind));
        if (r) { if (r.read !== 'inherit') read = r.read === 'allow'; if (r.write !== 'inherit') write = r.write === 'allow'; if (l.scope === lvl.scope) own = true; }
      }
    }
    return { read, write: read && write, own };
  }
  /** Agent exception rows at a scope (saved or drafted). */
  exceptionAgents(scope: string): string[] {
    return [...new Set([...this.rules().keys()].filter(k => k.startsWith(`${scope}|`) && k.split('|')[1]).map(k => k.split('|')[1]))];
  }
  endsAt(scope: string, agentId: string): string | null {
    for (const [k, r] of this.rules()) if (k.startsWith(`${scope}|${agentId}|`) && r.endsAt) return r.endsAt;
    return null;
  }

  /** Cycles a cell set at its own level: read only → read + write → none → inherited. */
  cycle(level: Level, kind: DrawerKind, current: Cell) {
    const next: AccessChange = !current.own ? { op: 'set_rule', scope: level.scope, agentId: level.agentId, drawerKind: kind, read: 'allow', write: 'deny' }
      : current.read && !current.write ? { op: 'set_rule', scope: level.scope, agentId: level.agentId, drawerKind: kind, read: 'allow', write: 'allow' }
      : current.read && current.write ? { op: 'set_rule', scope: level.scope, agentId: level.agentId, drawerKind: kind, read: 'deny', write: 'deny' }
      : { op: 'clear_rule', scope: level.scope, agentId: level.agentId, drawerKind: kind };
    this.addChange(next);
  }
  private addChange(c: AccessChange) {
    if (c.op !== 'set_rule' && c.op !== 'clear_rule') return;
    const key = ruleKey(c.scope, c.agentId, c.drawerKind);
    const rest = this.getSnapshot().changes.filter(x => !((x.op === 'set_rule' || x.op === 'clear_rule') && ruleKey(x.scope, x.agentId, x.drawerKind) === key));
    // Clearing a rule that was never saved just drops the draft.
    const saved = (this.getSnapshot().overview?.rules ?? []).some(r => ruleKey(r.scope, r.agentId, r.drawerKind) === key);
    const changes = c.op === 'clear_rule' && !saved ? rest : [...rest, c];
    this.publish({ changes, preview: null, result: undefined });
    void this.previewChanges();
  }
  discard() { this.publish({ changes: [], preview: null, showSample: false }); }
  toggleSample() { this.publish({ showSample: !this.getSnapshot().showSample }); }

  /** Asks the server what the draft changes (agents, projects); nothing is saved. */
  async previewChanges(keepNotice = false) {
    const changes = this.getSnapshot().changes;
    if (!changes.length) { this.publish({ preview: null }); return; }
    this.publish({ busy: true, ...(keepNotice ? {} : { notice: undefined }) });
    try {
      const r = await this.req('POST', '/api/memory/access/preview', { changes: [...changes] });
      if (this.getSnapshot().changes !== changes) return;
      this.publish({ busy: false, ...(r.status === 200 ? { preview: r.body as AccessPreview } : { preview: null, notice: accessNotice(codeOf(r)) }) });
    } catch { this.publish({ busy: false, notice: tr('memory-access-text.previewOffline') }); }
  }
  /** Saves exactly the previewed changes. */
  async apply() {
    const s = this.getSnapshot();
    if (!s.preview || !s.changes.length) return;
    this.publish({ busy: true, notice: undefined });
    try {
      const r = await this.req('POST', '/api/memory/access/apply', { changes: [...s.changes], expectedPreviewHash: s.preview.previewHash, confirm: true });
      if (r.status !== 200) {
        const code = codeOf(r);
        this.publish({ busy: false, notice: accessNotice(code) });
        if (code === 'preview_changed') { await this.load(); await this.previewChanges(true); }
        return;
      }
      const n = s.preview.agentsAffected;
      this.publish({ busy: false, changes: [], preview: null, showSample: false, result: tr('memory-access-text.savedAccessChanged', { count: n }) });
      await this.load();
      if (s.checkAgent) await this.check(s.checkAgent, null);
    } catch { this.publish({ busy: false, notice: tr('memory-access-text.unknownOutcome') }); }
  }

  /** "Check one agent": its effective access here, with every layer that decided it. */
  async check(agentId: string, project: string | null) {
    this.publish({ checkAgent: agentId, effective: null });
    if (!agentId) return;
    const e = await this.read<EffectiveAccess>(`/api/memory/access/effective/${encodeURIComponent(agentId)}` + queryString({ project: project ?? undefined }));
    if (this.getSnapshot().checkAgent === agentId) this.publish({ effective: e });
  }

  startException() { this.publish({ exception: { agentId: '', kind: 'project', access: 'read', until: '', reason: '' } }); }
  editException(p: Partial<ExceptionDraft>) { const e = this.getSnapshot().exception; if (e) this.publish({ exception: { ...e, ...p } }); }
  cancelException() { this.publish({ exception: null }); }
  /** Puts the exception into the draft (previewed like every change). */
  addException(scope: string) {
    const e = this.getSnapshot().exception;
    if (!e || !e.agentId) return;
    const until = e.until ? new Date(`${e.until}T23:59:00`).toISOString() : null;
    this.publish({ exception: null });
    this.addChange({ op: 'set_rule', scope, agentId: e.agentId, drawerKind: e.kind, read: e.access === 'none' ? 'deny' : 'allow', write: e.access === 'write' ? 'allow' : 'deny', endsAt: until, reason: e.reason.trim() || null });
  }
}

/** A column: its drawer kind and its label (read in the language on screen). */
const column = (kind: DrawerKind, key: string): [DrawerKind, string] => { const c: [DrawerKind, string] = [kind, '']; Object.defineProperty(c, 1, { get: () => tr(key), enumerable: true }); return c; };
export const KIND_COLUMNS: ReadonlyArray<[DrawerKind, string]> = [column('owner', 'memory-access-text.colAboutYou'), column('project', 'memory-access-text.colProjects'), column('experience', 'memory-access-text.colLessons'), column('task', 'memory-access-text.colTasks'), column('people', 'memory-access-text.colPeople')];
export const cellText = (c: Cell) => (c.write ? 'R+W' : c.read ? 'R' : '—');
export function accessNotice(code: string | undefined): string {
  switch (code) {
    case 'preview_changed': return tr('memory-access-text.previewChanged');
    case 'not_found': return tr('memory-access-text.notFound');
    case 'too_many': return tr('memory-access-text.tooMany');
    default: return tr('memory-access-text.notAccepted');
  }
}
/** "Marketing writer template → exception here adds write" from the layers that decided. */
export function whyText(e: EffectiveAccess, kind: DrawerKind): string {
  const k = e.kinds[kind];
  if (!k) return '';
  const word: Record<string, string> = { default: 'memory-access-text.layerDefault', company: 'memory-access-text.layerCompany', department: 'memory-access-text.layerDepartment', project: 'memory-access-text.layerProject', 'agent-company': 'memory-access-text.layerAgentCompany', 'agent-department': 'memory-access-text.layerAgentDepartment', 'agent-project': 'memory-access-text.layerAgentProject', 'agent-permissions': 'memory-access-text.layerAgentPermissions', 'role-template': 'memory-access-text.layerRoleTemplate' };
  const who = (w: { name?: string | null; layer: string }) => `${w.name ? `${w.name} ` : ''}${word[w.layer] ? tr(word[w.layer]) : w.layer}`;
  const steps = [...k.readWhy.filter(w => w.layer !== 'default').map(w => (w.value === 'allow' ? tr('memory-access-text.allowsRead', { who: who(w) }) : tr('memory-access-text.deniesRead', { who: who(w) }))),
    ...k.writeWhy.filter(w => w.layer !== 'default' && k.read).map(w => (w.endsAt
      ? (w.value === 'allow' ? tr('memory-access-text.allowsWriteUntil', { who: who(w), date: w.endsAt.slice(0, 10) }) : tr('memory-access-text.deniesWriteUntil', { who: who(w), date: w.endsAt.slice(0, 10) }))
      : (w.value === 'allow' ? tr('memory-access-text.allowsWrite', { who: who(w) }) : tr('memory-access-text.deniesWrite', { who: who(w) }))))];
  return steps.join(' → ');
}
export const ALL_KINDS = DRAWER_KINDS;
export type { AccessRule };
