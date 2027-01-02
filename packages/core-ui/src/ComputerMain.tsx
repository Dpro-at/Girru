import {useEffect, useRef, useState} from 'react';
import type {SessionClient} from './session';
import {Sheet} from './desktop-ui';
import {UiIcon} from './ui-icons';
import {GoogleMark} from './GoogleMark';
import {computerAccountWords} from './ComputerJoin';
import {freshGoogle} from './ComputerActions';
import {people} from './ComputerPeople';
import type {MainView} from './orbit-state';
import {tr} from './i18n';

const words = (code: string) => code === 'account_main_unavailable' ? tr('orbit.mainUnavailable') : code === 'account_main_second_required' ? tr('orbit.mainSecondRequired') : computerAccountWords(code);

/**
 * The main computer is where friends' messages and tasks arrive. Changing it needs two things: a fresh Google
 * sign-in, and the two-step code or the Girru password. Every one of your computers is told.
 */
export function MainComputerSheet({client, target, main, onSettings, onClose, onDone}: {client: SessionClient; target: {deviceId: string; name: string}; main: MainView; onSettings: () => void; onClose: () => void; onDone: (view: MainView) => void}) {
  const [step, setStep] = useState<'google' | 'proof'>('google'), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [proof, setProof] = useState('');
  const live = useRef(true); useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const code = main.second === 'code', full = code ? proof.length === 6 : proof.length > 0;
  const google = async () => { setBusy(true); setProblem(''); try { await freshGoogle(client, () => live.current); if (live.current) setStep('proof'); } catch { if (live.current) setProblem(tr('orbit.googleDidNotConfirm')); } finally { if (live.current) setBusy(false); } };
  const choose = async () => {
    if (!full || busy) return;
    setBusy(true); setProblem('');
    try { onDone(await people(client, {action: 'choose-main', deviceId: target.deviceId, confirmed: true, ...(code ? {code: proof} : {password: proof})}) as MainView); }
    catch (e) { const c = (e as Error).message; if (!live.current) return; if (c === 'account_fresh_google_required') setStep('google'); setProblem(words(c)); setProof(''); setBusy(false); }
  };
  return <Sheet title={tr('orbit.makeMainTitle', {name: target.name})} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('orbit.cancel')}</button>
    {!main.second ? <button type="button" className="primary" onClick={() => { onClose(); onSettings(); }}>{tr('orbit.openSettings')}</button>
      : step === 'google' ? <button type="button" className="primary google-button" disabled={busy} onClick={() => void google()}><GoogleMark/>{busy ? tr('orbit.waitingForGoogle') : tr('orbit.confirmWithGoogle')}</button>
      : <button type="button" className="primary" disabled={busy || !full} onClick={() => void choose()}>{tr('orbit.makeMain')}</button>}</>}>
    <p>{tr('orbit.makeMainText')}</p>
    <p className="fine-print"><UiIcon name="info" size={13}/> {tr('orbit.oldMessagesStay')}</p>
    {!main.second ? <p role="status">{tr('orbit.mainSecondRequired')}</p>
      : step === 'proof' && <label className="phone-field"><span>{code ? tr('orbit.twoStepCode') : tr('orbit.girruPassword')}</span><input key={main.second} autoFocus type={code ? 'text' : 'password'} inputMode={code ? 'numeric' : undefined} autoComplete={code ? 'one-time-code' : 'current-password'} maxLength={code ? 6 : 256} value={proof} onChange={e => setProof(code ? e.target.value.replace(/\D/g, '') : e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void choose(); }}/></label>}
    {problem && <p role="status">{problem}</p>}
  </Sheet>;
}
