// MEM-PANEL-01 (board v3) + MEM-LIVE-02 (board v5, approved 2026-11-29): Memory ›
// Memory helper, its own place at the top of Memory (the footer pill opens it):
// one card on top says the state (Working now / Resting / Waiting / Off / first
// night) with its one button, then the morning report and what it did (NEEDS-ONE-01:
// reports such as "Found 3 duplicates" live here; decisions go to Approvals), then its tools as rows whose
// details open in a sheet. The RAM limit and the hours live in Settings › Memory ›
// Memory helper.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { UiIcon } from './ui-icons';
import type { UiIconName } from './ui-icons';
import type { Requester } from './memory-store';
import type { HelperRam, HelperStatus, WorkerCandidate } from './memory-helper-contract.js';
import { ollamaRow, stepWord, timeLeft, useMemoryHelper } from './MemoryHelper';
import type { HelperState } from './MemoryHelper';
import { NightReportRow, NightWorkController, NightWorkSettings } from './MemoryNightWork';
import type { NightEvent, NightNow, NightReport, NightSettings, NightStep } from './MemoryNightWork';
import { tr, trn, dateLocale } from './i18n';

const GIB = 1024 ** 3;
/** "1 GB", "3.5 GB", "32 GB". */
export const gb = (bytes: number) => { const v = bytes / GIB; return `${v >= 10 || Number.isInteger(Math.round(v * 10) / 10) ? Math.round(v) : (Math.round(v * 10) / 10).toFixed(1)} GB`; };
const mode = (m: HelperRam['mode']) => (m === 'auto' ? tr('memory-helper-place.modeAutomatic') : m === 'light' ? tr('memory-helper-place.modeLight') : tr('memory-helper-place.modeCustom'));

/** The RAM line: what the models use now, of the computer's RAM, and the limit (a mark on the bar). */
export function RamLine({ ram, onChange }: { ram: HelperRam; onChange?: () => void }) {
  if (!ram.totalBytes) return null;
  const used = Math.min(100, (ram.modelsBytes / ram.totalBytes) * 100), limit = Math.min(100, (ram.limitBytes / ram.totalBytes) * 100);
  return <div className="helper-ram">
    <div className="helper-ram-bar" role="img" aria-label={tr('memory-helper-place.usesOfRamRamLimit', { gb: String(gb(ram.modelsBytes)), gb2: String(gb(ram.limitBytes)) })}>
      <i className="helper-ram-used" style={{ inlineSize: `${used}%` }}/><i className="helper-ram-limit" style={{ insetInlineStart: `${limit}%` }}/>
    </div>
    <p className="fine-print">{trn('memory-helper-place.usesThisComputerHasRam', { b: <b>{trn('memory-helper-place.ofRam', { gb: gb(ram.modelsBytes) })}</b>, gb: gb(ram.totalBytes), b2: <b>{gb(ram.limitBytes)}</b>, mode: mode(ram.mode) })}
      {onChange && <> · <button type="button" className="link-button" onClick={onChange}>{tr('memory-helper-place.change')}</button></>}</p>
  </div>;
}

const minutes = (hm: string) => { const m = /^(\d\d):(\d\d)$/.exec(hm); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; };
const parse = (iso: string) => new Date(iso.length === 19 ? `${iso}Z` : iso);
const at = (iso: string) => { const d = parse(iso); return Number.isNaN(d.getTime()) ? null : d.getHours() * 60 + d.getMinutes(); };

/** 24 hours from midnight: the night band (it may cross midnight), when it finished last night, and now. */
export function NightBar({ settings, last, now = new Date() }: { settings: NightSettings; last: NightReport | null; now?: Date }) {
  const pct = (m: number) => `${(m / 1440) * 100}%`;
  const from = minutes(settings.from), to = minutes(settings.to);
  const bands = from < to ? [[from, to]] : [[from, 1440], [0, to]];
  const done = last ? at(last.endedAt) : null;
  return <div className="helper-night" data-off={!settings.enabled || undefined}>
    <div className="helper-night-bar" role="img" aria-label={settings.enabled ? tr('memory-helper-place.worksEveryNightFromTo', { from: String(settings.from), to: String(settings.to) }) : tr('memory-helper-place.nightWorkIsOff')}>
      {settings.enabled && bands.map(([a, b]) => <i key={a} className="helper-night-band" style={{ insetInlineStart: pct(a), inlineSize: pct(b - a) }}/>)}
      {done !== null && <i className="helper-night-done" style={{ insetInlineStart: pct(done) }} title={tr('memory-helper-place.finishedLastNightAt', { toLocaleTimeString: String(parse(last!.endedAt).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })) })}/>}
      <i className="helper-night-now" style={{ insetInlineStart: pct(now.getHours() * 60 + now.getMinutes()) }} title={tr('memory-helper-place.now')}/>
    </div>
    <div className="helper-night-scale" aria-hidden="true"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
  </div>;
}

const STEP: Record<NightStep, string> = { read: 'memory-helper-place.stepReadingTheFilesThatChanged', summaries: 'memory-helper-place.stepWritingTheSummaries', tidy: 'memory-helper-place.stepTidying' };
/** One sentence about last night (or now). */
export function lastNightSentence(last: NightReport | null, ran = false): string {
  // MEM-LIVE-02: a run that found nothing new keeps no report; its list above already says so.
  if (!last) return ran ? '' : tr('memory-helper-place.itHasNotRunYetTonight');
  if (last.stopped === 'low_ram') return tr('memory-helper-place.lastNightItWaitedLowRam');
  const files = tr('memory-helper-place.readFiles', { count: last.files }), summaries = tr('memory-helper-place.wroteSummaries', { count: last.summaries.length });
  return last.stopped === 'done' ? tr('memory-helper-place.lastNightIt', { files, summaries }) : tr('memory-helper-place.lastNightItStoppedEarly', { files, summaries });
}

// ---- MEM-LIVE-01: what night work is doing now, and what it did ----------------------------

const STEPS: ReadonlyArray<{ id: NightStep; name: string }> = [{ id: 'read', get name() { return tr('memory-helper-place.stepNameReadFiles'); } }, { id: 'summaries', get name() { return tr('memory-helper-place.stepNameWriteSummaries'); } }, { id: 'tidy', get name() { return tr('memory-helper-place.stepNameTidy'); } }];
const EVENT_ICON: Record<NightEvent['kind'], UiIconName> = { start: 'play', read: 'file', idea: 'bulb', summary: 'note', tidy: 'eraser', done: 'check', stopped: 'pause' };
const hhmm = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }); };

/** The three steps: done, on it, or still to come. */
export function NightSteps({ step, finished }: { step: NightStep | null; finished: boolean }) {
  const at = finished ? STEPS.length : step ? STEPS.findIndex(x => x.id === step) : 0;
  return <ol className="night-steps" aria-label={tr('memory-helper-place.steps')}>
    {STEPS.map((x, i) => <li key={x.id} data-state={i < at ? 'done' : i === at ? 'now' : 'next'}>
      <span className="night-step-mark" aria-hidden="true">{i < at ? <UiIcon name="check" size={12}/> : <i/>}</span>{x.name}
      <span className="sr-only">{i < at ? ' (done)' : i === at ? ' (now)' : ''}</span></li>)}
  </ol>;
}

/** What it did, newest first. An idea row shows its title from Approvals › Memory questions and opens that idea. */
export function NightEventList({ events, projectName, onOpenNeeds, onOpenIdea, ideaTitle, label }: { events: NightEvent[]; projectName: (slug: string) => string; onOpenNeeds?: () => void;
  onOpenIdea?: (id: string) => void; ideaTitle?: (id: string) => string | undefined; label: string }) {
  return <ul className="night-events" aria-label={label}>
    {events.map((e, i) => <li key={`${e.at}-${i}`} data-kind={e.kind}>
      <time dateTime={e.at}>{hhmm(e.at)}</time>
      <UiIcon name={EVENT_ICON[e.kind]} size={13}/>
      {e.kind === 'idea' ? (() => {
        const title = e.ref ? ideaTitle?.(e.ref) : undefined;
        const text = title ? `Idea: ${title}` : e.text;
        const open = e.ref && onOpenIdea ? () => onOpenIdea(e.ref!) : onOpenNeeds;
        return open ? <button type="button" className="link-button night-event-text" title={text} dir="auto" onClick={open}>{text}</button> : <span className="night-event-text" title={text} dir="auto">{text}</span>;
      })() : <span className="night-event-text" title={e.text}>{e.text}</span>}
      {e.project && <span className="fine-print night-event-project">{projectName(e.project)}</span>}
    </li>)}
  </ul>;
}

/** While it runs: the file it is on. */
export function NightNowLine({ now, projectName }: { now: NightNow; projectName: (slug: string) => string }) {
  const what = now.step === 'summaries' ? tr('memory-helper-place.writingTheSummaries') : now.step === 'tidy' ? tr('memory-helper-place.tidying') : now.file ? <>{trn('memory-helper-place.reading', { b: <b>{now.file}</b> })}</> : tr('memory-helper-place.lookingForNewAndChangedFiles');
  return <div className="night-now" role="status">
    <UiIcon name={now.step === 'summaries' ? 'note' : now.step === 'tidy' ? 'eraser' : 'file'} size={15}/>
    <span className="night-now-text">{what}{now.project && now.step === 'read' ? <span className="fine-print"> · {projectName(now.project)}</span> : null}</span>
    <span className="fine-print">{now.read} {now.read === 1 ? 'file' : 'files'} read</span>
  </div>;
}

// ---- MEM-LIVE-02 (board v5, approved 2026-11-29): one clear state on top, no fixed side panel ----

export type NightCardState = 'working' | 'waiting' | 'off' | 'first' | 'resting';
/** Which of the five states the top card shows. */
export function nightCardState(ns: { running: boolean; waiting?: unknown; settings: NightSettings | null; last: NightReport | null; events: NightEvent[] }): NightCardState {
  if (ns.running) return 'working';
  if (ns.waiting) return 'waiting';
  if (ns.settings?.enabled === false) return 'off';
  if (!ns.last && !ns.events.length) return 'first';
  return 'resting';
}
const lower = (t: string) => t.replace(/^Done:\s*/, '').replace(/^./, ch => ch.toLowerCase());
/** The one sentence under the card's title. */
export function nightCardLine(st: NightCardState, ns: { now: NightNow | null; settings: NightSettings | null; last: NightReport | null; events: NightEvent[] }): string {
  const next = ns.settings?.enabled ? tr('memory-helper-place.nextRunTonightAt', { time: ns.settings.from }) : '';
  if (st === 'working') {
    const start = ns.events[ns.events.length - 1];
    const how = start?.kind === 'start' ? (/Run now/.test(start.text) ? tr('memory-helper-place.startedAtWithRunNow', { time: hhmm(start.at) }) : tr('memory-helper-place.startedAt', { time: hhmm(start.at) })) : '';
    return `${ns.now?.step ? tr(STEP[ns.now.step]) : tr('memory-helper-place.gettingReady')}${how}`;
  }
  if (st === 'waiting') return tr('memory-helper-place.itIsTimeToWorkLowRam');
  if (st === 'off') return tr('memory-helper-place.itDoesNotReadYourFilesAtNight');
  if (st === 'first') return tr('memory-helper-place.tonightItReadsYourProjectFiles');
  const top = ns.events[0];
  if (top && (top.kind === 'done' || top.kind === 'stopped')) return `${tr('memory-helper-place.lastRunText', { time: hhmm(top.at), text: lower(top.text) })}${next}`;
  const l = ns.last;
  if (l) return `${tr('memory-helper-place.lastRunReadWrote', { time: hhmm(l.endedAt), files: tr('memory-helper-place.readFiles', { count: l.files }), summaries: tr('memory-helper-place.wroteSummaries', { count: l.summaries.length }) })}${next}`;
  return `${tr('memory-helper-place.resting')}${next}`;
}
const CARD: Record<NightCardState, { title: string; icon: UiIconName }> = {
  working: { get title() { return tr('memory-helper-place.workingNow'); }, icon: 'file' }, waiting: { get title() { return tr('memory-helper-place.waiting'); }, icon: 'hourglass' }, off: { get title() { return tr('memory-helper-place.nightWorkIsOff'); }, icon: 'moon' },
  first: { get title() { return tr('memory-helper-place.readyForItsFirstNight'); }, icon: 'moon' }, resting: { get title() { return tr('memory-helper-place.resting'); }, icon: 'check' },
};

/** The top card: the state in one word, one sentence, and the one button. */
export function NightStateCard({ state, line, now, step, projectName, button }: { state: NightCardState; line: string; now: NightNow | null; step: NightStep | null;
  projectName: (slug: string) => string; button: ReactNode }) {
  const k = CARD[state];
  return <section className="night-card" data-state={state} aria-label={tr('memory-helper-place.nightWork')} aria-live="polite">
    <div className="night-card-head">
      <span className="night-card-mark" aria-hidden="true"><UiIcon name={k.icon} size={22}/></span>
      <span className="night-card-words"><b>{k.title}</b><span>{line}</span></span>
      <span className="night-card-action">{button}</span>
    </div>
    {state === 'working' && <div className="night-card-live">
      {now && <NightNowLine now={now} projectName={projectName}/>}
      <NightSteps step={now?.step ?? step} finished={false}/>
    </div>}
  </section>;
}

/** Memory › Memory helper. */
export function MemoryHelperPlace({ client, night, projectName = s => s, onOpenNeeds, onOpenIdea, ideaTitle }: {
  client: Requester; night: NightWorkController; projectName?: (slug: string) => string;
  onOpenNeeds?: () => void; onOpenIdea?: (id: string) => void; ideaTitle?: (id: string) => string | undefined; onOpenSettings?: (pane: 'sources' | 'schedule') => void; onOpenStore?: () => void;
}) {
  const [st, c] = useMemoryHelper(client, true);
  const ns = useSyncExternalStore(night.subscribe, night.getSnapshot, night.getSnapshot);
  const [allEvents, setAllEvents] = useState(false);
  useEffect(() => { void night.load(); void night.loadReport(); }, [night]);
  if (st.phase === 'loading') return <p className="dk-side-note" role="status">{tr('memory-helper-place.loading')}</p>;
  if (st.phase === 'off') return <div className="dk-empty"><UiIcon name="brain" size={20}/><p>{tr('memory-helper-place.theMemoryHelperIsTurned')}</p></div>;
  if (!st.status) return <div className="dk-empty"><UiIcon name="brain" size={20}/><p>{tr('memory-helper-place.couldNotReadTheMemory')}</p><button type="button" onClick={() => void c.load()}>{tr('memory-helper-place.tryAgain')}</button></div>;
  const s: HelperStatus = st.status; const last = ns.last; const ideas = ns.report?.proposals ?? 0;
  const state = nightCardState(ns);
  const button = state === 'working'
    ? <button type="button" disabled={ns.busy} title={tr('memory-helper-place.stopsAfterTheFileIt')} onClick={() => void night.stop()}><UiIcon name="pause" size={12}/>{tr('memory-helper-place.stop')}</button>
    : state === 'off'
      ? <button type="button" className="primary" disabled={ns.busy} onClick={() => void night.save({ enabled: true })}>{tr('memory-helper-place.turnOn')}</button>
      : <button type="button" className="primary" disabled={ns.busy} onClick={() => void night.runNow()}><UiIcon name="play" size={12}/>{state === 'waiting' ? tr('memory-helper-place.runNowAnyway') : tr('memory-helper-place.runNow')}</button>;
  const list = state === 'working' ? ns.events.slice(0, 5) : allEvents ? ns.events : ns.events.slice(0, 5);
  return <div className="helper-place">
    <div className="helper-main">
      {/* Board MH-I3: Memory › Memory helper shows the same card as the footer: Ollama is needed, and Install. */}
      {st.needsYou && (s.reason === 'runtime_missing'
        ? <div className="helper-paused" role="status"><b>{tr('memory-helper-place.memoryNeedsOllama')}</b>
          <p>{st.install?.phase === 'terminal' && st.install.command ? tr('memory-helper-place.runThisInGirruS', { command: String(st.install.command) })
            : tr('memory-helper-place.itIsNotOnThis')}</p>
          {st.install && ['downloading', 'verifying', 'installing', 'failed'].includes(st.install.phase) && <p className="fine-print" role="status">{ollamaRow(s, st.install).line}</p>}
          <button type="button" className="primary" disabled={st.busy || (!!st.install && ['downloading', 'verifying', 'installing'].includes(st.install.phase))} onClick={() => void c.installRuntime()}>{st.install?.phase === 'failed' ? tr('memory-helper-place.tryAgain') : tr('memory-helper-place.installOllama')}</button></div>
        : <div className="helper-paused" role="status"><b>{tr('memory-helper-place.needsYou')}</b>
          <p>{tr('memory-helper-place.theSearchPartIsMissing')}</p>
          <button type="button" disabled={st.busy} onClick={() => void c.retry()}>{tr('memory-helper-place.tryAgain')}</button></div>)}
      <NightStateCard state={state} line={nightCardLine(state, ns)} now={ns.now} step={ns.step} projectName={projectName} button={button}/>
      {ns.notice && state !== 'working' && !/^(Done|Started)/.test(ns.notice) && <p className="fine-print" role="status">{ns.notice}</p>}
      {ideas > 0 && state !== 'working' && <p className="helper-ideas">{onOpenNeeds ? <button type="button" className="link-button" onClick={onOpenNeeds}>{ideas} {ideas === 1 ? tr('memory-helper-place.ideaWaits') : tr('memory-helper-place.ideasWait')} {tr('memory-helper-place.forYouInApprovals')}</button> : tr('memory-helper-place.ideasWaitForYou', { ideas: String(ideas) })}</p>}
      {state !== 'working' && <NightReportRow c={night} onReview={onOpenNeeds}/>}
      {(state === 'working' || state === 'resting') && ns.events.length > 0 && <section className="helper-list" aria-label={state === 'working' ? tr('memory-helper-place.whatItIsDoing') : tr('memory-helper-place.lastRun')}>
        <h3>{state === 'working' ? tr('memory-helper-place.whatItIsDoing') : tr('memory-helper-place.lastRun')}</h3>
        <NightEventList events={list} projectName={projectName} onOpenNeeds={onOpenNeeds} onOpenIdea={onOpenIdea} ideaTitle={ideaTitle} label={state === 'working' ? tr('memory-helper-place.whatItIsDoing') : tr('memory-helper-place.lastRun')}/>
        {state !== 'working' && ns.events.length > 5 && <button type="button" className="link-button" onClick={() => setAllEvents(v => !v)}>{allEvents ? tr('memory-helper-place.showLess') : tr('memory-helper-place.showEverythingItDid')}</button>}
      </section>}
    </div>
  </div>;
}

/** Settings › Memory › Memory helper: RAM limit, right now, night hours (Night work), night writer. */
export function MemoryHelperSettingsPane({ client, night: given }: { client: Requester; night?: NightWorkController }) {
  const [st, c] = useMemoryHelper(client, true);
  const own = useMemo(() => given ? null : new NightWorkController(client as never), [client, given]);
  useEffect(() => () => own?.dispose(), [own]);
  const night = given ?? own!;
  const [custom, setCustom] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const ram = st.ram, set = st.settings;
  useEffect(() => { if (set?.ram.customGb) setCustom(set.ram.customGb); }, [set?.ram.customGb]);
  if (st.phase === 'off') return <><p className="fine-print">{tr('memory-helper-place.theMemoryHelperIsTurned2')}</p><NightWorkSettings c={night}/></>;
  if (!ram || !set) return <p className="fine-print">{tr('memory-helper-place.loading')}</p>;
  const totalGb = Math.max(1, Math.floor(ram.totalBytes / GIB));
  const save = async (patch: Parameters<typeof c.saveSettings>[0]) => setNote(await c.saveSettings(patch));
  const pick = (m: HelperRam['mode']) => void save(m === 'custom' ? { ram: { mode: 'custom', customGb: custom ?? Math.max(1, Math.floor(totalGb / 4)) } } : { ram: { mode: m } });
  const choice = (m: HelperRam['mode'], title: string, sub: string) => <label className="helper-choice" data-on={set.ram.mode === m || undefined}>
    <input type="radio" name="helper-ram" checked={set.ram.mode === m} disabled={st.busy} onChange={() => pick(m)}/><span><b>{title}</b><span className="fine-print">{sub}</span></span></label>;
  const fit: readonly WorkerCandidate[] = st.candidates;
  return <div className="mem-settings-body helper-settings">
    <div className="settings-row helper-settings-row"><span><b>{tr('memory-helper-place.ramLimit')}</b><span className="fine-print">{trn('memory-helper-place.girruNeverLoadsAModel', { gb: gb(ram.lowFreeBytes) })}</span></span>
      <div className="helper-choices" role="radiogroup" aria-label={tr('memory-helper-place.ramLimit')}>
        {choice('auto', tr('memory-helper-place.modeAutomatic'), tr('memory-helper-place.automaticUpToAQuarter', { quarter: gb(Math.floor(ram.totalBytes / 4)), total: gb(ram.totalBytes) }))}
        {choice('light', tr('memory-helper-place.modeLight'), tr('memory-helper-place.lightAbout1GbSearchOnly'))}
        {choice('custom', tr('memory-helper-place.modeCustom'), tr('memory-helper-place.customYouChooseTheMostRam'))}
        {set.ram.mode === 'custom' && <label className="helper-custom"><input type="range" min={1} max={totalGb} step={1} value={custom ?? set.ram.customGb ?? 1} disabled={st.busy} aria-label={tr('memory-helper-place.mostRamItMayUse')}
          onChange={e => setCustom(Number(e.target.value))} onPointerUp={() => { if (custom && custom !== set.ram.customGb) void save({ ram: { mode: 'custom', customGb: custom } }); }}
          onKeyUp={() => { if (custom && custom !== set.ram.customGb) void save({ ram: { mode: 'custom', customGb: custom } }); }}/><b>{custom ?? set.ram.customGb} GB</b></label>}
      </div></div>
    {st.status && <div className="settings-row helper-settings-row"><span><b>{tr('memory-helper-place.search')}</b><span className="fine-print">{tr('memory-helper-place.findsMemoriesByMeaningAsk')}</span></span>
      <div><p className="fine-print"><b>{stepWord(st.status, st.needsYou).word}</b> · {st.status.model}{st.status.sizeBytes ? tr('memory-helper-place.mbOnce', { round: String(Math.round(st.status.sizeBytes / 1024 ** 2)) }) : ''} {tr('memory-helper-place.onThisComputerOnlyWorks')}
        {st.status.phase === 'downloading' ? ` · ${timeLeft(st.status, st.rate) ?? tr('memory-helper-place.workingOutTheTimeLeft')}` : ''}</p>
        {st.status.phase === 'fallback' && <button type="button" disabled={st.busy} onClick={() => void c.retry()}>{tr('memory-helper-place.tryAgain')}</button>}</div></div>}
    <div className="settings-row helper-settings-row"><span><b>{tr('memory-helper-place.rightNow')}</b></span><div><RamLine ram={ram}/>{ram.availableBytes !== null && <p className="fine-print">{trn('memory-helper-place.freeRamNow', { b: <b>{gb(ram.availableBytes)}</b> })}</p>}</div></div>
    <div className="settings-row helper-settings-row"><span><b>{tr('memory-helper-place.nightWriter')}</b><span className="fine-print">{tr('memory-helper-place.aSmallLocalModelFor')}</span></span>
      <label><select value={set.ram.mode === 'light' ? '' : set.worker ?? ''} disabled={st.busy || set.ram.mode === 'light'} aria-label={tr('memory-helper-place.nightWriter')} onChange={e => void save({ worker: e.target.value || null })}>
        <option value="">{tr('memory-helper-place.off')}</option>
        {fit.map(x => <option key={x.model} value={x.model} disabled={!x.fits}>{trn('memory-helper-place.aboutRam', { model: x.model, gb: gb(x.ramBytes) })}{x.fits ? '' : tr('memory-helper-place.doesNotFit')}</option>)}
      </select></label></div>
    {note && <p className="fine-print" role="status">{note}</p>}
    <NightWorkSettings c={night}/>
  </div>;
}

/** Memory › a project › Files: one quiet line on top, only when last night read or wrote something for it. */
export function ReadLastNightLine({ night, slug, onOpenHelper }: { night: NightWorkController; slug: string; onOpenHelper?: () => void }) {
  const ns = useSyncExternalStore(night.subscribe, night.getSnapshot, night.getSnapshot);
  useEffect(() => { if (!ns.settings) void night.load(); }, [night]);
  const p = ns.last?.byProject?.[slug];
  if (!p || (!p.files && !p.summary)) return null;
  return <p className="helper-lastnight" role="note"><UiIcon name="moon" size={14}/>
    <span>{tr('memory-helper-place.readLastNight')} <b>{p.files} {p.files === 1 ? 'file' : 'files'}</b>{p.summary ? <> · <b>1 summary</b></> : null}</span>
    {onOpenHelper && <button type="button" className="link-button" onClick={onOpenHelper}><UiIcon name="brain" size={12}/>{tr('memory-helper-place.memoryHelper')}</button>}</p>;
}
