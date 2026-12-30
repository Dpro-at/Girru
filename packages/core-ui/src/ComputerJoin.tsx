import type React from 'react';
import {COMPUTER_JOINED_EVENT} from './JoinBring';
import {useEffect, useRef, useState} from 'react';
import type {SessionClient} from './session';
import {GoogleMark} from './GoogleMark';
import {Sheet} from './desktop-ui';
import {QrImage} from './PhonePairing';
import {UiIcon} from './ui-icons';
import {useContinuity, useShareByDefault, SetupRoad} from './ComputerStart';
import {computerIcon} from './ComputerLook';
import {useGoogleLink,GoogleLinkConfirm} from './GoogleAccountLink';
import { tr, trn, dateLocale } from './i18n';

/** Adding a computer (DEVICES-PROJECT-01 B2, boards CP1, CP2, CP7, CP9c): plain words, matching device codes. */
const root = '/api/computers/account';
export type Status = {/** ACCOUNT-ONLINE-01: the Girru password; null with an older account service. */ password?: {set: boolean; needed: 'set' | 'unlock' | null; changedAt?: number | null} | null; /** CP16 A: computers of this account this one does not trust yet, with the code to compare. */ trust?: {deviceId: string; label: string; code: string}[]; desktopAvailable?: boolean; configured?: boolean; mapping?: {accountId?: string; deviceId?: string} | null; /** Your Girru ID and nickname as last read: known also while signed out or offline. */ person?: {publicId: string; nickname: string | null} | null; /** Why the computers part did not start (a code, never shown). */ startProblem?: string | null; /** Set here, not by the program: the last reconnect failed, or the sign-in ended. */ reconnect?: 'failed' | 'ended'; connected?: boolean; active?: boolean; googleLinked?: boolean; workspaces?: {id: string; label: string; mode: string; state: string; sourceDeviceId?: string | null}[]; coverage?: {category: string; label: string; available: boolean; continuity: boolean}[]; view?: {deviceId?: string; deviceStatus?: string; devices?: {id: string; label: string; status: string; presence?: string; osFamily?: string; publicKey?: string; appVersion?: string; registeredAt?: number; /** Passed the Girru password (or another real check), not only a Google sign-in. */ proven?: boolean}[]} | null; pairing?: {fromPhone?: {deviceId: string; label: string; allowed: boolean; phone: string; at: number}[]; self: {waiting: boolean; approver: string | null; number?: number | null; changed?: boolean} | null; requests: {deviceId: string; label: string; osFamily: string; ready?: boolean; choices?: number[] | null; publicKey?: string; elsewhere: boolean; changed?: boolean}[]; addedWithCode: {deviceId: string; label: string; publicKey: string; checkCode: string; choices: number[]}[]; twoFactorFailuresToday?: number; thisComputerCheck?: string; thisComputerNumber?: number} | null; stoppedJoins?: {deviceId: string; label: string; at: number}[]};

/** Plain words for the account service's answers (one name per thing; never a code on screen). */
export function computerAccountWords(code: string) {
  const words: Record<string, string> = {
    account_link_google_locally_first: 'computer-join.accountLinkGoogleLocallyFirst',
    account_local_verification_refused: 'computer-join.accountLocalVerificationRefused',
    account_flow_session_changed: 'computer-join.accountFlowSessionChanged',
    account_flow_not_ready: 'computer-join.accountFlowNotReady',
    account_twofactor_code_wrong: 'computer-join.accountTwofactorCodeWrong',
    account_password_short: 'girru-password.tooShort',
    account_device_unconfirmed: 'girru-password.unconfirmed',
    account_password_wrong: 'girru-password.wrong',
    account_password_wait: 'girru-password.wait',
    account_password_locked: 'girru-password.locked',
    account_password_exists: 'girru-password.exists',
    account_recovery_key_invalid: 'girru-password.recoveryKeyInvalid',
    account_recovery_key_wrong: 'girru-password.recoveryKeyWrong',
    account_join_paused: 'computer-join.accountJoinPaused',
    account_join_number_wrong: 'computer-join.accountJoinNumberWrong',
    account_twofactor_wait: 'computer-join.accountTwofactorWait',
    account_twofactor_off: 'computer-join.accountTwofactorOff',
    account_twofactor_unavailable: 'computer-join.accountTwofactorUnavailable',
    account_fresh_google_required: 'computer-join.accountFreshGoogleRequired',
    account_key_comparison_changed: 'computer-join.accountKeyComparisonChanged',
    account_device_unavailable: 'computer-join.accountDeviceUnavailable',
    account_pairing_taken: 'computer-join.accountPairingTaken',
    account_device_pending: 'computer-join.accountDevicePending',
    account_twofactor_locked: 'computer-join.accountTwofactorLocked',
    account_desktop_required: 'computer-join.accountDesktopRequired',
    account_local_desktop_required: 'computer-join.accountLocalDesktopRequired',
  };
  return tr(words[code] ?? 'computer-join.accountDidNotWork');
}
export async function call(client: SessionClient, path: string, body?: unknown) {
  const r = await client.request(body === undefined ? {method: 'GET', path} : {method: 'POST', path, body});
  if (r.status !== 200) throw Error((r.body as {code?: string})?.code ?? 'computer_request_refused');
  return r.body as any;
}
/** The Dpro account status, read every few seconds while shown. */
/**
 * This computer was added before: after Girru restarts it reconnects by itself, no “Resume” button.
 * A failed try (no internet, a busy account) goes again after a pause; only a sign-in that really ended waits for the owner.
 * The same call starts the computers part when the account is connected but it did not start.
 * One shared record: several parts of the window read the account at once, and only one of them asks.
 */
const RETRY_AFTER = 20_000, RETRY_MOST = 300_000;
/** The sign-in itself is over: trying again cannot help, the owner signs in. */
const SIGN_IN_ENDED = new Set(['account_sign_in_required', 'account_session_revoked', 'account_session_expired', 'account_session_replay', 'account_principal_binding_changed', 'account_registry_rollback', 'account_saved_binding_changed', 'account_local_verification_required', 'account_local_restore_review_required', 'account_local_link_required']);
/** No desktop app behind this window (a browser): there is no account to show here. */
const NO_DESKTOP = new Set(['account_desktop_required', 'account_local_desktop_required']);
let lastTry: {key: string; at: number; busy: boolean; code: string | null; tries: number} | null = null;
const needsReconnect = (s: Status) => !!s.configured && !!s.mapping && (!s.connected || s.view?.deviceStatus === 'approved' && s.active === false);
/** `visit` is the sign-in to Girru itself: a new one is tried at once, also after an ended session. */
const tryKey = (s: Status, visit = 0) => JSON.stringify([s.mapping, !!s.connected, visit]);
const visitOf = (client: SessionClient) => client.getSnapshot?.().epoch ?? 0;
/** Whether to ask again now (exported for tests). */
export function shouldReconnect(s: Status, last: typeof lastTry, now: number, visit = 0) {
  if (!needsReconnect(s)) return false;
  if (last?.key !== tryKey(s, visit)) return !last?.busy;
  return !last.busy && !SIGN_IN_ENDED.has(last.code ?? '') && now - last.at >= Math.min(RETRY_AFTER * 2 ** Math.max(0, last.tries - 1), RETRY_MOST);
}
async function reconnect(client: SessionClient, s: Status) {
  const key = tryKey(s, visitOf(client)), before = lastTry?.key === key ? lastTry : null;
  // While it tries again the last answer stays, so the page does not flicker between two messages.
  const mine: NonNullable<typeof lastTry> = lastTry = {key, at: Date.now(), busy: true, code: before?.code ?? null, tries: (before?.tries ?? 0) + 1};
  try { await call(client, root + '/resume', {}); mine.code = null; } catch (e) { mine.code = (e as Error).message || 'unknown'; } finally { mine.busy = false; mine.at = Date.now(); }
}
/** “Try again”: the next read asks at once instead of waiting for the pause. */
export function retryAccountNow() { if (lastTry && !lastTry.busy) lastTry = null; window.dispatchEvent(new Event(ACCOUNT_RETRY)); }
const ACCOUNT_RETRY = 'girru:account-retry';

export function useAccountStatus(client: SessionClient, enabled = true) {
  // undefined while reading; null when this window cannot reach the account (a browser, or no desktop app).
  const [status, setStatus] = useState<Status | null | undefined>(undefined);
  const readFor = useRef(client);
  useEffect(() => {
    if (readFor.current !== client) { readFor.current = client; setStatus(undefined); }
    if (!enabled) return;
    let live = true;
    const load = async () => {
      try {
        let s: Status = await call(client, root);
        if (s && !needsReconnect(s) && !lastTry?.busy) lastTry = null;
        if (s && shouldReconnect(s, lastTry, Date.now(), visitOf(client))) { await reconnect(client, s); s = await call(client, root); }
        const failed = s && !s.connected && lastTry?.key === tryKey(s, visitOf(client)) ? lastTry.code : null;
        if (live) setStatus(failed ? {...s, reconnect: SIGN_IN_ENDED.has(failed) ? 'ended' : 'failed'} : s);
      } catch (e) { /* One missed read keeps what was shown. */ if (live) setStatus(old => old ?? (NO_DESKTOP.has((e as Error).message) ? null : {reconnect: 'failed'})); }
    };
    void load();
    const t = setInterval(() => void load(), 3000), now = () => void load();
    window.addEventListener(ACCOUNT_RETRY, now);
    return () => { live = false; clearInterval(t); window.removeEventListener(ACCOUNT_RETRY, now); };
  }, [client, enabled]);
  return status;
}

/** Where this computer stands with its account: the one answer the Computers page is drawn from. */
export type AccountPlace = 'reading' | 'connecting' | 'unreachable' | 'signed-out' | 'alone' | 'pending' | 'starting' | 'ready';
export function accountPlace(status: Status | null | undefined, usable: boolean): AccountPlace {
  if (status?.connected && status.view?.deviceStatus === 'pending') return 'pending';
  if (usable) return 'ready';
  if (status === undefined) return 'reading';
  if (status?.reconnect === 'failed' && !status.connected) return 'unreachable';
  if (!status?.configured || !status.mapping) return 'alone';
  if (status.connected) return status.view?.deviceStatus === 'approved' ? 'starting' : 'alone';
  return status.reconnect === 'ended' ? 'signed-out' : status.reconnect === 'failed' ? 'unreachable' : 'connecting';
}

/** NC2: the number a new computer shows; the owner picks it on the computer that allows it. */
export function JoinNumber({n}: {n: number}) {
  return <div className="join-number" aria-label={tr('computer-join.number', { n: String(n) })}>{n}</div>;
}
/** NC2: the right number and two others; picking one answers. */
function NumberPick({choices, disabled, onPick}: {choices: number[]; disabled: boolean; onPick: (n: number) => void}) {
  return <span className="join-number-pick" role="group" aria-label={tr('computer-join.pickTheNumberItShows')}>{choices.map(n => <button key={n} type="button" disabled={disabled} onClick={() => onPick(n)}>{n}</button>)}</span>;
}

/** On a new computer (CP1b–CP1c): sign in, then wait for a Yes on another computer — or use the account's authenticator code. */
export function AddThisComputer({client, status, knownName}: {client: SessionClient; status: Status | null | undefined; /** This computer already has a name: it is kept, and not asked again. */ knownName?: string}) {
  const [name, setName] = useState(knownName ?? '');
  const [flow, setFlow] = useState<{flowId: string; clientNonce: string; ready?: boolean} | null>(null);
  const [verify, setVerify] = useState<{challenge: string; nonce: string} | null>(null);
  const [code, setCode] = useState('');
  const [useCode, setUseCode] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  // A Girru that was not closed properly kept this computer's keys locked; the owner unlocks them (the Mac asks to confirm).
  const unlock = locked ? <button type="button" className="link-button" disabled={busy} onClick={() => { setBusy(true); void call(client, '/api/computers/enrollment/recover-custody-lease', {confirmed: true}).then(() => { setLocked(false); setNotice(tr('computer-join.unlockedSignInAgain')); }).catch(() => { setLocked(false); setNotice(tr('computer-join.answerTheQuestionGirruShows')); }).finally(() => setBusy(false)); }}>{tr('computer-join.unlock')}</button> : null;
  const current = useRef(flow); current.current = flow;
  useEffect(() => { if (!flow || flow.ready) return; let live = true; const t = setInterval(() => { void call(client, root + '/flow/status', {flowId: flow.flowId, clientNonce: flow.clientNonce}).then(r => { if (!live) return; if (r.state === 'ready') { clearInterval(t); setFlow({...flow, ready: true}); void finish({...flow, ready: true}); } else if (r.state === 'failed') { clearInterval(t); setFlow(null); setLocked(r.reason === 'locked'); setNotice(r.reason === 'locked' ? tr('computer-join.girruWasNotClosedProperly') : tr('computer-join.signInDidNotFinish')); } }).catch(() => { clearInterval(t); setFlow(null); setNotice(tr('computer-join.theSignInTookToo')); }); }, 1500); return () => { live = false; clearInterval(t); }; }, [flow?.flowId]);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setNotice(''); try { await fn(); } catch (e) { setNotice(computerAccountWords((e as Error).message)); } finally { setBusy(false); } };
  // The name is optional: without one the computer registers with its own name (for example “Mohamed’s MacBook Pro”).
  const start = (kind: 'connect' | 'recover' = 'connect') => run(async () => { const bytes = crypto.getRandomValues(new Uint8Array(32)); const clientNonce = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); const r = await call(client, root + '/flow/start', {kind, clientNonce, ...(name.trim() ? {label: name.trim()} : {}), confirmed: true}); setFlow({flowId: r.flowId, clientNonce}); });
  const [firstAsk, setFirstAsk] = useState(false);
  // Google not linked to this Girru account yet: link it right here (Google in the browser, then the Girru password once).
  // Linking also signs this computer in to the Dpro account, so Computers connects by itself and never asks again;
  // when no account link appears within a few seconds, the usual sign-in continues on its own.
  const [linkedAt, setLinkedAt] = useState<number | null>(null);
  const link = useGoogleLink(client, () => setLinkedAt(Date.now()));
  const needsLink = status?.googleLinked === false && !linkedAt;
  useEffect(() => { if (!linkedAt || status?.mapping || flow) return; const t = setTimeout(() => { if (!current.current) void start(); }, 6000); return () => clearTimeout(t); }, [linkedAt, !!status?.mapping, !!flow]);
  async function finish(f = current.current, verification?: {challenge: string; nonce: string; code: string}) { if (!f) return; await run(async () => { const r = await call(client, root + '/flow/finish', {flowId: f.flowId, clientNonce: f.clientNonce, ...(verification ? {verification} : {})}); if (r.verificationRequired) { setVerify({challenge: r.challenge, nonce: r.nonce}); return; } setVerify(null); setFlow(null); }); }
  const join = () => run(async () => { await call(client, root + '/join-with-code', {code: code.trim(), confirmed: true}); setCode(''); });

  const waiting = status?.connected && status.view?.deviceStatus === 'pending';
  // CP7b/CP7c: a wait that ends without a Yes says why, in one sentence, with one way on.
  const waitStarted = useRef<number | null>(null);
  const [ended, setEnded] = useState<'refused' | 'late' | null>(null);
  useEffect(() => {
    if (waiting) { if (waitStarted.current === null) waitStarted.current = Date.now(); setEnded(null); return; }
    // Your other computer said Allow: this computer now brings your work from it (JoinBring).
    if (waitStarted.current !== null && status?.view?.deviceStatus === 'approved') { waitStarted.current = null; window.dispatchEvent(new Event(COMPUTER_JOINED_EVENT)); return; }
    if (waitStarted.current !== null && status !== undefined && status?.view?.deviceStatus !== 'approved') { setEnded(Date.now() - waitStarted.current >= 9 * 60_000 ? 'late' : 'refused'); waitStarted.current = null; }
  }, [waiting, status?.view?.deviceStatus]);
  if (ended && !flow) return <div className="computer-join" role="alert">
    <span className="computer-start-done is-warn"><UiIcon name={ended === 'late' ? 'clock' : 'close'} size={24}/></span>
    <h2>{ended === 'late' ? tr('computer-join.nobodyAddedThisComputerIn') : tr('computer-join.thisComputerWasNotAdded')}</h2>
    <p>{ended === 'late' ? tr('computer-join.theRequestEndedAfter10') : tr('computer-join.yourOtherComputerSaidNo')}</p>
    <div className="setup-actions"><button type="button" className="primary" onClick={() => { setEnded(null); void start(); }}>{ended === 'late' ? tr('computer-join.tryAgain') : tr('computer-join.startAgain')}</button></div>
  </div>;
  if (waiting) {
    const self = status?.pairing?.self;
    // No other computer of this account is on: it can never say Yes. Offer to start over with this one as the first.
    const othersOn = (status?.view?.devices ?? []).some(d => d.id !== status?.view?.deviceId && d.status === 'approved' && d.presence === 'online');
    if (flow || verify) return <div className="computer-join">
      <h2>{tr('computer-join.makeThisTheFirstComputer')}</h2>
      {verify ? <div className="computer-join-code"><label className="phone-field"><span>{tr('computer-join.codeFromYourAuthenticatorApp')}</span><input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))}/></label><button type="button" className="primary" disabled={busy || code.length !== 6} onClick={() => void finish(current.current, {...verify, code: code.trim()})}>{tr('computer-join.continue')}</button></div>
        : <p role="status" className="fine-print">{tr('computer-join.continueWithGoogleInYour')}</p>}
      {flow && <button type="button" className="link-button" onClick={() => { void call(client, root + '/flow/cancel', {flowId: flow.flowId, clientNonce: flow.clientNonce}).catch(() => {}); setFlow(null); setVerify(null); }}>{tr('computer-join.cancel')}</button>}
      {notice && <p role="status">{notice}</p>}{unlock}
    </div>;
    return <div className="computer-join">
      <SetupRoad at={1}/>
      <h2>{tr('computer-join.allowItOnYourOther')}</h2>
      <p>{self?.number ? <>{tr('computer-join.pickThisNumberOn')} {self.approver ? <b>{self.approver}</b> : tr('computer-join.yourOtherComputer')} {tr('computer-join.orYourPhone')}</> : tr('computer-join.openGirruOnYourOther')}</p>
      {self?.changed ? <p role="alert">{tr('computer-join.somethingChangedWhileYouWere')}</p> : self?.number ? <><JoinNumber n={self.number}/><p className="fine-print">{tr('computer-join.aNewNumberEachTime')}</p></> : <p role="status" className="computer-waiting"><UiIcon name="clock" size={15}/> {tr('computer-join.waitingForYourOtherComputer')}</p>}
      {notice && <p role="status">{notice}</p>}{unlock}
      <p className="section-label">{tr('computer-join.canTUseYourOther')}</p>
      <div className="computer-start-choices" role="group" aria-label={tr('computer-join.otherWays')}>
        <button type="button" className={`computer-start-choice${useCode ? ' is-on' : ''}`} aria-expanded={useCode} onClick={() => { setUseCode(v => !v); setFirstAsk(false); }}>
          <span className="computer-start-tile"><UiIcon name="key" size={16}/></span><span><b>{tr('computer-join.useMyAuthenticatorCode')}</b><small>{tr('computer-join.ifTwoStepSignIn')}</small></span>
        </button>
        {!othersOn && <button type="button" className={`computer-start-choice${firstAsk ? ' is-on' : ''}`} aria-expanded={firstAsk} onClick={() => { setFirstAsk(v => !v); setUseCode(false); }}>
          <span className="computer-start-tile"><UiIcon name="screen" size={16}/></span><span><b>{tr('computer-join.makeThisTheFirstComputer')}</b><small>{tr('computer-join.noneOfYourOtherComputers')}</small></span>
        </button>}
      </div>
      {useCode && <div className="computer-join-code"><label className="phone-field"><span>{tr('computer-join.codeFromYourAuthenticatorApp')}</span><input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))}/></label><button type="button" className="primary" disabled={busy || code.length !== 6} onClick={() => void join()}>{tr('computer-join.addThisComputer')}</button></div>}
      {firstAsk && <div className="computer-first-ask" role="alertdialog" aria-label={tr('computer-join.makeThisTheFirstComputer')}>
        <p>{tr('computer-join.yourOtherComputersLeaveYour')}</p>
        <div className="setup-actions"><button type="button" onClick={() => setFirstAsk(false)}>{tr('computer-join.cancel')}</button><button type="button" className="primary" disabled={busy} onClick={() => { setFirstAsk(false); void start('recover'); }}>{tr('computer-join.makeItTheFirst')}</button></div>
      </div>}
    </div>;
  }
  return <div className="computer-join">
    <SetupRoad at={1}/>
    <h2>{knownName ? tr('computer-join.signInAgain') : tr('computer-join.addThisComputerToYour')}</h2>
    <p>{knownName ? <>{trn('computer-join.signInWithGoogleTo', { b: <b>{knownName}</b> })}</> : tr('computer-join.signInWithTheSame')}</p>
    {/* Mohamed, 2026-11-11: never ask for a name here; the computer registers with its own name (renamed later in Computers). */}
    {needsLink ? <>
      {link.ready ? <><p>{tr('computer-join.googleConfirmedItIsYou')}</p><GoogleLinkConfirm link={link} label={tr('computer-join.addThisComputer')}/></>
        : <button type="button" className="primary google-button" disabled={link.busy || status?.desktopAvailable === false} onClick={() => void link.start()}><GoogleMark/>{link.busy ? tr('computer-join.waitingForGoogle') : tr('computer-join.continueWithGoogle')}</button>}
      {link.started && <button type="button" className="link-button" onClick={link.cancel}>{tr('computer-join.cancel')}</button>}
      {link.notice && !link.ready && <p role="status">{link.notice}</p>}
    </> : linkedAt && !status?.mapping && !flow ? <p role="status">{tr('computer-join.googleIsLinkedAddingThis')}</p>
    : verify ? <div className="computer-join-code"><label className="phone-field"><span>{tr('computer-join.codeFromYourAuthenticatorApp')}</span><input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))}/></label><button type="button" className="primary" disabled={busy || code.length !== 6} onClick={() => void finish(current.current, {...verify, code: code.trim()})}>{tr('computer-join.continue')}</button></div>
      : <button type="button" className="primary google-button" disabled={busy || !!flow || status === null || status?.desktopAvailable === false} onClick={() => void start()}><GoogleMark/>{flow ? tr('computer-join.waitingForGoogle') : tr('computer-join.continueWithGoogle')}</button>}
    {(status === null || status?.desktopAvailable === false) && <p role="status">{tr('computer-join.openTheGirruAppOn')}</p>}
    {flow && <button type="button" className="link-button" onClick={() => { void call(client, root + '/flow/cancel', {flowId: flow.flowId, clientNonce: flow.clientNonce}).catch(() => {}); setFlow(null); }}>{tr('computer-join.cancel')}</button>}
    {notice && <p role="status">{notice}</p>}{unlock}
    <p className="fine-print">{tr('computer-join.yourBrowserOpensForGoogle')}</p>
  </div>;
}

const clock = (at: number) => new Date(at).toLocaleTimeString(dateLocale(), {hour: '2-digit', minute: '2-digit'});

/** On a computer you already use (CP2a, NC2): allow a new computer by picking the number it shows; a wrong pick stops it. */
export function ComputerJoinRequests({client, status}: {client: SessionClient; status: Status | null | undefined}) {
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const reqs = status?.pairing?.requests ?? [], added = status?.pairing?.addedWithCode ?? [], stopped = status?.stoppedJoins ?? [], fromPhone = status?.pairing?.fromPhone ?? [];
  if (!reqs.length && !added.length && !stopped.length && !fromPhone.length) return null;
  const answer = async (r: {deviceId: string; publicKey?: string}, pick: number | null) => { const deviceId = r.deviceId; setBusy(deviceId); setNotice(''); try { await call(client, root + (pick !== null ? '/requests/approve' : '/requests/deny'), pick !== null ? {deviceId, number: pick, publicKey: r.publicKey, confirmed: true} : {deviceId, confirmed: true}); setNotice(pick !== null ? tr('computer-join.allowedItShowsInYour') : tr('computer-join.itWasStoppedNothingWas')); } catch (e) { setNotice(computerAccountWords((e as Error).message)); } finally { setBusy(''); } };
  const forget = async (a: {deviceId: string}) => { setNotice(''); try { await call(client, root + '/devices/revoke', {deviceId: a.deviceId, confirmed: true}); setNotice(tr('computer-join.itWasForgotten')); } catch (e) { setNotice(computerAccountWords((e as Error).message)); } };
  const keep = async (a: {deviceId: string; publicKey: string; checkCode: string}, pick: number) => { setNotice(''); try { await call(client, root + '/requests/keep', {deviceId: a.deviceId, publicKey: a.publicKey, number: pick, checkCode: a.checkCode, confirmed: true}); setNotice(tr('computer-join.keptItShowsInYour')); } catch (e) { setNotice(computerAccountWords((e as Error).message)); } };
  return <section aria-label={tr('computer-join.newComputers')} className="computer-join-requests">
    {reqs.map(r => <div key={r.deviceId} className="computer-task" role="group" aria-label={tr('computer-join.add', { label: String(r.label) })}>
      <UiIcon name={computerIcon(null, r.deviceId, r.osFamily)} size={16}/>
      <span className="computer-task-text"><b>{trn('computer-join.wantsToOpenYourWork', { label: r.label })}</b><small>{r.changed ? tr('computer-join.thisRequestChangedAfterYou') : r.elsewhere ? tr('computer-join.anotherOfYourComputersIs') : r.choices ? tr('computer-join.whichNumberDoesItShow') : tr('computer-join.gettingTheNumberReady')}</small>
        {!r.elsewhere && !r.changed && r.choices && <NumberPick choices={r.choices} disabled={busy === r.deviceId} onPick={n => void answer(r, n)}/>}</span>
      {!r.elsewhere && !r.changed && <span className="computer-task-actions"><button type="button" className="link-button" disabled={busy === r.deviceId} onClick={() => void answer(r, null)}>{tr('computer-join.noneOfTheseItS')}</button></span>}
    </div>)}
    {(status?.pairing?.twoFactorFailuresToday ?? 0) >= 5 && <p role="alert" className="fine-print"><UiIcon name="alert" size={13}/> {trn('computer-join.someoneTriedWrongAuthenticatorCodes', { twoFactorFailuresToday: status?.pairing?.twoFactorFailuresToday })}</p>}
    {added.slice(0, 3).map(a => <div key={a.deviceId} className="computer-task" role="group" aria-label={tr('computer-join.joinedYourAccount', { label: String(a.label) })}><UiIcon name="alert" size={16}/><span className="computer-task-text"><b>{trn('computer-join.joinedYourAccount2', { label: a.label })}</b><small>{trn('computer-join.didYouJustSignIn', { label: a.label })}</small><code className="computer-check-code">{a.checkCode.slice(0, 4)} {a.checkCode.slice(4, 8)} {a.checkCode.slice(8, 12)}</code><NumberPick choices={a.choices} disabled={false} onPick={n => void keep(a, n)}/></span><span className="computer-task-actions"><button type="button" className="link-button" onClick={() => void forget(a)}>{tr('computer-join.noneOfTheseRemoveIt')}</button></span></div>)}
    {stopped.map(x => <div key={x.deviceId + x.at} className="computer-task is-stopped" role="alert"><UiIcon name="shield" size={16}/><span className="computer-task-text"><b>{trn('computer-join.wasStopped', { label: x.label })}</b><small>{tr('computer-join.theNumberDidNotMatch')}</small></span></div>)}
    {fromPhone.slice(0, 3).map(a => <div key={a.deviceId + a.at} className={`computer-task computer-phone-answer${a.allowed ? '' : ' is-removed'}`} role="status"><UiIcon name={a.allowed ? 'check' : 'alert'} size={16}/><span className="computer-task-text"><span>{a.allowed ? <>{trn('computer-join.wasAllowedFrom', { label: a.label, b: <b>{a.phone}</b>, clock: clock(a.at) })}</> : <>{trn('computer-join.wasRemovedFromNotMe', { label: a.label, b: <b>{a.phone}</b>, clock: clock(a.at) })}</>}</span></span>{a.allowed && <span className="computer-task-actions"><button type="button" className="link-button" onClick={() => void forget(a)}>{tr('computer-join.remove')}</button></span>}</div>)}
    {notice && <p role="status" className="fine-print">{notice}</p>}
  </section>;
}

/** A short notice anywhere in the window when a new computer asks to join. */
export function ComputerJoinNotice({client, enabled, onOpen, sameSetupOnly = false}: {client: SessionClient; enabled: boolean; onOpen: () => void; /** NOTIFY-01: the join request itself shows as a side card; only the same-setup request stays here. */ sameSetupOnly?: boolean}) {
  const status = useAccountStatus(client, enabled);
  const [hidden, setHidden] = useState('');
  useShareByDefault(client, status);
  const [continuity] = useContinuity(client, status);
  const r = sameSetupOnly ? undefined : status?.pairing?.requests?.find(x => !x.elsewhere);
  const same = continuity.find(x => x.state === 'pending');
  if ((!r || hidden === r.deviceId) && same && hidden !== same.id) return <div className="computer-join-notice" role="status"><UiIcon name="copy" size={16}/><span><b>{same.label ?? tr('computer-join.yourNewComputer')} {tr('computer-join.wantsToStartTheSame')}</b><small>{tr('computer-join.yourAgentsRulesAndProjects')}</small></span><button type="button" className="primary" onClick={() => { setHidden(same.id); onOpen(); }}>{tr('computer-join.review')}</button><button type="button" className="tool" aria-label={tr('computer-join.later')} title={tr('computer-join.later')} onClick={() => setHidden(same.id)}><UiIcon name="close" size={13}/></button></div>;
  if (!r || hidden === r.deviceId) return null;
  return <div className="computer-join-notice" role="status"><UiIcon name={computerIcon(null, r.deviceId, r.osFamily)} size={16}/><span><b>{trn('computer-join.newComputer', { label: r.label })}</b><small>{tr('computer-join.wantsToJoinYourAccount')}</small></span><button type="button" className="primary" onClick={() => { setHidden(r.deviceId); onOpen(); }}>{tr('computer-join.review')}</button><button type="button" className="tool" aria-label={tr('computer-join.later')} title={tr('computer-join.later')} onClick={() => setHidden(r.deviceId)}><UiIcon name="close" size={13}/></button></div>;
}

/** Settings › Computers › Account and safety: the Dpro account's own two-step sign-in (D11). */
export function AccountTwoFactor({client}: {client: SessionClient}) {
  const [state, setState] = useState<{enabled: boolean; available: boolean} | null>(null);
  const [setup, setSetup] = useState<{secret: string; uri: string} | null>(null);
  const [off, setOff] = useState(false);
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');
  const load = async () => { try { setState(await call(client, root + '/twofactor', {action: 'status'})); } catch { setState(null); } };
  useEffect(() => { void load(); }, [client]);
  if (!state) return null;
  const act = async (body: unknown, done: string) => { setNotice(''); try { await call(client, root + '/twofactor', body); setNotice(done); setSetup(null); setOff(false); setCode(''); await load(); } catch (e) { setNotice(computerAccountWords((e as Error).message)); } };
  return <section className="cp-list-row computer-twofactor" aria-label={tr('computer-join.twoStepSignInFor')}>
    <span className="cp-tile" style={{'--tint': '#8FD6B0'} as React.CSSProperties}><UiIcon name="lock" size={16}/></span>
    <span className="cp-choice-text"><span>{tr('computer-join.twoStepSignIn')}</span><small>{!state.available ? tr('computer-join.notAvailableOnThisDpro') : state.enabled ? tr('computer-join.onANewComputerCan') : tr('computer-join.offTurnItOnTo')}</small>{notice && <small role="status">{notice}</small>}</span>
    {state.available && (state.enabled ? <button type="button" className="cp-soft" onClick={() => setOff(true)}>{tr('computer-join.turnOff')}</button> : <button type="button" className="cp-soft" onClick={() => void call(client, root + '/twofactor', {action: 'setup'}).then(setSetup).catch(e => setNotice(computerAccountWords((e as Error).message)))}>{tr('computer-join.turnOn')}</button>)}
    {setup && <Sheet title={tr('computer-join.turnOnTwoStepSign')} onClose={() => setSetup(null)}>
      <p>{tr('computer-join.scanThisWithYourAuthenticator')}</p>
      <QrImage text={setup.uri}/>
      <p className="fine-print">{trn('computer-join.canTScanTypeThis', { secret: setup.secret })}</p>
      <label className="phone-field"><span>{tr('computer-join.code')}</span><input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))}/></label>
      <button type="button" className="primary" disabled={code.length !== 6} onClick={() => void act({action: 'enable', code}, tr('computer-join.twoStepSignInIsOn'))}>{tr('computer-join.turnOn2')}</button>
      {notice && <p role="status">{notice}</p>}
    </Sheet>}
    {off && <Sheet title={tr('computer-join.turnOffTwoStepSign')} onClose={() => setOff(false)}>
      <p>{tr('computer-join.newComputersWillThenJoin')}</p>
      <label className="phone-field"><span>{tr('computer-join.codeFromYourAuthenticatorApp')}</span><input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))}/></label>
      <button type="button" className="danger" disabled={code.length !== 6} onClick={() => void act({action: 'disable', code, confirmed: true}, tr('computer-join.twoStepSignInIsOff'))}>{tr('computer-join.turnOff2')}</button>
      {notice && <p role="status">{notice}</p>}
    </Sheet>}
  </section>;
}

/** Settings › Computers › My computers: this computer's code, for checking it from another computer. */
export function ThisComputerCheck({client}: {client: SessionClient}) {
  const status = useAccountStatus(client);
  const c = status?.pairing?.thisComputerCheck, n = status?.pairing?.thisComputerNumber;
  if (!c) return null;
  return <p className="fine-print">{n ? <>{trn('computer-join.thisComputerSNumber', { b: <b className="join-number-inline">{n}</b> })} </> : null}check code: <code className="computer-check-code">{c.slice(0, 4)} {c.slice(4, 8)} {c.slice(8, 12)}</code></p>;
}

const spaced = (code: string) => code.replace(/(.{4})(?=.)/g, '$1 ');
/** CP16 A: compare one code on both computers; "Same code" here trusts the other computer (it does the same there). */
export function TrustCompare({client, item, intro, onTrusted, extra}: {client: SessionClient; item: {deviceId: string; label: string; code: string}; intro: React.ReactNode; onTrusted?: () => void; extra?: React.ReactNode}) {
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState(''), [differs, setDiffers] = useState(false);
  const same = async () => { setBusy(true); setNotice(''); try { await call(client, root + '/devices/trust', {deviceId: item.deviceId, comparisonCode: item.code, confirmed: true}); setNotice(tr('computer-join.trusted')); onTrusted?.(); } catch (e) { setNotice(computerAccountWords((e as Error).message)); } finally { setBusy(false); } };
  return <div className="computer-trust" role="group" aria-label={tr('computer-join.compareTheCodeWith', { label: String(item.label) })}>
    <span>{intro}</span>
    <span className="computer-trust-code" aria-label={tr('computer-join.code2', { join: String(item.code.split('').join(' ')) })}>{spaced(item.code)}</span>
    {differs ? <p role="alert" className="cp-warn">{tr('computer-join.theCodesDifferDoNot')}{extra ? ' ' : ''}</p> : null}
    <span className="computer-trust-actions"><button type="button" className="primary" disabled={busy || differs} onClick={() => void same()}>{tr('computer-join.sameCode')}</button><button type="button" disabled={busy || differs} onClick={() => setDiffers(true)}>{tr('computer-join.differentCode')}</button>{extra}</span>
    {notice && <p role="status" className="fine-print">{notice}</p>}
  </div>;
}
