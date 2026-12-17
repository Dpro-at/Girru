import {useCallback,useEffect,useState} from 'react';
import type {ReactNode} from 'react';
import {Sheet} from './desktop-ui';
import {UiIcon} from './ui-icons';
import {PreferenceGroup} from './Preferences';
import {tr, dateLocale } from './i18n';
import type {SessionClient} from './session';
import {CodeStep,ImportSheet,req,useTouchId,vaultBridge} from './VaultSection';
import type {VaultStatus} from './VaultSection';

/** Settings › Vault (VAULT-01 board V7): the rare options. The Vault itself is its own section. */
export function SettingsVault({client,onOpenVault}:{client:SessionClient;onOpenVault?:()=>void}){
 const [status,setStatus]=useState<VaultStatus|null>(null);
 const [sheet,setSheet]=useState<ReactNode>(null);
 const [notice,setNotice]=useState('');
 const touch=useTouchId();
 const close=()=>setSheet(null);
 const load=useCallback(async()=>{const r=await req(client,'GET','/api/vault');if(r.status===200)setStatus(r.body as unknown as VaultStatus);},[client]);
 useEffect(()=>{void load();},[load]);
 const set=async(body:Record<string,unknown>)=>{const r=await req(client,'PUT','/api/vault/settings',body);if(r.status===200)setStatus(s=>s?{...s,...(r.body as Partial<VaultStatus>)}:s);else setNotice(String(r.body.error??''));};
 const touchId=async(on:boolean)=>{
  const r=await req(client,'POST','/api/vault/touch-id',{on});if(r.status!==200){setNotice(String(r.body.error??''));return;}
  if(on&&typeof r.body.quickKey==='string')await vaultBridge()?.saveQuickKey(r.body.quickKey);else await vaultBridge()?.forgetQuickKey();
  await touch.reload();await load();
 };
 if(!status)return <p className="fine-print" role="status">{tr('vault.opening')}</p>;
 if(!status.exists||!status.unlocked)return <section className="settings-vault">
  <div className="dk-empty"><UiIcon name="lock" size={24}/><p>{!status.exists?tr('vault.sNoVault'):tr('vault.sLocked')}</p>{onOpenVault&&<button type="button" className="primary" onClick={onOpenVault}>{tr('vault.sOpen')}</button>}</div>
 </section>;
 return <section className="settings-vault">
  <PreferenceGroup title={tr('vault.sLocking')}>
   <div className="preference-row"><div className="preference-label"><strong>{tr('vault.sLockAfter')}</strong><small>{tr('vault.sLockAfterWords')}</small></div><div className="preference-control">
    <select value={status.lockMinutes} onChange={e=>void set({lockMinutes:Number(e.target.value)})} aria-label={tr('vault.sLockAfter')}>{[1,5,15,60,0].map(m=><option key={m} value={m}>{m===0?tr('vault.sWhenQuit'):m===60?tr('vault.sHour'):tr('vault.sMinutes',{count:m})}</option>)}</select></div></div>
   <div className="preference-row"><div className="preference-label"><strong>{tr('vault.sSleep')}</strong><small>{tr('vault.sSleepWords')}</small></div><div className="preference-control"><label className="dk-switch"><input type="checkbox" role="switch" checked={status.lockOnSleep} onChange={e=>void set({lockOnSleep:e.target.checked})} aria-label={tr('vault.sSleep')}/></label></div></div>
   <div className="preference-row"><div className="preference-label"><strong>{tr('vault.sTouch')}</strong><small>{touch.available?tr('vault.sTouchWords'):tr('vault.sNoTouch')}</small></div><div className="preference-control"><label className="dk-switch"><input type="checkbox" role="switch" disabled={!touch.available} checked={status.touchId&&touch.saved} onChange={e=>void touchId(e.target.checked)} aria-label={tr('vault.sTouch')}/></label></div></div>
  </PreferenceGroup>
  <PreferenceGroup title={tr('vault.sWayIn')}>
   <div className="preference-row"><div className="preference-label"><strong>{tr('vault.passphrase')}</strong></div><div className="preference-control"><button type="button" onClick={()=>setSheet(<PassSheet client={client} onClose={close} onDone={()=>{close();setNotice(tr('vault.sPassChanged'));void load();}}/>)}>{tr('vault.sChange')}</button></div></div>
   <div className="preference-row"><div className="preference-label"><strong>{tr('vault.recoveryCode')}</strong><small>{status.recoveryCreatedAt?tr('vault.sMadeOn',{day:new Date(status.recoveryCreatedAt).toLocaleDateString(dateLocale(),{day:'numeric',month:'short',year:'numeric'})}):''}</small></div><div className="preference-control"><button type="button" onClick={()=>setSheet(<NewCodeSheet client={client} onClose={()=>{close();void load();}}/>)}>{tr('vault.sNewCode')}</button></div></div>
  </PreferenceGroup>
  <PreferenceGroup title={tr('vault.sKeys')}>
   <div className="preference-row"><div className="preference-label"><strong>{tr('vault.bringTitle')}</strong><small>{tr('vault.sBringWords')}</small></div><div className="preference-control"><button type="button" onClick={()=>setSheet(<ImportSheet client={client} onClose={close} onDone={close}/>)}>{tr('vault.sBring')}</button></div></div>
  </PreferenceGroup>
  <PreferenceGroup title={tr('vault.sDanger')}>
   <div className="preference-row"><div className="preference-label"><strong>{tr('vault.sDelete')}</strong><small>{tr('vault.sDeleteWords')}</small></div><div className="preference-control"><button type="button" className="danger" onClick={()=>setSheet(<DeleteSheet client={client} onClose={close} onDone={()=>{close();void load();}}/>)}>{tr('vault.sDeleteBtn')}</button></div></div>
  </PreferenceGroup>
  {notice&&<p className="preference-inline-notice" role="status">{notice}</p>}
  {sheet}
 </section>;
}

function PassSheet({client,onClose,onDone}:{client:SessionClient;onClose:()=>void;onDone:()=>void}){
 const [old,setOld]=useState(''),[a,setA]=useState(''),[b,setB]=useState(''),[error,setError]=useState('');
 const go=async()=>{if(a!==b){setError(tr('vault.notSame'));return;}const r=await req(client,'POST','/api/vault/passphrase',{old,new:a});if(r.status!==200){setError(String(r.body.error??''));return;}onDone();};
 return <Sheet title={tr('vault.sChangeTitle')} onClose={onClose}><form className="vault-form" onSubmit={e=>{e.preventDefault();void go();}}>
  <label className="dk-field"><span>{tr('vault.sOld')}</span><input type="password" autoFocus autoComplete="current-password" value={old} onChange={e=>setOld(e.target.value)}/></label>
  <label className="dk-field"><span>{tr('vault.newPass')}</span><input type="password" autoComplete="new-password" value={a} onChange={e=>setA(e.target.value)}/></label>
  <label className="dk-field"><span>{tr('vault.passAgain')}</span><input type="password" autoComplete="new-password" value={b} onChange={e=>setB(e.target.value)}/></label>
  {error&&<p className="dk-inline-notice" role="alert">{error}</p>}
  <div className="actions"><button type="button" onClick={onClose}>{tr('vault.cancel')}</button><button type="submit" className="primary" disabled={!old||!a}>{tr('vault.save')}</button></div>
 </form></Sheet>;
}

function NewCodeSheet({client,onClose}:{client:SessionClient;onClose:()=>void}){
 const [code,setCode]=useState(''),[error,setError]=useState('');
 const make=async()=>{const r=await req(client,'POST','/api/vault/recovery-code');if(r.status!==200){setError(String(r.body.error??''));return;}setCode(String(r.body.code??''));};
 return <Sheet title={tr('vault.recoveryCode')} onClose={code?()=>undefined:onClose} actions={code?undefined:<><button type="button" onClick={onClose}>{tr('vault.cancel')}</button><button type="button" className="primary" onClick={()=>void make()}>{tr('vault.sMakeNew')}</button></>}>
  {code?<CodeStep code={code} onDone={()=>{setCode('');onClose();}}/>:<p>{tr('vault.sNewCodeWords')}</p>}
  {error&&<p className="dk-inline-notice" role="alert">{error}</p>}
 </Sheet>;
}

function DeleteSheet({client,onClose,onDone}:{client:SessionClient;onClose:()=>void;onDone:()=>void}){
 const [word,setWord]=useState(''),[error,setError]=useState('');
 const go=async()=>{const r=await req(client,'POST','/api/vault/delete',{confirmation:word});if(r.status!==200){setError(String(r.body.error??''));return;}await vaultBridge()?.forgetQuickKey();onDone();};
 return <Sheet title={tr('vault.sDelete')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('vault.cancel')}</button><button type="button" className="danger" disabled={word!=='DELETE'} onClick={()=>void go()}>{tr('vault.sDeleteBtn2')}</button></>}>
  <p>{tr('vault.sDeleteSure')}</p>
  <input value={word} onChange={e=>setWord(e.target.value)} aria-label={tr('vault.sTypeDelete')} autoComplete="off"/>
  {error&&<p className="dk-inline-notice" role="alert">{error}</p>}
 </Sheet>;
}

