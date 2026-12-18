import { ACCOUNT_MOVE } from './ComputerStart';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {SessionClient} from './session';
import {Sheet} from './desktop-ui';
import {UnlockSheet} from './SettingsDatabase';
import { tr, trn } from './i18n';

/** Fired by the join screen the moment the other computer says Allow. */
export const COMPUTER_JOINED_EVENT='girru:computer-joined';
type JoinFrom={deviceId:string;label:string};
type JoinStep={from:JoinFrom;phase:'bringing'|'waiting'|'failed'|'restarting'|'online-off';note?:string};
type JoinAnswer={result:'brought';from:{computer:string;instance:string}|null;restarting:boolean}|{result:'wait'|'unavailable'}|{result:'none';reason:'online_off'};

/**
 * Right after your first computer said Allow, this new computer brings your work by
 * itself through "Your work online" (the first computer hands over the way to the
 * owner's server) and starts again. While the first computer is still sending a full
 * copy, it waits. When the first computer does not keep its work online, one sentence
 * says how to turn it on there, and this computer starts with its own work.
 */
export function JoinBring({client}:{client:SessionClient}){
 /* Owner, 2026-12-18: bringing work over from another computer is off (ACCOUNT_MOVE). */
 return ACCOUNT_MOVE ? <JoinBringOn client={client}/> : null;
}
function JoinBringOn({client}:{client:SessionClient}){
 const [step,setStep]=useState<JoinStep|null>(null),[unlock,setUnlock]=useState(false);
 /* A computer that does not keep its work online is not asked again until Girru starts again. */
 const offOn=useRef(new Set<string>());
 const look=useCallback(async()=>{const r=await client.request({method:'GET',path:'/api/backups/join'});const f=r.status===200?(r.body as {from:JoinFrom|null}).from:null;if(f&&!offOn.current.has(f.deviceId))setStep(s=>s??{from:f,phase:'bringing'});},[client]);
 useEffect(()=>{void look().catch(()=>{});const on=()=>{void look().catch(()=>{});};window.addEventListener(COMPUTER_JOINED_EVENT,on);/* A Google join gets no joined event: ask again until the other computer trusts this one. */const t=step?0:window.setInterval(on,5000);return()=>{window.removeEventListener(COMPUTER_JOINED_EVENT,on);window.clearInterval(t);};},[look,!step]);
 const asking=step?.phase==='bringing'||step?.phase==='waiting';
 useEffect(()=>{
  if(!step||!asking)return;
  let stopped=false,tries=0;const until=Date.now()+5*60_000;let timer=0;
  const again=(ms:number)=>{if(!stopped)timer=window.setTimeout(()=>void go(),ms);};
  const go=async()=>{
   let x:JoinAnswer|null=null;
   let refused='';
   try{const r=await client.request({method:'POST',path:'/api/backups/join',body:{deviceId:step.from.deviceId,confirmed:true}});x=r.status===200?r.body as JoinAnswer:{result:'unavailable'};
    /* The data came but could not be put in place (a 4xx that is not "the other computer could not be reached"): say why instead of asking again. */
    const e=r.body as {error?:unknown;code?:unknown}|null;if(r.status>=400&&r.status<500&&typeof e?.code==='string'&&!e.code.startsWith('account_')&&typeof e.error==='string')refused=e.error.slice(0,300);}catch{x={result:'unavailable'};}
   if(stopped)return;
   if(refused){setStep({from:step.from,phase:'failed',note:refused});return;}
   if(x.result==='brought'){setStep({from:step.from,phase:'restarting',note:x.restarting?'':tr('settings.startGirruAgainToFinish')});return;}
   if(x.result==='none'){offOn.current.add(step.from.deviceId);setStep({from:step.from,phase:'online-off'});return;}
   if(Date.now()>until){setStep({from:step.from,phase:'failed',note:tr('settings.didNotFinishSendingYour', { label: String(step.from.label) })});return;}
   if(x.result==='wait'){setStep(s=>s&&s.phase!=='waiting'?{...s,phase:'waiting'}:s);again(3000);return;}
   if(++tries>=4){setStep({from:step.from,phase:'failed',note:tr('settings.couldNotBeReachedKeep', { label: String(step.from.label) })});return;}
   again(5000);
  };
  void go();
  return()=>{stopped=true;window.clearTimeout(timer);};
 },[step?.phase,step?.from.deviceId,client]);
 if(unlock)return <UnlockSheet client={client} onClose={()=>setUnlock(false)}/>;
 if(!step)return null;
 if(step.phase==='failed')return <Sheet title={tr('settings.yourDataDidNotCome')} onClose={()=>setStep(null)} actions={<><button type="button" onClick={()=>setStep(null)}>{tr('settings.notNow')}</button><button type="button" onClick={()=>{setStep(null);setUnlock(true);}}>{tr('settings.useYourRecoveryKey')}</button><button type="button" className="primary" onClick={()=>setStep({from:step.from,phase:'bringing'})}>{tr('settings.tryAgain')}</button></>}>
  <p>{step.note}</p><p className="fine-print">{tr('settings.nothingChangedTryAgainLater')}</p>
 </Sheet>;
 if(step.phase==='online-off')return <Sheet title={tr('settings.thisComputerStartsWithIts')} onClose={()=>setStep(null)} actions={<button type="button" className="primary" onClick={()=>setStep(null)}>{tr('settings.close')}</button>}>
  <p>{tr('settings.toBringYourWorkHere', { label: String(step.from.label) })}</p>
 </Sheet>;
 if(step.phase==='restarting')return <Sheet title={tr('settings.yourDataIsHere')} onClose={()=>{}}>
  <p>{trn('settings.agentsProjectsMemoryAndChats', { label: String(step.from.label) })}</p>
  <p className="fine-print">{step.note||tr('settings.localAiModelsAndFolder')}</p>
 </Sheet>;
 return <Sheet title={tr('settings.bringingYourData')} onClose={()=>{}}>
  <p role="status">{step.phase==='waiting'?tr('settings.waitingForPickThisComputer', { label: String(step.from.label) }):tr('settings.fromGirruRestartsOnceAt', { label: String(step.from.label) })}</p>
 </Sheet>;
}
