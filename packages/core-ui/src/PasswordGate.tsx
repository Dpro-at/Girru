/**
 * ACCOUNT-ONLINE-01 (Mohamed, 2026-12-14: "Required"): the Girru password.
 *
 * - Right after the first sign-in: "Protect your account" (twice, no Skip), then the recovery key, shown once.
 * - A computer added with Google: "Open your work here" with the Girru password, or the recovery key and a new password.
 * The password goes only to this computer's own backend (loopback); it stretches it and sends the account service
 * only a check value, never the password. Boards FR2a, NC1 · 3, DB4 · 1b.
 */
import { useState, type FormEvent } from 'react';
import type { SessionClient } from './session';
import { Sheet } from './desktop-ui';
import { tr, dateLocale } from './i18n';
import { call, computerAccountWords, useAccountStatus, type Status } from './ComputerJoin';
import { UiIcon } from './ui-icons';
import { PreferenceGroup } from './Preferences';

const root = '/api/computers/account/password';
const noClose = () => {};

function Field({ label, value, onChange, hint, autoFocus, mono }: { label: string; value: string; onChange: (v: string) => void; hint?: string; autoFocus?: boolean; mono?: boolean }) {
  return <label className="pw-field">{label}
    <input type={mono ? 'text' : 'password'} value={value} autoFocus={autoFocus} autoComplete={mono ? 'off' : 'new-password'} spellCheck={false} className={mono ? 'pw-mono' : undefined} onChange={e => onChange(e.target.value)}/>
    {hint && <small className="fine-print">{hint}</small>}
  </label>;
}

/** Strength in plain words: weak, fair or strong (length and kinds of characters; no word lists sent anywhere). */
export function passwordStrength(pw: string): 'weak' | 'fair' | 'strong' | null {
  const n = [...pw].length; if (!n) return null;
  const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(r => r.test(pw)).length;
  const repeats = /(.)\1\1/.test(pw) || /^(?:0123|1234|abcd|qwer|pass)/i.test(pw);
  if (n < 10 || (kinds < 2 && n < 16) || repeats && n < 16) return 'weak';
  if (n >= 16 && kinds >= 3 || n >= 20 && kinds >= 2) return 'strong';
  return 'fair';
}
/** A strong password made on this computer: 24 letters and digits in groups of 4, easy to read (no O/0, I/l/1). */
export function makePassword(): string {
  const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', out: string[] = [], bytes = new Uint32Array(24);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < 24; i++) out.push(abc[bytes[i] % abc.length]);
  const groups = out.join('').match(/.{4}/g)!;
  return groups.join('-');
}
/** The new password and its repeat, with strength, match, Make one for me and Copy (Mohamed, 2026-12-14). */
function NewPasswordFields({ label, againLabel, password, again, onPassword, onAgain, autoFocus }: { label: string; againLabel: string; password: string; again: string; onPassword: (v: string) => void; onAgain: (v: string) => void; autoFocus?: boolean }) {
  const [shown, setShown] = useState(false), [copied, setCopied] = useState(false);
  const strength = passwordStrength(password);
  const make = () => { const p = makePassword(); onPassword(p); onAgain(p); setShown(true); setCopied(false); };
  const copy = () => { void navigator.clipboard?.writeText(password).then(() => setCopied(true)).catch(() => {}); };
  return <>
    <label className="pw-field">{label}
      <span className="pw-input-row">
        <input type={shown ? 'text' : 'password'} value={password} autoFocus={autoFocus} autoComplete="new-password" spellCheck={false} className={shown ? 'pw-mono' : undefined} onChange={e => { onPassword(e.target.value); setCopied(false); }}/>
        <button type="button" className="icon-button" title={shown ? tr('girru-password.hide') : tr('girru-password.show')} aria-label={shown ? tr('girru-password.hide') : tr('girru-password.show')} onClick={() => setShown(v => !v)}><UiIcon name={shown ? 'eye-off' : 'eye'} size={15}/></button>
        <button type="button" className="icon-button" title={copied ? tr('girru-password.copied') : tr('girru-password.copy')} aria-label={tr('girru-password.copy')} disabled={!password} onClick={copy}><UiIcon name={copied ? 'check' : 'copy'} size={15}/></button>
      </span>
      <span className="pw-meta">
        {strength ? <small className={`pw-strength is-${strength}`} role="status"><span className="pw-bars" aria-hidden="true"><i/><i/><i/></span>{strength === 'weak' ? tr('girru-password.strengthWeak') : strength === 'fair' ? tr('girru-password.strengthFair') : tr('girru-password.strengthStrong')}</small> : <small className="fine-print">{tr('girru-password.rule')}</small>}
        <button type="button" className="link-button" onClick={make}><UiIcon name="sparkle" size={13}/>{tr('girru-password.makeOne')}</button>
      </span>
    </label>
    <label className="pw-field">{againLabel}
      <input type={shown ? 'text' : 'password'} value={again} autoComplete="new-password" spellCheck={false} className={shown ? 'pw-mono' : undefined} onChange={e => onAgain(e.target.value)}/>
      {again && <small className={`pw-match ${again === password ? 'is-ok' : 'is-no'}`} role="status"><UiIcon name={again === password ? 'check' : 'alert'} size={12}/>{again === password ? tr('girru-password.match') : tr('girru-password.notSame')}</small>}
    </label>
    {copied && shown && <p className="fine-print">{tr('girru-password.keepItSafe')}</p>}
  </>;
}

/** Shown over the whole window until the account has a Girru password and this computer has passed it. */
export function PasswordGate({ client, enabled }: { client: SessionClient; enabled: boolean }) {
  const status = useAccountStatus(client, enabled);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const needed = status?.password?.needed ?? null;
  if (recoveryKey) return <RecoveryKeyShown recoveryKey={recoveryKey} onDone={() => setRecoveryKey(null)}/>;
  if (!enabled || !needed) return null;
  return needed === 'set' ? <SetPassword client={client} onSet={setRecoveryKey}/> : <OpenWithPassword client={client}/>;
}

export type PasswordStep = 'enter' | 'choose' | 'choose-elsewhere' | 'waits' | null;
/**
 * What still keeps the owner's computers apart. A Google sign-in alone is never trusted: each computer passes the
 * Girru password once. Only said when the account has another computer; one computer alone needs nothing.
 */
export function passwordStep(status: Status | null | undefined): PasswordStep {
  const view = status?.view;
  if (!status?.connected || !status.password || view?.deviceStatus !== 'approved') return null;
  const all = view.devices ?? [], others = all.filter(d => d.id !== view.deviceId && d.status === 'approved'), self = all.find(d => d.id === view.deviceId);
  if (!others.length) return null;
  if (status.password.needed === 'unlock') return 'enter';
  if (status.password.needed === 'set') return self?.proven === false ? 'choose-elsewhere' : 'choose';
  return others.some(d => d.proven === false) ? 'waits' : null;
}
/** Computers page: one quiet row with the step that is left, instead of a sheet over the whole window. */
export function PasswordRow({ client, status }: { client: SessionClient; status: Status | null | undefined }) {
  const [open, setOpen] = useState(false), [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const step = passwordStep(status);
  if (recoveryKey) return <RecoveryKeyShown recoveryKey={recoveryKey} onDone={() => setRecoveryKey(null)}/>;
  if (!step) return null;
  const names = (status?.view?.devices ?? []).filter(d => d.id !== status?.view?.deviceId && d.status === 'approved' && d.proven === false).map(d => d.label).join(', ');
  const [title, text] = step === 'enter' ? [tr('girru-password.rowEnter'), tr('girru-password.rowEnterText')]
    : step === 'choose' ? [tr('girru-password.rowChoose'), tr('girru-password.rowChooseText')]
    : step === 'choose-elsewhere' ? [tr('girru-password.rowElsewhere'), tr('girru-password.rowElsewhereText')]
    : [tr('girru-password.rowWaits', { name: names }), tr('girru-password.rowWaitsText')];
  return <>
    <div className="computer-task computers-state" role="status">
      <UiIcon name={step === 'waits' || step === 'choose-elsewhere' ? 'clock' : 'lock'} size={18}/>
      <span className="computer-task-text"><b>{title}</b><small>{text}</small></span>
      {(step === 'enter' || step === 'choose') && <span className="computer-task-actions"><button type="button" className="primary" onClick={() => setOpen(true)}>{step === 'enter' ? tr('girru-password.rowEnterButton') : tr('girru-password.rowChooseButton')}</button></span>}
    </div>
    {open && step === 'choose' && <SetPassword client={client} onClose={() => setOpen(false)} onSet={key => { setOpen(false); setRecoveryKey(key); }}/>}
    {open && step === 'enter' && <OpenWithPassword client={client} onClose={() => setOpen(false)} onDone={() => setOpen(false)}/>}
  </>;
}

/** `words` replaces the general sentence for a code where this sheet means something more exact. */
function useSubmit(words: Record<string, string> = {}) {
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  const run = async (e: FormEvent, work: () => Promise<void>) => { e.preventDefault(); if (busy) return; setBusy(true); setProblem(''); try { await work(); } catch (err) { const code = (err as Error).message; setProblem(words[code] ?? computerAccountWords(code)); } finally { setBusy(false); } };
  return { busy, problem, setProblem, run };
}

export function SetPassword({ client, onSet, onClose = noClose }: { client: SessionClient; onSet: (key: string) => void; onClose?: () => void }) {
  const [password, setPassword] = useState(''), [again, setAgain] = useState('');
  const { busy, problem, setProblem, run } = useSubmit({ account_device_unconfirmed: tr('girru-password.setNeedsConfirm') });
  const submit = (e: FormEvent) => {
    if ([...password].length < 10) { e.preventDefault(); setProblem(tr('girru-password.tooShort')); return; }
    if (password !== again) { e.preventDefault(); setProblem(tr('girru-password.notSame')); return; }
    void run(e, async () => { const r = await call(client, root + '/set', { password, confirmed: true }); setPassword(''); setAgain(''); onSet(String(r.recoveryKey)); });
  };
  return <Sheet title={tr('girru-password.protectTitle')} onClose={onClose}>
    <form className="pw-form" onSubmit={submit}>
      <p>{tr('girru-password.protectIntro')}</p>
      <NewPasswordFields label={tr('girru-password.password')} againLabel={tr('girru-password.again')} password={password} again={again} onPassword={setPassword} onAgain={setAgain} autoFocus/>
      {problem && <p role="alert" className="cp-warn">{problem}</p>}
      <div className="dk-sheet-actions"><button type="submit" className="primary" disabled={busy || !password || !again}>{busy ? tr('girru-password.working') : tr('girru-password.continue')}</button></div>
    </form>
  </Sheet>;
}

export function RecoveryKeyShown({ recoveryKey, onDone }: { recoveryKey: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = () => { void navigator.clipboard?.writeText(recoveryKey).then(() => setCopied(true)).catch(() => {}); };
  const save = () => {
    const url = URL.createObjectURL(new Blob([tr('girru-password.fileText', { key: recoveryKey })], { type: 'text/plain' }));
    const a = document.createElement('a'); a.href = url; a.download = tr('girru-password.fileName'); a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <Sheet title={tr('girru-password.keyTitle')} onClose={noClose} actions={<>
    <button type="button" onClick={copy}>{copied ? tr('girru-password.copied') : tr('girru-password.copy')}</button>
    <button type="button" onClick={save}>{tr('girru-password.save')}</button>
    <button type="button" className="primary" onClick={onDone}>{tr('girru-password.saved')}</button>
  </>}>
    <p>{tr('girru-password.keyIntro')}</p>
    <p className="pw-key" aria-label={tr('girru-password.recoveryKey')}>{recoveryKey}</p>
  </Sheet>;
}

export function OpenWithPassword({ client, onClose = noClose, onDone = noClose }: { client: SessionClient; onClose?: () => void; onDone?: () => void }) {
  const [mode, setMode] = useState<'password' | 'recovery'>('password');
  const [password, setPassword] = useState(''), [key, setKey] = useState(''), [again, setAgain] = useState('');
  const { busy, problem, setProblem, run } = useSubmit();
  if (mode === 'recovery') {
    const submit = (e: FormEvent) => {
      if ([...password].length < 10) { e.preventDefault(); setProblem(tr('girru-password.tooShort')); return; }
      if (password !== again) { e.preventDefault(); setProblem(tr('girru-password.notSame')); return; }
      void run(e, async () => { await call(client, root + '/recover', { recoveryKey: key, password }); setPassword(''); setAgain(''); setKey(''); onDone(); });
    };
    return <Sheet title={tr('girru-password.recoverTitle')} onClose={onClose}>
      <form className="pw-form" onSubmit={submit}>
        <p>{tr('girru-password.recoverIntro')}</p>
        <Field label={tr('girru-password.recoveryKey')} value={key} onChange={setKey} autoFocus mono/>
        <NewPasswordFields label={tr('girru-password.newPassword')} againLabel={tr('girru-password.again')} password={password} again={again} onPassword={setPassword} onAgain={setAgain}/>
        {problem && <p role="alert" className="cp-warn">{problem}</p>}
        <div className="dk-sheet-actions">
          <button type="button" onClick={() => { setMode('password'); setProblem(''); }}>{tr('girru-password.back')}</button>
          <button type="submit" className="primary" disabled={busy || !key || !password || !again}>{busy ? tr('girru-password.working') : tr('girru-password.setNew')}</button>
        </div>
      </form>
    </Sheet>;
  }
  return <Sheet title={tr('girru-password.openTitle')} onClose={onClose}>
    <form className="pw-form" onSubmit={e => void run(e, async () => { await call(client, root + '/unlock', { password }); setPassword(''); onDone(); })}>
      <p>{tr('girru-password.openIntro')}</p>
      <Field label={tr('girru-password.password')} value={password} onChange={setPassword} autoFocus/>
      {problem && <p role="alert" className="cp-warn">{problem}</p>}
      <div className="dk-sheet-actions">
        <button type="button" className="link-button" onClick={() => { setMode('recovery'); setProblem(''); }}>{tr('girru-password.useRecovery')}</button>
        <button type="submit" className="primary" disabled={busy || !password}>{busy ? tr('girru-password.working') : tr('girru-password.open')}</button>
      </div>
    </form>
  </Sheet>;
}

const whenText = (t: number) => new Date(t).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });

/** Settings › Account (board ST2, 2026-12-14): change the Girru password, or make a new recovery key. Only for the owner, on this computer. */
export function GirruPasswordSettings({ client }: { client: SessionClient }) {
  const status = useAccountStatus(client);
  const [open, setOpen] = useState<'change' | 'key' | 'recover' | null>(null), [shownKey, setShownKey] = useState(''), [notice, setNotice] = useState('');
  const pw = status?.password;
  if (!pw?.set) return null;
  return <PreferenceGroup title={tr('girru-password.settingsTitle')}>
    <div className="preference-row"><span className="preference-icon"><UiIcon name="lock" size={18}/></span>
      <div className="preference-label"><strong>{tr('girru-password.settingsSet')}</strong><small>{typeof pw.changedAt === 'number' ? tr('girru-password.settingsChanged', { when: whenText(pw.changedAt) }) : tr('girru-password.settingsNever')}</small></div>
      <div className="preference-control"><button type="button" onClick={() => { setNotice(''); setOpen('change'); }}>{tr('girru-password.change')}</button></div></div>
    <div className="preference-row">
      <div className="preference-label"><strong>{tr('girru-password.recoveryRow')}</strong><small>{tr('girru-password.recoveryRowNote')}</small></div>
      <div className="preference-control"><button type="button" onClick={() => { setNotice(''); setOpen('key'); }}>{tr('girru-password.newKey')}</button></div></div>
    {notice && <p role="status" className="preference-inline-notice">{notice}</p>}
    {open === 'change' && <ChangePassword client={client} onClose={() => setOpen(null)} onForgot={() => setOpen('recover')} onDone={() => { setOpen(null); setNotice(tr('girru-password.changed')); }}/>}
    {open === 'recover' && <RecoverInSettings client={client} onClose={() => setOpen(null)} onDone={() => { setOpen(null); setNotice(tr('girru-password.changed')); }}/>}
    {open === 'key' && <NewRecoveryKey client={client} onClose={() => setOpen(null)} onKey={k => { setOpen(null); setShownKey(k); }}/>}
    {shownKey && <RecoveryKeyShown recoveryKey={shownKey} onDone={() => setShownKey('')}/>}
  </PreferenceGroup>;
}

export function ChangePassword({ client, onClose, onForgot, onDone }: { client: SessionClient; onClose: () => void; onForgot: () => void; onDone: () => void }) {
  const [current, setCurrent] = useState(''), [password, setPassword] = useState(''), [again, setAgain] = useState('');
  const { busy, problem, setProblem, run } = useSubmit();
  const submit = (e: FormEvent) => {
    if ([...password].length < 10) { e.preventDefault(); setProblem(tr('girru-password.tooShort')); return; }
    if (password !== again) { e.preventDefault(); setProblem(tr('girru-password.notSame')); return; }
    void run(e, async () => { await call(client, root + '/change', { password: current, newPassword: password }); setCurrent(''); setPassword(''); setAgain(''); onDone(); });
  };
  return <Sheet title={tr('girru-password.changeTitle')} onClose={onClose}>
    <form className="pw-form" onSubmit={submit}>
      <Field label={tr('girru-password.currentPassword')} value={current} onChange={setCurrent} autoFocus/>
      <NewPasswordFields label={tr('girru-password.newPassword')} againLabel={tr('girru-password.newAgain')} password={password} again={again} onPassword={setPassword} onAgain={setAgain}/>
      <p className="fine-print">{tr('girru-password.changeNote')}</p>
      {problem && <p role="alert" className="cp-warn">{problem}</p>}
      <div className="dk-sheet-actions">
        <button type="button" className="link-button" onClick={onForgot}>{tr('girru-password.forgot')}</button>
        <button type="button" onClick={onClose}>{tr('girru-password.cancel')}</button>
        <button type="submit" className="primary" disabled={busy || !current || !password || !again}>{busy ? tr('girru-password.working') : tr('girru-password.changeButton')}</button>
      </div>
    </form>
  </Sheet>;
}

function RecoverInSettings({ client, onClose, onDone }: { client: SessionClient; onClose: () => void; onDone: () => void }) {
  const [key, setKey] = useState(''), [password, setPassword] = useState(''), [again, setAgain] = useState('');
  const { busy, problem, setProblem, run } = useSubmit();
  const submit = (e: FormEvent) => {
    if ([...password].length < 10) { e.preventDefault(); setProblem(tr('girru-password.tooShort')); return; }
    if (password !== again) { e.preventDefault(); setProblem(tr('girru-password.notSame')); return; }
    void run(e, async () => { await call(client, root + '/recover', { recoveryKey: key, password }); setKey(''); setPassword(''); setAgain(''); onDone(); });
  };
  return <Sheet title={tr('girru-password.recoverTitle')} onClose={onClose}>
    <form className="pw-form" onSubmit={submit}>
      <p>{tr('girru-password.recoverIntro')}</p>
      <Field label={tr('girru-password.recoveryKey')} value={key} onChange={setKey} autoFocus mono/>
      <NewPasswordFields label={tr('girru-password.newPassword')} againLabel={tr('girru-password.again')} password={password} again={again} onPassword={setPassword} onAgain={setAgain}/>
      {problem && <p role="alert" className="cp-warn">{problem}</p>}
      <div className="dk-sheet-actions">
        <button type="button" onClick={onClose}>{tr('girru-password.cancel')}</button>
        <button type="submit" className="primary" disabled={busy || !key || !password || !again}>{busy ? tr('girru-password.working') : tr('girru-password.setNew')}</button>
      </div>
    </form>
  </Sheet>;
}

export function NewRecoveryKey({ client, onClose, onKey }: { client: SessionClient; onClose: () => void; onKey: (k: string) => void }) {
  const [password, setPassword] = useState('');
  const { busy, problem, run } = useSubmit();
  return <Sheet title={tr('girru-password.newKeyTitle')} onClose={onClose}>
    <form className="pw-form" onSubmit={e => void run(e, async () => { const r = await call(client, root + '/recovery-key', { password }); setPassword(''); onKey(String(r.recoveryKey)); })}>
      <p>{tr('girru-password.newKeyIntro')}</p>
      <Field label={tr('girru-password.password')} value={password} onChange={setPassword} autoFocus/>
      {problem && <p role="alert" className="cp-warn">{problem}</p>}
      <div className="dk-sheet-actions">
        <button type="button" onClick={onClose}>{tr('girru-password.cancel')}</button>
        <button type="submit" className="primary" disabled={busy || !password}>{busy ? tr('girru-password.working') : tr('girru-password.newKeyButton')}</button>
      </div>
    </form>
  </Sheet>;
}
