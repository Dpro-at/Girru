import {useEffect,useState} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import {addonName} from './skill-display';
import {Sheet} from './desktop-ui';
import {CHAT_ADDONS_PATH} from './chat-addons-contract.js';
import { tr, trn } from './i18n';
export type Addon={name:string;source:'claude-code'|'codex';kind:'plugin'|'hook';enabled:boolean|null;installed:boolean|null;count:number;label?:string};
export type CodingApp='claude-code'|'codex';
export const CODING_APP_NAMES:Record<CodingApp,string>={'claude-code':'Claude Code',codex:'Codex'};
/** Search over the plugin names (A1). */
export const matchAddons=(items:Addon[],query:string)=>{const q=query.trim().toLowerCase();return q?items.filter(x=>`${x.label??''} ${x.name}`.toLowerCase().includes(q)):items;};
/** One plain state per add-on; a plugin listed in settings but missing from disk says so (A9). */
export const addonState=(x:Pick<Addon,'kind'|'enabled'|'installed'>)=>x.kind==='hook'?tr('apps-addons-text.notRunHere'):x.installed===false?tr('apps-addons-text.notOnComputer'):x.enabled===true?tr('apps-addons-text.on'):x.enabled===false?tr('apps-addons-text.off'):tr('apps-addons-text.unknown');
/** The quiet line on a coding app in Settings › Models and replies: "20 plugins" (board AP1). */
export const pluginsLine=(items:Addon[],app:CodingApp)=>{const n=items.filter(x=>x.source===app&&x.kind==='plugin').length;return n?tr('apps-addons-text.plugins',{count:n}):'';};

/** What Claude Code and Codex have installed, read once for Settings › Models and replies. Nothing runs. */
export function useCodingAppPlugins(client:SessionClient,enabled=true){
 const [items,setItems]=useState<Addon[]|null>(null);
 useEffect(()=>{if(!enabled)return;let stopped=false;void client.request({method:'GET',path:CHAT_ADDONS_PATH} as never).then(r=>{if(!stopped&&r.status===200)setItems((r.body as {items:Addon[]}).items);}).catch(()=>{/* No line: the rest of Replies still works. */});return()=>{stopped=true;};},[client,enabled]);
 return items;
}

/**
 * Claude Code plugins / Codex plugins (board AP1): the plugins and hook groups
 * that coding app has installed, read only. Hook commands and settings stay
 * private; Girru runs none of them.
 */
export function PluginsSheet({app,items,onClose}:{app:CodingApp;items:Addon[];onClose:()=>void}){
 const [query,setQuery]=useState(''),name=CODING_APP_NAMES[app];
 const all=items.filter(x=>x.source===app),shown=matchAddons(all,query),plugins=shown.filter(x=>x.kind==='plugin'),hooks=shown.filter(x=>x.kind==='hook');
 return <Sheet title={tr('common.namePlugins', { name: String(name) })} onClose={onClose} actions={<button type="button" className="primary" onClick={onClose}>{tr('common.done')}</button>}>
  <label className="dk-search plugins-search"><UiIcon name="search" size={13}/><input type="search" aria-label={tr('common.searchPlugins', { name: String(name) })} placeholder={tr('common.searchPlugins2')} value={query} onChange={e=>setQuery(e.target.value)}/></label>
  {shown.length?<ul className="plugins-list">{[...plugins,...hooks].map((x,i)=><li key={x.name+i}><UiIcon name={x.kind==='hook'?'history':'puzzle'} size={14}/><span title={x.name}>{x.kind==='hook'?`${x.label??x.name} (${tr('apps-addons-text.rules',{count:x.count})})`:addonName(x.label??x.name)}</span><small data-state={x.installed===false&&x.kind!=='hook'?'missing':undefined}>{addonState(x)}</small></li>)}</ul>
  :<p className="fine-print">{query.trim()&&all.length?tr('common.noPluginMatchesYourSearch'):tr('common.noPluginsFoundIn', { name: String(name) })}</p>}
  <p className="fine-print">{trn('common.readOnlyTurnPluginsOn', { name: name })}</p>
 </Sheet>;
}
