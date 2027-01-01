import {useRef,useState} from 'react';
import type {MouseEvent as ReactMouseEvent,KeyboardEvent as ReactKeyboardEvent} from 'react';
import {browserAddress,type StartShortcut,type StartView} from './browser-app-contract.js';
import {BROWSER_START_ICONS} from './browser-start-icons';
import {ContextMenu,Notice,Sheet,useMenu,type MenuItem} from './desktop-ui';
import {UiIcon} from './ui-icons';
import { initial } from './memory-desktop';
import { tr } from './i18n';

const MAX=20;
const ENGINE_NAME={google:'Google',duckduckgo:'DuckDuckGo',bing:'Bing',brave:'Brave'} as const;
const LETTER=['#E7A35B','#6BC6A3','#C59BF0','#F28DB2','#9DBBFF','#E6C35C'];
const greeting=(name?:string,now=new Date())=>{const h=now.getHours();const part=h<5?'Evening':h<12?'Morning':h<18?'Afternoon':'Evening';return name?tr(({Morning:'browser.goodMorningName',Afternoon:'browser.goodAfternoonName',Evening:'browser.goodEveningName'} as const)[part],{name}):tr(({Morning:'browser.goodMorning',Afternoon:'browser.goodAfternoon',Evening:'browser.goodEvening'} as const)[part]);};
/** "notion.so/flowxtra" → "Notion": the name a new shortcut starts with. */
export function nameFromAddress(url:string){try{const host=new URL(url).hostname.replace(/^www\./,'');const word=host.split('.').slice(-2,-1)[0]||host;return word.charAt(0).toUpperCase()+word.slice(1);}catch{return '';}}

function ShortcutIcon({s}:{s:StartShortcut}){
 const src=s.builtin?BROWSER_START_ICONS[s.builtin]:s.icon;
 if(src)return <span className="browser-start-icon"><img src={src} alt="" width={26} height={26} draggable={false}/></span>;
 const colour=LETTER[[...s.url].reduce((n,c)=>n+c.charCodeAt(0),0)%LETTER.length];
 return <span className="browser-start-icon" data-letter style={{background:colour}}>{initial(s.name)}</span>;
}

/**
 * BROWSER-IN-01 (boards BR7–BR8): the start page of every new owner tab. Drawn by Girru (not a web page):
 * one search field and the owner's shortcuts. Click opens, ⌘-click opens a new tab, drag reorders,
 * right-click edits or removes (Remove happens at once, with Undo).
 */
export function BrowserStart({view,ownerName,onOpen,onSave}:{view:StartView;ownerName?:string;onOpen:(url:string,newTab:boolean)=>void;onSave:(list:StartShortcut[])=>Promise<boolean>}){
 const [text,setText]=useState(''),[sheet,setSheet]=useState<{id?:string;url:string;name:string;auto:boolean}|null>(null),[sheetError,setSheetError]=useState('');
 const [toast,setToast]=useState<{id:number;text:string;undo:boolean;before:StartShortcut[]}|null>(null),[dragging,setDragging]=useState<string|null>(null);
 const {menu,at,close}=useMenu();
 const search=useRef<HTMLInputElement>(null);
 const list=view.shortcuts;
 const open=(s:StartShortcut,e?:ReactMouseEvent)=>onOpen(s.url,!!e&&(e.metaKey||e.ctrlKey||e.button===1));
 const remove=async(s:StartShortcut)=>{const before=list;if(await onSave(list.filter(x=>x.id!==s.id)))setToast({id:Date.now(),text:tr('browser.removedShortcut', { name: s.name }),undo:true,before});};
 const edit=(s?:StartShortcut)=>{setSheetError('');setSheet(s?{id:s.id,url:s.url,name:s.name,auto:false}:{url:'',name:'',auto:true});};
 const items=(s:StartShortcut):MenuItem[]=>[
  {label:tr('browser.openInNewTab'),icon:'open' as const,shortcut:'⌘ click',run:()=>onOpen(s.url,true)},
  {label:tr('browser.edit'),icon:'pencil' as const,run:()=>edit(s)},
  'sep' as const,
  {label:tr('browser.remove2'),icon:'trash' as const,shortcut:'⌫',danger:true,run:()=>void remove(s)},
 ];
 const key=(s:StartShortcut,e:ReactKeyboardEvent)=>{if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();void remove(s);}else if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))at(e,items(s));};
 const drop=async(target:string)=>{if(!dragging||dragging===target)return;const from=list.findIndex(x=>x.id===dragging),to=list.findIndex(x=>x.id===target);if(from<0||to<0)return;const next=[...list];const [moved]=next.splice(from,1);next.splice(to,0,moved);setDragging(null);await onSave(next);};
 const saveSheet=async()=>{
  if(!sheet)return;const url=browserAddress(sheet.url);
  if(!url||!/^(https?:\/\/|[-\w.]+\.[a-z]{2,}(:\d+)?(\/|$))/i.test(sheet.url.trim())){setSheetError(tr('browser.enterAWebAddressLikeNotion'));return;}
  const name=(sheet.name.trim()||nameFromAddress(url)).slice(0,60);
  const next=sheet.id?list.map(x=>x.id===sheet.id?{...x,url,name}:x):[...list,{id:'',url,name}];
  if(await onSave(next.map(x=>x.id?x:({name:x.name,url:x.url} as StartShortcut))))setSheet(null);else setSheetError(tr('browser.theShortcutCouldNotBeSaved'));
 };
 return <div className="browser-start">
  <div className="browser-start-hello"><span className="browser-start-mark"><img src={BROWSER_START_ICONS.girru} alt="" width={30} height={30}/></span><span>{greeting(ownerName)}</span></div>
  <form className="browser-start-search" role="search" onSubmit={e=>{e.preventDefault();const url=browserAddress(text,view.searchEngine);if(url)onOpen(url,false);}}>
   <UiIcon name="search" size={18}/>
   <input ref={search} value={text} onChange={e=>setText(e.target.value)} aria-label={tr('browser.searchOrTypeAnAddress', { value: String(ENGINE_NAME[view.searchEngine]) })} placeholder={tr('browser.searchOrTypeAnAddress', { value: String(ENGINE_NAME[view.searchEngine]) })} autoFocus/>
   <kbd>⌘L</kbd>
  </form>
  {view.showShortcuts&&<div className="browser-start-grid" role="list" aria-label={tr('browser.shortcuts')}>
   {list.map(s=><button key={s.id} type="button" role="listitem" className="browser-start-tile" title={s.url} data-dragging={dragging===s.id||undefined} draggable
    onClick={e=>open(s,e)} onAuxClick={e=>{if(e.button===1)open(s,e);}} onContextMenu={e=>at(e,items(s))} onKeyDown={e=>key(s,e)}
    onDragStart={e=>{setDragging(s.id);e.dataTransfer.effectAllowed='move';}} onDragEnd={()=>setDragging(null)} onDragOver={e=>{if(dragging){e.preventDefault();e.dataTransfer.dropEffect='move';}}} onDrop={e=>{e.preventDefault();void drop(s.id);}}>
    <ShortcutIcon s={s}/><span className="browser-start-name">{s.name}</span>
   </button>)}
   {list.length<MAX&&<button type="button" className="browser-start-tile" data-add onClick={()=>edit()}><span className="browser-start-icon" data-add><UiIcon name="plus" size={18}/></span><span className="browser-start-name">{tr('browser.addShortcut')}</span></button>}
  </div>}
  <ContextMenu menu={menu} onClose={close}/>
  {sheet&&<Sheet title={sheet.id?tr('browser.editShortcut'):tr('browser.addShortcut')} onClose={()=>setSheet(null)} actions={<><button type="button" onClick={()=>setSheet(null)}>{tr('browser.cancel')}</button><button type="button" className="primary" onClick={()=>void saveSheet()}>{sheet.id?tr('browser.save'):tr('browser.add')}</button></>}>
   <form className="browser-start-form" onSubmit={e=>{e.preventDefault();void saveSheet();}}>
    <label>{tr('browser.address')}<input autoFocus value={sheet.url} placeholder="notion.so" onChange={e=>{const url=e.target.value;setSheet(v=>v&&({...v,url,name:v.auto?nameFromAddress(browserAddress(url)||''):v.name}));}}/></label>
    <label>{tr('browser.name')}<input value={sheet.name} maxLength={60} onChange={e=>{const name=e.target.value;setSheet(v=>v&&({...v,name,auto:false}));}}/></label>
    <p className="settings-page-desc">{tr('browser.thePictureIsTheSite')}</p>
    {sheetError&&<p className="settings-page-desc" role="alert">{sheetError}</p>}
    <button type="submit" hidden/>
   </form>
  </Sheet>}
  <Notice toast={toast} onUndo={()=>{if(toast){void onSave(toast.before);setToast(null);}}} onDone={id=>setToast(t=>t?.id===id?null:t)}/>
 </div>;
}
