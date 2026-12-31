import {useState,useRef,useEffect} from 'react';
import {tr} from './i18n';

// Review-only transport. No credentials, device enumeration or native calls.
export function LiveObs({bridge,onScene}:{onScene:(scene:string)=>void;bridge:{current:((action:string)=>unknown)|null}}){
 const [open,show]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null);
 const [connected,connect]=useState(false),[applied,apply]=useState(false),[covered,cover]=useState(false);
 const [muted,mute]=useState(true),[recording,record]=useState(false);
 const [scene,select]=useState('Starting');
 const [request,ask]=useState('');
 useEffect(()=>{
  bridge.current=action=>{
   if(action==='status')return {simulation:true,state:connected?'connected':'server_off',applied,covered};
   if(action==='cover'&&connected&&applied){cover(true);return {simulation:true,covered:true}}
   if((action==='ask_apply'||action==='ask_remove')&&connected){
    ask(action);show(true);return {simulation:true,state:'pending_approval'};
   }
   throw Error('unavailable');
  };
  return ()=>{bridge.current=null};
 },[bridge,connected,applied,covered]);
 useEffect(()=>{if(open)dialog.current?.showModal()},[open]);
 return <>
  <button className="genvr-obs-trigger" onClick={()=>show(true)}><svg width="20" height="20" fill="currentColor" role="img" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><title>OBS Studio</title><path d="M12,24C5.383,24,0,18.617,0,12S5.383,0,12,0s12,5.383,12,12S18.617,24,12,24z M12,1.109 C5.995,1.109,1.11,5.995,1.11,12C1.11,18.005,5.995,22.89,12,22.89S22.89,18.005,22.89,12C22.89,5.995,18.005,1.109,12,1.109z M6.182,5.99c0.352-1.698,1.503-3.229,3.05-3.996c-0.269,0.273-0.595,0.483-0.844,0.78c-1.02,1.1-1.48,2.692-1.199,4.156 c0.355,2.235,2.455,4.06,4.732,4.028c1.765,0.079,3.485-0.937,4.348-2.468c1.848,0.063,3.645,1.017,4.7,2.548 c0.54,0.799,0.962,1.736,0.991,2.711c-0.342-1.295-1.202-2.446-2.375-3.095c-1.135-0.639-2.529-0.802-3.772-0.425 c-1.56,0.448-2.849,1.723-3.293,3.293c-0.377,1.25-0.216,2.628,0.377,3.772c-0.825,1.429-2.315,2.449-3.932,2.756 c-1.244,0.261-2.551,0.059-3.709-0.464c1.036,0.302,2.161,0.355,3.191-0.011c1.381-0.457,2.522-1.567,3.024-2.935 c0.556-1.49,0.345-3.261-0.591-4.54c-0.7-1.007-1.803-1.717-3.002-1.969c-0.38-0.068-0.764-0.098-1.148-0.134 c-0.611-1.231-0.834-2.66-0.528-3.996L6.182,5.99z"/></svg> {tr('genvr.obsDemo')}</button>
  <dialog ref={dialog} className="genvr-obs" onClose={()=>{show(false);ask('')}}>
   <header><b>{tr('genvr.obsDemo')}</b><button aria-label={tr('genvr.obsClose')} onClick={()=>dialog.current?.close()}>×</button></header>
   <p>{tr('genvr.obsNotice')}</p>
   {!connected?<><p>{tr('genvr.obsSetup')}</p><button className="primary" onClick={()=>connect(true)}>{tr('genvr.obsConnect')}</button></>:
    !applied?<button className="primary" onClick={()=>{apply(true);ask('')}}>{tr('genvr.obsApply')}</button>:
    <>
     <h3 aria-live="polite">{covered?'Privacy':scene}</h3>
     <section>{['Starting','Live','Guest','Break','Ending'].map(s=><button key={s} disabled={covered} aria-pressed={scene===s} onClick={()=>{select(s);onScene(s)}}>{s}</button>)}</section>
     <section>
      <button onClick={()=>{cover(!covered);onScene(covered?scene:'Privacy')}}>{covered?tr('genvr.obsReveal'):tr('genvr.obsCover')}</button>
      <button onClick={()=>mute(!muted)}>{muted?tr('genvr.obsUnmute'):tr('genvr.obsMute')}</button>
      <button onClick={()=>record(!recording)}>{recording?tr('genvr.obsStop'):tr('genvr.obsRecord')}</button>
     </section>
     <section><button onClick={()=>connect(false)}>{tr('genvr.obsLost')}</button>
      <button className={request==='ask_remove'?'primary':''} onClick={()=>{apply(false);ask('');record(false);cover(false);mute(true);select('Starting')}}>{tr('genvr.obsRemove')}</button></section>
    </>}
  </dialog>
 </>;
}
