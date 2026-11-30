import {useEffect,useState} from 'react';
import type {SessionClient} from './session';
import {BROWSER_APP_PATH,type SearchEngine} from './browser-app-contract.js';
import {PreferenceGroup,PreferenceRow} from './Preferences';

/** BROWSER-IN-01: Settings › Apps › Browser, General (boards BR3). Changes save by themselves. */
export function BrowserSettings({client,onPermissions}:{client:SessionClient;onPermissions?:()=>void}){
 const [engine,setEngine]=useState<SearchEngine>('google'),[showShortcuts,setShowShortcuts]=useState(true),[showBookmarks,setShowBookmarks]=useState(true),[door,setDoor]=useState<{on:boolean;endpoint:string|null}>({on:true,endpoint:null}),[uploads,setUploads]=useState<{on:boolean;dir:string}>({on:false,dir:''}),[copied,setCopied]=useState(false);
 const [askDownloads,setAskDownloads]=useState<boolean|null>(null),[note,setNote]=useState(''),[busy,setBusy]=useState(false);
 const call=async(body:Record<string,unknown>)=>{const r=await client.request({method:'POST',path:BROWSER_APP_PATH,body} as never);if(r.status!==200)throw Error();return r.body as Record<string,unknown>;};
 useEffect(()=>{let alive=true;void call({action:'settings'}).then(v=>{if(!alive)return;const x=v.settings as {askDownloads:boolean;searchEngine:SearchEngine;showShortcuts:boolean;showBookmarks:boolean};setShowBookmarks(x.showBookmarks!==false);setUploads({on:(x as {uploads?:boolean}).uploads===true,dir:(x as {uploadDir?:string}).uploadDir||''});setDoor({on:(x as {playwright?:boolean}).playwright!==false,endpoint:(x as {playwrightEndpoint?:string|null}).playwrightEndpoint??null});setAskDownloads(x.askDownloads);setEngine(x.searchEngine);setShowShortcuts(x.showShortcuts);}).catch(()=>{if(alive)setNote('Browser settings work in the Girru desktop app.');});return()=>{alive=false;};},[client]);
 const setAsk=async(value:boolean)=>{const before=askDownloads;setAskDownloads(value);setNote('');try{await call({action:'set-settings',askDownloads:value});}catch{setAskDownloads(before);setNote('This setting could not be saved. Try again.');}};
 const setStart=async(change:{searchEngine?:SearchEngine;showShortcuts?:boolean})=>{const before={engine,showShortcuts};if(change.searchEngine)setEngine(change.searchEngine);if(change.showShortcuts!==undefined)setShowShortcuts(change.showShortcuts);setNote('');try{await call({action:'set-settings',...change});}catch{setEngine(before.engine);setShowShortcuts(before.showShortcuts);setNote('This setting could not be saved. Try again.');}};
 const clear=async()=>{setBusy(true);setNote('');try{await call({action:'clear-data'});setNote('Your sign-ins and site data in Browser are cleared.');}catch{setNote('Could not clear them. Try again.');}finally{setBusy(false);}};
 return <>
  <PreferenceGroup title="Start page">
   <PreferenceRow title="Search with" description="Words typed in the address field or on the start page.">
    <select aria-label="Search with" value={engine} disabled={askDownloads===null} onChange={e=>void setStart({searchEngine:e.target.value as SearchEngine})}><option value="google">Google</option><option value="duckduckgo">DuckDuckGo</option><option value="bing">Bing</option><option value="brave">Brave</option></select>
   </PreferenceRow>
   <PreferenceRow title="Show shortcuts" description="Your shortcuts under the search field. Right-click a shortcut to edit or remove it.">
    <button type="button" role="switch" className="ag-switch" aria-checked={showShortcuts} aria-label="Show shortcuts" disabled={askDownloads===null} onClick={()=>void setStart({showShortcuts:!showShortcuts})}/>
   </PreferenceRow>
  </PreferenceGroup>
  <PreferenceGroup title="Bookmarks">
   <PreferenceRow title="Show bookmarks bar" description="Under the address field. Save a page with the star (⌘D); right-click a bookmark to edit, move or remove it. ⇧⌘B shows or hides the bar.">
    <button type="button" role="switch" className="ag-switch" aria-checked={showBookmarks} aria-label="Show bookmarks bar" disabled={askDownloads===null} onClick={()=>{const on=!showBookmarks;setShowBookmarks(on);void call({action:'set-settings',showBookmarks:on}).catch(()=>{setShowBookmarks(!on);setNote('This setting could not be saved. Try again.');});}}/>
   </PreferenceRow>
  </PreferenceGroup>
  <PreferenceGroup title="Downloads">
   <PreferenceRow title="Ask before each download" description="Files go to Downloads › Girru. Agents always ask you, whatever this says.">
    <button type="button" role="switch" className="ag-switch" aria-checked={askDownloads===true} aria-label="Ask before each download" disabled={askDownloads===null} onClick={()=>void setAsk(!askDownloads)}/>
   </PreferenceRow>
  </PreferenceGroup>
  <PreferenceGroup title="Sites">
   <PreferenceRow title="Camera, microphone, location, notifications" description="Each site asks you the first time, in Browser. Agents can’t allow these; only you can."><span className="preference-status">Ask</span></PreferenceRow>
   <PreferenceRow title="Your sign-ins and site data" description="Only your own tabs. Each agent keeps its own, apart from yours."><button type="button" disabled={busy||askDownloads===null} onClick={()=>void clear()}>Clear…</button></PreferenceRow>
  </PreferenceGroup>
  <PreferenceGroup title="Programs on this computer">
   <PreferenceRow title="Playwright can use Browser" description="Programs such as Playwright or Playwright MCP connect with this address and get Browser tabs of their own, with their own sign-ins and public web addresses only. They never see your tabs or Girru’s window. Keep the address private.">
    <button type="button" role="switch" className="ag-switch" aria-checked={door.on} aria-label="Playwright can use Browser" disabled={askDownloads===null} onClick={async()=>{const on=!door.on;setDoor(d=>({...d,on}));setCopied(false);try{await call({action:'set-settings',playwright:on});const v=await call({action:'settings'});setDoor({on,endpoint:(v.settings as {playwrightEndpoint?:string|null}).playwrightEndpoint??null});}catch{setDoor(d=>({...d,on:!on}));setNote('This setting could not be saved. Try again.');}}}/>
   </PreferenceRow>
   {door.on&&<PreferenceRow title="Address" description={door.endpoint?'Use it as the CDP endpoint, for example: npx @playwright/mcp --cdp-endpoint <address>. A new address is made each time Girru starts.':'The address appears while Browser is open.'}>
    {door.endpoint&&<button type="button" onClick={()=>{void navigator.clipboard?.writeText(door.endpoint!).then(()=>setCopied(true)).catch(()=>{});}}>{copied?'Copied':'Copy address'}</button>}
   </PreferenceRow>}
   {door.on&&<PreferenceRow title="Let them upload files" description="Off: pages opened by these programs can’t receive files from this computer. On: only files from the folder below.">
    <button type="button" role="switch" className="ag-switch" aria-checked={uploads.on} aria-label="Let them upload files" onClick={async()=>{const on=!uploads.on;setUploads(u=>({...u,on}));try{await call({action:'set-settings',uploads:on});}catch{setUploads(u=>({...u,on:!on}));setNote('This setting could not be saved. Try again.');}}}/>
   </PreferenceRow>}
   {door.on&&uploads.on&&<PreferenceRow title="Files they may upload" description={`${uploads.dir.replace(/^\/Users\/[^/]+/,'~')} — put files here first. Nothing outside this folder can be uploaded.`}>
    <button type="button" onClick={async()=>{try{await call({action:'pick-upload-folder'});const v=await call({action:'settings'});setUploads(u=>({...u,dir:(v.settings as {uploadDir?:string}).uploadDir||u.dir}));}catch{setNote('Choose a folder just for uploads, not the whole disk or your home folder.');}}}>Change…</button>
   </PreferenceRow>}
  </PreferenceGroup>
  <PreferenceGroup title="Developer tools">
   <PreferenceRow title="Inspect" description="Right-click inside your page › Inspect, or ⌥⌘I: Elements, Console and Network for that page, in their own window. Agents’ tabs have none."><span className="preference-status">Always available</span></PreferenceRow>
  </PreferenceGroup>
  {onPermissions&&<PreferenceGroup title="Agents"><PreferenceRow title="Which agents may use Browser" description="Set with each agent’s tools in Security › Permissions."><button type="button" onClick={onPermissions}>Open Permissions</button></PreferenceRow></PreferenceGroup>}
  {note&&<p className="settings-page-desc" role="status">{note}</p>}
 </>;
}
