import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import type {SessionClient} from './session';
import {ReviewerProofController,type ReviewerProofTarget} from './reviewer-proof-controller';
import { tr } from './i18n';
// The caller names the final action in English; the button shows it in the chosen language.
const FINAL_LABEL={"Record decision":"settings.finalRecordDecision","Activate rule":"settings.finalActivateRule","Withdraw rule":"settings.finalWithdrawRule","Turn on":"settings.finalTurnOn","Turn off":"settings.finalTurnOff"} as const;
export function ReviewerVerificationSheet({client,target,subject,finalLabel,onClose,onConfirm}:{client:SessionClient;target:ReviewerProofTarget;subject:string;finalLabel:'Record decision'|'Activate rule'|'Withdraw rule'|'Turn on'|'Turn off';onClose:()=>void;onConfirm:(receipt:string)=>void}){
 const controller=useMemo(()=>new ReviewerProofController(client,target),[client,target]);
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot),dialog=useRef<HTMLDialogElement>(null),[code,setCode]=useState('');
 useEffect(()=>{const element=dialog.current;element?.showModal();void controller.start();return()=>{controller.cancel();element?.close();};},[controller]);
 const close=()=>{controller.cancel();setCode('');dialog.current?.close();onClose();};
 const closeRef=useRef(close);closeRef.current=close;
 useEffect(()=>{const epoch=client.getSnapshot().epoch;return client.subscribe(()=>{const current=client.getSnapshot();if(current.epoch!==epoch||current.phase!=='authenticated')closeRef.current();});},[client,controller]);
 return <dialog ref={dialog} className="verification-sheet" aria-labelledby="reviewer-verification-title" onCancel={event=>{event.preventDefault();close();}}>
  <h3 id="reviewer-verification-title">{tr('settings.verifyThisDecision')}</h3><p className="approval-verification-tool">{subject}</p>
  {(state.phase==='loading'||state.phase==='verifying')&&<p role="status">{state.phase==='loading'?tr('settings.preparingVerification'):tr('settings.checkingCode')}</p>}
  {state.notice&&<p role="alert">{state.notice==='refused'?tr('settings.codeRefusedCheckYourAuthenticator'):state.notice==='limited'?tr('settings.tooManyAttemptsWaitBefore'):state.notice==='expired'?tr('settings.verificationExpiredCloseThisWindow'):tr('settings.verificationUnavailableCloseThisWindow')}</p>}
  {(state.phase==='code'||state.phase==='verifying')&&<form id="reviewer-verification-form" onSubmit={event=>{event.preventDefault();const submitted=code;setCode('');void controller.verify(submitted);}}><fieldset disabled={state.phase==='verifying'}><label htmlFor="reviewer-verification-code">{tr('settings.authenticatorCode')}</label><input id="reviewer-verification-code" autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required maxLength={6} value={code} onChange={event=>setCode(event.target.value.trim())}/><p className="fine-print">{tr('settings.verificationAloneRecordsNothing')}</p></fieldset></form>}
  {state.phase==='verified'&&<p role="status">{tr('settings.verifiedConfirmThisReviewedDecision')}</p>}
  <div className="actions">
   {(state.phase==='code'||state.phase==='verifying')&&<button form="reviewer-verification-form" type="submit" className="primary" disabled={state.phase==='verifying'}>{tr('settings.verifyCode')}</button>}
   {state.phase==='verified'&&<button type="button" className="primary" autoFocus onClick={()=>{const receipt=controller.takeReceipt();if(!receipt)return;dialog.current?.close();onConfirm(receipt);}}>{tr(FINAL_LABEL[finalLabel])}</button>}
   <button type="button" onClick={close}>{tr('settings.cancel')}</button>
  </div>
 </dialog>;
}
