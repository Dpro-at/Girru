import { useEffect, useRef, useState } from 'react';
import type { SessionClient } from './session';
import type { LocalImportController } from './local-import';
import { tr, trn } from './i18n';
type Document = { id: string; root: string; relative: string; bytes: number; imported: boolean };
type Preview = { id: string; name: string; text: string; truncated: boolean };
const BASE='/api/memory/import/local/documents';
/** Explicit folder choice and redacted previews; import work belongs to the server. */
export function ProjectFilesImport({client,controller,busy}:{client:SessionClient;controller:LocalImportController;busy:boolean}) {
 const [roots,setRoots]=useState<string[]>([]),[folder,setFolder]=useState(''),[documents,setDocuments]=useState<Document[]>([]),[selected,setSelected]=useState<string[]>([]);
 const [query,setQuery]=useState('');
 const visible=documents.filter(d=>!query.trim()||(d.relative+' '+d.root).toLowerCase().includes(query.trim().toLowerCase()));
 const [preview,setPreview]=useState<Preview>(),[notice,setNotice]=useState(''),[loading,setLoading]=useState(false);
 const alive=useRef(true),ticket=useRef(0),savedCursor=useRef<string|undefined>(undefined);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;ticket.current++;};},[]);
 const add=(paths:string[])=>{setRoots(old=>[...new Set([...old,...paths])].slice(0,8));setDocuments([]);setSelected([]);setPreview(undefined);setLoading(false);ticket.current++;};
 async function choose(){try{const bridge=(window as unknown as {dproApp?:{chooseProjectFolders?:()=>Promise<string[]>}}).dproApp;if(!bridge?.chooseProjectFolders){setNotice(tr('project.enterAProjectFolderPath'));return;}const paths=await bridge.chooseProjectFolders();if(alive.current&&paths.length)add(paths);}catch{if(alive.current)setNotice(tr('project.theFolderChooserCouldNot'));}}
 async function scan(automatic=false,resume=false){const t=++ticket.current;setLoading(true);setNotice(tr('project.searchingForProjectFiles'));setPreview(undefined);setSelected([]);setQuery('');
  const found=new Map<string,Document>(resume?documents.map(d=>[d.id,d]):[]);if(!resume){setDocuments([]);savedCursor.current=undefined;}let cursor=resume?savedCursor.current:undefined;
  try{do{
   const r=await client.request({method:'POST',path:BASE,body:automatic?{auto:true,...(cursor?{cursor}:{})}:{roots}} as never);if(!alive.current||ticket.current!==t)return;
   if(r.status!==200)throw Error();const body=r.body as {documents:Document[];limited:boolean;scanned:number;nextCursor:string|null};
   for(const doc of body.documents)found.set(doc.id,doc);setDocuments([...found.values()]);cursor=body.nextCursor??undefined;savedCursor.current=cursor;
   setNotice(cursor?tr('project.searchingCheckedEntriesProjectFiles', { scanned: String(body.scanned), size: String(found.size) }):tr('project.searchCompleteProjectFilesFound', { size: String(found.size), value: String(body.limited?' Some folders reached the scan limit; choose a smaller folder to scan further.':'') }));
  }while(automatic&&cursor);
  }catch{if(alive.current&&ticket.current===t)setNotice(tr('project.theSearchCouldNotFinish'));}
  finally{if(alive.current&&ticket.current===t)setLoading(false);}
 }
 async function open(id:string){const t=++ticket.current;setPreview(undefined);setNotice(tr('project.openingRedactedPreview'));
  try{const r=await client.request({method:'GET',path:BASE+'/'+id} as never);if(!alive.current||ticket.current!==t)return;if(r.status!==200)throw Error();setPreview(r.body as Preview);setNotice('');}
  catch{if(alive.current&&ticket.current===t)setNotice(tr('project.theFileIsUnavailableOr'));}
 }
 useEffect(()=>{void scan(true);},[]);
 return <section className="local-import-preview" aria-label={tr('project.projectFilesImport')}>
  <h3>{tr('project.importProjectFiles')}</h3><p className="fine-print">{tr('project.yourComputerIsScannedAutomatically')}</p>
  <div className="local-import-tools"><button type="button" disabled={busy||loading} onClick={()=>void scan(true)}>{tr('project.scanComputer')}</button><button type="button" disabled={busy||loading} onClick={()=>void choose()}>{tr('project.chooseFolders')}</button>
   <input aria-label={tr('project.projectFolderPath')} placeholder="/path/to/project" value={folder} disabled={busy||loading} onChange={e=>setFolder(e.target.value)}/>
   <button type="button" disabled={busy||loading||!folder.startsWith('/')} onClick={()=>{add([folder.trim()]);setFolder('');}}>{tr('project.addFolder')}</button></div>
  <ul>{roots.map(root=><li key={root}><code>{root}</code> <button type="button" disabled={busy||loading} aria-label={tr('project.removeFolder', { root: String(root) })} onClick={()=>{setRoots(roots.filter(r=>r!==root));setDocuments([]);setSelected([]);setPreview(undefined);}}>{tr('project.remove')}</button></li>)}</ul>
  <button type="button" disabled={!roots.length||busy||loading} onClick={()=>void scan()}>{loading?tr('project.searching'):tr('project.findProjectFiles')}</button>
  {loading&&<button type="button" onClick={()=>{ticket.current++;setLoading(false);setNotice(tr('project.searchPausedFilesAlreadyFound'));}}>{tr('project.pauseSearch')}</button>}
  {!loading&&savedCursor.current&&<button type="button" onClick={()=>void scan(true,true)}>{tr('project.continueSearch')}</button>}
  {notice&&<p role="status">{notice}</p>}
  {!!documents.length&&<><p className="fine-print">{tr('project.duplicateFileContentIsListed')}</p>
   <input aria-label={tr('project.filterProjectFiles')} placeholder={tr('project.findByFileNameOr')} value={query} onChange={e=>setQuery(e.target.value)}/><div className="local-import-tools"><button type="button" disabled={busy} onClick={()=>setSelected(visible.filter(d=>!d.imported).slice(0,400).map(d=>d.id))}>{tr('project.selectNewFilesUpTo')}</button>
    <button type="button" disabled={busy||!selected.length} onClick={()=>{void controller.importDocuments(selected);setSelected([]);}}>{trn('project.importSelectedFiles', { length: selected.length })}</button></div>
   <p className="fine-print">{trn('project.matchingFilesShowingTheFirst', { length: visible.length })}</p><ul>{visible.slice(0,200).map(doc=><li key={doc.id}><div className="local-import-row"><input type="checkbox" aria-label={tr('project.selectFile', { relative: String(doc.relative) })} checked={selected.includes(doc.id)} disabled={busy||doc.imported} onChange={()=>setSelected(old=>old.includes(doc.id)?old.filter(id=>id!==doc.id):[...old,doc.id])}/>
    <button type="button" className="local-import-open" disabled={loading} onClick={()=>void open(doc.id)} aria-label={tr('project.previewFile', { relative: String(doc.relative) })}><span>{doc.relative}</span><span className="local-import-meta">{doc.root} · {Math.ceil(doc.bytes/1024)} KB{doc.imported?tr('project.imported'):''} {tr('project.preview')}</span></button></div></li>)}</ul></>}
  {preview&&<aside aria-label={tr('project.projectFilePreview')}><header><h4>{preview.name}</h4><button type="button" onClick={()=>{ticket.current++;setPreview(undefined);}}>{tr('project.closeFilePreview')}</button></header><p className="fine-print">{tr('project.readOnlySecretsMasked')} {preview.truncated?tr('project.previewShortenedImportReadsThe'):''}</p><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:'24rem',overflow:'auto'}} dir="auto">{preview.text}</pre></aside>}
 </section>;
}
