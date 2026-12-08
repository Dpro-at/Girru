import {PreferenceGroup,PreferenceRow} from './Preferences';
import {UiIcon} from './ui-icons';
import {useEffect,useState} from 'react';
import type {SessionClient} from './session';
import {ClaudeCodeIcon,CodexIcon,GeminiIcon} from './brand-icons';
import {PluginsSheet,pluginsLine,useCodingAppPlugins} from './AppsAddons';
import type {CodingApp} from './AppsAddons';
import {useSetupTerminal} from './FirstRunSetup';
import type {AiTool} from './FirstRunSetup';
import { tr } from './i18n';

type HealthState='ok'|'not_installed'|'not_signed_in'|'plan_blocked'|'no_answer';
/** What a real test answered (AI-HEALTH-01). */
const HEALTH_LABEL:Record<HealthState|'testing',string>={testing:'reply.healthTesting',ok:'reply.healthConnected',not_installed:'reply.notOnThisComputer',not_signed_in:'reply.notSignedIn',plan_blocked:'reply.healthPlanDoesNotAllowIt',no_answer:'reply.healthNoAnswer'};
const APPS=[{id:'subscription:claude',name:'Claude Code',plugins:'claude-code' as CodingApp,Icon:ClaudeCodeIcon,get signIn(){return tr('reply.runClaudeInYourTerminal');}},{id:'subscription:codex',name:'Codex',plugins:'codex' as CodingApp,Icon:CodexIcon,get signIn(){return tr('reply.runCodexLoginInYourTerminal');}},{id:'subscription:gemini',name:'Antigravity',plugins:null,Icon:GeminiIcon,get signIn(){return tr('reply.antigravityRunAgyInYourTerminal');}}] as const;
/**
 * Each coding app: installed here? signed in? (the same check as first-run setup, /api/first-run/tools).
 * Install and Sign in type a fixed command into Girru's terminal on this page; the row turns ready by itself.
 * Each coding app's plugins open in a sheet (board AP1).
 */
export function ReplyAppsSettings({client,onOpenChat,onOpenStore}:{client:SessionClient;onOpenChat?:()=>void;onOpenStore?:(app:CodingApp)=>void}){
 const [apps,setApps]=useState<string[]|null>(null),[error,setError]=useState(false),[refresh,setRefresh]=useState(0),[sheet,setSheet]=useState<CodingApp|null>(null),plugins=useCodingAppPlugins(client);
 const [tools,setTools]=useState<AiTool[]|null>(null),terminal=useSetupTerminal(client);
 // AI-HEALTH-01: the result of a real "reply yes" test per app; it wins over the saved-login guess.
 const [health,setHealth]=useState<Record<string,HealthState|'testing'>>({});
 const test=(appId:string)=>{setHealth(h=>({...h,[appId]:'testing'}));void client.request({method:'POST',path:'/api/first-run/tools/check',body:{id:appId}} as never)
  .then(r=>{const st=(r.body as {state?:HealthState}).state;setHealth(h=>({...h,[appId]:r.status===200&&st?st:'no_answer'}));if(st==='ok'||st==='not_signed_in')void readTools();}).catch(()=>setHealth(h=>({...h,[appId]:'no_answer'})));};
 const readTools=()=>client.request({method:'GET',path:'/api/first-run/tools'} as never).then(r=>{if(r.status===200&&Array.isArray((r.body as {tools?:unknown}).tools))setTools((r.body as {tools:AiTool[]}).tools);}).catch(()=>{});
 useEffect(()=>{void readTools();},[client,refresh]);
 // While the terminal is open, look again every few seconds: a row turns ready by itself after install or sign-in.
 useEffect(()=>{if(!terminal.open)return;const t=setInterval(()=>{void readTools();},3000);return()=>clearInterval(t);},[terminal.open]);
 useEffect(()=>{let stopped=false;setError(false);void client.request({method:'GET',path:'/api/models'} as never).then(r=>{if(stopped)return;const b=r.body as {models?:{id:string;provider:string}[]};if(r.status!==200||!Array.isArray(b.models)){setError(true);return;}setApps(b.models.filter(x=>x.provider==='subscription').map(x=>x.id));}).catch(()=>{if(!stopped)setError(true);});return()=>{stopped=true;};},[client,refresh]);
 return <PreferenceGroup title={tr('reply.codingAppsThatCanAnswer')} note={tr('reply.readyMeansTheAppIs')}>{APPS.map(({id,name,plugins:app,Icon,signIn})=>{
   const tool=tools?.find(t=>'subscription:'+t.id===id),line=app&&plugins?pluginsLine(plugins,app):'';
   const ready=tool?tool.installed:!!apps?.includes(id),checking=!tool&&apps===null&&!error;
   const tested=tool?health[tool.id]:undefined;
   const state=tested==='testing'?'checking':tested==='ok'?'ready':tested&&tested!=='not_installed'?'error':tool?(tool.signedIn?'ready':tool.installed?'checking':'off'):error?'error':checking?'checking':ready?'ready':'off';
   const label=tested?tr(HEALTH_LABEL[tested]):tool?(tool.signedIn?tr('reply.ready'):tool.installed?tr('reply.notSignedIn'):tr('reply.notOnThisComputer')):error?tr('reply.couldNotCheck'):checking?tr('reply.checking'):ready?tr('reply.ready'):tr('reply.notOnThisComputer');
   const note=tool?(tool.signedIn?tr('reply.installedSignedIn'):tool.installed?tr('reply.installedSignInToUseIt'):tool.needs==='node'?tr('reply.notInstalledNeedsNode'):tool.install?tr('reply.notInstalled'):signIn):ready?tr('reply.signsInFromYourTerminal'):signIn;
   const testButton=tool?.installed?<button type="button" className="tool" title={tr('reply.testConnectionAskTheApp')} aria-label={tr('reply.test', { name: String(name) })} disabled={tested==='testing'} onClick={()=>test(tool.id)}><UiIcon name="refresh" size={14}/></button>:null;
   const action=(tested==='not_signed_in'||tool&&!tool.signedIn)&&tool?(tool.installed?<button type="button" onClick={()=>terminal.type(name,tool.signIn)}>{tr('reply.signIn')}</button>:tool.install?<button type="button" onClick={()=>terminal.type(name,tool.install!)}><UiIcon name="download" size={13}/>{tr('reply.install')}</button>:null):null;
   return <div className="preference-row" key={id}><span className="preference-icon"><Icon size={18}/></span><div className="preference-label"><strong>{name}</strong><small>{note}{line&&app&&<> · <button type="button" className="link-button" onClick={()=>onOpenStore?onOpenStore(app):setSheet(app)}>{line}</button></>}</small></div>{testButton}{action}<span className="preference-status st-state" data-state={state}><i aria-hidden="true"/>{label}</span></div>;})}
  {terminal.pane()}
  <PreferenceRow title={tr('reply.replySource')} description={tr('reply.chooseTheAppUsedFor')} icon="message"><button type="button" className="tool" title={tr('reply.refreshCodingAppAvailability')} aria-label={tr('reply.refreshCodingAppAvailability')} onClick={()=>{setApps(null);setTools(null);setRefresh(n=>n+1);}}><UiIcon name="refresh" size={14}/></button>{onOpenChat&&<button type="button" onClick={onOpenChat}>{tr('reply.openChat')}</button>}</PreferenceRow>
  {sheet&&plugins&&<PluginsSheet app={sheet} items={plugins} onClose={()=>setSheet(null)}/>}</PreferenceGroup>;
}
