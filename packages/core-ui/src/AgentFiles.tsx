import {useEffect,useRef,useState} from 'react';
import type {DragEvent as ReactDragEvent,MouseEvent as ReactMouseEvent} from 'react';
import type {PartDone} from './agent-card';
import type {SessionClient} from './session';
import {ContextMenu,IconButton,Popover,Sheet,useMenu} from './desktop-ui';
import type {MenuItem} from './desktop-ui';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {DocumentEditor} from './DocumentEditor';
import {NotesOutsideChip} from './AgentNotes';
import {FilesInUse} from './AgentPaths';
import {LIBRARY_BYTES,fileName as validFileName,libraryPath} from './agent-library-contract.js';
import {pdfBase64,PDF_BYTES,PDF_UNREADABLE} from './doc-index';
import { tr, trn, dateLocale } from './i18n';

type Kind='who'|'mind'|'knowledge';
type Entry={name:string;kind:Kind;size:number;read:boolean};
type Removed={id:string;name:string;removedAt:string|null};
// STORE-MAP-01 P4 (T7a): Who it is is the personality record; `version` is the record's version shown.
type Open={name:string;kind:Kind;content:string;hash:string|null;managed:string|null;redacted:boolean;read:boolean;version?:number;readOnly?:boolean;unreadable?:string};
const isPdf=(n:string)=>/\.pdf$/i.test(n);
type Version={id:string;savedAt:string|null;size:number};
const WORDS:Record<Kind,string>={who:'agent-files.whoItIs',mind:'agent-files.whatItKeepsInMind',knowledge:''};
const titleOf=(e:{name:string;kind:Kind})=>e.kind==='knowledge'?e.name:tr(WORDS[e.kind]);
const iconOf=(e:{name:string;kind:Kind}):UiIconName=>e.kind==='who'?'smile':e.kind==='mind'?'brain':/\.(csv|json)$/i.test(e.name)?'database':'file';
const kb=(n:number)=>n<1024?`${n} B`:`${Math.max(1,Math.round(n/1024))} KB`;
const SAY:Record<string,string>={changed:'agent-files.sayChanged',too_large:'agent-files.sayTooLarge',not_pdf:'agent-files.sayNotPdf',read_only:'agent-files.sayReadOnly',name_taken:'agent-files.sayNameTaken',invalid_name:'agent-files.sayInvalidName',not_found:'agent-files.sayNotFound',too_many:'agent-files.sayTooMany',forbidden:'agent-files.sayForbidden'};
const say=(code?:string)=>tr(Object.hasOwn(SAY,code??'')?SAY[code??'']:'agent-files.sayNothingSaved');

/**
 * AF1–AF2: the files an agent reads — Who it is, What it keeps in mind and its
 * Knowledge folder. A file opens in the shared editor and saves as you go,
 * always over the version it read (a changed file is never overwritten
 * silently). Remove goes to Removed files with Restore.
 */
export function AgentFiles({client,agentId,name,onDone,onPersonality}:{client:SessionClient;agentId:string;name:string;onDone:PartDone;onPersonality?:()=>void}){
 const [list,setList]=useState<{files:Entry[];removed:Removed[]}|null|undefined>(),[open,setOpen]=useState<Open|null>(null),[draft,setDraft]=useState(''),[state,setState]=useState<'idle'|'saving'|'saved'|'changed'|'error'>('idle'),[problem,setProblem]=useState(''),[adding,setAdding]=useState(false),[showRemoved,setShowRemoved]=useState(false),[versions,setVersions]=useState<Version[]|null>(null),[dropping,setDropping]=useState(false);
 const menu=useMenu(),timer=useRef<ReturnType<typeof setTimeout>|null>(null),latest=useRef({open:null as Open|null,draft:''});
 latest.current={open,draft};
 const req=async(method:'GET'|'PUT'|'POST',path:string,body?:unknown)=>client.request({method,path,...(body===undefined?{}:{body})} as never);
 const load=async()=>{try{const r=await req('GET',libraryPath(agentId));setList(r.status===200?r.body as {files:Entry[];removed:Removed[]}:null);}catch{setList(null);}};
 async function pick(n:string){
  await flush();setProblem('');setVersions(null);
  try{const r=await req('GET',libraryPath(agentId,'/file',{name:n}));if(r.status!==200){setProblem(say((r.body as {code?:string})?.code));return;}const f=r.body as Open;setOpen(f);setDraft(f.content);setState('idle');}catch{setProblem(say());}
 }
 useEffect(()=>{setOpen(null);setList(undefined);void load().then(()=>void pick('PERSONALITY.md'));return()=>{if(timer.current)clearTimeout(timer.current);};},[agentId]);
 /** Save the draft over the version it was read from; a changed file asks Load latest / Keep mine. */
 async function save(text:string,f:Open,undoable=true){
  setState('saving');
  try{
   const r=await req('PUT',libraryPath(agentId,'/file'),{name:f.name,content:text,expectedHash:f.hash});
   const b=r.body as {hash?:string|null;redacted?:boolean;code?:string;version?:number};
   if(r.status!==200){setState(b?.code==='changed'?'changed':'error');if(b?.code!=='changed')setProblem(say(b?.code));return false;}
   const before=f.content;const next={...f,content:text,hash:b.hash??null,redacted:!!b.redacted,version:b.version??f.version};setOpen(next);setState('saved');
   // The saved text differs from the draft: show what was kept, then say why.
   if(b.redacted)void pick(f.name).then(()=>{setState('saved');setProblem(tr('agent-files.valuesThatLookedLikePasswords'));});
   if(undoable)onDone(tr('agent-files.fileSaved',{name:titleOf(f)}),async()=>{const cur=latest.current.open;if(cur?.name!==f.name)return;if(await save(before,cur,false)){setDraft(before);onDone(tr('agent-files.changeUndone'));}});
   void load();return true;
  }catch{setState('error');setProblem(say());return false;}
 }
 async function flush(){if(timer.current){clearTimeout(timer.current);timer.current=null;const {open:f,draft:d}=latest.current;if(f&&d!==f.content)await save(d,f);}}
 function edit(text:string){if(open?.readOnly)return;setDraft(text);if(!open||state==='changed')return;if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>{timer.current=null;const {open:f,draft:d}=latest.current;if(f&&d!==f.content)void save(d,f);},900);}
 async function loadLatest(keepMine:boolean){
  if(!open)return;const mine=draft;
  const r=await req('GET',libraryPath(agentId,'/file',{name:open.name}));if(r.status!==200){setProblem(say());return;}
  const f=r.body as Open;setOpen(f);setState('idle');
  if(keepMine){setDraft(mine);await save(mine,f);}else setDraft(f.content);
 }
 async function setRead(e:Entry,read:boolean){const r=await req('POST',libraryPath(agentId,'/read'),{name:e.name,read});if(r.status===200){void load();onDone(read?`${e.name}: it reads this file`:`${e.name}: no longer read`,async()=>{await req('POST',libraryPath(agentId,'/read'),{name:e.name,read:!read});void load();});}else setProblem(say((r.body as {code?:string})?.code));}
 async function remove(e:Entry){
  const r=await req('POST',libraryPath(agentId,'/remove'),{name:e.name});
  if(r.status!==200){setProblem(say((r.body as {code?:string})?.code));return;}
  const id=(r.body as {id:string}).id;if(open?.name===e.name){setOpen(null);setDraft('');}void load();
  onDone(tr('agent-files.fileWasRemoved',{name:e.name}),async()=>{await req('POST',libraryPath(agentId,'/restore'),{id});void load();});
 }
 async function restore(x:Removed){const r=await req('POST',libraryPath(agentId,'/restore'),{id:x.id});if(r.status===200){void load();onDone(tr('agent-files.fileIsBack',{name:x.name}));}else setProblem(say((r.body as {code?:string})?.code));}
 async function versionsOf(){if(!open)return;const r=await req('GET',libraryPath(agentId,'/versions',{name:open.name}));setVersions(r.status===200?(r.body as {versions:Version[]}).versions:[]);}
 async function useVersion(v:Version){if(!open)return;setVersions(null);const r=await req('GET',libraryPath(agentId,'/version',{name:open.name,id:v.id}));if(r.status!==200){setProblem(say());return;}const text=(r.body as {content:string}).content;setDraft(text);await save(text,open);}
 /** Dropped or picked files from this computer: text only, up to 1 MB each. */
 async function addFiles(items:File[]){
  for(const file of items.slice(0,20)){
   if(!validFileName(file.name)||['PERSONALITY.md','MEMORY.md'].includes(file.name)){setProblem(`${file.name}: ${SAY.invalid_name}`);continue;}
   const pdf=isPdf(file.name);
   if(file.size>(pdf?PDF_BYTES:LIBRARY_BYTES)){setProblem(tr('agent-files.isCanBeAdded', { name: String(file.name), kb: String(kb(file.size)), value: String(pdf?'PDFs up to 10 MB':'Text files up to 1 MB') }));continue;}
   // KNOW-INDEX-01: a PDF is kept as it is; its text is read with Girru's own reader.
   const r=await req('POST',libraryPath(agentId,'/file'),{name:file.name,content:pdf?await pdfBase64(file):await file.text()});
   if(r.status!==201){setProblem(`${file.name}: ${say((r.body as {code?:string})?.code)}`);continue;}
   if((r.body as {redacted?:boolean}).redacted)setProblem(tr('agent-files.valuesThatLookedLikePasswords2', { name: String(file.name) }));
   onDone(tr('agent-files.fileAdded',{name:file.name}));
  }
  await load();
 }
 const items=(e:Entry):MenuItem[]=>e.kind!=='knowledge'?[{label:tr('agent-files.copyAll'),icon:'copy',run:()=>void navigator.clipboard?.writeText(open?.name===e.name?draft:'')}]:[
  {label:e.read?tr('agent-files.stopReadingIt'):tr('agent-files.readItWhenItAnswers'),icon:e.read?'eye':'check',run:()=>void setRead(e,!e.read)},
  {label:tr('agent-files.copyAll'),icon:'copy',disabled:open?.name!==e.name,run:()=>void navigator.clipboard?.writeText(draft)},'sep',
  {label:tr('agent-files.remove'),icon:'trash',danger:true,shortcut:'⌫',run:()=>void remove(e)}];
 const drop=(e:ReactDragEvent)=>{e.preventDefault();setDropping(false);const fs=[...(e.dataTransfer?.files??[])];if(fs.length)void addFiles(fs);};
 if(list===undefined)return <section className="ag-part af-part" aria-label={tr('agent-files.files')}><p className="ag-muted" role="status">{tr('agent-files.readingItsFiles')}</p></section>;
 if(list===null)return <section className="ag-part af-part" aria-label={tr('agent-files.files')}><p className="ag-muted" role="status">{tr('agent-files.itsFilesCouldNotBe')} <button type="button" className="link-button" onClick={()=>void load()}>{tr('agent-files.tryAgain')}</button></p></section>;
 const always=list.files.filter(f=>f.kind!=='knowledge'),knowledge=list.files.filter(f=>f.kind==='knowledge');
 const row=(e:Entry)=><button type="button" role="option" key={e.name} aria-selected={open?.name===e.name} className="af-row" onClick={()=>void pick(e.name)} onContextMenu={(ev:ReactMouseEvent)=>{ev.preventDefault();menu.at(ev,items(e));}} onKeyDown={ev=>{if((ev.key==='Delete'||ev.key==='Backspace')&&e.kind==='knowledge'){ev.preventDefault();void remove(e);}}}>
  <span className={`af-tile af-${e.kind}${e.kind==='knowledge'&&!e.read?' af-off':''}`}><UiIcon name={iconOf(e)} size={13}/></span>
  <span className="af-row-text"><span>{titleOf(e)}</span><small>{e.kind==='who'?tr('agent-files.personalityMdPartFromPersonality'):e.kind==='mind'?tr('agent-files.memoryMdItsOwnNotes'):`${e.read?tr('agent-files.readWhenItAnswers'):tr('agent-files.foundWhenItHelps')}${isPdf(e.name)?' · PDF':''} · ${kb(e.size)}`}</small></span></button>;
 return <section className={`ag-part af-part${dropping?' af-dropping':''}`} aria-label={tr('agent-files.files')} onDragOver={e=>{if([...e.dataTransfer.types].includes('Files')){e.preventDefault();setDropping(true);}}} onDragLeave={e=>{if(!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node))setDropping(false);}} onDrop={drop}>
  <div className="af-grid">
   <div className="af-list">
    <div className="ag-head-row"><h3>{tr('agent-files.files')}</h3><button type="button" className="primary ag-main-button" title={tr('agent-files.addAFileOrDrop')} onClick={()=>setAdding(true)}><UiIcon name="plus" size={14}/>{tr('agent-files.addFile')}</button></div>
    <div role="listbox" aria-label={tr('agent-files.itsFiles')}>
     <h4>{tr('agent-files.readEveryTimeItAnswers')}</h4>{always.map(row)}
     <h4>{tr('agent-files.knowledge')}</h4>
     {knowledge.length?knowledge.map(row):<div className="ag-empty af-empty"><UiIcon name="folder" size={24}/><p>{tr('agent-files.giveItFilesToRead')}</p><button type="button" onClick={()=>setAdding(true)}>{tr('agent-files.addFile')}</button></div>}
     {list.removed.length>0&&<button type="button" className="af-row af-removed" aria-expanded={showRemoved} onClick={()=>setShowRemoved(v=>!v)}><span className="af-tile af-off"><UiIcon name="trash" size={13}/></span><span className="af-row-text"><span>{tr('agent-files.removedFiles')}</span><small>{trn('agent-files.restoreWithin30Days', { length: list.removed.length })}</small></span></button>}
     {showRemoved&&list.removed.map(x=><div key={x.id} className="af-removed-row"><span>{x.name}</span><button type="button" onClick={()=>void restore(x)}>{tr('agent-files.restore')}</button></div>)}
    </div>
    <p className="af-drop">{trn('agent-files.dropFilesHereToAdd', { br: <br/> })}</p>
   </div>
   <div className="af-doc">
    {problem&&<p className="ag-alert" role="alert">{problem}<button type="button" className="link-button" onClick={()=>setProblem('')}>{tr('agent-files.close')}</button></p>}
    {open?<>
     <div className="af-doc-head"><span><b>{titleOf(open)}</b><small>{open.kind==='knowledge'?(open.read?tr('agent-files.readWhenItAnswers'):tr('agent-files.notReadWhenItAnswers')):tr('agent-files.readEveryTimeItAnswers2', { name: String(open.name) })}</small></span>
      <span className="ag-anchor" data-popover-anchor><IconButton icon="history" label={tr('agent-files.earlierVersions')} disabled={open.kind==='mind'} onClick={()=>void versionsOf()}/>
       <Popover open={versions!==null} onClose={()=>setVersions(null)} label={tr('agent-files.earlierVersions')}><div className="af-versions">{versions?.length?versions.map(v=><button type="button" key={v.id} onClick={()=>void useVersion(v)}><span>{v.savedAt?new Date(v.savedAt).toLocaleString(dateLocale()):tr('agent-files.earlier')}</span><small>{trn('agent-files.restore2', { kb: kb(v.size) })}</small></button>):<p className="ag-muted">{tr('agent-files.noEarlierVersionsYet')}</p>}</div></Popover></span>
      <IconButton icon="more" label={tr('agent-files.moreForThisFile')} onClick={e=>{const entry=list.files.find(f=>f.name===open.name);if(entry)menu.at(e,items(entry));}}/></div>
     {state==='changed'&&<p className="ag-alert af-changed" role="alert"><UiIcon name="alert" size={14}/>{SAY.changed}<button type="button" onClick={()=>void loadLatest(false)}>{tr('agent-files.loadLatest')}</button><button type="button" onClick={()=>void loadLatest(true)}>{tr('agent-files.keepMine')}</button></p>}
     {open.kind==='who'&&open.managed&&<details className="af-managed"><summary><UiIcon name="smile" size={14}/><b>{tr('agent-files.writtenByPersonality')}</b><small>{tr('agent-files.showTheSettingsItWrote')}</small></summary>{onPersonality&&<button type="button" className="link-button" onClick={onPersonality}>{tr('agent-files.changeItInPersonality')}</button>}<pre>{open.managed}</pre></details>}
     {open.kind==='mind'&&<NotesOutsideChip client={client} agentId={agentId} onDone={onDone} onSettled={()=>void pick('MEMORY.md')}/>}
     {open.unreadable&&<p className="ag-alert" role="status"><UiIcon name="alert" size={14}/>{PDF_UNREADABLE[open.unreadable]??tr('agent-files.thisPdfCannotBeRead')} {tr('agent-files.nothingIsGuessedFromIt')}</p>}
     {open.readOnly&&!open.unreadable&&<p className="af-note"><UiIcon name="file" size={14}/>{tr('agent-files.theTextOfThisPdf')}{open.read?'':tr('agent-files.itFindsThePartThat')}</p>}
     {open.redacted&&<p className="af-note"><UiIcon name="lock" size={14}/>{tr('agent-files.valuesThatLookedLikePasswords3')}</p>}
     <DocumentEditor key={open.name+(open.hash??'')} inline title={`${name} · ${titleOf(open)}`} files={[{id:open.name,name:open.name,content:draft,...(open.readOnly?{readOnly:true}:{})}]} maxLength={open.kind==='mind'?32768:LIBRARY_BYTES} onChange={(_,text)=>edit(text)} onClose={()=>{}}/>
     <p className="af-status" role="status">{state==='saving'?tr('agent-files.saving'):state==='saved'?(open.kind==='who'&&open.version?tr('agent-files.savedAsVersionOfIts', { version: String(open.version) }):tr('agent-files.savedZUndoes')):state==='error'?tr('agent-files.notSaved'):' '}{open.kind==='who'&&open.managed?<span>{tr('agent-files.thePartWrittenByPersonality')}</span>:null}</p>
    </>:<div className="ag-empty"><UiIcon name="file" size={28}/><p>{tr('agent-files.selectAFileToRead')}</p></div>}
   </div>
  </div>
  <FilesInUse client={client} onDone={onDone}/>
  {adding&&<AddFileSheet onClose={()=>setAdding(false)} onAdd={async(file,read)=>{setAdding(false);if(file.content!==undefined){const r=await req('POST',libraryPath(agentId,'/file'),{name:file.name,content:file.content,read});if(r.status!==201){setProblem(say((r.body as {code?:string})?.code));return;}onDone(tr('agent-files.fileAdded',{name:file.name}));await load();void pick(file.name);}else await addFiles(file.files);}}/>}
  <ContextMenu menu={menu.menu} onClose={menu.close}/>
 </section>;
}

/** AF2a: a new empty file, or files from this computer. */
function AddFileSheet({onClose,onAdd}:{onClose:()=>void;onAdd:(file:{name:string;content:string;files:File[]}|{name:string;content?:undefined;files:File[]},read:boolean)=>void}){
 const [how,setHow]=useState<'new'|'computer'>('new'),[name,setName]=useState('notes.md'),[read,setRead]=useState(true),[picked,setPicked]=useState<File[]>([]);
 const pickRef=useRef<HTMLInputElement>(null);
 const ok=how==='new'?validFileName(name)&&!isPdf(name)&&!['PERSONALITY.md','MEMORY.md'].includes(name):picked.length>0;
 return <Sheet title={tr('agent-files.aFileForThisAgent')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('agent-files.cancel')}</button><button type="button" className="primary" disabled={!ok} onClick={()=>how==='new'?onAdd({name:name.trim(),content:'',files:[]},read):onAdd({name:'',files:picked},read)}>{tr('agent-files.addFile')}</button></>}>
  <div className="sa-sheet">
   <div className="sa-starts af-starts" role="radiogroup" aria-label={tr('agent-files.whereItComesFrom')}>
    <button type="button" role="radio" aria-checked={how==='new'} className="sa-start" onClick={()=>setHow('new')}><UiIcon name="file" size={16}/><b>{tr('agent-files.newEmptyFile')}</b><small>{tr('agent-files.writeItHere')}</small></button>
    <button type="button" role="radio" aria-checked={how==='computer'} className="sa-start" onClick={()=>{setHow('computer');pickRef.current?.click();}}><UiIcon name="download" size={16}/><b>{tr('agent-files.fromThisComputer')}</b><small>{picked.length?picked.map(f=>f.name).join(', '):tr('agent-files.pickOneOrMore')}</small></button>
   </div>
   <input ref={pickRef} type="file" multiple accept=".md,.txt,.csv,.json,.pdf,text/plain,text/markdown,text/csv,application/json,application/pdf" hidden onChange={e=>setPicked([...(e.target.files??[])])}/>
   {how==='new'&&<label className="ag-field">{tr('agent-files.name')}<input value={name} maxLength={82} onChange={e=>setName(e.target.value)}/></label>}
   {how==='new'&&<label className="sa-tool"><input type="checkbox" checked={read} onChange={e=>setRead(e.target.checked)}/><span>{tr('agent-files.itReadsThisFileWhen')}</span></label>}
   <p className="ag-muted">{tr('agent-files.textFilesMdTxtCsv')}</p>
  </div>
 </Sheet>;
}
