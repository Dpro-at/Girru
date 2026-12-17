// MODELS-01-INSTALL (boards M1–M6, approved 2026-11-03): the memory helper
// installs itself in the background. No step and no choice: during setup one
// quiet pill in the bottom bar of every step (M1–M2), after setup a footer
// pill next to Settings until it is ready (M3), and a "Memory helper" row in
// Settings › Memory › Health in every state (M4–M6). If it fails, memory keeps
// basic recall and says so calmly; "needs you" only after repeated failures or
// when the local runtime is missing. Main screens never name the model or the
// runtime; only the Health details do (for support).
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Store } from './memory-store';
import type { Requester } from './memory-store';
import { MEMORY_HELPER_INSTALL_PATH, MEMORY_HELPER_PATH, MEMORY_HELPER_RETRY_PATH, MEMORY_HELPER_SETTINGS_PATH } from './memory-helper-contract.js';
import type { HelperInstall, HelperRam, HelperReply, HelperSettings, HelperSettingsReply, HelperStatus, WorkerCandidate } from './memory-helper-contract.js';
import { Popover } from './desktop-ui';
import { UiIcon } from './ui-icons';
import { NightWorkController, nightPillWord, nightPillEnd, nightPillShort } from './MemoryNightWork';
import { tr, trn, dateLocale } from './i18n';

export type HelperState = Readonly<{
  /** `off`: the switch is off or this person may not see it (404/403); nothing shows. */
  phase: 'loading' | 'ready' | 'off' | 'error';
  status: HelperStatus | null; needsYou: boolean;
  /** Bytes per second, smoothed (for "about N minutes"). */
  rate: number | null; busy: boolean;
  /** MEM-PANEL-01: the RAM line, the settings and the models that could be the night writer. */
  ram: HelperRam | null; settings: HelperSettings | null; candidates: readonly WorkerCandidate[];
  /** Board MH-I: installing Ollama (null until the first read). */
  install: HelperInstall | null;
}>;

/** Sent after a try now, so every place showing the helper reads it again. */
const HELPER_CHANGED = 'girru:memory-helper';
const ACTIVE = new Set(['waiting', 'checking', 'starting_runtime', 'downloading', 'verifying', 'reembedding']);
const INSTALLING = new Set(['downloading', 'verifying', 'installing']);

export class MemoryHelperController extends Store<HelperState> {
  #timer: ReturnType<typeof setTimeout> | undefined;
  #last: { at: number; bytes: number } | null = null;
  constructor(client: Requester, private readonly watchWhenReady = false) {
    super({ phase: 'loading', status: null, needsYou: false, rate: null, busy: false, ram: null, settings: null, candidates: [], install: null }, client);
  }
  async load(): Promise<void> {
    let r;
    try { r = await this.req('GET', MEMORY_HELPER_PATH); } catch { r = null; }
    if (this.disposed) return;
    if (!r || (r.status !== 200 && r.status !== 404 && r.status !== 403)) { this.publish({ phase: this.getSnapshot().status ? 'ready' : 'error' }); this.#next(10_000); return; }
    if (r.status !== 200) { this.publish({ phase: 'off', status: null }); return; }
    const { status, row, ram, settings, candidates, install } = r.body as HelperReply;
    this.publish({ phase: 'ready', status, needsYou: row.state === 'needs_you', rate: this.#rate(status), ram: ram ?? null, settings: settings ?? null, candidates: candidates ?? [], install: install ?? null });
    this.#next(ACTIVE.has(status.phase) || (install && INSTALLING.has(install.phase)) ? 1_500 : status.phase === 'fallback' ? 30_000 : this.watchWhenReady ? 60_000 : null);
  }
  /** "Try now" / "Try again": the job goes on where it stopped. */
  async retry(): Promise<void> {
    this.publish({ busy: true });
    try { await this.req('POST', MEMORY_HELPER_RETRY_PATH); } catch { /* the next read shows the state */ }
    this.publish({ busy: false });
    // The other places (footer pill, Health row) read again too, so they never disagree for long.
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(HELPER_CHANGED));
    await this.load();
  }
  /** Board MH-I: the owner's Install click. Returns the install state (Linux: the command for Girru's terminal). */
  async installRuntime(): Promise<HelperInstall | null> {
    this.publish({ busy: true });
    let r;
    try { r = await this.req('POST', MEMORY_HELPER_INSTALL_PATH); } catch { r = null; }
    this.publish({ busy: false });
    const install = r && r.status === 200 ? (r.body as { install: HelperInstall }).install : null;
    if (install) this.publish({ install });
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(HELPER_CHANGED));
    await this.load();
    return install;
  }
  /** Settings › Memory › Memory helper: the RAM limit or the night writer. Returns null when saved, else a plain reason. */
  async saveSettings(patch: Partial<{ ram: { mode: 'auto' | 'light' | 'custom'; customGb?: number }; worker: string | null }>): Promise<string | null> {
    this.publish({ busy: true });
    let r;
    try { r = await this.req('PUT', MEMORY_HELPER_SETTINGS_PATH, patch); } catch { r = null; }
    this.publish({ busy: false });
    if (r && r.status === 200) {
      const b = r.body as HelperSettingsReply;
      this.publish({ settings: b.settings, ram: b.ram, candidates: b.candidates });
      if (typeof window !== 'undefined') window.dispatchEvent(new Event(HELPER_CHANGED));
      return null;
    }
    const code = r && typeof (r.body as { code?: unknown })?.code === 'string' ? (r.body as { code: string }).code : 'unavailable';
    return SETTINGS_REFUSED[code] ? tr(SETTINGS_REFUSED[code]) : tr('memory.helperNotSavedTryAgain');
  }
  override dispose() { clearTimeout(this.#timer); super.dispose(); }
  #next(ms: number | null) { clearTimeout(this.#timer); if (ms !== null && !this.disposed) this.#timer = setTimeout(() => void this.load(), ms); }
  #rate(s: HelperStatus): number | null {
    const now = Date.now(), prev = this.#last, old = this.getSnapshot().rate;
    if (s.phase !== 'downloading') { this.#last = null; return null; }
    this.#last = { at: now, bytes: s.completedBytes };
    if (!prev || s.completedBytes <= prev.bytes || now <= prev.at) return old;
    const fresh = (s.completedBytes - prev.bytes) / ((now - prev.at) / 1000);
    return old ? old * 0.7 + fresh * 0.3 : fresh;
  }
}

/** One controller per place; it reads now and keeps reading while the helper works. */
export function useMemoryHelper(client: Requester, watchWhenReady = false): [HelperState, MemoryHelperController] {
  // A closed controller is made again: React's dev double-mount (StrictMode) closes the first one, which once left
  // the Ollama row on "Looking at this computer…".
  const [made, remake] = useState(0);
  const c = useMemo(() => new MemoryHelperController(client, watchWhenReady), [client, watchWhenReady, made]);
  useEffect(() => {
    if (c.disposed) { remake(n => n + 1); return; }
    void c.load();
    const back = () => { if (c.getSnapshot().phase !== 'off') void c.load(); };
    const again = () => { void c.load(); };
    window.addEventListener('focus', back); window.addEventListener(HELPER_CHANGED, again);
    return () => { window.removeEventListener('focus', back); window.removeEventListener(HELPER_CHANGED, again); c.dispose(); };
  }, [c]);
  return [useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot), c];
}

// ---- Words (one place, so every surface says the same) -----------------------------

const mb = (b: number) => Math.round(b / (1024 * 1024));
/** "about 3 minutes", or null while the speed is not known yet. */
export function timeLeft(s: HelperStatus, rate: number | null): string | null {
  if (s.phase !== 'downloading' || !rate || rate <= 0 || s.sizeBytes <= s.completedBytes) return null;
  const min = Math.max(1, Math.round((s.sizeBytes - s.completedBytes) / rate / 60));
  return min <= 1 ? tr('memory.helperAboutAMinute') : min >= 90 ? tr('memory.helperAboutHours', { count: Math.round(min / 60) }) : tr('memory.helperAboutMinutes', { count: min });
}
/** "in 5 minutes" / "at 16:30" for the next try by itself. */
export function nextTry(s: HelperStatus, now = Date.now()): string | null {
  const t = s.nextTryAt ? Date.parse(s.nextTryAt) : NaN;
  if (!Number.isFinite(t)) return null;
  const min = Math.round((t - now) / 60000);
  if (min <= 1) return tr('memory.helperInAMinute');
  if (min < 60) return tr('memory.helperInMinutes', { count: min });
  return tr('memory.helperAtTime', { time: new Date(t).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) });
}
const SETTINGS_REFUSED: Record<string, string> = {
  worker_too_big: 'memory.helperModelDoesNotFitRam',
  worker_not_installed: 'memory.helperModelNotOnThisComputer',
  worker_off_in_light: 'memory.helperLightKeepsNightWriterOff',
  invalid_settings: 'memory.helperValueNotAllowed',
};

/** One word per step (MEM-PANEL-01): every place says the same, and "Downloading" only while a download runs. */
export function stepWord(s: HelperStatus, needsYou: boolean): { word: string; tone: 'ok' | 'working' | 'attention' } {
  if (needsYou) return { word: tr('memory.helperNeedsYou'), tone: 'attention' };
  switch (s.phase) {
    case 'ready': return { word: tr('memory.helperReady'), tone: 'ok' };
    case 'downloading': return { word: tr('memory.helperDownloadingPercent', { percent: String(s.percent ?? 0) }), tone: 'working' };
    case 'reembedding': return { word: tr('memory.helperUpdatingMemories'), tone: 'working' };
    case 'fallback': return { word: tr('memory.helperBasicRecallForNow'), tone: s.reason === 'hash_chosen' || s.reason === 'not_loopback' ? 'ok' : 'attention' };
    default: return { word: tr('memory.helperChecking'), tone: 'working' };
  }
}

/** The owner chose basic recall, or the runtime is not on this computer: nothing will happen, so nothing shows on the main screens. */
export const chosenBasic = (s: HelperStatus) => s.phase === 'fallback' && (s.reason === 'hash_chosen' || s.reason === 'not_loopback');

/** The pill's words (setup bottom bar and footer). */
export function pillWords(s: HelperStatus): string {
  switch (s.phase) {
    case 'ready': return tr('memory.helperPillReady');
    case 'downloading': return s.sizeBytes ? tr('memory.helperPillPercentOf', { percent: String(s.percent ?? 0), mb: String(mb(s.sizeBytes)) }) : tr('memory.helperPillDownloading');
    case 'reembedding': return tr('memory.helperPillUpdatingMemories');
    case 'fallback': return tr('memory.helperPillBasicRecallForNow');
    default: return tr('memory.helperPillGettingReady');
  }
}

/** The Health row (M4–M6): the line under the name and the word on the right. */
export function rowWords(s: HelperStatus, needsYou: boolean): { line: string; word: string; tone: 'ok' | 'attention' | 'problem' } {
  const recall = s.attempts > 1 ? tr('memory.helperBasicRecallTried', { count: s.attempts }) : tr('memory.helperBasicRecallForNow');
  if (needsYou) return { line: s.reason === 'runtime_missing' ? tr('memory.helperBasicRecallRuntimeMissing') : recall, word: tr('memory.helperNeedsYou'), tone: 'problem' };
  switch (s.phase) {
    case 'ready': return { line: tr('memory.helperUnderstandsMeaning'), word: s.remaining > 0 ? tr('memory.helperReadyToUpdate', { count: s.remaining }) : tr('memory.helperReady'), tone: 'ok' };
    case 'downloading': return { line: s.sizeBytes ? tr('memory.helperDownloadingOf', { done: String(mb(s.completedBytes)), total: String(mb(s.sizeBytes)) }) : tr('memory.helperDownloading'), word: tr('memory.helperDownloadingPercent', { percent: String(s.percent ?? 0) }), tone: 'ok' };
    case 'reembedding': return { line: tr('memory.helperMemoriesUpdatedInBackground'), word: tr('memory.helperUpdatingMemories'), tone: 'ok' };
    case 'fallback':
      if (s.reason === 'hash_chosen') return { line: tr('memory.helperFindsByWordsOnly'), word: tr('memory.helperBasicRecallChosen'), tone: 'ok' };
      if (s.reason === 'not_loopback') return { line: tr('memory.helperRuntimeOnAnotherComputer'), word: tr('memory.helperBasicRecall'), tone: 'ok' };
      return { line: recall, word: tr('memory.helperBasicRecallForNow'), tone: 'attention' };
    default: return { line: tr('memory.helperCheckingThisComputer'), word: tr('memory.helperGettingReady'), tone: 'ok' };
  }
}

// ---- Board MH-I: the Ollama row of Setup › Your AI tools ----------------------------------

const INSTALL_FAILED: Readonly<Record<string, string>> = {
  network: 'memory.installNoConnection', stalled: 'memory.installNoConnection', disk_full: 'memory.installDiskFull', too_large: 'memory.installTooLarge',
  signature: 'memory.installNotSigned', not_https: 'memory.installNotSecure', unsupported: 'memory.installNotOnThisSystem', install: 'memory.installInstallerStopped',
};

/** The Ollama row: what it says and which button it shows (pure). Ollama is needed for memory; the chat model stays optional. */
export function ollamaRow(s: HelperStatus | null, i: HelperInstall | null): { line: string; state: 'ok' | 'warn' | 'problem' | null; action: 'install' | 'retry' | 'check' | null } {
  if (i && i.phase === 'downloading') return { line: i.sizeBytes ? tr('memory.ollamaInstallingDownloadingPercent', { percent: String(Math.min(99, Math.floor((i.completedBytes / i.sizeBytes) * 100))) }) : tr('memory.ollamaInstallingDownloading'), state: 'warn', action: null };
  if (i && i.phase === 'verifying') return { line: tr('memory.ollamaInstallingChecking'), state: 'warn', action: null };
  if (i && i.phase === 'installing') return { line: tr('memory.ollamaInstalling'), state: 'warn', action: null };
  if (i && i.phase === 'terminal') return { line: tr('memory.ollamaFinishInTerminal'), state: 'warn', action: null };
  if (i && i.phase === 'failed' && s?.reason === 'runtime_missing') return { line: tr('memory.ollamaCouldNotInstall', { why: INSTALL_FAILED[i.error ?? 'install'] ? tr(INSTALL_FAILED[i.error ?? 'install']) : tr('memory.installTryAgain') }), state: 'problem', action: 'retry' };
  if (!s) return { line: tr('memory.ollamaLookingAtThisComputer'), state: null, action: null };
  if (s.reason === 'runtime_missing') return { line: tr('memory.ollamaNotInstalledNeeded'), state: null, action: 'install' };
  if (s.phase === 'ready') return { line: tr('memory.ollamaInstalledMemoryReady'), state: 'ok', action: null };
  if (s.phase === 'downloading') return { line: s.sizeBytes ? tr('memory.ollamaInstalledGettingReadyPercent', { percent: String(Math.min(99, Math.floor((s.completedBytes / s.sizeBytes) * 100))) }) : tr('memory.ollamaInstalledGettingReady'), state: 'warn', action: null };
  if (s.runtime.installed || s.runtime.running || i?.phase === 'done') return { line: tr('memory.ollamaInstalledGettingReady'), state: 'warn', action: null };
  // Live check: the helper has not looked yet (background work off): offer a check instead of waiting forever.
  if (s.phase === 'waiting') return { line: tr('memory.ollamaNotCheckedYet'), state: null, action: 'check' };
  return { line: tr('memory.ollamaLookingAtThisComputer'), state: null, action: null };
}

// ---- The pill and its popover (M1–M3) --------------------------------------------------

function Progress({ s }: { s: HelperStatus }) {
  return <progress className="helper-progress" aria-label={tr('memory.memoryHelperDownload')} max={Math.max(1, s.sizeBytes)} value={Math.min(s.completedBytes, s.sizeBytes)}/>;
}

/** The popover the pill opens (M1): what it is, how far, and after a failure what happens next. */
export function HelperDetails({ st, onRetry, onInstall }: { st: HelperState; onRetry: () => void; onInstall?: () => void }) {
  const s = st.status; if (!s) return null;
  const size = s.sizeBytes ? `${mb(s.sizeBytes)} MB` : 'about 640 MB';
  const failed = s.phase === 'fallback' && !chosenBasic(s);
  const when = nextTry(s);
  return <div className="helper-details">
    <h4><UiIcon name="brain" size={14}/>{tr('memory.memoryHelper')}</h4>
    {s.phase === 'ready' ? <p>{tr('memory.readyMemoryUnderstandsWhatYou')}</p>
      : s.phase === 'downloading' || failed ? <p>Girru {failed ? 'gets' : tr('memory.isDownloading')} {trn('memory.thePartThatHelpsIt', { size: size })}</p>
      : s.phase === 'reembedding' ? <p>{tr('memory.readyGirruUpdatesTheMemories')}</p>
      : <p>{tr('memory.checkingThatThePartThat')}</p>}
    {s.phase === 'downloading' && <><Progress s={s}/><p className="fine-print" role="status">{mb(s.completedBytes)} of {mb(s.sizeBytes)} MB{timeLeft(s, st.rate) ? ` · ${timeLeft(s, st.rate)}` : ''}</p></>}
    {s.phase === 'reembedding' && <p className="fine-print" role="status">{tr('memory.updatingTheMemoriesSavedSo')}</p>}
    {failed && <div className="helper-paused" role="status">
      <b>{s.reason === 'runtime_missing' ? tr('memory.memoryNeedsOllama') : tr('memory.downloadPaused')}</b>
      <p>{s.reason === 'runtime_missing'
        ? (st.install?.phase === 'terminal' && st.install.command ? tr('memory.runThisInGirruS', { command: String(st.install.command) })
          : tr('memory.itIsNotOnThis'))
        : tr('memory.girruTriesAgainByItself', { value: String(s.error === 'network' || s.error === 'stalled' ? 'No connection right now. ' : ''), value2: String(when ? ` ${when}` : '') })}</p>
      {s.reason === 'runtime_missing' && onInstall
        ? <button type="button" className="primary" disabled={st.busy || (!!st.install && ['downloading', 'verifying', 'installing'].includes(st.install.phase))} onClick={onInstall}>{st.install && ['downloading', 'verifying', 'installing'].includes(st.install.phase) ? ollamaRow(s, st.install).line : tr('memory.installOllama')}</button>
        : <button type="button" disabled={st.busy} onClick={onRetry}>{tr('memory.tryNow')}</button>}
    </div>}
  </div>;
}

function Pill({ st, c, place }: { st: HelperState; c: MemoryHelperController; place: 'setup' | 'footer' }) {
  const [open, setOpen] = useState(false);
  const s = st.status!;
  const ready = s.phase === 'ready';
  const words = pillWords(s);
  return <span className="helper-anchor" data-place={place}>
    <button type="button" data-popover-anchor className={place === 'footer' ? 'status-item helper-pill' : 'helper-pill'} data-state={ready ? 'ready' : st.needsYou ? 'needs-you' : s.phase === 'fallback' ? 'paused' : 'working'}
      aria-expanded={open} aria-haspopup="dialog" title={st.needsYou ? tr('memory.needsYou', { words: String(words) }) : words} aria-label={st.needsYou ? tr('memory.needsYou2', { words: String(words) }) : words} onClick={() => setOpen(v => !v)}>
      {ready ? <UiIcon name="check" size={12}/> : <span className="helper-dot" aria-hidden="true"/>}
      <span>{words}</span>
    </button>
    <Popover open={open} onClose={() => setOpen(false)} label={tr('memory.memoryHelper')}><HelperDetails st={st} onRetry={() => void c.retry()} onInstall={() => void c.installRuntime()}/></Popover>
  </span>;
}

/** The current step's bottom bar (its .setup-actions); every step has one, the newest one wins. */
function useSetupBar(): Element | null {
  const [bar, setBar] = useState<Element | null>(null);
  useEffect(() => {
    const root = document.querySelector('.first-run-setup');
    if (!root) return;
    const find = () => { const all = root.querySelectorAll('.setup-actions'); setBar(all.length ? all[all.length - 1] : null); };
    find();
    const mo = new MutationObserver(find);
    mo.observe(root, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);
  return bar;
}

/** M1–M2: the pill in the bottom bar of every setup step; setup never waits for it. */
export function SetupHelperPill({ client }: { client: Requester }) {
  const [st, c] = useMemoryHelper(client, false);
  const bar = useSetupBar();
  if (st.phase !== 'ready' || !st.status || chosenBasic(st.status)) return null;
  const pill = <Pill st={st} c={c} place="setup"/>;
  return bar ? createPortal(pill, bar) : <div className="setup-helper-bar">{pill}</div>;
}

/** M3 + MEM-PANEL-01: the footer pill next to Settings, always there; it opens Memory › Memory helper. */
export function FooterHelperPill({ client, onOpen }: { client: Requester; onOpen?: () => void }) {
  const [st, c] = useMemoryHelper(client, false);
  // MEM-LIVE-01: the pill also says when night work runs, and for a minute after it ends.
  const wantsNight = !!onOpen;
  const night = useMemo(() => (wantsNight ? new NightWorkController(client) : null), [client, wantsNight]);
  useEffect(() => { if (!night) return; night.watch(10_000); return () => night.dispose(); }, [night]);
  const empty = useMemo<Parameters<typeof nightPillWord>[0]>(() => ({ running: false, now: null, events: [], finishedAt: null }), []);
  const snap = (): Parameters<typeof nightPillWord>[0] => (night ? night.getSnapshot() : empty);
  const ns = useSyncExternalStore(night ? night.subscribe : () => () => {}, snap, snap);
  const [, tick] = useState(0);
  const pillEnd = nightPillEnd(ns);
  useEffect(() => { if (pillEnd === null) return; const t = setTimeout(() => tick(n => n + 1), Math.max(0, 60_000 - (Date.now() - pillEnd)) + 50); return () => clearTimeout(t); }, [pillEnd]);
  if (st.phase !== 'ready' || !st.status || chosenBasic(st.status)) return null;
  if (!onOpen) return st.status.phase === 'ready' ? null : <Pill st={st} c={c} place="footer"/>;
  const s = st.status, w = stepWord(s, st.needsYou);
  const isReady = w.word === tr('memory.helperReady');
  const nightWord = isReady ? nightPillWord(ns) : null;
  const short = isReady ? nightPillShort(ns) : null;
  const word = short ? short.word : isReady ? tr('memory.memoryHelper') : w.word;
  const state = short ? short.state : s.phase === 'ready' && !st.needsYou ? 'ready' : st.needsYou ? 'needs-you' : s.phase === 'fallback' ? 'paused' : 'working';
  const tip = nightWord || !isReady ? tr('memory.helperPillTipWith', { word: nightWord || w.word }) : tr('memory.helperPillTip');
  return <button type="button" className="status-item helper-pill" data-state={state} title={tip} aria-label={tip} onClick={onOpen}>
    <span className="helper-dot" aria-hidden="true"/><UiIcon name="brain" size={12}/><span>{word}</span>
  </button>;
}

// ---- Settings › Memory › Health (M4–M6) -----------------------------------------------------

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

/** The "Memory helper" row, in every state; the details open under it (the pane's inspector). */
export function MemoryHelperRow({ client }: { client: Requester }) {
  const [st, c] = useMemoryHelper(client, true);
  const [open, setOpen] = useState(false);
  const s = st.status;
  if (st.phase === 'off' || st.phase === 'loading' && !s) return null;
  if (!s) return <section className="mem-card helper-health" aria-label={tr('memory.memoryHelper')}><p className="fine-print">{tr('memory.couldNotReadTheMemory')} <button type="button" className="link-button" onClick={() => void c.load()}>{tr('memory.tryAgain')}</button></p></section>;
  const w = rowWords(s, st.needsYou);
  const failed = s.phase === 'fallback' && !chosenBasic(s);
  const size = s.sizeBytes ? `${mb(s.sizeBytes)} MB` : '';
  const line = (k: string, v: string) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>;
  return <section className="mem-card helper-health" aria-label={tr('memory.memoryHelper')}>
    <button type="button" className="mem-check helper-row" aria-expanded={open} onClick={() => setOpen(v => !v)}>
      <span className="mem-dot" data-health={w.tone}/>
      <span className="mem-check-label">{trn('memory.memoryHelper2', { small: <small className="fine-print">{w.line}</small> })}</span>
      <span className="helper-word" data-tone={w.tone}>{w.word}<UiIcon name={open ? 'chevron-down' : 'chevron'} size={12}/></span>
    </button>
    {open && <div className="helper-inspector" aria-label={tr('memory.memoryHelper3', { word: String(w.word) })}>
      <dl>
        {s.phase === 'ready' && [
          line(tr('memory.helperWhatItIs'), tr('memory.helperWhatItIsText')),
          line(tr('memory.helperModel'), `${s.model}${size ? ` · ${size}` : ''}`),
          line(tr('memory.helperRuns'), tr('memory.helperRunsText')),
          line(tr('memory.helperReadySince'), day(s.readyAt)),
          line(tr('memory.helperMemories'), s.remaining > 0 ? tr('memory.helperWaitToBeUpdated', { count: s.remaining }) : tr('memory.helperAllUpdatedToIt')),
          line(tr('memory.helperMemoryWorker'), s.worker ? `${s.worker.model} · ${s.worker.phase}` : tr('memory.helperLaterNotYetChosen')),
        ]}
        {s.phase === 'downloading' && [
          line(tr('memory.helperDownloaded'), tr('memory.helperMbOf', { done: String(mb(s.completedBytes)), total: String(mb(s.sizeBytes)) })),
          line(tr('memory.helperTimeLeft'), timeLeft(s, st.rate) ?? tr('memory.helperWorkingItOut')),
          line(tr('memory.helperMeanwhile'), tr('memory.helperBasicRecallLower')),
        ]}
        {failed && [
          line(tr('memory.helperWhatHappened'), s.reason === 'runtime_missing' ? tr('memory.helperRuntimeNotOnThisComputer') : `${s.attempts === 1 ? tr('memory.helperDownloadStoppedOnce') : tr('memory.helperDownloadStoppedTimes', { count: s.attempts })}${s.error === 'network' || s.error === 'stalled' ? tr('memory.helperNoConnectionSuffix') : s.error === 'disk_full' ? tr('memory.helperDiskFullSuffix') : ''}`),
          ...(s.completedBytes ? [line(tr('memory.helperDownloaded'), tr('memory.helperMbOfKept', { done: String(mb(s.completedBytes)), total: String(mb(s.sizeBytes)) }))] : []),
          line(tr('memory.helperNextTry'), nextTry(s) ? tr('memory.helperByItself', { when: nextTry(s) ?? '' }) : tr('memory.helperAtTheNextStart')),
          line(tr('memory.helperMeanwhile'), tr('memory.helperMemorySavesByWords')),
          ...(s.remaining ? [line(tr('memory.helperMemories'), tr('memory.helperWaitToBeUpdated', { count: s.remaining }))] : []),
          line(tr('memory.helperModel'), `${s.model}${size ? ` · ${size}` : ''}`),
        ]}
        {!failed && !['ready', 'downloading'].includes(s.phase) && [line(tr('memory.helperNow'), w.line), line(tr('memory.helperModel'), `${s.model}${size ? ` · ${size}` : ''}`)]}
      </dl>
      {s.phase === 'ready' && <p className="fine-print">{tr('memory.nothingToDoGirruChecks')}</p>}
      {s.phase === 'downloading' && <p className="fine-print">{tr('memory.nothingToDoGirruTells')}</p>}
      {failed && <><p className="fine-print">{tr('memory.tryAgainGoesOnWhere')}</p>
        <div className="actions"><button type="button" className="primary" disabled={st.busy} onClick={() => void c.retry()}>{tr('memory.tryAgain')}</button></div></>}
    </div>}
  </section>;
}
