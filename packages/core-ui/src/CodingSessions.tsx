import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {LocalImportController} from './local-import';
import type {LocalSession} from './local-import-contract.js';
import type {SessionClient} from './session';
import type {ConversationsController} from './conversations';
import { tr, trn } from './i18n';

/** Search only sanitized catalogue metadata, never the source files. */
export function codingSessionMatches(sessions:readonly LocalSession[],folder:string,query='',source=''){
 const root=folder.replace(/\/$/,''),needle=query.trim().toLowerCase();
 return sessions.filter(row=>(row.source==='claude-code'||row.source==='codex'||row.source==='antigravity')&&row.cwd?.replace(/\/$/,'')===root&&(!source||row.source===source)&&row.title.toLowerCase().includes(needle))
  .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)||a.id.localeCompare(b.id));
}

const appName=(source:string)=>source==='codex'?'Codex':source==='antigravity'?'Antigravity':tr('code.claudeCode');
type Props={client:SessionClient;controller:ConversationsController;folder:string};
/** The reader is made and closed by one effect, so React's dev double-mount (StrictMode) never leaves a closed one on screen. */
export function CodingSessions(props:Props){
 const [reader,setReader]=useState<LocalImportController>(),{client}=props;
 useEffect(()=>{const c=new LocalImportController(client);setReader(c);return()=>c.dispose();},[client]);
 return reader?<SessionList {...props} reader={reader}/>:null;
}
function SessionList({controller,folder,reader:c}:Props&{reader:LocalImportController}){
 const s=useSyncExternalStore(c.subscribe,c.getSnapshot,c.getSnapshot);
 const [query,setQuery]=useState(''),[source,setSource]=useState(''),[page,setPage]=useState(0);
 const box=useRef<HTMLElement>(null),shown=useRef<{id?:string;height:number}>({height:0});
 // A conversation opens at its newest message; older ones added above leave the reader where they were.
 useLayoutEffect(()=>{
  const el=box.current;if(!el)return;
  if(s.preview){if(s.preview.id!==shown.current.id)el.scrollTop=el.scrollHeight;else el.scrollTop+=el.scrollHeight-shown.current.height;}
  shown.current={id:s.preview?.id,height:el.scrollHeight};
 },[s.preview]);
 const all=codingSessionMatches(s.sessions,folder),rows=codingSessionMatches(s.sessions,folder,query,source);
 const current=Math.min(page,Math.max(0,Math.ceil(rows.length/20)-1)),start=current*20;
 const resetPreview=()=>{setPage(0);c.closePreview();};
 return <section ref={box} className="coding-sessions" aria-label={tr('code.previousCodingSessions')}>
  <button type="button" className="link-button" disabled={s.phase==='loading'} onClick={()=>{c.closePreview();void c.load();}}>{s.phase==='loading'?tr('code.lookingForCodingSessions'):tr('code.browseClaudeCodeCodexSessions')}</button>
  {s.phase==='ready'&&<>
   <p className="fine-print">{tr('code.previousLocalSessionsInThis')}</p>
   <div className="catalogue-filters">
    <label>{tr('code.search')}<input type="search" aria-label={tr('code.searchCodingSessions')} placeholder={tr('code.conversationTitle')} value={query} onChange={e=>{setQuery(e.target.value);resetPreview();}}/></label>
    <label>{tr('code.source')}<select aria-label={tr('code.sessionSource')} value={source} onChange={e=>{setSource(e.target.value);resetPreview();}}><option value="">{tr('code.allCodingApps')}</option><option value="claude-code">{tr('code.claudeCode')}</option><option value="codex">Codex</option><option value="antigravity">{appName('antigravity')}</option></select></label>
    <button type="button" onClick={()=>{setQuery('');setSource('');resetPreview();}}>{tr('code.clearSessionFilters')}</button>
   </div>
   <p className="fine-print" role="status">{trn('code.ofFolderSessionsNewestFirst', { length: rows.length, length2: all.length })}</p>
   {!rows.length&&<p>{all.length?tr('code.noSessionsMatchTheseFilters'):tr('code.noMatchingRecentSessionsFound')}</p>}
   <ul aria-label={tr('code.codingSessionResults')}>{rows.slice(start,start+20).map(row=><li className="coding-session-row" key={row.id}>
    <button type="button" className="link-button" onClick={()=>void c.preview(row.id)}>{appName(row.source)} · {row.title||tr('code.untitledSession')}</button>
    <span className="fine-print">{row.updatedAt.slice(0,10)}{row.turns!==null&&<> · {row.turns} turns</>}</span>
   </li>)}</ul>
   {rows.length>20&&<div className="actions" aria-label={tr('code.codingSessionPages')}><button type="button" disabled={!current} onClick={()=>{setPage(current-1);c.closePreview();}}>{tr('code.previousSessions')}</button><span>{start+1}–{Math.min(start+20,rows.length)} of {rows.length}</span><button type="button" disabled={start+20>=rows.length} onClick={()=>{setPage(current+1);c.closePreview();}}>{tr('code.nextSessions')}</button></div>}
  </>}
  {s.phase==='error'&&<p role="alert">{tr('code.codingSessionsCouldNotBe')}</p>}
  {s.previewLoading&&<p role="status">{tr('code.readingConversation')}</p>}{s.previewError&&<p role="alert">{s.previewError}</p>}
  {s.preview&&<div className="coding-session-preview" style={{overflowAnchor:'none'}}><h4>{tr('code.previousConversation')}</h4>
   {s.preview.older!==null&&<button type="button" className="link-button" disabled={s.olderLoading} onClick={()=>void c.olderMessages()}>{s.olderLoading?tr('code.readingConversation'):tr('code.showOlderMessages')}</button>}
   {s.preview.messages.map((m,i)=><div key={i}><strong>{m.role==='user'?tr('code.you'):tr('code.assistant')}</strong><p dir="auto">{m.text}</p></div>)}
   {s.preview.messages.some(m=>m.cut)&&<p>{tr('code.previewShortenedNativeContinuationRetains')}</p>}
   {s.preview.source==='antigravity'?<p>{tr('code.antigravityTextOnly')}</p>:<button type="button" onClick={()=>{const row=rows.find(r=>r.id===s.preview?.id);if(row&&(row.source==='codex'||row.source==='claude-code')){controller.resumeCodingSession(row.id,row.source);c.closePreview();}}}>{tr('code.continueThisCodingSession')}</button>}<button type="button" onClick={()=>c.closePreview()}>{tr('code.closePreview')}</button>
  </div>}
 </section>;
}
