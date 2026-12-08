import {UiIcon} from './ui-icons';
import {useEffect,useRef,useState} from 'react';
import type {ConversationsController} from './conversations';
import { tr } from './i18n';
type FolderView=Awaited<ReturnType<ConversationsController['browseProjectFolders']>>;
/** Opens only after an explicit click; cancel never changes the selected folder. */
export function ProjectFolderPicker({controller,onSelect,onClose}:{controller:ConversationsController;onSelect:(path:string)=>void;onClose:()=>void}){
 const [pathDraft,setPathDraft]=useState(''),[query,setQuery]=useState('');
 const dialog=useRef<HTMLDialogElement>(null),sequence=useRef(0);const [view,setView]=useState<FolderView|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState('');
 const load=async(path?:string)=>{const key=++sequence.current;setBusy(true);setError('');try{const next=await controller.browseProjectFolders(path);if(key===sequence.current){setView(next);setPathDraft(next.path);setQuery('');}}catch{if(key===sequence.current)setError(tr('project.thisFolderCouldNotBe'));}finally{if(key===sequence.current)setBusy(false);}};
 useEffect(()=>{const focus=document.activeElement;dialog.current?.showModal();void load();return()=>{sequence.current++;dialog.current?.close();if(focus instanceof HTMLElement)focus.focus();};},[controller]);
 return <dialog ref={dialog} className="folder-picker" aria-label={tr('project.chooseProjectFolder')} onCancel={e=>{e.preventDefault();onClose();}}>
  <h3>{tr('project.chooseProjectFolder')}</h3><p className="fine-print">{tr('project.browseFoldersOnThisComputer')}</p>
  <form className="folder-path-entry" onSubmit={e=>{e.preventDefault();void load(pathDraft.trim()||undefined);}}><button type="button" title={tr('project.upOneFolder')} aria-label={tr('project.upOneFolder')} disabled={busy||!view?.parent} onClick={()=>void load(view!.parent!)}><UiIcon name="arrow-up" size={15}/></button><label><span className="sr-only">{tr('project.folderPath')}</span><input aria-label={tr('project.folderPath')} dir="ltr" value={pathDraft} disabled={busy} onChange={e=>setPathDraft(e.target.value)} placeholder={tr('project.enterAFolderPath')}/></label><button type="submit" title={tr('project.openFolderPath')} aria-label={tr('project.openFolderPath')} disabled={busy}><UiIcon name="arrow-up" size={15}/></button></form>
  <label className="folder-search"><UiIcon name="search" size={14}/><input type="search" aria-label={tr('project.filterFolders')} value={query} onChange={e=>setQuery(e.target.value)} placeholder={tr('project.filterThisFolder')}/></label>
  {busy&&<p role="status">{tr('project.loadingFolders')}</p>}{error&&<p role="alert">{error} <button type="button" onClick={()=>void load(view?.path)}>{tr('project.tryAgain')}</button></p>}
  <ul className="folder-picker-list" aria-label={tr('project.folders')}>{view?.entries.filter(entry=>entry.name.toLowerCase().includes(query.toLowerCase())).map(entry=><li key={entry.path}><button type="button" disabled={busy} onClick={()=>void load(entry.path)}><UiIcon name="folder" size={15}/>{entry.name}</button></li>)}</ul>
  {view&&!busy&&!view.entries.length&&!error&&<p>{tr('project.noSubfoldersYouCanChoose')}</p>}{view?.truncated&&<p>{tr('project.onlyTheFirst500Folders')}</p>}
  <div className="actions"><button type="button" className="primary" disabled={busy||!!error||!view?.selectable} onClick={()=>view&&onSelect(view.path)}>{tr('project.useThisFolder')}</button><button type="button" onClick={onClose}>{tr('project.cancel')}</button></div>
 </dialog>;
}
