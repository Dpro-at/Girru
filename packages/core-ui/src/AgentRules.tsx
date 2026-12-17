// RULES-01: Agents › Rules (board AgentsRules). A short list grouped by where a rule applies;
// select a rule and the inspector edits it in place (saves by itself). One main button, New rule.
// Pause, Duplicate, Earlier versions and Delete in ⋯ and the right-click menu; Delete has Undo.
// The eye shows the exact list one agent gets in one project, in order (the later one wins; with the
// STORE-MAP-01 P2 switch, strongest precedence group first and the later one wins inside a group).
import { OpenInCodeIcon, fileKeys, fileMenu, openFile } from './CodeOpen';
import { joinPath } from './code-open';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import { UiIcon } from './ui-icons';
import type { UiIconName } from './ui-icons';
import { Avatar, ContextMenu, IconButton, Notice, Popover, Sheet, useMenu } from './desktop-ui';
import type { MenuItem } from './desktop-ui';
import { DocumentEditor } from './DocumentEditor';
import { PRECEDENCE_ORDER, PRECEDENCE_TITLES, RulesController, followers, reaches, ruleGroups, ruleLine, whoWords } from './agent-rules';
import type { FilesState, GlobalFilesState, Rule, RuleAgent, RuleChange, RuleVersion, RuleWho } from './agent-rules';
import type { SessionClient } from './session';
import { tr, trn, dateLocale } from './i18n';
import { AppLogo } from './BoardTaskFile';

const NEW = 'new';
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent ?? '');
const mod = isMac ? '⌘' : 'Ctrl+';
/** INSTR-01: a suggestion Girru read from a CLAUDE.md / AGENTS.md / GEMINI.md (the server marks it; never guessed from the words). */
const fromFile = (r: Rule) => r.status === 'suggested' && r.source === 'file';
const WHERE_ICON = (r: Rule): UiIconName => (r.status === 'suggested' && r.source === 'file' ? 'file' : r.status === 'suggested' ? 'bulb' : r.who === 'agents' ? 'avatar' : r.projectId ? 'folder' : 'globe');
const WHERE_TIP = (r: Rule) => (fromFile(r) ? 'Found in an instructions file' : r.status === 'suggested' ? tr('agent-rules.suggestedByAnAgent') : r.who === 'agents' ? tr('agent-rules.chosenAgents') : r.projectId ? tr('agent-rules.oneProject') : tr('agent-rules.everywhere'));

/** CH18: open the list filtered to one project and agent (from a chat's Rules part); n repeats the same request. */
export type RulesFocus = { projectId: string | null; agentId: string | null; n: number };
/** R40: a place in Library › Rules (Everywhere, one project, Chosen agents) with its rule count. */
export type RulesPlace = { id: string; title: string; icon: UiIconName; count: number };
/** R40: the coding apps a file rule came from ("From ~/.claude/CLAUDE.md and ~/.codex/AGENTS.md"). */
export function fileApps(reason: string | null): string[] {
  const r = reason ?? '';
  return [/CLAUDE\.md|\.claude\//.test(r) && 'Claude Code', /AGENTS\.md/.test(r) && 'Codex', /GEMINI\.md|\.agents\//.test(r) && 'Gemini'].filter((x): x is string => !!x);
}
export function AgentRules({ client, agents, active, onCount, focus, place, onPlaces }: { client: SessionClient; agents: readonly RuleAgent[]; active: boolean; onCount?: (suggestions: number) => void; focus?: RulesFocus | null; /** R40 (Library): show one place; agents' ideas wait in Approvals, not here. */ place?: string | null; onPlaces?: (places: RulesPlace[]) => void }) {
  const library = place !== undefined;
  const [c] = useState(() => new RulesController(client));
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const menu = useMenu();
  const [filter, setFilter] = useState<{ agentId: string; projectId: string }>({ agentId: focus?.agentId ?? '', projectId: focus?.projectId ?? '' });
  useEffect(() => { if (focus) setFilter({ agentId: focus.agentId ?? '', projectId: focus.projectId ?? '' }); }, [focus?.n]);
  const [filtering, setFiltering] = useState(false);
  const [sees, setSees] = useState(false);
  const [history, setHistory] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (active) void c.load(); }, [active, c]);
  useEffect(() => { onCount?.(s.suggestions.length); }, [s.suggestions.length]);
  const agent = agents.find(a => a.id === filter.agentId) ?? null;
  const shown = (r: Rule) => reaches(r, agent, filter.projectId || null) && (!filter.projectId || r.projectId === filter.projectId || !r.projectId);
  const allGroups = useMemo(() => ruleGroups(s.rules.filter(shown), library ? [] : s.suggestions, s.projects), [s.rules, s.suggestions, s.projects, filter, agents, library]);
  const groups = library && place ? allGroups.filter(g => g.id === place) : allGroups;
  const placesKey = allGroups.map(g => `${g.id}:${g.title}:${g.rules.length}`).join('|');
  useEffect(() => { if (s.phase === 'ready') onPlaces?.(allGroups.map(g => ({ id: g.id, title: g.title, icon: g.icon as UiIconName, count: g.rules.length }))); }, [placesKey, s.phase]);
  const here = library && place ? allGroups.find(g => g.id === place) ?? null : null;
  const order = groups.flatMap(g => g.rules.map(r => r.id));
  const [filesFor, setFilesFor] = useState<string | null>(null);
  const filesWords = (id: string) => { const f = s.files[id]; return !f ? tr('agent-rules.filesForCodingAppsLoading') : f.upToDate ? tr('agent-rules.filesForCodingAppsUpToDate') : f.written ? tr('agent-rules.filesForCodingAppsWillUpdate') : tr('agent-rules.filesForCodingAppsNotWritten'); };
  const filesLink = (id: string) => s.files[id] || s.projects.find(p => p.id === id)?.folder ? <button type="button" className="link-button rules-files-link" title={tr('agent-rules.claudeCodeReadsClaudeMd')} onClick={() => setFilesFor(id)}><UiIcon name="file" size={11}/>{filesWords(id)}</button> : null;
  // INSTR-01: the everywhere rules also go to each coding app's own home file.
  const [globalOpen, setGlobalOpen] = useState(false);
  const g = s.globalFiles;
  const globalLink = <button type="button" className="link-button rules-files-link" title={tr('agent-rules.claudeCodeCodexAndGemini')} onClick={() => setGlobalOpen(true)}><UiIcon name="file" size={11}/>{tr('agent-rules.codingAppFiles2')}{!g ? '' : g.upToDate ? tr('agent-rules.upToDate') : g.written ? tr('agent-rules.willUpdate') : tr('agent-rules.notWritten')}</button>;
  const selected = s.selected === NEW ? null : c.find(s.selected);
  const filters = (filter.agentId ? 1 : 0) + (filter.projectId ? 1 : 0);

  const itemsFor = (r: Rule): MenuItem[] => r.locked ? [] : r.status === 'suggested'
    ? [{ label: tr('agent-rules.useThisRule'), icon: 'check', run: () => void c.decide(r.id, true) }, { label: tr('agent-rules.dismiss'), icon: 'close', run: () => void c.decide(r.id, false) }]
    : [
      { label: r.paused ? tr('agent-rules.turnOn') : tr('agent-rules.pause'), icon: r.paused ? 'play' : 'pause', shortcut: 'P', run: () => void c.change(r.id, { paused: !r.paused }) },
      { label: tr('agent-rules.duplicate'), icon: 'copy', run: () => void c.duplicate(r.id) },
      { label: tr('agent-rules.earlierVersions'), icon: 'history', disabled: r.version < 2, run: () => setHistory(r.id) },
      ...(r.shipped ? [{ label: tr('agent-rules.putBackAsItCame'), icon: 'undo' as UiIconName, disabled: r.version < 2, run: () => void c.putBack(r.id) }]
        : ['sep' as const, { label: tr('agent-rules.delete'), icon: 'trash' as UiIconName, shortcut: '⌫', danger: true, run: () => void c.remove(r.id) }]),
    ];
  const listKey = (e: ReactKeyboardEvent) => {
    const i = order.indexOf(s.selected ?? '');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = order[Math.min(order.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) c.select(n); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selected?.status === 'active' && !selected.shipped) { e.preventDefault(); void c.remove(selected.id); }
    else if (e.key.toLowerCase() === 'p' && !e.metaKey && !e.ctrlKey && selected?.status === 'active' && !selected.locked) { e.preventDefault(); void c.change(selected.id, { paused: !selected.paused }); }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && s.lastDeleted) { e.preventDefault(); void c.undo(); }
    else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'e') { e.preventDefault(); setSees(true); }
    else if ((e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) && selected) menu.at(e, itemsFor(selected));
  };
  const empty = s.phase === 'ready' && !s.rules.length && !s.suggestions.length;

  return <section className="dk-mem rules-page" aria-label={tr('agent-rules.rules')} data-inspector={s.selected ? 'open' : undefined} onKeyDown={listKey}>
    <div className="dk-content">
      <header className="dk-toolbar">
        <div className="dk-title"><h2>{here ? placeName(here.id, here.title) : tr('agent-rules.rules')}</h2><span className="dk-sub">{here ? placeWords(here.id) : tr('agent-rules.howYourAgentsWorkThey')}</span></div>
        <span className="dk-toolbar-gap"/>
        <IconButton icon="eye" label={tr('agent-rules.whatAnAgentSees')} shortcut={`${mod}⇧E`} onClick={() => setSees(true)}/>
        <span className="dk-anchor" data-popover-anchor><IconButton icon="filter" label={tr('agent-rules.showRulesForAProject')} pressed={filtering || filters > 0} badge={filters || undefined} onClick={() => setFiltering(v => !v)}/>
          <Popover open={filtering} onClose={() => setFiltering(false)} label={tr('agent-rules.showRulesFor')}>
            <div className="rules-filter">
              {!library && <label className="dk-field">{tr('agent-rules.project')}<select value={filter.projectId} onChange={e => setFilter({ ...filter, projectId: e.target.value })}><option value="">{tr('agent-rules.everyProject')}</option>{s.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
              <label className="dk-field">{tr('agent-rules.agent')}<select value={filter.agentId} onChange={e => setFilter({ ...filter, agentId: e.target.value })}><option value="">{tr('agent-rules.everyAgent')}</option>{agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
              {filters > 0 && <button type="button" className="link-button" onClick={() => setFilter({ agentId: '', projectId: '' })}>{tr('agent-rules.showAll')}</button>}
            </div>
          </Popover></span>
        <button type="button" className="primary" disabled={s.busy} onClick={() => c.select(NEW)}><UiIcon name="plus" size={13}/>{tr('agent-rules.newRule')}</button>
      </header>
      {s.notice && <p className="dk-inline-notice" role="alert">{s.notice}</p>}
      <div className="dk-body">
        {s.phase === 'loading' && !s.rules.length ? <p className="dk-empty" role="status">{tr('agent-rules.loadingTheRules')}</p>
          : empty ? <div className="dk-empty"><UiIcon name="scale" size={26}/><p>{tr('agent-rules.rulesTellEveryAgentHow')}</p>
            <span className="rules-empty-actions"><button type="button" disabled={s.busy} onClick={() => void c.starter()}>{tr('agent-rules.startWithOurUsualRules')}</button><button type="button" onClick={() => c.select(NEW)}><UiIcon name="plus" size={13}/>{tr('agent-rules.newRule')}</button></span>
            <small className="fine-print">{tr('agent-rules.ourUsualRulesAddsThem')}</small></div>
          : <div className="dk-list" role="listbox" aria-label={tr('agent-rules.rules')} tabIndex={0} ref={listRef}>
            {groups.map(g => <div key={g.id} className="dk-list-group" role="group" aria-label={g.title}>{!here && <h3>{g.title}{g.id.startsWith('project:') && <span className="rules-group-side">{filesLink(g.id.slice(8))}</span>}{g.id === 'everywhere' && <span className="rules-group-side">{globalLink}</span>}</h3>}
              {!g.rules.length && <p className="dk-pad fine-print">{tr('agent-rules.noRulesOfItsOwn')}</p>}
              {g.rules.map(r => <div key={r.id} role="option" className="dk-row rules-row" aria-selected={s.selected === r.id} data-paused={r.paused || undefined} data-suggested={r.status === 'suggested' || undefined}
                onClick={() => { c.select(r.id); listRef.current?.focus(); }} onContextMenu={(e: ReactMouseEvent) => { c.select(r.id); if (itemsFor(r).length) menu.at(e, itemsFor(r)); else e.preventDefault(); }}>
                <span className="dk-row-icon" title={WHERE_TIP(r)}><UiIcon name={WHERE_ICON(r)} size={15}/></span>
                <span className="dk-row-text"><span className="dk-row-main" dir="auto">{r.text}</span>
                  <span className="dk-row-sub">{r.source === 'file' && r.status === 'active' && <span className="rules-from-files" title={r.reason ?? undefined}>{fileApps(r.reason).map(a => <AppLogo key={a} name={a} size={12}/>)}{tr('agent-rules.cameFromYourFiles')} · </span>}{r.when && <><span className="rules-when" title={tr('agent-rules.onlyInThisCase')}><UiIcon name="branch" size={11}/>{trn('agent-rules.when', { when: r.when })}</span> · </>}{fromFile(r) ? `${r.reason} · ${whoWords(r, agents, s.projects)}${r.projectId ? '' : ` · ${tr('agent-rules.tierEverywhere')}`}` : r.status === 'suggested' ? tr('agent-rules.suggests', { value: String(agents.find(a => a.id === r.suggestedBy)?.name ?? tr('agent.whoAnAgent')), whoWords: String(whoWords(r, agents, s.projects)), value2: String(r.projectId ? '' : ` · ${tr('agent-rules.tierEverywhere')}`) }) : whoWords(r, agents, s.projects)}</span></span>
                {r.locked && r.projectId ? <span className="rules-paused" title={tr('agent-rules.comesWithTheProjectS')}><UiIcon name="lock" size={11}/>{r.paused ? tr('agent-rules.taskFileOff') : tr('agent-rules.withTheTaskFile')}</span>
                  : r.locked ? <span className="rules-paused" title={tr('agent-rules.safetyRuleAlwaysOn')}><UiIcon name="lock" size={11}/>{tr('agent-rules.alwaysOn')}</span> : r.paused && <span className="rules-paused"><UiIcon name="pause" size={11}/>{tr('agent-rules.paused')}</span>}
              </div>)}</div>)}
            {here && (here.id === 'everywhere' || here.id.startsWith('project:')) && <p className="rules-place-files">{here.id === 'everywhere' ? globalLink : filesLink(here.id.slice(8))}</p>}
            {!groups.length && s.phase === 'ready' && <p className="dk-empty">{tr('agent-rules.noRuleReaches')} {agent?.name ?? tr('agent-rules.thisChoice')} here. <button type="button" className="link-button" onClick={() => setFilter({ agentId: '', projectId: '' })}>{tr('agent-rules.showAll')}</button></p>}
          </div>}
      </div>
    </div>
    {s.selected && <aside className="dk-inspector" aria-label={tr('agent-rules.ruleDetails')}>
      {selected?.locked ? <LockedInspector key={s.selected} c={c} rule={selected}/> : <RuleInspector key={s.selected} c={c} rule={selected ?? null} agents={agents} onHistory={() => selected && setHistory(selected.id)} onMenu={e => selected && menu.at(e, itemsFor(selected))}/>}
    </aside>}
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
    {sees && <AgentSees c={c} agents={agents} projects={s.projects} initial={filter} onClose={() => setSees(false)}/>}
    {history && <VersionsSheet c={c} id={history} onClose={() => setHistory(null)}/>}
    {globalOpen && <GlobalFilesSheet c={c} onClose={() => setGlobalOpen(false)}/>}
    {filesFor && <FilesSheet c={c} client={client} folder={s.projects.find(p => p.id === filesFor)?.folder ?? null} projectId={filesFor} name={s.projects.find(p => p.id === filesFor)?.name ?? tr('agent-rules.project')} onClose={() => setFilesFor(null)}/>}
    <Notice toast={s.toast} onUndo={() => void c.undo()} onDone={id => c.dismiss(id)}/>
  </section>;
}

const placeName = (id: string, title: string) => (id === 'everywhere' ? tr('agent-rules.everywhere') : id === 'agents' ? tr('agent-rules.chosenAgents') : title.replace(/^[^·]*·\s*/, ''));
const placeWords = (id: string) => (id === 'everywhere' ? tr('agent-rules.placeEverywhereWords') : id === 'agents' ? tr('agent-rules.placeAgentsWords') : tr('agent-rules.placeProjectWords'));

/** The selected rule (or a new one): its words, where, who, on/off, from, versions. Saves by itself. */
function RuleInspector({ c, rule, agents, onHistory, onMenu }: { c: RulesController; rule: Rule | null; agents: readonly RuleAgent[]; onHistory: () => void; onMenu: (e: ReactMouseEvent) => void }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const [text, setText] = useState(rule?.text ?? '');
  // RULES-02: a rule may apply only in a case ("When …"); null = always.
  const [when, setWhen] = useState<string | null>(rule?.when ?? null);
  const whenRef = useRef<HTMLInputElement>(null);
  const [reach, setReach] = useState<{ projectId: string | null; who: RuleWho; targets: string[] }>({ projectId: rule?.projectId ?? null, who: rule?.who ?? 'all', targets: [...(rule?.targets ?? [])] });
  const [editor, setEditor] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (!rule) area.current?.focus(); }, []);
  const save = (change: RuleChange) => {
    if (!rule) { const t = (change.text ?? text).trim(); const w = change.when !== undefined ? change.when : when?.trim() || null; if (t) void c.create({ text: t, when: w, projectId: change.projectId ?? reach.projectId, who: change.who ?? reach.who, targets: change.targets ?? reach.targets }); return; }
    void c.change(rule.id, change);
  };
  // Saves by itself: a moment after typing stops, and when the field is left.
  useEffect(() => { if (!rule || text.trim() === rule.text || !text.trim()) return; const t = setTimeout(() => save({ text: text.trim() }), 800); return () => clearTimeout(t); }, [text]);
  useEffect(() => { if (!rule || when === null || !when.trim() || when.trim() === rule.when) return; const t = setTimeout(() => save({ when: when.trim() }), 800); return () => clearTimeout(t); }, [when]);
  const setCase = (only: boolean) => { if (!only) { setWhen(null); if (rule?.when) save({ when: null }); } else { setWhen(w => w ?? ''); requestAnimationFrame(() => whenRef.current?.focus()); } };
  const setWho = (who: RuleWho) => { const next = { ...reach, who, targets: who === reach.who ? reach.targets : [] }; setReach(next); if (who === 'all' || next.targets.length) save({ who, targets: next.targets }); };
  const toggle = (t: string) => { const targets = reach.targets.includes(t) ? reach.targets.filter(x => x !== t) : [...reach.targets, t]; setReach({ ...reach, targets }); if (targets.length) save({ who: reach.who, targets }); };
  const setWhere = (projectId: string | null) => { setReach({ ...reach, projectId }); save({ projectId }); };
  const suggested = rule?.status === 'suggested';
  const by = rule?.suggestedBy ? agents.find(a => a.id === rule.suggestedBy)?.name ?? tr('agent-rules.anAgent') : null;
  const n = followers(reach, agents);
  return <div className="rules-inspector">
    <div className="rules-inspector-head"><b>{rule ? (suggested ? tr('agent-rules.suggestedRule') : tr('agent-rules.rule')) : tr('agent-rules.newRule')}</b>
      {rule && !suggested && <label className="rules-switch" title={rule.paused ? tr('agent-rules.pausedAgentsDoNotGet') : tr('agent-rules.onAgentsFollowItP')}><span>{rule.paused ? tr('agent-rules.paused') : tr('agent-rules.on')}</span>
        <input type="checkbox" role="switch" aria-label={tr('agent-rules.agentsFollowThisRule')} checked={!rule.paused} onChange={e => save({ paused: !e.target.checked })}/></label>}
      {rule && !suggested && <IconButton icon="more" label={tr('agent-rules.more')} onClick={onMenu}/>}
      <IconButton icon="close" label={tr('agent-rules.close')} shortcut="Esc" onClick={() => c.select(null)}/></div>
    {suggested && rule && fromFile(rule) ? <p className="rules-from"><UiIcon name="file" size={13}/>{trn('agent-rules.foundInAnInstructionsFile', { reason: rule.reason })}</p>
    : suggested && <p className="rules-from"><Avatar name={by ?? tr('agent-rules.agent')} size={20}/>{trn('agent-rules.suggestsThis', { by: by })}{rule?.reason ? <> · <span className="fine-print">{trn('agent-rules.why', { reason: rule.reason })}</span></> : null}</p>}
    <div className="dk-field">{tr('agent-rules.whenItApplies')}
      <span className="dk-segmented" role="group" aria-label={tr('agent-rules.whenItApplies')}>
        <button type="button" aria-pressed={when === null} onClick={() => setCase(false)}>{tr('agent-rules.always')}</button>
        <button type="button" aria-pressed={when !== null} onClick={() => setCase(true)}><UiIcon name="branch" size={12}/>{tr('agent-rules.onlyWhen')}</button></span>
      {when !== null && <label className="rules-when-field"><b>{tr('agent-rules.when2')}</b><input ref={whenRef} dir="auto" aria-label={tr('agent-rules.theCase')} maxLength={300} value={when} placeholder={tr('agent-rules.theTaskChangesAScreen')}
        onChange={e => setWhen(e.target.value)} onBlur={() => { const w = when.trim(); if (rule && w && w !== rule.when) save({ when: w }); }}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); c.select(null); } }}/></label>}
      {when !== null && <small className="fine-print">{tr('agent-rules.sayTheCaseTheWay')}</small>}</div>
    <label className="dk-field">{tr('agent-rules.theRule')}
      <textarea ref={area} rows={4} dir="auto" value={text} placeholder={tr('agent-rules.oneSentenceTheWayYou')}
        onChange={e => setText(e.target.value)} onBlur={() => { if (text.trim() && text.trim() !== rule?.text) save({ text: text.trim() }); }}
        onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); setEditor(true); } else if (e.key === 'Escape') { e.stopPropagation(); c.select(null); } }}/>
      <small className="fine-print">{rule ? tr('agent-rules.savesByItself') : tr('agent-rules.savedWhenYouLeaveThe')} {trn('agent-rules.longRulesOpenInThe', { mod: mod })}</small></label>
    <div className="dk-field">{tr('agent-rules.whereItApplies')}
      <span className="dk-segmented" role="group" aria-label={tr('agent-rules.whereItApplies')}>
        <button type="button" aria-pressed={!reach.projectId} onClick={() => setWhere(null)}><UiIcon name="globe" size={12}/>{tr('agent-rules.everywhere')}</button>
        <button type="button" aria-pressed={!!reach.projectId} disabled={!s.projects.length} title={s.projects.length ? undefined : tr('agent-rules.noProjectYet')} onClick={() => setWhere(reach.projectId ?? s.projects[0]?.id ?? null)}><UiIcon name="folder" size={12}/>{tr('agent-rules.oneProject')}</button></span>
      {reach.projectId && <select aria-label={tr('agent-rules.project')} value={reach.projectId} onChange={e => setWhere(e.target.value)}>{s.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</div>
    <div className="dk-field">{tr('agent-rules.whoFollowsIt')}
      <span className="dk-segmented" role="group" aria-label={tr('agent-rules.whoFollowsIt')}>
        {([['all', 'agent-rules.allAgents'], ['departments', 'agent-rules.aDepartment'], ['agents', 'agent-rules.chosenAgents']] as const).map(([v, label]) => <button key={v} type="button" aria-pressed={reach.who === v} onClick={() => setWho(v)}>{tr(label)}</button>)}</span>
      {reach.who !== 'all' && <span className="rules-targets" role="group" aria-label={reach.who === 'departments' ? tr('agent-rules.departments') : tr('agent-rules.agents')}>
        {(reach.who === 'departments' ? s.departments.map(d => ({ id: d, name: d[0].toUpperCase() + d.slice(1) })) : agents).map(t =>
          <button key={t.id} type="button" className="rules-chip" aria-pressed={reach.targets.includes(t.id)} onClick={() => toggle(t.id)}>{reach.who === 'agents' && <Avatar name={t.name} size={16}/>}{t.name}</button>)}
        {reach.who === 'departments' && !s.departments.length && <small className="fine-print">{tr('agent-rules.noDepartmentsYetSetThem')}</small>}</span>}
      <small className="fine-print">{reach.who !== 'all' && !reach.targets.length ? tr('agent-rules.chooseAtLeastOne') : tr(reach.projectId ? 'agent-rules.followersInProject' : 'agent-rules.followersNow', { count: n })}</small></div>
    {text.trim() && <p className="rules-reads"><b>{tr('agent-rules.theAgentReads')}</b> <span dir="auto">{ruleLine({ text: text.trim(), when: when?.trim() || null })}</span></p>}
    {rule && !suggested && <p className="rules-from">{rule.shipped ? <><UiIcon name="sparkle" size={13}/>{tr('agent-rules.comesWithGirru')}{rule.version > 1 ? <> {tr('agent-rules.youChangedIt')} <button type="button" className="link-button" onClick={() => void c.putBack(rule.id)}>{tr('agent-rules.putBackAsItCame')}</button></> : null}</> : rule.source === 'agent' ? <>{trn('agent-rules.suggestedByUsedByYou', { by: by })}</> : <>{tr('agent-rules.writtenByYou')}</>}{!rule.shipped && <> · {new Date(rule.createdAt.replace(' ', 'T') + (rule.createdAt.includes('Z') ? '' : 'Z')).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })}</>}</p>}
    {rule && !suggested && rule.version > 1 && <button type="button" className="link-button rules-versions" onClick={onHistory}><UiIcon name="history" size={13}/>{tr('agent-rules.earlierVersions', { count: rule.version - 1 })}</button>}
    {suggested && <span className="rules-decide"><button type="button" disabled={s.busy} onClick={() => void c.decide(rule!.id, false)}>{tr('agent-rules.dismiss')}</button><button type="button" className="primary" disabled={s.busy} onClick={() => void c.decide(rule!.id, true)}>{tr('agent-rules.useThisRule')}</button></span>}
    <small className="fine-print rules-order">{s.precedence
      ? tr('agent-rules.aRuleWithoutWhenAlways')
      : tr('agent-rules.aRuleWithoutWhenAlways2')}</small>
    {editor && <DocumentEditor title={tr('agent-rules.rule')} files={[{ id: 'rule', name: 'Rule.md', content: text }]} maxLength={2000} onChange={(_, t) => setText(t)} onClose={() => { setEditor(false); if (text.trim() && text.trim() !== rule?.text) save({ text: text.trim() }); }}/>}
  </div>;
}

/** The exact list one agent gets in one project, in order. */
function AgentSees({ c, agents, projects, initial, onClose }: { c: RulesController; agents: readonly RuleAgent[]; projects: readonly { id: string; name: string }[]; initial: { agentId: string; projectId: string }; onClose: () => void }) {
  const [agentId, setAgentId] = useState(initial.agentId || agents[0]?.id || '');
  const [projectId, setProjectId] = useState(initial.projectId);
  const [list, setList] = useState<Rule[] | null>(null);
  const [check, setCheck] = useState<{ conflicts: { a: string; b: string; why: string }[]; checked: boolean } | null | 'checking'>(null);
  useEffect(() => {
    if (!agentId) return;
    let on = true;
    setList(null); setCheck(null);
    void c.effective(agentId, projectId || null).then(l => {
      if (!on) return;
      setList(l);
      // Two or more rules: the local model looks for ones that disagree (a moment; the list shows first).
      if (l && l.length > 1) { setCheck('checking'); void c.conflicts(agentId, projectId || null).then(r => { if (on) setCheck(r ?? { conflicts: [], checked: false }); }); }
    });
    return () => { on = false; };
  }, [agentId, projectId]);
  const textOf = (id: string) => { const r = list?.find(x => x.id === id); return r ? ruleLine(r) : ''; };
  const open = (id: string) => { c.select(id); onClose(); };
  const tier = (r: Rule) => (r.who === 'agents' ? tr('agent-rules.tierThisAgent') : r.projectId ? projects.find(p => p.id === r.projectId)?.name ?? tr('agent-rules.tierProject') : tr('agent-rules.tierEverywhere'));
  const item = (r: Rule) => <li key={r.id} dir="auto">{r.when && <span className="rules-when-lead">{trn('agent-rules.when3', { when: r.when })} </span>}{r.text} <span className="fine-print">· {tier(r)}</span></li>;
  // STORE-MAP-01 P2: the backend sends the list strongest group first, each rule with its group.
  const byGroup = !!list?.length && list.every(r => r.group);
  // Who wins when two disagree: the stronger group; inside one group (or without groups) the later one.
  const winner = (a: string, b: string) => {
    const ra = list?.find(x => x.id === a), rb = list?.find(x => x.id === b);
    if (!byGroup || !ra?.group || !rb?.group || ra.group === rb.group) return b;
    return PRECEDENCE_ORDER.indexOf(ra.group) < PRECEDENCE_ORDER.indexOf(rb.group) ? a : b;
  };
  return <Sheet title={tr('agent-rules.whatAnAgentSees')} onClose={onClose} wide actions={<button type="button" className="primary" onClick={onClose}>{tr('agent-rules.done')}</button>}>
    <div className="rules-sees-pick">
      <label className="dk-field">{tr('agent-rules.agent')}<select value={agentId} onChange={e => setAgentId(e.target.value)}>{agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
      <label className="dk-field">{tr('agent-rules.in')}<select value={projectId} onChange={e => setProjectId(e.target.value)}><option value="">{tr('agent-rules.aChatWithoutAProject')}</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    </div>
    {list === null ? <p className="fine-print" role="status">{tr('agent-rules.reading')}</p> : !list.length ? <p className="fine-print">{tr('agent-rules.noRuleReachesThisAgent')}</p>
      : byGroup ? PRECEDENCE_ORDER.filter(g => list.some(r => r.group === g)).map(g => <section key={g} className="rules-sees-group" aria-label={PRECEDENCE_TITLES[g]}>
          <h4 className="rules-sees-head">{PRECEDENCE_TITLES[g]}</h4>
          <ol className="rules-sees" start={list.findIndex(r => r.group === g) + 1}>{list.filter(r => r.group === g).map(item)}</ol></section>)
      : <ol className="rules-sees">{list.map(item)}</ol>}
    {check === 'checking' && <p className="fine-print" role="status">{tr('agent-rules.checkingForRulesThatDisagree')}</p>}
    {check && check !== 'checking' && check.conflicts.map(x => <div key={`${x.a}-${x.b}`} className="rules-conflict" role="alert"><UiIcon name="alert" size={14}/>
      <span>{trn('agent-rules.twoRulesDisagreeAnd', { textOf: textOf(x.a), textOf2: textOf(x.b) })}{x.why ? ` ${x.why}` : ''} {byGroup ? tr('agent-rules.theStrongerOne') : tr('agent-rules.theLaterOne')}{trn('agent-rules.wins', { textOf: textOf(winner(x.a, x.b)) })}
        <span className="rules-conflict-open"><button type="button" className="link-button" onClick={() => open(x.a)}>{tr('agent-rules.openTheFirst')}</button><button type="button" className="link-button" onClick={() => open(x.b)}>{tr('agent-rules.openTheSecond')}</button></span></span></div>)}
    {check && check !== 'checking' && !check.checked && <p className="fine-print">{tr('agent-rules.theLocalModelCouldNot')}</p>}
    <p className="fine-print">{byGroup
      ? tr('agent-rules.thisIsTheListThe')
      : tr('agent-rules.thisIsTheListIn')}</p>
  </Sheet>;
}

function VersionsSheet({ c, id, onClose }: { c: RulesController; id: string; onClose: () => void }) {
  const [list, setList] = useState<RuleVersion[] | null>(null);
  useEffect(() => { void c.versions(id).then(setList); }, [id]);
  return <Sheet title={tr('agent-rules.earlierVersions')} onClose={onClose} actions={<button type="button" onClick={onClose}>{tr('agent-rules.close')}</button>}>
    {list === null ? <p className="fine-print" role="status">{tr('agent-rules.reading')}</p> : !list.length ? <p className="fine-print">{tr('agent-rules.noEarlierVersion')}</p>
      : <ul className="rules-history">{list.map(v => <li key={v.version}><span dir="auto">{v.text}</span><small className="fine-print">{new Date(v.changedAt.replace(' ', 'T') + 'Z').toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small>
        <button type="button" className="link-button" onClick={() => { void c.restore(id, v.version); onClose(); }}>{tr('agent-rules.putBack')}</button></li>)}</ul>}
  </Sheet>;
}

/** RULES-04: a safety rule that comes with Girru: always on, never edited. */
function LockedInspector({ c, rule }: { c: RulesController; rule: Rule }) {
  // TASKLOG-01: the task file rule of one project (on while that project's task file is on).
  if (rule.projectId) return <div className="rules-inspector">
    <div className="rules-inspector-head"><b>{tr('agent-rules.rule')}</b><span className="rules-paused" title={tr('agent-rules.onWhileTheProjectS')}><UiIcon name="lock" size={12}/>{rule.paused ? tr('agent-rules.taskFileOff') : tr('agent-rules.withTheTaskFile')}</span>
      <IconButton icon="close" label={tr('agent-rules.close')} shortcut="Esc" onClick={() => c.select(null)}/></div>
    <p className="rules-reads" dir="auto">{rule.text}</p>
    <p className="rules-from"><UiIcon name="file" size={13}/>{tr('agent-rules.comesWithThisProjectS')}</p>
    <div className="dk-field">{tr('agent-rules.whoFollowsIt')}<span className="rules-from">{tr('agent-rules.allAgentsAndAppsIn')} {c.getSnapshot().projects.find(p => p.id === rule.projectId)?.name ?? tr('agent-rules.thisProject')}</span></div>
  </div>;
  return <div className="rules-inspector">
    <div className="rules-inspector-head"><b>{tr('agent-rules.rule')}</b><span className="rules-paused" title={tr('agent-rules.safetyRuleAlwaysOnFor')}><UiIcon name="lock" size={12}/>{tr('agent-rules.alwaysOn')}</span>
      <IconButton icon="close" label={tr('agent-rules.close')} shortcut="Esc" onClick={() => c.select(null)}/></div>
    <p className="rules-reads" dir="auto">{rule.text}</p>
    <p className="rules-from"><UiIcon name="shield" size={13}/>{tr('agent-rules.aSafetyRuleThatComes')}</p>
    <div className="dk-field">{trn('agent-rules.whoFollowsIt2', { span: <span className="rules-from">{tr('agent-rules.allAgentsEverywhere')}</span> })}</div>
  </div>;
}

const ACTION_WORDS: Record<FilesState['files'][number]['action'], string> = {
  create: 'agent-rules.fileActionCreate', add: 'agent-rules.fileActionAdd', update: 'agent-rules.fileActionUpdate', unchanged: 'agent-rules.fileActionUnchanged',
  tracked: 'agent-rules.fileActionTracked', link: 'agent-rules.fileActionLink',
};
/** RULES-03: one project's coding app files: what writing does, private or with the project, then Write the files. */
function FilesSheet({ c, client, folder, projectId, name, onClose }: { c: RulesController; client: SessionClient; folder: string | null; projectId: string; name: string; onClose: () => void }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  // CODE-OPEN-01: each file opens in Code (a task problem at its line); results in one short line.
  const [said, say] = useState<string | null>(null);
  const fm = useMenu();
  const at = (f: string) => (folder ? joinPath(folder, f) : null);
  const [state, setState] = useState<FilesState | null>(s.files[projectId] ?? null);
  const [mode, setMode] = useState<'private' | 'project'>(s.files[projectId]?.mode ?? 'private');
  useEffect(() => { void c.filesState(projectId).then(f => { if (f) { setState(f); setMode(f.mode); } }); }, [projectId]);
  const write = async () => { if (await c.writeFiles(projectId, mode)) onClose(); };
  return <Sheet title={tr('agent-rules.codingAppFiles', { name: String(name) })} wide onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('agent-rules.notNow')}</button>
    <button type="button" className="primary" disabled={s.busy || !state?.hasFolder} onClick={() => void write()}>{state?.written ? tr('agent-rules.writeTheFilesAgain') : tr('agent-rules.writeTheFiles')}</button></>}>
    <p className="fine-print rules-files-intro">{tr('agent-rules.theRulesAreWrittenOnce')}</p>
    {!state ? <p className="fine-print" role="status">{tr('agent-rules.readingTheFolder')}</p> : !state.hasFolder ? <p className="dk-inline-notice">{tr('agent-rules.thisProjectHasNoFolder')}</p>
      : <ul className="rules-files">{state.files.map(f => { const path = at(f.name); return <li key={f.name} data-action={f.action} className="dk-file-row" tabIndex={path && f.action !== 'create' ? 0 : undefined}
        onContextMenu={path && f.action !== 'create' ? e => fm.at(e, fileMenu(client, path, null, say)) : undefined} onKeyDown={path && f.action !== 'create' ? e => fileKeys(e, client, path, null, say) : undefined}>
        <UiIcon name="file" size={13}/><code>{f.name}</code><span className="fine-print">{tr(ACTION_WORDS[f.action])}</span>{path && f.action !== 'create' && <OpenInCodeIcon client={client} path={path} say={say}/>}</li>; })}</ul>}
    {said && <p className="fine-print" role="status">{said}</p>}
    <ContextMenu menu={fm.menu} onClose={fm.close}/>
    {state?.rules && <pre className="rules-files-preview" dir="auto">{state.rules.split('\n').slice(1).join('\n').trim()}</pre>}
    <div className="dk-field">{tr('agent-rules.keepTheseFiles')}
      <span className="dk-segmented" role="group" aria-label={tr('agent-rules.keepTheseFiles')}>
        <button type="button" aria-pressed={mode === 'private'} onClick={() => setMode('private')}>{tr('agent-rules.privateOnThisComputer')}</button>
        <button type="button" aria-pressed={mode === 'project'} onClick={() => setMode('project')}>{tr('agent-rules.withTheProjectInGit')}</button></span>
      <small className="fine-print">{mode === 'private' ? tr('agent-rules.girruAddsThemToThis') : tr('agent-rules.everyoneWhoOpensTheRepository')}</small></div>
    {state?.written && <div className="dk-field rules-task-file">
      <span className="rules-task-file-head"><UiIcon name="file" size={14}/><b>{tr('agent-rules.taskFile')}</b><code>.girru/tasks.md</code>
        <label className="rules-switch" title={state.tasks?.on ? tr('agent-rules.onEveryAgentAndApp') : tr('agent-rules.offTheFileStaysNobody')}><span>{state.tasks?.on ? tr('agent-rules.on') : tr('agent-rules.off')}</span>
          <input type="checkbox" role="switch" aria-label={tr('agent-rules.taskFile')} checked={!!state.tasks?.on} disabled={s.busy} onChange={e => void c.setTasks(projectId, e.target.checked).then(f => { if (f) setState(f); })}/></label></span>
      <small className="fine-print">{tr('agent-rules.oneFileInTheProject')} {state.tasks?.on ? tr('agent-rules.openOnTheBoard', { open: String(state.tasks.open) }) : tr('agent-rules.offKeepsTheFileAnd')}</small>
      {state.tasks?.on && (state.tasks.problems.length ?? 0) > 0 && <ul className="rules-task-problems">{state.tasks.problems.map(p => <li key={p.line}><UiIcon name="alert" size={12}/>{trn('agent-rules.line', { line: p.line, message: p.message })}{at('.girru/tasks.md') && <button type="button" className="link-button" onClick={() => void openFile(client, at('.girru/tasks.md')!, p.line, say)}>{tr('agent-rules.openInCode')}</button>}</li>)}</ul>}
    </div>}
  </Sheet>;
}

const APP_LETTER: Record<GlobalFilesState['files'][number]['app'], string> = { 'claude-code': 'C', codex: 'X', gemini: 'G' };
/** INSTR-01: the everywhere rules in each coding app's home file. Girru writes only its own part, keeps your text, and Undo puts the files back. */
function GlobalFilesSheet({ c, onClose }: { c: RulesController; onClose: () => void }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const g = s.globalFiles;
  useEffect(() => { void c.globalFilesState(); }, [c]);
  return <Sheet title={tr('agent-rules.codingAppFilesEverywhere')} wide onClose={onClose} actions={<>{g?.canUndo && <button type="button" disabled={s.busy} onClick={() => void c.undoGlobalFiles()}><UiIcon name="undo" size={13}/>{tr('agent-rules.undo')}</button>}
    <span className="dk-toolbar-gap"/><button type="button" onClick={onClose}>{tr('agent-rules.notNow')}</button>
    <button type="button" className="primary" disabled={s.busy || !g || g.upToDate} onClick={() => void c.writeGlobalFiles()}>{g?.written ? tr('agent-rules.writeTheFilesAgain') : tr('agent-rules.writeTheFiles')}</button></>}>
    <p className="fine-print rules-files-intro">{tr('agent-rules.claudeCodeCodexAndGemini2')}</p>
    {!g ? <p className="fine-print" role="status">{tr('agent-rules.readingTheFiles')}</p>
      : <ul className="rules-files">{g.files.map(f => <li key={f.app} data-action={f.action} className="dk-file-row">
        <span className="rules-app-tile" data-app={f.app} aria-hidden="true">{APP_LETTER[f.app]}</span><b>{f.label}</b><code>{f.shown}</code><span className="fine-print">{tr(ACTION_WORDS[f.action])}</span></li>)}</ul>}
    {g?.rules && <pre className="rules-files-preview" dir="auto">{g.rules.split('\n').slice(1).join('\n').trim() || 'No everywhere rules yet.'}</pre>}
  </Sheet>;
}
