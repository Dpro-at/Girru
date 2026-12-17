import {useCallback,useEffect,useRef,useState} from 'react';
import {Sheet} from './desktop-ui';
import {UiIcon} from './ui-icons';
import {tr,trn, dateLocale } from './i18n';
import type {SessionClient} from './session';

/**
 * QSL-01 Q5, boards RC1–RC5 (backup-recovery-code): the recovery code that opens the
 * encrypted backups on a new computer. Made and shown once on this computer; Girru never
 * keeps it. Agents only see whether one exists and can ask the owner to make one.
 */
export interface RecoveryStatus { hasCode:boolean; createdAt:string|null; current:boolean; waitUntil:string|null; asked:boolean }
export interface FoundBackup { id:string; kind:string; at:string; madeOn:string|null; usable:boolean }

const errOf=(r:{body:unknown},fallback:string)=>{const b=r.body as {error?:unknown}|null;return typeof b?.error==='string'?b.error:fallback;};
const codeOf=(r:{body:unknown})=>(r.body as {code?:unknown}|null)?.code;
const dayWords=(at:string)=>new Date(at).toLocaleDateString(dateLocale(),{day:'numeric',month:'short',year:'numeric'});
const minutesUntil=(at:string|null,now=Date.now())=>at?Math.max(1,Math.ceil((Date.parse(at)-now)/60000)):0;
const folderPicker=()=>typeof window==='undefined'?undefined:(window as unknown as {dproApp?:{chooseProjectFolders?:(o?:{multiple:boolean})=>Promise<string[]>}}).dproApp?.chooseProjectFolders;
const baseName=(p:string)=>p.split(/[\\/]/).filter(Boolean).pop()??p;

export async function readRecoveryStatus(client:SessionClient):Promise<RecoveryStatus|null>{
 try{const r=await client.request({method:'GET',path:'/api/backups/recovery-code'});return r.status===200?r.body as RecoveryStatus:null;}catch{return null;}
}

/** RC1/RC5: one row in the summary box, under Keeps. */
export function RecoveryRow({status,onMake,onLost}:{status:RecoveryStatus;onMake:()=>void;onLost:()=>void}){
 const made=status.hasCode&&status.current;
 return <div className="backups-prop backups-recovery" data-missing={made?undefined:true}>
  <UiIcon name={made?'key':'alert'} size={14}/><span>{tr('settings-backups.rcRecoveryCode')}</span>
  <strong>{made?tr('settings-backups.rcMadeOn',{day:dayWords(status.createdAt!)}):tr('settings-backups.rcNotMadeYet')}</strong>
  <span className="backups-prop-acts">
   {made&&<button type="button" className="link" onClick={onLost}>{tr('settings-backups.rcLostYourCode')}</button>}
   <button type="button" className={made?'link':'primary'} onClick={onMake} title={tr('settings-backups.rcMakeTitle')}>{made?tr('settings-backups.rcMakeANewCode'):tr('settings-backups.rcMakeACode')}</button>
  </span>
 </div>;
}

/** RC2: (step 1, only when a code exists) confirm; step 2 shows the code once with Copy / Save as file / Print and a tick before Done. */
export function MakeCodeSheet({client,hasCode,onClose,onDone}:{client:SessionClient;hasCode:boolean;onClose:()=>void;onDone:()=>void}){
 const [step,setStep]=useState<1|2>(hasCode?1:2),[code,setCode]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [saved,setSaved]=useState(false),[askClose,setAskClose]=useState(false),[copied,setCopied]=useState(false);
 const clearTimer=useRef<number|undefined>(undefined);
 const make=useCallback(async()=>{
  setBusy(true);setError('');
  try{const r=await client.request({method:'POST',path:'/api/backups/recovery-code'});if(r.status!==200){setError(errOf(r,tr('settings-backups.rcCouldNotBeMade')));return;}setCode((r.body as {code:string}).code);setStep(2);}
  catch{setError(tr('settings-backups.rcCouldNotBeMade'));}finally{setBusy(false);}
 },[client]);
 const started=useRef(false);
 useEffect(()=>{if(!hasCode&&!started.current){started.current=true;void make();}},[hasCode,make]);
 useEffect(()=>()=>{window.clearTimeout(clearTimer.current);},[]);
 const copy=async()=>{
  try{await navigator.clipboard.writeText(code);setCopied(true);}catch{setError(tr('settings-backups.rcCouldNotCopy'));return;}
  // The clipboard is cleared after two minutes, if it still holds the code.
  window.clearTimeout(clearTimer.current);
  clearTimer.current=window.setTimeout(()=>{void navigator.clipboard.readText().then(t=>{if(t===code)return navigator.clipboard.writeText('');}).catch(()=>{});},120000);
 };
 const text=()=>`${tr('settings-backups.rcFileTitle')}\n\n${code}\n\n${tr('settings-backups.rcFileNote')}\n`;
 const saveFile=()=>{const url=URL.createObjectURL(new Blob([text()],{type:'text/plain'}));const a=document.createElement('a');a.href=url;a.download='Girru recovery code.txt';a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);};
 const print=()=>{
  const f=document.createElement('iframe');f.style.position='fixed';f.style.inlineSize='0';f.style.blockSize='0';f.style.border='0';document.body.appendChild(f);
  const d=f.contentDocument;if(!d){f.remove();return;}
  const pre=d.createElement('pre');pre.style.font='16px ui-monospace,monospace';pre.textContent=text();d.body.appendChild(pre);
  f.contentWindow?.focus();f.contentWindow?.print();window.setTimeout(()=>f.remove(),1000);
 };
 const close=()=>{if(step===2&&code&&!saved&&!askClose){setAskClose(true);return;}onClose();};
 if(step===1)return <Sheet title={tr('settings-backups.rcMakeANewCodeQ')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('settings-backups.cancel')}</button><button type="button" className="primary" disabled={busy} onClick={()=>void make()}><UiIcon name="key" size={14}/>{tr('settings-backups.rcMakeANewCodeShort')}</button></>}>
  <p>{tr('settings-backups.rcOldCodeStops')}</p>
  <p className="backups-alert" role="note"><UiIcon name="alert" size={14}/>{tr('settings-backups.rcOlderBackupsNeedOld')}</p>
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
 return <Sheet title={tr('settings-backups.rcYourRecoveryCode')} onClose={close} actions={askClose?<><button type="button" onClick={()=>setAskClose(false)}>{tr('settings-backups.rcKeepOpen')}</button><button type="button" className="danger" onClick={onClose}>{tr('settings-backups.rcCloseAnyway')}</button></>:<button type="button" className="primary" disabled={!saved} onClick={onDone}>{tr('settings-backups.rcDone')}</button>}>
  {!code?<p role="status">{busy?tr('settings-backups.rcMaking'):error}</p>:<>
   <p>{tr('settings-backups.rcWriteItDown')}</p>
   <code className="db-key-text backups-code" dir="ltr" aria-label={tr('settings-backups.rcYourRecoveryCode')}>{code}</code>
   <div className="backups-code-acts">
    <button type="button" className="tool" onClick={()=>void copy()} title={tr('settings-backups.rcCopyTitle')}><UiIcon name={copied?'check':'copy'} size={14}/>{copied?tr('settings-backups.rcCopied'):tr('settings-backups.rcCopy')}</button>
    <button type="button" className="tool" onClick={saveFile} title={tr('settings-backups.rcSaveTitle')}><UiIcon name="download" size={14}/>{tr('settings-backups.rcSaveAsFile')}</button>
    <button type="button" className="tool" onClick={print} title={tr('settings-backups.rcPrint')}><UiIcon name="file" size={14}/>{tr('settings-backups.rcPrint')}</button>
   </div>
   <p className="fine-print">{tr('settings-backups.rcKeepItAway')}</p>
   <label className="backups-saved"><input type="checkbox" checked={saved} onChange={e=>{setSaved(e.currentTarget.checked);setAskClose(false);}}/>{tr('settings-backups.rcISavedIt')}</label>
   {askClose&&<p className="backups-alert" role="alert"><UiIcon name="alert" size={14}/>{tr('settings-backups.rcCloseWithoutSaving')}</p>}
   {error&&<p className="backups-alert" role="alert">{error}</p>}
  </>}
 </Sheet>;
}

/** RC5: lost the code while this computer still works: make a new one; Girru then backs up. */
export function LostCodeSheet({onClose,onMake}:{onClose:()=>void;onMake:()=>void}){
 return <Sheet title={tr('settings-backups.rcLostYourCodeQ')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('settings-backups.cancel')}</button><button type="button" className="primary" onClick={onMake}><UiIcon name="key" size={14}/>{tr('settings-backups.rcMakeANewCodeShort')}</button></>}>
  <p>{tr('settings-backups.rcLostThisComputerWorks')}</p>
  <ul className="backups-steps"><li>{tr('settings-backups.rcLostStep1')}</li><li>{tr('settings-backups.rcLostStep2')}</li></ul>
  <p className="fine-print">{tr('settings-backups.rcLostOlder')}</p>
 </Sheet>;
}

/** RC3: restore a backup made on another computer with its recovery code. */
export function RestoreWithCodeSheet({client,backup,when,onClose,onRestarting}:{client:SessionClient;backup:{id:string;madeOn?:string|null};when:string;onClose:()=>void;onRestarting:(restarting:boolean)=>void}){
 const [code,setCode]=useState(''),[busy,setBusy]=useState(false),[problem,setProblem]=useState<null|'wrong'|'format'|'wait'|'other'>(null),[other,setOther]=useState('');
 const [waitUntil,setWaitUntil]=useState<string|null>(null),[noCode,setNoCode]=useState(false),[,tick]=useState(0);
 useEffect(()=>{void readRecoveryStatus(client).then(s=>{if(s?.waitUntil){setWaitUntil(s.waitUntil);setProblem('wait');}});},[client]);
 useEffect(()=>{if(!waitUntil)return;const t=window.setInterval(()=>{if(Date.parse(waitUntil)<=Date.now()){setWaitUntil(null);setProblem(null);}else tick(x=>x+1);},15000);return()=>window.clearInterval(t);},[waitUntil]);
 const from=backup.madeOn??tr('settings-backups.rcAnotherComputer');
 const go=async()=>{
  if(busy||!code.trim()||waitUntil)return;setBusy(true);setProblem(null);
  try{
   const r=await client.request({method:'POST',path:`/api/backups/${encodeURIComponent(backup.id)}/restore-with-code`,body:{code}});
   if(r.status===200){onRestarting((r.body as {restarting:boolean}).restarting);return;}
   const c=codeOf(r);
   if(c==='too_many_tries'){const s=await readRecoveryStatus(client);setWaitUntil(s?.waitUntil??null);setProblem('wait');}
   else if(c==='bad_code')setProblem('wrong');
   else if(c==='bad_code_format')setProblem('format');
   else{setOther(errOf(r,tr('settings-backups.errRestoreCouldNotStart')));setProblem('other');}
  }finally{setBusy(false);}
 };
 if(noCode)return <Sheet title={tr('settings-backups.rcCantOpenTitle')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('settings-backups.rcStartFresh')}</button><button type="button" className="primary" onClick={()=>setNoCode(false)}>{tr('settings-backups.rcTryAnotherCode')}</button></>}>
  <p>{tr('settings-backups.rcCantOpenBody')}</p>
  <p className="fine-print">{tr('settings-backups.rcStartFreshNote')}</p>
 </Sheet>;
 return <Sheet title={tr('settings-backups.rcEnterYourCode')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('settings-backups.cancel')}</button><button type="button" className="primary" disabled={busy||!code.trim()||!!waitUntil} onClick={()=>void go()}><UiIcon name="undo" size={14}/>{busy?tr('settings-backups.rcChecking'):tr('settings-backups.rcContinue')}</button></>}>
  <p>{tr('settings-backups.rcMadeOnOther',{from,when})}</p>
  <input className="backups-code-input" dir="ltr" autoFocus spellCheck={false} autoComplete="off" aria-label={tr('settings-backups.rcRecoveryCode')} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" value={code} disabled={!!waitUntil} onChange={e=>{setCode(e.currentTarget.value);if(problem!=='wait')setProblem(null);}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void go();}}}/>
  <p className="fine-print">{tr('settings-backups.rcDashesFine')}</p>
  {problem==='wrong'&&<p className="backups-alert" role="alert"><UiIcon name="alert" size={14}/>{tr('settings-backups.rcWrongCode')}<br/>{tr('settings-backups.rcWrongCodeOlder')}</p>}
  {problem==='format'&&<p className="backups-alert" role="alert"><UiIcon name="alert" size={14}/>{tr('settings-backups.rcNotACode')}</p>}
  {problem==='wait'&&waitUntil&&<p className="backups-alert" role="alert"><UiIcon name="clock" size={14}/>{trn('settings-backups.rcTooManyTries',{minutes:minutesUntil(waitUntil)})}</p>}
  {problem==='other'&&<p className="backups-alert" role="alert">{other}</p>}
  <ul className="backups-steps"><li>{tr('settings-backups.girruBacksUpNow')}</li><li>{tr('settings-backups.girruStopsPutsThisBackup')}</li><li>{tr('settings-backups.youSignInAgain')}</li></ul>
  <p className="fine-print">{tr('settings-backups.rcTakesOver',{from})}</p>
  <button type="button" className="backups-text-link" onClick={()=>setNoCode(true)}>{tr('settings-backups.rcIDontHaveTheCode')}</button>
 </Sheet>;
}

/** RC4: bring a backup copied by hand (a drive, a shared folder). The picked folder is not changed. */
export function BringSheet({client,onClose,onBrought}:{client:SessionClient;onClose:()=>void;onBrought:(id:string)=>void}){
 const pick=folderPicker();
 const [folder,setFolder]=useState(''),[typed,setTyped]=useState(''),[found,setFound]=useState<FoundBackup[]|null>(null),[chosen,setChosen]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const find=useCallback(async(f:string)=>{
  setBusy(true);setError('');setFound(null);setChosen('');
  try{const r=await client.request({method:'POST',path:'/api/backups/bring/find',body:{folder:f}});if(r.status!==200){setError(errOf(r,tr('settings-backups.rcFolderCouldNotBeRead')));return;}
   const b=r.body as {folder:string;backups:FoundBackup[]};setFolder(b.folder);setFound(b.backups);setChosen(b.backups.find(x=>x.usable)?.id??'');}
  finally{setBusy(false);}
 },[client]);
 const choose=useCallback(async()=>{if(!pick)return;const [f]=await pick({multiple:false}).catch(()=>[] as string[]);if(f)void find(f);else if(!folder)onClose();},[pick,find,folder,onClose]);
 const started=useRef(false);
 useEffect(()=>{if(pick&&!started.current){started.current=true;void choose();}},[pick,choose]);
 const bring=async()=>{
  if(!chosen||busy)return;setBusy(true);setError('');
  try{const r=await client.request({method:'POST',path:'/api/backups/bring',body:{folder,id:chosen}});if(r.status!==200){setError(errOf(r,tr('settings-backups.rcCouldNotBring')));return;}onBrought(chosen);}
  finally{setBusy(false);}
 };
 const when=(at:string)=>new Date(at).toLocaleString(dateLocale(),{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
 const another=pick?<button type="button" onClick={()=>void choose()}><UiIcon name="folder" size={14}/>{tr('settings-backups.rcChooseAnotherFolder')}</button>:null;
 const title=found&&folder?tr('settings-backups.rcBackupsIn',{name:baseName(folder)}):tr('settings-backups.rcBringTitle');
 return <Sheet title={title} wide onClose={onClose} actions={<>{another}<button type="button" onClick={onClose}>{tr('settings-backups.cancel')}</button>{found&&found.length>0&&<button type="button" className="primary" disabled={!chosen||busy} onClick={()=>void bring()}><UiIcon name="download" size={14}/>{busy?tr('settings-backups.rcBringing'):tr('settings-backups.rcBringThisBackup')}</button>}</>}>
  {!pick&&<form className="backups-bring-path" onSubmit={e=>{e.preventDefault();if(typed.trim())void find(typed.trim());}}>
   <input dir="ltr" value={typed} onChange={e=>setTyped(e.currentTarget.value)} aria-label={tr('settings-backups.rcFolder')} placeholder={tr('settings-backups.rcFolderPlaceholder')}/>
   <button type="submit" disabled={!typed.trim()||busy}>{tr('settings-backups.rcFind')}</button>
  </form>}
  {busy&&!found&&<p role="status">{tr('settings-backups.rcLooking')}</p>}
  {found&&!found.length&&<div className="backups-empty"><UiIcon name="folder" size={24}/><p><strong>{tr('settings-backups.rcNoBackupsHere')}</strong><br/>{tr('settings-backups.rcChooseGirruBackups')}</p></div>}
  {found&&found.length>0&&<div className="backups-list backups-bring-list" role="listbox" aria-label={tr('settings-backups.rcBackupsFound')}>
   {found.map(x=><button key={x.id} type="button" role="option" className="backups-row" aria-selected={x.id===chosen} aria-disabled={!x.usable||undefined} disabled={!x.usable} onClick={()=>setChosen(x.id)}>
    <UiIcon name={x.usable?'shield':'alert'} size={14}/><strong>{when(x.at)}</strong><span>{x.madeOn?tr('settings-backups.rcFrom',{computer:x.madeOn}):''}</span><small>{x.usable?'':tr('settings-backups.rcDamaged')}</small></button>)}
  </div>}
  <p className="fine-print">{tr('settings-backups.rcBringNote')}</p>
  {error&&<p className="backups-alert" role="alert">{error}</p>}
 </Sheet>;
}
