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
import { tr } from './i18n';
import { call, computerAccountWords, useAccountStatus } from './ComputerJoin';

const root = '/api/computers/account/password';
const noClose = () => {};

function Field({ label, value, onChange, hint, autoFocus, mono }: { label: string; value: string; onChange: (v: string) => void; hint?: string; autoFocus?: boolean; mono?: boolean }) {
  return <label className="pw-field">{label}
    <input type={mono ? 'text' : 'password'} value={value} autoFocus={autoFocus} autoComplete={mono ? 'off' : 'new-password'} spellCheck={false} className={mono ? 'pw-mono' : undefined} onChange={e => onChange(e.target.value)}/>
    {hint && <small className="fine-print">{hint}</small>}
  </label>;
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

function useSubmit() {
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  const run = async (e: FormEvent, work: () => Promise<void>) => { e.preventDefault(); if (busy) return; setBusy(true); setProblem(''); try { await work(); } catch (err) { setProblem(computerAccountWords((err as Error).message)); } finally { setBusy(false); } };
  return { busy, problem, setProblem, run };
}

export function SetPassword({ client, onSet }: { client: SessionClient; onSet: (key: string) => void }) {
  const [password, setPassword] = useState(''), [again, setAgain] = useState('');
  const { busy, problem, setProblem, run } = useSubmit();
  const submit = (e: FormEvent) => {
    if ([...password].length < 10) { e.preventDefault(); setProblem(tr('girru-password.tooShort')); return; }
    if (password !== again) { e.preventDefault(); setProblem(tr('girru-password.notSame')); return; }
    void run(e, async () => { const r = await call(client, root + '/set', { password, confirmed: true }); setPassword(''); setAgain(''); onSet(String(r.recoveryKey)); });
  };
  return <Sheet title={tr('girru-password.protectTitle')} onClose={noClose}>
    <form className="pw-form" onSubmit={submit}>
      <p>{tr('girru-password.protectIntro')}</p>
      <Field label={tr('girru-password.password')} value={password} onChange={setPassword} autoFocus/>
      <Field label={tr('girru-password.again')} value={again} onChange={setAgain} hint={tr('girru-password.rule')}/>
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

export function OpenWithPassword({ client }: { client: SessionClient }) {
  const [mode, setMode] = useState<'password' | 'recovery'>('password');
  const [password, setPassword] = useState(''), [key, setKey] = useState(''), [again, setAgain] = useState('');
  const { busy, problem, setProblem, run } = useSubmit();
  if (mode === 'recovery') {
    const submit = (e: FormEvent) => {
      if ([...password].length < 10) { e.preventDefault(); setProblem(tr('girru-password.tooShort')); return; }
      if (password !== again) { e.preventDefault(); setProblem(tr('girru-password.notSame')); return; }
      void run(e, async () => { await call(client, root + '/recover', { recoveryKey: key, password }); setPassword(''); setAgain(''); setKey(''); });
    };
    return <Sheet title={tr('girru-password.recoverTitle')} onClose={noClose}>
      <form className="pw-form" onSubmit={submit}>
        <p>{tr('girru-password.recoverIntro')}</p>
        <Field label={tr('girru-password.recoveryKey')} value={key} onChange={setKey} autoFocus mono/>
        <Field label={tr('girru-password.newPassword')} value={password} onChange={setPassword}/>
        <Field label={tr('girru-password.again')} value={again} onChange={setAgain} hint={tr('girru-password.rule')}/>
        {problem && <p role="alert" className="cp-warn">{problem}</p>}
        <div className="dk-sheet-actions">
          <button type="button" onClick={() => { setMode('password'); setProblem(''); }}>{tr('girru-password.back')}</button>
          <button type="submit" className="primary" disabled={busy || !key || !password || !again}>{busy ? tr('girru-password.working') : tr('girru-password.setNew')}</button>
        </div>
      </form>
    </Sheet>;
  }
  return <Sheet title={tr('girru-password.openTitle')} onClose={noClose}>
    <form className="pw-form" onSubmit={e => void run(e, async () => { await call(client, root + '/unlock', { password }); setPassword(''); })}>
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
