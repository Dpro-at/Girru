import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import type {ReactNode} from 'react';
import type {SessionClient} from './session';
import {ScheduledTaskPermissionController} from './scheduled-task-permission-controller';
import {ScheduledDefinitionSheet} from './ScheduledDefinitionSheet';
import {ScheduleConsentSheet} from './ScheduleConsentSheet';
import {UiIcon} from './ui-icons';
import { tr, dateLocale } from './i18n';
type Job={id:string;name:string;description?:string;responsibility?:string;cronExpression:string;actionType:string;enabled:boolean;lastRun:string|null;nextRun:string|null};
type Run={success:boolean;executedAt:string|null;duration:number|null};
const kinds:Record<string,string>={'execute-skill':'schedule.kindSkill','send-message':'schedule.kindMessageDelivery','api-call':'schedule.kindServiceRequest','run-workflow':'schedule.kindWorkflow','evolve-agent':'schedule.kindAgentReview','memory-job':'schedule.kindMemoryMaintenance',custom:'schedule.workspaceJob'};
export const scheduleTitle=(job:Pick<Job,'name'>)=>/^memory-weekly-summary-/.test(job.name)?tr('schedule.titleWeeklyMemorySummary'):/^memory-retention-/.test(job.name)?tr('schedule.titleMemoryRetention'):/^agent-evolution-/.test(job.name)?tr('schedule.kindAgentReview'):/^memory-trash-/.test(job.name)?tr('schedule.titleEmptyMemoryTrash'):job.name;
const when=(value:string|null)=>value?new Date(value).toLocaleString(dateLocale(),{dateStyle:'medium',timeStyle:'short'}):tr('schedule.notReported');
export function scheduleLabel(expression:string){
 if(expression==='* * * * *')return tr('schedule.everyMinute');
 const interval=/^\*\/(\d+) \* \* \* \*$/.exec(expression);if(interval)return tr('schedule.everyMinutes',{count:Number(interval[1])});
 const daily=/^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(expression);if(daily)return tr('schedule.dailyAt',{time:`${daily[2].padStart(2,'0')}:${daily[1].padStart(2,'0')}`});
 return tr('schedule.customSchedule');
}
const typing=(t:EventTarget|null)=>t instanceof HTMLElement&&(t.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(t.tagName));
/**
 * RUNS-01: the selected system schedule in Runs › Scheduled (it was Settings › Scheduled tasks).
 * Every control of the old page stays: Pause/Resume with Undo, Run now… (one confirmation),
 * Allow to run…, ⋯ › Edit… and Take back the permission…, the cron line and internal name,
 * and the facts. Permission and consent checks are unchanged (owner only).
 */
export function ScheduledJobInspector({client,jobId,active=true,onChanged,onOpenConnections,lastRuns}:{client:SessionClient;jobId:string;active?:boolean;onChanged?:()=>void;onOpenConnections?:()=>void;lastRuns?:ReactNode}){
 const session=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot);
 const owner=session.phase==='authenticated'&&session.user?.role==='owner';
 const permission=useMemo(()=>new ScheduledTaskPermissionController(client),[client,active,session.epoch,owner]);
 const access=useSyncExternalStore(permission.subscribe,permission.getSnapshot,permission.getSnapshot);
 const [consent,setConsent]=useState<{id:string;name:string;action:'authorize'|'revoke'}|null>(null);
 const [editor,setEditor]=useState(false);
 const advanced=useRef<HTMLDetailsElement>(null),editButton=useRef<HTMLButtonElement>(null),restoreEditorFocus=useRef(false);
 useEffect(()=>()=>permission.close(),[permission]);
 const [detail,setDetail]=useState<Job|null>(null),[history,setHistory]=useState<Run[]|null>(null);
 const [refresh,setRefresh]=useState(0),[error,setError]=useState(''),[detailError,setDetailError]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[undo,setUndo]=useState<{id:string;enabled:boolean}|null>(null),[confirm,setConfirm]=useState(false);
 const reviewButton=useRef<HTMLButtonElement>(null),restoreReviewFocus=useRef(false);
 useEffect(()=>{if(!consent&&detail&&access.phase==='ready'&&access.selected?.id===detail.id&&reviewButton.current&&restoreReviewFocus.current){restoreReviewFocus.current=false;reviewButton.current.focus();}},[consent,access,detail]);
 useEffect(()=>{if(editor||consent||!restoreEditorFocus.current)return;if(access.phase==='ready'&&editButton.current){if(advanced.current)advanced.current.open=true;restoreEditorFocus.current=false;editButton.current.focus();}},[editor,consent,access,detail]);
 const dialog=useRef<HTMLDialogElement>(null);const epoch=useRef(0);
 useEffect(()=>{if(confirm)dialog.current?.showModal();else dialog.current?.close();},[confirm]);
 useEffect(()=>{permission.invalidate();void permission.select(null);if(!active||!owner||!jobId){setDetail(null);setHistory(null);return;}let stopped=false;setDetail(null);setHistory(null);setDetailError(false);const path='/api/scheduler/jobs/'+encodeURIComponent(jobId);
 void Promise.all([client.request({method:'GET',path}),client.request({method:'GET',path:path+'/history'})]).then(([d,h])=>{if(stopped)return;if(d.status!==200||h.status!==200)throw Error();const job=(d.body as {job:Job}).job;setDetail(job);void permission.select({id:job.id,actionType:job.actionType,enabled:job.enabled});setHistory((h.body as {history:Run[]}).history);}).catch(()=>{if(!stopped)setDetailError(true);});return()=>{stopped=true;};},[client,owner,active,jobId,refresh,permission]);
 useEffect(()=>{epoch.current++;setConfirm(false);setConsent(null);setEditor(false);setUndo(null);setNotice('');setError('');return()=>{epoch.current++;};},[active,client,owner,session.epoch,jobId]);
 async function action(id:string,command:'enable'|'disable'|'execute',isUndo=false){
  if(busy||consent||editor||!owner||!active)return;const current=epoch.current;setBusy(true);setError('');setNotice('');setUndo(null);setConfirm(false);
  try{if(command!=='disable'){const check=new ScheduledTaskPermissionController(client);try{const metadata=await client.request({method:'GET',path:`/api/scheduler/jobs/${encodeURIComponent(id)}`});if(current!==epoch.current||metadata.status!==200)throw Error();const job=(metadata.body as {job:Job}).job;if(job.id!==id)throw Error();await check.select({id:job.id,actionType:job.actionType,enabled:job.enabled});const allowed=check.getSnapshot().commands;if(current!==epoch.current||!(command==='execute'?allowed.run:allowed.resume))throw Error();}finally{check.close();}}if(current!==epoch.current)return;const r=await client.request({method:'POST',path:`/api/scheduler/jobs/${encodeURIComponent(id)}/${command}`,body:{}});if(current!==epoch.current)return;if(r.status!==200||(r.body as {success:boolean}).success!==true)throw Error();setNotice(command==='execute'?tr('schedule.runCompleted'):command==='enable'?tr('schedule.scheduleResumed'):tr('schedule.schedulePaused'));if(command!=='execute'&&!isUndo)setUndo({id,enabled:command==='disable'});setRefresh(n=>n+1);onChanged?.();}
  catch{if(current===epoch.current)setError(command==='execute'?tr('schedule.theRunDidNotComplete'):tr('schedule.theScheduleCouldNotBe'));}
  finally{setBusy(false);}
 }
 const currentAccess=!!detail&&jobId===detail.id&&access.selected?.id===detail.id&&access.selected.actionType===detail.actionType&&access.selected.enabled===detail.enabled&&!consent&&!editor;
 const canRun=currentAccess&&access.commands.run,canResume=currentAccess&&access.commands.resume;
 function openConsent(action:'authorize'|'revoke'){if(!detail||!currentAccess||!access.commands[action])return;permission.invalidate();setConfirm(false);setConsent({id:detail.id,name:scheduleTitle(detail),action});}
 function openEditor(){if(!active||busy||consent||editor||!owner||!currentAccess||!access.commands.edit)return;permission.invalidate();setConfirm(false);setUndo(null);setEditor(true);}
 // Shortcuts of the selected schedule (board RN4c): ⌘⇧P pause/resume, ⌘↩ Run now…, ⌘E Edit…, ⌘Z undo.
 useEffect(()=>{if(!active||!owner)return;const onKey=(e:KeyboardEvent)=>{if(!(e.metaKey||e.ctrlKey)||!detail||confirm||consent||editor)return;const k=e.key.toLowerCase();
  if(e.shiftKey&&k==='p'){e.preventDefault();if(detail.enabled||canResume)void action(detail.id,detail.enabled?'disable':'enable');}
  else if(!e.shiftKey&&k==='enter'&&canRun){e.preventDefault();setConfirm(true);}
  else if(!e.shiftKey&&k==='e'){e.preventDefault();openEditor();}
  else if(!e.shiftKey&&k==='z'&&undo&&!typing(e.target)){e.preventDefault();void action(undo.id,undo.enabled?'enable':'disable',true);}};
  window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);});
 if(!owner)return <p className="fine-print">{tr('schedule.onlyTheWorkspaceOwnerCan')}</p>;
 return <div className="schedule-inspector runs-job" aria-label={tr('schedule.selectedSchedule')} aria-busy={!detail&&!detailError}>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status" className="schedule-notice">{notice}{undo&&<button onClick={()=>void action(undo.id,undo.enabled?'enable':'disable',true)} disabled={busy}>{tr('schedule.undoAction')} <kbd>⌘Z</kbd></button>}</p>}
  {detailError?<p role="alert">{tr('schedule.thisScheduleCouldNotBe')}</p>:!detail?<p role="status">{tr('schedule.loadingSchedule')}</p>:<>
   <p className="runs-insp-kind">{tr('schedule.systemJob')} {detail.enabled?tr('schedule.on'):tr('schedule.paused')}</p><h3>{scheduleTitle(detail)}</h3>
   <dl className="runs-facts"><dt>{tr('schedule.whatItDoes')}</dt><dd>{detail.description||tr(kinds[detail.actionType]||'schedule.workspaceJob')}</dd><dt>{tr('schedule.doneBy')}</dt><dd>{detail.responsibility??tr('schedule.workspaceService')}</dd><dt>{tr('schedule.when')}</dt><dd>{scheduleLabel(detail.cronExpression)}{detail.enabled?tr('schedule.next2', { when: String(when(detail.nextRun)) }):tr('schedule.paused2')}</dd><dt>{tr('schedule.last')}</dt><dd>{when(detail.lastRun)}</dd><dt>{tr('schedule.allowed2')}</dt><dd>{access.permission==='authorized'?tr('schedule.yesByYourCode'):access.permission==='authorization_required'?tr('schedule.notYetNeedsYourOk'):access.permission==='not_required'?tr('schedule.noOkNeeded'):access.phase==='unavailable'?tr('schedule.couldNotCheck'):tr('schedule.checking')}</dd></dl>
   {access.permission==='authorization_required'&&<p className="fine-print">{tr('schedule.runningItNeedsYourOk')}</p>}{access.phase==='unavailable'&&<p className="fine-print">{tr('schedule.theRunPermissionCouldNot')}</p>}
   <section className="runs-sect"><h4>{tr('schedule.lastRuns')}</h4>{lastRuns??(!history?.length?<p className="fine-print">{tr('schedule.noRunsYet')}</p>:<ol className="schedule-history">{history.map((run,i)=><li key={i}><span className="st-state" data-state={run.success?'ready':'warn'}><i aria-hidden="true"/>{run.success?tr('schedule.done'):tr('schedule.didNotFinish')}</span><time>{when(run.executedAt)}</time>{run.duration!==null&&<small>{(run.duration/1000).toLocaleString(dateLocale(),{maximumFractionDigits:1})} s</small>}</li>)}</ol>)}</section>
   <details className="runs-tech"><summary><UiIcon name="chevron" size={11}/>{tr('schedule.technicalDetails')}</summary><code>{detail.cronExpression}</code>{scheduleTitle(detail)!==detail.name&&<p>{detail.name}</p>}<p className="fine-print">{tr('schedule.timesFollowTheServerS')}</p></details>
   <div className="schedule-actions runs-actions">{currentAccess&&access.commands.authorize?<button ref={reviewButton} className="primary" disabled={busy} onClick={()=>openConsent('authorize')}><UiIcon name="lock" size={14}/>{tr('schedule.allowToRun')}</button>:null}
    <button disabled={busy||!!consent||!!editor||(!detail.enabled&&!canResume)} title={detail.enabled?'Pause (⌘⇧P)':'Resume (⌘⇧P)'} onClick={()=>void action(detail.id,detail.enabled?'disable':'enable')}><UiIcon name={detail.enabled?'pause':'power'} size={14}/>{detail.enabled?tr('schedule.pause'):tr('schedule.resume')}</button>
    <button disabled={busy||!canRun} title={tr('schedule.runNow2')} onClick={()=>setConfirm(true)}><UiIcon name="play" size={14}/>{tr('schedule.runNow')}</button>
    <details ref={advanced} className="schedule-advanced st-menu"><summary className="tool" aria-label={tr('schedule.more')} title={tr('schedule.more')}><UiIcon name="more" size={15}/></summary><div role="menu">{currentAccess&&access.commands.edit&&<button ref={editButton} role="menuitem" disabled={busy} onClick={openEditor}>{tr('schedule.editEllipsis')} <kbd>⌘E</kbd></button>}{currentAccess&&access.commands.revoke&&<button role="menuitem" disabled={busy} onClick={()=>openConsent('revoke')}>{tr('schedule.takeBackThePermission2')}</button>}</div></details></div>
  </>}
  <dialog ref={dialog} className="schedule-confirm" onCancel={()=>setConfirm(false)} onClose={()=>setConfirm(false)}><h3>{tr('schedule.run')} {detail?scheduleTitle(detail):'schedule'} now?</h3><p>{tr('schedule.thisStartsItsExisting')} {kinds[detail?.actionType??'']?.toLowerCase()??tr('schedule.workspaceAction')} immediately.</p><div><button autoFocus onClick={()=>setConfirm(false)}>{tr('schedule.cancel')}</button><button className="primary" disabled={busy||!detail||!canRun} onClick={()=>detail&&void action(detail.id,'execute')}>{tr('schedule.runNow3')}</button></div></dialog>
  {editor&&active&&owner&&detail&&<ScheduledDefinitionSheet client={client} jobId={detail.id} creating={false} onOpenConnections={onOpenConnections} onClose={()=>{restoreEditorFocus.current=true;permission.invalidate();setEditor(false);setRefresh(n=>n+1);onChanged?.();}}/>}
  {consent&&active&&owner&&<ScheduleConsentSheet client={client} jobId={consent.id} jobName={consent.name} action={consent.action} onClose={()=>{restoreReviewFocus.current=true;permission.invalidate();setConsent(null);setRefresh(n=>n+1);onChanged?.();}}/>}
 </div>;
}
