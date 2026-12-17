import {createPortal} from 'react-dom';
import {useEffect,useState} from 'react';
import {AgentRules} from './AgentRules';
import {LibraryPlaces} from './LibrarySection';
import type {LibraryPlace} from './LibrarySection';
import type {RuleAgent} from './agent-rules';
import type {RulesFocus,RulesPlace} from './AgentRules';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import { tr } from './i18n';

/**
 * R40 (board 1): Rules has one home, here. The sidebar lists its places under Rules (Everywhere, each
 * project, Chosen agents); a place shows only its rules. Lines from the owner's own files come in by
 * themselves; agents' rule ideas wait in Approvals. No Suggested page.
 */
export function RulesLibrary({client,active,focus,sidebarSlot,agents,onOpen}:{client:SessionClient;active:boolean;focus?:RulesFocus|null;sidebarSlot:HTMLElement|null;agents:readonly RuleAgent[];onOpen:(place:LibraryPlace)=>void}){
 const [places,setPlaces]=useState<RulesPlace[]>([]);
 const [place,setPlace]=useState<string>(focus?.projectId?`project:${focus.projectId}`:'everywhere');
 useEffect(()=>{if(focus)setPlace(focus.projectId?`project:${focus.projectId}`:'everywhere');},[focus?.n]);
 // A place that went away (its last rule moved) falls back to Everywhere.
 useEffect(()=>{if(places.length&&!places.some(p=>p.id===place))setPlace('everywhere');},[places,place]);
 const name=(p:RulesPlace)=>p.id==='everywhere'?tr('agent-rules.everywhere'):p.id==='agents'?tr('agent-rules.chosenAgents'):p.title.replace(/^[^·]*·\s*/,'');
 const nav=<LibraryPlaces selected="rules" canManageRules onOpen={onOpen} after={{rules:places.map(p=><button key={p.id} type="button" className="nav-item dk-place" data-nested aria-current={place===p.id?'page':undefined} title={name(p)} onClick={()=>setPlace(p.id)}>
  <UiIcon name={p.icon} size={13}/><span className="dk-place-name">{name(p)}</span>{p.count>0&&<span className="dk-place-count">{p.count}</span>}</button>)}}/>;
 return <section className="agents-destination" aria-label={tr('agent.libraryRules')}>
  {sidebarSlot?(active?createPortal(nav,sidebarSlot):null):nav}
  <AgentRules client={client} active={active} agents={agents} focus={focus} place={place} onPlaces={setPlaces}/>
 </section>;
}
