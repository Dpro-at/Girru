import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {ReactNode} from 'react';
import {UiIcon} from './ui-icons';
import {ContextMenu,useMenu} from './desktop-ui';
import type {MenuItem} from './desktop-ui';
import {footerSections} from './footer-prefs';
import type {FooterController,FooterSection} from './footer-prefs';
import { tr } from './i18n';

/** `parent`: the section this one is a place of (Skills → Agents); it lights up while this one is hidden. */
export type FooterEntry={available:boolean;current:boolean;run:()=>void;badge?:string;parent?:FooterSection};

/**
 * SH1 + SH3: the footer switches sections. The person chooses which sections
 * it shows (right-click or ⋯), drags them into order and can undo; hidden
 * sections stay in ⌘K. The Settings gear and the section you are in always show.
 */
export function ShellFooter({controller,entries,status,extra,settingsCurrent,settingsAlert,onSettings,onCustomize}:{controller:FooterController;entries:Record<FooterSection,FooterEntry>;status:ReactNode;extra?:ReactNode;settingsCurrent:boolean;settingsAlert?:string;onSettings:()=>void;onCustomize:()=>void}){
 const {prefs,undo,notice}=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 const {menu,at,close}=useMenu(),[dragging,setDragging]=useState<FooterSection|null>(null);
 useEffect(()=>{void controller.load();const back=()=>void controller.load();window.addEventListener('focus',back);return()=>window.removeEventListener('focus',back);},[controller]);
 const shown=prefs.order.filter(id=>{const e=entries[id];return e.available&&(!prefs.hidden.includes(id)||(e.current&&!e.parent)||(id==='approvals'&&prefs.approvalsWhenWaiting&&!!e.badge));});
 // A hidden place lights up its section instead (Personalities → Agents).
 const lit=(id:FooterSection)=>entries[id].current||prefs.order.some(c=>entries[c].current&&entries[c].parent===id&&!shown.includes(c));
 // Each section keeps its ⌘ number from the footer order, shown or not (board SH3: hiding one never shifts the others).
 const numbered=prefs.order.filter(id=>entries[id].available),keyOf=(id:FooterSection)=>{const n=numbered.indexOf(id);return n>=0&&n<9?`⌘${n+1}`:undefined;};
 // ⌘1–⌘9 open the footer's sections in their order; ⌘Z undoes a footer change while its notice shows.
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(!(e.metaKey||e.ctrlKey)||e.altKey||e.shiftKey)return;const n=Number(e.key);if(n>=1&&n<=9&&numbered[n-1]){e.preventDefault();entries[numbered[n-1]].run();}else if(e.key==='z'&&undo&&notice&&!(e.target as HTMLElement)?.closest?.('input,textarea,[contenteditable]')){e.preventDefault();controller.undo();}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);});
 useEffect(()=>{if(!notice)return;const t=setTimeout(()=>controller.clearNotice(),8000);return()=>clearTimeout(t);},[notice,controller]);
 // Too narrow for the names: show icons only until the names fit again (the person's own choice stays as it is).
 const groupRef=useRef<HTMLSpanElement>(null),needed=useRef(0),wentAt=useRef(0),[compact,setCompact]=useState(false),shownKey=shown.join(),lastKey=useRef(shownKey);
 useLayoutEffect(()=>{const el=groupRef.current;if(!el||prefs.iconsOnly)return;
  // Other sections shown: measure again with the names.
  if(lastKey.current!==shownKey){lastKey.current=shownKey;if(compact){setCompact(false);return;}}
  // Names come back only once the footer really got wider: at the edge width the two layouts would swap forever (a blank window).
  const check=()=>{if(!compact){if(el.scrollWidth>el.clientWidth+1){needed.current=el.scrollWidth-el.clientWidth;wentAt.current=window.innerWidth;setCompact(true);}}else if(window.innerWidth>=wentAt.current+Math.max(24,needed.current))setCompact(false);};check();const ro=new ResizeObserver(check);ro.observe(el);return()=>ro.disconnect();},[compact,shownKey,prefs.iconsOnly]);
 // Turning names back on measures again at once (before, a footer that once shrank kept its icons until the window grew).
 useLayoutEffect(()=>{if(!prefs.iconsOnly)setCompact(false);},[prefs.iconsOnly]);
 const iconsOnly=prefs.iconsOnly||compact;
 const items=():MenuItem[]=>[
  ...prefs.order.filter(id=>entries[id].available).map((id):MenuItem=>{return {label:entries[id].current?tr('shell.youAreHere', { label: String(footerSections[id].label) }):footerSections[id].label,icon:footerSections[id].icon,checked:!prefs.hidden.includes(id),disabled:entries[id].current,shortcut:keyOf(id),run:()=>controller.toggle(id)};}),
  'sep',
  {label:tr('shell.iconsOnly'),checked:prefs.iconsOnly,run:()=>void controller.change({iconsOnly:!prefs.iconsOnly},prefs.iconsOnly?tr('shell.namesShown'):tr('shell.iconsOnly'))},
  'sep',
  {label:tr('shell.customizeFooter'),icon:'gear',run:onCustomize},
 ];
 // Narrow window: one Sections button lists every section shown in the footer (CSS shows it under 600px instead of the row).
 const sections=():MenuItem[]=>shown.map((id):MenuItem=>({label:entries[id].badge?tr('shell.labelWaiting',{label:String(footerSections[id].label),badge:String(entries[id].badge)}):footerSections[id].label,icon:footerSections[id].icon,checked:lit(id),shortcut:keyOf(id),run:entries[id].run}));
 const current=shown.find(lit),waiting=shown.some(id=>!!entries[id].badge);
 return <footer className="statusbar shell-footer" data-icons-only={iconsOnly||undefined} onContextMenu={e=>at(e,items())}>
  <button type="button" className="status-item footer-sections" aria-haspopup="menu" title={tr('shell.sections')} aria-label={tr('shell.sections')} onClick={e=>at(e,sections())}>
   <UiIcon name={current?footerSections[current].icon:settingsCurrent?'gear':'app-menu'} size={14}/><span>{current?footerSections[current].label:settingsCurrent?tr('shell.settingsName'):tr('shell.sections')}</span><UiIcon name="chevron-down" size={12}/>{waiting&&<span className="footer-sections-dot" aria-hidden="true"/>}
  </button>
  <span className="statusbar-group" ref={groupRef}>
   {status}
   {shown.map(id=>{const e=entries[id],s=footerSections[id];return <button key={id} type="button" className="status-item" data-notice-place={`footer:${id}`} draggable aria-current={lit(id)?'page':undefined} data-dragging={dragging===id||undefined}
    title={s.label+(keyOf(id)?` (${keyOf(id)})`:'')} aria-label={e.badge?tr('shell.labelWaiting', { label: String(s.label), badge: String(e.badge) }):s.label} onClick={e.run}
    onDragStart={ev=>{setDragging(id);ev.dataTransfer.effectAllowed='move';ev.dataTransfer.setData('text/plain',id);}} onDragEnd={()=>setDragging(null)}
    onDragOver={ev=>{if(dragging&&dragging!==id){ev.preventDefault();ev.dataTransfer.dropEffect='move';}}} onDrop={ev=>{ev.preventDefault();if(dragging)controller.move(dragging,id);setDragging(null);}}>
    <UiIcon name={s.icon} size={14}/>{!iconsOnly&&<span>{s.label}</span>}{e.badge&&<span className="footer-badge">{e.badge}</span>}</button>;})}
  </span>
  <span className="statusbar-group">
   {notice&&<span className="status-item footer-notice" role="status">{notice}{undo&&<button type="button" className="link-button" onClick={()=>controller.undo()}>{tr('shell.undo')}</button>}</span>}
   {extra}
   <button type="button" className="status-item footer-more" aria-label={tr('shell.chooseWhatTheFooterShows')} title={tr('shell.chooseWhatTheFooterShows2')} onClick={e=>at(e,items())}><UiIcon name="more" size={14}/></button>
   <button type="button" className="status-item" aria-current={settingsCurrent?'page':undefined} title={settingsAlert?`Settings (⌘,) · ${settingsAlert}`:'Settings (⌘,)'} aria-label={settingsAlert?tr('shell.settings', { settingsAlert: String(settingsAlert) }):tr('shell.settings2')} onClick={onSettings}><UiIcon name="gear" size={14}/>{!iconsOnly&&<span>{tr('shell.settings2')}</span>}{settingsAlert&&<span className="footer-alert-dot" aria-hidden="true"/>}</button>
  </span>
  <ContextMenu menu={menu} onClose={close}/>
 </footer>;
}
