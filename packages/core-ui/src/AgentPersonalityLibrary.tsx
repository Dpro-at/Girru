import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {SessionClient} from './session';
import {characterKeys,GuidelinesPart,PersonalityMark,PersonalitySheet,Slider,sliderValue,SpeakingPart} from './PersonalityLibrary';
import {libraryRpc as rpc,P,useLibraryEntries,type Entry,type Profile} from './personality-library';
import type {AgentCardController,PartDone} from './agent-card';
import type {PersonalityController} from './personality';
import {PersonalityReview} from './PersonalityReview';
import {Sheet} from './desktop-ui';
import {UiIcon} from './ui-icons';
import {forgetFacts} from './agent-facts';
import {DocumentEditor} from './DocumentEditor';
import { tr, trn } from './i18n';

type Assignment={id:string;revision:number;linked:boolean;profile:Profile}|null;

/**
 * PL5: which personality the agent has, whether it follows library changes,
 * its own small adjustments (saved as you go), its own suggestions one at a
 * time, and its versions. Lock stops every change until it is unlocked.
 */
export function AgentPersonalityLibrary({card,personality,onDone}:{card:AgentCardController;personality?:PersonalityController;onDone:PartDone}){
 const s=useSyncExternalStore(card.subscribe,card.getSnapshot,card.getSnapshot);
 const client=card.client as SessionClient,agentId=s.agentId,version=s.persona?.version??0,locked=!!s.persona?.locked;
 // STORE-MAP-01 P4 (T7c): the personality text is part of the one record (sent only with the switch on).
 const text=s.persona?.text,[editingText,setEditingText]=useState<string|null>(null);
 const [assignment,setAssignment]=useState<Assignment|undefined>(undefined),[draft,setDraft]=useState<Profile|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[choosing,setChoosing]=useState(false),[speaking,setSpeaking]=useState(false);
 const library=useLibraryEntries(client);
 const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);const saved=useRef<Profile|null>(null);
 useEffect(()=>{let live=true;void rpc<{assignment:Assignment}>(client,'GET',`${P}/assigned/${agentId}`).then(r=>{if(live){setAssignment(r.assignment);setDraft(r.assignment?structuredClone(r.assignment.profile):null);saved.current=r.assignment?structuredClone(r.assignment.profile):null;}}).catch(()=>{if(live){setAssignment(null);setNotice(tr('agent.couldNotReadTheAssigned'));}});return()=>{live=false;};},[client,agentId,version]);
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 const changed=()=>{forgetFacts(client,agentId);void card.load();};
 const current=()=>card.getSnapshot().persona?.version??version;
 async function tune(profile:Profile,before:Profile|null,undo=true){
  setBusy(true);setNotice('');
  try{await rpc(client,'POST',`${P}/assigned/${agentId}/tune`,{profile,expectedVersion:current()});changed();if(undo&&before)onDone(tr('agent.personalityAdjusted'),()=>tune(before,null,false));}
  catch{setNotice(tr('agent.changedElsewhereOrLockedYour'));changed();}
  finally{setBusy(false);}
 }
 function adjust(next:Profile){setDraft(next);clearTimeout(timer.current);const before=saved.current;timer.current=setTimeout(()=>{if(JSON.stringify(next)!==JSON.stringify(before)){saved.current=next;void tune(next,before);}},900);}
 async function follow(linked:boolean){if(!assignment)return;setBusy(true);try{await rpc(client,'POST',`${P}/assigned/${agentId}/mode`,{linked,expectedVersion:current()});setAssignment({...assignment,linked});forgetFacts(client,agentId);onDone(linked?tr('agent.followsLibraryChanges'):tr('agent.keepsItsOwnCopyToast'),()=>follow(!linked));}catch{setNotice(tr('agent.couldNotChangeThisRead'));}finally{setBusy(false);}}
 async function assign(entry:{id:string;revision:number;name:string},undoTo:Assignment|undefined){
  setBusy(true);setNotice('');
  try{await rpc(client,'POST',`${P}/assigned/${agentId}`,{id:entry.id,revision:entry.revision,expectedVersion:current(),linked:assignment?.linked??true});changed();
   onDone(tr('agent.personalityNowName',{name:entry.name}),undoTo?()=>assign({id:undoTo.id,revision:undoTo.revision,name:undoTo.profile.name},undefined):undefined);}
  catch{setNotice(tr('agent.couldNotChangeThePersonality'));}
  finally{setBusy(false);}
 }
 /** Saved at once as a new version over the version shown; Undo restores the version before. */
 async function saveText(next:string){
  if(next===text)return;const before=version;setBusy(true);setNotice('');
  try{const r=await client.request({method:'PUT',path:`/api/agents/${agentId}/personality/text`,body:{text:next,expectedVersion:before}} as never);
   if(r.status!==200){setNotice(r.status===409?tr('agent.thePersonalityChangedWhileYou'):tr('agent.theTextWasNotSaved'));changed();return;}
   changed();onDone(tr('agent.personalityTextSaved'),()=>void card.rollback(before).then(()=>{forgetFacts(client,agentId);}));}
  catch{setNotice(tr('agent.theTextWasNotSaved'));}
  finally{setBusy(false);}
 }
 async function lock(){const next=!locked;await card.lock(next);if(card.getSnapshot().saved)onDone(next?tr('agent.personalityLocked'):tr('agent.personalityUnlocked'),()=>void card.lock(!next));}
 const off=locked||busy||s.phase==='saving';
 const name=assignment?.profile.name,from=assignment?library?.find(e=>e.id===assignment.id)?.profile:undefined;
 // ⌘L locks or unlocks, as the lock button's tooltip says.
 const lockRef=useRef(lock);lockRef.current=lock;const canLock=!busy&&s.phase!=='saving'&&!choosing&&!speaking;
 useEffect(()=>{if(!canLock)return;const key=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&!e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='l'){e.preventDefault();void lockRef.current();}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[canLock]);
 return <div className="ag-persona">
  <div className="ag-part">
   <div className="ag-pcard"><PersonalityMark profile={from??assignment?.profile} size={46}/>
    <span className="ag-pcard-text"><b>{assignment===undefined?tr('agent.reading'):name??tr('agent.itsOwnSettings')}</b><small dir="auto">{assignment?.profile.description||(assignment===null?tr('agent.notFromTheLibraryPick'):'')}</small></span>
    {assignment&&<label className="ag-switch-label" title={tr('agent.whenChangesInTheLibrary', { name: String(name) })}><button type="button" role="switch" className="ag-switch" aria-checked={assignment.linked} aria-label={tr('agent.followsLibraryChanges')} disabled={off} onClick={()=>void follow(!assignment.linked)}><i/></button>{tr('agent.followsLibraryChanges')}</label>}
    <button type="button" disabled={off} onClick={()=>setChoosing(true)}>{tr('agent.change')}</button>
    <button type="button" className="dk-icon" aria-label={locked?tr('agent.unlockThePersonality'):tr('agent.lockThePersonality')} title={locked?tr('agent.unlockAllowChangesAgainL'):tr('agent.lockNoChangesUntilYou')} aria-pressed={locked} disabled={busy||s.phase==='saving'} onClick={()=>void lock()}><UiIcon name="lock" size={16}/></button>
   </div>
   {locked&&<p className="ag-muted"><UiIcon name="lock" size={13}/> {tr('agent.lockedNothingChangesUntilYou')}</p>}
   {notice&&<p className="ag-alert" role="status">{notice}</p>}
   {text!==undefined&&<section aria-label={tr('agent.howItTalks')} className="ag-own"><div className="ag-head-row"><b>{tr('agent.howItTalksItsText')}</b><small className="ag-muted">{tr('agent.theSameTextAsFiles')}</small><button type="button" disabled={busy||s.phase==='saving'} onClick={()=>setEditingText(text)}>{tr('agent.edit2')}</button></div>
    {text?<pre className="ag-persona-text" dir="auto">{text}</pre>:<p className="ag-muted">{tr('agent.noTextYetItTalks')}</p>}</section>}
   {editingText!==null&&<DocumentEditor title={tr('agent.howItTalks2', { value: String(s.agent?.name??'Agent') })} files={[{id:'personality',name:'PERSONALITY.md',content:editingText}]} maxLength={1024*1024} onChange={(_,t)=>setEditingText(t)} onClose={()=>{const t=editingText;setEditingText(null);void saveText(t);}}/>}
   {personality&&<PersonalityReview controller={personality} agentName={s.agent?.name??tr('agent.thisAgentCapital')}/>}
   {draft&&assignment&&<section aria-label={tr('agent.itsOwnAdjustments')} className="ag-own"><div className="ag-head-row"><b>{tr('agent.itsOwnAdjustments')}</b><small className="ag-muted">{tr('agent.onlyThisAgentSavedAs')}{from?tr('agent.theSmallMarkIsS', { name: String(from.name) }):''}</small></div>
    <fieldset disabled={off}><div className="pl-sliders">{characterKeys.map(k=><Slider key={k} k={k} p={draft} mark={from?sliderValue(from,k):undefined} markName={from?.name} onChange={adjust}/>)}</div>
     <button type="button" className="link-button ag-own-more" onClick={()=>setSpeaking(true)}>{tr('agent.speakingLanguageAndGuidelines')}</button></fieldset></section>}
   {speaking&&draft&&<PersonalitySheet title={tr('agent.speakingLanguageAndGuidelines2')} onClose={()=>setSpeaking(false)} footer={<button type="button" className="primary" onClick={()=>setSpeaking(false)}>{tr('agent.done')}</button>}>
    <fieldset className="ag-own-sheet" disabled={off}><SpeakingPart p={draft} onChange={adjust}/><GuidelinesPart p={draft} onChange={adjust}/></fieldset><p className="fine-print">{tr('agent.onlyThisAgentSavedAs2')}</p></PersonalitySheet>}
  </div>
  <aside className="ag-versions" aria-label={tr('agent.versions')}><small className="ag-label">{tr('agent.versions')}</small>
   {s.versions?s.versions.map(v=>{const now=v.version===version;return <div key={v.version} className="ag-version" data-current={now||undefined}><span><span>{trn('agent.version', { version: v.version })}{v.note?` · ${v.note}`:''}</span><small>{v.source==='seed'?tr('agent.firstVersion'):(v.createdAt??'').slice(0,16).replace('T',' ')}</small></span>
    {now?<small className="ag-ok">{tr('agent.now')}</small>:<button type="button" className="dk-icon" aria-label={tr('agent.restoreVersion', { version: String(v.version) })} title={tr('agent.restoreAsANewVersion')} disabled={off} onClick={()=>void card.rollback(v.version).then(()=>{if(card.getSnapshot().saved){forgetFacts(client,agentId);onDone(tr('agent.personalityVersionRestored',{version:String(v.version)}));}})}><UiIcon name="history" size={14}/></button>}</div>;}):<p className="ag-muted" role="status">{tr('agent.readingVersions')}</p>}
   <small className="ag-muted">{tr('agent.aPersonalityChangesHowIt')}</small>
  </aside>
  {choosing&&<ChoosePersonality client={client} current={assignment?.id} onClose={()=>setChoosing(false)} onPick={e=>{setChoosing(false);void assign({id:e.id,revision:e.revision,name:e.profile.name},assignment??undefined);}}/>}
 </div>;
}

/** The library's personalities as faces; one click picks. */
export function PersonalityFaces({client,value,onPick,disabled,autoPick}:{client:SessionClient;value?:string;onPick:(e:Entry)=>void;disabled?:boolean;autoPick?:string}){
 const [entries,setEntries]=useState<Entry[]|null>(null),[failed,setFailed]=useState(false),[retry,setRetry]=useState(0);
 useEffect(()=>{let live=true;setFailed(false);void rpc<{personalities:Entry[]}>(client,'GET',P).then(r=>{if(!live)return;const all=r.personalities.filter(e=>!e.archived);setEntries(all);const first=autoPick&&!value&&all.find(e=>e.id===autoPick);if(first)onPick(first);}).catch(()=>{if(live)setFailed(true);});return()=>{live=false;};},[client,retry]);
 if(failed)return <p role="status">{tr('agent.thePersonalityLibraryCouldNot')} <button type="button" className="link-button" onClick={()=>setRetry(n=>n+1)}>{tr('agent.tryAgain')}</button></p>;
 if(!entries)return <p className="ag-muted" role="status">{tr('agent.readingPersonalities')}</p>;
 return <div className="ag-faces" role="radiogroup" aria-label={tr('agent.personality')}>{entries.map(e=><button type="button" role="radio" aria-checked={value===e.id} key={e.id} className="ag-face-card" disabled={disabled} onClick={()=>onPick(e)}><PersonalityMark profile={e.profile} size={34}/><b>{e.profile.name}</b><small dir="auto">{e.profile.description}</small></button>)}</div>;
}
function ChoosePersonality({client,current,onPick,onClose}:{client:SessionClient;current?:string;onPick:(e:Entry)=>void;onClose:()=>void}){
 return <Sheet title={tr('agent.chooseAPersonality')} wide onClose={onClose} actions={<button type="button" onClick={onClose}>{tr('agent.cancel')}</button>}><PersonalityFaces client={client} value={current} onPick={onPick}/><p className="fine-print">{tr('agent.editTheLibrarySPersonalities')}</p></Sheet>;
}
