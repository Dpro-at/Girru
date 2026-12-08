import {useEffect,useId,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import type {SessionClient} from './session';
import type {ChannelEntry} from './agent-connect-contract.js';
import {AGENT_CONNECT_PATH} from './agent-connect-contract.js';
import {ScheduledDefinitionController} from './scheduled-definition-controller';
import {scheduleDraft,scheduleDraftChanges,scheduleDeliveryReplacement,type ScheduleDraft} from './scheduled-definition-form';
import {UiIcon} from './ui-icons';
import { tr, trn } from './i18n';
const blankAction={method:'GET',url:'',channelId:'',to:'',content:'',replaceHeaders:false,headers:'',replaceBody:false,body:'',replaceOptions:false,options:''};
/** Edits one task definition. Saving never enables, authorizes or runs it. */
export function ScheduledDefinitionSheet({client,jobId,creating=false,onClose,onOpenConnections}:{client:SessionClient;jobId:string;creating?:boolean;onClose:()=>void;onOpenConnections?:()=>void}){
 const controller=useMemo(()=>new ScheduledDefinitionController(client,jobId,creating),[client,jobId,creating]);
 const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 const [draft,setDraft]=useState(()=>scheduleDraft(null)),[notice,setNotice]=useState(''),[channels,setChannels]=useState<ChannelEntry[]>([]),[catalog,setCatalog]=useState<'loading'|'ready'|'unavailable'>('loading');
 const dialog=useRef<HTMLDialogElement>(null),name=useRef<HTMLInputElement>(null),dismiss=useRef<HTMLButtonElement>(null),title=useId(),form=useId();
 const closeRef=useRef(onClose);closeRef.current=onClose;
 const owner=client.getSnapshot().phase==='authenticated'&&client.getSnapshot().user?.role==='owner';
 function close(){controller.cancel();setDraft(scheduleDraft(null));setChannels([]);setNotice('');dialog.current?.close();closeRef.current();}
 useEffect(()=>{
  if(!owner)return;const invoker=document.activeElement,element=dialog.current,epoch=client.getSnapshot().epoch;let disposed=false;
  element?.showModal();void controller.load();
  void client.request({method:'GET',path:AGENT_CONNECT_PATH+'/catalog'}).then(response=>{if(disposed)return;const value=response.body as {channels?:ChannelEntry[]};if(response.status!==200||!Array.isArray(value.channels)){setCatalog('unavailable');return;}setChannels(value.channels.filter(channel=>channel.configured));setCatalog('ready');}).catch(()=>{if(!disposed)setCatalog('unavailable');});
  const unsubscribe=client.subscribe(()=>{const current=client.getSnapshot();if(current.epoch!==epoch||current.phase!=='authenticated'||current.user?.role!=='owner'){controller.cancel();setDraft(scheduleDraft(null));setChannels([]);setNotice('');element?.close();closeRef.current();}});
  return()=>{disposed=true;unsubscribe();controller.cancel();element?.close();if(invoker instanceof HTMLElement&&invoker.isConnected)invoker.focus();};
 },[client,controller,owner]);
 useEffect(()=>{if(state.phase==='ready'&&!state.notice){setDraft(scheduleDraft(state.review));setNotice('');name.current?.focus();}if(['saved','unknown','unavailable'].includes(state.phase))dismiss.current?.focus();},[state.phase,state.review]);
 const ready=state.phase==='ready',review=state.review,full=!review||draft.actionType!==review.actionType,replacing=full||draft.replaceAction;
 const update=<K extends keyof ScheduleDraft>(key:K,value:ScheduleDraft[K])=>{setDraft(current=>({...current,[key]:value}));setNotice('');};
 function submit(){if(!ready)return;try{const changes=scheduleDraftChanges(jobId,draft,review);if(!Object.keys(changes).length){setNotice(tr('schedule.noChangesToSave'));return;}setNotice('');void controller.save(changes);}catch(error){setNotice(error instanceof Error?error.message:tr('schedule.checkTheChangedFields'));}}
 if(!owner)return null;
 return <dialog ref={dialog} className="verification-sheet st-sheet schedule-editor-sheet" aria-labelledby={title} onCancel={event=>{event.preventDefault();close();}} onKeyDown={event=>{if((event.metaKey||event.ctrlKey)&&event.key==='Enter'){event.preventDefault();submit();}}}>
  <h3 id={title}>{creating?tr('schedule.newSchedule'):tr('schedule.editSchedule')}</h3>
  <div className="schedule-editor-content">
   {['closed','loading'].includes(state.phase)&&<p role="status">{tr('schedule.loadingTask')}</p>}
   {['ready','saving','conflict'].includes(state.phase)&&<form id={form} onSubmit={event=>{event.preventDefault();submit();}}><fieldset disabled={!ready}>
    <label>{tr('schedule.name')}<input ref={name} required maxLength={200} value={draft.name} onChange={event=>update('name',event.target.value)}/></label>
    <div className="st-field"><span>{tr('schedule.whatItDoes')}</span><div className="st-kinds" role="radiogroup" aria-label={tr('schedule.whatItDoes')}>{([['send-message','schedule.kindSendAMessage','schedule.kindSendAMessageHint','send'],['api-call','schedule.kindCallAService','schedule.kindCallAServiceHint','globe']] as const).map(([value,label,text,icon])=><label key={value} className="st-kind" data-on={draft.actionType===value||undefined}><input type="radio" name={form+'-kind'} checked={draft.actionType===value} onChange={()=>{setDraft(current=>({...current,...blankAction,actionType:value,replaceAction:true}));setNotice('');}}/><UiIcon name={icon} size={16}/><span><strong>{tr(label)}</strong><small>{tr(text)}</small></span></label>)}</div></div>
    <div className="schedule-editor-pair"><div className="st-field"><span>{tr('schedule.howOften')}</span><div className="st-seg" role="radiogroup" aria-label={tr('schedule.repeat')}>{([...(review?[['unchanged','schedule.repeatAsNow']]:[]),['daily','schedule.repeatEveryDay'],['weekly','schedule.repeatEveryWeek'],['custom','schedule.repeatCustom']] as [ScheduleDraft['recurrence'],string][]).map(([value,label])=><label key={value} data-on={draft.recurrence===value||undefined}><input type="radio" name={form+'-repeat'} checked={draft.recurrence===value} onChange={()=>update('recurrence',value)}/>{tr(label)}</label>)}</div></div>
     {['daily','weekly'].includes(draft.recurrence)&&<label>{tr('schedule.time')}<input type="time" required value={draft.time} onChange={event=>update('time',event.target.value)}/></label>}</div>
    {draft.recurrence==='weekly'&&<label>{tr('schedule.day')}<select value={draft.weekday} onChange={event=>update('weekday',event.target.value)}>{['schedule.sunday','schedule.monday','schedule.tuesday','schedule.wednesday','schedule.thursday','schedule.friday','schedule.saturday'].map((day,index)=><option value={index} key={day}>{tr(day)}</option>)}</select></label>}
    <p className="fine-print">{review?tr('schedule.serverTime', { timeZone: String(review.timeZone) }):tr('schedule.usesTheServerSTime')}</p>
    {review&&!full&&<div className="schedule-editor-existing"><p className="fine-print">{trn('schedule.currentDestination', { replace: String(review.actionType==='api-call'?review.action.url:review.action.to).replace(/%5Bhidden%5D/gi,'Hidden').replace(/\[REDACTED:[a-z_]+\]/gi,'Hidden') })}</p><label className="schedule-editor-toggle"><input type="checkbox" checked={draft.replaceAction} onChange={event=>setDraft(current=>scheduleDeliveryReplacement(current,event.target.checked))}/>{tr('schedule.replaceDestinationAndDelivery')}</label><p className="fine-print">{tr('schedule.unchangedDeliveryDetailsAndHidden')}</p></div>}
    {replacing&&(draft.actionType==='api-call'?<label>{tr('schedule.destination')}<input type="url" required autoComplete="off" maxLength={2048} value={draft.url} placeholder={tr('schedule.serviceAddress')} onChange={event=>update('url',event.target.value)}/></label>:<>
     <label>{tr('schedule.sendWith')}<select required value={draft.channelId} onChange={event=>update('channelId',event.target.value)}><option value="">{catalog==='loading'?tr('schedule.loadingChannels'):catalog==='unavailable'?tr('schedule.channelsCouldNotBeRead'):tr('schedule.chooseAChannel')}</option>{channels.map(channel=><option key={channel.id} value={channel.id}>{channel.label}</option>)}</select></label>
     {catalog==='ready'&&!channels.length&&<div><p role="status">{tr('schedule.setUpAChannelIn')}</p>{onOpenConnections&&<button type="button" onClick={()=>{close();onOpenConnections();}}>{tr('schedule.openChannels')}</button>}</div>}
     <label>{tr('schedule.to')}<input required maxLength={500} autoComplete="off" value={draft.to} onChange={event=>update('to',event.target.value)}/></label>
     <label>{tr('schedule.message')}<textarea required maxLength={20000} rows={4} value={draft.content} onChange={event=>update('content',event.target.value)}/></label>
    </>)}
    <details open={draft.recurrence==='custom'?true:undefined}><summary>{tr('schedule.advancedDescriptionExactSchedulePattern')}</summary><div className="schedule-editor-advanced">
     <label>{tr('schedule.description')}<textarea rows={2} maxLength={2000} value={draft.description} onChange={event=>update('description',event.target.value)}/></label>
     {draft.recurrence==='custom'&&<label>{tr('schedule.schedulePattern2')}<input required maxLength={200} value={draft.cron} onChange={event=>update('cron',event.target.value)}/></label>}
     {draft.actionType==='api-call'?<>
      {replacing&&<label>{tr('schedule.requestMethod')}<select value={draft.method} onChange={event=>update('method',event.target.value)}>{['GET','POST','PUT','DELETE','PATCH'].map(method=><option key={method}>{method}</option>)}</select></label>}
      <label className="schedule-editor-toggle"><input type="checkbox" checked={draft.replaceHeaders} onChange={event=>{update('replaceHeaders',event.target.checked);update('headers','');}}/>{tr('schedule.replaceAllRequestHeaders')}</label>
      {draft.replaceHeaders&&<label>{tr('schedule.newHeadersJson')}<textarea required autoComplete="off" spellCheck={false} rows={3} value={draft.headers} onChange={event=>update('headers',event.target.value)}/></label>}
      <label className="schedule-editor-toggle"><input type="checkbox" checked={draft.replaceBody} onChange={event=>{update('replaceBody',event.target.checked);update('body','');}}/>{tr('schedule.replaceRequestContent')}</label>
      {draft.replaceBody&&<label>{tr('schedule.newContentJson')}<textarea required autoComplete="off" spellCheck={false} rows={4} value={draft.body} onChange={event=>update('body',event.target.value)}/></label>}
     </>:<><label className="schedule-editor-toggle"><input type="checkbox" checked={draft.replaceOptions} onChange={event=>{update('replaceOptions',event.target.checked);update('options','');}}/>{tr('schedule.replaceDeliveryOptions')}</label>{draft.replaceOptions&&<label>{tr('schedule.newOptionsJson')}<textarea required autoComplete="off" spellCheck={false} rows={3} value={draft.options} onChange={event=>update('options',event.target.value)}/></label>}</>}
     <p className="fine-print">{tr('schedule.replacementFieldsStartEmptyEnter')}</p>
    </div></details>
   </fieldset></form>}
   {state.phase==='saving'&&<p role="status">{tr('schedule.saving')}</p>}
   {(notice||state.notice)&&<p role="alert">{notice||(state.notice==='limited'?tr('schedule.waitBeforeTryingToSave'):tr('schedule.checkTheChangedFieldsThe'))}</p>}
   {state.phase==='conflict'&&<div role="alert"><p>{tr('schedule.thisTaskChangedElsewhereYour')}</p><button type="button" onClick={()=>void controller.load()}>{tr('schedule.reloadLatest')}</button></div>}
   {state.phase==='saved'&&<p role="status">{tr('schedule.savedPausedRunningItNeeds')}</p>}
   {state.phase==='unknown'&&<p role="alert">{tr('schedule.unableToConfirmSaveClose')}</p>}
   {state.phase==='unavailable'&&<p role="alert">{tr('schedule.taskUnavailableCloseThisWindow')}</p>}
  </div>
  <div className="actions st-sheet-actions"><span className="fine-print">{tr('schedule.savedPausedRunningItNeeds')}</span><button ref={dismiss} type="button" onClick={close}>{['saved','unknown','unavailable'].includes(state.phase)?tr('schedule.close'):tr('schedule.cancel')}</button>{(ready||state.phase==='saving')&&<button type="submit" form={form} className="primary" disabled={!ready}>{tr('schedule.save')}</button>}</div>
 </dialog>;
}
