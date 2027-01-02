import {useEffect,useRef,useState} from 'react';
import { AgentFace } from './AgentFace';
import type {SessionClient} from './session';
import {BROWSER_APP_PATH,browserAddress,type HistoryLine,type PageRequest,type StartShortcut,type StartView} from './browser-app-contract.js';
import {Notice} from './desktop-ui';
import {BrowserStart} from './BrowserStart';
import {BookmarksBar,StarCard,findLink,moveTo,useBookmarks} from './BrowserBookmarks';
import {BrowserNativePrompt,type NativeBrowserPrompt} from './BrowserNativePrompt';
import {BrowserDeviceMenu} from './BrowserDeviceMenu';
import {BrowserCaptureMenu,CaptureNotice,type CaptureDone,type CaptureKind} from './BrowserCapture';
import type {BrowserViewport,DevicePreset} from './browser-devices';
import {UiIcon} from './ui-icons';
import { initial } from './memory-desktop';
import { isRtl } from './direction';
import { tr, trn, dateLocale } from './i18n';
type Tab={id:string;agentId:string;title:string;url:string;viewport:{width:number;height:number;mobile:boolean}|null;driver:string|null;paused:boolean;devtools?:{side:'right'|'bottom';size:number}|null};
type Agent={id:string;name:string;department:string};
type BrowserState={active:string|null;tabs:Tab[];agents:Agent[]};
type Rect={x:number;y:number;width:number;height:number};
type Layout=(Rect&{visible:boolean;devtools?:Rect})|{visible:false};
const empty:BrowserState={active:null,tabs:[],agents:[]};
const AVATAR=['#E7A35B','#6BC6A3','#C59BF0','#F28DB2','#9DBBFF','#E6C35C'];
const avatarColor=(id:string)=>AVATAR[[...id].reduce((n,c)=>n+c.charCodeAt(0),0)%AVATAR.length];
const layoutBridge=()=>(window as unknown as {dproApp?:{browserLayout?:(value:Layout)=>void}}).dproApp?.browserLayout;

/**
 * BROWSER-IN-01: the Browser page. Its pages are real web views that the desktop app places over the
 * content area of this page (inside the Girru window); this component reports where that area is and
 * hides the view while a Girru menu or request covers it.
 */
export type BrowserActiveTab={id:string;agentId:string;title:string;url:string};
export function BrowserWorkspace({client,active,onSettings,ownerName,chatOpen=false,onToggleChat,onActiveTab,onPageRequest,openRequest}:{client:SessionClient;active:boolean;onSettings?:()=>void;ownerName?:string;chatOpen?:boolean;onToggleChat?:()=>void;onActiveTab?:(tab:BrowserActiveTab|null)=>void;onPageRequest?:(request:PageRequest)=>void;openRequest?:{url:string;n:number}|null}){
 const [toast,setToast]=useState<{id:number;text:string;undo:boolean}|null>(null);
 const [shot,setShot]=useState<(CaptureDone&{id:number})|null>(null);
 const [start,setStart]=useState<StartView|null>(null);
 const [state,setState]=useState<BrowserState>(empty),[address,setAddress]=useState(''),[problem,setProblem]=useState(''),[ready,setReady]=useState(false);
 const [prompts,setPrompts]=useState<NativeBrowserPrompt[]>([]),[menuOpen,setMenuOpen]=useState(false);
 const [presets,setPresets]=useState<DevicePreset[]>([]),[deviceModes,setDeviceModes]=useState<Record<string,string>>({});
 const root=useRef<HTMLDivElement>(null),surface=useRef<HTMLDivElement>(null),pageArea=useRef<HTMLDivElement>(null),devArea=useRef<HTMLDivElement>(null),addressField=useRef<HTMLInputElement>(null);
 const tab=state.tabs.find(t=>t.id===state.active)||state.tabs[0];
 const agentOf=(t?:Tab)=>t&&t.agentId!=='owner'?state.agents.find(a=>a.id===t.agentId):undefined;
 const device=tab?(deviceModes[tab.id]??(tab.viewport?'custom':'fit')):'fit';
 const desktop=typeof window!=='undefined'&&typeof layoutBridge()==='function';
 const call=async(body:Record<string,unknown>)=>{const r=await client.request({method:'POST',path:BROWSER_APP_PATH,body} as never);if(r.status!==200)throw Error('Browser is not connected.');return r.body as Record<string,unknown>;};
 const run=async(body:Record<string,unknown>)=>{try{setProblem('');return await call(body);}catch{setProblem(tr('browser.browserCouldNotCompleteThis'));return null;}};
 const refresh=async()=>{try{const value=await call({action:'state'});setState(value as unknown as BrowserState);}catch{setProblem(tr('browser.browserDisconnectedOpenItAgain'));}};
 useEffect(()=>{if(!active)return;let alive=true,initializing=true;void call({action:'open'}).then(async()=>{initializing=false;if(alive){setProblem('');setReady(true);await refresh();}}).catch(()=>{if(alive)setProblem(tr('browser.browserCouldNotStartTry'));});const timer=setInterval(()=>{if(alive&&!initializing)void refresh().catch(()=>{});},800);return()=>{alive=false;clearInterval(timer);};},[active,client]);
 useEffect(()=>{if(!active||!ready)return;let alive=true,busy=false;const read=async()=>{if(busy)return;busy=true;try{const value=await call({action:'prompts'});if(alive&&Array.isArray(value.prompts))setPrompts(value.prompts as NativeBrowserPrompt[]);const asked=await call({action:'requests'});if(alive&&Array.isArray(asked.requests))for(const r of asked.requests as PageRequest[])void handleRequest(r);}catch{}finally{busy=false;}};void read();const timer=setInterval(()=>void read(),350);return()=>{alive=false;clearInterval(timer);setPrompts([]);};},[active,ready,client]);
 useEffect(()=>{if(!active||!ready)return;let alive=true;void call({action:'devices'}).then(value=>{if(alive&&Array.isArray(value.presets))setPresets(value.presets as DevicePreset[]);}).catch(()=>{});return()=>{alive=false;};},[active,ready,client]);
 useEffect(()=>{setAddress(tab?.url||'');},[tab?.url,tab?.id]);
 // BR20: developer tools docked under or beside the page (the desktop app draws them in their own view).
 const dock=tab&&tab.agentId==='owner'&&tab.url&&tab.devtools?tab.devtools:null;
 const [dockSize,setDockSize]=useState<number|null>(null);
 useEffect(()=>{setDockSize(null);},[dock?.side,dock?.size]);
 const dragDock=(e:React.PointerEvent<HTMLDivElement>)=>{const box=surface.current?.getBoundingClientRect();if(!box||!dock)return;const el=e.currentTarget,rtl=isRtl(el);el.setPointerCapture(e.pointerId);let last=dock.size;const move=(ev:PointerEvent)=>{const f=dock.side==='bottom'?(box.bottom-ev.clientY)/box.height:(rtl?ev.clientX-box.left:box.right-ev.clientX)/box.width;last=Math.min(0.85,Math.max(0.15,f));setDockSize(last);};const up=()=>{el.removeEventListener('pointermove',move);el.removeEventListener('pointerup',up);void run({action:'devtools-dock',size:Math.round(last*100)/100}).then(()=>refresh());};el.addEventListener('pointermove',move);el.addEventListener('pointerup',up);};
 // BR2: the agent tab's History (what each agent did here, newest first).
 const [history,setHistory]=useState<HistoryLine[]|null>(null);
 const showHistory=async()=>{if(history){setHistory(null);return;}if(!tab)return;try{const v=await call({action:'history',id:tab.id});setHistory((v.history as HistoryLine[])||[]);}catch{setHistory([]);}};
 useEffect(()=>{setHistory(null);},[tab?.id]);
 useEffect(()=>{if(!history)return;const away=(e:Event)=>{if(!(e.target as HTMLElement).closest?.('.browser-history,.browser-history-button'))setHistory(null);};const key=(e:KeyboardEvent)=>{if(e.key==='Escape')setHistory(null);};window.addEventListener('mousedown',away,true);window.addEventListener('keydown',key,true);return()=>{window.removeEventListener('mousedown',away,true);window.removeEventListener('keydown',key,true);};},[history]);
 // BR11: Open page in Browser (from a chat that started here) opens it in a new tab.
 const opened=useRef(0);
 useEffect(()=>{if(!active||!ready||!openRequest||openRequest.n===opened.current)return;opened.current=openRequest.n;void run({action:'new',url:openRequest.url}).then(()=>refresh());},[active,ready,openRequest?.n]);
 // BR13–BR18: the owner's bookmarks bar and the star in the address field.
 const bm=useBookmarks(call,active&&ready);
 const [starOpen,setStarOpen]=useState(false);
 const ownerPage=!!tab&&tab.agentId==='owner'&&!!tab.url;
 const marked=ownerPage&&bm.view?findLink(bm.view,tab!.url):null;
 const star=async()=>{if(!ownerPage||!bm.view)return;if(!marked){const next=moveTo(bm.view,{id:crypto.randomUUID(),type:'link',name:(tab!.title||new URL(tab!.url).hostname).slice(0,80),url:tab!.url},'bar');if(!await bm.save(next))return;}setStarOpen(true);};
 useEffect(()=>{onActiveTab?.(tab?{id:tab.id,agentId:tab.agentId,title:tab.title,url:tab.url}:null);},[tab?.id,tab?.title,tab?.url,tab?.agentId]);
 // BR7: the owner's start page (shortcuts, search engine). Read again each time the page opens.
 useEffect(()=>{if(!active||!ready)return;let alive=true;void call({action:'start'}).then(v=>{if(alive&&v.start)setStart(v.start as StartView);}).catch(()=>{});return()=>{alive=false;};},[active,ready,client]);
 const onStart=!!tab&&tab.agentId==='owner'&&!tab.url;
 // BR11: what the owner chose in a page's right-click menu. Add to start page happens here; the rest go to the shell.
 // CAPTURE-01 P1: a picture of the page goes to Captures in Girru's data folder and to the clipboard; Undo deletes it.
 const captured=(c:CaptureDone)=>setShot({...c,id:Date.now()});
 const takePicture=async(kind:CaptureKind='visible')=>{if(!tab||!tab.url||tab.agentId!=='owner')return;const v=await run(kind==='visible'?{action:'capture',id:tab.id}:{action:'capture',id:tab.id,kind});const c=v?.capture as CaptureDone|undefined;if(c)captured(c);};
 const undoPicture=()=>{const name=shot?.name;setShot(null);if(name)void run({action:'capture-undo',name});};
 const handleRequest=async(r:PageRequest)=>{if(r.kind==='captured'){captured({name:r.title,copied:r.copied===true,thumb:r.thumb});return;}if(r.kind!=='shortcut'){onPageRequest?.(r);return;}if(!r.url)return;const v=await call({action:'start'}).catch(()=>null);const list=(v?.start as StartView|undefined)?.shortcuts;if(!list)return;if(list.some(x=>x.url===r.url)){setToast({id:Date.now(),text:tr('browser.alreadyOnYourStartPage'),undo:false});return;}if(list.length>=20){setToast({id:Date.now(),text:tr('browser.startPageAlreadyHas20'),undo:false});return;}if(await saveShortcuts([...list,{id:'',name:r.title.slice(0,60),url:r.url}]))setToast({id:Date.now(),text:`Added “${r.title.slice(0,40)||r.url}” to your start page`,undo:false});};
 const saveShortcuts=async(list:StartShortcut[])=>{try{const v=await call({action:'set-shortcuts',shortcuts:list.map(x=>x.id?{id:x.id,name:x.name,url:x.url}:{name:x.name,url:x.url})});if(v.start)setStart(v.start as StartView);return true;}catch{return false;}};
 const openFromStart=async(url:string,newTab:boolean)=>{await run(newTab?{action:'new',url}:{action:'navigate',id:tab?.id,url});await refresh();};
 // Menus inside this page (device size) are <details>; while one is open the web view steps aside.
 useEffect(()=>{const el=root.current;if(!el)return;const toggle=()=>setMenuOpen(!!el.querySelector('details[open]'));el.addEventListener('toggle',toggle,true);return()=>el.removeEventListener('toggle',toggle,true);},[]);
 // Report the content area to the desktop app; any Girru dialog elsewhere (⌘K, sheets) also hides the view.
 const show=active&&ready&&!!tab&&!onStart&&!problem&&!prompts.length&&!menuOpen;
 useEffect(()=>{
  const send=layoutBridge();if(!send)return;
  let frame=0;const report=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const el=surface.current;const covered=[...document.querySelectorAll('dialog[open], [aria-modal="true"], .dk-menu, [data-covers-page]')].some(x=>!x.closest('[hidden]'));if(!el||!show||covered){send({visible:false});return;}const page=pageArea.current||el,r=page.getBoundingClientRect(),d=devArea.current?.getBoundingClientRect();send({x:r.left,y:r.top,width:r.width,height:r.height,visible:r.width>0&&r.height>0,...(d&&d.width>0&&d.height>0?{devtools:{x:d.left,y:d.top,width:d.width,height:d.height}}:{})});});};
  report();const observer=new ResizeObserver(report);if(surface.current)observer.observe(surface.current);if(pageArea.current)observer.observe(pageArea.current);if(devArea.current)observer.observe(devArea.current);const watch=new MutationObserver(report);watch.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open','aria-modal','hidden','data-covers-page'],childList:true});window.addEventListener('resize',report);
  return()=>{cancelAnimationFrame(frame);observer.disconnect();watch.disconnect();window.removeEventListener('resize',report);send({visible:false});};
 },[show,!!dock,dock?.side,dockSize]);
 useEffect(()=>{const keys=(e:KeyboardEvent)=>{if(!active||!(e.metaKey||e.ctrlKey))return;const k=e.key.toLowerCase();if(k==='l'){e.preventDefault();addressField.current?.focus();addressField.current?.select();}else if(k==='t'){e.preventDefault();void run({action:'new'}).then(()=>refresh());}else if(k==='w'&&tab){e.preventDefault();void run({action:'close',id:tab.id}).then(()=>refresh());}else if(k==='r'&&tab){e.preventDefault();void run({action:'reload',id:tab.id});}else if(k==='j'&&onToggleChat){e.preventDefault();onToggleChat();}else if(k==='i'&&e.altKey&&tab&&tab.agentId==='owner'&&tab.url){e.preventDefault();void run({action:'devtools',id:tab.id}).then(()=>refresh());}else if(k==='d'&&!e.shiftKey){e.preventDefault();void star();}else if((k==='s'||e.code==='KeyS')&&e.shiftKey&&!e.altKey&&ownerPage){e.preventDefault();void takePicture('visible');}else if(k==='b'&&e.shiftKey&&bm.view){e.preventDefault();void bm.setShowBar(!bm.view.showBar);}};window.addEventListener('keydown',keys);return()=>window.removeEventListener('keydown',keys);},[active,tab?.id,tab?.url,bm.view,marked]);
 const chooseDevice=async(id:string,viewport:BrowserViewport|null)=>{
  if(!tab)return;const tabId=tab.id,previous=deviceModes[tabId];setDeviceModes(value=>({...value,[tabId]:id}));
  const result=await run(viewport?{action:'viewport',id:tabId,...viewport}:{action:'viewport',id:tabId,reset:true});if(!result){setDeviceModes(value=>({...value,[tabId]:previous||'fit'}));throw Error('Viewport unavailable');}await refresh();
 };
 const navigate=async()=>{const url=browserAddress(address,start?.searchEngine);if(!url){setProblem(tr('browser.enterAWebAddressOr'));return;}await run({action:'navigate',id:tab?.id,url});await refresh();};
 const agent=agentOf(tab);
 return <div className="browser-workspace" ref={root}>
  {prompts[0]&&<BrowserNativePrompt key={prompts[0].id} prompt={prompts[0]} onRespond={async(prompt,button)=>{await call({action:'respond-prompt',prompt,button});const value=await call({action:'prompts'});setPrompts(value.prompts as NativeBrowserPrompt[]);await refresh();}}/>}
  <div className="browser-tabs" role="tablist" aria-label={tr('browser.browserTabs')}>{state.tabs.map(t=>{
   const a=agentOf(t),title=t.title||tr('browser.newTab');
   return <div className="browser-tab" key={t.id} data-active={t.id===tab?.id}><button role="tab" draggable={!!t.url&&t.agentId==='owner'} onDragStart={e=>{e.dataTransfer.setData('text/uri-list',t.url);e.dataTransfer.setData('text/plain',title);}} aria-selected={t.id===tab?.id} title={a?`${title}\n${a.name}${a.department?' · '+a.department:''}`:title} onClick={()=>void run({action:'select',id:t.id}).then(()=>refresh())}>{a?<span className="browser-tab-avatar" aria-hidden="true" style={{background:avatarColor(a.id)}}>{initial(a.name)}</span>:<UiIcon name="globe" size={14}/>}<span className="browser-tab-title">{title}</span>{a&&<span className="browser-tab-owner">{a.name}</span>}</button><button className="tool" aria-label={tr('browser.close', { title: String(title) })} title={tr('browser.closeTabW')} onClick={()=>void run({action:'close',id:t.id}).then(()=>refresh())}><UiIcon name="close" size={12}/></button></div>;
  })}<button className="tool browser-new-tab" title={tr('browser.newTabT')} aria-label={tr('browser.newBrowserTab')} onClick={()=>void run({action:'new'}).then(()=>refresh())}><UiIcon name="plus" size={16}/></button></div>
  <div className="browser-toolbar"><button className="tool" aria-label={tr('browser.back')} title={tr('browser.back')} onClick={()=>void run({action:'back',id:tab?.id})}><UiIcon name="arrow-left" size={16}/></button><button className="tool" aria-label={tr('browser.forward')} title={tr('browser.forward')} onClick={()=>void run({action:'forward',id:tab?.id})}><UiIcon name="arrow-right" size={16}/></button><button className="tool" aria-label={tr('browser.reload')} title="Reload (⌘R)" onClick={()=>void run({action:'reload',id:tab?.id})}><UiIcon name="refresh" size={16}/></button><form onSubmit={e=>{e.preventDefault();void navigate();}}><UiIcon name="globe" size={14}/><input ref={addressField} value={address} onChange={e=>setAddress(e.target.value)} aria-label={tr('browser.searchOrEnterAnAddress')} placeholder={tr('browser.searchOrEnterAnAddress2', { value: String(({google:'Google',duckduckgo:'DuckDuckGo',bing:'Bing',brave:'Brave'})[start?.searchEngine||'google']) })}/>{ownerPage&&bm.view&&<button type="button" className="bm-star" aria-pressed={!!marked} aria-label={marked?tr('browser.editBookmarkForThisPage'):tr('browser.bookmarkThisPage')} title={marked?tr('browser.editBookmarkD'):tr('browser.bookmarkThisPageD')} onClick={()=>void star()}><UiIcon name="star" size={16}/></button>}{starOpen&&marked&&bm.view&&<StarCard key={marked.id} view={bm.view} link={marked} onSave={bm.save} onClose={()=>setStarOpen(false)}/>}</form><BrowserDeviceMenu presets={presets} selected={device} viewport={tab?.viewport||null} onChoose={chooseDevice}/><BrowserCaptureMenu disabled={!ownerPage} onCapture={kind=>void takePicture(kind)}/>{onToggleChat&&<button className="tool" aria-label={tr('browser.chatBesideThePage')} title={tr('browser.chatBesideThePageJ')} aria-pressed={chatOpen} onClick={onToggleChat}><UiIcon name="sidebar" size={16}/></button>}{onSettings&&<button className="tool" aria-label={tr('browser.browserSettings')} title={tr('browser.browserSettings')} onClick={onSettings}><UiIcon name="gear" size={16}/></button>}</div>
  {bm.view?.showBar&&<BookmarksBar view={bm.view} onSave={bm.save} onOpen={(url,newTab)=>void openFromStart(url,newTab)} onAddToStart={link=>void handleRequest({id:'',kind:'shortcut',tabId:'',selection:'',title:link.name,url:link.url})} onHide={()=>void bm.setShowBar(false)}/>}
  {agent&&tab&&<div className="browser-driving" role="status"><AgentFace className="browser-tab-avatar" name={agent.name} agentId={agent.id} size={24} active={!tab.paused}/><span>{tab.paused?<>{trn('browser.youHaveThisTabIs', { b: <b>{agent.name}</b> })}</>:tab.driver?<>{trn('browser.isUsingThisTab', { b: <b>{tab.driver}</b> })}</>:<>{trn('browser.sTab', { b: <b>{agent.name}</b> })}</>}</span><span className="browser-driving-space"/><span className="browser-history-slot"><button type="button" className="browser-history-button" aria-haspopup="menu" aria-expanded={!!history} onClick={()=>void showHistory()}>{tr('browser.history')}</button>{history&&<div className="bm-menu browser-history" role="menu" aria-label={tr('browser.whatAgentsDidInThis')} data-covers-page>{history.length?history.map((h,i)=><p key={i} className="browser-history-line"><b>{h.agent}</b><span>{h.text}</span><time dateTime={new Date(h.at).toISOString()}>{new Date(h.at).toLocaleTimeString(dateLocale(), {hour:'2-digit',minute:'2-digit'})}</time></p>):<p className="bm-menu-empty">{tr('browser.nothingYetEachActionAn')}</p>}</div>}</span>{tab.paused?<button onClick={()=>void run({action:'release',id:tab.id}).then(()=>refresh())}>{tr('browser.giveBack')}</button>:<button className="primary" onClick={()=>void run({action:'takeover',id:tab.id}).then(()=>refresh())}>{tr('browser.takeOver')}</button>}</div>}
  {problem&&<div className="browser-problem" role="alert">{problem}<button onClick={()=>{setProblem('');void run({action:'open'}).then(value=>{if(value){setReady(true);void refresh();}});}}>{tr('browser.tryAgain')}</button></div>}
  <Notice toast={toast} onUndo={()=>setToast(null)} onDone={id=>setToast(t=>t?.id===id?null:t)}/>
  {shot&&<CaptureNotice key={shot.id} capture={shot} onShow={()=>void run({action:'capture-show',name:shot.name})} onUndo={undoPicture} onDone={()=>setShot(s=>s?.id===shot.id?null:s)}/>}
  <div ref={surface} className="browser-content" aria-label={tr('browser.webPage')}>{!desktop?<p role="status">{tr('browser.browserWorksInTheGirru')}</p>:!ready?<p role="status">{tr('browser.openingBrowser')}</p>:onStart&&start?<BrowserStart view={start} ownerName={ownerName} onOpen={(url,newTab)=>void openFromStart(url,newTab)} onSave={saveShortcuts}/>:dock?<div className="browser-dock" data-side={dock.side}>
   <div ref={pageArea} className="browser-dock-page" style={{flexBasis:`${(1-(dockSize??dock.size))*100}%`}}/>
   <div className="browser-dock-line" role="separator" aria-orientation={dock.side==='bottom'?'horizontal':'vertical'} aria-label={tr('browser.resizeDeveloperTools')} title={tr('browser.dragToResize')} onPointerDown={dragDock}/>
   <div className="browser-dock-panel" style={{flexBasis:`${(dockSize??dock.size)*100}%`}}>
    <div className="browser-dock-bar"><UiIcon name="terminal" size={13}/><b>{tr('browser.developerTools')}</b><span>· {tab!.title}</span><span className="browser-dock-space"/>
     <button type="button" className="tool" aria-label={tr('browser.dockToTheRight')} title={tr('browser.dockToTheRight')} aria-pressed={dock.side==='right'} onClick={()=>void run({action:'devtools-dock',side:'right'}).then(()=>refresh())}><UiIcon name="sidebar" size={14}/></button>
     <button type="button" className="tool" aria-label={tr('browser.dockAtTheBottom')} title={tr('browser.dockAtTheBottom')} aria-pressed={dock.side==='bottom'} onClick={()=>void run({action:'devtools-dock',side:'bottom'}).then(()=>refresh())}><UiIcon name="layers" size={14}/></button>
     <button type="button" className="tool" aria-label={tr('browser.closeDeveloperTools')} title="Close (⌥⌘I)" onClick={()=>void run({action:'devtools',id:tab!.id}).then(()=>refresh())}><UiIcon name="close" size={12}/></button></div>
    <div ref={devArea} className="browser-dock-tools"/>
   </div>
  </div>:null}</div>
 </div>;
}
