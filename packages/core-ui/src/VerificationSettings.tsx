import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import type {SessionClient} from './session';
import {VerificationController} from './verification-controller';
import {PreferenceGroup} from './Preferences';
import {UiIcon} from './ui-icons';
import { tr } from './i18n';
const notices={refused:'settings.verificationRefused',limited:'settings.verificationTooManyAttempts',expired:'settings.verificationSetupExpired',unknown:'settings.verificationOutcomeUnknown'};
/** Settings › Account › Two-step sign-in (ST2): the state in place, turning it on or off in a small sheet (ST11, ST12). */
export function VerificationSettings({client}:{client:SessionClient}){
 const controller=useMemo(()=>new VerificationController(client),[client]);
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 const [sheet,setSheet]=useState<'on'|'off'|'codes'|null>(null),[checked,setChecked]=useState(false);
 const guest=client.getSnapshot().user?.role==='guest';
 useEffect(()=>{if(guest)return;setChecked(true);void controller.load();return()=>controller.cancel();},[controller,guest]);
 if(guest)return null;
 const ready=state.phase==='ready'&&state.enabled!==undefined;
 return <PreferenceGroup title={tr('settings.twoStepSignIn')}><div className="preference-row">
  <span className="preference-icon" data-on={state.enabled?'true':undefined}><UiIcon name="shield" size={18}/></span>
  <div className="preference-label"><strong>{!checked||state.phase==='loading'?tr('settings.checkingVerification'):state.phase==='unavailable'?tr('settings.couldNotCheckTwoStep'):state.enabled?tr('settings.onYourAuthenticatorApp'):tr('settings.offSignInUsesYour')}</strong><small>{state.enabled?tr('settings.neededForApprovalsWithA'):tr('settings.addACodeFromAn')}</small></div>
  <div className="preference-control">{state.phase==='unavailable'?<button type="button" onClick={()=>void controller.load()}>{tr('settings.checkAgain')}</button>:<button type="button" disabled={!ready} onClick={()=>setSheet(state.enabled?'off':'on')}>{state.enabled?tr('settings.turnOff'):tr('settings.turnOn')}</button>}</div>
 </div>
 {state.enabled&&<div className="preference-row"><span className="preference-icon"><UiIcon name="key" size={18}/></span><div className="preference-label"><strong>{tr('settings.recoveryCodes')}{state.recoveryLeft!==undefined?tr('settings.of8Left', { recoveryLeft: String(state.recoveryLeft) }):''}</strong><small>{state.recoveryLeft===0?tr('settings.noneLeftMakeNewOnes'):tr('settings.eachOneSignsYouIn')}</small></div><div className="preference-control"><button type="button" disabled={!ready} onClick={()=>setSheet('codes')}>{tr('settings.newCodes')}</button></div></div>}
 {sheet==='codes'&&<RecoveryCodesSheet controller={controller} onClose={()=>{setSheet(null);controller.forgetCodes();void controller.load();}}/>}
 {(sheet==='on'||sheet==='off')&&<TwoStepSheet controller={controller} mode={sheet} onClose={()=>{setSheet(null);void controller.load();}}/>}</PreferenceGroup>;
}
function TwoStepSheet({controller,mode,onClose}:{controller:VerificationController;mode:'on'|'off';onClose:()=>void}){
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 const dialog=useRef<HTMLDialogElement>(null),[password,setPassword]=useState(''),[code,setCode]=useState(''),[copied,setCopied]=useState(false);
 useEffect(()=>{const element=dialog.current;element?.showModal();return()=>element?.close();},[]);
 const close=()=>{setPassword('');setCode('');dialog.current?.close();onClose();};
 const busy=state.phase==='working',setup=state.setup;
 // With the key shown, adding it to the app and typing its code happen on one screen.
 const step=mode==='off'?-1:setup?1:0;
 const submit=()=>{const p=password,c=code;setPassword('');setCode('');void controller.act(mode==='off'?'disable':setup?'confirm':'enroll',p,c);};
 const copy=async()=>{if(!setup)return;try{await navigator.clipboard.writeText(setup.secret);setCopied(true);}catch{setCopied(false);}};
 return <dialog ref={dialog} className="verification-sheet st-sheet" aria-labelledby="two-step-title" onCancel={event=>{event.preventDefault();close();}}>
  <h3 id="two-step-title">{mode==='off'?tr('settings.turnOffTwoStepSign'):tr('settings.turnOnTwoStepSign')}</h3>
  {mode==='on'&&<ol className="st-steps" aria-label={tr('settings.steps')}>{['settings.verificationStepPassword','settings.verificationStepAddToYourApp','settings.verificationStepCode'].map((s,i)=><li key={s} aria-current={i===step||setup&&i===2?'step':undefined} data-done={i<step||undefined}><span>{i<step?'✓':i+1}</span>{tr(s)}</li>)}</ol>}
  {mode==='off'&&<p>{tr('settings.approvalsWithACodeApproval')}</p>}
  {state.phase==='unavailable'?<p role="alert">{tr('settings.twoStepSignInCould')}</p>:<>
   {state.notice&&<p role="alert">{tr(notices[state.notice])}</p>}
   {setup&&<section className="st-key" aria-label={tr('settings.authenticatorSetup')}><p>{tr('settings.addThisKeyInYour')}</p><div className="st-key-row"><code className="verification-setup-key">{setup.secret}</code><button type="button" onClick={()=>void copy()}><UiIcon name={copied?'check':'copy'} size={14}/>{copied?tr('settings.copied'):tr('settings.copy')}</button></div><p className="fine-print">{tr('settings.keepItPrivateItWorks')}</p></section>}
   <form id="two-step-form" onSubmit={event=>{event.preventDefault();submit();}}><fieldset disabled={busy}>
    <label htmlFor="verification-settings-password">{setup?tr('settings.yourPasswordAgain'):tr('settings.password')}</label><input id="verification-settings-password" autoFocus type="password" autoComplete="current-password" required maxLength={1024} value={password} onChange={event=>setPassword(event.target.value)}/>
    {(mode==='off'||setup)&&<><label htmlFor="verification-settings-code">{tr('settings.codeFromYourApp')}</label><input id="verification-settings-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required maxLength={6} value={code} onChange={event=>setCode(event.target.value.trim())}/></>}
   </fieldset></form>
   {busy&&<p role="status">{tr('settings.checking')}</p>}
  </>}
  <div className="st-sheet-actions"><span className="fine-print">{mode==='off'||setup?tr('settings.everyDeviceSignsOutAt'):''}</span><button type="button" onClick={close}>{mode==='off'?tr('settings.keepItOn'):tr('settings.cancel')}</button>{state.phase!=='unavailable'&&<button type="submit" form="two-step-form" className={mode==='off'?'danger':'primary'} disabled={busy}>{mode==='off'?tr('settings.turnOff2'):setup?tr('settings.turnOn2'):tr('settings.next')}</button>}</div>
 </dialog>;
}
/** ST11b: new recovery codes after the password and a code; shown once, kept only in memory. */
function RecoveryCodesSheet({controller,onClose}:{controller:VerificationController;onClose:()=>void}){
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 const dialog=useRef<HTMLDialogElement>(null),[password,setPassword]=useState(''),[code,setCode]=useState(''),[saved,setSaved]=useState(false),[copied,setCopied]=useState(false);
 useEffect(()=>{const element=dialog.current;element?.showModal();return()=>element?.close();},[]);
 const close=()=>{setPassword('');setCode('');dialog.current?.close();onClose();};
 const codes=state.codes,busy=state.phase==='working';
 const copy=async()=>{if(!codes)return;try{await navigator.clipboard.writeText(codes.join('\n'));setCopied(true);}catch{setCopied(false);}};
 return <dialog ref={dialog} className="verification-sheet st-sheet" aria-labelledby="recovery-title" onCancel={event=>{event.preventDefault();if(!codes||saved)close();}}>
  <h3 id="recovery-title">{codes?tr('settings.saveYourNewRecoveryCodes'):tr('settings.makeNewRecoveryCodes')}</h3>
  {codes?<>
   <p>{tr('settings.eachCodeSignsYouIn')}</p>
   <ol className="st-recovery-codes" aria-label={tr('settings.recoveryCodes')}>{codes.map(c=><li key={c}><code>{c}</code></li>)}</ol>
   <div className="st-key-row"><span className="fine-print">{tr('settings.theyAreShownOnlyNow')}</span><button type="button" onClick={()=>void copy()}><UiIcon name={copied?'check':'copy'} size={14}/>{copied?tr('settings.copied'):tr('settings.copyAll')}</button></div>
   <label className="check"><input type="checkbox" checked={saved} onChange={e=>setSaved(e.target.checked)}/>{tr('settings.iHaveSavedTheseCodes')}</label>
   <div className="st-sheet-actions"><span/><button type="button" className="primary" disabled={!saved} onClick={close}>{tr('settings.done')}</button></div>
  </>:<>
   <p>{tr('settings.yourOldCodesStopWorking')}</p>
   {state.phase==='unavailable'?<p role="alert">{tr('settings.twoStepSignInCould')}</p>:<>
    {state.notice&&<p role="alert">{tr(notices[state.notice])}</p>}
    <form id="recovery-form" onSubmit={event=>{event.preventDefault();const p=password,c=code;setPassword('');setCode('');void controller.newRecoveryCodes(p,c);}}><fieldset disabled={busy}>
     <label htmlFor="recovery-password">{tr('settings.password')}</label><input id="recovery-password" autoFocus type="password" autoComplete="current-password" required maxLength={1024} value={password} onChange={e=>setPassword(e.target.value)}/>
     <label htmlFor="recovery-code">{tr('settings.codeFromYourApp')}</label><input id="recovery-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required maxLength={6} value={code} onChange={e=>setCode(e.target.value.trim())}/>
    </fieldset></form>{busy&&<p role="status">{tr('settings.checking')}</p>}</>}
   <div className="st-sheet-actions"><span/><button type="button" onClick={close}>{tr('settings.cancel')}</button>{state.phase!=='unavailable'&&<button type="submit" form="recovery-form" className="primary" disabled={busy}>{tr('settings.makeNewCodes')}</button>}</div>
  </>}
 </dialog>;
}
