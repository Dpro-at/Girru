// Places of the Memory window that are not a list of memories: Trash (M32),
// a group of projects (M21 A3), a project's Design (M31) and Databases (M33).
// Each shows a quiet list and the selected thing beside it.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { SessionClient } from './session';
import {DesignRuleReviewSheet} from './DesignRuleReviewSheet';
import { Markdown } from './markdown';
import { readableDrawer } from './SessionPanels';
import { UiIcon } from './ui-icons';
import type { UiIconName } from './ui-icons';
import { MemoryDesktopController } from './memory-desktop';
import { MemoryScopesController } from './memory-scopes';
import { ago, drawerName, oneLine } from './memory-store';
import { Avatar, IconButton, Swatch, Tile, WithSwatches } from './desktop-ui';
import type { ProjectGroup, TrashItem } from './memory-desktop-contract.js';
import { tr, trn } from './i18n';

const NOT_YET = (what: string) => <div className="dk-empty"><UiIcon name="clock" size={20}/><p>{trn('memory-places.arrivesWithTheNextBackend', { what: what })}</p></div>;
const daysLeft = (iso: string | null) => (iso ? Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000)) : null);
const kb = (n: number) => (n >= 1_048_576 ? `${Math.round(n / 1_048_576)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);

// ---------------------------------------------------------------- Trash
export function TrashView({ d, onAsk, me }: { d: MemoryDesktopController; onAsk: (ids?: string[]) => void; me?: string }) {
  const by = (x: string) => (!x || x === me ? tr('memory-places.byYou') : x);
  const s = useSyncExternalStore(d.subscribe, d.getSnapshot, d.getSnapshot);
  useEffect(() => { if (s.trash === null) void d.loadTrash(); }, [d]);
  if (s.trash === 'missing') return NOT_YET(tr('memory-places.trashWhat'));
  if (s.trash === null) return <p className="dk-empty" role="status">{tr('memory-places.readingTrash')}</p>;
  const items = s.trash.items;
  if (!items.length) return <div className="dk-empty"><UiIcon name="trash" size={20}/><p>{tr('memory-places.trashIsEmptyMemoriesYou')} {s.trash.trashDays ? tr('memory-places.dayCount', { count: s.trash.trashDays }) : tr('memory-places.untilYouEmptyIt')}{tr('memory-places.noAgentReadsThem')}</p></div>;
  const now = Date.now();
  const bucket = (i: TrashItem) => { const age = now - Date.parse(i.deletedAt); return age < 86_400_000 ? 'today' : age < 7 * 86_400_000 ? 'week' : 'earlier'; };
  const bucketName = { today: tr('memory-places.today'), week: tr('memory-places.thisWeek'), earlier: tr('memory-places.earlier') };
  const open = items.find(i => i.id === s.trashOpen) ?? null;
  return <div className="dk-split">
    <div className="dk-list" role="listbox" aria-label={tr('memory-places.trash')} tabIndex={0} onKeyDown={e => {
      const at = items.findIndex(i => i.id === s.trashOpen);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = items[Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) d.openTrashItem(n.id); }
    }}>
      <div className="dk-list-bar"><span className="fine-print">{tr('memory-places.whileSomethingIsInTrash')}</span><span className="dk-toolbar-gap"/><button type="button" onClick={() => onAsk()}>{tr('memory-places.emptyTrash')}</button></div>
      {(['today', 'week', 'earlier'] as const).map(b => { const list = items.filter(i => bucket(i) === b); return list.length ? <section key={b} className="dk-list-group"><h3>{bucketName[b]}</h3>
        {list.map(i => { const left = daysLeft(i.forgetAt); return <div key={i.id} className="dk-row" role="option" aria-selected={s.trashOpen === i.id} onClick={() => d.openTrashItem(i.id)}>
          <span className="dk-row-icon"><UiIcon name={i.kind === 'project' ? 'folder' : 'trash'} size={14}/></span>
          <span className="dk-row-text"><span className="dk-row-main" dir="auto">{i.kind === 'project' ? tr('memory-places.wholeProjectMemories', { value: String(i.text || i.id.slice(8)), count: String(i.count) }) : <WithSwatches text={oneLine(i.text)}/>}</span>
            <span className="dk-row-sub">{i.kind === 'project' ? tr('memory-places.projectWord') : drawerName(i.drawer)} {trn('memory-places.by', { by: by(i.deletedBy) })}{left !== null ? tr('memory-places.left', { left: String(left), value: String(left === 1 ? tr('memory-places.dayWord') : tr('memory-places.daysWord')) }) : ''}</span></span>
        </div>; })}
      </section> : null; })}
    </div>
    <aside className="dk-split-detail" aria-label={tr('memory-places.selectedInTrash')}>
      {!open ? <p className="dk-empty">{tr('memory-places.selectSomethingToRestoreIt')}</p> : <div className="dk-insp">
        <p className="dk-insp-text" dir="auto"><WithSwatches text={open.kind === 'project' ? tr('memory-places.wholeProject', { value: String(open.text || open.id.slice(8)) }) : open.text}/></p>
        <dl className="dk-facts">
          <dt>{tr('memory-places.wasIn')}</dt><dd>{open.kind === 'project' ? <><Tile name={open.id.slice(8)}/>{open.id.slice(8)}</> : drawerName(open.drawer)}</dd>
          <dt>{tr('memory-places.movedBy')}</dt><dd><Avatar name={by(open.deletedBy)}/>{by(open.deletedBy)}, {ago(open.deletedAt)}</dd>
          <dt>{tr('memory-places.forgotten')}</dt><dd>{open.forgetAt ? tr('memory-places.inDays', { daysLeft: String(daysLeft(open.forgetAt)) }) : tr('memory-places.onlyWhenYouEmptyTrash')}</dd>
          {open.kind === 'project' && <><dt>{tr('memory-places.memories')}</dt><dd>{open.count}</dd></>}
        </dl>
        <div className="actions"><button type="button" onClick={() => onAsk([open.id])}>{tr('memory-places.forgetNow')}</button><button type="button" className="primary" disabled={s.busy} onClick={() => void d.restore(open)}>{tr('memory-places.restore')}</button></div>
        <p className="fine-print">{tr('memory-places.restorePutsItBackWhere')}</p>
      </div>}
    </aside>
  </div>;
}

// ---------------------------------------------------------------- a group of projects
export function GroupView({ d, sc, groupId }: { d: MemoryDesktopController; sc: MemoryScopesController; groupId: string }) {
  const s = useSyncExternalStore(d.subscribe, d.getSnapshot, d.getSnapshot);
  const ss = useSyncExternalStore(sc.subscribe, sc.getSnapshot, sc.getSnapshot);
  const g = Array.isArray(s.groups) ? (s.groups as readonly ProjectGroup[]).find(x => x.id === groupId) : null;
  if (!g) return <p className="dk-empty">{tr('memory-places.thisGroupIsGone')}</p>;
  const name = (slug: string) => ss.tree?.projects.find(p => p.slug === slug)?.name ?? slug;
  return <div className="dk-split">
    <div className="dk-list" aria-label={tr('memory-places.projectsOf', { name: String(g.name) })}>
      {!g.projects.length && <div className="dk-empty"><p>{tr('memory-places.dragAProjectFromThe')}</p></div>}
      {g.projects.map(slug => <section key={slug} className="dk-list-group"><h3><button type="button" className="link-button dk-h-link" onClick={() => d.open(`project:${slug}`)}><Tile name={name(slug)}/>{name(slug)}</button></h3>
        {(s.groupItems[slug] ?? []).length === 0 ? <p className="dk-row-sub dk-pad">{s.groupItems[slug] ? tr('memory-places.nothingRememberedYet') : '…'}</p>
          : (s.groupItems[slug] ?? []).map(i => <div key={i.id} className="dk-row" onClick={() => d.open(`project:${slug}`)}><span className="dk-row-icon"><UiIcon name="sparkle" size={14}/></span>
            <span className="dk-row-text"><span className="dk-row-main" dir="auto"><WithSwatches text={oneLine(i.preview)}/></span><span className="dk-row-sub">{ago(i.createdAt)}</span></span></div>)}
      </section>)}
    </div>
    <aside className="dk-split-detail" aria-label={tr('memory-places.groupDetails')}><div className="dk-insp">
      <div className="dk-insp-head"><Tile name={g.name} size={28}/><div><h3>{g.name}</h3><p className="fine-print">{g.label ? tr('memory-places.aGroupOfProjectsFor', { label: String(g.label) }) : tr('memory-places.aGroupOfProjects')} {tr('memory-places.dragAProjectHereTo')}</p></div></div>
      <ul className="dk-folders">{g.projects.map(slug => <li key={slug}><Tile name={name(slug)}/><span>{name(slug)}</span><span className="fine-print">{ss.tree?.projects.find(p => p.slug === slug)?.memories ?? 0} memories</span></li>)}</ul>
      <label className="dk-switch"><input type="checkbox" role="switch" checked={g.shareWithin} onChange={e => void d.updateGroup(g.id, { shareWithin: e.target.checked })}/>
        <span><b>{tr('memory-places.agentsOfOneProjectMay')}</b><span className="fine-print">{g.shareWithin ? tr('memory-places.onEveryReadIsWritten') : tr('memory-places.offEachProjectKeepsIts')}</span></span></label>
      <p className="fine-print">{tr('memory-places.rightClickAnyProjectMove')}</p>
    </div></aside>
  </div>;
}

// ---------------------------------------------------------------- Design
export function DesignView({ d, slug, client }: { d: MemoryDesktopController; slug: string; client?:SessionClient }) {
  const [reviewRule,setReviewRule]=useState<{slug:string;id:string}|null>(null);
  useEffect(()=>setReviewRule(null),[slug]);
  const s = useSyncExternalStore(d.subscribe, d.getSnapshot, d.getSnapshot);
  useEffect(() => { if (s.design === null) void d.loadDesign(slug); }, [slug]);
  if (s.design === 'missing') return NOT_YET(tr('memory-places.designWhat'));
  if (s.design === null) return <p className="dk-empty" role="status">{tr('memory-places.lookingAtTheDesign')}</p>;
  const x = s.design;
  const writeSwitch = <label className="dk-switch dk-pad"><input type="checkbox" role="switch" checked={x.writeFile} onChange={e => void d.setWriteFile(slug, e.target.checked)}/>
    <span><b>{tr('memory-places.keepDesignMdInThe')}</b><span className="fine-print">{x.writeFile ? (x.file.problem ? tr('memory-places.notWritten', { problem: String(x.file.problem) }) : x.file.writtenAt ? tr('memory-places.writtenOnlyBetweenGirruS', { ago: String(ago(x.file.writtenAt)) }) : tr('memory-places.writtenBetweenGirruSMarkers')) : tr('memory-places.offKeptOnlyInsideGirru')}</span></span></label>;
  if (!x.colours.length && !x.logos.length && !x.fonts.length && !x.rules.length) return <div className="dk-list"><div className="dk-empty"><UiIcon name="palette" size={20}/><p>{tr('memory-places.noDesignFoundInThis')}</p></div>{writeSwitch}</div>;
  const logo = x.logos.find(l => l.id === s.logoOpen) ?? null;
  return <div className="dk-split">
    <div className="dk-list dk-design">
      {x.conflicts.map((c, i) => <div key={i} className="dk-ask dk-pad-x"><p>{c.question || tr('memory-places.twoMainColoursWereFound')}</p>
        <div className="actions">{c.options.map(o => <button key={o.value} type="button" onClick={() => void d.setMainColour(slug, o.value)}><span className="dk-swatch" style={{ background: o.value }} aria-hidden="true"/>{trn('memory-places.use', { value: o.value, span: <span className="fine-print">{o.source}</span> })}</button>)}</div></div>)}
      {x.colours.length > 0 && <section className="dk-list-group"><h3>{tr('memory-places.colours')}</h3><div className="dk-swatches">{x.colours.map(c => <button type="button" key={c.value + c.name} className="dk-colour" title={tr('memory-places.foundInClickToMake', { source: String(c.source) })} onClick={() => { if (!c.main) void d.setMainColour(slug, c.value); }}>
        <span className="dk-swatch dk-swatch-big" style={{ background: c.value }} aria-hidden="true"/><span>{c.name || c.value}{c.main ? ' (main)' : ''}</span><span className="fine-print">{c.value}</span></button>)}</div></section>}
      {x.logos.length > 0 && <section className="dk-list-group"><h3>{tr('memory-places.logos')}</h3><div className="dk-logos" role="listbox" aria-label={tr('memory-places.logos')}>{x.logos.map(l => <button key={l.id} type="button" role="option" aria-selected={s.logoOpen === l.id} className="dk-logo" onClick={() => d.openLogo(l.id)}>
        <span className="dk-logo-art"><UiIcon name="image" size={22}/></span><span>{l.path.split('/').pop()}{l.main ? tr('memory-places.main') : ''}</span></button>)}</div>{x.hiddenLogos > 0 && <p className="fine-print dk-pad">{trn('memory-places.markedNotALogo', { hiddenLogos: x.hiddenLogos })}</p>}</section>}
      {x.fonts.length > 0 && <section className="dk-list-group"><h3>{tr('memory-places.type')}</h3>{x.fonts.map(f => <div key={f.name + f.source} className="dk-row"><span className="dk-row-icon"><UiIcon name="type" size={14}/></span><span className="dk-row-text"><span className="dk-row-main" style={{ fontFamily: f.name }}>{f.name}</span><span className="dk-row-sub">{f.source}</span></span></div>)}</section>}
      {x.rules.length > 0 && <section className="dk-list-group"><h3>{tr('memory-places.rules')}</h3>{x.rules.map((r, i) => <button type="button" key={r.id??i} className="dk-row design-rule-row" disabled={!client||!r.reviewable||!r.id} onClick={()=>{if(r.id)setReviewRule({slug,id:r.id});}}><span className="dk-row-icon"><UiIcon name="shield" size={14}/></span><span className="dk-row-text"><span className="dk-row-main" dir="auto"><WithSwatches text={oneLine(r.text).slice(0,100)}/>{r.text.length>100?'…':''}</span><span className="dk-row-sub">{r.source} · {r.confirmed?tr('memory-places.inUse'):r.reviewable?tr('memory-places.needsReview'):tr('memory-places.reviewUnavailable')}</span></span></button>)}</section>}
      <p className="fine-print dk-pad">{tr('memory-places.foundIn')} {x.sources.map(src => src.path).join(', ') || tr('memory-places.theProjectFiles')}{tr('memory-places.agentsReadThisBeforeAny')}{x.canUndo ? ' ' : ''}{x.canUndo && <button type="button" className="link-button" onClick={() => void d.undoDesign(slug)}>{tr('memory-places.undoTheLastAutomaticChange')}</button>}</p>
      {writeSwitch}
    </div>
    <aside className="dk-split-detail" aria-label={tr('memory-places.selectedLogo')}>{!logo ? <p className="dk-empty">{tr('memory-places.selectALogoToSee')}</p> : <div className="dk-insp">
      <div className="dk-logo-preview"><UiIcon name="image" size={40}/></div>
      <dl className="dk-facts"><dt>{tr('memory-places.file')}</dt><dd className="dk-path" title={logo.path}>{logo.path}</dd><dt>{tr('memory-places.size')}</dt><dd>{logo.kind.toUpperCase()}{logo.bytes ? ` · ${kb(logo.bytes)}` : ''}</dd>{x.colours[0] && <><dt>{tr('memory-places.colours')}</dt><dd>{x.colours.filter(c => c.main).concat(x.colours.filter(c => !c.main)).slice(0, 2).map(c => <Swatch key={c.value} value={c.value}/>)}</dd></>}</dl>
      <div className="dk-insp-icons">
        <IconButton icon="check" label={logo.main ? tr('memory-places.theMainLogoClickLet') : tr('memory-places.setAsTheMainLogo')} pressed={logo.main} onClick={() => void d.setMainLogo(slug, logo.main ? null : logo.id)}/>
        <IconButton icon="close" label={tr('memory-places.notALogo')} onClick={() => void d.notLogo(slug, logo.id)}/>
      </div>
      <p className="fine-print">{tr('memory-places.girruKeepsALinkAnd')}</p>
    </div>}</aside>
    {reviewRule?.slug===slug&&client&&<DesignRuleReviewSheet key={slug+reviewRule.id} client={client} slug={slug} ruleId={reviewRule.id} onClose={()=>{setReviewRule(null);void d.loadDesign(slug);}}/>}
  </div>;
}

// ---------------------------------------------------------------- Databases
const DB_ICON: Record<string, UiIconName> = { sqlite: 'database', env: 'key', compose: 'server' };
/** Access level id → label key (translated where it is shown). */
const LEVEL: Record<string, string> = { exists: 'memory-places.levelExists', tables: 'memory-places.levelTables', data: 'memory-places.levelData' };
export function DatabasesView({ d, slug, agents }: { d: MemoryDesktopController; slug: string; agents: Readonly<Record<string, string>> }) {
  const s = useSyncExternalStore(d.subscribe, d.getSnapshot, d.getSnapshot);
  useEffect(() => { if (s.databases === null) void d.loadDatabases(slug); }, [slug]);
  if (s.databases === 'missing') return NOT_YET(tr('memory-places.databasesWhat'));
  if (s.databases === null) return <p className="dk-empty" role="status">{tr('memory-places.lookingForDatabases')}</p>;
  const x = s.databases;
  const open = x.databases.find(db => db.id === s.databaseOpen) ?? null;
  const where = (db: typeof x.databases[number]) => [db.engine || db.kind, db.kind === 'env' ? 'from .env' : db.kind === 'compose' ? 'from docker-compose' : db.path.split('/').slice(-2).join('/'),
    db.host ? `${db.host}${db.port ? `:${db.port}` : ''}` : '', db.bytes ? kb(db.bytes) : '', db.tableCount ? `${db.tableCount} tables` : ''].filter(Boolean).join(' · ');
  const others = Object.entries(agents).filter(([id]) => !x.access.some(a => a.agentId === id));
  return <div className="dk-split">
    <div className="dk-list" role="listbox" aria-label={tr('memory-places.databases')}>
      {!x.databases.length && <div className="dk-empty"><UiIcon name="database" size={20}/><p>{tr('memory-places.noLocalDatabaseFoundIn')}</p></div>}
      {x.databases.map(db => <div key={db.id} className="dk-row" role="option" aria-selected={s.databaseOpen === db.id} onClick={() => d.openDatabase(db.id)}>
        <span className="dk-row-icon"><UiIcon name={DB_ICON[db.kind] ?? 'database'} size={14}/></span>
        <span className="dk-row-text"><span className="dk-row-main">{db.name}</span><span className="dk-row-sub">{where(db)}</span></span>
      </div>)}
      <p className="fine-print dk-pad">{tr('memory-places.mcpServersSkillsAndSsh')}</p>
    </div>
    <aside className="dk-split-detail" aria-label={tr('memory-places.selectedDatabase')}>{!open ? <p className="dk-empty">{tr('memory-places.selectADatabaseToSee')}</p> : <div className="dk-insp">
      <div className="dk-insp-head"><UiIcon name={DB_ICON[open.kind] ?? 'database'} size={22}/><h3>{open.name}</h3></div>
      <dl className="dk-facts"><dt>{tr('memory-places.kind')}</dt><dd>{open.engine || open.kind}</dd><dt>{tr('memory-places.where')}</dt><dd className="dk-path" title={open.path}>{open.path || '—'}</dd>
        {open.service && <><dt>{tr('memory-places.service')}</dt><dd>{open.service}{open.image ? ` · ${open.image}` : ''}</dd></>}
        {open.bytes > 0 && <><dt>{tr('memory-places.size')}</dt><dd>{kb(open.bytes)}</dd></>}
        {open.tables.length > 0 ? <><dt>{tr('memory-places.tables')}</dt><dd>{open.tables.slice(0, 6).join(', ')}{open.tables.length > 6 ? ` +${open.tables.length - 6}` : ''}</dd></> : open.tablesNote ? <><dt>{tr('memory-places.tables')}</dt><dd>{open.tablesNote}</dd></> : null}</dl>
      <h4>{tr('memory-places.agentsMay')}</h4>
      <p className="fine-print">{trn('memory-places.everyAgent', { value: LEVEL[x.defaultLevel] ? tr(LEVEL[x.defaultLevel]) : x.defaultLevel })}</p>
      <ul className="dk-who-after">{x.access.map(a => <li key={a.agentId}><Avatar name={agents[a.agentId] ?? a.agentId}/><span>{agents[a.agentId] ?? a.agentId}</span>
        <select aria-label={tr('memory-places.whatMayDo', { value: String(agents[a.agentId] ?? a.agentId) })} value={a.level} onChange={e => void d.setLevel(slug, a.agentId, e.target.value as 'exists')}>{Object.entries(LEVEL).map(([v, l]) => <option key={v} value={v}>{tr(l)}</option>)}</select>
        <IconButton icon="close" label={tr('memory-places.backToTheDefault')} onClick={() => void d.setLevel(slug, a.agentId, null)}/></li>)}</ul>
      {others.length > 0 && <label className="dk-field">{tr('memory-places.letAnAgentSeeMore')}<select value="" onChange={e => { if (e.target.value) void d.setLevel(slug, e.target.value, 'tables'); }}><option value="">{tr('memory-places.chooseAnAgent')}</option>{others.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>}
      <p className="fine-print">{tr('memory-places.theseLevelsHoldForAll')}</p>
    </div>}</aside>
  </div>;
}

// ---------------------------------------------------------------- memory files (read-only)
/** The readable memory file of one place as one agent sees it (board M24 D3): two small pickers, the file, nothing else. */
export function FilesView({ client, drawers, agents }: { client: SessionClient; drawers: ReadonlyArray<{ id: string; name: string }>; agents: Readonly<Record<string, string>> }) {
  const ids = Object.keys(agents);
  const [drawer, setDrawer] = useState(drawers[0]?.id ?? 'owner');
  const [agent, setAgent] = useState(ids.find(i => /main/i.test(i)) ?? ids[0] ?? '');
  const [file, setFile] = useState<{ count: number; content: string } | null | 'none' | 'error'>(null);
  useEffect(() => { if (!drawers.some(d => d.id === drawer) && drawers[0]) setDrawer(drawers[0].id); }, [drawers]);
  useEffect(() => { if (!agent && ids[0]) setAgent(ids.find(i => /main/i.test(i)) ?? ids[0]); }, [ids.length]);
  useEffect(() => {
    if (!agent) return;
    let live = true; setFile(null);
    void (async () => {
      try {
        const r = await client.request({ method: 'GET', path: `/api/memory/files/${encodeURIComponent(drawer)}?agentId=${encodeURIComponent(agent)}` } as never);
        if (!live) return;
        const b = r.body as { count?: number; content?: string } | null;
        setFile(r.status === 200 && b && typeof b.content === 'string' ? { count: b.count ?? 0, content: b.content } : r.status === 404 || r.status === 403 ? 'none' : 'error');
      } catch { if (live) setFile('error'); }
    })();
    return () => { live = false; };
  }, [client, drawer, agent]);
  return <div className="dk-files">
    <div className="dk-list-bar dk-files-bar">
      {drawers.length > 1 && <label className="dk-field-inline">{tr('memory-places.file')}<select value={drawer} onChange={e => setDrawer(e.target.value)}>{drawers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
      <label className="dk-field-inline">{tr('memory-places.asReadBy')}<select value={agent} onChange={e => setAgent(e.target.value)}>{Object.entries(agents).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
      <span className="dk-toolbar-gap"/>{file && typeof file === 'object' && <span className="fine-print">{file.count} {file.count === 1 ? 'entry' : 'entries'}</span>}
    </div>
    {file === null ? <p className="dk-empty" role="status">{tr('memory-places.readingTheFile')}</p>
      : file === 'none' ? <div className="dk-empty"><UiIcon name="file" size={20}/><p>{agents[agent] ?? tr('memory-places.thisAgent')} {tr('memory-places.doesNotReadThisPlace')}</p></div>
      : file === 'error' ? <p className="dk-empty">{tr('memory-places.theFileCouldNotBe')}</p>
      : <div className="dk-file-text" dir="auto"><Markdown text={readableDrawer(file.content)}/></div>}
    <p className="fine-print">{tr('memory-places.readOnlyEditsMadeIn')}</p>
  </div>;
}
