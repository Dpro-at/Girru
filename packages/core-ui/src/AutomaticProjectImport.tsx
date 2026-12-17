import {useEffect,useRef,useState} from 'react';
import type {SessionClient} from './session';
import { tr, dateLocale } from './i18n';
type Settings={enabled:boolean;intervalMinutes:15|30|60;nextRun:number;lastRun:number|null;status:'idle'|'scanning'|'importing'|'review'|'error';lastImported:number;lastProposed:number;notice:string};
const PATH='/api/memory/import/local/automatic';
/** A saved local schedule; enabling it explicitly opts into direct saving of extracted memories. */
export function AutomaticProjectImport({client}:{client:SessionClient}){
 const [settings,setSettings]=useState<Settings>(),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const live=useRef(true),ticket=useRef(0),saving=useRef(false);
 useEffect(()=>{
  live.current=true;
  async function load(){if(saving.current)return;const t=++ticket.current;try{const r=await client.request({method:'GET',path:PATH} as never);if(live.current&&ticket.current===t&&r.status===200)setSettings((r.body as {settings:Settings}).settings);}catch{/* Retry with the next status refresh. */}}
  void load();const timer=setInterval(()=>void load(),5000);return()=>{live.current=false;ticket.current++;clearInterval(timer);};
 },[client]);
 async function save(enabled:boolean,intervalMinutes:Settings['intervalMinutes']){
  if(busy)return;saving.current=true;const t=++ticket.current;setBusy(true);setNotice('');
  try{const r=await client.request({method:'PUT',path:PATH,body:{enabled,intervalMinutes}} as never);if(!live.current||ticket.current!==t)return;if(r.status!==200)throw Error();setSettings((r.body as {settings:Settings}).settings);}
  catch{if(live.current)setNotice(tr('project.automaticImportSettingsCouldNot'));}
  finally{saving.current=false;if(live.current)setBusy(false);}
 }
 /** Scan now: search the computer for new or changed project files, memory files, SSH keys, skills and MCP servers right away. */
 async function scanNow(){
  if(busy)return;setBusy(true);setNotice('');
  try{const r=await client.request({method:'POST',path:PATH+'/run',body:{}} as never);if(!live.current)return;if(r.status!==200)throw Error();setSettings((r.body as {settings:Settings}).settings);}
  catch{if(live.current)setNotice(tr('project.theScanCouldNotStart'));}
  finally{if(live.current)setBusy(false);}
 }
 return <section className="local-import-job" aria-label={tr('project.automaticProjectFileImport')}>
  <div className="local-import-tools"><label><input type="checkbox" role="switch" checked={settings?.enabled??false} disabled={!settings||busy} onChange={e=>void save(e.target.checked,settings?.intervalMinutes??60)}/> {tr('project.automaticImport')}</label>
   <label>{tr('project.checkForNewFiles')} <select aria-label={tr('project.automaticImportInterval')} value={settings?.intervalMinutes??60} disabled={!settings||busy} onChange={e=>void save(settings?.enabled??false,Number(e.target.value) as Settings['intervalMinutes'])}><option value={15}>{tr('project.every15Minutes')}</option><option value={30}>{tr('project.every30Minutes')}</option><option value={60}>{tr('project.everyHour')}</option></select></label>
   <button type="button" disabled={!settings?.enabled||busy||settings.status==='scanning'||settings.status==='importing'} onClick={()=>void scanNow()}>{settings?.status==='scanning'||settings?.status==='importing'?tr('project.scanning'):tr('project.scanNow')}</button></div>
  <p className="fine-print">{tr('project.newOrChangedProjectFiles')}</p>
  {!settings?<p role="status">{tr('project.loadingAutomaticImportSettings')}</p>:<><p role="status">{settings.enabled?tr('project.automaticImportOn', { status: String(settings.status) }):tr('project.automaticImportOff')}. {settings.notice}</p>
   {settings.enabled&&<p className="fine-print">{tr('project.nextCheck')} {settings.nextRun>Date.now()?new Date(settings.nextRun).toLocaleString(dateLocale()):tr('project.dueNow')}. {settings.lastRun?tr('project.lastCheckFilesNewMemories', { value2: String(new Date(settings.lastRun).toLocaleString(dateLocale())), lastImported: String(settings.lastImported), lastProposed: String(settings.lastProposed) }):''}</p>}</>}
  {notice&&<p role="alert">{notice}</p>}
 </section>;
}
