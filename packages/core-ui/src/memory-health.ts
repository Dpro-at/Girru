// MEM-UI-01 P7 (board M7, with M13 / M16 changes): health check and memory
// rules. The doctor's report; safe fixes (the M13 dialog) run only for the
// kinds the owner ticks, on the report that was shown (its hash) and with
// confirm: true — a changed memory stops them until "Check again". The review
// rules (routine / important / contradiction, weekly summary time) are per
// scope and inherited; retention and the automatic import interval are saved
// explicitly. Speed shows the caches and time to first word (caches clear on
// their own when a scope changes, so there is no button). "Export all"
// downloads every drawer's readable file.
import { Store, codeOf } from './memory-store';
import type { Requester } from './memory-store';
import type { ContradictionRule, DoctorFix, DoctorKind, DoctorReport, ImportantRule, Retention, RetentionConfig, RoutineRule, RulesChange, ScopeRules } from './memory-pages-contract.js';
import { queryString } from './memory-pages-contract.js';
import type { CacheMetrics } from './memory-recall-contract.js';
import type { ChatReadingHealth } from './local-import-contract.js';
import { tr } from './i18n';

export type ImportSettings = { enabled: boolean; intervalMinutes: 15 | 30 | 60; status: string; lastRun: number | null };
/** A scope rule as the form holds it: a value, or 'inherit' (null on the wire). */
export type RulesDraft = { routine: RoutineRule | 'inherit'; important: ImportantRule | 'inherit'; contradiction: ContradictionRule | 'inherit'; weeklyDay: number; weeklyHour: number };
export type HealthState = Readonly<{
  phase: 'idle' | 'loading' | 'ready' | 'error'; notice?: string; busy: boolean;
  report: DoctorReport | null; fixing: boolean; kinds: readonly DoctorKind[]; fixed?: DoctorFix;
  retention: Retention | null; retentionDraft: RetentionConfig | null;
  importSettings: ImportSettings | null; importDraft: { enabled: boolean; intervalMinutes: 15 | 30 | 60 } | null;
  metrics: CacheMetrics | null; result?: string; stale: boolean;
  rulesScope: string; rules: ScopeRules | null; rulesDraft: RulesDraft | null;
  /** IMPORT-AGENTS-03: how well chats of coding apps are read (one line). */
  chats: ChatReadingHealth | null;
}>;

/** The doctor kinds as the owner reads them. */
export const CHECKS: ReadonlyArray<{ kinds: DoctorKind[]; label: string; note: string }> = [
  { kinds: ['duplicate'], get label() { return tr('memory.duplicateCopies'); }, get note() { return tr('memory.sameTopicAlmostTheSame'); } },
  { kinds: ['expired'], get label() { return tr('memory.expiredWorkingItems'); }, get note() { return tr('memory.workingExperienceItemsPastTheir'); } },
  { kinds: ['embedding-missing', 'embedding-stale'], get label() { return tr('memory.searchIndexOutOfDate'); }, get note() { return tr('memory.memoriesSearchCannotFindBy'); } },
  { kinds: ['orphan-versions'], get label() { return tr('memory.historyWithoutItsMemory'); }, get note() { return tr('memory.oldVersionsOfAMemory'); } },
  { kinds: ['broken-drawer'], get label() { return tr('memory.missingProject'); }, get note() { return tr('memory.memoriesOfAProjectThat'); } },
  { kinds: ['topic-key-invalid'], get label() { return tr('memory.badlyNamedTopics'); }, get note() { return tr('memory.topicNamesGirruCannotSort'); } },
  { kinds: ['graph-orphan'], get label() { return tr('memory.unusedMapLinks'); }, get note() { return tr('memory.linksAndNamesOnThe'); } },
];
const draftOf = (r: ScopeRules): RulesDraft => ({ routine: r.own.routine ?? 'inherit', important: r.own.important ?? 'inherit', contradiction: r.own.contradiction ?? 'inherit', weeklyDay: r.effective.weekly.day, weeklyHour: r.effective.weekly.hour });

export class MemoryHealthController extends Store<HealthState> {
  constructor(client: Requester) {
    super({ phase: 'idle', busy: false, report: null, fixing: false, kinds: [], retention: null, retentionDraft: null, importSettings: null, importDraft: null, metrics: null, stale: false, rulesScope: 'company', rules: null, rulesDraft: null, chats: null }, client);
  }

  /** Loads the page; the rules shown are those of `scope` (company, department:<id> or project:<slug>). */
  async load(scope = this.getSnapshot().rulesScope) {
    if (this.getSnapshot().phase !== 'ready') this.publish({ phase: 'loading', notice: undefined });
    const [report, retention, auto, metrics, rules, chats] = await Promise.all([
      this.read<DoctorReport>('/api/memory/doctor'),
      this.read<Retention>('/api/memory/retention'),
      this.read<{ settings: ImportSettings }>('/api/memory/import/local/automatic'),
      this.read<CacheMetrics>('/api/memory/cache/metrics'),
      this.read<ScopeRules>('/api/memory/scopes/rules' + queryString({ scope })),
      this.read<{ health: ChatReadingHealth }>('/api/memory/import/local/health'),
    ]);
    if (!report && !retention && !metrics) { this.publish({ phase: 'error', notice: tr('memory.healthAndRulesCouldNotBeLoaded') }); return; }
    this.publish({ phase: 'ready', report, retention, retentionDraft: retention ? { ...retention.config } : null, importSettings: auto?.settings ?? null,
      importDraft: auto ? { enabled: auto.settings.enabled, intervalMinutes: auto.settings.intervalMinutes } : null, metrics,
      rulesScope: scope, rules, rulesDraft: rules ? draftOf(rules) : null, chats: chats?.health ?? null });
  }
  /** "Read again": chats an older reader imported are read with the current one (a few now, many in the night). */
  async readChatsAgain() {
    this.publish({ busy: true, notice: undefined, result: undefined });
    try {
      const r = await this.req('POST', '/api/memory/import/local/reread', { confirm: true });
      if (r.status !== 202) { this.publish({ busy: false, notice: codeOf(r) === 'import_running' ? tr('memory-health.chatsImportRunning') : tr('memory-health.chatsNotStarted') }); return; }
      const b = r.body as { count: number; queued: boolean; gone?: number; health: ChatReadingHealth };
      const result = !b.count ? tr('memory-health.chatsNoLongerHere') : b.queued ? tr('memory-health.chatsTonight', { count: String(b.count) }) : tr('memory-health.chatsReadingNow', { count: String(b.count) });
      this.publish({ busy: false, chats: b.health, result });
    } catch { this.publish({ busy: false, notice: tr('memory-health.chatsNotStarted') }); }
  }
  async check(keepNotice = false) {
    this.publish({ busy: true, fixed: undefined, ...(keepNotice ? {} : { notice: undefined }) });
    const report = await this.read<DoctorReport>('/api/memory/doctor');
    const kinds = this.getSnapshot().kinds;
    this.publish({ busy: false, ...(report ? { report, stale: false, kinds: kinds.filter(k => (report.counts[k] ?? 0) > 0) } : { notice: tr('memory.theCheckDidNotRun') }) });
  }
  count(kinds: readonly DoctorKind[]) { const r = this.getSnapshot().report; return r ? kinds.reduce((n, k) => n + (r.counts[k] ?? 0), 0) : 0; }
  fixable(): DoctorKind[] { const r = this.getSnapshot().report; return r ? (Object.keys(r.counts) as DoctorKind[]).filter(k => r.counts[k] > 0) : []; }
  startFix() { this.publish({ fixing: true, kinds: this.fixable(), fixed: undefined, stale: false, notice: undefined }); }
  toggleKind(k: DoctorKind) { const ks = this.getSnapshot().kinds; this.publish({ kinds: ks.includes(k) ? ks.filter(x => x !== k) : [...ks, k] }); }
  cancelFix() { this.publish({ fixing: false, stale: false }); }
  /** Runs the chosen safe fixes on the report that was shown. */
  async fix() {
    const s = this.getSnapshot();
    if (!s.report || !s.kinds.length) return;
    this.publish({ busy: true, notice: undefined });
    try {
      const r = await this.req('POST', '/api/memory/doctor/fix', { confirm: true, expectedReportHash: s.report.reportHash, kinds: [...s.kinds] });
      if (r.status !== 200) {
        // A changed memory stops every fix; the owner checks again and looks before fixing.
        if (codeOf(r) === 'report_changed') { this.publish({ busy: false, stale: true, notice: tr('memory.memoryChangedSinceThisCheck') }); return; }
        this.publish({ busy: false, notice: tr('memory.theFixesDidNotRun') });
        return;
      }
      const fixed = r.body as DoctorFix;
      this.publish({ busy: false, fixing: false, fixed, report: fixed.report });
    } catch { this.publish({ busy: false, notice: tr('memory.theFixesHaveAnUnknownOutcome') }); }
  }

  editRetention(p: Partial<RetentionConfig>) { const d = this.getSnapshot().retentionDraft; if (d) this.publish({ retentionDraft: { ...d, ...p } }); }
  editImport(p: Partial<{ enabled: boolean; intervalMinutes: 15 | 30 | 60 }>) { const d = this.getSnapshot().importDraft; if (d) this.publish({ importDraft: { ...d, ...p } }); }
  editScopeRules(p: Partial<RulesDraft>) { const d = this.getSnapshot().rulesDraft; if (d) this.publish({ rulesDraft: { ...d, ...p } }); }
  /** The scope-rule fields that differ from what is saved (null = inherit). */
  private scopeChange(): RulesChange | null {
    const s = this.getSnapshot(); const r = s.rules, d = s.rulesDraft;
    if (!r || !d) return null;
    const out: RulesChange = { scope: r.scope };
    const was = draftOf(r);
    for (const k of ['routine', 'important', 'contradiction'] as const) if (d[k] !== was[k]) (out as Record<string, unknown>)[k] = d[k] === 'inherit' ? null : d[k];
    if (r.scope === 'company' && (d.weeklyDay !== was.weeklyDay || d.weeklyHour !== was.weeklyHour)) { out.weeklyDay = d.weeklyDay; out.weeklyHour = d.weeklyHour; }
    return Object.keys(out).length > 1 ? out : null;
  }
  rulesChanged() {
    const s = this.getSnapshot();
    const r = s.retention?.config, rd = s.retentionDraft, i = s.importSettings, id = s.importDraft;
    return !!((r && rd && (Object.keys(rd) as (keyof RetentionConfig)[]).some(k => rd[k] !== r[k])) || (i && id && (i.enabled !== id.enabled || i.intervalMinutes !== id.intervalMinutes)) || this.scopeChange());
  }
  async saveRules() {
    const s = this.getSnapshot();
    this.publish({ busy: true, notice: undefined, result: undefined });
    try {
      const r = s.retention?.config, rd = s.retentionDraft;
      if (r && rd) {
        const changed = Object.fromEntries((Object.keys(rd) as (keyof RetentionConfig)[]).filter(k => rd[k] !== r[k]).map(k => [k, rd[k]]));
        if (Object.keys(changed).length) {
          const x = await this.req('PUT', '/api/memory/retention', changed);
          if (x.status !== 200) { this.publish({ busy: false, notice: tr('memory.theRetentionRulesWereNotSaved') }); return; }
          this.publish({ retention: { ...s.retention!, config: (x.body as { config: RetentionConfig }).config } });
        }
      }
      const sc = this.scopeChange();
      if (sc) {
        const x = await this.req('PUT', '/api/memory/scopes/rules', sc);
        if (x.status !== 200) { this.publish({ busy: false, notice: tr('memory.theReviewRulesWereNotSaved') }); return; }
        const rules = x.body as ScopeRules;
        this.publish({ rules, rulesDraft: draftOf(rules) });
      }
      const i = s.importSettings, id = s.importDraft;
      if (i && id && (i.enabled !== id.enabled || i.intervalMinutes !== id.intervalMinutes)) {
        const x = await this.req('PUT', '/api/memory/import/local/automatic', { enabled: id.enabled, intervalMinutes: id.intervalMinutes });
        if (x.status !== 200) { this.publish({ busy: false, notice: tr('memory.theImportScheduleWasNotSaved') }); return; }
        this.publish({ importSettings: (x.body as { settings: ImportSettings }).settings });
      }
      this.publish({ busy: false, result: tr('memory.rulesSaved') });
    } catch { this.publish({ busy: false, notice: tr('memory.theRulesWereNotSavedNoConnection') }); }
  }

  /** Every drawer's readable file (as the primary agent sees it) in one Markdown text. */
  async exportAll(): Promise<{ text: string; drawers: number } | null> {
    this.publish({ busy: true, notice: undefined });
    const [d, a] = await Promise.all([this.read<{ drawers: Array<{ kind: string; key?: string }> }>('/api/memory/drawers'), this.read<{ agents: Array<{ id: string; isPrimary?: boolean }> }>('/api/agents')]);
    const agent = a?.agents.find(x => x.isPrimary)?.id ?? a?.agents[0]?.id;
    if (!d || !agent) { this.publish({ busy: false, notice: tr('memory.theExportCouldNotStart') }); return null; }
    const parts: string[] = [];
    for (const x of d.drawers.slice(0, 500)) {
      const id = x.key ? `${x.kind}:${x.key}` : x.kind;
      const f = await this.read<{ content: string }>(`/api/memory/files/${encodeURIComponent(id)}?agentId=${encodeURIComponent(agent)}`);
      if (f) parts.push(`<!-- drawer: ${id} -->\n${f.content}`);
    }
    this.publish({ busy: false, result: tr('memory.exportedDrawers', { count: parts.length }) });
    return { text: parts.join('\n\n'), drawers: parts.length };
  }
}
