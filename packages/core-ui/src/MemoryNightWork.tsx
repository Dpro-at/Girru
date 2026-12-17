// MEM-READ-01 MR9: Settings › Memory › Night work, and the morning report in Memory › Memory helper (NEEDS-ONE-01).
import { useEffect, useState, useSyncExternalStore } from 'react';
import { UiIcon } from './ui-icons';
import { tr, trn, dateLocale } from './i18n';

type Requester = { request(r: { method: string; path: string; body?: unknown }): Promise<{ status: number; body: unknown }> };
export type NightSettings = { enabled: boolean; from: string; to: string };
export type NightReport = { night: string; startedAt: string; endedAt: string; stopped: 'done' | 'used' | 'unplugged' | 'hours' | 'error' | 'stopped' | 'low_ram'; files: number; projects: number; proposals: number; summaries: string[]; keys: number; duplicates: number;
  /** MEM-PANEL-01: per project slug, files read and whether a summary was written. */ byProject?: Record<string, { files: number; summary: boolean }> };
export type NightStep = 'read' | 'summaries' | 'tidy';
/** MEM-LIVE-01: what it does now, and what it did (newest first). */
export type NightNow = { step: NightStep | null; file: string | null; project: string | null; read: number; startedAt: string };
/** Due tonight but waiting for free RAM (the computer has less than 2 GB free). */
export type NightWaiting = { reason: 'low_ram'; since: string };
export type NightEvent = { at: string; kind: 'start' | 'read' | 'idea' | 'summary' | 'tidy' | 'done' | 'stopped'; text: string; project: string | null;
  /** An idea's id: its title comes from the memory questions (decrypted there, never kept in the night list). */ ref?: string };
type State = { settings: NightSettings | null; last: NightReport | null; report: NightReport | null; busy: boolean; notice: string | null; running: boolean; step: NightStep | null;
  now: NightNow | null; events: NightEvent[]; waiting: NightWaiting | null; /** When this page saw it finish (ms), for "Just finished". */ finishedAt: number | null };

/** MEM-LIVE-02: controllers that watch (the footer). Run now or Stop on one page tells the others at once. */
const watchers = new Set<NightWorkController>();
const nudgeOthers = (from: NightWorkController) => { for (const w of watchers) if (w !== from) void w.load(); };

export class NightWorkController {
  private state: State = { settings: null, last: null, report: null, busy: false, notice: null, running: false, step: null, now: null, events: [], waiting: null, finishedAt: null };
  #idleMs = 0;
  #watch: ReturnType<typeof setTimeout> | undefined;
  #disposed = false;
  private listeners = new Set<() => void>();
  constructor(private readonly client: Requester) {}
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getSnapshot = () => this.state;
  private publish(p: Partial<State>) { this.state = { ...this.state, ...p }; for (const l of this.listeners) l(); }
  async load() {
    try {
      const r = await this.client.request({ method: 'GET', path: '/api/memory/scopes/night' });
      if (r.status === 200) {
        const b = r.body as { settings: NightSettings; last: NightReport | null; running?: boolean; step?: NightStep | null; now?: NightNow | null; events?: NightEvent[]; waiting?: NightWaiting | null };
        const wasRunning = this.state.running, prevLast = this.state.last;
        this.publish({ settings: b.settings, last: b.last, running: b.running === true, step: b.step ?? null, now: b.now ?? null, events: b.events ?? [], waiting: b.waiting ?? null,
          ...(wasRunning && b.running !== true ? { finishedAt: Date.now() } : {}) });
        // It finished: say so, and say it plainly when there was nothing new (no report is kept then).
        // A stop already says so in the list (and the footer); no "Done." under it.
        if (wasRunning && b.running !== true) this.publish({ notice: b.events?.[0]?.kind === 'stopped' ? null : b.last && b.last !== prevLast && JSON.stringify(b.last) !== JSON.stringify(prevLast) ? tr('memory.nightDone') : tr('memory.nightDoneNothingNew') });
        // While it runs, read again every 2 seconds so the step and Stop stay right.
        clearTimeout(this.#watch);
        if (!this.#disposed && (b.running || this.#idleMs)) this.#watch = setTimeout(() => void this.load(), b.running ? 2_000 : this.#idleMs);
      }
    } catch {
      clearTimeout(this.#watch);
      if (!this.#disposed && this.#idleMs) this.#watch = setTimeout(() => void this.load(), this.#idleMs);
    }
  }
  /** Keep reading while it rests too (the footer: it may start on its own at night). */
  watch(idleMs: number) { this.#disposed = false; this.#idleMs = idleMs; watchers.add(this); void this.load(); }
  async loadReport() {
    try { const r = await this.client.request({ method: 'GET', path: '/api/memory/scopes/night/report' }); if (r.status === 200) this.publish({ report: (r.body as { report: NightReport | null }).report }); } catch { /* no row */ }
  }
  async save(p: Partial<NightSettings>): Promise<boolean> {
    this.publish({ busy: true, notice: null });
    try {
      const r = await this.client.request({ method: 'PUT', path: '/api/memory/scopes/night', body: p });
      if (r.status !== 200) { this.publish({ busy: false, notice: tr('memory.nightNotSavedHours') }); return false; }
      this.publish({ busy: false, settings: (r.body as { settings: NightSettings }).settings, notice: tr('memory.nightSaved') });
      return true;
    } catch { this.publish({ busy: false, notice: tr('memory.nightNotSavedNoConnection') }); return false; }
  }
  /** Run now: tonight's work at once (it does not wait for the hours or the charger). */
  async runNow() {
    this.publish({ busy: true, notice: null });
    try { const r = await this.client.request({ method: 'POST', path: '/api/memory/scopes/night/run' }); this.publish({ busy: false, running: r.status === 200 || this.state.running, notice: r.status === 200 ? tr('memory.nightStarted') : tr('memory.nightDidNotStart') }); }
    catch { this.publish({ busy: false, notice: tr('memory.nightDidNotStartNoConnection') }); }
    await this.load();
    nudgeOthers(this);
  }
  /** Stop: it ends after the file it is on; Run now goes on later. */
  async stop() {
    this.publish({ busy: true, notice: null });
    try { const r = await this.client.request({ method: 'POST', path: '/api/memory/scopes/night/stop' }); const stopped = r.status === 200 && (r.body as { stopped?: boolean }).stopped === true; this.publish({ busy: false, notice: stopped ? tr('memory.nightStopsAfterTheFile') : tr('memory.nightNothingIsRunning') }); }
    catch { this.publish({ busy: false, notice: tr('memory.nightNotStoppedNoConnection') }); }
    await this.load();
    nudgeOthers(this);
  }
  dispose() { watchers.delete(this); this.#disposed = true; clearTimeout(this.#watch); this.listeners.clear(); }
  async done() {
    try { await this.client.request({ method: 'POST', path: '/api/memory/scopes/night/report/done' }); } catch { /* the row goes anyway */ }
    this.publish({ report: null });
  }
}

/** Few words for the footer pill while night work runs, or just after (MEM-LIVE-01). */
export function nightPillWord(ns: { running: boolean; now: NightNow | null; events: NightEvent[]; finishedAt: number | null; waiting?: NightWaiting | null }, nowMs = Date.now()): string | null {
  if (ns.running) {
    const n = ns.now;
    if (!n || !n.step) return tr('memory.nightPillStarting');
    if (n.step === 'read') return tr('memory.nightPillReading', { count: n.read });
    return n.step === 'summaries' ? tr('memory.nightPillWritingSummaries') : tr('memory.nightPillTidying');
  }
  if (ns.waiting) return tr('memory.nightPillWaitsLowRam');
  const end = nightPillEnd(ns);
  return end !== null && nowMs - end < 60_000 ? ns.events[0]!.text.slice(0, 80) : null;
}
/** MEM-LIVE-02 (Mohamed 2026-11-29): the footer says one word, its dot's colour shows the state; the long words go in the tooltip. */
export function nightPillShort(ns: Parameters<typeof nightPillWord>[0], nowMs = Date.now()): { word: string; state: 'working' | 'waiting' | 'done' | 'stopped' } | null {
  if (ns.running) return { word: tr('memory.nightShortWorking'), state: 'working' };
  if (ns.waiting) return { word: tr('memory.nightShortWaiting'), state: 'waiting' };
  const end = nightPillEnd(ns);
  if (end === null || nowMs - end >= 60_000) return null;
  return ns.events[0]!.kind === 'stopped' ? { word: tr('memory.nightShortStopped'), state: 'stopped' } : { word: tr('memory.nightShortDone'), state: 'done' };
}
/** When the last run ended, for the footer's one minute of "Done: …" (MEM-LIVE-02: also a run too short for the footer to see running). */
export function nightPillEnd(ns: { finishedAt: number | null; events: NightEvent[] }): number | null {
  const top = ns.events[0];
  if (!top || (top.kind !== 'done' && top.kind !== 'stopped')) return null;
  if (ns.finishedAt !== null) return ns.finishedAt;
  const at = Date.parse(top.at);
  return Number.isNaN(at) ? null : at;
}

const time = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }); };
const STOPPED: Record<NightReport['stopped'], string> = { done: 'memory.nightStoppedWhenDone', used: 'memory.nightStoppedWhenUsed', unplugged: 'memory.nightStoppedUnplugged', hours: 'memory.nightStoppedEndOfHours', error: 'memory.nightStoppedAfterError', stopped: 'memory.nightStoppedWhenYouAsked', low_ram: 'memory.nightWaitedLowRam' };
export function lastNightLine(r: NightReport | null): string {
  if (!r) return tr('memory.nightNoNightYet');
  return tr('memory.nightLastNightLine', { from: time(r.startedAt), to: time(r.endedAt), files: tr('memory.nightFilesRead', { count: r.files }), how: tr(STOPPED[r.stopped]) });
}

/** Settings › Memory › Night work: one switch, the hours, what it does, last night, Run now. */
export function NightWorkSettings({ c }: { c: NightWorkController }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  useEffect(() => { void c.load(); }, [c]);
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  useEffect(() => { if (s.settings) { setFrom(s.settings.from); setTo(s.settings.to); } }, [s.settings?.from, s.settings?.to]);
  if (!s.settings) return <p className="fine-print">{tr('memory.loadingNightWork')}</p>;
  return <section className="mem-night" aria-label={tr('memory.nightWork')}>
    <label className="settings-row"><span><b>{tr('memory.workOnMemoryAtNight')}</b><span className="fine-print">{tr('memory.whileTheComputerIsIdle')}</span></span>
      <input type="checkbox" role="switch" checked={s.settings.enabled} disabled={s.busy} onChange={e => void c.save({ enabled: e.target.checked })}/></label>
    <div className="settings-row mem-night-hours"><span>{tr('memory.hours')}</span>
      <span><label>{tr('memory.from')} <input type="time" value={from} disabled={!s.settings.enabled || s.busy} onChange={e => setFrom(e.target.value)} onBlur={() => { if (from !== s.settings!.from) void c.save({ from }); }}/></label>
        <label> to <input type="time" value={to} disabled={!s.settings.enabled || s.busy} onChange={e => setTo(e.target.value)} onBlur={() => { if (to !== s.settings!.to) void c.save({ to }); }}/></label></span></div>
    <ol className="mem-night-steps">
      <li>{trn('memory.inYourProjectsABatch', { b: <b>{tr('memory.readNewAndChangedFiles')}</b> })}</li>
      <li>{trn('memory.shortFactsEachWithThe', { b: <b>{tr('memory.learnFromTheDayS')}</b> })}</li>
      <li>{trn('memory.todayPerProjectOnMonday', { b: <b>{tr('memory.writeTheSummaries')}</b> })}</li>
      <li>{trn('memory.hideKeysItFindsAnd', { b: <b>{tr('memory.tidy')}</b> })}</li>
    </ol>
    <p className="fine-print">{lastNightLine(s.last)} · {s.running ? <button type="button" className="link-button" disabled={s.busy} onClick={() => void c.stop()}>{tr('memory.stop')}</button> : <button type="button" className="link-button" disabled={s.busy} onClick={() => void c.runNow()}>{tr('memory.runNow')}</button>}</p>
    <p className="fine-print">{tr('memory.stopsOnItsOwnWhen')}</p>
    {s.notice && <p className="fine-print" role="status">{s.notice}</p>}
  </section>;
}

/** Memory › Memory helper: the morning report, one row (information only; it asks nothing). A quiet night makes no row. */
export function NightReportRow({ c, onReview }: { c: NightWorkController; onReview?: () => void }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  useEffect(() => { void c.loadReport(); }, [c]);
  const r = s.report;
  if (!r) return null;
  const lines = [
    r.files > 0 && (r.projects ? tr('memory.nightReadNewFilesInProjects', { files: tr('memory.nightNewFiles', { count: r.files }), projects: tr('memory.nightProjects', { count: r.projects }) }) : tr('memory.nightReadNewFiles', { files: tr('memory.nightNewFiles', { count: r.files }) })),
    r.proposals > 0 && tr('memory.nightNewFactsWait', { count: r.proposals }),
    r.summaries.length > 0 && (r.summaries.length > 3 ? tr('memory.nightWroteSummaryForMore', { names: r.summaries.slice(0, 3).join(tr('memory.nightAndJoin')), count: r.summaries.length - 3 }) : tr('memory.nightWroteSummaryFor', { names: r.summaries.join(tr('memory.nightAndJoin')) })),
    r.duplicates > 0 && tr('memory.nightFoundDuplicates', { count: r.duplicates }),
    r.keys > 0 && tr('memory.nightHidKeys', { count: r.keys }),
    r.stopped !== 'done' && tr('memory.nightItStoppedRestContinues', { how: tr(STOPPED[r.stopped]) }),
  ].filter(Boolean) as string[];
  return <article className="dk-question" aria-label={tr('memory.thisMorning')}>
    <h3><UiIcon name="moon" size={15}/>{tr('memory.thisMorning')}</h3>
    <ul className="mem-night-report">{lines.map(l => <li key={l}>{l}</li>)}</ul>
    <div className="actions"><button type="button" onClick={() => void c.done()}>{tr('memory.done')}</button>{r.proposals > 0 && <button type="button" className="primary" onClick={() => { void c.done(); onReview?.(); }}>{trn('memory.reviewThe', { proposals: tr('memory.nightFactCount', { count: r.proposals }) })}</button>}</div>
  </article>;
}
