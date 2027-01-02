import type { SessionClient } from './session';
import { Pop } from './ChatComposerControls';
import { AllCompanyModels, CompanyModelGroups } from './CompanyChat';
import { useCompaniesChanged } from './companies';
import { CompanyMark, companyModel, companyName, companyParts } from './company-marks';
import { ProviderMark } from './providers';
import { modelProvider, modelProviders } from './provider-list.js';
import {AgentMemoryList} from './AgentMemoryList';
import {AgentNotesRow,ExportAgentSheet,useAgentPackages} from './AgentNotes';
import { modelDisplayName } from './model-names';
import {MemoryExplorerController} from './memory-explorer';
import {AgentPersonalityLibrary} from './AgentPersonalityLibrary';
import {AgentSpecialtiesSkills} from './AgentSpecialtiesSkills';
import {AgentPermissions,usePermissionSave} from './AgentPermissions';
import {AgentSubAgents} from './AgentSubAgents';
import {AgentFiles} from './AgentFiles';
import {createPortal} from 'react-dom';
import {Avatar,ContextMenu,IconButton,Notice,Sheet,useMenu} from './desktop-ui';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AgentCardController } from './agent-card';
import type { CardTab, PartDone, ProfileDraft } from './agent-card';
import { AgentVoicePart } from './AgentVoicePart';
import type { AgentsController } from './agents';
import type { PersonalityController } from './personality';
import { drawerKinds } from './hire-contract.js';
import { drawerKindLabel } from './hire';
import type { DrawerKind } from './hire';
import { AgentMemoryController, handoffLine } from './agent-memory';
import { validatedDisplayName } from './naming';
import { UiIcon } from './ui-icons';
import { agentApprovals, approvalActivity, mergeTimeline, type ApprovalActivity } from './approvals-actions';
import type { UiIconName } from './ui-icons';
import { DocumentEditor } from './DocumentEditor';
import { DepartmentTile } from './StaffDirectory';
import { ROLE_CARDS, departmentName, roleWord } from './agent-look';
import { forgetFacts } from './agent-facts';
import { tr, trn } from './i18n';
import { AgentReach, AgentRulesPart } from './AgentReach';

export const AGENT_SECTIONS: {key:CardTab;label:string;icon:UiIconName}[]=[
 {key:'profile',get label() { return tr('agent-card.general'); },icon:'info'},{key:'persona',get label() { return tr('agent-card.personality'); },icon:'smile'},{key:'voice',get label() { return tr('agent-voice.voice'); },icon:'waveform'},
 {key:'skills',get label() { return tr('agent-card.specialtiesAndSkills'); },icon:'layers'},{key:'rules',get label() { return tr('agent-rules.rules'); },icon:'scale'},{key:'memory',get label() { return tr('agent-card.memory'); },icon:'database'},{key:'files',get label() { return tr('agent-card.files'); },icon:'file'},
 {key:'permissions',get label() { return tr('agent-card.permissions'); },icon:'lock'},{key:'activity',get label() { return tr('agent-card.activity'); },icon:'clock'},{key:'subs',get label() { return tr('agent-card.subAgents'); },icon:'sub-agent'}
];
export const CATEGORY: Record<string, string> = { get browser() { return tr('agent-card.useTheBrowser'); }, get network() { return tr('agent-card.reachTheInternet'); }, get message() { return tr('agent-card.sendMessages'); }, get delete() { return tr('agent-card.deleteThings'); }, get install() { return tr('agent-card.installSoftware'); }, get money() { return tr('agent-card.spendMoney'); }, get settings() { return tr('agent-card.changeSettings'); } };

/**
 * One agent's page (boards AG2, PL5, SP7, AG3, MC3): its parts in the
 * sidebar, each part saves as you go, and the last change can be undone
 * (Undo in the notice or ⌘Z). Every save still carries the version it read.
 */
/** Links from the agent page to the Library places (Personalities, Specialties, Skills). */
export type LibraryLinks={onPersonalities?:()=>void;onSpecialties?:()=>void;onSkills?:()=>void;onRules?:()=>void};
export function AgentCard({ client, agentId, agents, personality, onBack, onOpenMemory, sidebarSlot, initialSection = 'profile', onChat, onGone, onOpenMcp, onOpenApprovals, library, onOpenAgent, onBrowserRules, onOpenVoiceSettings }: { onOpenVoiceSettings?: (newVoice: boolean) => void;
  client: ConstructorParameters<typeof AgentCardController>[0]; agentId: string; agents: AgentsController; personality: PersonalityController;
  initialSection?:CardTab; onBack: () => void; onOpenMemory?: (agentId?: string) => void; sidebarSlot?:HTMLElement|null; onChat?: (agentId: string) => void; onGone?: (notice: string) => void; onOpenMcp?: () => void; onOpenApprovals?: () => void; library?: LibraryLinks; onOpenAgent?: (agentId: string) => void; onBrowserRules?: (agentId: string) => void;
}) {
  const [card, setCard] = useState<AgentCardController>();
  useEffect(() => { const c = new AgentCardController(client, agentId, initialSection); setCard(c); void c.load(); void agents.select(agentId); return () => c.dispose(); }, [client, agentId, agents]);
  if (!card) return null;
  return <CardView card={card} agents={agents} personality={personality} onBack={onBack} onOpenMemory={onOpenMemory} sidebarSlot={sidebarSlot} onChat={onChat} onGone={onGone} onOpenMcp={onOpenMcp} onOpenApprovals={onOpenApprovals} library={library} onOpenAgent={onOpenAgent} onBrowserRules={onBrowserRules} onOpenVoiceSettings={onOpenVoiceSettings}/>;
}

export function CardView({ card, agents, personality, onBack, onOpenMemory, sidebarSlot, onChat, onGone, onOpenMcp, onOpenApprovals, library, onOpenAgent, onBrowserRules, onOpenVoiceSettings }: { card: AgentCardController; onBrowserRules?: (agentId: string) => void; onOpenVoiceSettings?: (newVoice: boolean) => void; agents?: AgentsController; personality?: PersonalityController; onBack: () => void; onOpenMemory?: (agentId?: string) => void;sidebarSlot?:HTMLElement|null; onChat?: (agentId: string) => void; onGone?: (notice: string) => void; onOpenMcp?: () => void; onOpenApprovals?: () => void; library?: LibraryLinks; onOpenAgent?: (agentId: string) => void }) {
  const s = useSyncExternalStore(card.subscribe, card.getSnapshot, card.getSnapshot);
  const n = useSyncExternalStore(agents ? agents.subscribe : noop, agents ? agents.getSnapshot : none, agents ? agents.getSnapshot : none);
  const p = useSyncExternalStore(personality ? personality.subscribe : noop, personality ? personality.getSnapshot : none, personality ? personality.getSnapshot : none);
  const [toast,setToast]=useState<{id:number;text:string;undo:boolean}|null>(null);const undo=useRef<(()=>void|Promise<void>)|null>(null);
  const onDone:PartDone=(text,run)=>{undo.current=run??null;setToast({id:Date.now(),text,undo:!!run});};
  const runUndo=()=>{const u=undo.current;undo.current=null;setToast(null);if(u)void u();};
  useEffect(()=>{const key=(e:KeyboardEvent)=>{const t=e.target as HTMLElement|null;if(!(e.metaKey||e.ctrlKey)||e.shiftKey||e.key.toLowerCase()!=='z'||!undo.current)return;if(t&&(t.closest('textarea,[contenteditable="true"],dialog')||(t instanceof HTMLInputElement&&!['radio','checkbox','button','range'].includes(t.type))))return;e.preventDefault();runUndo();};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[]);
  const a = s.agent;
  const name = (n?.selected?.id === s.agentId ? n.selected.name : undefined) ?? a?.name ?? tr('agent-card.agent2');
  const pending = p?.proposals.filter(x => x.status === 'pending').length ?? 0;
  const tab = s.tab === 'mcp' ? 'permissions' : s.tab;
  const libraryLinks=([[tr('agent-card.personalities'),'smile',library?.onPersonalities],[tr('agent-card.specialties'),'layers',library?.onSpecialties],[tr('agent-card.skills'),'star',library?.onSkills]] as [string,UiIconName,(()=>void)|undefined][]).filter((x):x is [string,UiIconName,()=>void]=>!!x[2]);
  const navigation=<nav className="agent-profile-sidebar dk-sidebar ag-parts" aria-label={tr('agent-card.partsOfThisAgent')}><button type="button" className="agent-return" onClick={onBack}><UiIcon name="arrow-left" size={13}/>{tr('agent-card.allStaff')}</button><div className="agent-sidebar-identity"><Avatar name={name} size={36}/><span><strong><bdi>{name}</bdi></strong><small>{departmentName(a?.department)}</small></span></div>{AGENT_SECTIONS.map(t=><button className="nav-item dk-place" title={t.label} type="button" key={t.key} aria-current={tab===t.key?'page':undefined} onClick={()=>void card.openTab(t.key)}><UiIcon name={t.icon} size={15}/><span className="dk-place-name">{t.label}</span>{t.key==='persona'&&pending>0&&<span className="ag-count" aria-label={tr('agent-card.waitingForYou', { pending: String(pending) })}>{pending}</span>}</button>)}{libraryLinks.length>0&&<><p className="section-label dk-label">{tr('agent-card.library')}</p>{libraryLinks.map(([label,icon,run])=><button key={label} type="button" className="nav-item dk-place" title={tr('agent-card.openInLibrary', { label: String(label) })} onClick={run}><UiIcon name={icon} size={15}/><span className="dk-place-name">{label}</span><UiIcon name="chevron" size={11}/></button>)}</>}</nav>;
  return <article className="agent-card ag-card" aria-label={a?.name ? tr('agent-card.agent', { name: String(a.name) }) : tr('agent-card.agent2')}>
    {sidebarSlot?createPortal(navigation,sidebarSlot):navigation}
    <div className="ag-card-body">
    {s.phase === 'error' ? <div className="ag-empty"><p role="alert">{s.notice ?? tr('agent-card.theAgentCouldNotBe')}</p><button type="button" onClick={() => void card.load()}>{tr('agent-card.tryAgain')}</button></div> : <>
      {tab === 'profile' && <GeneralPart card={card} agents={agents} onDone={onDone} onChat={onChat} onGone={onGone}/>}
      {tab === 'persona' && (s.persona ? <AgentPersonalityLibrary card={card} personality={personality} onDone={onDone}/> : <p className="ag-muted" role="status">{s.phase === 'loading' ? tr('agent-card.readingThePersonality') : tr('agent-card.thePersonalityCouldNotBe')}</p>)}
      {tab === 'voice' && <AgentVoicePart key={s.agentId} client={card.client as never} agentId={s.agentId} name={name} onDone={onDone} onOpenVoiceSettings={onOpenVoiceSettings}/>}
      {tab === 'skills' && <AgentSpecialtiesSkills key={s.agentId} client={card.client} agentId={s.agentId} onDone={onDone}/>}
      {tab === 'permissions' && <AgentPermissions card={card} name={name} onDone={onDone} onOpenMcp={onOpenMcp} onOpenBrowser={onBrowserRules?()=>onBrowserRules(s.agentId):undefined}/>}
      {tab === 'activity' && <ActivityPart card={card} onOpenApprovals={onOpenApprovals}/>}
      {tab === 'files' && <AgentFiles key={s.agentId} client={card.client as never} agentId={s.agentId} name={name} onDone={onDone} onPersonality={() => void card.openTab('persona')}/>}
      {tab === 'subs' && agents && <AgentSubAgents key={s.agentId} client={card.client as never} agentId={s.agentId} agents={agents} onDone={onDone} onOpenAgent={onOpenAgent}/>}
      {tab === 'memory' && <MemoryPart card={card} name={name} onDone={onDone} onOpenMemory={onOpenMemory}/>}
      {tab === 'rules' && <AgentRulesPart key={s.agentId} client={card.client as never} agent={{ id: s.agentId, name, department: a?.department ?? null }} onOpenLibrary={library?.onRules}/>}
    </>}
    </div>
    <Notice toast={toast} onUndo={runUndo} onDone={id=>setToast(t=>t?.id===id?null:t)}/>
  </article>;
}

/** AG2: name in place (Enter saves, the sparkle suggests), role cards, department, who answers, responsibilities. */
function GeneralPart({ card, agents, onDone, onChat, onGone }: { card: AgentCardController; agents?: AgentsController; onDone: PartDone; onChat?: (agentId: string) => void; onGone?: (notice: string) => void }) {
  const s = useSyncExternalStore(card.subscribe, card.getSnapshot, card.getSnapshot);
  const n = useSyncExternalStore(agents ? agents.subscribe : noop, agents ? agents.getSnapshot : none, agents ? agents.getSnapshot : none);
  const [dept,setDept]=useState<string|null>(null),[editing,setEditing]=useState<string|null>(null),[hint,setHint]=useState(''),[removing,setRemoving]=useState(false),[acting,setActing]=useState(false);
  const menu=useMenu();
  const a = s.agent, id = s.agentId, busy = s.phase === 'saving' || s.phase === 'loading';
  // STORE-MAP-01 P5c: Export agent… (⇧⌘E) only while agent packages are on.
  const packages=useAgentPackages(card.client as never,card.client.getSnapshot().user?.role==='owner'),[exporting,setExporting]=useState(false);
  useEffect(()=>{if(!packages)return;const on=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.shiftKey&&e.key.toLowerCase()==='e'&&!document.querySelector('dialog[open]')){e.preventDefault();setExporting(true);}};window.addEventListener('keydown',on);return()=>window.removeEventListener('keydown',on);},[packages,id]);
  const sel = n?.selected?.id === id ? n.selected : undefined;
  const nameOk = n ? validatedDisplayName(n.draft) : null;
  const nameBusy = !!n && ['listing', 'reading', 'saving', 'reconciling', 'generating'].includes(n.phase);
  const departments=[...new Set((n?.agents??[]).map(x=>x.department).filter((d):d is string=>!!d))].sort();
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&!e.shiftKey&&e.key.toLowerCase()==='e'&&!editing){e.preventDefault();setEditing(card.getSnapshot().profile.description);}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[card,editing]);
  async function change(patch:Partial<ProfileDraft>,text:string,undoable=true){
    if(card.getSnapshot().phase==='saving')return;
    const before=card.getSnapshot().profile;const prev=Object.fromEntries(Object.keys(patch).map(k=>[k,before[k as keyof ProfileDraft]])) as Partial<ProfileDraft>;
    card.editProfile(patch);if(!card.profileChanged())return;
    await card.saveProfile();
    if(card.getSnapshot().saved==='Profile saved.'){setHint('');if(agents&&!nameBusy&&n?.draft===sel?.name)void agents.select(id);forgetFacts(card.client,id);if(undoable)onDone(text,()=>change(prev,tr('agent-card.changeUndone'),false));}
  }
  async function saveName(){
    if(!agents||!sel||sel.nameUnavailable||!nameOk||nameOk===sel.name||n?.needsReview||n?.refreshRequired||n?.unknown||nameBusy)return;
    const old=sel.name;await agents.save();
    if(agents.getSnapshot().phase==='saved'){void card.refreshAgent();onDone(tr('agent-card.nameSaved'),async()=>{agents.edit(old);await agents.save();void card.refreshAgent();});}
  }
  async function loadLatest(keepMine:boolean){
    if(!agents)return;const mine=agents.getSnapshot().draft;
    if(agents.getSnapshot().unknown||agents.getSnapshot().refreshRequired)await agents.reconcile();
    agents.review();
    if(keepMine){agents.edit(mine);await saveName();}else agents.cancel();
    void card.refreshAgent();
  }
  function commitDept(){
    if(dept===null)return;const v=dept.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();setDept(null);
    if(v===s.profile.department.trim().toLowerCase())return;
    if(v&&!/^[a-z0-9][a-z0-9 _-]{0,63}$/.test(v)){setHint(tr('agent-card.aDepartmentIsUpTo'));return;}
    void change({department:v},v?tr('agent-card.departmentValue', { department: String(departmentName(v)) }):tr('agent-card.noDepartment'));
  }
  async function act(kind:'main'|'copy'){
    if(!agents||acting)return;setActing(true);
    const r=kind==='main'?await agents.setPrimary(id):await agents.duplicate(id);setActing(false);
    void agents.select(id);if(kind==='main')void card.refreshAgent();onDone(r.notice);
  }
  const more=(e:React.MouseEvent)=>menu.at(e,[
    {label:tr('agent-card.makeMainAgent'),icon:'sparkle',disabled:!agents||!!a?.isPrimary||acting,run:()=>void act('main')},
    {label:tr('agent-card.duplicate'),icon:'copy',disabled:!agents||acting,run:()=>void act('copy')},
    {label:tr('agent-card.copyAgentId'),icon:'key',run:()=>{void navigator.clipboard?.writeText(id);onDone(`Agent id ${id} copied`);}},
    ...(packages?[{label:tr('agent-card.exportAgent'),icon:'download' as const,shortcut:'⇧⌘E',run:()=>setExporting(true)}]:[]),'sep',
    {label:tr('agent-card.removeAgent'),icon:'trash',danger:true,disabled:!agents||acting,run:()=>setRemoving(true)}]);
  const status=!n||!sel?'':n.phase==='generating'?tr('agent-card.suggestingAName'):n.phase==='saving'?tr('agent-card.saving'):n.phase==='reading'?tr('agent-card.reading'):nameOk&&nameOk!==sel.name&&!n.needsReview?tr('agent-card.enterSavesTheName'):tr('agent-card.savedUndoWithZ');
  return <div className="ag-part ag-general">
    <div className="ag-who"><span className="ag-face"><Avatar agentId={id} live name={sel?.name??a?.name??'?'} size={72}/>{companyParts(a?.model??'')&&<span className="ag-face-company" role="img" aria-label={tr('model-providers.answersThrough',{name:companyName(companyParts(a!.model!)!.company)})} title={companyName(companyParts(a!.model!)!.company)}><CompanyMark id={companyParts(a!.model!)!.company} size={22}/></span>}</span>
      <div className="ag-who-text">
        {agents&&sel?<div className="ag-name-row"><input className="ag-name" aria-label={tr('agent-card.name')} value={n!.draft} disabled={nameBusy||n!.unknown||!!sel.nameUnavailable} onChange={e=>agents.edit(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void saveName();}if(e.key==='Escape'){e.preventDefault();agents.cancel();}}} onBlur={()=>void saveName()}/>
          <IconButton icon="sparkle" label={tr('agent-card.suggestAName')} disabled={nameBusy||n!.unknown||!!sel.nameUnavailable} onClick={()=>void agents.generate('en')}/></div>:<b className="ag-name-static"><bdi>{a?.name??tr('agent-card.loadingAgent')}</bdi></b>}
        {n?.needsReview||n?.unknown?<span className="ag-conflict" role="alert">{n.unknown?tr('agent-card.theLastSaveCouldNot'):tr('agent-card.changedElsewhereYourDraftIs', { value: String(sel?.name?`: now “${sel.name}”`:'') })}<button type="button" className="link-button" onClick={()=>void loadLatest(false)}>{tr('agent-card.loadLatest')}</button>{!n.unknown&&<button type="button" className="link-button" onClick={()=>void loadLatest(true)}>{tr('agent-card.keepMine')}</button>}</span>:<small className="ag-muted" role="status">{nameOk===null&&n&&sel?tr('agent-card.aNameIs1To'):status}</small>}
      </div>
      {onChat&&<button type="button" className="primary" onClick={()=>onChat(id)}>{tr('agent-card.chatWithIt')}</button>}
      <IconButton icon="more" label={tr('agent-card.moreForThisAgent')} onClick={more}/>
    </div>
    {s.notice&&<p className="ag-alert" role="alert">{s.notice}{card.profileChanged()&&<><button type="button" className="link-button" onClick={()=>void card.saveProfile()}>{tr('agent-card.saveAgain')}</button><button type="button" className="link-button" onClick={()=>card.discardProfile()}>{tr('agent-card.useTheLatest')}</button></>}</p>}
    {hint&&<p className="ag-alert" role="status">{hint}</p>}
    <div className="ag-field"><span>{tr('agent-card.roleInTheTeam')}</span>
      <div role="radiogroup" aria-label={tr('agent-card.role')} className="ag-roles">{ROLE_CARDS.map(r=><label key={r.key} className="ag-role" data-on={s.profile.role===r.key||undefined}><input type="radio" name={`role-${id}`} aria-label={r.label} checked={s.profile.role===r.key} disabled={busy} onChange={()=>void change({role:r.key},`Role: ${r.label}`)}/><UiIcon name={r.icon} size={17}/><b>{r.label}</b><small>{r.text}</small></label>)}</div>
    </div>
    <div className="ag-two">
      <label className="ag-field">{tr('agent-card.department')}<span className="ag-picker"><DepartmentTile department={(dept??s.profile.department).trim().toLowerCase()||null} size={20}/><input list={`ag-departments-${id}`} aria-label={tr('agent-card.department')} placeholder={tr('agent-card.noDepartment')} maxLength={64} value={dept??s.profile.department} disabled={busy} onChange={e=>setDept(e.target.value)} onBlur={commitDept} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();commitDept();}if(e.key==='Escape'){e.preventDefault();setDept(null);}}}/></span>
        <datalist id={`ag-departments-${id}`}>{departments.map(d=><option key={d} value={d}/>)}</datalist></label>
      <AnswersWith card={card} client={card.client as never} busy={busy} onPick={(model,label)=>void change({model},`Answers with ${label}`)}/>
    </div>
    <div className="ag-field"><span>{tr('agent-card.responsibilities')}</span>
      <button type="button" className="ag-longtext" title={tr('agent-card.openTheLongTextEditor')} disabled={busy} onClick={()=>setEditing(s.profile.description)}><span dir="auto">{s.profile.description||tr('agent-card.whatThisAgentIsResponsible')}</span><small>{tr('agent-card.opensTheLongTextEditor')}</small></button>
    </div>
    <small className="ag-muted">{tr('agent-card.itsRoleNeverChangesIts')} {roleWord(s.profile.role)!=='No role yet'?'':tr('agent-card.noRoleYetPickOne')}</small>
    {editing!==null&&<DocumentEditor title={tr('agent-card.responsibilities2', { value: String(sel?.name??a?.name??'Agent') })} files={[{id:'responsibilities',name:'Responsibilities.md',content:editing}]} maxLength={1000} onChange={(_,text)=>setEditing(text)} onClose={()=>{const text=editing;setEditing(null);if(text!==s.profile.description)void change({description:text},tr('agent-card.responsibilitiesSaved'));}}/>}
    {removing&&<Sheet title={tr('agent-card.remove', { value: String(sel?.name??a?.name??'this agent') })} onClose={()=>setRemoving(false)} actions={<><button type="button" onClick={()=>setRemoving(false)}>{tr('agent-card.cancel')}</button><button type="button" className="primary ag-danger" disabled={acting||!!a?.isPrimary&&(n?.agents.length??0)>1} onClick={()=>{setRemoving(false);setActing(true);void agents?.remove(id).then(r=>{setActing(false);if(r.ok&&onGone)onGone(r.notice);else onDone(r.notice);});}}>{tr('agent-card.remove2')}</button></>}>
      <p>{a?.isPrimary&&(n?.agents.length??0)>1?tr('agent-card.thisIsTheMainAgent'):tr('agent-card.itLeavesTheTeamFor')}</p></Sheet>}
    {exporting&&<ExportAgentSheet client={card.client as never} agentId={id} name={sel?.name??a?.name??'agent'} onClose={()=>setExporting(false)} onDone={onDone}/>}
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
  </div>;
}

/** Who answers for the agent: signed-in coding apps, installed local models, and Claude only when a key exists. */
function AnswersWith({ card, client, busy, onPick }: { card: AgentCardController; client?: SessionClient | null; busy: boolean; onPick: (model: string, label: string) => void }) {
  const s = useSyncExternalStore(card.subscribe, card.getSnapshot, card.getSnapshot);
  const models = s.models ?? [];
  const current = s.profile.model;
  const known = models.some(m => m.id === current);
  const claudeWithoutKey = s.agent?.provider === 'claude' && !models.some(m => m.provider === 'claude');
  const [open, setOpen] = useState(false), [all, setAll] = useState<string | null>(null);
  useCompaniesChanged(() => void card.loadModels());
  const company = companyModel(current, models), found = models.find(m => m.id === current), local = models.filter(m => modelProvider(m.provider)?.local === true), paid = models.filter(m => m.provider === 'claude');
  const shown = company ? `${company.name} · ${company.label}` : known ? found!.label : `${modelDisplayName(current) || tr('agent-card.notSet')}${claudeWithoutKey ? tr('agent-card.noKey') : ''}`;
  const close = () => { setOpen(false); setAll(null); };
  const pick = (id: string) => { const m = models.find(x => x.id === id); close(); if (id !== current) onPick(id, m?.companyName ? `${m.companyName} · ${m.label}` : m?.label ?? id); };
  const row = (m: (typeof models)[number], note = '') => <button key={m.id} type="button" role="radio" aria-checked={m.id === current} className="pop-row" onClick={() => pick(m.id)}><span className="pop-text"><b>{m.label}</b>{note && <small>{note}</small>}</span></button>;
  return <div className="ag-field"><span>{tr('agent-card.answersWith')}</span><span className="composer-anchor" data-pop-anchor>
    <button type="button" className="ag-model" aria-label={`${tr('agent-card.answersWith')}: ${shown}`} aria-expanded={open} disabled={busy || !models.length} onClick={() => setOpen(v => !v)}><ProviderMark id={company ? `provider:${company.company}` : s.agent?.provider === 'subscription' ? current.split('/')[0] : s.agent?.provider ?? ''} size={14}/><span>{shown}</span><UiIcon name="chevron-down" size={12}/></button>
    <Pop open={open} onClose={close} label={tr('agent-card.answersWith')} wide>
      {all ? <AllCompanyModels client={client} company={all} models={models} value={current} onPick={pick} onBack={() => setAll(null)}/> : <>
        {local.length > 0 && <><p className="pop-title"><UiIcon name="cpu" size={12}/>{tr('agent-card.onThisComputer')}</p>{local.map(m => row(m, m.size))}</>}
        {models.some(m => m.provider === 'subscription') && <><p className="pop-title">{tr('agent-card.codingAppsYourSubscription')}</p>{models.filter(m => m.provider === 'subscription').map(m => row(m))}</>}
        {paid.length > 0 && <><p className="pop-title">{tr('agent-card.paidProvider', { name: modelProvider('claude')!.name })}</p>{paid.map(m => row(m))}</>}
        <CompanyModelGroups models={models} value={current} onPick={pick} onAll={setAll}/></>}
    </Pop></span>
    {claudeWithoutKey && <small className="ag-muted">{tr('agent-card.setToClaudeButNo')}</small>}
  </div>;
}

/** AG3a: what the agent remembers, and one line for what it may read and write. */
function MemoryPart({card,name,onDone}:{card:AgentCardController;name:string;onDone:PartDone;onOpenMemory?:(agentId?:string)=>void}){
 const s=useSyncExternalStore(card.subscribe,card.getSnapshot,card.getSnapshot);
 const [explorer,setExplorer]=useState<MemoryExplorerController>(),[rules,setRules]=useState(false);
 useEffect(()=>{const c=new MemoryExplorerController(card.client as never,`agent:${card.getSnapshot().agentId}`);setExplorer(c);void c.load();return()=>c.dispose();},[card]);
 const d=s.permissionDraft;
 const words=(kinds:readonly string[])=>kinds.map(k=>drawerKindLabel[k as DrawerKind]?.toLowerCase()??k).join(', ');
 const line=!d?tr('agent-card.readingItsMemoryRules'):[d.memoryRead.length?tr('agent-card.readsKinds', { kinds: words(d.memoryRead) }):tr('agent-card.readsNothing'),d.memoryWrite.length?tr('agent-card.writesKinds', { kinds: words(d.memoryWrite) }):tr('agent-card.writesNothing'),d.sharedMemory?tr('agent-card.sharesWithTheTeam'):tr('agent-card.keepsToItself')].join(' · ');
 return <div className="ag-part ag-memory">
  <div className="ag-head-row"><h3>{tr('agent-card.memory')}</h3><small className="ag-muted">{trn('agent-card.whatRemembersSavedMemoriesFrom', { bdi: <bdi>{name}</bdi> })}</small></div>
  <div className="ag-rules-line"><UiIcon name="database" size={15}/><span>{line}</span><button type="button" className="link-button" disabled={!d} onClick={()=>setRules(true)}>{tr('agent-card.change')}</button></div>
  <AgentReach client={card.client as never} agentId={s.agentId} name={name} onDone={onDone}/>
  <AgentNotesRow client={card.client as never} agentId={s.agentId} name={name} onDone={onDone}/>
  {explorer?<AgentMemoryList c={explorer}/>:<p className="ag-muted" role="status">{tr('agent-card.readingMemories')}</p>}
  {rules&&<MemoryRules card={card} onDone={onDone} onClose={()=>setRules(false)}/>}
 </div>;
}
/** Memory rules: None / Read / Read + write for each place, and sharing with the team (each change saves at once). */
function MemoryRules({card,onDone,onClose}:{card:AgentCardController;onDone:PartDone;onClose:()=>void}){
 const s=useSyncExternalStore(card.subscribe,card.getSnapshot,card.getSnapshot),d=s.permissionDraft,busy=s.phase==='saving';
 const {commit,ask}=usePermissionSave(card,onDone);
 return <Sheet title={tr('agent-card.memoryRules')} onClose={onClose} actions={<button type="button" className="primary" onClick={onClose}>{tr('agent-card.done')}</button>}>
  {!d?<p role="status">{tr('agent-card.readingMemoryRules')}</p>:<>{drawerKinds.map(k=>{const level=d.memoryWrite.includes(k)?'write':d.memoryRead.includes(k)?'read':'none',label=drawerKindLabel[k as DrawerKind]??k;
   return <div key={k} className="ag-action"><span>{label}</span><span className="dk-segmented" role="radiogroup" aria-label={label}>{([['none',tr('agent-card.levelNone')],['read',tr('agent-card.levelRead')],['write',tr('agent-card.levelReadWrite')]] as const).map(([v,t])=><button type="button" key={v} role="radio" aria-checked={level===v} aria-pressed={level===v} disabled={busy} onClick={()=>commit(()=>card.setDrawer(k,v),`${label}: ${t}`)}>{t}</button>)}</span></div>;})}
  <label className="ag-switch-label"><button type="button" role="switch" className="ag-switch" aria-checked={d.sharedMemory} aria-label={tr('agent-card.shareWhatItLearnsWith')} disabled={busy} onClick={()=>commit(()=>card.setShared(!d.sharedMemory),d.sharedMemory?tr('agent-card.keepsWhatItLearns'):tr('agent-card.sharesWhatItLearns'))}><i/></button>{tr('agent-card.shareWhatItLearnsWith')}</label>
  {s.notice&&<p className="ag-alert" role="alert">{s.notice}</p>}</>}
  {ask}
 </Sheet>;
}

const when=(iso?:string|null)=>{if(!iso)return '';const t=new Date(iso);if(Number.isNaN(t.getTime()))return '';const today=new Date();const day=(x:Date)=>Math.floor((x.getTime()-x.getTimezoneOffset()*6e4)/864e5);const diff=day(today)-day(t);
 return diff===0?tr('agent-card.todayAt', { time: t.toTimeString().slice(0,5) }):diff===1?tr('agent-card.yesterday'):t.toLocaleDateString('en-GB',{day:'numeric',month:'short'});};
/** AG3b: one timeline of what the agent did and what changed about it. */
function ActivityPart({card,onOpenApprovals}:{card:AgentCardController;onOpenApprovals?:()=>void}){
 const s=useSyncExternalStore(card.subscribe,card.getSnapshot,card.getSnapshot),[mem,setMem]=useState<AgentMemoryController>();
 useEffect(()=>{const c=new AgentMemoryController(card.client as never,s.agentId);setMem(c);void c.load();return()=>c.dispose();},[card,s.agentId]);
 const m=useSyncExternalStore(mem?.subscribe??noop,mem?.getSnapshot??none,mem?.getSnapshot??none);
 // Approval requests this agent sent (owner only; the server checks again). A failed read only leaves them out.
 const owner=card.client.getSnapshot().user?.role==='owner',[asked,setAsked]=useState<ApprovalActivity[]|null>(null);
 useEffect(()=>{if(!owner){setAsked([]);return;}const abort=new AbortController();setAsked(null);agentApprovals(card.client as never,s.agentId,abort.signal).then(list=>{if(!abort.signal.aborted)setAsked(approvalActivity(list));},()=>{if(!abort.signal.aborted)setAsked([]);});return()=>abort.abort();},[card,s.agentId,owner]);
 type Item={key:string;at:string;icon:UiIconName;tone:string;title:string;text:string;approvalId?:string};
 const items:Item[]=mergeTimeline<Item>((m?.handoffs??[]).map(h=>({key:`h${h.id}`,at:h.createdAt,icon:(h.kind==='conversation'?'note':'board') as UiIconName,tone:h.kind==='conversation'?'blue':'teal',title:tr('agent-card.workNote', { value: h.kind==='conversation'?tr('agent-card.chatWord'):tr('agent-card.boardTaskWord') }),text:handoffLine(h)||tr('agent-card.noSummaryRecorded')})),
  (s.versions??[]).map(v=>({key:`v${v.version}`,at:v.createdAt??'',icon:'smile' as UiIconName,tone:'purple',title:tr('agent-card.personalityVersion', { version: String(v.version), value: v.version===s.persona?.version?tr('agent-card.nowSuffix'):'' }),text:v.note||(v.source==='seed'?tr('agent-card.firstVersion'):tr('agent-card.personalitySaved'))})),asked??[]);
 const reading=!m||m.phase==='loading'||m.phase==='idle';
 const body=(i:Item)=><span><span>{i.title}</span><small dir="auto">{i.text}</small></span>;
 return <div className="ag-part ag-activity"><h3>{tr('agent-card.activity')}</h3>
  {m&&m.handoffs===null&&!reading&&<p role="status">{tr('agent-card.workNotesCouldNotBe')} <button type="button" className="link-button" onClick={()=>void mem?.load()}>{tr('agent-card.tryAgain')}</button></p>}
  {!s.versions&&<p role="status">{tr('agent-card.personalityChangesCouldNotBe')} <button type="button" className="link-button" onClick={()=>void card.openTab('activity')}>{tr('agent-card.tryAgain')}</button></p>}
  {items.length?<ol className="ag-timeline">{items.map(i=><li key={i.key}><span className="ag-when">{when(i.at)}</span><span className="ag-dot" data-tone={i.tone}><UiIcon name={i.icon} size={14}/></span>{i.approvalId&&onOpenApprovals?<button type="button" className="link-button ag-activity-open" title={tr('agent-card.openInApprovals')} onClick={onOpenApprovals}>{body(i)}</button>:body(i)}</li>)}</ol>:<p className="ag-muted" role="status">{reading?tr('agent-card.readingActivity'):tr('agent-card.nothingHasHappenedWithThis')}</p>}
 </div>;
}

const noop = () => () => {};
const none = () => undefined;
