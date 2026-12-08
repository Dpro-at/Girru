import {DocumentEditor} from './DocumentEditor';
import {UiIcon,type UiIconName} from './ui-icons';
import {ServiceLogo,serviceMark} from './ServiceLogo';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { SessionClient } from './session';
import type { ChannelEntry } from './agent-connect-contract.js';
import { AGENT_CONNECT_PATH } from './agent-connect-contract.js';
import { tr } from './i18n';

// Channels with no bundled brand mark get a plain glyph from the app's own icon set, never a letter.
const CHANNEL_GLYPHS:Readonly<Record<string,UiIconName>>={a2a:'users',api_server:'server',email:'inbox',sms:'phone',webhook:'link',msgraph_webhook:'link',relay:'wifi',irc:'terminal'};
export function channelGlyph(id:string):UiIconName{return Object.prototype.hasOwnProperty.call(CHANNEL_GLYPHS,id)?CHANNEL_GLYPHS[id]:'message';}
/** A channel's brand mark, or its glyph. */
export function ChannelMark({id,size}:{id:string;size:number}){return serviceMark(id)?<ServiceLogo id={id} size={size}/>:<UiIcon name={channelGlyph(id)} size={size}/>;}

export function ChannelCatalogSelect({ channels, selected, busy, onSelect }: { channels: readonly ChannelEntry[]; selected: string; busy: boolean; onSelect: (id: string) => void }) {
  return <label className="field"><span>Integration ({channels.length})</span><select aria-label={tr('agent-connect-settings.agentConnectIntegration')} value={selected} disabled={busy} onChange={e => onSelect(e.target.value)}><option value="">{tr('agent-connect-settings.chooseAnIntegration')}</option>{channels.map(c => <option key={c.id} value={c.id}>{c.label}{c.configured ? tr('agent-connect-settings.configured') : ''}</option>)}</select></label>;
}

export function AgentConnectSettings({ client,onOpenStore }: { client: SessionClient;onOpenStore?:()=>void }) {
  const owner = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot).user?.role === 'owner';
  const [app,setApp]=useState<{installed:boolean;ready:boolean}|null>(null);
  const [channels, setChannels] = useState<ChannelEntry[]>([]), [selected, select] = useState('');
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [configurable, setConfigurable] = useState(false), [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  const [users, setUsers] = useState(''), [conversations, setConversations] = useState('');
  const [environment, setEnvironment] = useState<Record<string, string>>({}), [extraEnv, setExtraEnv] = useState(''), [settings, setSettings] = useState('');
  const [query,setQuery]=useState('');
  const [editor,setEditor]=useState<'environment'|'settings'|null>(null);
  const current = channels.find(c => c.id === selected);
  useEffect(() => {
    if (!owner) return; let disposed = false;
    void client.request({ method: 'GET', path: `${AGENT_CONNECT_PATH}/catalog` } as never).then(r => {
      if (disposed) return; const body = r.body as { channels?: ChannelEntry[]; configurable?: boolean;app?:{installed:boolean;ready:boolean} };
      if (r.status !== 200 || !Array.isArray(body?.channels)) { setPhase('error'); return; }
      setApp(body.app??null);setChannels(body.channels); setConfigurable(body.configurable === true); setPhase('ready');
    }).catch(() => { if (!disposed) setPhase('error'); });
    return () => { disposed = true; };
  }, [client, owner]);
  useEffect(() => {
    setUsers(current?.allowedUsers.join(', ') ?? ''); setConversations(current?.allowedChannels.join(', ') ?? '');
    setEnvironment({}); setExtraEnv(''); setSettings(''); setNotice('');setEditor(null);
  }, [selected]);
  async function save() {
    if (!current || busy) return;
    let body: Record<string, unknown>;
    try {
      const additional = extraEnv.trim() ? JSON.parse(extraEnv) : {};
      if (!additional || typeof additional !== 'object' || Array.isArray(additional)) throw Error();
      body = { allowedUsers: users.split(',').map(x => x.trim()).filter(Boolean), allowedChannels: conversations.split(',').map(x => x.trim()).filter(Boolean),
        environment: { ...additional, ...Object.fromEntries(Object.entries(environment).filter(([,v]) => v !== '')) },
        ...(settings.trim() ? { settings: JSON.parse(settings) } : {}) };
    } catch { setNotice(tr('agent-connect-settings.checkTheJsonFieldsUse')); return; }
    setBusy(true); setNotice('');
    try {
      const r = await client.request({ method: 'PUT', path: `${AGENT_CONNECT_PATH}/${current.id}/config`, body } as never);
      const result = r.body as { saved?: boolean; channel?: Partial<ChannelEntry> };
      if (r.status !== 200 || !result?.saved || !result.channel) { setNotice(tr('agent-connect-settings.notSavedCheckRequiredCredentials')); return; }
      setChannels(items => items.map(c => c.id === current.id ? { ...c, ...result.channel } : c));
      setEnvironment({}); setExtraEnv(''); setSettings(''); setNotice(tr('agent-connect-settings.configurationSavedNoProviderConnection'));
    } catch { setNotice(tr('agent-connect-settings.saveCouldNotBeConfirmed')); }
    finally { setBusy(false); }
  }
  async function activate(channel: ChannelEntry) {
    if (busy) return;
    setBusy(true); setNotice('');
    try {
      const r = await client.request({ method: 'PUT', path: `${AGENT_CONNECT_PATH}/${channel.id}/activation`, body: { enabled: !channel.enabled } } as never);
      const result = r.body as { saved?: boolean; channel?: Partial<ChannelEntry> };
      if (r.status !== 200 || !result.saved || !result.channel) { setNotice(tr('agent-connect-settings.activationCouldNotBeSaved')); return; }
      setChannels(items => items.map(c => c.id === channel.id ? { ...c, ...result.channel } : c));
      setNotice(result.channel.enabled ? tr('agent-connect-settings.channelEnabledConnectionStatusWill') : tr('agent-connect-settings.channelDisabledOtherChannelsStay'));
    } catch { setNotice(tr('agent-connect-settings.activationCouldNotBeConfirmed')); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    if (!owner) return;
    let disposed = false;
    const timer = setInterval(() => {
      void client.request({ method: 'GET', path: `${AGENT_CONNECT_PATH}/catalog` } as never).then(r => {
        const body = r.body as { channels?: ChannelEntry[];configurable?:boolean;app?:{installed:boolean;ready:boolean} };
        if (!disposed && r.status === 200 && Array.isArray(body?.channels)){setChannels(body.channels);setApp(body.app??null);setConfigurable(body.configurable===true);}
      }).catch(() => {});
    }, 5000);
    return () => { disposed = true; clearInterval(timer); };
  }, [client, owner]);
  if (!owner) return null;
  if(phase==='ready'&&app&&!app.ready)return <section aria-label={tr('agent-connect-settings.channels')} className="channels-settings apps-channels"><div className="channel-no-selection"><UiIcon name="message" size={28}/><h3>{app.installed?tr('agent-connect-settings.restartGirruToFinish'):tr('agent-connect-settings.addAgentConnect')}</h3><p>{app.installed?tr('agent-connect-settings.yourChannelSettingsAreKept'):tr('agent-connect-settings.yourMessagingChannelsComeFrom')}</p>{onOpenStore&&<button className="primary" onClick={onOpenStore}>{app.installed?tr('agent-connect-settings.openInStore'):tr('agent-connect-settings.getAgentConnect')}</button>}</div></section>;
  const line = (c: ChannelEntry) => !c.configured ? tr('agent-connect-settings.notSetUp') : c.state === 'restart_required' ? tr('agent-connect-settings.restartGirruToFinish') : c.enabled ? tr('agent-connect-settings.stateOn') : tr('agent-connect-settings.offSetUp');
  // The live connection, only while a channel is on (the old header showed it too).
  const liveWords: Record<string, string> = { connected: tr('agent-connect-settings.liveConnected'), connecting: tr('agent-connect-settings.liveConnecting'), reconnecting: tr('agent-connect-settings.liveReconnecting'), error: tr('agent-connect-settings.liveConnectionError'), disconnected: tr('agent-connect-settings.liveDisconnected') };
  const liveState = (c: ChannelEntry) => c.enabled && liveWords[c.state as string] ? ` · ${liveWords[c.state as string]}` : '';
  const dotState = (c: ChannelEntry) => c.enabled ? 'ready' : c.configured ? 'warn' : 'off';
  const keyDone = !!current && (current.hasSecrets || !current.requiredEnv.length), whoDone = !!current && (current.allowedUsers.length > 0 || current.allowedChannels.length > 0);
  return <section aria-label={tr('agent-connect-settings.channels')} className="channels-settings apps-channels"><div className="channel-workspace"><div className="channel-service-list"><p className="apps-help">{tr('agent-connect-settings.whereYourAgentsCanBe')}</p><label className="channel-service-search"><UiIcon name="search" size={14}/><input type="search" aria-label={tr('agent-connect-settings.findMessagingService')} placeholder={tr('agent-connect-settings.findAService')} value={query} onChange={e=>setQuery(e.target.value)}/></label>{phase==='loading'?<p role="status">{tr('agent-connect-settings.readingServices')}</p>:phase==='error'?<p role="alert">{tr('agent-connect-settings.servicesCouldNotBeLoaded')}</p>:<div role="listbox" aria-label={tr('agent-connect-settings.messagingServices')}>{channels.filter(c=>c.label.toLowerCase().includes(query.toLowerCase())).map(c=><button type="button" role="option" aria-selected={selected===c.id} disabled={busy} key={c.id} onClick={()=>select(c.id)}><span className="channel-tile" aria-hidden="true"><ChannelMark id={c.id} size={17}/></span><span><strong>{c.label}</strong><small>{c.runtime==='node'?tr('agent-connect-settings.readyInAgentConnect'):tr('agent-connect-settings.needsPython')}</small></span><span className="st-state" data-state={dotState(c)}><i aria-hidden="true"/>{line(c)}</span></button>)}</div>}</div><div className="channel-detail-pane"><div className="channel-select-fallback"><ChannelCatalogSelect channels={channels} selected={selected} busy={busy} onSelect={select}/></div>
 {notice&&<p role="status" className="preference-notice">{notice}</p>}{!configurable&&phase==='ready'&&<p role="status">{tr('agent-connect-settings.channelsCanOnlyBeSet')}</p>}
 {current?<form className="channel-configuration" aria-label={tr('agent-connect-settings.channelConfiguration', { label: String(current.label) })} onSubmit={e=>{e.preventDefault();void save();}}><header className="channel-service-head"><span className="channel-tile" aria-hidden="true"><ChannelMark id={current.id} size={22}/></span><div><h3>{current.label}</h3><p>{line(current)}{liveState(current)}{current.configured?'':tr('agent-connect-settings.setUpOf3', { length: String([keyDone,whoDone].filter(Boolean).length) })}</p></div><button type="button" className={current.enabled?undefined:'primary'} title={current.enabled?tr('agent-connect-settings.turnOffLabel', { label: String(current.label) }):tr('agent-connect-settings.turnOnLabel', { label: String(current.label) })} aria-label={current.enabled?tr('agent-connect-settings.disableLabel', { label: String(current.label) }):tr('agent-connect-settings.enableLabel', { label: String(current.label) })} disabled={busy||!configurable||(!current.configured&&!current.enabled)} onClick={()=>void activate(current)}><UiIcon name="power" size={15}/>{current.enabled?tr('agent-connect-settings.turnOff'):tr('agent-connect-settings.turnOn')}</button></header>
 <ol className="channel-steps">
  <li data-done={keyDone||undefined}><p className="channel-step-title"><span>{keyDone?'✓':1}</span>{current.requiredEnv.length>1?tr('agent-connect-settings.keys'):tr('agent-connect-settings.key')}</p>{current.requiredEnv.length?current.requiredEnv.map(key=><label className="channel-field" key={key}><span>{key}</span><input type="password" autoComplete="off" aria-label={key} maxLength={16384} value={environment[key]??''} placeholder={current.hasSecrets?tr('agent-connect-settings.savedLockedPasteANew'):tr('agent-connect-settings.pasteTheKeyFromThe')} onChange={e=>setEnvironment(values=>({...values,[key]:e.target.value}))}/></label>):<p className="fine-print">{tr('agent-connect-settings.thisServiceNeedsNoKey')}</p>}<small className="fine-print">{tr('agent-connect-settings.savedKeysStayHiddenSaving')}</small></li>
  <li data-done={whoDone||undefined}><p className="channel-step-title"><span>{whoDone?'✓':2}</span>{tr('agent-connect-settings.whoMayWrite')}</p><label className="channel-field"><span>People (their ids)</span><input aria-label={tr('agent-connect-settings.trustedSenderIds')} value={users} maxLength={20000} onChange={e=>setUsers(e.target.value)}/></label><label className="channel-field"><span>{tr('agent-connect-settings.chatsOrGroupsTheirIds')}</span><input aria-label={tr('agent-connect-settings.permittedConversationIds')} value={conversations} maxLength={20000} onChange={e=>setConversations(e.target.value)}/><small>{tr('agent-connect-settings.separateIdsWithCommasOnly')}</small></label></li>
  <li data-done={current.enabled||undefined}><p className="channel-step-title"><span>{current.enabled?'✓':3}</span>{tr('agent-connect-settings.automaticReplies')}</p><p className="fine-print">{current.enabled?tr('agent-connect-settings.onTheMainAgentAnswers'):tr('agent-connect-settings.offTurnOnToLet')}</p></li>
 </ol>
 <details className="preference-help channel-advanced"><summary>{tr('agent-connect-settings.advancedExtraProviderSettingsJson')}</summary><div className="channel-document-row"><div><strong>{tr('agent-connect-settings.extraProviderVariables')}</strong><small>{extraEnv.trim()?tr('agent-connect-settings.draftEntered'):tr('agent-connect-settings.savedValuesStayHidden')}</small></div><button type="button" disabled={busy} onClick={()=>setEditor('environment')}><UiIcon name="pencil" size={14}/>{tr('agent-connect-settings.edit')}</button></div>{current.runtime==='python'&&<div className="channel-document-row"><div><strong>{tr('agent-connect-settings.providerSettings')}</strong><small>{settings.trim()?tr('agent-connect-settings.draftEntered'):tr('agent-connect-settings.jsonObject')}</small></div><button type="button" disabled={busy} onClick={()=>setEditor('settings')}><UiIcon name="pencil" size={14}/>{tr('agent-connect-settings.edit')}</button></div>}<p>{current.prerequisites}</p><p>{tr('agent-connect-settings.providerSetupGuideAgentConnect')}</p><p>{tr('agent-connect-settings.runtimeExecutablesProgramPathsAnd')}</p></details>
 <footer className="channel-savebar"><span>{tr('agent-connect-settings.newChannelsStartWithAutomatic')}</span><button type="submit" disabled={busy||!configurable}><UiIcon name="check" size={14}/>{busy?tr('agent-connect-settings.saving'):tr('agent-connect-settings.save')}</button></footer></form>:<div className="channel-no-selection"><UiIcon name="message" size={28}/><h3>{tr('agent-connect-settings.selectAMessagingService')}</h3><p>{tr('agent-connect-settings.chooseAServiceToSet')}</p></div>}
 </div></div>{editor&&<DocumentEditor title={editor==='environment'?tr('agent-connect-settings.extraProviderVariables'):tr('agent-connect-settings.providerSettings')} files={[{id:editor,name:editor==='environment'?'variables.json':'settings.json',content:editor==='environment'?extraEnv:settings}]} maxLength={32768} onChange={(_,text)=>editor==='environment'?setExtraEnv(text):setSettings(text)} onClose={()=>setEditor(null)}/>}</section>;
}
