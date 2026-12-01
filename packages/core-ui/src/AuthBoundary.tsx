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

import { retryAfterNotice } from './retry-after.js';
import { devQuickLoginAccounts } from './dev-quick-login';
import { localSessionKeep } from './local-session-keep';
import { setupCodeFromFragment, SETUP_CODE } from './owner-setup-contract.js';
import type { OwnerSetupCode } from './owner-setup-contract.js';
import { isDeveloperBuild } from './developer-build';
import { DproMark } from './DproMark';
import { readSetupEntry, writeSetupEntry } from './ComputerStart';

const notices = {
  recovered:'Authenticator reset. Sign in again, then set up two-step verification in Settings.',
  published_password: 'Sign-in refused because the password is a published default. Reset it from the CLI.',
  account_inactive: 'This account is unavailable for sign-in. Ask the installation owner to review its status.',
  rate_limited: 'Request rate limit reached. Try again later; no retry was sent.',
  origin_not_allowed: 'The installation refused this application origin. Its connection configuration needs review.',
  host_not_allowed: 'The installation refused this host. Its connection configuration needs review.',

  invalid: 'Sign-in refused. Check your credentials.', denied: 'Account access denied.', limited: 'Too many attempts. Try again later.',
  'google-not-linked': 'Google confirmed your account, but it is not linked to Girru yet. Sign in with your email and password, then link Google in Settings › Account.',
  unavailable: 'Request unavailable. No automatic retry was sent.', expired: 'Session expired or revoked. Sign in again.',
  'logout-confirmed': 'Server confirmed sign-out on all devices.', 'logout-unknown': 'Local session cleared. Server sign-out on other devices is unconfirmed. No retry was sent.',
};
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
  const limited = notice === 'rate_limited' || notice === 'limited';
  const [left, setLeft] = useState(limited ? seconds ?? 30 : 0), [closed, setClosed] = useState(false);
  useEffect(() => { if (!limited || left <= 0) return; const t = setTimeout(() => setLeft(n => n - 1), 1000); return () => clearTimeout(t); }, [limited, left]);
  if (closed || (limited && left <= 0)) return null;
  return <p className="page-notice workspace-notice" role="status">
    <span>{limited ? `Too many requests at once. Try again in ${left} s.` : <>{notices[notice]}{retryAfterNotice(seconds)}</>}</span>
    <button type="button" className="tool" aria-label="Close this notice" title="Close" onClick={() => setClosed(true)}><UiIcon name="close" size={12}/></button>
  </p>;
}
/** SIGNIN-01: the Girru window opened in an ordinary web browser on this computer (no app bridge): sign-in stays in the app. */
function plainLocalBrowser(): boolean {
  if (typeof window === 'undefined' || window.dproApp) return false;
  return /^(127\.0\.0\.1|localhost|\[::1\])$/.test(window.location.hostname);
}
function SessionWorkspace({ client, setupCode }: { client: SessionClient; setupCode: string | null; initialPage?: 'home' | 'account' }) {
  const state = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
  const [ownerNotice, setOwnerNotice] = useState<keyof typeof ownerSetupNotices | null>(null);
  const [viaGoogle, setViaGoogle] = useState(false);
  const [mode, setMode] = useState<'create' | 'join'>(() => readSetupEntry() === 'signin' ? 'join' : 'create');
  useEffect(() => { if (state.phase !== 'signing-in') setViaGoogle(false); }, [state.phase]);
  useEffect(() => {
    if (state.setup === 'required') void window.dproApp?.setSetupWindow?.(true).catch(() => {});
  }, [state.setup, state.phase]);
  // Signed in: the full workspace (sidebar, chat, agents, memory, account).
  if (state.phase === 'authenticated' && state.user) return <SignedInShell client={client} notice={state.notice ? <WorkspaceNotice key={`${state.notice}:${state.retryAfterSeconds ?? ''}`} notice={state.notice} seconds={state.retryAfterSeconds}/> : null}/>;
  if (state.phase === 'recovery-codes') return <PublicShell blocking><RecoveryCodes client={client}/></PublicShell>;
  const creating = state.setup === 'required';
  const google = (setup?: Parameters<SessionClient['loginGoogle']>[0]) => { setViaGoogle(true); void client.loginGoogle(setup); };
  const notice = state.notice ? <p className="setup-note sign-in-notice" role="status"><UiIcon name="info" size={14}/><span>{notices[state.notice]}{retryAfterNotice(state.retryAfterSeconds)}</span></p> : null;
  const body = liveOnlyBrowserBlocked(client)
    ? <section className="setup-pane sign-in-pane" aria-label="Open Girru"><span className="public-mark" aria-hidden="true"><DproMark/></span><h2>Open Girru on this computer</h2><p>Sign in and setup happen in the Girru app, not in a web browser.</p></section>
    : state.legalConsent ? null
    : (state.phase === 'verifying' || state.phase === 'signing-in') && state.verification ? <VerificationForm client={client} method={state.verification.method} google={state.verification.provider === 'google'} busy={state.phase === 'signing-in'}/>
    : state.phase === 'signing-out' ? <section className="setup-pane sign-in-pane" aria-label="Signing out"><h2>Signing out…</h2><p role="status">Signing out on all devices.</p><div className="setup-actions"><button type="button" onClick={() => client.cancel()}>Clear on this computer only</button></div></section>
    : state.googleAccountConfirmation ? <section className="setup-pane sign-in-pane" aria-label="Confirm account creation">
        <span className="public-mark" aria-hidden="true"><DproMark/></span>
        <h2>Create your account?</h2>
        <p>Google confirmed it is you. Your workspace stays on this computer.</p>
        <div className="setup-actions"><button type="button" onClick={() => client.cancel()}>Cancel</button><button type="button" className="primary" onClick={() => void client.confirmGoogleAccountCreation()}>Create account</button></div>
      </section>
    : state.phase === 'signing-in' && (viaGoogle || creating) ? <section className="setup-pane sign-in-pane sign-in-wait" aria-label="Continue in your browser" onKeyDown={e => { if (e.key === 'Escape') client.cancel(); }}>
        <span className="sign-in-spinner" aria-hidden="true"/>
        <h2>Finish in your browser</h2>
        <p role="status">Google opened in your browser. Come back here when it says done.</p>
        <div className="setup-actions"><button type="button" onClick={() => client.cancel()}>Cancel</button></div>
      </section>
    : state.phase === 'signed-out' && state.setup !== 'login' && state.setup !== 'required' ? <section className="setup-pane sign-in-pane" aria-label="Getting Girru ready">
        <span className="public-mark" aria-hidden="true"><DproMark/></span>
        <h2>{state.setup === 'unavailable' ? 'Girru is not answering yet' : 'Getting Girru ready…'}</h2>
        {state.setup === 'unavailable' ? <><p role="status">The engine on this computer did not answer. Nothing was sent.</p><div className="setup-actions"><button type="button" className="primary" onClick={() => void client.discoverSetup()}><UiIcon name="refresh" size={14}/>Try again</button></div></>
          : <p role="status">{state.setup === 'checking' ? 'Starting…' : 'Checking this computer…'}</p>}
        {state.setup !== 'unavailable' && state.setup !== 'checking' && <div className="setup-actions"><button type="button" className="primary" onClick={() => void client.discoverSetup()}>Continue</button></div>}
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
  const [visible, setVisible] = useState(false);
  return <div className="owner-password-input">
    <input id={id} type={visible ? 'text' : 'password'} name={create ? 'new-password' : 'password'} required minLength={create ? 12 : undefined} maxLength={4096} autoComplete={create ? 'new-password' : 'current-password'} value={value} onChange={e => onChange(e.target.value)} disabled={disabled}/>
    <button type="button" className="owner-password-action" disabled={disabled} aria-label={visible ? 'Hide password' : 'Show password'} title={visible ? 'Hide password' : 'Show password'} aria-pressed={visible} onClick={() => setVisible(!visible)}><UiIcon name={visible ? 'eye-off' : 'eye'} size={16}/></button>
    {create && <button type="button" className="owner-password-action" disabled={disabled} aria-label="Suggest a strong password" title="Suggest a strong password" onClick={() => { onChange(generatePassword()); setVisible(true); }}><UiIcon name="key" size={16}/></button>}
  </div>;
}
/**
 * SIGNIN-01 board SI1: the Account step of "Set up Girru". A new owner: Continue with Google, or name, email and
 * password. The Terms are shown only for a new Girru account: first for email, after Google for a new Google email. "Sign in" at the bottom joins a Girru account from another computer.
 * Who Girru is for and what the company does are asked in the next setup step, for both ways.
 */
function AccountStep({ client, setupCode, mode, setMode, notice, onNotice, onGoogle }: { client: SessionClient; setupCode: string | null; mode: 'create' | 'join'; setMode: (m: 'create' | 'join') => void; notice: keyof typeof ownerSetupNotices | null; onNotice: (n: keyof typeof ownerSetupNotices | null) => void; onGoogle: (setup: Parameters<SessionClient['loginGoogle']>[0]) => void }) {
  const state = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const google = useGoogleAvailable(client);
  const strength = passwordStrength(password);
  // A Girru on a server or in Docker, opened through File › Connect…, has no setup link in the window:
  // the owner pastes the private link (or its code) printed on that computer (board FR2b). Kept in memory only.
  const [pasted, setPasted] = useState('');
  const pastedCode = setupCodeFromFragment(pasted.trim().replace(/^[^#]*(?=#setup=)/, '')) ?? (SETUP_CODE.test(pasted.trim()) ? pasted.trim() : null);
  const code = setupCode ?? pastedCode ?? '';
  const busy = state.phase === 'signing-in' || state.legalConsent?.status === 'loading';
  if (!SETUP_CODE.test(code)) return <section className="setup-pane sign-in-pane owner-setup" aria-label="Create your account"><h2>Create your account</h2>
    {typeof window !== 'undefined' && window.dproApp
      ? <><p>This Girru runs on another computer. Paste the private setup link it printed (run <code>girru setup</code> there).</p>
        <label htmlFor="setup-code">Private setup link or code</label><input id="setup-code" autoComplete="off" spellCheck={false} value={pasted} onChange={e => setPasted(e.target.value)}/>
        {pasted.trim() && !pastedCode && <p className="owner-field-error" role="alert">That is not a Girru setup link or code.</p>}</>
      : <p role="status">Open Girru on this computer to create your account.</p>}
  </section>;
  const fieldError = (n: keyof typeof ownerSetupNotices) => notice === n ? <p className="owner-field-error" role="alert">{ownerSetupNotices[n]}</p> : null;
  if (mode === 'join') return <section className="setup-pane sign-in-pane" aria-label="Sign in">
    <h2>Sign in</h2>
    <p>Use the Girru account from your other computer. This computer is then added to it.</p>
    {google === false ? <p className="setup-note" role="status"><UiIcon name="info" size={14}/><span>Signing in with an account from another computer needs Google, and Google sign-in is not available here.</span></p>
      : <button type="button" className="primary google-button" disabled={busy || google !== true} onClick={() => { writeSetupEntry('signin'); onGoogle({ setupToken: code, unifiedWelcome: true }); }}><GoogleMark/>Continue with Google</button>}
    <p className="sign-in-switch">New to Girru? <button type="button" className="link-button" onClick={() => { writeSetupEntry(null); setMode('create'); }}>Create an account</button></p>
  </section>;
  return <form className="setup-pane sign-in-pane owner-setup" aria-label="Create your account" method="post" onSubmit={e => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) { onNotice('missing_fields'); return; }
    if (password.length < 12) { onNotice('weak_password'); return; }
    onNotice(null); writeSetupEntry(null);
    void client.createOwnerAfterTerms({ name: name.trim(), email: email.trim(), password, setupToken: code.trim() });
  }}>
    <h2>Create your account</h2>
    <p>It stays on this computer. You are the owner: you decide what your agents may do.</p>
    {notice && !['invalid_email', 'weak_password', 'missing_fields'].includes(notice) && <p className="setup-note" role="alert"><UiIcon name="alert" size={14}/><span>{ownerSetupNotices[notice]}</span></p>}
    {google !== false && <><button type="button" className="google-button" disabled={busy || google !== true} onClick={() => { writeSetupEntry(null); onGoogle({ setupToken: code, unifiedWelcome: true, ...(name.trim() ? { name: name.trim() } : {}) }); }}><GoogleMark/>Continue with Google</button>
      <p className="sign-in-or" aria-hidden="true"><span>or with email</span></p></>}
    <label htmlFor="owner-name">Your name</label><input id="owner-name" required maxLength={100} autoComplete="name" value={name} onChange={e => setName(e.target.value)} disabled={busy}/>
    <label htmlFor="owner-email">Email <span className="owner-field-hint">You sign in with it. Nothing is sent anywhere.</span></label><input id="owner-email" type="email" name="username" required maxLength={320} autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} disabled={busy}/>
    {fieldError('invalid_email')}
    <label htmlFor="owner-password">Password <span className="owner-field-hint">At least 12 characters</span></label>
    <PasswordField id="owner-password" value={password} onChange={setPassword} disabled={busy} create/>
    <div className="owner-strength" aria-label={`Password strength: ${strength.label}`}><span data-strength={strength.value}/><b>{password ? strength.label : ''}</b></div>
    {fieldError('weak_password')}{fieldError('missing_fields')}
    <div className="setup-actions">
      <p className="sign-in-switch">Already have a Girru account? <button type="button" className="link-button" onClick={() => setMode('join')}>Sign in</button></p>
      <button className="primary" disabled={busy}>{busy ? 'Please wait…' : 'Continue'}</button>
    </div>
  </form>;
}
/** SIGNIN-01 board SI2: an account exists here (also after a reinstall). Google or email and password; no second owner. */
function SignInStep({ client, onGoogle }: { client: SessionClient; onGoogle: () => void }) {
  const state = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [owner, setOwner] = useState<string | null>(null);
  const google = useGoogleAvailable(client);
  useEffect(() => { let live = true; void window.dproApp?.workspaceOwner?.().then(v => { if (live && v && typeof v.name === 'string' && v.name.trim()) setOwner(v.name.trim().slice(0, 100)); }).catch(() => {}); return () => { live = false; }; }, []);
  const busy = state.phase === 'signing-in';
  const googleButton = google === true ? <button type="button" className="google-button" disabled={busy} onClick={() => { onGoogle(); }}><GoogleMark/>Continue with Google</button> : null;
  return <form className="setup-pane sign-in-pane owner-setup" aria-label="Sign in" method="post" onSubmit={e => {
    e.preventDefault(); const submitted = password; setPassword(''); void client.login(email, submitted);
  }}>
    <span className="public-mark" aria-hidden="true"><DproMark/></span>
    <h2>Sign in</h2>
    {state.mode === 'mock' && <p>Fictional credentials only: demo@example.invalid / mock-only. Never enter a real password here.</p>}
    {owner && <div className="sign-in-person"><span className="team-avatar" aria-hidden="true">{[...owner][0].toUpperCase()}</span><span><b><bdi>{owner}</bdi></b><small>Owner · your workspace on this computer</small></span></div>}
    {googleButton && <>{googleButton}<p className="sign-in-or" aria-hidden="true"><span>or with email</span></p></>}
    <label htmlFor="auth-email">Email</label><input id="auth-email" type="email" name={state.mode === 'live' ? 'username' : undefined} autoComplete={state.mode === 'live' ? 'username' : 'off'} required value={email} onChange={e => setEmail(e.target.value)} disabled={busy}/>
    <label htmlFor="auth-password">Password</label>
    <PasswordField id="auth-password" value={password} onChange={setPassword} disabled={busy}/>
    {state.mode === 'live' && <DevQuickLogin disabled={busy} onFill={(a) => { setEmail(a.email); setPassword(a.password); }}/>}
    <div className="setup-actions">
      <p className="sign-in-switch">No account? The owner adds you in People.</p>
      {busy ? <button type="button" onClick={() => client.cancel()}>Cancel</button> : null}
      <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </div>
  </form>;
}
function RecoveryCodes({client}:{client:SessionClient}){
 const [saved,setSaved]=useState(false),[discard,setDiscard]=useState(false);
 const codes=client.recoveryCodes();
 return <section className="setup-pane sign-in-pane recovery-codes" aria-label="Save recovery codes" lang="en" dir="ltr">
  <h2><UiIcon name="key" size={18}/>Save your recovery codes</h2><p>Two-step sign-in is on. Each code works once. They are not shown again, and your earlier sessions have ended.</p>
  <ul aria-label="Recovery codes">{codes.map(code=><li key={code}><code>{code}</code></li>)}</ul>
  <label className="recovery-saved"><input type="checkbox" checked={saved} onChange={event=>setSaved(event.target.checked)}/>I saved these codes</label>
  {!discard?<div className="setup-actions"><button type="button" onClick={()=>setDiscard(true)}>Discard codes</button><button className="primary" disabled={!saved} onClick={()=>client.finishRecoveryCodes()}>Continue to sign in</button></div>
   :<div role="alert" className="setup-note"><UiIcon name="alert" size={14}/><span>Discard these codes? They cannot be shown again.</span><div className="setup-actions"><button type="button" onClick={()=>setDiscard(false)}>Keep saving codes</button><button className="primary" onClick={()=>client.finishRecoveryCodes()}>Discard and sign in</button></div></div>}
 </section>;
}
function VerificationForm({client,method,busy,google=false}:{client:SessionClient;method:'totp'|'recovery';busy:boolean;google?:boolean}){
 const [password,setPassword]=useState(''),[code,setCode]=useState('');
 const recovery=method==='recovery';
 return <form className="setup-pane sign-in-pane owner-setup auth-verification" aria-label={recovery?'Recover account':'Verify sign-in'} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();client.cancel();}}} onSubmit={event=>{
  event.preventDefault();const submittedPassword=password,submittedCode=code;setPassword('');setCode('');void client.completeVerification(submittedPassword,submittedCode);
 }}>
  <fieldset disabled={busy}><h2><UiIcon name="lock" size={18}/>{recovery?'Recover your account':'Enter your code'}</h2>
  <p>{recovery?'This resets your authenticator and signs out every device. You will need to sign in again.':google?'From your authenticator app.':'From your authenticator app. Confirm your password to finish.'}</p>
  {!google&&<><label htmlFor="verification-password">Password</label><input id="verification-password" type="password" autoComplete="current-password" value={password} required maxLength={4096} onChange={event=>setPassword(event.target.value)}/></>}
  <label htmlFor="verification-code">{recovery?'Recovery code':'6-digit code'}</label><input id="verification-code" type="text" inputMode={recovery?'text':'numeric'} autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} value={code} pattern={recovery?'[a-f0-9]{32}':'[0-9]{6}'} maxLength={recovery?32:6} required onChange={event=>setCode(event.target.value.trim())}/>
  {!recovery&&<button type="button" className="link-button" disabled={!google&&!password} title={google?'Use a recovery code':'Enter your password first'} onClick={()=>{const submitted=password;setPassword('');setCode('');void client.startRecovery(submitted);}}><UiIcon name="key" size={14}/>Use a recovery code</button>}
  </fieldset>{busy&&<p role="status">Verifying…</p>}
  <div className="setup-actions"><button type="button" onClick={()=>client.cancel()}><UiIcon name="arrow-left" size={14}/>Back to sign in</button><button className="primary" type="submit" disabled={busy}>{recovery?'Reset authenticator':'Verify'}</button></div>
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
  setup_token_missing: 'Open setup from Girru on the installation computer.',
  setup_token_invalid: 'This setup link is no longer valid. Reopen setup on the installation computer.',
  setup_token_expired: 'This setup link has expired. Reopen setup on the installation computer.',
  setup_not_local: 'The owner can only be created on the installation computer itself.',
  setup_complete: 'An owner already exists. Sign in instead.',
  missing_fields: 'Fill in every field. The password needs at least 12 characters.',
  weak_password: 'Choose a stronger password: at least 12 characters, not a published default.',
  invalid_email: 'Enter a valid email address.',
  user_exists: 'An account with this email already exists.',
  unavailable: 'The installation did not answer. Nothing was created; try again.',
  mismatch: 'Check your password and try again.',
  legal_required: 'Read and accept the Terms of Use and Privacy Policy to continue.',
  legal_changed: 'The Terms of Use or Privacy Policy just changed. Read them again to continue.',
  legal_unavailable: 'The Terms of Use and Privacy Policy could not be checked. Connect to the internet and try again.',
};
/** Local test accounts (dev-quick-login.ts): fills the form only; local builds on a loopback host only. */
function DevQuickLogin({ disabled, onFill, hostname }: { disabled: boolean; onFill: (a: { email: string; password: string }) => void; hostname?: string }) {
  const host = hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '');
  const accounts = devQuickLoginAccounts(host);
  if (accounts.length === 0) return null;
  return <fieldset className="dev-quick-login" aria-label="Development quick sign-in">
    <legend>Development quick sign-in — local test accounts only</legend>
    {accounts.map(a => <button key={a.email} type="button" disabled={disabled} onClick={() => onFill(a)}>Fill {a.label}</button>)}
  </fieldset>;
}
export { DevQuickLogin };
