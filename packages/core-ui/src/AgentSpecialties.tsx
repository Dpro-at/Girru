import {useEffect,useState} from 'react';
import type {SessionClient} from './session';
import {TEMPLATES_PATH} from './specialty-contract.js';
import {UiIcon} from './ui-icons';
import { tr, trn } from './i18n';
export function AgentSpecialties({client,agentId}:{client:SessionClient;agentId:string}){
 const [items,setItems]=useState<{id:string;name:string;department:string;revision:number}[]>([]),[phase,setPhase]=useState('loading');
 const owner=client.getSnapshot().user?.role==='owner';
 useEffect(()=>{let stopped=false;if(!owner)return;setPhase('loading');void client.request({method:'GET',path:TEMPLATES_PATH+'/assigned/'+encodeURIComponent(agentId)} as never).then(r=>{if(stopped)return;if(r.status!==200){setPhase('error');return;}setItems((r.body as {templates:typeof items}).templates);setPhase('ready');}).catch(()=>{if(!stopped)setPhase('error');});return()=>{stopped=true;};},[client,agentId,owner]);
 if(!owner)return null;
 return <section className="card-sub" aria-label={tr('agent.linkedSpecialties')}><h4>{tr('agent.specialties')}</h4>{phase==='loading'?<p role="status">{tr('agent.loadingSpecialties')}</p>:phase==='error'?<p role="alert">{tr('agent.couldNotLoadLinkedSpecialties')}</p>:items.length?<ul className="specialty-linked-list">{items.map(s=><li key={s.id}><UiIcon name="layers" size={16}/><span><strong>{s.name}</strong><small>{trn('agent.revision', { department: s.department, revision: s.revision })}</small></span></li>)}</ul>:<p>{tr('agent.noSpecialtyLinkedOpenSpecialties')}</p>}</section>;
}
