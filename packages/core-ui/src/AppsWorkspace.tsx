import {WorkspaceApplications} from './WorkspaceApplications';
export {builtinApps} from './WorkspaceApplications';
import {useRef,useState,useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import type {MenuItem} from './desktop-ui';
import {footerFor} from './footer-prefs';
import type {FooterPrefs,FooterSection} from './footer-prefs';
import { tr } from './i18n';
/** The place other pages can open. The Store is its own section; coding app plugins are in Settings › Models and replies. */
export type AppsPlace='mine';
/** Apps that also have a footer section (SH3b: "can be pinned from Apps"). */
const FOOTER_TOOLS:ReadonlyArray<string>=['genvr','terminal','code','browser','security','marketing','trading','content-planner'];
/** The checked "Show in the footer" item for an app tile; it uses the same footer choice as Settings › Footer. */
export function footerToolItem(prefs:FooterPrefs,id:string,toggle:(id:FooterSection)=>void):MenuItem|null{if(!FOOTER_TOOLS.includes(id))return null;const shown=!prefs.hidden.includes(id as FooterSection);return {label:tr('common.showInTheFooter'),icon:'pin',checked:shown,run:()=>toggle(id as FooterSection)};}

/**
 * Apps: My apps, Girru's apps only (the installed apps as tiles: Terminal,
 * Trading, GenVR, Code and any app installed). The Store is its own footer
 * section (SA1 v2); the toolbar opens it. Claude Code and Codex plugins are in
 * Settings › Models and replies (board AP1). MCP connections, Channels and Accounts are
 * places in Settings.
 */
export function AppsWorkspace({client,active,sidebarSlot,onOpen,onSettings,onPermissions,onCode,onStore}:{client:SessionClient;active:boolean;sidebarSlot?:HTMLElement|null;onOpen:(id:'channels'|'terminal'|'genvr'|'trading'|'content-planner'|'security'|'marketing')=>void;onConnections:(id?:string)=>void;onSettings?:(place:'accounts')=>void;onChat?:()=>void;onPermissions:()=>void;onCode?:()=>void;onSkills?:()=>void;onStore?:()=>void;placeRequest?:{place:AppsPlace;n:number}}){
 const searchInput=useRef<HTMLInputElement>(null),footer=footerFor(client),{prefs:footerPrefs}=useSyncExternalStore(footer.subscribe,footer.getSnapshot,footer.getSnapshot);
 const owner=client.getSnapshot().user?.role==='owner';
 const [query,setQuery]=useState(''),[refresh,setRefresh]=useState(0);
 const nav=<nav className="dk-sidebar apps-places" aria-label={tr('common.appsPlaces')}>
  <div className="dk-side-top"><label className="dk-search"><UiIcon name="search" size={13}/><input ref={searchInput} type="search" aria-label={tr('common.searchApps')} value={query} onChange={e=>setQuery(e.target.value)} placeholder={tr('common.searchF')}/></label></div>
  <button type="button" className="nav-item dk-place" aria-current="page"><UiIcon name="layers" size={15}/><span className="dk-place-name">{tr('common.myApps')}</span></button>
 </nav>;
 return <section className="apps-workspace" data-inline-sidebar={!sidebarSlot||undefined} aria-label={tr('common.apps')} onKeyDown={e=>{if(e.defaultPrevented||e.currentTarget.querySelector('dialog[open]'))return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();searchInput.current?.focus();}}}>{active&&sidebarSlot?createPortal(nav,sidebarSlot):!sidebarSlot?nav:null}
 <div className="apps-main">
  <header className="apps-toolbar"><h2>{tr('common.myApps')}</h2>
   {owner&&<>{onStore&&<button className="tool" title={tr('common.findMoreInTheApp')} aria-label={tr('common.findMoreInTheApp')} onClick={onStore}><UiIcon name="store" size={15}/></button>}<button className="tool" title={tr('common.lookAgain')} aria-label={tr('common.refreshApplications')} onClick={()=>setRefresh(n=>n+1)}><UiIcon name="refresh" size={15}/></button></>}
  </header>
  <div className="apps-mine">
   <WorkspaceApplications client={client} active={active} query={query} refresh={refresh} onOpen={onOpen} onCode={onCode} onPermissions={onPermissions} onAccountConnections={()=>onSettings?.('accounts')} footerItem={id=>footerToolItem(footerPrefs,id,x=>footer.toggle(x))}/>
  </div>
 </div>
 </section>;
}
