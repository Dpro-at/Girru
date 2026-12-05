import {LegalConsent} from './LegalConsent';
import { generatePassword, passwordStrength } from './password-tools.js';
import {UiIcon} from './ui-icons';
import { GoogleMark } from './GoogleMark';
import { PublicShell } from './PublicShell';
import { SignedInShell } from './SignedInShell';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { SessionClient } from './session';
import { createLoginMock } from './session-mock';

import { retryAfterSeconds } from './retry-after.js';
import { useI18n, type Translate } from './i18n';
import { devQuickLoginAccounts } from './dev-quick-login';
import { localSessionKeep } from './local-session-keep';
import { setupCodeFromFragment, SETUP_CODE } from './owner-setup-contract.js';
import type { OwnerSetupCode } from './owner-setup-contract.js';
import { isDeveloperBuild } from './developer-build';
import { DproMark } from './DproMark';
import { readSetupEntry, writeSetupEntry } from './ComputerStart';

const notices = {
  recovered: 'signin.noticeRecovered',
  published_password: 'signin.noticePublishedPassword',
  account_inactive: 'signin.noticeAccountInactive',
  rate_limited: 'signin.noticeRateLimited',
  origin_not_allowed: 'signin.noticeOriginNotAllowed',
  host_not_allowed: 'signin.noticeHostNotAllowed',
  invalid: 'signin.noticeInvalid', denied: 'signin.noticeDenied', limited: 'signin.noticeLimited',
  'google-not-linked': 'signin.noticeGoogleNotLinked',
  unavailable: 'signin.noticeUnavailable', expired: 'signin.noticeExpired',
  'logout-confirmed': 'signin.noticeLogoutConfirmed', 'logout-unknown': 'signin.noticeLogoutUnknown',
};
/** " Try again in N s. …" after a notice when the server said how long to wait. */
function retryAfterNotice(t: Translate, value: unknown): string {
  const seconds = retryAfterSeconds(value);
  return seconds === undefined ? '' : t('signin.retryAfter', { seconds });
}
export function AuthBoundary({ client: supplied, children, initialPage }: { client?: SessionClient; children: ReactNode; initialPage?: 'home' | 'account' }) {
  const fallback = useMemo(() => supplied ? undefined : new SessionClient({ mock: createLoginMock() }), [supplied]);
  const client = supplied ?? fallback!;
  const state = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
  // INSTALLER-07: a local setup link carries the one-time code in the
  // fragment. Read it once, keep it in memory only, drop it from the address bar.
  const [setupCode] = useState(readSetupLink);
  useEffect(() => () => client.cancel(), [client]);
  // A build for real data (live transport only, no practice mode) opens the
  // real sign-in at once: no fictional workspace in between.
  const liveOnly = client.canUse('live') && !client.canUse('mock');
  const resumedClient = useRef<SessionClient|null>(null);
  useEffect(() => {
    if (!liveOnly) return;
    const s = client.getSnapshot();
    if (s.mode === 'fixture') client.selectMode('live');
    if (client.getSnapshot().phase !== 'signed-out' || client.getSnapshot().setup) return;
    // Restore through the local bridge; the backend still validates the session.
    const keep = localSessionKeep(typeof window !== 'undefined' ? window.location.hostname : '', typeof window !== 'undefined' ? window.location.origin : undefined);
    if (keep && resumedClient.current !== client) { resumedClient.current = client; void client.resume(keep).then(ok => { if (!ok && client.getSnapshot().phase === 'signed-out') void client.discoverSetup(); }); }
    else void client.discoverSetup();
  }, [client, liveOnly, state.mode, state.epoch]);
  // Signed in: the workspace's own status bar carries the mode and the way out.
  const signedIn = state.mode !== 'fixture' && state.phase === 'authenticated';
  return <div className={`auth-boundary${signedIn ? ' signed-in' : ''}`}>
    {!signedIn && isDeveloperBuild(client) && <section className="auth-controls" aria-label="Session mode" lang="en" dir="ltr">
      <strong>{state.mode === 'fixture' ? 'Fixture workspace — fictional data' : state.mode === 'mock' ? 'Offline login mock — fictional identity, no network' : 'Live session — explicitly enabled deployment'}</strong>
      {state.mode === 'fixture' ? <>
        {client.canUse('mock') && <button onClick={() => client.selectMode('mock')}>Open offline login mock</button>}
        {client.canUse('live') && <button onClick={() => client.selectMode('live')}>Use live sign-in</button>}
      </> : <button disabled={state.phase === 'signing-out'||state.phase==='recovery-codes'} onClick={() => client.selectMode('fixture')}>Return to fixture (local session cleared)</button>}
      <span>Authentication copy: English draft.</span>
    </section>}
    {state.mode === 'fixture' ? (liveOnly ? null : children) : <SessionWorkspace key={`${state.mode}:${state.epoch}`} client={client} setupCode={setupCode} initialPage={initialPage}/>}
  </div>;
}
/**
 * A notice while signed in: a quiet note at the bottom, never over the toolbar.
 * "Too many requests" counts down and goes away by itself; the others stay until closed.
 */
function WorkspaceNotice({ notice, seconds }: { notice: keyof typeof notices; seconds?: number }) {
  const { t } = useI18n();
  const limited = notice === 'rate_limited' || notice === 'limited';
  const [left, setLeft] = useState(limited ? seconds ?? 30 : 0), [closed, setClosed] = useState(false);
  useEffect(() => { if (!limited || left <= 0) return; const t = setTimeout(() => setLeft(n => n - 1), 1000); return () => clearTimeout(t); }, [limited, left]);
  if (closed || (limited && left <= 0)) return null;
  return <p className="page-notice workspace-notice" role="status">
    <span>{limited ? t('signin.tooManyRequests', { seconds: left }) : <>{t(notices[notice])}{retryAfterNotice(t, seconds)}</>}</span>
    <button type="button" className="tool" aria-label={t('signin.closeNotice')} title={t('signin.close')} onClick={() => setClosed(true)}><UiIcon name="close" size={12}/></button>
  </p>;
}
/** SIGNIN-01: the Girru window opened in an ordinary web browser on this computer (no app bridge): sign-in stays in the app. */
function plainLocalBrowser(): boolean {
  if (typeof window === 'undefined' || window.dproApp) return false;
  return /^(127\.0\.0\.1|localhost|\[::1\])$/.test(window.location.hostname);
}
function SessionWorkspace({ client, setupCode }: { client: SessionClient; setupCode: string | null; initialPage?: 'home' | 'account' }) {
  const { t } = useI18n();
  const state = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
  const [ownerNotice, setOwnerNotice] = useState<keyof typeof ownerSetupNotices | null>(null);
  const [viaGoogle, setViaGoogle] = useState(false);
  const [mode, setMode] = useState<SetupMode>(() => readSetupEntry() === 'signin' ? 'join' : readSetupEntry() === 'recover' ? 'recover' : 'choose');
  useEffect(() => { if (state.phase !== 'signing-in') setViaGoogle(false); }, [state.phase]);
  useEffect(() => {
    if (state.setup === 'required') void window.dproApp?.setSetupWindow?.(true).catch(() => {});
  }, [state.setup, state.phase]);
  // Signed in: the full workspace (sidebar, chat, agents, memory, account).
  if (state.phase === 'authenticated' && state.user) return <SignedInShell client={client} notice={state.notice ? <WorkspaceNotice key={`${state.notice}:${state.retryAfterSeconds ?? ''}`} notice={state.notice} seconds={state.retryAfterSeconds}/> : null}/>;
  if (state.phase === 'recovery-codes') return <PublicShell blocking><RecoveryCodes client={client}/></PublicShell>;
  const creating = state.setup === 'required';
  const google = (setup?: Parameters<SessionClient['loginGoogle']>[0]) => { setViaGoogle(true); void client.loginGoogle(setup); };
  const notice = state.notice ? <p className="setup-note sign-in-notice" role="status"><UiIcon name="info" size={14}/><span>{t(notices[state.notice])}{retryAfterNotice(t, state.retryAfterSeconds)}</span></p> : null;
  const body = liveOnlyBrowserBlocked(client)
    ? <section className="setup-pane sign-in-pane" aria-label={t('signin.openGirruLabel')}><span className="public-mark" aria-hidden="true"><DproMark/></span><h2>{t('signin.openGirruTitle')}</h2><p>{t('signin.openGirruBody')}</p></section>
    : state.legalConsent ? null
    : (state.phase === 'verifying' || state.phase === 'signing-in') && state.verification ? <VerificationForm client={client} method={state.verification.method} google={state.verification.provider === 'google'} busy={state.phase === 'signing-in'}/>
    : state.phase === 'signing-out' ? <section className="setup-pane sign-in-pane" aria-label={t('signin.signingOutLabel')}><h2>{t('signin.signingOutTitle')}</h2><p role="status">{t('signin.signingOutBody')}</p><div className="setup-actions"><button type="button" onClick={() => client.cancel()}>{t('signin.clearHereOnly')}</button></div></section>
    : state.googleAccountConfirmation ? <section className="setup-pane sign-in-pane" aria-label={t('signin.confirmCreateLabel')}>
        <span className="public-mark" aria-hidden="true"><DproMark/></span>
        <h2>{t('signin.confirmCreateTitle')}</h2>
        <p>{t('signin.confirmCreateBody')}</p>
        <div className="setup-actions"><button type="button" onClick={() => client.cancel()}>{t('signin.cancel')}</button><button type="button" className="primary" onClick={() => void client.confirmGoogleAccountCreation()}>{t('signin.createAccount')}</button></div>
      </section>
    : state.phase === 'signing-in' && (viaGoogle || creating) ? <section className="setup-pane sign-in-pane sign-in-wait" aria-label={t('signin.browserWaitLabel')} onKeyDown={e => { if (e.key === 'Escape') client.cancel(); }}>
        <span className="sign-in-spinner" aria-hidden="true"/>
        <h2>{t('signin.browserWaitTitle')}</h2>
        <p role="status">{t('signin.browserWaitBody')}</p>
        <div className="setup-actions"><button type="button" onClick={() => client.cancel()}>{t('signin.cancel')}</button></div>
      </section>
    : state.phase === 'signed-out' && state.setup !== 'login' && state.setup !== 'required' ? <section className="setup-pane sign-in-pane" aria-label={t('signin.readyLabel')}>
        <span className="public-mark" aria-hidden="true"><DproMark/></span>
        <h2>{state.setup === 'unavailable' ? t('signin.notAnsweringTitle') : t('signin.readyTitle')}</h2>
        {state.setup === 'unavailable' ? <><p role="status">{t('signin.notAnsweringBody')}</p><div className="setup-actions"><button type="button" className="primary" onClick={() => void client.discoverSetup()}><UiIcon name="refresh" size={14}/>{t('signin.tryAgain')}</button></div></>
          : <p role="status">{state.setup === 'checking' ? t('signin.starting') : t('signin.checkingComputer')}</p>}
        {state.setup !== 'unavailable' && state.setup !== 'checking' && <div className="setup-actions"><button type="button" className="primary" onClick={() => void client.discoverSetup()}>{t('signin.continue')}</button></div>}
      </section>
    : creating ? <AccountStep client={client} setupCode={setupCode} mode={mode} setMode={setMode} notice={ownerNotice} onNotice={setOwnerNotice} onGoogle={google}/>
    : <SignInStep client={client} onGoogle={() => google()}/>;
  return <PublicShell steps={creating && !liveOnlyBrowserBlocked(client)} road={mode === 'join'}>
    {notice}
    {state.legalConsent ? <div className="sign-in-sheet" role="presentation"><LegalConsent state={state.legalConsent} onAgree={() => { void client.acceptLegalConsent().then(r => { if (r && !r.ok) setOwnerNotice(r.code); }); }} onCancel={() => client.cancelLegalConsent()} onRetry={() => client.retryLegalConsent()}/></div> : null}
    {body}
  </PublicShell>;
}
/** True when a live-only build is opened in a plain browser on this computer (decision D-ONE-SIGNIN). */
function liveOnlyBrowserBlocked(client: SessionClient): boolean {
  return !isDeveloperBuild(client) && client.getSnapshot().mode === 'live' && plainLocalBrowser();
}
function useGoogleAvailable(client: SessionClient) {
  const [google, setGoogle] = useState<boolean | null>(null);
  useEffect(() => { let live = true; void client.googleAvailable().then(v => { if (live) setGoogle(v); }); return () => { live = false; }; }, [client]);
  return google;
}
function PasswordField({ id, value, onChange, disabled, create }: { id: string; value: string; onChange: (v: string) => void; disabled: boolean; create?: boolean }) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  return <div className="owner-password-input">
    <input id={id} type={visible ? 'text' : 'password'} name={create ? 'new-password' : 'password'} required minLength={create ? 12 : undefined} maxLength={4096} autoComplete={create ? 'new-password' : 'current-password'} value={value} onChange={e => onChange(e.target.value)} disabled={disabled}/>
    <button type="button" className="owner-password-action" disabled={disabled} aria-label={visible ? t('signin.hidePassword') : t('signin.showPassword')} title={visible ? t('signin.hidePassword') : t('signin.showPassword')} aria-pressed={visible} onClick={() => setVisible(!visible)}><UiIcon name={visible ? 'eye-off' : 'eye'} size={16}/></button>
    {create && <button type="button" className="owner-password-action" disabled={disabled} aria-label={t('signin.suggestPassword')} title={t('signin.suggestPassword')} onClick={() => { onChange(generatePassword()); setVisible(true); }}><UiIcon name="key" size={16}/></button>}
  </div>;
}
/**
 * SIGNIN-01 board SI1: the Account step of "Set up Girru". A new owner: Continue with Google, or name, email and
 * password. The Terms are shown only for a new Girru account: first for email, after Google for a new Google email. "Sign in" at the bottom joins a Girru account from another computer.
 * Who Girru is for and what the company does are asked in the next setup step, for both ways.
 */
/** NC1: the first screen asks “new or already use Girru”; someone who already uses it never sees Create account. */
type SetupMode = 'choose' | 'create' | 'join' | 'recover';
function AccountStep({ client, setupCode, mode, setMode, notice, onNotice, onGoogle }: { client: SessionClient; setupCode: string | null; mode: SetupMode; setMode: (m: SetupMode) => void; notice: keyof typeof ownerSetupNotices | null; onNotice: (n: keyof typeof ownerSetupNotices | null) => void; onGoogle: (setup: Parameters<SessionClient['loginGoogle']>[0]) => void }) {
  const state = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
  const { t, tn } = useI18n();
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const google = useGoogleAvailable(client);
  const strength = passwordStrength(password);
  // A Girru on a server or in Docker, opened through File › Connect…, has no setup link in the window:
  // the owner pastes the private link (or its code) printed on that computer (board FR2b). Kept in memory only.
  const [pasted, setPasted] = useState('');
  const pastedCode = setupCodeFromFragment(pasted.trim().replace(/^[^#]*(?=#setup=)/, '')) ?? (SETUP_CODE.test(pasted.trim()) ? pasted.trim() : null);
  const code = setupCode ?? pastedCode ?? '';
  const busy = state.phase === 'signing-in' || state.legalConsent?.status === 'loading';
  if (!SETUP_CODE.test(code)) return <section className="setup-pane sign-in-pane owner-setup" aria-label={t('signin.createTitle')}><h2>{t('signin.createTitle')}</h2>
    {typeof window !== 'undefined' && window.dproApp
      ? <><p>{tn('signin.remoteSetupBody', { command: <code>girru setup</code> })}</p>
        <label htmlFor="setup-code">{t('signin.setupCodeLabel')}</label><input id="setup-code" autoComplete="off" spellCheck={false} value={pasted} onChange={e => setPasted(e.target.value)}/>
        {pasted.trim() && !pastedCode && <p className="owner-field-error" role="alert">{t('signin.setupCodeInvalid')}</p>}</>
      : <p role="status">{t('signin.openHereToCreate')}</p>}
  </section>;
  const fieldError = (n: keyof typeof ownerSetupNotices) => notice === n ? <p className="owner-field-error" role="alert">{t(ownerSetupNotices[n])}</p> : null;
  if (mode === 'choose') return <section className="setup-pane sign-in-pane" aria-label={t('signin.welcomeTitle')}>
    <h2>{t('signin.welcomeTitle')}</h2>
    <p>{t('signin.welcomeBody')}</p>
    <div className="computer-start-choices" role="group" aria-label={t('signin.welcomeTitle')}>
      <button type="button" className="computer-start-choice" onClick={() => { writeSetupEntry(null); setMode('create'); }}><span className="computer-start-tile"><UiIcon name="plus" size={16}/></span><span><b>{t('signin.chooseNew')}</b><small>{t('signin.chooseNewBody')}</small></span></button>
      <button type="button" className="computer-start-choice" onClick={() => setMode('join')}><span className="computer-start-tile"><UiIcon name="laptop" size={16}/></span><span><b>{t('signin.chooseAlready')}</b><small>{t('signin.chooseAlreadyBody')}</small></span></button>
    </div>
  </section>;
  if (mode === 'join') return <section className="setup-pane sign-in-pane" aria-label={t('signin.openWorkTitle')}>
    <h2>{t('signin.openWorkTitle')}</h2>
    <p>{t('signin.openWorkBody')}</p>
    {google === false ? <p className="setup-note" role="status"><UiIcon name="info" size={14}/><span>{t('signin.joinNeedsGoogle')}</span></p>
      : <button type="button" className="primary google-button" disabled={busy || google !== true} onClick={() => { writeSetupEntry('signin'); onGoogle({ setupToken: code, unifiedWelcome: true }); }}><GoogleMark/>{t('signin.continueWithGoogle')}</button>}
    <p className="sign-in-or" aria-hidden="true"><span>{t('signin.noGirruAccount')}</span></p>
    <button type="button" disabled={busy} onClick={() => { writeSetupEntry('recover'); setMode('recover'); }}><UiIcon name="key" size={15}/>{t('signin.useRecoveryKey')}</button>
    <p className="fine-print">{t('signin.recoveryKeyHint')}</p>
    <p className="sign-in-switch"><button type="button" className="link-button" onClick={() => { writeSetupEntry(null); setMode('choose'); }}>{t('signin.back')}</button></p>
  </section>;
  const recover = mode === 'recover';
  return <form className="setup-pane sign-in-pane owner-setup" aria-label={t('signin.createTitle')} method="post" onSubmit={e => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) { onNotice('missing_fields'); return; }
    if (password.length < 12) { onNotice('weak_password'); return; }
    onNotice(null); writeSetupEntry(recover ? 'recover' : null);
    void client.createOwnerAfterTerms({ name: name.trim(), email: email.trim(), password, setupToken: code.trim() });
  }}>
    <h2>{t(recover ? 'signin.recoverWorkTitle' : 'signin.createTitle')}</h2>
    <p>{t(recover ? 'signin.recoverWorkBody' : 'signin.createBody')}</p>
    {notice && !['invalid_email', 'weak_password', 'missing_fields'].includes(notice) && <p className="setup-note" role="alert"><UiIcon name="alert" size={14}/><span>{t(ownerSetupNotices[notice])}</span></p>}
    {google !== false && !recover && <><button type="button" className="google-button" disabled={busy || google !== true} onClick={() => { writeSetupEntry(null); onGoogle({ setupToken: code, unifiedWelcome: true, ...(name.trim() ? { name: name.trim() } : {}) }); }}><GoogleMark/>{t('signin.continueWithGoogle')}</button>
      <p className="sign-in-or" aria-hidden="true"><span>{t('signin.orWithEmail')}</span></p></>}
    <label htmlFor="owner-name">{t('signin.yourName')}</label><input id="owner-name" required maxLength={100} autoComplete="name" value={name} onChange={e => setName(e.target.value)} disabled={busy}/>
    <label htmlFor="owner-email">{t('signin.email')} <span className="owner-field-hint">{t('signin.emailHint')}</span></label><input id="owner-email" type="email" name="username" required maxLength={320} autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} disabled={busy}/>
    {fieldError('invalid_email')}
    <label htmlFor="owner-password">{t('signin.password')} <span className="owner-field-hint">{t('signin.passwordHint')}</span></label>
    <PasswordField id="owner-password" value={password} onChange={setPassword} disabled={busy} create/>
    <div className="owner-strength" aria-label={t('signin.passwordStrength', { label: t(STRENGTH[strength.value]) })}><span data-strength={strength.value}/><b>{password ? t(STRENGTH[strength.value]) : ''}</b></div>
    {fieldError('weak_password')}{fieldError('missing_fields')}
    <div className="setup-actions">
      <p className="sign-in-switch"><button type="button" className="link-button" onClick={() => { writeSetupEntry(null); setMode(recover ? 'join' : 'choose'); }}>{t('signin.back')}</button></p>
      <button className="primary" disabled={busy}>{busy ? t('signin.pleaseWait') : t('signin.continue')}</button>
    </div>
  </form>;
}
/** SIGNIN-01 board SI2: an account exists here (also after a reinstall). Google or email and password; no second owner. */
function SignInStep({ client, onGoogle }: { client: SessionClient; onGoogle: () => void }) {
  const state = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
  const { t } = useI18n();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [owner, setOwner] = useState<string | null>(null);
  const google = useGoogleAvailable(client);
  useEffect(() => { let live = true; void window.dproApp?.workspaceOwner?.().then(v => { if (live && v && typeof v.name === 'string' && v.name.trim()) setOwner(v.name.trim().slice(0, 100)); }).catch(() => {}); return () => { live = false; }; }, []);
  const busy = state.phase === 'signing-in';
  const googleButton = google === true ? <button type="button" className="google-button" disabled={busy} onClick={() => { onGoogle(); }}><GoogleMark/>{t('signin.continueWithGoogle')}</button> : null;
  return <form className="setup-pane sign-in-pane owner-setup" aria-label={t('signin.signInTitle')} method="post" onSubmit={e => {
    e.preventDefault(); const submitted = password; setPassword(''); void client.login(email, submitted);
  }}>
    <span className="public-mark" aria-hidden="true"><DproMark/></span>
    {/* The owner's name greets them; it is not a card, since there is nothing to choose. */}
    {owner ? <><h2>{t('signin.welcomeBack', { name: owner })}</h2><p className="sign-in-lead">{t('signin.signInHere')}</p></> : <h2>{t('signin.signInTitle')}</h2>}
    {state.mode === 'mock' && <p>{t('signin.mockCredentials')}</p>}
    {googleButton && <>{googleButton}<p className="sign-in-or" aria-hidden="true"><span>{t('signin.orWithEmail')}</span></p></>}
    <label htmlFor="auth-email">{t('signin.email')}</label><input id="auth-email" type="email" name={state.mode === 'live' ? 'username' : undefined} autoComplete={state.mode === 'live' ? 'username' : 'off'} required value={email} onChange={e => setEmail(e.target.value)} disabled={busy}/>
    <label htmlFor="auth-password">{t('signin.password')}</label>
    <PasswordField id="auth-password" value={password} onChange={setPassword} disabled={busy}/>
    {state.mode === 'live' && <DevQuickLogin disabled={busy} onFill={(a) => { setEmail(a.email); setPassword(a.password); }}/>}
    <div className="setup-actions">
      <p className="sign-in-switch">{t('signin.noAccount')}</p>
      {busy ? <button type="button" onClick={() => client.cancel()}>{t('signin.cancel')}</button> : null}
      <button className="primary" disabled={busy}>{busy ? t('signin.signingIn') : t('signin.signInTitle')}</button>
    </div>
  </form>;
}
function RecoveryCodes({client}:{client:SessionClient}){
 const { t } = useI18n();
 const [saved,setSaved]=useState(false),[discard,setDiscard]=useState(false);
 const codes=client.recoveryCodes();
 return <section className="setup-pane sign-in-pane recovery-codes" aria-label={t('signin.recoveryLabel')}>
  <h2><UiIcon name="key" size={18}/>{t('signin.recoveryTitle')}</h2><p>{t('signin.recoveryBody')}</p>
  <ul aria-label={t('signin.recoveryCodes')} dir="ltr">{codes.map(code=><li key={code}><code>{code}</code></li>)}</ul>
  <label className="recovery-saved"><input type="checkbox" checked={saved} onChange={event=>setSaved(event.target.checked)}/>{t('signin.recoverySaved')}</label>
  {!discard?<div className="setup-actions"><button type="button" onClick={()=>setDiscard(true)}>{t('signin.discardCodes')}</button><button className="primary" disabled={!saved} onClick={()=>client.finishRecoveryCodes()}>{t('signin.continueToSignIn')}</button></div>
   :<div role="alert" className="setup-note"><UiIcon name="alert" size={14}/><span>{t('signin.discardConfirm')}</span><div className="setup-actions"><button type="button" onClick={()=>setDiscard(false)}>{t('signin.keepSaving')}</button><button className="primary" onClick={()=>client.finishRecoveryCodes()}>{t('signin.discardAndSignIn')}</button></div></div>}
 </section>;
}
function VerificationForm({client,method,busy,google=false}:{client:SessionClient;method:'totp'|'recovery';busy:boolean;google?:boolean}){
 const { t } = useI18n();
 const [password,setPassword]=useState(''),[code,setCode]=useState('');
 const recovery=method==='recovery';
 return <form className="setup-pane sign-in-pane owner-setup auth-verification" aria-label={recovery?t('signin.recoverLabel'):t('signin.verifyLabel')} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();client.cancel();}}} onSubmit={event=>{
  event.preventDefault();const submittedPassword=password,submittedCode=code;setPassword('');setCode('');void client.completeVerification(submittedPassword,submittedCode);
 }}>
  <fieldset disabled={busy}><h2><UiIcon name="lock" size={18}/>{recovery?t('signin.recoverTitle'):t('signin.enterCode')}</h2>
  <p>{recovery?t('signin.recoverBody'):google?t('signin.fromAuthenticator'):t('signin.fromAuthenticatorPassword')}</p>
  {!google&&<><label htmlFor="verification-password">{t('signin.password')}</label><input id="verification-password" type="password" autoComplete="current-password" value={password} required maxLength={4096} onChange={event=>setPassword(event.target.value)}/></>}
  <label htmlFor="verification-code">{recovery?t('signin.recoveryCode'):t('signin.sixDigitCode')}</label><input id="verification-code" type="text" inputMode={recovery?'text':'numeric'} autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} value={code} pattern={recovery?'[a-f0-9]{32}':'[0-9]{6}'} maxLength={recovery?32:6} required onChange={event=>setCode(event.target.value.trim())}/>
  {!recovery&&<button type="button" className="link-button" disabled={!google&&!password} title={google?t('signin.useRecoveryCode'):t('signin.enterPasswordFirst')} onClick={()=>{const submitted=password;setPassword('');setCode('');void client.startRecovery(submitted);}}><UiIcon name="key" size={14}/>{t('signin.useRecoveryCode')}</button>}
  </fieldset>{busy&&<p role="status">{t('signin.verifying')}</p>}
  <div className="setup-actions"><button type="button" onClick={()=>client.cancel()}><UiIcon name="arrow-left" size={14}/>{t('signin.backToSignIn')}</button><button className="primary" type="submit" disabled={busy}>{recovery?t('signin.resetAuthenticator'):t('signin.verify')}</button></div>
 </form>;
}
// Read once per page load (a repeated initializer must not lose the code).
let linkCode: string | null | undefined;
function readSetupLink(): string | null {
  if (linkCode !== undefined) return linkCode;
  if (typeof window === 'undefined') return null;
  linkCode = setupCodeFromFragment(window.location.hash);
  if (linkCode) try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch { /* keep going */ }
  return linkCode;
}
const ownerSetupNotices: Record<OwnerSetupCode | 'unavailable' | 'mismatch', string> = {
  setup_token_missing: 'signin.setupTokenMissing',
  setup_token_invalid: 'signin.setupTokenInvalid',
  setup_token_expired: 'signin.setupTokenExpired',
  setup_not_local: 'signin.setupNotLocal',
  setup_complete: 'signin.setupComplete',
  missing_fields: 'signin.missingFields',
  weak_password: 'signin.weakPassword',
  invalid_email: 'signin.invalidEmail',
  user_exists: 'signin.userExists',
  unavailable: 'signin.setupUnavailable',
  mismatch: 'signin.mismatch',
  legal_required: 'signin.legalRequired',
  legal_changed: 'signin.legalChanged',
  legal_unavailable: 'signin.legalUnavailable',
};
const STRENGTH = ['signin.strengthNone', 'signin.strengthWeak', 'signin.strengthFair', 'signin.strengthStrong'] as const;
/** Local test accounts (dev-quick-login.ts): fills the form only; local builds on a loopback host only. */
function DevQuickLogin({ disabled, onFill, hostname }: { disabled: boolean; onFill: (a: { email: string; password: string }) => void; hostname?: string }) {
  const host = hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '');
  const accounts = devQuickLoginAccounts(host);
  if (accounts.length === 0) return null;
  return <fieldset className="dev-quick-login" aria-label="Development quick sign-in" lang="en" dir="ltr">
    <legend>Development quick sign-in — local test accounts only</legend>
    {accounts.map(a => <button key={a.email} type="button" disabled={disabled} onClick={() => onFill(a)}>Fill {a.label}</button>)}
  </fieldset>;
}
export { DevQuickLogin };
