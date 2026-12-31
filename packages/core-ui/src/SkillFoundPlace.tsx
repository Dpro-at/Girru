import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {DiscoveryController} from './discovery-controller';
import {UiIcon} from './ui-icons';
import {IconButton,Tile} from './desktop-ui';
import {SkillTile} from './SkillsWorkspace';
import {blockedReason,skillFileSummary,skillTitle} from './skill-display';
import { tr, trn } from './i18n';
const RANK:Record<string,number>={new:0,changed:1,decision:2,imported:3,gone:4};
// Getters: the words are read when shown, in the chosen language.
const STATE:Record<string,string>={get new(){return tr('skills.foundStateNew');},get changed(){return tr('skills.foundStateChanged');},get decision(){return tr('skills.foundStateDecision');},get imported(){return tr('skills.foundStateImported');},get gone(){return tr('skills.foundStateGone');}};
/** SK3c / MC4: skills or MCP servers found on this computer by the same folder scan as Memory, one at a time (J / K).
 *  Add it (off) · Don't show again · Take out of Girru — the file on this computer never changes.
 *  An MCP server with a key first asks: Credentials or Leave it. Turning it on stays in All connections. */
export function SkillFoundPlace({c,active,kind='skill'}:{c:DiscoveryController;active:boolean;kind?:'skill'|'mcp'}){
 const mcp=kind==='mcp',word=mcp?'MCP servers':'skills',title=(name:string)=>mcp?name:skillTitle(name);
 const s=useSyncExternalStore(c.subscribe,c.getSnapshot,c.getSnapshot),[at,setAt]=useState(0),root=useRef<HTMLElement>(null);
 const items=(s.view?.items??[]).filter(i=>i.kind===kind&&i.state!=='ignored').sort((a,b)=>(RANK[a.state]??5)-(RANK[b.state]??5)||a.name.localeCompare(b.name));
 const index=Math.min(at,Math.max(0,items.length-1)),item=items[index],p=s.preview&&s.preview.kind===kind&&s.preview.id===item?.id?s.preview:null;
 // Automatic first: the current one opens by itself, so its text is there to read.
 useEffect(()=>{if(active&&item&&!p&&s.previewLoading!==item.id&&!s.busy)void c.open(item.id);},[active,item?.id,p,s.busy]);
 const move=(by:number)=>{if(!items.length)return;setAt(Math.max(0,Math.min(items.length-1,index+by)));};
 const where=(id:string|null)=>s.view?.roots.find(r=>r.id===id)?.name??tr('skills.thisComputerTitle');
 if(s.phase==='error')return <div className="sk-found"><div className="sk-empty"><p>{s.notice??tr('skills.theScanCouldNotBe')}</p><button type="button" onClick={()=>void c.load()}>{tr('skills.tryAgain')}</button></div></div>;
 if(s.phase!=='ready'||!s.view)return <div className="sk-found"><p className="sk-empty" role="status">{tr('skills.readingWhatTheScanFound')}</p></div>;
 return <section ref={root} className="sk-found" aria-label={tr('skills.foundOnThisComputer', { value: mcp ? tr('skills.mcpServersLabel') : tr('skills.skillsLabel') })} tabIndex={-1} onKeyDown={e=>{if((e.target as HTMLElement).closest('input,textarea,select')||e.metaKey||e.ctrlKey||e.altKey)return;if(e.key==='j'||e.key==='ArrowDown'){e.preventDefault();move(1);}else if(e.key==='k'||e.key==='ArrowUp'){e.preventDefault();move(-1);}}}>
  <header className="sk-found-head"><h2>{tr('skills.foundOnThisComputer2')}</h2>{items.length>0&&<span className="sk-muted">{trn('skills.ofJKNext', { value: index+1, length: items.length })}</span>}<span className="sk-gap"/><IconButton icon="arrow-up" label={tr('skills.previous')} shortcut="K" disabled={index<=0} onClick={()=>move(-1)}/><IconButton icon="arrow-down" label={tr('skills.next')} shortcut="J" disabled={index>=items.length-1} onClick={()=>move(1)}/><IconButton icon="refresh" label={tr('skills.scanNow')} disabled={s.scanning} onClick={()=>void c.scan()}/></header>
  {s.result&&<p className="sk-ok" role="status">{s.result}</p>}
  {s.notice&&<p className="sk-alert" role="alert">{s.notice}</p>}
  {!item?<div className="sk-empty"><UiIcon name="folder" size={28}/><p>{trn('skills.noFoundYetAllowMore', { word: word })}</p><button type="button" disabled={s.scanning} onClick={()=>void c.scan()}>{tr('skills.scanNow')}</button></div>:<>
   <div className="sk-found-title">{mcp?<Tile name={item.name} size={34}/>:<SkillTile name={item.name} size={34}/>}<span><b>{title(item.name)}</b><small>{trn('skills.in', { where: where(item.rootId), from: item.from })} {STATE[item.state]??item.state}</small></span></div>
   {(()=>{const text=p?`${p.text.slice(0,8000)}${p.truncated||p.text.length>8000?'\n…':''}`:s.previewLoading===item.id?tr('skills.openingEllipsis'):'',about=!mcp&&p?skillFileSummary(p.text).description:'';
    const file=<pre className="sk-found-text" dir="auto" tabIndex={0} aria-label={`${title(item.name)} text`}>{text}</pre>;
    return about?<><p className="sk-found-about" dir="auto">{about}</p><details className="sk-found-file"><summary>{tr('skills.showTheSkillFile')}</summary>{file}</details></>:file;})()}
   {mcp&&p&&p.secrets.length>0&&item.state!=='imported'&&<div className="sk-found-ask"><p>{tr('skills.itHasAKeySave')}</p><div className="dk-segmented" role="group" aria-label={tr('skills.theKey')}>{(['credentials','leave'] as const).map(v=><button key={v} type="button" aria-pressed={s.secret===v} disabled={s.busy} onClick={()=>c.setSecret(v)}>{v==='credentials'?tr('skills.credentials'):tr('skills.leaveIt')}</button>)}</div></div>}
   {p?.blocked&&<p className="sk-alert">{blockedReason(p.blocked)}</p>}
   <div className="sk-insp-actions">{item.state==='imported'?<button type="button" disabled={s.busy} onClick={()=>void c.remove(item.id)}>{mcp?tr('skills.takeOut'):tr('skills.takeOutOfGirru')}</button>:<button type="button" className="primary sk-main" disabled={s.busy||!p||!!p.blocked} onClick={()=>void c.importOpen()}>{tr('skills.addItOff')}</button>}<button type="button" disabled={s.busy} onClick={()=>void c.ignore(item.id,true)}>{tr('skills.donTShowAgain')}</button></div>
   <p className="sk-hint">{item.state==='imported'?tr('skills.takingItOutLeavesThe'):mcp?tr('skills.addedConnectionsStartOffYou'):tr('skills.addedSkillsStartOffYou')} {tr('skills.whichFoldersAreReadSettings')}</p>
  </>}
 </section>;
}
