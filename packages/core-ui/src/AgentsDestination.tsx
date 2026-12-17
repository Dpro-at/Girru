import { PersonalityController } from './personality';
import { AgentFace } from './AgentFace';
import type {CardTab} from './agent-card';
import { AgentCard } from './AgentCard';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AgentsController } from './agents';
import { HireController } from './hire';
import { HireAgent } from './HireAgent';
import { CompanyController } from './company';
import { CompanyWizard } from './CompanyWizard';
import { namingLanguages, validatedDisplayName } from './naming';
import type { NamingLanguage } from './naming';
import type { SessionClient } from './session';
import { createPortal } from 'react-dom';
import { AgentRules } from './AgentRules';
import { UiIcon } from './ui-icons';
import { StaffDirectory } from './StaffDirectory';
import { tr, trn } from './i18n';

export function AgentsDestination({ client, active = false, onOpenMemory, sidebarSlot,focusAgent,onChat,onPersonalities,onSpecialties,onSkills,onOpenMcp,onOpenApprovals,onBrowserRules,onOpenVoiceSettings }: { onOpenVoiceSettings?: (newVoice: boolean) => void; client: SessionClient; active?: boolean; onOpenMemory?: (agentId?: string) => void; sidebarSlot?: HTMLElement | null;focusAgent?:{id:string;n:number;tab?:'memory'}|null;onChat?:(agentId:string)=>void;onPersonalities?:()=>void;onSpecialties?:()=>void;onSkills?:()=>void;onOpenMcp?:()=>void;onOpenApprovals?:()=>void;onBrowserRules?:(agentId:string)=>void }) {
  const [department,setDepartment]=useState('all'),[query,setQuery]=useState(''),[notice,setNotice]=useState<{id:number;text:string}|null>(null);
  const [hired,setHired]=useState<{id:number;agentId:string;name:string}|null>(null);
  const [initialSection,setInitialSection]=useState<CardTab>('profile');
  const [open, setOpen] = useState<string | null>(null);
  // The effect owns subscription cleanup; construction also supports offline SSR without reads.
  const [controller, setController] = useState<AgentsController>();
  const [personality, setPersonality] = useState<PersonalityController>();
  const [hire, setHire] = useState<HireController>();
  const [hiring, setHiring] = useState(false);
  const [company, setCompany] = useState<CompanyController>();
  const [building, setBuilding] = useState(false);
  // RULES-01: how many agent suggestions wait in Rules (the sidebar badge).
  const [ruleSuggestions, setRuleSuggestions] = useState(0);
  const session = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot);
  const owner = session.phase === 'authenticated' && session.user?.role === 'owner';
  useEffect(() => {
    const c = new AgentsController(client), p = new PersonalityController(client), h = new HireController(client), w = new CompanyController(client);
    const unsubscribe = c.subscribe(() => {
      const selected = c.getSnapshot().selected; p.select(selected?.id ?? '', selected?.version);
    });
    setController(c); setPersonality(p); setHire(h); setCompany(w);
    return () => { unsubscribe(); c.dispose(); p.dispose(); h.dispose(); w.dispose(); };
  }, [client]);
  // Members stay on the staff list and its read-only inspector (AG1); only the owner opens the agent page.
  useEffect(()=>{if(active&&focusAgent&&owner){setInitialSection(focusAgent.tab??'profile');setOpen(focusAgent.id);}},[active,focusAgent?.n,owner]);
  // Opening the page shows the team at once (one read the first time the page is shown).
  useEffect(() => { if (active && session.phase === 'authenticated' && controller && controller.getSnapshot().phase === 'idle' && !controller.getSnapshot().agents.length) void controller.list(); }, [active, session.phase, controller]);
  // The Agents section owns the sidebar: the team only (search, All staff, Main agent). Departments live in
  // Settings › Departments; Personalities, Specialties and Skills in Library (each row still shows its department).
  useEffect(() => { if (!active || !owner) return; void client.request({ method: 'GET', path: '/api/agent-rules' } as never).then(r => { const n = (r.body as { suggestions?: unknown[] } | null)?.suggestions?.length; if (r.status === 200 && typeof n === 'number') setRuleSuggestions(n); }).catch(() => undefined); }, [active, owner, client]);
  const sidebar = sidebarSlot && active && controller ? createPortal(<AgentsSidebar controller={controller} open={open} query={query} onQuery={setQuery} onTeam={() => setOpen(null)}
    department={department} onDepartment={d=>{setDepartment(d);setOpen(null);}} rules={owner ? ruleSuggestions : undefined}/>, sidebarSlot) : null;
  if (open && controller && personality && owner) return <section aria-label={tr('agent.agents')}>
    <AgentCard sidebarSlot={active?sidebarSlot:null} client={client} agentId={open} initialSection={initialSection} agents={controller} personality={personality} onBack={() => { setOpen(null); void controller.list(); }} onOpenMemory={onOpenMemory} onChat={onChat} onOpenMcp={onOpenMcp} onOpenApprovals={onOpenApprovals} onBrowserRules={onBrowserRules} library={{onPersonalities,onSpecialties,onSkills}} onOpenAgent={id=>{setInitialSection('profile');setOpen(id);}} onGone={text => { setOpen(null); setNotice({ id: Date.now(), text }); void controller.list(); }} onOpenVoiceSettings={onOpenVoiceSettings}/>
  </section>;
  const newHire=()=>{if(hire){hire.restart();setHiring(true);}};
  const newCompany=()=>{if(company){company.restart();setBuilding(true);}};
  if (department === 'rules' && owner && controller) return <section aria-label={tr('agent.agents')} className="agents-destination">{sidebar}
    <AgentRules client={client} active={active} onCount={setRuleSuggestions} agents={controller.getSnapshot().agents.map(a => ({ id: a.id, name: a.name ?? tr('agent.agent'), department: a.department ?? null }))}/>
  </section>;
  return <section aria-label={tr('agent.agents')} className="agents-destination">{sidebar}
    {owner && company && building && <CompanyWizard controller={company} onClose={() => { setBuilding(false); void controller?.list(); }}/>}
    {owner && hire && hiring && !building && <HireSheet onClose={()=>{setHiring(false);void controller?.list();}}><HireAgent controller={hire} onClose={() => { setHiring(false); void controller?.list(); }} onOpen={id => { setHiring(false); void controller?.list(); setInitialSection('profile'); setOpen(id); }} onHired={a => { setHiring(false); void controller?.list(); setHired({ id: Date.now(), agentId: a.id, name: a.name }); }}/></HireSheet>}
    {controller ? <StaffDirectory controller={controller} department={department} query={query} notice={notice} hired={hired} onDepartment={setDepartment} onOpen={owner?(id,section='profile')=>{setInitialSection(section);setOpen(id);}:()=>{}} onMemory={onOpenMemory} onHire={owner?newHire:undefined} onCompany={owner?newCompany:undefined} onChat={onChat}/>:<p role="status">{tr('agent.loadingYourTeam')}</p>}
  </section>;

}

/** Readable status for each controller phase (the controller keeps its own words). */
const phaseLabel: Record<string, string> = {
  idle: 'agent.phaseIdle', listing: 'agent.phaseListing', reading: 'agent.phaseReading', ready: 'agent.phaseReady',
  generating: 'agent.phaseGenerating', saving: 'agent.phaseSaving', saved: 'agent.phaseSaved', review: 'agent.phaseReview',
  unknown: 'agent.phaseUnknown', reconciling: 'agent.phaseReconciling', error: 'agent.phaseError', denied: 'agent.phaseDenied',
};
export function AgentsReview({ controller }: { controller: AgentsController }) {
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [language, setLanguage] = useState<NamingLanguage>('en');
  const busy = ['listing', 'reading', 'saving', 'reconciling', 'generating'].includes(s.phase);
  const name = validatedDisplayName(s.draft);
  return <>
    <button disabled={busy} onClick={() => void controller.list()}>{s.agents.length ? tr('agent.reloadTeam') : tr('agent.loadTeam')}</button>
    {s.agents.length > 0 && <ul className="team-grid" aria-label={tr('agent.teamMembers')}>{s.agents.map(a =>
      <li key={a.id}><button type="button" className="team-card" aria-pressed={s.selected?.id === a.id} disabled={busy} onClick={() => void controller.select(a.id)}>
        <AgentFace className="team-avatar" name={a.name ?? '?'} agentId={a.id} size={32}/>
        <span className="team-text"><bdi className="team-name">{a.name ?? tr('agent.nameUnavailable')}</bdi><bdi className="team-id">{a.id}</bdi></span>
      </button></li>)}
    </ul>}
    <label className={s.agents.length > 0 ? 'sr-only' : undefined}>{tr('agent.selectedAgent')}<select value={s.selected?.id ?? ''} disabled={busy} onChange={e => void controller.select(e.target.value)}>
      <option value="">{tr('agent.selectAnAgent')}</option>{s.agents.map(a => <option value={a.id} key={a.id}>{a.name ?? tr('agent.nameUnavailable')} · {a.id}</option>)}
    </select></label>
    <p role="status">{s.notice ?? (Object.hasOwn(phaseLabel, s.phase) ? tr(phaseLabel[s.phase]) : s.phase)}</p>
    {s.selected && <>
      <dl><dt>{tr('agent.stableId')}</dt><dd><bdi>{s.selected.id}</bdi></dd><dt>{tr('agent.latestAcknowledgedName')}</dt><dd><bdi>{s.selected.name ?? tr('agent.nameUnavailable')}</bdi></dd><dt>{tr('agent.version2')}</dt><dd>{s.selected.version}</dd></dl>
      <label>{tr('agent.draftName')}<input value={s.draft} disabled={!s.owner || s.selected.nameUnavailable || busy || s.unknown} onChange={e => controller.edit(e.target.value)}/></label>
      <label>{tr('agent.suggestionLanguage')}<select value={language} disabled={busy} onChange={e => setLanguage(e.target.value as NamingLanguage)}>{namingLanguages.map(l => <option key={l}>{l}</option>)}</select></label>
      <button disabled={!s.owner || s.selected.nameUnavailable || busy || s.unknown} onClick={() => void controller.generate(language)}>{tr('agent.generateDraft')}</button>
      {!name && <p>{tr('agent.enterANameOf1')}</p>}
      {name && name !== s.draft && <p>{trn('agent.normalizedNameToSave', { bdi: <bdi>{name}</bdi> })}</p>}
      {(s.unknown || s.refreshRequired) && <button disabled={busy} onClick={() => void controller.reconcile()}>{tr('agent.reconcileWithGet')}</button>}
      {s.needsReview && !s.unknown && !s.refreshRequired && <button disabled={busy} onClick={() => controller.review()}>{tr('agent.iReviewedTheLatestName')}</button>}
      <button className="primary" disabled={!s.owner || s.selected.nameUnavailable || busy || s.unknown || s.refreshRequired || s.needsReview || !name || name === s.selected.name} onClick={() => void controller.save()}>{tr('agent.saveName')}</button>
      <button disabled={busy || s.unknown} onClick={() => controller.cancel()}>{tr('agent.cancelDraft')}</button>
    </>}
  </>;
}

/** The Agents section's sidebar (board AG1): search, All staff, Main agent; Rules for the owner (RULES-01). */
function AgentsSidebar({controller,open,query,onQuery,onTeam,department,onDepartment,rules}:{controller:AgentsController;open:string|null;query:string;onQuery:(q:string)=>void;onTeam:()=>void;department:string;onDepartment:(value:string)=>void;rules?:number}){
 const s=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 const here=(d:string)=>!open&&department===d?'page':undefined;
 return <nav className="dk-sidebar ag-places" aria-label={tr('agent.agentPlaces')}>
 <label className="dk-search ag-search"><UiIcon name="search" size={13}/><input id="ag-staff-search" type="search" aria-label={tr('agent.searchStaff')} placeholder={tr('agent.searchF')} value={query} onChange={e=>{onQuery(e.target.value);if(open)onTeam();}}/></label>
 <button className="nav-item dk-place" aria-current={here('all')} onClick={()=>{onDepartment('all');onTeam();}}><span className="ag-tile ag-tile-plain"><UiIcon name="users" size={13}/></span><span className="dk-place-name">{tr('agent.allStaff')}</span></button>
 {s.agents.some(a=>a.isPrimary)&&<button className="nav-item dk-place" aria-current={here('main')} onClick={()=>onDepartment('main')}><span className="ag-tile ag-tile-plain"><UiIcon name="sparkle" size={13}/></span><span className="dk-place-name">{tr('agent.mainAgent')}</span></button>}
 {rules!==undefined&&<button className="nav-item dk-place" aria-current={here('rules')} onClick={()=>onDepartment('rules')}><span className="ag-tile ag-tile-plain"><UiIcon name="scale" size={13}/></span><span className="dk-place-name">{tr('agent.rules')}</span>{rules>0&&<span className="dk-place-badge" title={tr('agent.suggestedForYou', { rules: String(rules), value: String(rules===1?'rule waits':'rules wait') })} aria-label={tr('agent.rulesWaiting', { rules: String(rules) })}>{rules}</span>}</button>}
 </nav>;
}
function HireSheet({children,onClose}:{children:React.ReactNode;onClose:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);useEffect(()=>{ref.current?.showModal();return()=>ref.current?.close();},[]);
 return <dialog ref={ref} className="staff-hire-sheet" aria-label={tr('agent.hireAnAgent')} onCancel={e=>{e.preventDefault();}}>{children}</dialog>;
}
