import {useEffect,useState} from 'react';
import {appUpdateBridge} from './AppUpdateSettings';
import type {AppUpdateView} from './AppUpdateSettings';
import {UiIcon} from './ui-icons';
import { tr } from './i18n';

type Bridge=NonNullable<ReturnType<typeof appUpdateBridge>>;
export function updateNoticeText(view:AppUpdateView|null):string|null {
 if(!view?.update)return null;
 if(view.busy)return tr(({checking:'app.checkingForUpdates',downloading:'app.downloadingUpdate','backing-up':'app.backingUpBeforeUpdate',installing:'app.installingUpdate'} as const)[view.busy]);
 return view.error?tr('app.updateNeedsAttention'):tr('app.girruVersionIsAvailable', { version: String(view.update.version) });
}
/** A quiet owner command in the top bar (Mohamed): "Update" when a new version is ready, a short line while it
 *  updates. Pressing Update starts it at once (the app asks once: back up and update); where this computer can't
 *  update from inside Girru, or while it is busy or needs attention, it opens the update screen instead. */
export function AppUpdateNotice({onOpen,bridge=appUpdateBridge()}:{onOpen:()=>void;bridge?:Bridge|null}) {
 const [view,setView]=useState<AppUpdateView|null>(null);
 useEffect(()=>{
  setView(null);
  if(!bridge)return;
  let live=true,received=false;
  const off=bridge.onState(next=>{received=true;if(live)setView(next);});
  void bridge.state().then(next=>{if(live&&!received)setView(next);}).catch(()=>{});
  return()=>{live=false;off();};
 },[bridge]);
 const text=updateNoticeText(view);
 if(!text)return null;
 const label=view?.busy?text:view?.error?tr('app.updateNeedsAttention'):tr('app.updateButton');
 return <button type="button" className="titlebar-update" data-busy={view?.busy?true:undefined} onClick={()=>{if(view?.update?.canInstall&&!view.busy&&!view.error&&bridge)void bridge.install().catch(()=>onOpen());else onOpen();}} title={tr('app.seeWhatIsNewAnd', { text: String(text) })} aria-label={tr('app.seeWhatIsNewAnd', { text: String(text) })}><UiIcon name="download" size={13}/><span role="status">{label}</span></button>;
}
