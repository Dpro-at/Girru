import { ProviderMark } from './providers';
import {JoinStart, NameThisComputer, SetupRoad, quietDiscovery, readSetupEntry, writeSetupEntry, setupRoad, type QuietDiscoveryProgress} from './ComputerStart';
import {useAccountStatus} from './ComputerJoin';
import {UnlockSheet} from './SettingsDatabase';
import { DiscoveryStream } from './DiscoveryStream';
import { SetupOrb } from './SetupOrb';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { SessionClient } from './session';
import { BuildingStep } from './CompanyBuilding';
import { UiIcon } from './ui-icons';
import { TerminalPane } from './TerminalPane';
import { TerminalPrefsController, TerminalTabs } from './terminal';
import { CompanyController } from './company';
import { KindStep, TeamFlow } from './CompanyWizard';
import { COMPANY_KIND_CHOICES } from './company-kinds.js';
import { WorkspaceTypeStep, type WorkspaceType } from './WorkspaceTypeStep';
import { useAppTheme } from './app-navigation';
import { PhoneSetupStep } from './PhonePairing';
import { SetupHelperPill, ollamaRow, useMemoryHelper } from './MemoryHelper';
import { isRtl } from './direction';
import { useI18n } from './i18n';

/** FIRSTRUN-01 (boards FR2–FR3): the steps after the owner account, in the one setup window. */
export type FirstRunStep = 'discovery' | 'tools' | 'model' | 'team' | 'building' | 'phone';
const ALL_STEPS = ['Account', 'Your files', 'AI tools', 'Team', 'Phone'] as const;
/** The Phone step is hidden in setup for now (owner, 2026-12-01); pairing stays in Settings › Phone. Set true to bring it back. */
export const SETUP_PHONE_STEP = false;
const STEPS = ALL_STEPS.filter(s => SETUP_PHONE_STEP || s !== 'Phone');
const STEP_KEYS = { Account: 'setup.stepAccount', 'Your files': 'setup.stepFiles', 'AI tools': 'setup.stepTools', Team: 'setup.stepTeam', Phone: 'setup.stepPhone' } as const;
export type AiTool = { id: 'claude' | 'codex' | 'gemini'; name: string; installed: boolean; signedIn: boolean; install: string | null; signIn: string; needs?: 'node' | 'native' | 'app'; removable?: boolean };
type LocalChoice = { id: string; label: string; sizeGb: number; note: string; minMemoryGb: number; installed?: boolean };
type LocalStep = { memoryGb: number; recommended: string; choices: LocalChoice[]; ollama: boolean; installed: string[]; download: string | null; commands: Record<string, string | null> };

/** The step dots at the top of the setup window. */
export function SetupSteps({ current }: { current: (typeof ALL_STEPS)[number] }) {
  const { t } = useI18n();
  const at = STEPS.indexOf(current);
  return <ol className="setup-steps" aria-label={t('setup.stepsLabel')}>{STEPS.map((s, i) =>
    <li key={s} aria-current={i === at ? 'step' : undefined} data-done={i < at || undefined}>{t(STEP_KEYS[s])}</li>)}</ol>;
}

async function get<T>(client: SessionClient, path: string): Promise<T | null> {
  try { const r = await client.request({ method: 'GET', path } as never); return r.status === 200 ? r.body as T : null; } catch { return null; }
}
const save = (client: SessionClient, step: FirstRunStep) => client.request({ method: 'PUT', path: '/api/first-run', body: { step } } as never).catch(() => null);

/** True while the signed-in owner still has setup steps to do (null while asking). */
export function useFirstRun(client: SessionClient, owner: boolean): { pending: boolean | null; step: FirstRunStep; workspaceType?: WorkspaceType; companyName?: string; companyKind?: string } {
  const [state, setState] = useState<{ pending: boolean | null; step: FirstRunStep; workspaceType?: WorkspaceType; companyName?: string; companyKind?: string }>({ pending: owner ? null : false, step: 'tools' });
  useEffect(() => {
    if (!owner) { setState({ pending: false, step: 'tools' }); return; }
    let live = true;
    void get<{ pending: boolean; step: FirstRunStep; workspaceType?: WorkspaceType; companyName?: string; companyKind?: string }>(client, '/api/first-run').then(r => { if (live) setState({ pending: !!r?.pending, step: r?.step ?? 'tools', workspaceType: r?.workspaceType, companyName: r?.companyName, companyKind: r?.companyKind }); });
    return () => { live = false; };
  }, [client, owner]);
  return state;
}

/** Clears what is typed on the shell's line first (Ctrl+U; Esc in PowerShell), so an earlier command is not run with it. */
const CLEAR_LINE = typeof navigator !== 'undefined' && /win/i.test(navigator.platform) ? '\u001b' : '\u0015';
/**
 * The tab a setup command is typed into: one that has not run a setup command yet (and is still open),
 * else a new tab. A command is never typed into a tab where an earlier one may still run, such as a
 * sign-in waiting for the browser (Install on the Local model step once went into Claude's prompt).
 */
export function setupTab<T extends { key: string }>(tabs: { getSnapshot(): { tabs: readonly T[]; active: string | null }; add(): T | null; select(key: string): void }, used: ReadonlySet<string>): T | null {
  const free = tabs.getSnapshot().tabs.find(tab => !used.has(tab.key));
  if (free) { tabs.select(free.key); return free; }
  return tabs.add();
}
/** SETUP-TERM-01 (board approved 2026-12-01): the setup terminal is a side panel the owner can resize. */
export const SETUP_TERM_DEFAULT = 520;
export const SETUP_TERM_MIN = 360;
const SETUP_TERM_KEY = 'girru.setupTerminalWidth';
/** A panel width kept between 360 px and 70% of the window. */
export function clampSetupTermWidth(width: number, windowWidth: number): number {
  const max = Math.max(SETUP_TERM_MIN, Math.floor(windowWidth * 7 / 10));
  return Math.round(Math.min(max, Math.max(SETUP_TERM_MIN, Number.isFinite(width) ? width : SETUP_TERM_DEFAULT)));
}
const savedSetupTermWidth = () => { try { const v = Number(localStorage.getItem(SETUP_TERM_KEY)); return v > 0 ? v : SETUP_TERM_DEFAULT; } catch { return SETUP_TERM_DEFAULT; } };
/** ⇧⌘↩ (⇧Ctrl↩ on Windows and Linux) maximizes or restores the setup terminal. */
export const isSetupTermMaxKey = (e: { key: string; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => e.key === 'Enter' && e.shiftKey && (e.metaKey || e.ctrlKey);

/** Runs a fixed command in Girru's terminal when the owner presses Install or Sign in (Mohamed 2026-10-30: no extra Enter); the output stays in view. */
export function useSetupTerminal(client: SessionClient) {
  const { t: tx } = useI18n();
  const t = useMemo(() => ({ tabs: new TerminalTabs(client), prefs: new TerminalPrefsController(client) }), [client]);
  const [shown, setShown] = useState<string | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const [maximized, setMaximized] = useState(false);
  const [width, setWidth] = useState(savedSetupTermWidth);
  const used = useMemo(() => new Set<string>(), [t]);
  useEffect(() => () => t.tabs.dispose(), [t]);
  const close = () => { setShown(null); setMaximized(false); };
  const show = () => { if (label) setShown(label); };
  const resize = (next: number, save = true) => {
    const w = clampSetupTermWidth(next, window.innerWidth);
    setWidth(w);
    if (save) try { localStorage.setItem(SETUP_TERM_KEY, String(w)); } catch { /* kept for this window only */ }
  };
  // Esc closes the panel unless the terminal itself has the keys (a tool may need Esc); ⇧⌘↩ maximizes or restores.
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (isSetupTermMaxKey(e)) { e.preventDefault(); e.stopPropagation(); setMaximized(v => !v); return; }
      if (e.key === 'Escape' && !(document.activeElement as Element | null)?.closest?.('.term-body')) { e.preventDefault(); close(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [shown]);
  const type = (name: string, command: string) => {
    setShown(name); setLabel(name);
    const tab = setupTab(t.tabs, used);
    if (!tab) return;
    used.add(tab.key);
    // Type once the shell has printed its prompt, so the command is not echoed before it.
    let typed = false;
    const off = tab.terminal.onOutput(() => { if (typed) return; typed = true; setTimeout(() => { off(); tab.terminal.write(CLEAR_LINE + command + '\r'); }, 150); });
  };
  const startDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const grip = e.currentTarget, rtl = isRtl(grip); grip.setPointerCapture(e.pointerId);
    const widthAt = (ev: PointerEvent) => rtl ? ev.clientX : window.innerWidth - ev.clientX;
    const move = (ev: PointerEvent) => resize(widthAt(ev), false);
    const up = (ev: PointerEvent) => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); resize(widthAt(ev)); };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
  };
  const gripKey = (e: ReactKeyboardEvent) => {
    const step = (e.key === 'ArrowLeft' ? 20 : e.key === 'ArrowRight' ? -20 : 0) * (isRtl(e.currentTarget) ? -1 : 1);
    if (step) { e.preventDefault(); resize(width + step); }
    else if (e.key === 'Home') { e.preventDefault(); resize(SETUP_TERM_DEFAULT); }
  };
  const pane = (status?: ReactNode) => shown ? <aside className="setup-terminal" aria-label={tx('setup.terminalLabel', { name: shown })} data-max={maximized || undefined}>
    {!maximized && <div className="setup-terminal-grip" role="separator" aria-orientation="vertical" aria-label={tx('setup.terminalWidth')} tabIndex={0}
      aria-valuenow={width} aria-valuemin={SETUP_TERM_MIN} title={tx('setup.terminalResize')}
      onPointerDown={startDrag} onDoubleClick={() => resize(SETUP_TERM_DEFAULT)} onKeyDown={gripKey}/>}
    <div className="setup-terminal-body">
      <TerminalPane tabs={t.tabs} prefs={t.prefs} projectId={null} maximized={maximized} onToggleMax={() => setMaximized(v => !v)} onClose={close} canAddTabs={false} maxShortcut="⇧⌘↩"/>
      <p className="setup-terminal-note" role="status">{status ?? <><UiIcon name="terminal" size={13}/>{tx('setup.terminalNote', { name: shown })}</>}</p>
    </div>
  </aside> : null;
  /** Placed on the setup window: the list makes room for the panel, or the panel fills the window. */
  const shell = { 'data-setup-term': shown ? (maximized ? 'max' : 'side') : undefined, style: shown ? { ['--setup-term-w' as string]: `${width}px` } : undefined };
  return { type, pane, show, close, shell, label, open: !!shown };
}

export function FirstRunSetup({ client, initialStep, workspaceType: initialType, companyName: initialName, companyKind, onDone }: { client: SessionClient; initialStep: FirstRunStep; workspaceType?: WorkspaceType; companyName?: string; companyKind?: string; onDone: (chatId: string | null) => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [step, setStep] = useState<FirstRunStep>(initialStep);
  const [stepNotice, setStepNotice] = useState<string>();
  const [workspaceType, setWorkspaceType] = useState(initialType);
  const [companyName, setCompanyName] = useState(initialName);
  const [savingType, setSavingType] = useState(false);
  const [typeNotice, setTypeNotice] = useState<string>();
  // SIGNIN-01: who Girru is for and what the company does are asked here, right after the account, for Google and email alike.
  const [kind, setKind] = useState(companyKind);
  const [askKind, setAskKind] = useState(false);
  const [kindQuery, setKindQuery] = useState('');
  const chooseType = async (type: WorkspaceType, name?: string, chosenKind?: string) => {
    setSavingType(true); setTypeNotice(undefined);
    try {
      const r = await client.request({ method: 'PUT', path: '/api/first-run', body: { step, workspaceType: type, ...(type === 'company' ? { companyName: name } : {}), ...(type === 'company' && chosenKind !== undefined ? { companyKind: chosenKind } : {}) } } as never);
      if (r.status !== 200 || (r.body as { workspaceType?: string })?.workspaceType !== type) throw Error();
      setWorkspaceType(type); setCompanyName(name);
      if (chosenKind !== undefined) { setKind(chosenKind); setAskKind(false); }
      else if (type === 'company' && kind === undefined) setAskKind(true);
    } catch { setTypeNotice(t('setup.saveChoiceFailed')); }
    finally { setSavingType(false); }
  };
  // DEVICES-PROJECT-01 (CP1–CP2): “Sign in” on the welcome joins an account that may already have computers.
  const [chosen, setEntry] = useState(readSetupEntry);
  const [alone, setAlone] = useState(false);
  const [viaPassword, setViaPassword] = useState(false);
  const account = useAccountStatus(client);
  const entry = alone ? null : chosen ?? setupRoad(account);
  const [joined, setJoined] = useState<{ from: string; comes: string; name: string } | null>(null);
  const [named, setNamed] = useState(false);
  const [teamCompleted, setTeamCompleted] = useState(initialStep === 'building' || initialStep === 'phone');
  const finishing = useRef(false);
  const [preparing, setPreparing] = useState(false);
  const [scan, setScan] = useState<QuietDiscoveryProgress | null>(null);
  const [scanFailed, setScanFailed] = useState(false);
  // CP12 E: the files scan runs quietly in the background; the road goes straight on to AI tools.
  const startSame = async () => {
    setPreparing(true); setScanFailed(false);
    void quietDiscovery(client, setScan).then(ok => { if (!ok) setScanFailed(true); }).finally(() => setPreparing(false));
    await go('tools');
  };
  /* The scan runs in the backend, so the owner can go on and let it finish in the background. */
  const continueInBackground = () => go('tools');
  useEffect(() => { if (entry === 'same' && step === 'discovery' && !preparing) void startSame(); }, [entry, step]);
  const terminal = useSetupTerminal(client);
  useEffect(() => { void window.dproApp?.setSetupWindow?.(true).catch(() => {}); }, []);
  const go = async (s: FirstRunStep) => {
    setStepNotice(undefined);
    const response = await save(client, s);
    if (response?.status === 200) setStep(s);
    else setStepNotice(t('setup.saveStepFailed'));
  };
  const finish = async () => {
    if (finishing.current) return;
    finishing.current = true;
    try {
      const r = await client.request({ method: 'POST', path: '/api/first-run/finish' } as never);
      if (r.status !== 200) throw Error();
      void window.dproApp?.setSetupWindow?.(false).catch(() => {});
      writeSetupEntry(null);
      onDone((r.body as { conversationId?: string } | null)?.conversationId ?? null);
    } catch {
      setStepNotice(t('setup.finishFailed'));
    } finally {
      finishing.current = false;
    }
  };
  const appearance = useAppTheme();
  return <div className="shell app-shell first-run-shell" data-theme={appearance.theme} lang={i18n.lang} dir={i18n.dir} {...terminal.shell}><main className="first-run-setup" aria-label={t('setup.windowLabel')}>
    {!named ? <NameThisComputer client={client} onDone={() => setNamed(true)}/>
    : entry === 'recover' ? <UnlockSheet client={client} onClose={() => { writeSetupEntry(null); setEntry(null); setAlone(true); }}/>
    : entry === 'signin' && viaPassword ? <UnlockSheet client={client} onClose={() => setViaPassword(false)}/>
    : entry === 'signin' ? <JoinStart client={client} onPassword={() => setViaPassword(true)} onFresh={() => { writeSetupEntry(null); setEntry(null); setAlone(true); }} onSame={(from, comes, name) => { writeSetupEntry('same'); setJoined({ from, comes, name }); setEntry('same'); }}/>
    : entry === 'same' ? <>
      {stepNotice && <p className="setup-note" role="alert">{stepNotice}</p>}
      {step === 'discovery' ? <section className="setup-note join-scan" role="status" aria-live="polite">
            <SetupRoad at={4}/>
            {scanFailed ? <><p>{t('setup.scanUnfinished')}</p><div className="setup-actions"><button type="button" className="primary" onClick={() => void startSame()}>{t('setup.tryAgain')}</button></div></>
            : <><p><b>{t('setup.gettingReady')}</b></p>
              <p>{t('setup.gettingReadyBody', { computer: joined?.from ?? t('setup.yourOtherComputer') })}</p>
              {scan && scan.status === 'scanning' && <p>{t('setup.scanProgress', { files: scan.scanned, projects: String(scan.projects), notes: String(scan.notes) })}</p>}
              {scan && scan.status === 'scanning' && <div className="setup-actions"><button type="button" className="primary" onClick={() => void continueInBackground()}>{t('setup.continueInBackground')}</button></div>}</>}
          </section>
        : <><SetupRoad at={4}/><ToolsStep client={client} terminal={terminal} onNext={() => void finish()} transferSource={joined?.from}/></>}
    </>
    : askKind && workspaceType === 'company' ? <><SetupSteps current="Account"/><KindStep workspaceType="company" value={kind} query={kindQuery} busy={savingType} more={0}
      kinds={COMPANY_KIND_CHOICES.filter(k => k.label.toLowerCase().includes(kindQuery.trim().toLowerCase()))} onQuery={setKindQuery} onMore={() => undefined}
      onBack={() => { setAskKind(false); setWorkspaceType(undefined); }} onDone={id => void chooseType('company', companyName, id)}/>{typeNotice && <p className="setup-note" role="alert">{typeNotice}</p>}</>
    : !workspaceType || (workspaceType === 'company' && !companyName) ? <WorkspaceTypeStep value={workspaceType} companyName={companyName} busy={savingType} notice={typeNotice} onNext={(type, name) => void chooseType(type, name)}/> : <>
    {step !== 'discovery' && <SetupOrb/>}
    <SetupSteps current={step === 'discovery' ? 'Your files' : step === 'tools' || step === 'model' ? 'AI tools' : step === 'phone' ? 'Phone' : 'Team'}/>
    {stepNotice && <p className="setup-note" role="alert">{stepNotice}</p>}
    {step === 'discovery' && <DiscoveryStep client={client} onNext={() => go('tools')}/>}
    {(step === 'tools' || step === 'model') && <ToolsStep client={client} terminal={terminal} onNext={() => void go(teamCompleted ? 'building' : 'team')}/>}
    {step === 'team' && <TeamStep client={client} workspaceType={workspaceType} companyKind={workspaceType === 'company' ? kind : undefined} onReady={() => { setTeamCompleted(true); void go('building'); }} onBack={() => go('tools')}/>}
    {/* D1 and D2 (approved 2026-12-25): the company's own building, already chosen; skipped when GenVR is not on this computer. */}
    {step === 'building' && <BuildingStep client={client} company={workspaceType === 'company'} onBack={() => void go('team')} onDone={() => { if (SETUP_PHONE_STEP) void go('phone'); else void finish(); }}/>}
    {step === 'phone' && !SETUP_PHONE_STEP && <FinishHiddenPhone onFinish={finish}/>}
    {step === 'phone' && SETUP_PHONE_STEP && <PhoneSetupStep client={client} onBack={() => setStep('tools')} onDone={finish}/>}
    </>}
    {/* MODELS-01-INSTALL (M1–M2): the memory helper installs itself; one quiet pill in the step's bottom bar, no step and no choice. */}
    <SetupHelperPill client={client}/>
  </main></div>;
}

export type SetupDiscovery = {
  samples?: Array<{kind: 'folder' | 'file' | 'memory' | 'skill' | 'mcp' | 'ssh'; name: string}>;
  folderNames?: string[];
  status: 'idle' | 'scanning' | 'done' | 'error'; scanned: number;
  counts: Record<'projects' | 'memories' | 'notes' | 'skills' | 'mcp' | 'ssh', number>;
  denied: number; unavailable: number; limited: boolean; notice: string;
};

export function DiscoveryStep({ client, onNext }: { client: SessionClient; onNext: () => void }) {
  const [result, setResult] = useState<SetupDiscovery | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true; let timer: ReturnType<typeof setTimeout> | undefined;
    async function read(start = false) {
      try {
        let response = await client.request({ method: 'GET', path: '/api/first-run/discovery' } as never);
        if (response.status !== 200) throw Error();
        let next = response.body as SetupDiscovery;
        if (start && (next.status === 'idle' || next.status === 'scanning' || (retry > 0 && next.status === 'error'))) {
          response = await client.request({ method: 'POST', path: '/api/first-run/discovery' } as never);
          if (response.status !== 200) throw Error();
          next = response.body as SetupDiscovery;
        }
        if (!live) return;
        setResult(next); setError(false);
        if (next.status === 'scanning') timer = setTimeout(() => void read(), 1000);
      } catch { if (live) setError(true); }
    }
    void read(true);
    return () => { live = false; clearTimeout(timer); };
  }, [client, retry]);
  return <DiscoveryInventoryView result={result} error={error} onRetry={() => setRetry(value => value + 1)} onNext={onNext}/>;
}

export function DiscoveryInventoryView({ result, error = false, onRetry, onNext }: { result: SetupDiscovery | null; error?: boolean; onRetry: () => void; onNext: () => void }) {
  const { t } = useI18n();
  const running = !error && (!result || result.status === 'idle' || result.status === 'scanning');
  const labels = { projects: 'setup.countProjects', memories: 'setup.countMemories', notes: 'setup.countNotes', skills: 'setup.countSkills', mcp: 'setup.countMcp', ssh: 'setup.countSsh' } as const;
  return <section className="setup-pane setup-discovery" data-running={running || undefined} aria-label={t('setup.findFilesLabel')}>
    <h2>{t('setup.discoveringTitle')}</h2>
    <p>{t('setup.discoveringBody')}</p>
    <div className="setup-discovery-visual"><DiscoveryStream items={result?.samples?.length ? result.samples : (result?.folderNames ?? []).map(name => ({ kind: 'folder' as const, name }))}/><SetupOrb large active={running}/></div>
    {(running || result?.status === 'done') && <div className="setup-search-progress" data-complete={result?.status === 'done' || undefined}><progress aria-label={running ? t('setup.searching') : t('setup.searchComplete')} {...(running ? {} : {value:1,max:1})}/><span aria-hidden="true"/></div>}
    <p role="status">{error ? t('setup.progressUnreadable') : result?.notice || t('setup.searchStarting')}</p>
    <dl className="setup-discovery-counts">{(Object.keys(labels) as Array<keyof typeof labels>).map(key => <div key={key}><UiIcon name={key === 'projects' ? 'folder' : key === 'ssh' ? 'key' : key === 'skills' ? 'sparkle' : key === 'mcp' ? 'tool' : 'file'} size={20}/><dt>{t(labels[key])}</dt><dd>{(result?.counts[key] ?? 0).toLocaleString('en-US')}</dd></div>)}</dl>
    <p className="fine-print">{t('setup.entriesChecked', { scanned: String(result?.scanned ?? 0) })}{result?.denied ? t('setup.foldersDenied', { count: result.denied }) : ''}{result?.unavailable ? t('setup.foldersUnavailable', { count: result.unavailable }) : ''}{t('setup.sentenceEnd')}</p>
    {result?.limited && <p className="setup-note">{t('setup.partialSearch')}</p>}
    {result?.status === 'scanning' && !error && <p className="fine-print">{t('setup.goOnNow')}</p>}
    <div className="setup-actions">
      {(error || result?.status === 'error') && <button type="button" onClick={onRetry}>{t('setup.tryAgain')}</button>}
      <button type="button" className="primary" disabled={error || (result?.status !== 'done' && result?.status !== 'scanning')} onClick={onNext}>{t('setup.next')}</button>
    </div>
  </section>;
}

type Terminal = ReturnType<typeof useSetupTerminal>;

function ToolsStep({ client, terminal, onNext, transferSource }: { client: SessionClient; terminal: Terminal; onNext: () => void; transferSource?: string }) {
  const { t } = useI18n();
  const [tools, setTools] = useState<AiTool[] | null>(null);
  const [modelsOpen, setModelsOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const read = async () => { const r = await get<{ tools: AiTool[] }>(client, '/api/first-run/tools'); if (r) { setTools(r.tools); setFailed(false); } else if (!tools) setFailed(true); };
  useEffect(() => { void read(); }, [client]);
  // Leaving this step hides the panel (its shells keep running), so the next step gets the whole window.
  useEffect(() => () => terminal.close(), []);
  // While the terminal is open, look again every few seconds: a row turns green by itself after sign-in.
  useEffect(() => { if (!terminal.open) return; const timer = setInterval(() => void read(), 3000); return () => clearInterval(timer); }, [terminal.open]);
  const none = !!tools && !tools.some(tool => tool.installed);
  const working = tools?.find(tool => tool.name === terminal.label);
  const terminalStatus = !working ? undefined : working.signedIn
    ? <span data-state="ok"><UiIcon name="check" size={13}/>{t('setup.toolSignedInClose', { name: working.name })}</span>
    : <><UiIcon name="clock" size={13}/>{t('setup.toolWaiting', { name: working.name })}</>;
  return <section className="setup-pane" aria-label={t('setup.toolsTitle')}>
    <h2>{t('setup.toolsTitle')}</h2>
    <p>{none ? t('setup.toolsNone') : t('setup.toolsChoose')}</p>
    {!tools ? (failed ? <p role="alert">{t('setup.toolsCheckFailed')}</p> : <p role="status">{t('setup.lookingAtComputer')}</p>) : <ul className="setup-rows">{tools.map(tool => <li key={tool.id} className="setup-row" data-active={(terminal.open && terminal.label === tool.name) || undefined}>
      <span className="setup-mark" data-tool={tool.id} aria-hidden="true"><ProviderMark id={`subscription:${tool.id}`} size={18}/></span>
      <span className="setup-row-text"><b>{tool.name}</b><small data-state={tool.signedIn ? 'ok' : tool.installed ? 'warn' : undefined}>
        {tool.signedIn ? t('setup.toolSignedIn') : tool.installed ? t('setup.toolNotSignedIn') : tool.needs === 'node' ? t('setup.toolNeedsNode') : tool.needs === 'native' ? t('setup.toolNeedsNative') : tool.needs === 'app' ? t('setup.toolNeedsApp', { name: tool.name }) : t('setup.toolNotInstalled')}</small></span>
      {tool.signedIn ? <UiIcon name="check" size={16}/>
        : terminal.label === tool.name && terminal.open ? <button type="button" className="setup-in-terminal" aria-label={t('setup.inTerminalLabel', { name: tool.name })} disabled>{t('setup.inTerminal')}</button>
        : terminal.label === tool.name ? <span className="setup-row-actions"><button type="button" className="setup-in-terminal" onClick={terminal.show}><UiIcon name="terminal" size={13}/>{t('setup.showTerminal')}</button>{(tool.installed || tool.install) && <button type="button" onClick={() => terminal.type(tool.name, tool.installed ? tool.signIn : tool.install!)}>{t(tool.installed ? 'setup.signInAgain' : 'setup.installAgain')}</button>}</span>
        : tool.installed ? <button type="button" onClick={() => terminal.type(tool.name, tool.signIn)}>{t('setup.signIn')}</button>
        : tool.install ? <button type="button" onClick={() => terminal.type(tool.name, tool.install!)}><UiIcon name="download" size={13}/>{t('setup.install')}</button> : null}
    </li>)}
      <li>
        <div className="setup-row">
          <OllamaRowText client={client} terminal={terminal}/>
          <button type="button" aria-expanded={modelsOpen} onClick={() => setModelsOpen(!modelsOpen)}>{modelsOpen ? t('setup.hideModels') : t('setup.chooseModel')}</button>
        </div>
        {modelsOpen && <LocalModelPicker client={client} terminal={terminal}/>}
      </li>
    </ul>}
    {terminal.pane(terminalStatus)}
    {transferSource && <p className="fine-print">{t('setup.transferNote', { computer: transferSource })}</p>}
    <div className="setup-actions">{failed && !tools && <button type="button" onClick={() => { setFailed(false); void read(); }}>{t('setup.tryAgain')}</button>}<button type="button" className="primary" disabled={!tools && !failed} onClick={onNext}>{t('setup.continue')}</button></div>
  </section>;
}

/**
 * Board MH-I (approved 2026-11-30): Ollama is needed for memory (its small search model), so the row says so and
 * installs it on the owner's click; the chat model under "Choose model" stays optional. Linux: the official command
 * goes to Girru's terminal for the owner's password.
 */
function OllamaRowText({ client, terminal }: { client: SessionClient; terminal: Terminal }) {
  const { t } = useI18n();
  const [st, c] = useMemoryHelper(client, false);
  if (st.phase === 'off') return <span className="setup-row-text"><b>Ollama</b><small>{t('setup.ollamaOptional')}</small></span>;
  const r = ollamaRow(st.status, st.install);
  const install = () => void c.installRuntime().then(i => { if (i?.phase === 'terminal' && i.command) terminal.type('Ollama', i.command); });
  return <>
    <span className="setup-row-text"><b>Ollama</b><small data-state={r.state ?? undefined} role="status">{r.line}</small></span>
    {r.action === 'check' ? <button type="button" disabled={st.busy} onClick={() => void c.retry()}>{t('setup.checkNow')}</button>
      : r.action && <button type="button" className={r.action === 'install' ? 'primary' : undefined} disabled={st.busy} onClick={install}><UiIcon name="download" size={13}/>{r.action === 'install' ? t('setup.install') : t('setup.tryAgain')}</button>}
  </>;
}

function LocalModelPicker({ client, terminal }: { client: SessionClient; terminal: Terminal }) {
  const { t, tn } = useI18n();
  const [info, setInfo] = useState<LocalStep | null>(null);
  const [pick, setPick] = useState('');
  const [started, setStarted] = useState(false);
  useEffect(() => { void get<LocalStep>(client, '/api/first-run/local-model').then(r => { if (r) { setInfo(r); setPick(''); } }); }, [client]);
  const has = !!info?.choices.find(c => c.id === pick)?.installed;
  const command = info?.commands[pick] ?? null;
  const install = () => { if (command) { terminal.type(t('setup.localModel'), command); setStarted(true); } };
  return <div aria-label={t('setup.ollamaModels')}>
    {!info ? <p role="status">{t('setup.lookingAtComputer')}</p> : <div role="radiogroup" aria-label={t('setup.localModel')} className="setup-rows">{info.choices.map(c =>
      <label key={c.id} className="setup-row setup-choice" data-on={pick === c.id || undefined}>
        <input type="radio" name="local-model" aria-label={c.label} checked={pick === c.id} onChange={() => { setPick(c.id); setStarted(false); }}/>
        <span className="setup-row-text"><b>{c.label} {c.id === info.recommended && <span className="badge setup-recommended">{t('setup.recommended')}</span>}</b><small>{c.installed ? t('setup.alreadyHere') : info.memoryGb < c.minMemoryGb ? t('setup.tooBig', { note: c.note }) : c.note}</small></span>
        {c.sizeGb > 0 && <span className="setup-size">{t('setup.sizeGb', { size: c.sizeGb })}</span>}
      </label>)}</div>}
    {info?.download && !info.ollama && <p className="setup-note" role="note"><UiIcon name="info" size={14}/>{tn('setup.ollamaNote', { download: <a href={info.download} target="_blank" rel="noreferrer">{t('setup.downloadOllama')}</a> })}</p>}
    <div className="setup-actions"><button type="button" disabled={!command || has || started} onClick={install}>{t('setup.install')}</button></div>
  </div>;
}

function TeamStep({ client, workspaceType, companyKind, onReady, onBack }: { client: SessionClient; workspaceType: WorkspaceType; companyKind?: string; onReady: () => void; onBack: () => void }) {
  // Made and closed by the same effect, so React's dev double-mount (StrictMode) never leaves a closed controller on screen.
  const [controller, setController] = useState<CompanyController | null>(null);
  useEffect(() => { const c = new CompanyController(client); setController(c); return () => c.dispose(); }, [client]);
  if (!controller) return null;
  return <TeamFlow controller={controller} workspaceType={workspaceType} companyKind={companyKind} mode="setup" onBack={onBack} onHired={onReady}/>;
}

/** A setup saved at the hidden Phone step simply finishes. */
function FinishHiddenPhone({ onFinish }: { onFinish: () => Promise<void> }) {
  const { t } = useI18n();
  useEffect(() => { void onFinish(); }, []);
  return <p className="setup-note" role="status">{t('setup.finishing')}</p>;
}
