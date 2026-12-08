import {useEffect,useState} from 'react';
import type {SessionClient} from './session';
import {BROWSER_APP_PATH,type SearchEngine} from './browser-app-contract.js';
import {PreferenceGroup,PreferenceRow} from './Preferences';
import {BrowserAgentRules} from './BrowserAgentRules';
import { tr } from './i18n';

/** BROWSER-IN-01: Settings › Apps › Browser, General (boards BR3). Changes save by themselves. */
export function BrowserSettings({client,onPermissions,focusAgent}:{client:SessionClient;onPermissions?:()=>void;focusAgent?:string|null}){
 // BR3/BR4: two parts — General, and Agents and work (each Girru agent's Browser rules).
 const [part,setPart]=useState<'general'|'agents'>(focusAgent?'agents':'general');
 useEffect(()=>{if(focusAgent)setPart('agents');},[focusAgent]);
 const [engine,setEngine]=useState<SearchEngine>('google'),[showShortcuts,setShowShortcuts]=useState(true),[showBookmarks,setShowBookmarks]=useState(true),[door,setDoor]=useState<{on:boolean;endpoint:string|null}>({on:true,endpoint:null}),[copied,setCopied]=useState(false);
 const [askDownloads,setAskDownloads]=useState<boolean|null>(null),[note,setNote]=useState(''),[busy,setBusy]=useState(false);
 const call=async(body:Record<string,unknown>)=>{const r=await client.request({method:'POST',path:BROWSER_APP_PATH,body} as never);if(r.status!==200)throw Error();return r.body as Record<string,unknown>;};
 useEffect(()=>{let alive=true;void call({action:'settings'}).then(v=>{if(!alive)return;const x=v.settings as {askDownloads:boolean;searchEngine:SearchEngine;showShortcuts:boolean;showBookmarks:boolean};setShowBookmarks(x.showBookmarks!==false);setDoor({on:(x as {playwright?:boolean}).playwright!==false,endpoint:(x as {playwrightEndpoint?:string|null}).playwrightEndpoint??null});setAskDownloads(x.askDownloads);setEngine(x.searchEngine);setShowShortcuts(x.showShortcuts);}).catch(()=>{if(alive)setNote('Browser settings work in the Girru desktop app.');});return()=>{alive=false;};},[client]);
 const setAsk=async(value:boolean)=>{const before=askDownloads;setAskDownloads(value);setNote('');try{await call({action:'set-settings',askDownloads:value});}catch{setAskDownloads(before);setNote('This setting could not be saved. Try again.');}};
 const setStart=async(change:{searchEngine?:SearchEngine;showShortcuts?:boolean})=>{const before={engine,showShortcuts};if(change.searchEngine)setEngine(change.searchEngine);if(change.showShortcuts!==undefined)setShowShortcuts(change.showShortcuts);setNote('');try{await call({action:'set-settings',...change});}catch{setEngine(before.engine);setShowShortcuts(before.showShortcuts);setNote('This setting could not be saved. Try again.');}};
 const clear=async()=>{setBusy(true);setNote('');try{await call({action:'clear-data'});setNote('Your sign-ins and site data in Browser are cleared.');}catch{setNote('Could not clear them. Try again.');}finally{setBusy(false);}};
 const parts=<div className="browser-settings-parts" role="radiogroup" aria-label={tr('browser.browserSettingsPart')}>{([['general','General'],['agents','Agents and work']] as const).map(([v,l])=><button key={v} type="button" role="radio" aria-checked={part===v} onClick={()=>setPart(v)}>{l}</button>)}</div>;
 if(part==='agents')return <>{parts}<BrowserAgentRules client={client} focus={focusAgent}/></>;
 return <>{parts}
  <PreferenceGroup title={tr('browser.startPage')}>
   <PreferenceRow title={tr('browser.searchWith')} description={tr('browser.wordsTypedInTheAddress')}>
    <select aria-label={tr('browser.searchWith')} value={engine} disabled={askDownloads===null} onChange={e=>void setStart({searchEngine:e.target.value as SearchEngine})}><option value="google">Google</option><option value="duckduckgo">{tr('browser.duckduckgo')}</option><option value="bing">{tr('browser.bing')}</option><option value="brave">{tr('browser.brave')}</option></select>
   </PreferenceRow>
   <PreferenceRow title={tr('browser.showShortcuts')} description={tr('browser.yourShortcutsUnderTheSearch')}>
    <button type="button" role="switch" className="ag-switch" aria-checked={showShortcuts} aria-label={tr('browser.showShortcuts')} disabled={askDownloads===null} onClick={()=>void setStart({showShortcuts:!showShortcuts})}/>
   </PreferenceRow>
  </PreferenceGroup>
  <PreferenceGroup title={tr('browser.bookmarks')}>
   <PreferenceRow title={tr('browser.showBookmarksBar')} description={tr('browser.underTheAddressFieldSave')}>
    <button type="button" role="switch" className="ag-switch" aria-checked={showBookmarks} aria-label={tr('browser.showBookmarksBar')} disabled={askDownloads===null} onClick={()=>{const on=!showBookmarks;setShowBookmarks(on);void call({action:'set-settings',showBookmarks:on}).catch(()=>{setShowBookmarks(!on);setNote('This setting could not be saved. Try again.');});}}/>
   </PreferenceRow>
  </PreferenceGroup>
  <PreferenceGroup title={tr('browser.downloads')}>
   <PreferenceRow title={tr('browser.askBeforeEachDownload')} description={tr('browser.filesGoToDownloadsGirru')}>
    <button type="button" role="switch" className="ag-switch" aria-checked={askDownloads===true} aria-label={tr('browser.askBeforeEachDownload')} disabled={askDownloads===null} onClick={()=>void setAsk(!askDownloads)}/>
   </PreferenceRow>
  </PreferenceGroup>
  <PreferenceGroup title={tr('browser.sites')}>
   <PreferenceRow title={tr('browser.cameraMicrophoneLocationNotifications')} description={tr('browser.eachSiteAsksYouThe')}><span className="preference-status">{tr('browser.ask')}</span></PreferenceRow>
   <PreferenceRow title={tr('browser.yourSignInsAndSite')} description={tr('browser.onlyYourOwnTabsEach')}><button type="button" disabled={busy||askDownloads===null} onClick={()=>void clear()}>{tr('browser.clear')}</button></PreferenceRow>
  </PreferenceGroup>
  <PreferenceGroup title={tr('browser.programsOnThisComputer')}>
   <PreferenceRow title={tr('browser.playwrightCanUseBrowser')} description={tr('browser.programsSuchAsPlaywrightOr')}>
    <button type="button" role="switch" className="ag-switch" aria-checked={door.on} aria-label={tr('browser.playwrightCanUseBrowser')} disabled={askDownloads===null} onClick={async()=>{const on=!door.on;setDoor(d=>({...d,on}));setCopied(false);try{await call({action:'set-settings',playwright:on});const v=await call({action:'settings'});setDoor({on,endpoint:(v.settings as {playwrightEndpoint?:string|null}).playwrightEndpoint??null});}catch{setDoor(d=>({...d,on:!on}));setNote('This setting could not be saved. Try again.');}}}/>
   </PreferenceRow>
   {door.on&&<PreferenceRow title={tr('browser.address')} description={door.endpoint?tr('browser.useItAsTheCdp', { address: '<address>' }):tr('browser.theAddressAppearsWhileBrowser')}>
    {door.endpoint&&<button type="button" onClick={()=>{void navigator.clipboard?.writeText(door.endpoint!).then(()=>setCopied(true)).catch(()=>{});}}>{copied?tr('browser.copied'):tr('browser.copyAddress')}</button>}
   </PreferenceRow>}
  </PreferenceGroup>
  <PreferenceGroup title={tr('browser.developerTools')}>
   <PreferenceRow title={tr('browser.inspect')} description={tr('browser.rightClickInsideYourPage')}><span className="preference-status">{tr('browser.alwaysAvailable')}</span></PreferenceRow>
  </PreferenceGroup>
  {onPermissions&&<PreferenceGroup title={tr('browser.agents')}><PreferenceRow title={tr('browser.whichAgentsMayUseBrowser')} description={tr('browser.setWithEachAgentS')}><button type="button" onClick={onPermissions}>{tr('browser.openPermissions')}</button></PreferenceRow></PreferenceGroup>}
  {note&&<p className="settings-page-desc" role="status">{note}</p>}
 </>;
}
