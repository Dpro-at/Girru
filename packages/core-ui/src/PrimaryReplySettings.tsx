import {modelProvider} from './provider-list.js';
import {useEffect,useState} from 'react';
import {modelDisplayName} from './model-names';
import type {SessionClient} from './session';
import {PreferenceGroup,PreferenceRow} from './Preferences';
import {UiIcon} from './ui-icons';
import {primaryReplyModels,savePrimaryReply,type PrimaryAgent as Agent,type ReplyModel as Model} from './primary-reply';
import { tr } from './i18n';
/** Settings › Replies (ST5): who answers for the main agent (saves as you choose) and the models on this computer. */
export function PrimaryReplySettings({client,onAgents}:{client:SessionClient;onAgents?:()=>void}){
 const [agent,setAgent]=useState<Agent|null>(null),[models,setModels]=useState<Model[]>([]),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[refresh,setRefresh]=useState(0);
 useEffect(()=>{let stopped=false;setNotice('');void Promise.all([client.request({method:'GET',path:'/api/agents'} as never),client.request({method:'GET',path:'/api/models'} as never)]).then(([a,m])=>{
  if(stopped)return;const body=a.body as {agents?:Agent[]},catalog=m.body as {models?:Model[]};if(a.status!==200||m.status!==200)throw Error();
  setAgent(body.agents?.find(x=>x.isPrimary)??null);setModels(primaryReplyModels(catalog.models??[]));setLoaded(true);
 }).catch(()=>{if(!stopped)setNotice(tr('reply.couldNotLoadTheMain'));});return()=>{stopped=true;};},[client,refresh]);
 const choose=async(chosen:string)=>{if(!agent||busy||chosen===agent.model||!models.some(m=>m.id===chosen))return;setBusy(true);setNotice('');try{
  setAgent(await savePrimaryReply(client,agent,models,chosen));setNotice(tr('reply.savedChatsThatChoseTheir'));
 }catch{setNotice(tr('reply.couldNotSaveLookAgain'));}finally{setBusy(false);}};
 const local=models.filter(m=>modelProvider(m.provider)?.id==='ollama');
 const current=agent?.model??'';
 return <><PreferenceGroup title={tr('reply.mainAgent')} note={tr('reply.toolAccessFollowsThisAgent')}><PreferenceRow title={tr('reply.answersWith', { value: String(agent?.name??'Main agent') })} description={tr('reply.eachAgentCanChooseIts')} icon="cpu"><select aria-label={tr('reply.mainAgentAnswersWith')} value={current} disabled={!agent||busy} onChange={e=>void choose(e.target.value)}>{!models.some(m=>m.id===current)&&<option value={current}>{modelDisplayName(current)||tr('reply.noMainAgent')}</option>}{models.map(m=><option key={m.id} value={m.id}>{m.label??m.name??m.id}</option>)}</select>{onAgents&&<button type="button" className="tool" aria-label={tr('reply.openAgents')} title={tr('reply.openAgents')} onClick={onAgents}><UiIcon name="users" size={14}/></button>}</PreferenceRow>{notice&&<p role="status" className="preference-inline-notice">{notice}</p>}</PreferenceGroup>
  <PreferenceGroup title={tr('reply.modelsOnThisComputer')}>{!loaded&&!notice?<PreferenceRow title={tr('reply.lookingForModels')}><span/></PreferenceRow>:local.map(m=><PreferenceRow key={m.id} title={m.label??m.name??m.id} icon="screen"><span className="preference-status">{tr('reply.ready')}</span></PreferenceRow>)}<PreferenceRow title={loaded&&!local.length?tr('reply.noModelsFoundOnThis'):tr('reply.ollamaMustBeRunningTo')} description={loaded&&!local.length?tr('reply.startOllamaThenLookAgain'):undefined}><button type="button" className="tool" aria-label={tr('reply.lookAgain')} title={tr('reply.lookAgain')} disabled={busy} onClick={()=>setRefresh(n=>n+1)}><UiIcon name="refresh" size={14}/></button></PreferenceRow></PreferenceGroup></>;
}
