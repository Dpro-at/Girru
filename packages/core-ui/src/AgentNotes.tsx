// STORE-MAP-01 P5 (boards P5a–P5c, approved 2026-11-03). Every part asks the
// server first and shows nothing new while GIRRU_STORE_P5 is off (404).
//  P5a AgentNotesRow: the agent's own notes as one row on top of its memories,
//      with an inspector (Edit over the version read, History, ⌘Z).
//  P5b NotesOutsideChip: MEMORY.md changed outside Girru → quiet chip, Review…,
//      a sheet with Girru's notes → the file, "Use it" or "Keep Girru's".
//  P5c Export agent… (⇧⌘E) and Import agent… (⇧⌘I) with the preview.
import {useEffect,useRef,useState} from 'react';
import type {PartDone} from './agent-card';
import type {SessionClient} from './session';
import {IconButton,Sheet} from './desktop-ui';
import {UiIcon} from './ui-icons';
import {ago,oneLine} from './memory-store';
import {NOTES_BYTES,PACKAGES_STATUS_PATH,notesPath,packagePath} from './agent-notes-contract.js';
import type {NotesOutside,NotesVersion,PackagePlan} from './agent-notes-contract.js';
import { tr, trn } from './i18n';

type Req=(method:'GET'|'PUT'|'POST',path:string,body?:unknown)=>Promise<{status:number;body:unknown}>;
const reqOf=(client:SessionClient):Req=>async(method,path,body)=>client.request({method,path,...(body===undefined?{}:{body})} as never) as Promise<{status:number;body:unknown}>;
const code=(b:unknown)=>(b as {code?:string}|null)?.code;
const CHANGE:Record<string,string>={baseline:'agent-notes.changeFirstCopy',create:'agent-notes.changeCreated',update:'agent-notes.changeChanged',import:'agent-notes.changeImported'};
const who=(by:string)=>by==='owner'?tr('agent-notes.byYou'):by==='agent'||by.startsWith('agent:')?tr('agent-notes.byTheAgent'):'Girru';

/** P5a: its own notes as one row above its memories, opening an inspector with History. */
export function AgentNotesRow({client,agentId,name,onDone}:{client:SessionClient;agentId:string;name:string;onDone:PartDone}){
 const req=reqOf(client);
 const [notes,setNotes]=useState<{content:string;hash:string}|null>(null),[open,setOpen]=useState(false),[editing,setEditing]=useState(false),[draft,setDraft]=useState('');
 const [history,setHistory]=useState<NotesVersion[]|null>(null),[clash,setClash]=useState(false),[busy,setBusy]=useState(false),[problem,setProblem]=useState('');
 const latest=useRef<{content:string;hash:string}|null>(null);latest.current=notes;
 async function load(){
  const st=await req('GET',notesPath(agentId,'/status')).catch(()=>null);
  if(st?.status!==200||!(st.body as {imported?:boolean}).imported){setNotes(null);return;}
  const r=await req('GET',notesPath(agentId));if(r.status===200){const b=r.body as {content:string;hash:string};setNotes({content:b.content,hash:b.hash});}
 }
 async function loadHistory(){const r=await req('GET',notesPath(agentId,'/history'));setHistory(r.status===200?(r.body as {versions:NotesVersion[]}).versions:[]);}
 useEffect(()=>{setOpen(false);setEditing(false);void load();},[agentId]);
 useEffect(()=>{if(open)void loadHistory();},[open,notes?.hash]);
 /** Save over the version read; a newer version asks Load latest / Keep mine. */
 async function save(text:string,over:{content:string;hash:string},undoable=true):Promise<boolean>{
  setBusy(true);setProblem('');
  try{
   const r=await req('PUT',notesPath(agentId),{content:text,expectedHash:over.hash});
   if(r.status!==200){if(code(r.body)==='memory_not_written')setClash(true);else setProblem(tr('agent-notes.nothingWasSavedTryAgain'));return false;}
   const b=r.body as {content:string;hash:string;redacted:boolean};setNotes({content:b.content,hash:b.hash});setEditing(false);
   if(b.redacted)setProblem(tr('agent-notes.valuesThatLookedLikePasswords'));
   if(undoable)onDone(tr('agent-notes.notesSaved',{name}),async()=>{const cur=latest.current;if(cur&&await save(over.content,cur,false))onDone(tr('agent-notes.changeUndone'));});
   return true;
  }catch{setProblem(tr('agent-notes.nothingWasSavedTryAgain'));return false;}finally{setBusy(false);}
 }
 async function settleClash(keepMine:boolean){
  setClash(false);const mine=draft;await load();
  const r=await req('GET',notesPath(agentId));if(r.status!==200)return;const now=r.body as {content:string;hash:string};
  if(keepMine)await save(mine,now);else{setDraft(now.content);setEditing(false);}
 }
 if(!notes)return null;
 return <section className="ag-notes" aria-label={tr('agent-notes.itsOwnNotes')}>
  <h3 className="ag-notes-head">{tr('agent-notes.itsOwnNotes')}</h3>
  <div className="dk-row ag-notes-row" role="button" tabIndex={0} aria-expanded={open} onClick={()=>setOpen(v=>!v)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setOpen(v=>!v);}}}>
   <span className="dk-row-icon"><UiIcon name="brain" size={14}/></span>
   <span className="dk-row-text"><span className="dk-row-main" dir="auto">{oneLine(notes.content)||tr('agent-notes.nothingWrittenYet')}</span><span className="dk-row-sub">{trn('agent-notes.whatItKeepsInMind', { name: name })}</span></span>
  </div>
  {open&&<aside className="dk-insp ag-notes-insp" aria-label={tr('agent-notes.itsOwnNotes')}>
   {problem&&<p className="ag-alert" role="alert">{problem}</p>}
   {editing?<form className="dk-edit" onSubmit={e=>{e.preventDefault();void save(draft,notes);}}>
    <textarea aria-label={tr('agent-notes.itsNotes')} dir="auto" rows={8} value={draft} maxLength={NOTES_BYTES} autoFocus onChange={e=>setDraft(e.target.value)}
     onKeyDown={e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();void save(draft,notes);}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setEditing(false);}}}/>
    <div className="actions"><button type="button" onClick={()=>setEditing(false)}>{tr('agent-notes.cancel')}</button><button type="submit" className="primary" disabled={busy||draft===notes.content}>{tr('agent-notes.save')}</button></div>
    <p className="fine-print">{tr('agent-notes.savedAsANewVersion')}</p>
   </form>:<p className="dk-insp-text ag-notes-text" dir="auto">{notes.content||tr('agent-notes.nothingWrittenYet')}</p>}
   {!editing&&<div className="dk-insp-icons"><IconButton icon="pencil" label={tr('agent-notes.edit')} shortcut="↩" onClick={()=>{setDraft(notes.content);setEditing(true);}}/><IconButton icon="close" label={tr('agent-notes.close')} shortcut="esc" onClick={()=>setOpen(false)}/></div>}
   <dl className="dk-facts"><dt>{tr('agent-notes.where')}</dt><dd>{tr('agent-notes.itsOwnDrawerNeverShared')}</dd><dt>{tr('agent-notes.history')}</dt><dd>{history===null?'…':`${history.length} ${history.length===1?'version':'versions'}`}</dd></dl>
   {history&&history.length>0&&<ol className="ag-mem-history">{history.map(v=><li key={v.version}><span className="fine-print">{ago(v.createdAt)} · {tr('agent-notes.historyChangeBy',{change:Object.hasOwn(CHANGE,v.change)?tr(CHANGE[v.change]):v.change,who:who(v.by)})}</span><span dir="auto">{v.content?oneLine(v.content):'—'}</span>
    {v.content!==null&&v.content!==notes.content&&<button type="button" className="link-button" disabled={busy} onClick={()=>void save(v.content!,notes)}>{tr('agent-notes.useThisVersion')}</button>}</li>)}</ol>}
  </aside>}
  {clash&&<Sheet title={tr('agent-notes.theNotesChangedWhileYou')} onClose={()=>setClash(false)} actions={<><button type="button" onClick={()=>void settleClash(false)}>{tr('agent-notes.loadLatest')}</button><button type="button" className="primary" onClick={()=>void settleClash(true)}>{tr('agent-notes.keepMine')}</button></>}>
   <p>{trn('agent-notes.orAnotherWindowSavedA', { name: name })}</p></Sheet>}
 </section>;
}

/** P5b: a quiet chip when MEMORY.md was changed outside Girru; nothing happens until the owner picks. */
export function NotesOutsideChip({client,agentId,onDone,onSettled}:{client:SessionClient;agentId:string;onDone:PartDone;onSettled:()=>void}){
 const req=reqOf(client);
 const [changed,setChanged]=useState(false),[outside,setOutside]=useState<NotesOutside|null>(null),[busy,setBusy]=useState(false),[problem,setProblem]=useState('');
 const status=async()=>{const r=await req('GET',notesPath(agentId,'/status')).catch(()=>null);setChanged(r?.status===200&&(r.body as {outsideChange?:boolean}).outsideChange===true);};
 useEffect(()=>{void status();},[agentId]);
 async function review(){setProblem('');const r=await req('GET',notesPath(agentId,'/outside'));if(r.status!==200){setProblem(tr('agent-notes.memoryMdCouldNotBe'));return;}const o=(r.body as {outside:NotesOutside|null}).outside;if(!o){setChanged(false);return;}setOutside(o);}
 async function pick(p:'use'|'keep'){
  if(!outside)return;setBusy(true);
  const r=await req('POST',notesPath(agentId,'/outside'),{pick:p,fileHash:outside.fileHash});setBusy(false);
  if(r.status!==200){if(code(r.body)==='changed'){setProblem(tr('agent-notes.memoryMdChangedAgainHere'));void review();}else setProblem(tr('agent-notes.nothingWasChangedTryAgain'));return;}
  const before=outside.notes;setOutside(null);setChanged(false);onSettled();
  if(p==='use')onDone(tr('agent-notes.notesNowUseMemoryMd'),async()=>{const cur=await req('GET',notesPath(agentId));if(cur.status===200){await req('PUT',notesPath(agentId),{content:before,expectedHash:(cur.body as {hash:string}).hash});onSettled();}});
  else onDone(tr('agent-notes.memoryMdWrittenBack'));
 }
 if(!changed)return null;
 return <>
  <p className="af-note af-outside" role="status"><UiIcon name="alert" size={14}/>{tr('agent-notes.memoryMdWasChangedOutside')}<button type="button" className="link-button" onClick={()=>void review()}>{tr('agent-notes.review')}</button></p>
  {problem&&!outside&&<p className="ag-alert" role="alert">{problem}</p>}
  {outside&&<Sheet wide title={tr('agent-notes.memoryMdChangedOutsideGirru')} onClose={()=>setOutside(null)} actions={<><button type="button" onClick={()=>setOutside(null)}>{tr('agent-notes.decideLater')}</button><button type="button" disabled={busy} onClick={()=>void pick('keep')}>{tr('agent-notes.keepGirruS')}</button><button type="button" className="primary" disabled={busy} onClick={()=>void pick('use')}>{tr('agent-notes.useIt')}</button></>}>
   {problem&&<p className="ag-alert" role="alert">{problem}</p>}
   <div className="ag-notes-compare">
    <div><h4>{tr('agent-notes.itsNotesInGirruBefore')}</h4><pre dir="auto">{outside.notes||'—'}</pre></div>
    <div><h4>{tr('agent-notes.memoryMdNowAfter')}</h4><pre dir="auto">{outside.file||'—'}</pre></div>
   </div>
   <p className="ag-muted">{trn('agent-notes.savesTheFileTextAs', { b: <b>{tr('agent-notes.useIt')}</b>, b2: <b>{tr('agent-notes.keepGirruS')}</b> })}</p>
  </Sheet>}
 </>;
}

/** P5c: whether agent packages are on (the switch); null while asking. */
export function useAgentPackages(client:SessionClient|undefined,owner=true){
 const [on,setOn]=useState<boolean|null>(null);
 useEffect(()=>{if(!client||!owner){setOn(false);return;}let live=true;void reqOf(client)('GET',PACKAGES_STATUS_PATH).then(r=>{if(live)setOn(r.status===200&&(r.body as {on?:boolean}).on===true);},()=>{if(live)setOn(false);});return()=>{live=false;};},[client,owner]);
 return on;
}

const fileOf=(name:string)=>`${name.replace(/[^\p{L}\p{N} _-]+/gu,'').trim()||'agent'}.girru-agent.json`;
/** P5c Export agent…: says once what goes in, then saves the package as a file (nothing is written by the server). */
export function ExportAgentSheet({client,agentId,name,onClose,onDone}:{client:SessionClient;agentId:string;name:string;onClose:()=>void;onDone:PartDone}){
 const [busy,setBusy]=useState(false),[problem,setProblem]=useState('');
 async function save(){
  setBusy(true);setProblem('');
  const r=await reqOf(client)('GET',packagePath(agentId)).catch(()=>null);setBusy(false);
  if(r?.status!==200){setProblem(tr('agent-notes.couldNotBeExportedTry', { name: String(name) }));return;}
  const url=URL.createObjectURL(new Blob([JSON.stringify(r.body,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download=fileOf(name);document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  onClose();onDone(`${name} exported as ${fileOf(name)}`);
 }
 return <Sheet title={tr('agent-notes.export', { name: String(name) })} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('agent-notes.cancel')}</button><button type="button" className="primary" disabled={busy} onClick={()=>void save()}>{tr('agent-notes.export2')}</button></>}>
  <div className="ag-import">
   <p>{trn('agent-notes.savesToTheFolderYou', { b: <b>{fileOf(name)}</b> })}</p>
   <p>{trn('agent-notes.whoItIsPersonalityText', { b: <b>{tr('agent-notes.goesIn')}</b> })}</p>
   <p>{trn('agent-notes.permissionsToolGrantsAccountsAnd', { b: <b>{tr('agent-notes.neverGoesIn')}</b> })}</p>
   {problem&&<p className="ag-alert" role="alert">{problem}</p>}
  </div>
 </Sheet>;
}

const SAY_IMPORT_KEYS:Record<string,string>={invalid_package:'agent-notes.importNotAPackage',not_an_agent_package:'agent-notes.importNotAPackage',schema_version:'agent-notes.importUnknownFormat',newer_package:'agent-notes.importNewerPackage',
 hash_mismatch:'agent-notes.importHashMismatch',secret_found:'agent-notes.importSecretFound',too_large:'agent-notes.importTooLarge',too_many_files:'agent-notes.importTooManyFiles',
 preview_changed:'agent-notes.importPreviewChanged',already_imported:'agent-notes.importAlreadyImported'};
/** The shown sentence for an import refusal code, or undefined for an unknown code. */
const sayImport=(c:string):string|undefined=>Object.hasOwn(SAY_IMPORT_KEYS,c)?tr(SAY_IMPORT_KEYS[c]):undefined;
/** P5c Import agent…: pick a file → preview (comes in / left out / this computer lacks) → import over the hash previewed. */
export function ImportAgentSheet({client,onClose,onImported}:{client:SessionClient;onClose:()=>void;onImported:(agentId:string,name:string,note:string)=>void}){
 const req=reqOf(client),pickRef=useRef<HTMLInputElement>(null);
 const [pkg,setPkg]=useState<unknown>(null),[plan,setPlan]=useState<PackagePlan|null>(null),[problem,setProblem]=useState(''),[busy,setBusy]=useState(false),[fileName,setFileName]=useState('');
 useEffect(()=>{pickRef.current?.click();},[]);
 async function preview(p:unknown){
  setBusy(true);setProblem('');
  const r=await req('POST','/api/agent-packages/preview',{package:p}).catch(()=>null);setBusy(false);
  if(r?.status!==200){setPlan(null);setProblem(sayImport(code(r?.body)??'')??tr('agent-notes.thePackageCouldNotBe'));return;}
  setPlan(r.body as PackagePlan);
 }
 async function pick(f:File|undefined){
  if(!f)return;setFileName(f.name);setPlan(null);
  if(f.size>4*1024*1024){setProblem(tr('agent-notes.importTooLarge'));return;}
  try{const p=JSON.parse(await f.text());setPkg(p);await preview(p);}catch{setProblem(tr('agent-notes.importNotAPackage'));}
 }
 async function doImport(again=false){
  if(!plan)return;setBusy(true);
  const r=await req('POST','/api/agent-packages/import',{package:pkg,expectedPackageHash:plan.packageHash,...(again?{again:true}:{})}).catch(()=>null);setBusy(false);
  if(r?.status!==200){const c=code(r?.body)??'';setProblem(sayImport(c)??tr('agent-notes.nothingWasImportedTryAgain'));if(c==='preview_changed')void preview(pkg);return;}
  const b=r.body as {agentId:string;refused:unknown[];missing:unknown[]};
  // The new agent may get another name when this one is taken, so the notice does not repeat the package's name.
  onImported(b.agentId,plan.agent.name,b.missing.length?tr('agent-notes.importedJoinedMissing',{count:b.missing.length}):tr('agent-notes.importedJoined'));
 }
 const kb=(n:number)=>n<1024?`${n} B`:`${Math.max(1,Math.round(n/1024))} KB`;
 return <Sheet wide title={tr('agent-notes.importAnAgent')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('agent-notes.cancel')}</button>
  {plan?.alreadyImported?<button type="button" className="primary" disabled={busy} onClick={()=>void doImport(true)}>{tr('agent-notes.importAgainAsANew')}</button>:<button type="button" className="primary" disabled={!plan||busy} onClick={()=>void doImport()}>{tr('agent-notes.importAsANewAgent')}</button>}</>}>
  <input ref={pickRef} type="file" accept=".json,application/json" hidden onChange={e=>void pick(e.target.files?.[0])}/>
  <div className="ag-import">
   <p className="ag-muted">{fileName?<><b>{fileName}</b> · </>:null}<button type="button" className="link-button" onClick={()=>pickRef.current?.click()}>{fileName?tr('agent-notes.chooseAnotherFile'):tr('agent-notes.chooseAPackageFile')}</button></p>
   {problem&&<p className="ag-alert" role="alert">{problem}</p>}
   {busy&&!plan&&<p className="ag-muted" role="status">{tr('agent-notes.readingThePackage')}</p>}
   {plan&&<>
    {plan.alreadyImported&&<p className="af-note" role="status"><UiIcon name="alert" size={14}/>{tr('agent-notes.thisExactPackageWasImported')}</p>}
    <div className="ag-import-cols">
     <section><h4><UiIcon name="check" size={13}/>{tr('agent-notes.comesIn')}</h4><ul>
      <li><b>{plan.agent.emoji} {plan.agent.name}</b>{plan.agent.description?` · ${oneLine(plan.agent.description)}`:''}</li>
      {plan.personality.text&&<li>{tr('agent-notes.itsPersonality')}</li>}{plan.instructions&&<li>{tr('agent-notes.itsInstructions')}</li>}
      {plan.specialties.map(s=><li key={`s${s.name}`}>{trn('agent-notes.specialty', { name: s.name })}</li>)}{plan.skills.map(s=><li key={`k${s.name}`}>{trn('agent-notes.skill', { name: s.name })}</li>)}
      {plan.knowledge.map(k=><li key={`f${k.name}`}>{k.name} · {kb(k.bytes)}{k.read?'':tr('agent-notes.keptOnly')}</li>)}
     </ul></section>
     <section><h4><UiIcon name="lock" size={13}/>{tr('agent-notes.leftOut')}</h4><ul>
      <li>{tr('agent-notes.permissionsAndToolGrantsYou')}</li><li>{tr('agent-notes.keysPasswordsAndConnections')}</li><li>{tr('agent-notes.itsNotesAndHistory')}</li>
      {plan.refused.map(r=><li key={r.field}>{r.field} · {r.why}</li>)}
     </ul></section>
     <section><h4><UiIcon name="alert" size={13}/>{tr('agent-notes.thisComputerLacks')}</h4>{plan.missing.length?<ul>{plan.missing.map(m=><li key={`${m.kind}${m.name}`}>{m.kind==='skill'?tr('agent-notes.skill2'):tr('agent-notes.specialty2')}{trn('agent-notes.notDownloaded', { name: m.name })}</li>)}</ul>:<p className="ag-muted">{tr('agent-notes.nothingEverythingItNeedsIs')}</p>}</section>
    </div>
    <p className="ag-muted">{tr('agent-notes.aNewAgentIsMade')}</p>
   </>}
  </div>
 </Sheet>;
}
