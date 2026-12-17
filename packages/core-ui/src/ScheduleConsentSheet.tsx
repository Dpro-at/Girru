import {useEffect,useId,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import type {SessionClient} from './session';
import {ScheduleConsentController} from './schedule-consent-controller';
import { tr, trn, dateLocale } from './i18n';
const display=(value:string)=>{const hidden=tr('schedule.hidden');return value.replace(/\[REDACTED:[a-z_]+\]/g,hidden).replace(/%5Bhidden%5D/gi,hidden);};
const timing=(expression:string)=>{const daily=/^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(expression);if(daily)return tr('schedule.dailyAt',{time:`${daily[2].padStart(2,'0')}:${daily[1].padStart(2,'0')}`});const interval=/^\*\/(\d+) \* \* \* \*$/.exec(expression);return expression==='* * * * *'?tr('schedule.everyMinute'):interval?tr('schedule.everyMinutes',{count:Number(interval[1])}):tr('schedule.customSchedule');};
function ReviewValue({value}:{value:unknown}){
 if(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===1&&(value as {hidden?:boolean}).hidden===true)return <span className="fine-print">{tr('schedule.hidden')}</span>;
 if(Array.isArray(value))return <ol>{value.map((child,index)=><li key={index}><ReviewValue value={child}/></li>)}</ol>;
 if(value&&typeof value==='object')return <dl className="schedule-consent-values">{Object.entries(value).map(([key,child])=><div key={key}><dt>{key}</dt><dd><ReviewValue value={child}/></dd></div>)}</dl>;
 return <span className="schedule-consent-text">{typeof value==='string'?display(value):value===null?tr('schedule.none'):String(value)}</span>;
}
/** Reusable sheet for the existing selected-task inspector; it never executes the task. */
export function ScheduleConsentSheet({client,jobId,jobName,action,onClose}:{client:SessionClient;jobId:string;jobName:string;action:'authorize'|'revoke';onClose:()=>void}){
 const controller=useMemo(()=>new ScheduleConsentController(client,jobId,action),[client,jobId,action]);
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot),[hours,setHours]=useState(24),[code,setCode]=useState('');
 const dialog=useRef<HTMLDialogElement>(null),codeInput=useRef<HTMLInputElement>(null),confirm=useRef<HTMLButtonElement>(null),dismiss=useRef<HTMLButtonElement>(null),title=useId(),form=useId();
 const owner=client.getSnapshot().phase==='authenticated'&&client.getSnapshot().user?.role==='owner';
 const closeRef=useRef(onClose);closeRef.current=onClose;
 const close=()=>{controller.cancel();setCode('');dialog.current?.close();closeRef.current();};
 useEffect(()=>{
  if(!owner)return;const invoker=document.activeElement,element=dialog.current;element?.showModal();void controller.load();const epoch=client.getSnapshot().epoch;
  const unsubscribe=client.subscribe(()=>{const current=client.getSnapshot();if(current.epoch!==epoch||current.phase!=='authenticated'||current.user?.role!=='owner'){controller.cancel();setCode('');element?.close();closeRef.current();}});
  return()=>{unsubscribe();controller.cancel();element?.close();if(invoker instanceof HTMLElement&&invoker.isConnected)invoker.focus();};
 },[client,controller,owner]);
 useEffect(()=>{if(state.phase==='code')codeInput.current?.focus();if(state.phase==='verified')confirm.current?.focus();if(['applied','unknown','unavailable'].includes(state.phase))dismiss.current?.focus();},[state.phase]);
 if(!owner)return null;
 const subject=state.review?.name??jobName,busy=['loading','loading-code','verifying','applying'].includes(state.phase),review=state.review;
 return <dialog ref={dialog} className="verification-sheet st-sheet schedule-consent-sheet" aria-labelledby={title} onCancel={event=>{event.preventDefault();close();}}>
  <h3 id={title}>{action==='authorize'?tr('schedule.allowThisScheduleToRun'):tr('schedule.takeBackThePermission')}</h3>
  <p className="approval-verification-tool">{subject}</p>
  <ol className="st-steps" aria-label={tr('schedule.steps')}>{(action==='authorize'?['schedule.stepCheck','schedule.stepHowLong','schedule.stepYourCode']:['schedule.stepCheck','schedule.stepYourCode']).map((label,index,list)=>{const at=['code','verifying','verified','applying','applied'].includes(state.phase)?list.length-1:0;return <li key={label} aria-current={index===at?'step':undefined} data-done={index<at||undefined}><span>{index<at?'✓':index+1}</span>{tr(label)}</li>;})}</ol>
  {review&&<div className="schedule-consent-review"><dl className="schedule-consent-facts"><dt>{tr('schedule.to')}</dt><dd><ReviewValue value={review.actionType==='api-call'?review.action.url:review.action.to}/></dd><dt>{tr('schedule.does')}</dt><dd>{review.actionType==='api-call'?tr('schedule.callsAService'):tr('schedule.sendsAMessage')}</dd><dt>{tr('schedule.when')}</dt><dd>{timing(review.cronExpression)} · {review.timeZone}</dd></dl>
   <details><summary>{tr('schedule.everythingThatWillRun')}</summary><ReviewValue value={review.action}/><p className="fine-print">{trn('schedule.schedulePattern', { cronExpression: review.cronExpression })}</p></details>{review.maskedFields.length>0&&<p className="fine-print">{tr('schedule.credentialsAndSensitiveValuesAre')}</p>}
  </div>}
  {state.phase==='review'&&action==='authorize'&&<div className="st-field schedule-consent-duration"><span>{tr('schedule.forHowLong')}</span><div className="st-seg" role="radiogroup" aria-label={tr('schedule.permissionDuration')}>{([[1,'1 hour'],[24,'1 day'],[168,'1 week']] as const).map(([value,label])=><label key={value} data-on={hours===value||undefined}><input type="radio" name={form+'-hours'} checked={hours===value} onChange={()=>{setHours(value);void controller.load(value);}}/>{label}</label>)}</div></div>}
  {state.expiresAt&&<p className="fine-print">{trn('schedule.allowedUntil', { value2: new Date(state.expiresAt).toLocaleString(dateLocale()) })}</p>}
  {action==='authorize'?<p className="fine-print">{tr('schedule.thePermissionCoversExactlyWhat')}</p>:<p>{tr('schedule.futureRunsStopUntilYou')}</p>}
  {busy&&<p role="status">{state.phase==='applying'?tr('schedule.savingPermission'):state.phase==='verifying'?tr('schedule.checkingCode'):state.phase==='loading-code'?tr('schedule.preparingVerification'):tr('schedule.loadingReviewedAction')}</p>}
  {state.notice&&<p role="alert">{state.notice==='refused'?tr('schedule.codeRefusedCheckYourAuthenticator'):state.notice==='limited'?tr('schedule.tooManyAttemptsCloseThis'):state.notice==='expired'?tr('schedule.verificationExpiredCloseThisWindow'):tr('schedule.permissionUnavailableCloseThisWindow')}</p>}
  {(state.phase==='code'||state.phase==='verifying')&&<form id={form} onSubmit={event=>{event.preventDefault();const submitted=code;setCode('');void controller.verify(submitted);}}><fieldset disabled={state.phase==='verifying'}><label>{tr('schedule.codeFromYourApp')}<input ref={codeInput} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required maxLength={6} value={code} onChange={event=>setCode(event.target.value.trim())}/></label><p className="fine-print">{tr('schedule.verifyingTheCodeDoesNot')}</p></fieldset></form>}
  {state.phase==='verified'&&<p role="status">{tr('schedule.codeAccepted')} {action==='authorize'?tr('schedule.allow'):tr('schedule.takeBackThePermissionFor')} {tr('schedule.exactlyWhatYouChecked')}</p>}
  {state.phase==='applied'&&<p role="status">{action==='authorize'?tr('schedule.allowed'):tr('schedule.permissionTakenBack')}</p>}
  {state.phase==='unknown'&&<div role="alert"><p>{tr('schedule.theResultCouldNotBe')}</p>{state.readback&&<p className="fine-print">{tr('schedule.currentPermission')} {state.readback==='authorized'?'active':state.readback==='authorization_required'?tr('schedule.authorizationRequired'):tr('schedule.notRequired')}{tr('schedule.thisDoesNotConfirmThe')}</p>}</div>}
  <div className="actions st-sheet-actions"><button ref={dismiss} type="button" onClick={close}>{state.phase==='applied'?tr('schedule.done'):tr('schedule.cancel')}</button>
   {state.phase==='review'&&<button type="button" className="primary" onClick={()=>void controller.startVerification()}>{tr('schedule.next')}</button>}
   {(state.phase==='code'||state.phase==='verifying')&&<button form={form} type="submit" className="primary" disabled={state.phase==='verifying'}>{tr('schedule.checkCode')}</button>}
   {state.phase==='verified'&&<button ref={confirm} type="button" className="primary" onClick={()=>void controller.apply()}>{action==='authorize'?tr('schedule.allowFor', { value: String(hours===1?'1 hour':hours===24?'1 day':'1 week') }):tr('schedule.takeBack')}</button>}
  </div>
 </dialog>;
}
