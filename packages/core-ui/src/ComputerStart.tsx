import {useEffect, useRef, useState} from 'react';
import type {SessionClient} from './session';
import {JoinNumber, AddThisComputer, call, computerAccountWords, useAccountStatus, TrustCompare, type Status} from './ComputerJoin';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {computerIcon, useComputerLook} from './ComputerLook';
import { tr, trn } from './i18n';

/**
 * A new computer joins an account that already has computers (DEVICES-PROJECT-01, boards CP1b–CP2d).
 * Sign in → a Yes on the other computer → “Same as This Mac” or “Start fresh” → AI tools → ready.
 */
const root = '/api/computers/account';
/** NC1: 'recover' = no Girru account; the work opens with the recovery key right after this computer's sign-in is made. */
export type SetupEntry = 'signin' | 'same' | 'recover';
// Kept in memory only (no browser storage): after a restart the account itself tells the road (setupRoad).
let entry: SetupEntry | null = null;
/** Which road the first run takes after the welcome. */
export function readSetupEntry(): SetupEntry | null { return entry; }
export function writeSetupEntry(value: SetupEntry | null) { entry = value; }
/** The road read from the account: a computer still waiting, or one that chose “Same as”, keeps its road after a restart. */
/**
 * The "How should this computer start? Same as … / Start fresh" page with its code check is off for now
 * (owner, 2026-12-01): a computer signed in to the account sets up on its own, with no device check.
 * A later device check comes only with two-step verification the owner turns on. Set true to bring it back.
 */
export const SETUP_SAME_AS = false;
/**
 * Owner, 2026-12-18: moving the account to another computer is off. Each computer is set up on its own;
 * people are added by their ID. The code stays; set true to bring back the join road, the "same setup"
 * requests and bringing work over from another computer.
 */
export const ACCOUNT_MOVE = false;
export function setupRoad(status: Status | null | undefined, sameAs: boolean = SETUP_SAME_AS, move: boolean = ACCOUNT_MOVE): SetupEntry | null {
  if (!move) return null;
  if (!status?.connected) return null;
  if (status.workspaces?.some(w => w.mode === 'continuity')) return 'same';
  const view = status.view;
  /* Owner, 2026-12-04: an owner who already uses Girru on another computer never sets up from
     zero again. This computer brings the work from that one ("Your work online"); no workspace questions. */
  const hasOthers = (view?.devices ?? []).some(d => d.id !== view?.deviceId && d.status === 'approved');
  if (!sameAs) return hasOthers && !status.workspaces?.length && (view?.deviceStatus === 'pending' || view?.deviceStatus === 'approved') ? 'signin' : null;
  if (view?.deviceStatus === 'pending') return 'signin';
  if (view?.deviceStatus === 'approved' && !status.workspaces?.length && hasOthers) return 'signin';
  return null;
}

const CATEGORY: Record<string, {icon: UiIconName; key: string}> = {
  agent: {icon: 'person', key: 'computer-start.countAgent'},
  personality: {icon: 'smile', key: 'computer-start.countPersonality'},
  specialty: {icon: 'cap', key: 'computer-start.countSpecialty'},
  skill: {icon: 'sparkle', key: 'computer-start.countSkill'},
  rule: {icon: 'shield', key: 'computer-start.countRule'},
  preferences: {icon: 'sliders', key: 'computer-start.countPreferences'},
  task: {icon: 'board', key: 'computer-start.countTask'},
  project: {icon: 'folder', key: 'computer-start.countProject'},
  board: {icon: 'board', key: 'computer-start.countBoard'},
};
type Resource = {category: string; logicalId: string; label?: string};
type Preview = {workspaceId?: string; label?: string; previewFingerprint?: string; resources?: Resource[]; workspaces?: {workspaceId: string; label: string}[]; waitingForSource?: boolean};
/** “3 agents, 2 rules”: what a resource list holds, in plain words. */
export function whatComes(resources: Resource[]) {
  const counts = new Map<string, number>();
  for (const r of resources) counts.set(r.category, (counts.get(r.category) ?? 0) + 1);
  return [...counts].map(([category, n]) => ({category, n, icon: CATEGORY[category]?.icon ?? 'layers' as UiIconName, words: CATEGORY[category] ? tr(CATEGORY[category].key, {count: n}) : `${n} ${category}`}));
}
const portable = (status: Status | null | undefined, resources: Resource[]) => resources.filter(r => (status?.coverage ?? []).some((c: {category: string; available: boolean; continuity: boolean}) => c.category === r.category && c.available && c.continuity));

/** CP12 E: the four steps of a new computer, the same on every screen of that road. */
// SIGNIN-01: the join road uses the same step dots as Set up Girru, starting with the same Account step.
// Keys, read when shown so the chosen language is used.
const ROAD = ['computer-start.roadAccount', 'computer-start.roadName', 'computer-start.roadNewOrSameAs', 'computer-start.roadAiTools'] as const;
export function SetupRoad({at}: {at: 1 | 2 | 3 | 4}) {
  return <ol className="setup-steps computer-join-steps" aria-label={tr('computer-start.setupStepsStepOf', { at: String(at), length: String(ROAD.length) })}>{ROAD.map((s, i) => <li key={s} aria-current={i + 1 === at ? 'step' : undefined} data-done={i + 1 < at || undefined}>{tr(s)}</li>)}</ol>;
}

export function JoinStart({client, onFresh, onSame, onPassword}: {client: SessionClient; onFresh: () => void; onSame: (from: string, comes: string, name: string) => void; onPassword?: () => void}) {
  const status = useAccountStatus(client);
  const [choice, setChoice] = useState<'same' | 'fresh'>('same');
  const [source, setSource] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const done = useRef(false);
  const view = status?.view;
  const selfId = view?.deviceId ?? '';
  const self = view?.devices?.find(d => d.id === selfId);
  /* Online computers first; an older copy of this same computer (same name, off) is never offered as the source. */
  const others = (view?.devices ?? []).filter(d => d.id !== selfId && d.status === 'approved' && !(d.presence !== 'online' && !!self?.label && d.label === self.label))
    .sort((x, y) => Number(y.presence === 'online') - Number(x.presence === 'online'));
  const approved = !!status?.connected && view?.deviceStatus === 'approved';
  const from = others.find(d => d.id === source) ?? others.find(d => d.presence === 'online') ?? others[0];
  const leave = (fn: () => void) => { if (done.current) return; done.current = true; fn(); };

  // The first computer of an account, or a choice made before a restart: go on by itself.
  useEffect(() => {
    if (!approved) return;
    const chosen = status?.workspaces?.[0];
    if (chosen?.mode === 'continuity') leave(() => onSame(others.find(d => d.id === chosen.sourceDeviceId)?.label ?? tr('computer-start.yourOtherComputer2'), '', self?.label ?? tr('computer-start.thisComputerTitle')));
    else if (chosen) leave(onFresh);
    else if (!others.length) leave(onFresh);
  }, [approved, status?.workspaces?.length, others.length]);

  useEffect(() => {
    if (status === null || status?.desktopAvailable === false || status?.configured === false) leave(onFresh);
  }, [status]);

  // “Same as …”: ask the other computer what it shares, and ask again while it is off.
  // CP16 A: this computer does not trust the source yet: one code compare on both screens.
  const [pinNeeded, setPinNeeded] = useState(false);
  useEffect(() => {
    if (!SETUP_SAME_AS || !approved || choice !== 'same' || !from || status?.workspaces?.length) return;
    let live = true;
    const load = async () => {
      try {
        let next: Preview = await call(client, root + '/workspaces/source', {sourceDeviceId: from.id});
        const first = next.workspaces?.[0];
        if (!next.waitingForSource && first) next = await call(client, root + '/workspaces/source', {sourceDeviceId: from.id, workspaceId: first.workspaceId});
        if (live) { setPreview(next); setNotice(''); setPinNeeded(false); }
      } catch (e) {
        // CP13: when the other computer has not let this one in yet, say what to do there; this page keeps asking by itself.
        const code = (e as Error).message, name = from.label ?? tr('computer-start.yourOtherComputer2');
        const words = ['computer_request_refused', 'computer_owner_request_refused', 'account_peer_unavailable'].includes(code) ? `Go to ${name} or your phone and pick this computer’s number. This page asks again by itself.`
          // P15 test 2026-11-11: there is no Keep to press on the other computer here; say what really works today.
          : code === 'account_peer_pin_required' ? ''
          : computerAccountWords(code);
        if (live) { setNotice(words); setPinNeeded(code === 'account_peer_pin_required'); }
      }
    };
    void load();
    const t = setInterval(() => { if (!preview?.resources) void load(); }, 4000);
    return () => { live = false; clearInterval(t); };
  }, [approved, choice, from?.id, !!preview?.resources]);

  if (status === undefined) return <p role="status" className="setup-note">{tr('computer-start.readingYourAccount')}</p>;
  if (status === null || status.desktopAvailable === false || status.configured === false) return null;
  if (!approved) return <>
    <AddThisComputer client={client} status={status} road/>
    <p className="computer-join fine-print"><button type="button" className="link-button" onClick={() => leave(onFresh)}>{tr('computer-start.setUpThisComputerOn')}</button></p>
  </>;
  if (!others.length || status.workspaces?.length) return <p role="status" className="setup-note">{tr('computer-start.opening')}</p>;
  /* With the Same as / Start fresh page off, the work simply comes from the other computer through "Your work online" (JoinBring). */
  /* NEWPC-PLACES-01 (Mohamed, 2026-12-14): with a Girru password the work comes from the owner's own place by itself;
     allowing it on another computer stays as the second way. */
  if (!SETUP_SAME_AS) return <section className="setup-note join-scan" role="status" aria-live="polite">
    {onPassword && status.password?.set === true && <>
      <p><b>{tr('computer-start.openWithPasswordTitle')}</b></p>
      <p>{tr('computer-start.openWithPasswordBody')}</p>
      <div className="setup-actions"><button type="button" className="primary" onClick={onPassword}><UiIcon name="key" size={15}/>{tr('computer-start.openWithPassword')}</button></div>
      <p className="sign-in-or" aria-hidden="true"><span>{tr('computer-start.orAllowOnOther')}</span></p>
    </>}
    <p><b>{tr('computer-start.allowItOnYourOther')}</b></p>
    {status.pairing?.thisComputerNumber ? <><p>{trn('computer-start.pickThisNumberOnOr', { value: String(from?.label ?? 'your other computer') })}</p><JoinNumber n={status.pairing.thisComputerNumber}/>{status.pairing.thisComputerCheck ? <p className="fine-print">{trn('computer-start.checkThisCodeIsTheSame', { code: <code className="computer-check-code" dir="ltr">{status.pairing.thisComputerCheck.replace(/(.{4})(?=.)/g, '$1 ')}</code> })}</p> : null}</> : null}
    <p>{trn('computer-start.keepGirruOpenOnOnce', { value: String(from?.label ?? 'your other computer') })}</p>
    <p className="computer-join fine-print"><button type="button" className="link-button" onClick={() => leave(onFresh)}>{tr('computer-start.setUpThisComputerOn')}</button></p>
  </section>;

  const resources = portable(status, preview?.resources ?? []);
  const items = whatComes(resources);
  const name = self?.label ?? tr('computer-start.thisComputerTitle');
  const go = async () => {
    setBusy(true); setNotice('');
    try {
      if (choice === 'fresh') { await call(client, root + '/workspaces/choose', {mode: 'independent', label: name, confirmed: true, confirmedMigration: false}); leave(onFresh); return; }
      if (!from || !preview?.workspaceId || !preview.previewFingerprint || !resources.length) return;
      const r = await call(client, root + '/workspaces/choose', {mode: 'continuity', workspaceId: preview.workspaceId, sourceDeviceId: from.id, previewFingerprint: preview.previewFingerprint, selection: resources.map(x => ({category: x.category, logicalId: x.logicalId})), confirmed: true, confirmedMigration: false});
      if (r?.waitingForSource) { setNotice(tr('computer-start.wentOffOpenGirruThere', { label: String(from.label) })); return; }
      leave(() => onSame(from.label, items.map(i => i.words).join(', '), name));
    } catch (e) {
      const code = (e as Error).message;
      setNotice(code === 'account_workspace_preview_changed' ? tr('computer-start.somethingChangedOnLookAt', { value: String(from?.label ?? 'your other computer') }) : computerAccountWords(code));
      if (code === 'account_workspace_preview_changed') setPreview(null);
    } finally { setBusy(false); }
  };
  const box = (on: boolean) => `computer-start-choice${on ? ' is-on' : ''}`;
  return <section className="computer-join computer-start" aria-label={tr('computer-start.howShouldThisComputerStart')}>
    <SetupRoad at={3}/>
    <h2>{trn('computer-start.howShouldStart', { name: name })}</h2>
    <div role="radiogroup" aria-label={tr('computer-start.howToStart')} className="computer-start-choices">
      <button type="button" role="radio" aria-checked={choice === 'same'} className={box(choice === 'same')} onClick={() => setChoice('same')}>
        <span className="computer-start-tile"><UiIcon name="copy" size={18}/></span>
        <span><b>{tr('computer-start.sameAs')} {from?.label ?? tr('computer-start.myOtherComputer')}</b><small>{tr('computer-start.likeARestoreYourAgents')}</small></span>
      </button>
      <button type="button" role="radio" aria-checked={choice === 'fresh'} className={box(choice === 'fresh')} onClick={() => setChoice('fresh')}>
        <span className="computer-start-tile"><UiIcon name="sparkle" size={18}/></span>
        <span><b>{tr('computer-start.startFresh')}</b><small>{tr('computer-start.aNewSetupTeamAgents')}</small></span>
      </button>
    </div>
    {choice === 'same' && others.length > 1 && <label className="phone-field"><span>{tr('computer-start.from')}</span><select value={from?.id ?? ''} onChange={e => { setSource(e.target.value); setPreview(null); }}>{others.map(d => <option key={d.id} value={d.id}>{d.label}{d.presence === 'online' ? '' : ' (off)'}</option>)}</select></label>}
    {choice === 'same' && pinNeeded && from && status?.trust?.some(t => t.deviceId === from.id) ? <TrustCompare client={client} item={status.trust!.find(t => t.deviceId === from.id)!}
      intro={<>{trn('computer-start.beforeCopyingMakeSureThis', { label: from.label, label2: from.label })}</>}/>
    : choice === 'same' && (preview?.waitingForSource || from?.presence !== 'online' && !preview?.resources
      ? <p role="status" className="fine-print"><UiIcon name="clock" size={13}/> {from?.label ?? tr('computer-start.yourOtherComputer')} {tr('computer-start.isOffGoTo')} {from?.label ?? tr('computer-start.yourOtherComputer2')}{tr('computer-start.openGirruAndKeepIt')}{others.some(d => d.presence === 'online' && d.id !== from?.id) ? tr('computer-start.orChooseAComputerThat') : ''}</p>
      : !preview ? <p role="status" className="fine-print">{tr('computer-start.asking')} {from?.label ?? tr('computer-start.yourOtherComputer2')} {tr('computer-start.whatItShares')}</p>
      : !preview.workspaceId || !resources.length ? <p role="status" className="fine-print">{from?.label ?? tr('computer-start.yourOtherComputer')} {tr('computer-start.isGettingReadyToShare')}</p>
      : <div className="computer-start-list" aria-label={tr('computer-start.sameAsBrings', { label: String(from?.label) })}>
        <p className="section-label">{trn('computer-start.sameAsBrings2', { label: from?.label })}</p>
        {items.map(i => <span key={i.category} className="computer-start-item"><UiIcon name={i.icon} size={15}/>{i.words}</span>)}
        <span className="computer-start-item muted"><UiIcon name="message" size={15}/>{tr('computer-start.chatsOnlyNewChatsFrom')}</span>
        <span className="computer-start-item muted"><UiIcon name="database" size={15}/>{tr('computer-start.memoryStaysOnEachComputer')}</span>
      </div>)}
    {notice && <p role="status">{notice}</p>}
    <div className="setup-actions"><button type="button" className="primary" disabled={busy || choice === 'same' && (!preview?.workspaceId || !resources.length)} onClick={() => void go()}>{busy ? tr('computer-start.working') : tr('computer-start.continue')}</button></div>
  </section>;
}

/**
 * On a computer already in the account: it shares by itself (board CP6c, “on by default”), so a new
 * computer can start “Same as” it. Only the list of what may be shared is set here; nothing is sent
 * until the owner presses Allow for a computer that asks.
 */
export function useShareByDefault(client: SessionClient, status: Status | null | undefined) {
  const tried = useRef(false);
  const ready = !!status?.connected && status.view?.deviceStatus === 'approved' && status.workspaces?.length === 0 && (status.view?.devices ?? []).filter(d => d.status === 'approved').length >= 1;
  useEffect(() => {
    if (!ready || tried.current) return;
    tried.current = true;
    void (async () => {
      try {
        const self = status!.view!.devices!.find(d => d.id === status!.view!.deviceId);
        const chosen = await call(client, root + '/workspaces/choose', {mode: 'independent', label: self?.label ?? tr('computer-start.myGirru'), confirmed: true, confirmedMigration: false});
        const workspaceId: string | undefined = chosen?.workspaceId ?? chosen?.id;
        const local = (await call(client, root + '/resources'))?.resources ?? [];
        const id = workspaceId ?? (await call(client, root))?.workspaces?.[0]?.id;
        const shareable = local.filter((r: {category: string}) => (status?.coverage ?? []).some((c: {category: string; available: boolean; continuity: boolean}) => c.category === r.category && c.available && c.continuity)).slice(0, 100);
        if (id && shareable.length) await call(client, root + '/workspaces/resources', {workspaceId: id, resources: shareable.map((r: {category: string; localId: string}) => ({category: r.category, localId: r.localId})), confirmed: true});
      } catch { /* Settings › Computers › What they share still offers it */ }
    })();
  }, [ready]);
}

type ContinuityRequest = {id: string; peerId: string; label?: string | null; selection: string; selectionHash: string; state: string};
/** Requests from computers that want to start the same as this one (read every few seconds). */
export function useContinuity(client: SessionClient, status: Status | null | undefined) {
  const [requests, setRequests] = useState<ContinuityRequest[]>([]);
  const on = !!status?.connected && status.view?.deviceStatus === 'approved';
  useEffect(() => { if (!on) return; let live = true; const load = () => call(client, root + '/continuity').then(r => { if (live) setRequests(r?.requests ?? []); }).catch(() => {}); void load(); const t = setInterval(load, 4000); return () => { live = false; clearInterval(t); }; }, [on, client]);
  return [requests, setRequests] as const;
}

/** On the computer a new one copies from: one Allow for “start the same as this computer”. */
/**
 * CP13 “Same as …” on the new computer: the other computer allowed it, so what arrives is applied by itself
 * (by the program, in order). This list only shows how far it got, kind by kind; agents use this computer's AI tool.
 */
// Second value: a key, read when shown so the chosen language is used.
const SAME_ORDER: [string, string][] = [['personality', 'computer-start.samePersonalities'], ['specialty', 'computer-start.sameSpecialties'], ['skill', 'computer-start.sameSkills'], ['rule', 'computer-start.sameRules'], ['preferences', 'computer-start.sameSettings'], ['agent', 'computer-start.sameAgents']];
export function SameSetupArrived({client, status}: {client: SessionClient; status: Status | null | undefined}) {
  const [records, setRecords] = useState<{direction: string; category: string; state: string}[]>([]);
  const copying = (status?.workspaces ?? []).filter((w: any) => w.mode === 'continuity' && w.state !== 'ready');
  const on = copying.length > 0;
  useEffect(() => { if (!on) return; let live = true; const load = () => void client.request({method: 'GET', path: '/api/computers/sync'}).then(r => { if (live && r.status === 200) setRecords(((r.body as any)?.records ?? []).filter((x: any) => x.direction === 'in')); }).catch(() => {}); load(); const t = setInterval(load, 4000); return () => { live = false; clearInterval(t); }; }, [on, client]);
  if (!on) return null;
  const nameOf = (id: string) => (status?.view?.devices ?? []).find((d: any) => d.id === id)?.label || tr('computer-start.yourOtherComputer');
  const skippedStates = new Set(['rejected', 'failed', 'unknown']);
  return <section className="computer-join-requests" aria-label={tr('computer-start.setupArrivingFromYourOther')}>
    <p className="cp-note">{records.length ? tr('computer-start.comingOverFromNowChats', { nameOf: String(nameOf(String(copying[0].sourceDeviceId ?? ''))) }) : tr('computer-start.gettingTheSetupFromKeep', { nameOf: String(nameOf(String(copying[0].sourceDeviceId ?? ''))) })}</p>
    {SAME_ORDER.map(([kind, label]) => {
      const of = records.filter(r => r.category === kind), arrived = of.filter(r => r.state === 'applied').length, skipped = of.filter(r => skippedStates.has(r.state)).length, coming = of.length - arrived - skipped;
      const pill = !of.length ? tr('computer-start.pillWaiting') : coming ? tr('computer-start.pillArriving', { arrived: String(arrived), total: String(of.length) }) : tr('computer-start.pillArrived', { arrived: String(arrived) });
      return <div key={kind} className="computer-task" role="listitem">
        <UiIcon name={coming || !of.length ? 'clock' : 'check'} size={15}/>
        <span className="computer-task-text"><b>{tr(label)}</b>{kind === 'agent' && <small>{tr('computer-start.theyUseThisComputerS')}</small>}{skipped > 0 && <small className="cp-warn">{tr('computer-start.couldNotComeOver', { count: skipped })}</small>}</span>
        <span className="computer-task-actions"><small>{pill}</small></span>
      </div>;
    })}
  </section>;
}

export function ContinuityRequests({client, status}: {client: SessionClient; status: Status | null | undefined}) {
  const [requests, setRequests] = useContinuity(client, status);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = requests.filter(r => r.state === 'pending');
  if (!pending.length) return notice ? <p role="status" className="fine-print">{notice}</p> : null;
  return <section className="computer-join-requests" aria-label={tr('computer-start.computersThatStartTheSame')}>
    {pending.map(r => {
      let list: Resource[] = []; try { list = JSON.parse(r.selection); } catch { /* shown without the list */ }
      const label = r.label ?? tr('computer-start.yourNewComputer');
      return <div key={r.id} className="computer-task" role="listitem">
        <UiIcon name="copy" size={16}/>
        <span className="computer-task-text"><b>{trn('computer-start.wantsToStartTheSame', { label: label })}</b><small>{whatComes(list).map(i => i.words).join(', ') || tr('computer-start.yourAgentsRulesAndProjects')} {tr('computer-start.chatsAndMemoryStayHere')}</small></span>
        <span className="computer-task-actions"><button type="button" className="primary" disabled={busy} onClick={() => { setBusy(true); void call(client, root + '/continuity/approve', {requestId: r.id, selectionHash: r.selectionHash, confirmed: true}).then(() => { setNotice(tr('computer-start.getsTheSameSetupNow', { label: String(label) })); setRequests(old => old.filter(x => x.id !== r.id)); }).catch(e => setNotice(computerAccountWords((e as Error).message))).finally(() => setBusy(false)); }}>{tr('computer-start.allow')}</button></span>
      </div>;
    })}
    {notice && <p role="status" className="fine-print">{notice}</p>}
  </section>;
}

/** The “Your files” look happens quietly on a computer that starts “Same as …” (the first run needs it done). */
export type QuietDiscoveryProgress = {status: string | null; scanned: number; projects: number; notes: number};
/**
 * Looks through this computer while the join screen waits. A big disk can take several minutes, so it keeps
 * waiting while the scan is running (up to 20 minutes) and reports progress, instead of giving up after 90 seconds.
 * Returns true when the scan finished.
 */
export async function quietDiscovery(client: SessionClient, onProgress?: (p: QuietDiscoveryProgress) => void): Promise<boolean> {
  const read = async () => { try { const r = await client.request({method: 'GET', path: '/api/first-run/discovery'} as never); const b = (r.body ?? null) as {status?: string; scanned?: number; counts?: {projects?: number; notes?: number}} | null; const p = {status: b?.status ?? null, scanned: b?.scanned ?? 0, projects: b?.counts?.projects ?? 0, notes: b?.counts?.notes ?? 0}; onProgress?.(p); return p.status; } catch { return null; } };
  let state = await read();
  if (state !== 'done' && state !== 'scanning') { try { await client.request({method: 'POST', path: '/api/first-run/discovery'} as never); } catch { /* read again below */ } }
  for (let n = 0; n < 1200 && (state = await read()) !== 'done'; n++) { if (state === 'error') return false; await new Promise(r => setTimeout(r, 1000)); }
  return state === 'done';
}

/**
 * Right after signing in (D11, Mohamed 2026-11-10): the only question about this computer is its name,
 * filled in with the system's own name. Signing in already added it to the account.
 */
export function NameThisComputer({client, onDone}: {client: SessionClient; onDone: () => void}) {
  const status = useAccountStatus(client);
  const {look, save} = useComputerLook(client);
  const selfId = status?.view?.deviceId ?? '';
  const label = status?.view?.devices?.find(d => d.id === selfId)?.label ?? '';
  const [name, setName] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const named = !!selfId && !!look?.names?.[selfId];
  useEffect(() => { if (named) onDone(); }, [named]);
  // Not in a Dpro account on this computer (for example Google was not ready): nothing to name.
  useEffect(() => { if (status === null || status && !status.connected) onDone(); }, [status]);
  if (!status?.connected || !look || named) return <p role="status" className="setup-note">{tr('computer-start.oneMoment')}</p>;
  const value = name ?? label;
  const go = async () => {
    setBusy(true); setNotice('');
    try { await save(selfId, {name: value.trim()}); onDone(); } catch { setNotice(tr('computer-start.itCouldNotBeSaved')); } finally { setBusy(false); }
  };
  return <section className="computer-join" aria-label={tr('computer-start.nameThisComputer')}>
    <SetupRoad at={2}/>
    <span className="computer-start-done"><UiIcon name={computerIcon(look, selfId, status.view?.devices?.find(d => d.id === selfId)?.osFamily)} size={26}/></span>
    <h2>{tr('computer-start.nameThisComputer')}</h2>
    <p>{tr('computer-start.yourOtherComputersSeeIt')}</p>
    <label className="phone-field"><span>{tr('computer-start.computerName')}</span><input autoFocus value={value} maxLength={64} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && value.trim()) void go(); }}/></label>
    {notice && <p role="status">{notice}</p>}
    <div className="setup-actions"><button type="button" className="primary" disabled={busy || !value.trim()} onClick={() => void go()}>{tr('computer-start.continue')}</button></div>
  </section>;
}
