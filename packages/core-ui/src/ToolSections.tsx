import {SkillsDesk} from './SkillsDesk';
// Skills, MCP connections and Terminal as sections of their own (board M33
// L3–L5): each owns the sidebar, and each lists what the computer scan found
// for it ("Found on this computer"): skills, MCP servers, SSH hosts. Added
// skills and servers start off; SSH shows host names only, never keys.
import { blockedReason } from './skill-display';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { SessionClient } from './session';
import { DiscoveryController, STATE_LABEL } from './discovery-controller';
import type { DiscoveryKind } from './discovery-contract.js';
import {SkillFoundPlace} from './SkillFoundPlace';
import { McpLibrary } from './McpLibrary';
import { McpConnectionDialogs } from './McpWorkspace';
import { McpFoundPlace, useFoundMcp } from './McpFound';
import type { Connector } from './connectors-contract.js';
import { useRef } from 'react';
import { ConnectorsController } from './connectors';
import { isProblem, type McpFilter } from './mcp-desktop';
import { UiIcon } from './ui-icons';
import type { UiIconName } from './ui-icons';
import { IconButton } from './desktop-ui';
import { tr, trn } from './i18n';

type Place = { key: string; icon: UiIconName; label: string; badge?: number };

/** A section's sidebar (rendered into the shell's sidebar when it has a slot). */
function SectionSidebar({ title, places, current, onPick }: { title: string; places: Place[]; current: string; onPick: (key: string) => void }) {
  return <nav className="dk-sidebar" aria-label={tr('tool.titlePlaces', { title: String(title) })}>
    <p className="section-label dk-label"><span>{title}</span></p>
    {places.map(p => <button key={p.key} type="button" className="nav-item dk-place" title={p.label} aria-current={current === p.key ? 'page' : undefined} onClick={() => onPick(p.key)}>
      <UiIcon name={p.icon} size={15}/><span className="dk-place-name">{p.label}</span>{p.badge ? <span className="dk-badge-pill">{p.badge}</span> : null}
    </button>)}
  </nav>;
}
function Section({ slot, active, sidebar, children, label }: { slot?: HTMLElement | null; active: boolean; sidebar: ReactNode; children: ReactNode; label: string }) {
  return <section className="dk-mem" aria-label={label} data-inline-sidebar={slot ? undefined : 'true'}>
    {slot ? (active ? createPortal(sidebar, slot) : null) : sidebar}
    <div className="dk-content">{children}</div>
  </section>;
}
function useDiscovery(client: SessionClient, active: boolean) {
  const [c, setC] = useState<DiscoveryController>();
  useEffect(() => { const x = new DiscoveryController(client); setC(x); return () => x.dispose(); }, [client]);
  useEffect(() => { if (active && c && c.getSnapshot().phase === 'idle') void c.load(); }, [active, c]);
  return c;
}
const fresh = (c: DiscoveryController | undefined, kind: DiscoveryKind) => (c?.getSnapshot().view?.items ?? []).filter(i => i.kind === kind && (i.state === 'new' || i.state === 'changed')).length;

/** Found on this computer for one kind: a quiet list, the selected one beside it with Add (off) and Don't show again. */
export function FoundOnComputer({ c, kind }: { c: DiscoveryController; kind: DiscoveryKind }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  if (s.phase === 'error') return <div className="dk-empty"><p>{s.notice ?? tr('tool.theScanCouldNotBe')}</p><button type="button" onClick={() => void c.load()}>{tr('tool.tryAgain')}</button></div>;
  if (s.phase !== 'ready' || !s.view) return <p className="dk-empty" role="status">{tr('tool.readingWhatTheScanFound')}</p>;
  const items = s.view.items.filter(i => i.kind === kind && i.state !== 'ignored');
  const root = (id: string | null) => s.view?.roots.find(r => r.id === id)?.name ?? tr('tool.thisComputer');
  const word = kind === 'skill' ? tr('tool.skillsWord') : kind === 'mcp' ? tr('tool.mcpServersWord') : tr('tool.sshHostsWord');
  const p = s.preview && s.preview.kind === kind ? s.preview : null;
  return <div className="dk-split">
    <div className="dk-list" role="listbox" aria-label={tr('tool.foundOnThisComputer', { word: String(word) })}>
      <div className="dk-list-bar"><span className="fine-print">{tr('tool.fromTheSameScanAs')}</span><span className="dk-toolbar-gap"/><IconButton icon="refresh" label={tr('tool.scanNow')} disabled={s.scanning} onClick={() => void c.scan()}/></div>
      {s.result && <p className="dk-inline-ok" role="status">{s.result}</p>}
      {s.notice && <p className="dk-inline-notice" role="alert">{s.notice}</p>}
      {!items.length && <div className="dk-empty"><p>{trn('tool.noFoundYetAllowMore', { word: word })}</p></div>}
      {items.map(i => <div key={i.id} className="dk-row" role="option" aria-selected={p?.id === i.id || s.previewLoading === i.id} onClick={() => void c.open(i.id)}>
        <span className="dk-row-icon"><UiIcon name={kind === 'skill' ? 'file' : kind === 'mcp' ? 'tool' : 'terminal'} size={14}/></span>
        <span className="dk-row-text"><span className="dk-row-main">{i.name}</span><span className="dk-row-sub">{root(i.rootId)} · {i.from}{i.state !== 'imported' ? ` · ${STATE_LABEL[i.state].toLowerCase()}` : tr('tool.added')}</span></span>
      </div>)}
    </div>
    <aside className="dk-split-detail" aria-label={tr('tool.selected')}>{!p ? <p className="dk-empty">{s.previewLoading ? tr('tool.opening') : tr('tool.selectOneToSeeIt')}</p> : <div className="dk-insp">
      <div className="dk-insp-head"><UiIcon name={kind === 'skill' ? 'file' : kind === 'mcp' ? 'tool' : 'terminal'} size={20}/><div><h3>{p.name}</h3><p className="fine-print">{kind === 'skill' ? tr('tool.skill') : kind === 'mcp' ? tr('tool.mcpServer') : tr('tool.sshHost')} from {p.from}</p></div></div>
      {kind === 'ssh' ? <p className="fine-print">{tr('tool.hostUserAndPortOnly')}</p> : <pre className="dk-preview" dir="auto">{p.text.slice(0, 4000)}{p.truncated ? '\n…' : ''}</pre>}
      {kind === 'mcp' && p.secrets.length > 0 && <div className="dk-ask"><p>{tr('tool.itHasAKeySave')}</p>
        <div className="dk-segmented" role="group" aria-label={tr('tool.theKey')}>{(['credentials', 'leave'] as const).map(v => <button key={v} type="button" aria-pressed={s.secret === v} onClick={() => c.setSecret(v)}>{v === 'credentials' ? tr('tool.credentials') : tr('tool.leaveIt')}</button>)}</div></div>}
      {p.blocked && <p className="dk-inline-notice">{blockedReason(p.blocked)}</p>}
      <div className="actions">
        <button type="button" onClick={() => void c.ignore(p.id, true)}>{tr('tool.donTShowAgain')}</button>
        {p.state === 'imported' ? <button type="button" onClick={() => void c.remove(p.id)}>{tr('tool.takeOut')}</button>
          : <button type="button" className="primary" disabled={s.busy || !!p.blocked} onClick={() => void c.importOpen()}>{kind === 'ssh' ? tr('tool.addHost') : 'Add (off)'}</button>}
      </div>
      <p className="fine-print">{kind === 'skill' ? tr('tool.addedSkillsStartOffTurn') : kind === 'mcp' ? tr('tool.newMcpToolsStayOff') : tr('tool.addedHostsAreUsedOnly')}</p>
    </div>}</aside>
  </div>;
}

function Toolbar({ title, sub }: { title: string; sub?: string }) {
  return <header className="dk-toolbar"><div className="dk-title"><h2>{title}</h2>{sub && <span className="dk-sub">{sub}</span>}</div></header>;
}

/** Skills (boards SK1–SK4): its own sidebar of places, built in SkillsDesk. */
export function SkillsSection({client,active,slot,onOpenAgents}:{client:SessionClient;active:boolean;slot?:HTMLElement|null;onOpenAgents?:()=>void}){
 return <SkillsDesk client={client} active={active} slot={slot} onOpenAgents={onOpenAgents}/>;
}
/** In Settings (`nav` given) the places are nested rows under "MCP connections" in the Settings sidebar and the search sits above the list. */
export function McpSection({ client, active, slot, nav, onOpenAgents, openId }: { client: SessionClient; active: boolean; slot?: HTMLElement | null; nav?: HTMLElement | null; onOpenAgents?:()=>void; openId?:string }) {
  // MC1: one sidebar for the section: search, connection places, then where to add from. Publisher sources open as a sheet from the ⋯ menu.
  const [place,setPlace]=useState('all'),[query,setQuery]=useState(''),search=useRef<HTMLInputElement>(null),[opened,setOpened]=useState(openId);
  // "Manage in MCP connections" from Apps opens that connection in the full list.
  useEffect(()=>{if(openId){setPlace('all');setOpened(openId);}},[openId]);
  const [setup,setSetup]=useState<Connector|'new'|null>(null),[remove,setRemove]=useState<Connector|null>(null);
  const [c]=useState(()=>new ConnectorsController(client)),s=useSyncExternalStore(c.subscribe,c.getSnapshot,c.getSnapshot);
  // MCP-ONE-01: one "Found, not added" place for every other app, project and Store app (MO2a).
  const found=useFoundMcp(client,active);
  const needs=s.servers.filter(isProblem).length;
  const row=(p:Place)=><button key={p.key} type="button" className="nav-item dk-place" title={p.label} aria-current={place===p.key?'page':undefined} onClick={()=>setPlace(p.key)}><UiIcon name={p.icon} size={15}/><span className="dk-place-name">{p.label}</span>{p.badge?<span className="dk-badge-pill" aria-label={tr('tool.needYou', { badge: String(p.badge) })}>{p.badge}</span>:null}</button>;
  const show:Place[]=[{key:'all',icon:'link',label:tr('tool.allConnections')},{key:'on',icon:'check',label:tr('tool.on')},{key:'off',icon:'stop',label:tr('tool.off')},{key:'problem',icon:'alert',label:tr('tool.needsYou'),badge:needs}];
  const add:Place[]=[{key:'found',icon:'search',label:tr('tool.foundNotAdded'),badge:found.fresh}];
  const places=[...show,...add];
  const sidebar=<nav className="dk-sidebar mcp-places" aria-label={tr('tool.mcpConnectionsPlaces')}>
    <p className="section-label dk-label"><span>{tr('tool.mcpConnections')}</span></p>
    <label className="dk-search"><UiIcon name="search" size={13}/><input ref={search} type="search" aria-label={tr('tool.searchConnections')} placeholder={tr('tool.search')} value={query} onChange={e=>setQuery(e.target.value)}/></label>
    {show.map(row)}
    {add.map(row)}
  </nav>;
  const body=place==='found'?<><McpFoundPlace client={client} found={found} controller={c} query={query} onAdded={()=>c.load()} onOpen={id=>{setOpened(id);setPlace('all');}} onAddByHand={()=>setSetup('new')}/>
    <McpConnectionDialogs c={c} setup={setup} onSetup={setSetup} remove={remove} onRemove={setRemove} onSaved={id=>{setOpened(id);setPlace('all');}} onRemoved={()=>{}}/></>
   :<McpLibrary client={client} active={active} controller={c} query={query} searchRef={search} openId={opened} filter={(['on','off','problem'].includes(place)?place:'all') as McpFilter} view="connections" onDiscover={()=>setPlace('found')} onOpenAgents={onOpenAgents}/>;
  if(nav!==undefined){
    const nested=(p:Place)=><button key={p.key} type="button" className="nav-item dk-place" data-nested title={p.label} aria-current={place===p.key?'page':undefined} onClick={()=>setPlace(p.key)}><span className="dk-place-name">{p.label}</span>{p.badge?<span className="dk-badge-pill" aria-label={tr('tool.needYou', { badge: String(p.badge) })}>{p.badge}</span>:null}</button>;
    return <section className="dk-mem mcp-in-settings" aria-label={tr('tool.mcpConnections')}>
      {nav&&active?createPortal(<>{places.map(nested)}</>,nav):null}
      <div className="dk-content">{<div className="mcp-settings-search"><label className="dk-search"><UiIcon name="search" size={13}/><input ref={search} type="search" aria-label={tr('tool.searchConnections')} placeholder={tr('tool.searchConnections')} value={query} onChange={e=>setQuery(e.target.value)}/></label></div>}{body}</div>
    </section>;
  }
  return <Section slot={slot} active={active} label={tr('tool.mcpConnections')} sidebar={sidebar}>{body}</Section>;
}
export function TerminalSection({ client, active, slot, onOpenTerminal }: { client: SessionClient; active: boolean; slot?: HTMLElement | null; onOpenTerminal: () => void }) {
  const [place, setPlace] = useState('sessions');
  const c = useDiscovery(client, active);
  useSyncExternalStore(c?.subscribe ?? (() => () => {}), c?.getSnapshot ?? (() => null), c?.getSnapshot ?? (() => null));
  const places: Place[] = [{ key: 'sessions', icon: 'terminal', label: tr('tool.sessions') }, { key: 'found', icon: 'search', label: tr('tool.savedSshHosts'), badge: fresh(c, 'ssh') }];
  return <Section slot={slot} active={active} label={tr('tool.terminal')} sidebar={<SectionSidebar title={tr('tool.terminal')} places={places} current={place} onPick={setPlace}/>}>
    <Toolbar title={place === 'found' ? tr('tool.savedSshHosts') : tr('tool.terminalSessions')} sub={place === 'found' ? tr('tool.sshHostsFromConfig') : tr('tool.runsAlongsideConversation')}/>
    <div className="dk-body">{place === 'found' ? (c ? <FoundOnComputer c={c} kind="ssh"/> : null)
      : <div className="dk-empty"><UiIcon name="terminal" size={22}/><p>{tr('tool.theTerminalOpensBesideThe')}</p><button type="button" className="primary" onClick={onOpenTerminal}>{tr('tool.openTheTerminal')}</button></div>}</div>
  </Section>;
}
