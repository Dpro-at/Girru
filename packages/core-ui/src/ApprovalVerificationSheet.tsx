import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import type {SessionClient} from './session';
import {ApprovalVerificationController} from './approval-verification-controller';
import { tr, trn } from './i18n';
/** Board AP2a: six code boxes; the code is checked as soon as six digits are typed, then one explicit "Allow once". */
/** `inline` (APPROVAL-CALM-01): the same six boxes drawn inside the calm box instead of a separate sheet. */
export function ApprovalVerificationSheet({client,id,paramsHash,toolName,onClose,onApprove,inline}:{client:SessionClient;id:string;paramsHash:string;toolName:string;onClose:()=>void;onApprove:(receipt:string)=>void;inline?:boolean}){
 const controller=useMemo(()=>new ApprovalVerificationController(client,id,paramsHash),[client,id,paramsHash]);
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot),dialog=useRef<HTMLDialogElement|null>(null),[code,setCode]=useState('');
 useEffect(()=>{const element=dialog.current;if(!inline)element?.showModal();void controller.start();return()=>{controller.cancel();element?.close();};},[controller]);
 const close=()=>{controller.cancel();setCode('');dialog.current?.close();onClose();};
 const closeRef=useRef(close);closeRef.current=close;
 useEffect(()=>{const epoch=client.getSnapshot().epoch;return client.subscribe(()=>{const current=client.getSnapshot();if(current.epoch!==epoch||current.phase!=='authenticated')closeRef.current();});},[client,controller]);
 const submit=(value:string)=>{if(!/^[0-9]{6}$/.test(value)||state.phase!=='code')return;setCode('');void controller.verify(value);};
 const body=<>
  {inline?<p className="approval-verification-tool">{tr('approval.typeTheCodeFromYour')}</p>:<><h3 id="approval-verification-title">{tr('approval.confirmWithYourCode')}</h3><p className="approval-verification-tool">{trn('approval.oneTime', { toolName: toolName })}</p></>}
  {(state.phase==='loading'||state.phase==='verifying')&&<p role="status">{state.phase==='loading'?tr('approval.gettingReady'):tr('approval.checkingTheCode')}</p>}
  {state.notice&&<p role="alert">{state.notice==='refused'?tr('approval.thatCodeDidNotWork'):state.notice==='limited'?tr('approval.tooManyTriesWaitA'):state.notice==='expired'?tr('approval.thisTookTooLongClose'):tr('approval.checkingCodesIsNotPossible')}</p>}
  {(state.phase==='code'||state.phase==='verifying')&&<form id="approval-verification-form" onSubmit={event=>{event.preventDefault();submit(code);}}><fieldset disabled={state.phase==='verifying'}><label htmlFor="approval-verification-code" className="code-boxes"><span className="sr-only">{tr('approval.codeFromYourAuthenticatorApp')}</span><input id="approval-verification-code" autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required maxLength={6} value={code} onChange={event=>{const v=event.target.value.replace(/\D/g,'').slice(0,6);setCode(v);if(v.length===6)submit(v);}}/>{[0,1,2,3,4,5].map(i=><span key={i} className="code-box" data-active={i===Math.min(code.length,5)||undefined} aria-hidden="true">{code[i]??''}</span>)}</label><p className="fine-print">{tr('approval.fromYourAuthenticatorAppThe')}</p></fieldset></form>}
  {state.phase==='verified'&&<p role="status">{tr('approval.codeAcceptedAllowThisRequest')}</p>}
  <div className="actions">
   <button type="button" onClick={close}>{tr('approval.cancel')}</button>
   {(state.phase==='code'||state.phase==='verifying')&&<button form="approval-verification-form" type="submit" className="primary" disabled={state.phase==='verifying'||code.length!==6}>{tr('approval.checkCode')}</button>}
   {state.phase==='verified'&&<button type="button" className="primary" autoFocus onClick={()=>{const receipt=controller.takeReceipt();if(!receipt)return;dialog.current?.close();onApprove(receipt);}}>{tr('approval.allowOnce')}</button>}
  </div>
 </>;
 return inline?<div className="verification-inline" role="group" aria-label={tr('approval.confirmWithYourCode')} onKeyDown={event=>{if(event.key==='Escape'){event.stopPropagation();close();}}}>{body}</div>
  :<dialog ref={dialog} className="verification-sheet code-sheet" aria-labelledby="approval-verification-title" onCancel={event=>{event.preventDefault();close();}}>{body}</dialog>;
}
