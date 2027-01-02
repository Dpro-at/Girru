import {ProblemReportAccount} from './ProblemReport';
import {GoogleAccountLink} from './GoogleAccountLink';
import {useCallback,useEffect,useRef,useState} from 'react';
import {displayName} from './session';
import type {SessionClient} from './session';
import {PreferenceGroup} from './Preferences';
import {VerificationSettings} from './VerificationSettings';
import {GirruPasswordSettings} from './PasswordGate';
import {UiIcon} from './ui-icons';
import {SESSIONS_PATH} from './account-settings-contract.js';
import type {DeviceSession} from './account-settings-contract.js';
import { initial } from './memory-desktop';
import { tr, trn, dateLocale } from './i18n';
const roleLine:Record<string,string>={owner:'settings.roleOwnerOfThisWorkspace',admin:'settings.roleAdmin',user:'settings.roleMember',guest:'settings.roleGuestReadOnly'};
const roleHelp:Record<string,string>={
 owner:'settings.roleHelpOwner',
 admin:'settings.roleHelpAdmin',
 user:'settings.roleHelpMember',
 guest:'settings.roleHelpGuest',
};
const ago=(t:number)=>{const m=Math.round((Date.now()-t)/60000);if(m<2)return tr('settings-account.agoNow');if(m<60)return tr('settings-account.agoMinutes',{count:m});const h=Math.round(m/60);if(h<24)return tr('settings-account.agoHours',{count:h});return new Date(t).toLocaleDateString(dateLocale(),{day:'numeric',month:'short'});};
const deviceIcon=(label:string)=>/iPhone|Android/.test(label)?'phone' as const:'screen' as const;
/**
 * Settings › Account (ST2): who you are and what your role may do, two-step
 * sign-in with its recovery codes, every device signed in to this account
 * (each can be signed out on its own), and sign out everywhere.
 */
export function AccountSettings({client}:{client:SessionClient}){
 const state=client.getSnapshot(),user=state.user!;
 const [confirm,setConfirm]=useState(false),[devices,setDevices]=useState<DeviceSession[]|null|'error'>(null),[busy,setBusy]=useState(''),[notice,setNotice]=useState('');
 const load=useCallback(async()=>{try{const r=await client.request({method:'GET',path:SESSIONS_PATH} as never);const b=r.body as {sessions?:DeviceSession[]};setDevices(r.status===200&&Array.isArray(b.sessions)?b.sessions:'error');}catch{setDevices('error');}},[client]);
 useEffect(()=>{if(user.role!=='guest')void load();},[load,user.role]);
 const signOut=async(device:DeviceSession)=>{setBusy(device.id);setNotice('');try{const r=await client.request({method:'POST',path:`${SESSIONS_PATH}/${device.id}/sign-out`} as never);
  if(device.current){client.cancel();return;}
  setNotice(r.status===200?tr('settings.isSignedOut', { label: String(device.label) }):tr('settings.thatDeviceWasAlreadySigned'));await load();}catch{setNotice(tr('settings.couldNotSignItOut'));}finally{setBusy('');}};
 const others=Array.isArray(devices)?devices.filter(d=>!d.current):[];
 return <section className="account-settings" aria-label={tr('settings.account')}>
  <div className="account-settings-head"><span className="team-avatar account-avatar" aria-hidden="true">{initial(displayName(user))}</span><div><strong><bdi>{displayName(user)}</bdi></strong><small><bdi>{user.email}</bdi> · {(roleLine[user.role]?tr(roleLine[user.role]):user.role)}</small><small className="account-role-help">{(roleHelp[user.role]?tr(roleHelp[user.role]):'')}</small></div></div>
  <VerificationSettings client={client}/>
  {user.role==='owner'&&<GirruPasswordSettings client={client}/>}
  <GoogleAccountLink client={client}/>
  {user.role!=='guest'&&<ProblemReportAccount client={client}/>}
  <PreferenceGroup title={tr('settings.signedIn')} note={tr('settings.signingOutADeviceEnds')}>
   <div className="preference-row"><span className="preference-icon"><UiIcon name="screen" size={18}/></span><div className="preference-label"><strong>{tr('settings.thisDevice')}</strong><small>{state.mode==='live'?tr('settings.nowThisInstallation'):state.mode==='mock'?tr('settings.nowOfflinePracticeWithFictional'):tr('settings.nowPreview')} {tr('settings.thisWindowOnlyTheSign')}</small></div>
    {Array.isArray(devices)&&devices.some(d=>d.current)&&<div className="preference-control"><button type="button" disabled={!!busy} onClick={()=>void signOut(devices.find(d=>d.current)!)}>{tr('settings.signOut')}</button></div>}</div>
   {user.role!=='guest'&&(devices===null?<p className="preference-inline-notice" role="status">{tr('settings.lookingForYourOtherDevices')}</p>
    :devices==='error'?<div className="preference-row"><div className="preference-label"><strong>{tr('settings.otherDevicesCouldNotBe')}</strong></div><div className="preference-control"><button type="button" className="tool" aria-label={tr('settings.lookAgain')} title={tr('settings.lookAgain')} onClick={()=>void load()}><UiIcon name="refresh" size={14}/></button></div></div>
    :!others.length?<div className="preference-row"><div className="preference-label"><small>{tr('settings.noOtherDeviceIsSigned')}</small></div></div>
    :others.map(d=><div className="preference-row" key={d.id}><span className="preference-icon"><UiIcon name={deviceIcon(d.label)} size={18}/></span><div className="preference-label"><strong>{d.label}</strong><small>{trn('settings.lastUsedSignedIn', { ago: ago(d.lastSeenAt), toLocaleDateString: new Date(d.createdAt).toLocaleDateString(dateLocale(),{day:'numeric',month:'short'}) })}</small></div><div className="preference-control"><button type="button" disabled={!!busy} onClick={()=>void signOut(d)}>{busy===d.id?tr('settings.signingOut'):tr('settings.signOut')}</button></div></div>))}
   {notice&&<p role="status" className="preference-inline-notice">{notice}</p>}
   <div className="preference-row"><div className="preference-label"><strong>{tr('settings.signOutEverywhere')}</strong><small>{tr('settings.endsEverySessionOfThis')}</small></div><div className="preference-control"><button type="button" onClick={()=>setConfirm(true)}>{tr('settings.signOutEverywhere2')}</button></div></div>
  </PreferenceGroup>
  {confirm&&<SignOutEverywhere client={client} onClose={()=>setConfirm(false)}/>}
 </section>;
}
function SignOutEverywhere({client,onClose}:{client:SessionClient;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),[busy,setBusy]=useState(false);
 useEffect(()=>{const element=dialog.current;element?.showModal();return()=>element?.close();},[]);
 return <dialog ref={dialog} className="verification-sheet st-sheet st-confirm" aria-labelledby="sign-out-everywhere" onCancel={event=>{event.preventDefault();onClose();}}>
  <h3 id="sign-out-everywhere">{tr('settings.signOutOnEveryDevice')}</h3>
  <p>{tr('settings.everyDeviceThisOneToo')}</p>
  <div className="st-sheet-actions"><button type="button" autoFocus onClick={onClose}>{tr('settings.cancel')}</button><button type="button" className="danger" disabled={busy} onClick={()=>{setBusy(true);void client.logoutAllDevices();}}>{tr('settings.signOutEverywhere')}</button></div>
 </dialog>;
}
