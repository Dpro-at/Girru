import {useCallback,useEffect,useState} from 'react';
import type {SessionClient} from './session';
import {PreferenceGroup,PreferenceRow} from './Preferences';
import {UiIcon} from './ui-icons';
import {UPDATES_PATH,UPDATES_CHECK_PATH} from './account-settings-contract.js';
import type {UpdateState} from './account-settings-contract.js';
import { tr, trn, dateLocale } from './i18n';
const when=(t:number)=>new Date(t).toLocaleString(dateLocale(),{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
/**
 * Settings › About and updates (owner). Reading never goes online; "Check now"
 * asks the server to look once. Installing stays the `agent-player update`
 * command: it stops Girru, makes a backup and goes back if anything fails.
 */
export function UpdateSettings({client}:{client:SessionClient}){
 const [state,setState]=useState<UpdateState|null|'error'>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const take=(r:{status:number;body:unknown})=>{const b=r.body as UpdateState;return r.status===200&&b&&typeof b==='object'&&'kind'in b?b:'error' as const;};
 const load=useCallback(async()=>{try{setState(take(await client.request({method:'GET',path:UPDATES_PATH} as never)));}catch{setState('error');}},[client]);
 useEffect(()=>{void load();},[load]);
 const check=async()=>{setBusy(true);setNotice('');try{const next=take(await client.request({method:'POST',path:UPDATES_CHECK_PATH} as never));setState(next);
  setNotice(next==='error'?tr('settings.couldNotLookForUpdates'):next.looked?tr('settings.lookedJustNow'):tr('settings.lookedAMomentAgoTry'));}catch{setNotice(tr('settings.couldNotLookForUpdates'));}finally{setBusy(false);}};
 if(state===null)return <PreferenceGroup title={tr('settings.updates')}><PreferenceRow title={tr('settings.lookingAtThisCopy')} icon="refresh"><span/></PreferenceRow></PreferenceGroup>;
 if(state==='error')return <PreferenceGroup title={tr('settings.updates')}><PreferenceRow title={tr('settings.updatesCouldNotBeRead')} icon="refresh"><button type="button" className="tool" aria-label={tr('settings.lookAgain')} title={tr('settings.lookAgain')} onClick={()=>void load()}><UiIcon name="refresh" size={14}/></button></PreferenceRow></PreferenceGroup>;
 if(state.kind==='installed'||!state.follows)return <PreferenceGroup title={tr('settings.updates')}><PreferenceRow title={tr('settings.manualUpdates')} description={state.kind==='installed'?tr('settings.automaticUpdatesAreNotAvailable'):tr('settings.thisCopyFollowsNoBranch')} icon="refresh"><span className="preference-status">{trn('settings.version2', { version: state.version })}</span></PreferenceRow></PreferenceGroup>;
 const waiting=(state.behind??0)>0;
 return <PreferenceGroup title={tr('settings.updates')} note={tr('settings.theCheckOnlyReadsWhat', { value: String(state.command??'agent-player update') })}>
  <div className="preference-row"><span className="preference-icon" data-on={waiting?'true':undefined}><UiIcon name={waiting?'download':'check'} size={18}/></span>
   <div className="preference-label"><strong>{state.behind===null?tr('settings.couldNotCompareWithThe'):waiting?tr('settings.updateWaiting', { behind: String(state.behind), value: String(state.behind===1?'':'s') }):tr('settings.upToDate')}</strong><small title={tr('settings.branchFollows', { branch: String(state.branch??tr('settings.noBranchName')), follows: String(state.follows) })}>{trn('settings.version2', { version: state.version })}{state.lookedAt?tr('settings.lastLooked', { when: String(when(state.lookedAt)) }):tr('settings.neverLookedOnline')}{state.ahead?tr('settings.localChangeNotInThe', { ahead: String(state.ahead), value: String(state.ahead===1?'':'s') }):''}</small></div>
   <div className="preference-control"><button type="button" disabled={busy} onClick={()=>void check()}><UiIcon name="refresh" size={14}/>{busy?tr('settings.looking'):tr('settings.checkNow')}</button></div>
  </div>
  {waiting&&<div className="preference-row"><div className="preference-label"><strong>{tr('settings.install')}</strong><small>{tr('settings.runThisInATerminal')}</small></div><div className="preference-control"><code className="st-command">{state.command??'agent-player update'} --stop</code></div></div>}
  {notice&&<p role="status" className="preference-inline-notice">{notice}</p>}
 </PreferenceGroup>;
}
