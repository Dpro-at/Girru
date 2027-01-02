import {defaultLibraryId} from './personality-library';
import {PersonalityFaces} from './AgentPersonalityLibrary';
import {libraryRpc,P,type Entry} from './personality-library';
import {DepartmentTile} from './StaffDirectory';
import {IconButton} from './desktop-ui';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {ROLE_CARDS} from './agent-look';
import { AgentWorksOn } from './AgentWorksOn';
import {SpecialtyLibrary} from './SpecialtyLibrary';
import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  allCategories, allDrawerKinds, allRoles, careLevels, careOf, categoryLabel, drawerKindLabel, isRisky, memoryTool, modeLabel,
  normalizedDepartment, normalizedName, roleLabel,
} from './hire';
import type { Care, HireController, Permissions, Tool } from './hire';
import { initial } from './memory-desktop';
import { tr, trn } from './i18n';

const phaseLabel: Record<string, string> = {
  editing: 'agent.hirePhaseEditing', creating: 'agent.hirePhaseCreating', loading: 'agent.hirePhaseLoading', saving: 'agent.phaseSaving',
  done: 'agent.hirePhaseDone', error: 'agent.phaseError', unknown: 'agent.hirePhaseUnknown', denied: 'agent.hirePhaseDenied',
};
const careIcon: Record<Care, UiIconName> = { careful: 'shield', normal: 'check', trusted: 'star' };
const askWords: Record<string, string> = { browser: 'agent.askBrowsing', network: 'agent.askGoingOnline', message: 'agent.askSending', delete: 'agent.askDeleting', install: 'agent.askInstalling', money: 'agent.askSpending', settings: 'agent.askChangingSettings' };

/** AG4a: one sheet for a new agent; permissions remain reviewable after creation. */
export function HireAgent({ controller, onClose, onOpen, onHired }: { controller: HireController; onClose: () => void; onOpen?: (agentId: string) => void; onHired?: (agent: { id: string; name: string }) => void }) {
  const [templateMode,setTemplateMode]=useState(false);
  const [suggestingName,setSuggestingName]=useState(false);
  const [personaName,setPersonaName]=useState('');
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const busy = ['creating', 'loading', 'saving'].includes(s.phase);
  const locked = !s.owner || busy || !!s.agent;
  const d = s.draft;
  const stuck = busy || s.phase === 'unknown';
  const memory = s.tools.filter(t => memoryTool(t.name));
  const other = s.tools.filter(t => !memoryTool(t.name));
  const named = s.agent?.name ?? normalizedName(d.name);
  const who = named || tr('agent.theNewAgent');
  // FR4b: once hired, the sheet closes and the team list selects the new agent with an Undo notice.
  useEffect(() => { if (s.phase === 'done' && s.agent && onHired) onHired({ id: s.agent.id, name: s.agent.name ?? who }); }, [s.phase, s.agent?.id]);
  const care = careOf(s.permissions) ?? 'careful';
  const asks = s.permissions ? allCategories.filter(c => s.permissions!.modes[c] === 'ask').map(c => askWords[c] ? tr(askWords[c]) : c) : [];
  const risky = controller.riskyAllowed();
  const chooseCare = (value: Care) => { if (!controller.getSnapshot().permissions) controller.go('care'); controller.applyCare(value); };
  const hire = () => { if (!controller.getSnapshot().permissions) controller.go('care'); void controller.hire(); };
  const suggestName = async (replaceCurrent = false) => {
    if (suggestingName || locked) return;
    setSuggestingName(true);
    try {
      const response = await controller.client.request({method:'POST',path:'/api/agents/name-suggestion',body:{language:'en',exclude:d.name?[d.name]:[]}} as never);
      const raw = (response.body as {name?:unknown}|null)?.name;
      const safe = typeof raw === 'string' ? normalizedName(raw) : null;
      const currentName = controller.getSnapshot().draft.name;
      if (response.status === 200 && safe && (!currentName || (replaceCurrent && currentName === d.name))) controller.edit({name:safe});
    } catch { /* Keep the editable form available when suggestions are offline. */ }
    finally { setSuggestingName(false); }
  };
  useEffect(() => { if (!d.name && !s.agent) void suggestName(); }, [controller]);
  return <section aria-label={tr('agent.hireAnAgent')} className="hire ag-hire">
    <div className="hire-head">
      <h3>{tr('agent.hireAnAgent')}</h3>
      {!s.agent && s.owner && <button type="button" className="link-button" disabled={locked} aria-pressed={templateMode} onClick={() => setTemplateMode(v => !v)}>{templateMode ? tr('agent.fillItInMyself') : tr('agent.aSpecialty')}</button>}
      <IconButton icon="close" label={tr('agent.close')} disabled={busy} onClick={onClose}/>
    </div>
    {(s.notice || busy || s.phase === 'error' || s.phase === 'unknown') && <p role="status" className="ag-muted">{s.notice ?? (Object.hasOwn(phaseLabel, s.phase) ? tr(phaseLabel[s.phase]) : s.phase)}</p>}

    {templateMode && !s.agent && <SpecialtyLibrary client={controller.client} hire onHired={onClose}/>}
    {!templateMode && !s.agent && <div className="ag-hire-one-page">
      <aside className="ag-hire-preview" aria-label={tr('agent.agentPreview')}>
        <span className="team-avatar" aria-hidden="true">{initial(named)}</span>
        <strong>{named || tr('agent.nameChosenWhenHired')}</strong>
        <span>{roleLabel[d.role]}{normalizedDepartment(d.department) ? ` · ${normalizedDepartment(d.department)}` : ''}</span>
        {personaName && <span className="badge">{personaName}</span>}
        <span className="badge"><UiIcon name="shield" size={13}/> {tr('agent.careful')}</span>
      </aside>
      <div className="hire-form">
        <label>{tr('agent.whatShouldThisAgentDo')}<textarea value={d.description} maxLength={500} disabled={locked} placeholder={tr('agent.describeTheWorkYouWant')} onChange={e => controller.edit({ description: e.target.value })}/></label>
        <label className="ag-hire-name-field">{tr('agent.name')}<input value={d.name} maxLength={80} disabled={locked} placeholder={suggestingName?tr('agent.choosingAName'):tr('agent.chooseAName')} onChange={e => controller.edit({ name: e.target.value })}/><button type="button" className="tool" disabled={locked||suggestingName} aria-label={tr('agent.suggestAnotherName')} title={tr('agent.suggestAnotherName')} onClick={()=>void suggestName(true)}><UiIcon name="refresh" size={14}/></button></label>
        <div role="radiogroup" aria-label={tr('agent.job')} className="ag-roles ag-role-segmented">
          {allRoles.map(r => { const c = ROLE_CARDS.find(x => x.key === r); return <label key={r} className="ag-role" data-on={d.role === r || undefined}>
            <input type="radio" name="hire-role" aria-label={roleLabel[r]} checked={d.role === r} disabled={locked} onChange={() => controller.edit({ role: r })}/>
            <UiIcon name={c?.icon ?? 'star'} size={16}/><b>{roleLabel[r]}</b>
          </label>; })}
        </div>
        <label>{tr('agent.department2')}<span className="ag-picker"><DepartmentTile department={normalizedDepartment(d.department) || null} size={20}/><input value={d.department} maxLength={64} disabled={locked} placeholder={tr('agent.chooseADepartment')} onChange={e => controller.edit({ department: e.target.value })}/></span></label>
        <section className="ag-hire-personality" aria-label={tr('agent.personality')}><h4>{tr('agent.personality')}</h4>
          <PersonalityChips client={controller.client} value={d.libraryPersonality?.id} disabled={locked} autoPick={defaultLibraryId(d.role, d.department)} onName={setPersonaName} onPick={entry => controller.edit({ libraryPersonality: { id: entry.id, revision: entry.revision } })}/>
        </section>
        <fieldset className="ag-hire-care"><legend>{tr('agent.howCareful')}</legend><div role="radiogroup" aria-label={tr('agent.howCareful')} className="ag-care">{careLevels.map(c => <label key={c.key} className="ag-role" data-on={care === c.key || undefined}>
          <input type="radio" name="hire-care" aria-label={c.title} checked={care === c.key} disabled={stuck} onChange={() => chooseCare(c.key)}/><UiIcon name={careIcon[c.key]} size={14}/><b>{c.title}</b>
        </label>)}</div><p className="fine-print">{careLevels.find(c => c.key === care)?.text}</p></fieldset>
        <div className="hire-actions"><button type="button" disabled={busy} onClick={onClose}>{tr('agent.cancel')}</button><button type="button" className="primary" disabled={locked || s.phase === 'unknown'} onClick={hire}>{named ? <>{trn('agent.hire', { bdi: <bdi>{named}</bdi> })}</> : tr('agent.hireAgent')}</button></div>
      </div>
    </div>}

    {s.agent && s.phase !== 'done' && <div className="hire-form">
      <p>{trn('agent.wasCreatedReviewItsPermissions', { bdi: <bdi>{who}</bdi> })}</p>
      {s.permissions && <div role="radiogroup" aria-label={tr('agent.howCareful')} className="ag-care">{careLevels.map(c => <label key={c.key} className="ag-role" data-on={care === c.key || undefined}>
        <input type="radio" name="hire-care" aria-label={c.title} checked={care === c.key} disabled={stuck} onChange={() => controller.applyCare(c.key)}/><UiIcon name={careIcon[c.key]} size={18}/><b>{c.title}</b><small>{c.text}</small></label>)}</div>}
      <details className="ag-details"><summary>{tr('agent.permissionsMemoryProjectsAndTools')}</summary>
        {s.permissions && <MemoryScope controller={controller} p={s.permissions} disabled={stuck}/>}
        {s.permissions && <ModeTable controller={controller} p={s.permissions} confirm={s.confirmRisky} disabled={stuck}/>}
        <ToolList tools={memory} selected={s.selected} disabled={stuck} onToggle={t => controller.toggle(t)} empty={tr('agent.noMemoryToolsOnThis')}/>
        {s.agent && <AgentWorksOn client={controller.client} agentId={s.agent.id} agentName={who}/>}
        <ToolList tools={other} selected={s.selected} disabled={stuck} onToggle={t => controller.toggle(t)} empty={tr('agent.noOtherToolsOnThis')}/>
      </details>
      {risky.length > 0 && <label className="check hire-risky"><input type="checkbox" checked={s.confirmRisky} onChange={e => controller.setConfirmRisky(e.target.checked)}/> {tr('agent.iUnderstandThat')} {risky.map(c => categoryLabel[c].toLowerCase()).join(', ')} {tr('agent.willRunWithoutAskingMe')}</label>}
      {s.permissions && <p className="ag-summary">{trn('agent.willBeA', { bdi: <bdi>{who}</bdi>, value: roleLabel[d.role] })}{normalizedDepartment(d.department) ? tr('agent.inDepartment', { department: String(normalizedDepartment(d.department)) }) : ''}{asks.length ? tr('agent.andWillAskYouBefore', { join: String(asks.join(', ')) }) : tr('agent.andWillWorkOnIts')}.</p>}
      <div className="hire-actions">{s.phase === 'unknown'
        ? <button type="button" className="primary" disabled={busy} onClick={() => void controller.reconcile()}>{tr('agent.readPermissionsAgain')}</button>
        : <button type="button" className="primary" disabled={busy || !s.permissions || s.grantsVersion === undefined} onClick={() => void controller.hire()}>{tr('agent.savePermissions')}</button>}
      </div>
    </div>}
    {s.phase === 'done' && <div className="hire-form"><p>{trn('agent.joinedYourTeam', { bdi: <bdi>{who}</bdi> })}</p><div className="hire-actions">
      <button type="button" onClick={() => controller.restart()}>{tr('agent.hireAnother')}</button>
      {onOpen && s.agent ? <button type="button" className="primary" onClick={() => onOpen(s.agent!.id)}>{trn('agent.open', { bdi: <bdi>{who}</bdi> })}</button> : <button type="button" className="primary" onClick={onClose}>{tr('agent.backToTeam')}</button>}
    </div></div>}
    {s.phase === 'error' && s.agent && s.grantsVersion === undefined && <div className="hire-actions"><button type="button" disabled={busy} onClick={() => void controller.reloadTools()}>{tr('agent.readPermissionsAgain')}</button></div>}
  </section>;
}

function ToolList({ tools, selected, disabled, onToggle, empty }: { tools: readonly Tool[]; selected: readonly string[]; disabled: boolean; onToggle: (name: string) => void; empty: string }) {
  if (!tools.length) return <p className="fine-print">{empty}</p>;
  return <ul className="hire-tools" aria-label={tr('agent.tools')}>{tools.map(t => {
    const on = selected.includes(t.name);
    const off = !t.allowedByServer && !on;
    return <li key={t.name}>
      <label className="check hire-tool">
        <input type="checkbox" aria-label={t.name} checked={on} disabled={disabled || off} onChange={() => onToggle(t.name)}/>
        <span className="hire-tool-text">
          <code>{t.name}</code>
          {t.requiresApproval && <span className="badge">{tr('agent.asksYouFirst')}</span>}
          {!t.allowedByServer && <span className="badge">{tr('agent.offOnThisServer2')}</span>}
          {t.description && <small>{t.description}</small>}
        </span>
      </label>
    </li>;
  })}</ul>;
}

/** CORE-PERMS-01: which memory drawers the agent may read and write. */
function MemoryScope({ controller, p, disabled }: { controller: HireController; p: Permissions; disabled: boolean }) {
  return <fieldset className="hire-scope" disabled={disabled}><legend>{tr('agent.memoryDrawers')}</legend>
    <table className="hire-scope-table"><thead><tr><th scope="col">{tr('agent.drawer')}</th><th scope="col">{tr('agent.read')}</th><th scope="col">{tr('agent.write')}</th></tr></thead>
      <tbody>{allDrawerKinds.map(k => {
        const read = p.memoryRead.includes(k); const write = p.memoryWrite.includes(k);
        return <tr key={k}><th scope="row">{drawerKindLabel[k]}</th>
          <td><input type="checkbox" aria-label={tr('agent.read2', { value: String(drawerKindLabel[k]) })} checked={read} onChange={e => controller.setMemory(k, { read: e.target.checked })}/></td>
          <td><input type="checkbox" aria-label={tr('agent.write2', { value: String(drawerKindLabel[k]) })} checked={write} disabled={!read} onChange={e => controller.setMemory(k, { write: e.target.checked })}/></td>
        </tr>;
      })}</tbody>
    </table>
    <label className="check"><input type="checkbox" checked={p.sharedMemory} onChange={e => controller.setShared(e.target.checked)}/> {tr('agent.maySeeMemoriesOtherAgents')}</label>
  </fieldset>;
}

/** CORE-PERMS-01: off / ask / allow per kind of tool; Allow on risky kinds needs a confirmation. */
function ModeTable({ controller, p, confirm, disabled }: { controller: HireController; p: Permissions; confirm: boolean; disabled: boolean }) {
  const risky = allCategories.filter(c => isRisky(c) && p.modes[c] === 'allow');
  return <fieldset className="hire-scope" disabled={disabled}><legend>{tr('agent.whatItMayDo')}</legend>
    <ul className="hire-modes">{allCategories.map(c => <li key={c}>
      <span>{categoryLabel[c]}{isRisky(c) && <span className="badge">{tr('agent.risky')}</span>}</span>
      <span className="hire-mode-choices" role="radiogroup" aria-label={categoryLabel[c]}>{(['off', 'ask', 'allow'] as const).map(m =>
        <label key={m} className="hire-mode"><input type="radio" name={`mode-${c}`} checked={p.modes[c] === m} onChange={() => controller.setMode(c, m)}/>{modeLabel[m]}</label>)}
      </span>
    </li>)}</ul>
    {risky.length > 0 && <p className="fine-print">{confirm ? tr('agent.confirmed') : tr('agent.needsYourConfirmationBelow')}{risky.map(c => categoryLabel[c].toLowerCase()).join(', ')}.</p>}
  </fieldset>;
}

/** FR4a: three suggested personalities as chips; More… shows the whole library. */
function PersonalityChips({ client, value, onPick, onName, disabled, autoPick }: { client: HireController['client']; value?: string; onPick: (e: Entry) => void; onName: (name: string) => void; disabled?: boolean; autoPick?: string }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [more, setMore] = useState(false);
  useEffect(() => { let live = true; void libraryRpc<{ personalities: Entry[] }>(client, 'GET', P).then(r => { if (live) setEntries(r.personalities.filter(e => !e.archived)); }).catch(() => {}); return () => { live = false; }; }, [client]);
  useEffect(() => { onName(entries.find(e => e.id === value)?.profile.name ?? ''); }, [entries, value]);
  // The suggested one is chosen at once (as the full list did).
  useEffect(() => { if (!value && autoPick) { const e = entries.find(x => x.id === autoPick); if (e) onPick(e); } }, [entries]);
  if (more) return <><PersonalityFaces client={client} value={value} disabled={disabled} autoPick={autoPick} onPick={e => { onPick(e); setMore(false); }}/><p className="fine-print">{tr('agent.personalityChangesHowTheAgent')}</p></>;
  const first = [value, autoPick].filter((x): x is string => !!x);
  const shown = [...first.map(id => entries.find(e => e.id === id)).filter((e): e is Entry => !!e), ...entries].filter((e, i, all) => all.findIndex(x => x.id === e.id) === i).slice(0, 3);
  return <div className="ag-persona-chips" role="radiogroup" aria-label={tr('agent.personality')}>
    {shown.map(e => <button key={e.id} type="button" role="radio" aria-checked={value === e.id} className="ag-persona-chip" disabled={disabled} onClick={() => onPick(e)}>{e.profile.name}</button>)}
    <button type="button" className="ag-persona-chip ag-persona-more" disabled={disabled || !entries.length} onClick={() => setMore(true)}>{tr('agent.more')}</button>
  </div>;
}
