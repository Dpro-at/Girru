import { useEffect, useState, useSyncExternalStore } from 'react';
import { AgentCardController, TOOL_GROUPS, readable, toolGroup, toolGroupLabel } from './agent-card';
import { CATEGORY } from './AgentCard';
import { permissionCategories, riskyCategories } from './hire-contract.js';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import { tr } from './i18n';

/**
 * The chat's agent at a glance: its tools grouped by kind (connectors too),
 * what it may do on its own, and the memory it can read. Every switch saves
 * to the agent right away; risky "allow" asks for a second click.
 */
export function AgentPanel({ client, agentId, onAddConnector, expandedAccess = false, part }: { client: SessionClient; agentId: string; onAddConnector?: () => void; expandedAccess?: boolean; part?: 'actions'|'tools'|'memory' }) {
  const [card, setCard] = useState<AgentCardController | null>(null);
  useEffect(() => {
    if (!agentId) { setCard(null); return; }
    const c = new AgentCardController(client, agentId, expandedAccess?'permissions':'memory'); setCard(c); void c.load();
    return () => c.dispose();
  }, [client, agentId, expandedAccess]);
  if (!card) return null;
  return <AgentPanelBody card={card} onAddConnector={onAddConnector} expandedAccess={expandedAccess} part={part}/>;
}

export function AgentPanelBody({ card, onAddConnector, expandedAccess = false, part }: { card: AgentCardController; onAddConnector?: () => void; expandedAccess?: boolean; part?: 'actions'|'tools'|'memory' }) {
  const s = useSyncExternalStore(card.subscribe, card.getSnapshot, card.getSnapshot);
  const [open, setOpen] = useState<string | null>(null);
  const [risky, setRisky] = useState(false);
  if (s.phase === 'error') return <section className="panel-card"><h3>{tr('agent.agent')}</h3><p className="muted">{s.notice ?? tr('agent.theAgentCouldNotBe')}</p></section>;
  const g = s.grants, granted = new Set(s.grantDraft ?? []), perms = s.permissionDraft;
  const save = async () => { if (card.riskyAllowed()) { setRisky(true); return; } await card.savePermissions(); };
  const groups = TOOL_GROUPS.map(name => ({ name, tools: (g?.available ?? []).filter(t => toolGroup(t.name) === name) })).filter(x => x.tools.length || x.name === 'Connectors');
  const on = (g?.available ?? []).filter(t => granted.has(t.name)).length;
  const memories = s.memories?.filter(m => readable(m, perms)).length;
  const busy = s.phase === 'saving' || s.phase === 'loading';
  if(expandedAccess&&s.phase==='ready'&&(!g||!perms))return <section className="panel-card"><p role="status">{tr('agent.permissionsCouldNotBeRead')}</p><button onClick={()=>void card.load()}>{tr('agent.tryAgain')}</button></section>;
  return <>
    {(!part||part==='tools')&&<section className="panel-card" aria-label={tr('agent.skillsAndTools')}>
      <h3>{tr('agent.skillsAndTools')} <span className="panel-count">{g ? tr('agent.ofOn', { on: String(on), length: String(g.available.length) }) : ''}</span></h3>
      {!g ? <p className="muted">{tr('agent.loading')}</p> : <ul className="panel-groups">{groups.map(({ name, tools }) => {
        const n = tools.filter(t => granted.has(t.name)).length;
        const allowed = tools.filter(t => t.allowedByServer);
        if (name === 'Connectors' && !tools.length) return <li key={name} className="panel-group"><span className="panel-group-name"><UiIcon name="globe" size={12}/>{tr('agent.connectors')}</span>{onAddConnector ? <button type="button" className="link-button" onClick={onAddConnector}>{tr('agent.addAConnector')}</button> : <span className="muted">{tr('agent.noneYet')}</span>}</li>;
        return <li key={name} className="panel-group" data-open={open === name || undefined}>
          <button type="button" className="panel-group-name" aria-expanded={open === name} onClick={() => setOpen(open === name ? null : name)}>{toolGroupLabel(name)}<span className="muted">{n}/{tools.length}</span></button>
          <label className="switch" title={n ? tr('agent.turnOff', { toLowerCase: String(name.toLowerCase()) }) : tr('agent.turnOn', { toLowerCase: String(name.toLowerCase()) })}>
            <input type="checkbox" checked={n > 0} disabled={busy || !allowed.length} aria-label={tr('agent.nameTools', { name: String(name) })}
              onChange={e => { card.setTools(tools.map(t => t.name), e.target.checked); void save(); }}/><span aria-hidden="true"/></label>
          {open === name && <ul className="panel-tools">{tools.map(t => <li key={t.name}>
            <label title={t.description}><input type="checkbox" checked={granted.has(t.name)} disabled={busy || (!t.allowedByServer && !granted.has(t.name))}
              onChange={() => { card.toggleTool(t.name); void save(); }}/><span dir="ltr">{t.name.replace(/^mcp(?::|__)/, '').replace(/__/, ' · ')}</span>{t.requiresApproval && <small className="muted">{tr('agent.asksFirst')}</small>}</label></li>)}</ul>}
        </li>;
      })}</ul>}
    </section>}
    {(!part||part==='actions')&&<details open={expandedAccess||undefined} className="panel-card panel-advanced" aria-label={tr('agent.whatTheAgentMayDo')}><summary><UiIcon name="shield" size={14}/>{tr('agent.permissions')}</summary>
      <h3>{tr('agent.permissions')}</h3>{expandedAccess&&<button className="security-ask-all" disabled={busy||!perms} onClick={()=>{for(const category of permissionCategories)card.setMode(category,'ask');setRisky(false);void card.savePermissions();}}><UiIcon name="shield" size={14}/>{tr('agent.askMeForAllCategories')}</button>}
      {!perms ? <p className="muted">{tr('agent.loading')}</p> : <ul className="panel-modes">{permissionCategories.map(c => <li key={c}>
        <span>{CATEGORY[c] ?? c}</span>
        <select aria-label={CATEGORY[c] ?? c} value={perms.modes[c] ?? 'ask'} disabled={busy} data-mode={perms.modes[c] ?? 'ask'}
          onChange={e => { card.setMode(c, e.target.value); void save(); }}>
          <option value="off">{tr('agent.off')}</option><option value="ask">{tr('agent.askMe')}</option><option value="allow">{tr('agent.allowed')}</option>
        </select></li>)}</ul>}
      {risky && <p className="panel-confirm" role="alert">{tr('agent.allow')} {riskyCategories.filter(c => perms?.modes[c] === 'allow').map(c => (CATEGORY[c] ?? c).toLowerCase()).join(', ')} {tr('agent.withoutAsking')}
        <button type="button" className="link-button danger" onClick={() => { setRisky(false); void card.savePermissions(true); }}>{tr('agent.yesAllow')}</button>
        <button type="button" className="link-button" onClick={() => { setRisky(false); void card.load(); }}>{tr('agent.cancel')}</button></p>}
    </details>}
    {(!part||part==='memory')&&<details open={part==='memory'||undefined} className="panel-card panel-advanced" aria-label={tr('agent.agentMemory')}><summary><UiIcon name="brain" size={14}/>{tr('agent.memoryAccess')}</summary>
      <h3>{tr('agent.memory')}</h3>
      {!perms ? <p className="muted">{tr('agent.loading')}</p> : <>
        {memories!==undefined&&<p className="panel-memory">{memories} {memories===1?'memory':'memories'} {tr('agent.itCanRead')}</p>}
        <p className="muted">{tr('agent.reads')} {perms.memoryRead.join(', ') || 'nothing'} {tr('agent.writes')} {perms.memoryWrite.join(', ') || 'nothing'}{perms.sharedMemory ? tr('agent.sharesWithTheTeam') : ''}</p>
      </>}
    </details>}
    {(s.saved || (s.notice && s.phase !== 'loading')) && <p className={s.notice ? 'panel-notice error' : 'panel-notice'} role="status">{s.notice ?? s.saved}</p>}
  </>;
}
