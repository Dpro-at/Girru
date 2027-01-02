import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {MouseEvent as ReactMouseEvent} from 'react';
import {browserAddress,type BookmarkFolder,type BookmarkItem,type BookmarkLink,type BookmarksView} from './browser-app-contract.js';
import {ContextMenu,Notice,Sheet,useMenu,type MenuItem} from './desktop-ui';
import {UiIcon} from './ui-icons';
import { initial } from './memory-desktop';
import { tr, trn } from './i18n';

/** A place a bookmark can live: the bar, Other bookmarks, or a folder (by id). */
export type Place='bar'|'other'|string;
const LETTER=['#E7A35B','#6BC6A3','#C59BF0','#F28DB2','#9DBBFF','#E6C35C'];
const strip=(list:BookmarkItem[]):BookmarkItem[]=>list.map(x=>x.type==='folder'?{id:x.id,type:'folder',name:x.name,children:strip(x.children)}:{id:x.id,type:'link',name:x.name,url:x.url} as BookmarkItem);
const clone=(v:BookmarksView):BookmarksView=>JSON.parse(JSON.stringify(v));
export function findLink(v:BookmarksView|null,url:string):BookmarkLink|null{if(!v||!url)return null;let hit:BookmarkLink|null=null;const go=(l:BookmarkItem[])=>l.forEach(x=>{if(hit)return;if(x.type==='folder')go(x.children);else if(x.url===url)hit=x;});go(v.bar);go(v.other);return hit;}
/** Folders a bookmark can go into (two levels), with their path for the list. */
export function folderPlaces(v:BookmarksView){const out:{id:string;name:string;depth:number}[]=[];const go=(l:BookmarkItem[],d:number,where:string)=>l.forEach(x=>{if(x.type==='folder'){out.push({id:x.id,name:where?`${where} › ${x.name}`:x.name,depth:d});if(d<1)go(x.children,d+1,x.name);}});go(v.bar,0,'');go(v.other,0,tr('browser.otherBookmarks'));return out;}
function listOf(v:BookmarksView,place:Place):BookmarkItem[]|null{if(place==='bar')return v.bar;if(place==='other')return v.other;let hit:BookmarkItem[]|null=null;const go=(l:BookmarkItem[])=>l.forEach(x=>{if(x.type==='folder'){if(x.id===place)hit=x.children;else go(x.children);}});go(v.bar);go(v.other);return hit;}
function removeId(v:BookmarksView,id:string){let taken:BookmarkItem|null=null;const go=(l:BookmarkItem[]):BookmarkItem[]=>l.filter(x=>{if(x.id===id){taken=x;return false;}return true;}).map(x=>x.type==='folder'?{...x,children:go(x.children)}:x);v.bar=go(v.bar);v.other=go(v.other);return taken as BookmarkItem|null;}
function placeOf(v:BookmarksView,id:string):Place{let hit:Place='bar';const go=(l:BookmarkItem[],p:Place)=>l.forEach(x=>{if(x.id===id)hit=p;if(x.type==='folder')go(x.children,x.id);});go(v.bar,'bar');go(v.other,'other');return hit;}
/** Moves (or puts) an item into a place, at the end or before another item. */
export function moveTo(view:BookmarksView,item:BookmarkItem,place:Place,beforeId?:string):BookmarksView{
 const v=clone(view);removeId(v,item.id);const list=listOf(v,place)??v.bar;
 if(item.type==='folder'&&place!=='bar'&&place!=='other')return view; // folders stay one level under the bar or Other bookmarks
 const at=beforeId?list.findIndex(x=>x.id===beforeId):-1;if(at>=0)list.splice(at,0,item);else list.push(item);return v;
}

function SiteIcon({link}:{link:BookmarkLink}){
 if(link.icon)return <img className="bm-icon" src={link.icon} alt="" width={14} height={14} draggable={false}/>;
 const c=LETTER[[...link.url].reduce((n,ch)=>n+ch.charCodeAt(0),0)%LETTER.length];
 return <span className="bm-icon" data-letter style={{background:c}}>{initial(link.name)}</span>;
}

/** A folder's bookmarks as one plain list under its button; a folder inside shows as a small heading with its sites under it. */
function FolderMenu({folder,onOpen,onClose,onContext}:{folder:BookmarkFolder|{id:'other';name:string;children:BookmarkItem[]};onOpen:(url:string,newTab:boolean)=>void;onClose:()=>void;onContext:(e:ReactMouseEvent,item:BookmarkItem)=>void}){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{const away=(e:Event)=>{if(!ref.current?.contains(e.target as Node)&&!(e.target as HTMLElement).closest?.('.dk-menu'))onClose();};const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();onClose();}};window.addEventListener('mousedown',away,true);window.addEventListener('keydown',key,true);ref.current?.querySelector<HTMLButtonElement>('button')?.focus();return()=>{window.removeEventListener('mousedown',away,true);window.removeEventListener('keydown',key,true);};},[]);
 const all:BookmarkLink[]=[];
 const link=(x:BookmarkLink,inner=false)=>{all.push(x);return <button key={x.id} type="button" role="menuitem" title={x.url} data-inner={inner||undefined} onClick={e=>{onOpen(x.url,e.metaKey||e.ctrlKey);onClose();}} onAuxClick={e=>{if(e.button===1){onOpen(x.url,true);onClose();}}} onContextMenu={e=>onContext(e,x)}><SiteIcon link={x}/><span>{x.name}</span></button>;};
 const rows=folder.children.map(x=>x.type==='folder'
  ?<div key={x.id} role="group" aria-label={x.name}><p className="bm-menu-head" onContextMenu={e=>onContext(e,x)}><UiIcon name="folder" size={12}/>{x.name}</p>{x.children.length?x.children.map(y=>y.type==='link'?link(y,true):null):<p className="bm-menu-empty" data-inner>{tr('browser.empty')}</p>}</div>
  :link(x));
 return <div ref={ref} className="bm-menu" role="menu" aria-label={folder.name} data-covers-page>
  {!folder.children.length&&<p className="bm-menu-empty">{tr('browser.empty')}</p>}
  {rows}
  {all.length>1&&<><hr/><button type="button" role="menuitem" onClick={()=>{all.forEach(l=>onOpen(l.url,true));onClose();}}><UiIcon name="open" size={14}/><span>{trn('browser.openAll', { length: all.length })}</span></button></>}
 </div>;
}

type SheetState={kind:'edit';item:BookmarkItem;name:string;url:string;place:Place}|{kind:'folder';name:string;place:Place;then?:(folderId:string)=>void}|null;

/**
 * BROWSER-IN-01 (boards BR13–BR18): the bookmarks bar under the toolbar. Folders drop down, the chevron
 * lists what does not fit plus Other bookmarks, right-click edits, drag reorders or files into a folder.
 * Everything is edited where it is shown; there is no separate manager page.
 */
export function BookmarksBar({view,onSave,onOpen,onAddToStart,onHide}:{view:BookmarksView;onSave:(next:BookmarksView)=>Promise<boolean>;onOpen:(url:string,newTab:boolean)=>void;onAddToStart:(link:BookmarkLink)=>void;onHide:()=>void}){
 const row=useRef<HTMLDivElement>(null),measure=useRef<HTMLDivElement>(null);
 const [fit,setFit]=useState(view.bar.length),[open,setOpen]=useState<string|null>(null),[drag,setDrag]=useState<string|null>(null),[over,setOver]=useState<string|null>(null);
 const [sheet,setSheet]=useState<SheetState>(null),[toast,setToast]=useState<{id:number;text:string;undo:boolean;before:BookmarksView}|null>(null);
 const {menu,at,close}=useMenu();
 // How many bar items fit beside the chevron; the rest go to the chevron's list.
 useLayoutEffect(()=>{const calc=()=>{const box=row.current,m=measure.current;if(!box||!m)return;const room=box.clientWidth-96;let used=0,n=0;for(const el of [...m.children] as HTMLElement[]){used+=el.offsetWidth+2;if(used>room)break;n++;}setFit(n);};calc();const o=new ResizeObserver(calc);if(row.current)o.observe(row.current);return()=>o.disconnect();},[view]);
 const remove=async(item:BookmarkItem)=>{const before=clone(view);const v=clone(view);removeId(v,item.id);if(await onSave(v))setToast({id:Date.now(),text:`Removed “${item.name}”`,undo:true,before});};
 const items=(item:BookmarkItem):MenuItem[]=>[
  ...(item.type==='link'?[{label:tr('browser.openInNewTab'),icon:'open' as const,shortcut:'⌘ click',run:()=>onOpen(item.url,true)}]:[]),
  {label:tr('browser.edit'),icon:'pencil',run:()=>setSheet({kind:'edit',item,name:item.name,url:item.type==='link'?item.url:'',place:placeOf(view,item.id)})},
  {label:tr('browser.newFolder'),icon:'folder',run:()=>setSheet({kind:'folder',name:'',place:'bar'})},
  ...(item.type==='link'?[{label:tr('browser.addToStartPage'),icon:'pin' as const,run:()=>onAddToStart(item)}]:[]),
  'sep',
  {label:tr('browser.remove2'),icon:'trash',shortcut:'⌫',danger:true,run:()=>void remove(item)},
  'sep',
  {label:tr('browser.hideBookmarksBar'),shortcut:'⇧⌘B',run:onHide},
 ];
 const context=(e:ReactMouseEvent,item:BookmarkItem)=>at(e,items(item));
 const drop=async(target:BookmarkItem|null,into=false)=>{
  const id=drag;setDrag(null);setOver(null);if(!id||id===target?.id)return;
  let item:BookmarkItem|null=null;const find=(l:BookmarkItem[])=>l.forEach(x=>{if(x.id===id)item=x;if(x.type==='folder')find(x.children);});find(view.bar);find(view.other);if(!item)return;
  const next=into&&target?.type==='folder'?moveTo(view,item,target.id):moveTo(view,item,'bar',target?.id);
  if(next!==view)await onSave(next);
 };
 const shown=view.bar.slice(0,fit),rest=view.bar.slice(fit);
 const chip=(x:BookmarkItem,measureOnly=false)=>x.type==='folder'
  ?<button key={x.id} type="button" className="bm-chip" aria-haspopup="menu" aria-expanded={open===x.id} data-over={over===x.id||undefined} tabIndex={measureOnly?-1:undefined}
    onClick={()=>setOpen(o=>o===x.id?null:x.id)} onContextMenu={e=>context(e,x)} draggable={!measureOnly}
    onDragStart={()=>setDrag(x.id)} onDragOver={e=>{if(drag){e.preventDefault();setOver(x.id);}}} onDragLeave={()=>setOver(o=>o===x.id?null:o)} onDrop={e=>{e.preventDefault();void drop(x,true);}}>
    <UiIcon name="folder" size={14}/><span>{x.name}</span></button>
  :<button key={x.id} type="button" className="bm-chip" title={`${x.name}\n${x.url}`} tabIndex={measureOnly?-1:undefined}
    onClick={e=>onOpen(x.url,e.metaKey||e.ctrlKey)} onAuxClick={e=>{if(e.button===1)onOpen(x.url,true);}} onContextMenu={e=>context(e,x)} onKeyDown={e=>{if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();void remove(x);}}}
    draggable={!measureOnly} onDragStart={e=>{setDrag(x.id);e.dataTransfer.setData('text/uri-list',x.url);}} onDragOver={e=>{if(drag)e.preventDefault();}} onDrop={e=>{e.preventDefault();void drop(x);}}>
    <SiteIcon link={x}/><span>{x.name}</span></button>;
 const saveSheet=async()=>{
  if(!sheet)return;
  if(sheet.kind==='folder'){const name=sheet.name.trim()||tr('browser.newFolder2');const folder:BookmarkFolder={id:crypto.randomUUID(),type:'folder',name:name.slice(0,80),children:[]};const v=moveTo(view,folder,sheet.place==='bar'||sheet.place==='other'?sheet.place:'bar');if(await onSave(v)){sheet.then?.(folder.id);setSheet(null);}return;}
  const url=sheet.item.type==='link'?browserAddress(sheet.url):null;
  if(sheet.item.type==='link'&&!url)return;
  const changed:BookmarkItem=sheet.item.type==='link'?{...sheet.item,name:sheet.name.trim().slice(0,80)||sheet.item.name,url:url!}:{...sheet.item,name:sheet.name.trim().slice(0,80)||sheet.item.name};
  const v=moveTo(view,changed,sheet.place);if(await onSave(v))setSheet(null);
 };
 return <div className="bm-bar" role="toolbar" aria-label={tr('browser.bookmarks')} ref={row} onDragOver={e=>{if(drag||e.dataTransfer.types.includes('text/uri-list'))e.preventDefault();}} onDrop={e=>{e.preventDefault();if(drag){void drop(null);return;}const url=browserAddress(e.dataTransfer.getData('text/uri-list').split('\n')[0]||'');if(!url||!/^https?:\/\//.test(url))return;const name=(e.dataTransfer.getData('text/plain')||new URL(url).hostname).slice(0,80);void onSave(moveTo(view,{id:crypto.randomUUID(),type:'link',name,url},'bar'));}}>
  <div className="bm-measure" ref={measure} aria-hidden="true">{view.bar.map(x=>chip(x,true))}</div>
  {!view.bar.length?<span className="bm-empty"><UiIcon name="star" size={13}/>{tr('browser.forQuickAccessClickThe')}</span>
   :shown.map(x=><div key={x.id} className="bm-slot">{chip(x)}{open===x.id&&x.type==='folder'&&<FolderMenu folder={x} onOpen={onOpen} onClose={()=>setOpen(null)} onContext={context}/>}</div>)}
  <span className="bm-space"/>
  {(rest.length>0||view.other.length>0)&&<div className="bm-slot">
   <button type="button" className="bm-chip" aria-label={tr('browser.moreBookmarks')} title={tr('browser.moreBookmarks')} aria-haspopup="menu" aria-expanded={open==='more'} onClick={()=>setOpen(o=>o==='more'?null:'more')}>{rest.length?<UiIcon name="chevron-down" size={14}/>:<><UiIcon name="folder" size={14}/><span>{tr('browser.otherBookmarks')}</span></>}</button>
   {open==='more'&&<FolderMenu folder={{id:'other',name:tr('browser.moreBookmarks'),children:[...rest,...(view.other.length?[{id:'00000000-0000-4000-8000-000000000000',type:'folder',name:tr('browser.otherBookmarksCount', { count: view.other.length }),children:view.other} as BookmarkFolder]:[])]}} onOpen={onOpen} onClose={()=>setOpen(null)} onContext={(e,item)=>item.id==='00000000-0000-4000-8000-000000000000'?undefined:context(e,item)}/>}
  </div>}
  <ContextMenu menu={menu} onClose={close}/>
  {sheet&&<BookmarkSheet sheet={sheet} view={view} onChange={setSheet} onSave={()=>void saveSheet()} onClose={()=>setSheet(null)}/>}
  <Notice toast={toast} onUndo={()=>{if(toast){void onSave(toast.before);setToast(null);}}} onDone={id=>setToast(t=>t?.id===id?null:t)}/>
 </div>;
}

function PlaceSelect({view,value,onChange,label,folders=true}:{view:BookmarksView;value:Place;onChange:(p:Place)=>void;label:string;folders?:boolean}){
 return <label>{label}<select value={value} onChange={e=>onChange(e.target.value)}>
  <option value="bar">{tr('browser.bookmarksBar')}</option>
  {folders&&folderPlaces(view).map(f=><option key={f.id} value={f.id}>{' '.repeat(f.depth)}{f.name}</option>)}
  <option value="other">{tr('browser.otherBookmarks')}</option>
 </select></label>;
}

function BookmarkSheet({sheet,view,onChange,onSave,onClose}:{sheet:NonNullable<SheetState>;view:BookmarksView;onChange:(s:SheetState)=>void;onSave:()=>void;onClose:()=>void}){
 const folder=sheet.kind==='folder';
 const bad=sheet.kind==='edit'&&sheet.item.type==='link'&&!browserAddress(sheet.url);
 return <Sheet title={folder?tr('browser.newFolder2'):tr('browser.editBookmark')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('browser.cancel')}</button><button type="button" className="primary" disabled={bad} onClick={onSave}>{folder?tr('browser.create'):tr('browser.save')}</button></>}>
  <form className="browser-start-form" onSubmit={e=>{e.preventDefault();if(!bad)onSave();}}>
   <label>{tr('browser.name')}<input autoFocus value={sheet.name} maxLength={80} onChange={e=>onChange({...sheet,name:e.target.value})}/></label>
   {sheet.kind==='edit'&&sheet.item.type==='link'&&<label>{tr('browser.address')}<input value={sheet.url} onChange={e=>onChange({...sheet,url:e.target.value})}/></label>}
   <PlaceSelect view={view} label={folder?tr('browser.inside'):tr('browser.folder')} value={sheet.place} folders={!folder&&!(sheet.kind==='edit'&&sheet.item.type==='folder')} onChange={place=>onChange({...sheet,place} as SheetState)}/>
   <button type="submit" hidden/>
  </form>
 </Sheet>;
}

/**
 * The star card: drops from the star in the address field after the page is saved (BR13). Rename it,
 * choose where it lives (bar, a folder, Other bookmarks, or a new folder), or remove it.
 */
export function StarCard({view,link,onSave,onClose}:{view:BookmarksView;link:BookmarkLink;onSave:(next:BookmarksView)=>Promise<boolean>;onClose:()=>void}){
 const ref=useRef<HTMLDivElement>(null),[name,setName]=useState(link.name),[place,setPlace]=useState<Place>(placeOf(view,link.id)),[newFolder,setNewFolder]=useState<string|null>(null);
 useEffect(()=>{const away=(e:Event)=>{if(!ref.current?.contains(e.target as Node))void done();};const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();void done();}};window.addEventListener('mousedown',away,true);window.addEventListener('keydown',key,true);return()=>{window.removeEventListener('mousedown',away,true);window.removeEventListener('keydown',key,true);};});
 const done=async()=>{
  let v=view,where=place;
  if(newFolder!==null){const folder:BookmarkFolder={id:crypto.randomUUID(),type:'folder',name:(newFolder.trim()||tr('browser.newFolder2')).slice(0,80),children:[]};v=moveTo(v,folder,'bar');where=folder.id;}
  const next=moveTo(v,{...link,name:name.trim().slice(0,80)||link.name},where);
  if(next!==view||name!==link.name)await onSave(next);onClose();
 };
 const remove=async()=>{const v=clone(view);removeId(v,link.id);await onSave(v);onClose();};
 const places:{id:Place;name:string;depth:number}[]=[{id:'bar',name:tr('browser.bookmarksBar'),depth:0},...folderPlaces(view),{id:'other',name:tr('browser.otherBookmarks'),depth:0}];
 return <div ref={ref} className="bm-star-card" role="dialog" aria-label={tr('browser.savedToBookmarks')} data-covers-page>
  <b>{tr('browser.savedToBookmarks')}</b>
  <label>{tr('browser.name')}<input autoFocus value={name} maxLength={80} onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void done();}}}/></label>
  <div className="bm-places" role="radiogroup" aria-label={tr('browser.folder')}>
   {places.map(p=><button key={p.id} type="button" role="radio" aria-checked={newFolder===null&&place===p.id} style={{paddingInlineStart:10+p.depth*14}} onClick={()=>{setNewFolder(null);setPlace(p.id);}}><UiIcon name={p.id==='bar'?'star':'folder'} size={13}/><span>{p.name}</span>{newFolder===null&&place===p.id&&<UiIcon name="check" size={13}/>}</button>)}
   {newFolder===null?<button type="button" className="bm-new-folder" onClick={()=>setNewFolder('')}><UiIcon name="plus" size={13}/><span>{tr('browser.newFolder')}</span></button>
    :<input aria-label={tr('browser.newFolderName')} placeholder={tr('browser.folderName')} value={newFolder} onChange={e=>setNewFolder(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void done();}}}/>}
  </div>
  <div className="bm-star-actions"><button type="button" onClick={()=>void remove()}>{tr('browser.remove2')}</button><button type="button" className="primary" onClick={()=>void done()}>{tr('browser.done')}</button></div>
 </div>;
}

/** Bookmarks state for the Browser page: read once, saved whole (icons stay on the desktop side). */
export function useBookmarks(call:(body:Record<string,unknown>)=>Promise<Record<string,unknown>>,enabled:boolean){
 const [view,setView]=useState<BookmarksView|null>(null);
 useEffect(()=>{if(!enabled)return;let alive=true;void call({action:'bookmarks'}).then(v=>{if(alive&&v.bookmarks)setView(v.bookmarks as BookmarksView);}).catch(()=>{});return()=>{alive=false;};},[enabled]);
 const save=async(next:BookmarksView)=>{try{const v=await call({action:'set-bookmarks',bar:strip(next.bar),other:strip(next.other)});if(v.bookmarks)setView(v.bookmarks as BookmarksView);return true;}catch{return false;}};
 const setShowBar=async(on:boolean)=>{setView(v=>v&&{...v,showBar:on});try{await call({action:'set-settings',showBookmarks:on});}catch{setView(v=>v&&{...v,showBar:!on});}};
 return {view,save,setShowBar};
}
