import {ModelProvidersSection} from './CompanyPlaces';
import {companyGroups,firstModels} from './CompanyChat';
import {companyModel} from './company-marks';
import {useCompaniesChanged} from './companies';
import type {ModelOption} from './conversations';
import {CODING_APPS,ProviderMark} from './providers';
import {isLocalProvider,modelProvider,modelProviders} from './provider-list.js';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {PluginsSheet,pluginsLine,useCodingAppPlugins} from './AppsAddons';
import type {CodingApp} from './AppsAddons';
import type {AiTool} from './FirstRunSetup';
import {UiIcon} from './ui-icons';
import {modelDisplayName} from './model-names';
import {primaryReplyModels,savePrimaryReply,type PrimaryAgent,type ReplyModel} from './primary-reply';
import type {SessionClient} from './session';
import { tr } from './i18n';
import {UsageView,USAGE_DAYS} from './UsageView';
import {appState,CodingAppDetails,type AppHealth,type HealthState} from './CodingAppDetails';
import {codingAppOf} from './provider-list.js';

const APPS=CODING_APPS.map(({id,tool,Icon,words})=>({id,tool,name:words.settingsName,get description(){return words.description;},plugins:words.plugins,Icon}));

const companyLabel=(id:string,models:ReplyModel[])=>{const c=companyModel(id,models as ModelOption[]);return c?`${c.name} · ${c.label}`:null;};
const PERIOD={1:'usage.day1',7:'usage.days7',30:'usage.days30',90:'usage.days90'} as const;
type LocalProviderId='ollama'|'lmstudio';
type Props={client:SessionClient;onOpenStore?:(app:CodingApp)=>void;onOpenTerminal?:()=>void;onPermissions?:()=>void};
const clients=new WeakMap<object,number>();let clientCount=0;
/** Settings-only reply engine page. First-run keeps its own shorter onboarding flow.
 * Another sign-in or connection starts the page anew, so no name, state or test result of the earlier one stays. */
export function ReplySettingsPage(props:Props){
 const {client}=props,epoch=useSyncExternalStore(client.subscribe,()=>client.getSnapshot().epoch,()=>client.getSnapshot().epoch);
 if(!clients.has(client))clients.set(client,++clientCount);
 return <ReplySettings key={`${clients.get(client)}:${epoch}`} {...props}/>;
}
function ReplySettings({client,onOpenStore,onOpenTerminal,onPermissions}:Props){
 const [view,setView]=useState<'connections'|'usage'>('connections'),[days,setDays]=useState<(typeof USAGE_DAYS)[number]>(7),[picked,setPicked]=useState<string|null>(null),[health,setHealth]=useState<Record<string,AppHealth>>({}),round=useRef(0),[team,setTeam]=useState<PrimaryAgent[]>([]);
 const [agent,setAgent]=useState<PrimaryAgent|null>(null),[models,setModels]=useState<ReplyModel[]>([]),[tools,setTools]=useState<AiTool[]|null>(null),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[toolBusy,setToolBusy]=useState(false),[notice,setNotice]=useState(''),[refresh,setRefresh]=useState(0),[sheet,setSheet]=useState<CodingApp|null>(null),[localProvider,setLocalProvider]=useState<LocalProviderId>('ollama'),plugins=useCodingAppPlugins(client);
 useCompaniesChanged(()=>setRefresh(n=>n+1));
 useEffect(()=>{let stopped=false;setNotice('');void Promise.all([
  client.request({method:'GET',path:'/api/agents'} as never),client.request({method:'GET',path:'/api/models'} as never),client.request({method:'GET',path:'/api/first-run/tools'} as never),
 ]).then(([a,m,t])=>{if(stopped)return;const ab=a.body as {agents?:PrimaryAgent[]},mb=m.body as {models?:ReplyModel[]},tb=t.body as {tools?:AiTool[]};if(a.status!==200||m.status!==200)throw Error();setAgent(ab.agents?.find(x=>x.isPrimary)??null);setTeam(ab.agents??[]);setModels(primaryReplyModels(mb.models??[]));setTools(t.status===200&&Array.isArray(tb.tools)?tb.tools:[]);setLoaded(true);}).catch(()=>{if(!stopped){setLoaded(true);setNotice(tr('reply.couldNotReadEveryReply'));}});return()=>{stopped=true;};},[client,refresh]);
 const choose=async(chosen:string)=>{if(!agent||busy||chosen===agent.model||!models.some(m=>m.id===chosen))return;setBusy(true);setNotice('');try{setAgent(await savePrimaryReply(client,agent,models,chosen));setNotice(tr('reply.primaryReplyEngineSavedExisting'));}catch{setNotice(tr('reply.couldNotSaveRefreshThe'));}finally{setBusy(false);}};
 const current=agent?.model??'',currentName=companyLabel(current,models)??models.find(m=>m.id===current)?.label??(modelDisplayName(current)||tr('reply.notSelected'));
 const local=models.filter(m=>isLocalProvider(m.provider));
 const localForProvider=local.filter(m=>modelProvider(m.provider)?.id===localProvider);
 const stateFor=(id:string)=>{const tool=tools?.find(t=>'subscription:'+t.id===id);return {tool,ready:!!tool?.signedIn,installed:!!tool?.installed};};
 const localName=modelProvider(localProvider)!.name;
 const readyApps=APPS.filter(a=>stateFor(a.id).ready),missingApps=APPS.filter(a=>!stateFor(a.id).ready);
 const changeTool=async(action:'install'|'uninstall')=>{const verb=action==='install'?tr('reply.installGoogleGeminiConfirm'):tr('reply.removeGoogleGeminiConfirm');if(!window.confirm(verb))return;setToolBusy(true);setNotice('');try{const r=await client.request({method:action==='install'?'POST':'DELETE',path:'/api/first-run/tools/gemini',body:{confirm:true}} as never);if(r.status!==200)throw Error();setNotice(action==='install'?tr('reply.googleGeminiInstalledSignIn'):tr('reply.googleGeminiRemoved'));reread();}catch{setNotice(action==='install'?tr('reply.googleGeminiCouldNotBe'):tr('reply.googleGeminiCouldNotBe2'));}finally{setToolBusy(false);}};
 // A real one-word question (AI-HEALTH-01); its answer wins over the saved sign-in until the page is read again; a late answer of an earlier reading is dropped.
 const test=(id:string)=>{const tool=id.split(':')[1],mine=round.current,put=(state:HealthState)=>{if(mine===round.current)setHealth(h=>({...h,[id]:{state,at:Date.now()}}));};put('testing');void client.request({method:'POST',path:'/api/first-run/tools/check',body:{id:tool}} as never).then(r=>{const st=(r.body as {state?:HealthState}|null)?.state;put(r.status===200&&st?st:'no_answer');}).catch(()=>put('no_answer'));};
 const reread=()=>{round.current++;setHealth({});setRefresh(n=>n+1);};
 // The whole row opens the details, except its own buttons.
 const pick=(id:string)=>(e:{target:EventTarget})=>{if(!(e.target as HTMLElement).closest('button'))setPicked(p=>p===id?null:id);};
 const state=(id:string)=>{const s=appState(stateFor(id).tool,health[id]?.state);return <span className="st-state" data-state={s.tone}><i aria-hidden="true"/>{s.word}</span>;};
 const openLocalProvider=()=>{const bridge=window.dproApp?.openLocalModelProvider;if(bridge)void bridge(localProvider);else onOpenTerminal?.();};
 const shown=APPS.find(a=>a.id===picked);
 return <div className="reply-settings-page" data-details={view==='connections'&&shown?true:undefined}>
  <div className="reply-view-bar"><div className="dk-segmented" role="radiogroup" aria-label={tr('usage.view')}>{(['connections','usage'] as const).map(v=><button key={v} type="button" role="radio" aria-checked={view===v} onClick={()=>setView(v)}><UiIcon name={v==='usage'?'history':'link'} size={13}/>{tr(v==='usage'?'usage.usage':'usage.connections')}</button>)}</div>
   {view==='usage'&&<select aria-label={tr('usage.period')} value={days} onChange={e=>setDays(Number(e.target.value) as typeof days)}>{USAGE_DAYS.map(d=><option key={d} value={d}>{tr(PERIOD[d])}</option>)}</select>}</div>
  {view==='usage'?<UsageView client={client} days={days}/>:<div className="reply-columns"><div className="reply-main">
  <section className="reply-primary" aria-label={tr('reply.primaryReplyEngine')}>
   <div className="reply-primary-copy"><span className="reply-primary-mark"><UiIcon name="sparkle" size={20}/></span><div><h3>{tr('reply.primaryReplyEngine')}</h3><p>{tr('reply.answersYouFirstAndCoordinates')}</p></div></div>
   <div className="reply-primary-choice"><div><strong>{currentName}</strong><small>{agent?.name??tr('reply.mainAgent')} {tr('reply.usesThisByDefault')}</small></div><select aria-label={tr('reply.primaryReplyEngine')} value={current} disabled={!agent||busy||!loaded} onChange={e=>void choose(e.target.value)}>{!models.some(m=>m.id===current)&&<option value={current}>{currentName}</option>}{models.filter(m=>!m.company).map(m=><option key={m.id} value={m.id}>{m.label??m.name??m.id}</option>)}{companyGroups(models as ModelOption[]).filter(g=>g.usable).map(g=><optgroup key={g.id} label={tr('model-providers.groupPaid',{name:g.name})}>{firstModels(g.models,current,8).map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</optgroup>)}</select></div>
   {notice&&<p className="reply-notice" role="status">{notice}</p>}
  </section>

  <section className="reply-section" aria-label={tr('reply.cloudCodingApps')}><div className="reply-section-head"><div><h3>{tr('reply.cloudCodingApps')}</h3><p>{tr('reply.useAnExistingAccountChoose')}</p></div><button className="tool" type="button" aria-label={tr('reply.refreshReplyEngines')} title={tr('reply.refresh')} onClick={reread}><UiIcon name="refresh" size={14}/></button></div>
   <div className="reply-engine-list">{readyApps.map(({id,name,description,plugins:app,Icon})=>{const line=app&&plugins?pluginsLine(plugins,app):'',s=stateFor(id);return <div className="reply-engine" key={id} data-selected={picked===id||undefined} onClick={pick(id)}><span className="reply-engine-icon"><Icon size={20}/></span><div className="reply-engine-copy"><button type="button" className="reply-engine-name" aria-pressed={picked===id} title={tr('usage.details')} onClick={()=>setPicked(p=>p===id?null:id)}>{name}</button><small>{description}{line&&app&&<> · <button className="link-button" type="button" onClick={()=>onOpenStore?onOpenStore(app):setSheet(app)}>{line}</button></>}</small></div><small className="reply-limit">{tr('usage.limitsNotReported')}</small>{state(id)}</div>;})}
   {missingApps.map(({id,name,description,Icon})=>{const s=stateFor(id),gemini=id==='subscription:gemini';return <div className="reply-engine" key={id} data-selected={picked===id||undefined} onClick={pick(id)}><span className="reply-engine-icon"><Icon size={20}/></span><div className="reply-engine-copy"><button type="button" className="reply-engine-name" aria-pressed={picked===id} title={tr('usage.details')} onClick={()=>setPicked(p=>p===id?null:id)}>{name}</button><small>{s.installed?tr('reply.installedSignInToFinish'):description}</small></div>{state(id)}<button type="button" disabled={toolBusy} onClick={gemini&&!s.installed?()=>void changeTool('install'):onOpenTerminal}><UiIcon name={gemini&&!s.installed?'download':'terminal'} size={13}/>{gemini&&!s.installed?tr('reply.install'):s.installed?tr('reply.signIn'):tr('reply.openTerminal')}</button></div>;})}</div>
  </section>

  <ModelProvidersSection client={client}/>

  <section className="reply-section" aria-label={tr('reply.localModels')}><div className="reply-section-head"><div><h3>{tr('reply.localModels')}</h3><p>{tr('reply.privateModelsThatRunOn')}</p></div></div>
   <div className="reply-provider-row"><div className="reply-provider-picker" role="group" aria-label={tr('reply.localModelProvider')}>{modelProviders.filter(p=>p.local).map(p=><button key={p.id} type="button" aria-pressed={localProvider===p.id} onClick={()=>setLocalProvider(p.id as LocalProviderId)}><ProviderMark id={p.id} size={17}/>{p.name}</button>)}</div></div>
   <div className="reply-engine-list">{localForProvider.map(m=>{return <div className="reply-engine" key={m.id}><span className="reply-engine-icon"><ProviderMark id={localProvider} size={20}/></span><div className="reply-engine-copy"><strong>{m.label??m.name??m.id}</strong><small>{localName} {tr('reply.installedOnThisComputer')}</small></div><span className="st-state" data-state="ready"><i aria-hidden="true"/>{tr('reply.ready')}</span></div>;})}
   {loaded&&!localForProvider.length&&<div className="reply-empty"><ProviderMark id={localProvider} size={20}/><span>{tr('reply.no')} {localName} {tr('reply.chatModelsFound')}</span></div>}
   <div className="reply-engine"><span className="reply-engine-icon"><ProviderMark id={localProvider} size={20}/></span><div className="reply-engine-copy"><strong>{tr('reply.manage')} {localName} models</strong><small>{tr('reply.installOrRemoveModelsIn')}</small></div><button type="button" onClick={openLocalProvider}><UiIcon name="open" size={13}/>{tr('reply.open')} {localName}</button></div></div>
  </section>
  </div>
  {shown&&<CodingAppDetails id={shown.id} name={shown.name} tool={stateFor(shown.id).tool} health={health[shown.id]} usedBy={team.filter(a=>a.model&&codingAppOf(a.model)?.id===shown.id).map(a=>a.name)} more={shown.id==='subscription:gemini'&&stateFor(shown.id).tool?.removable&&!toolBusy?[{label:tr('reply.uninstall'),icon:'trash',run:()=>void changeTool('uninstall')}]:[]} onTest={()=>test(shown.id)} onPermissions={onPermissions} onClose={()=>setPicked(null)}/>}</div>}

  {sheet&&plugins&&<PluginsSheet app={sheet} items={plugins} onClose={()=>setSheet(null)}/>}
 </div>;
}
