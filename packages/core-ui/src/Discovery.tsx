// "Found on this computer" (DISCOVER-01, board M17): projects on the left, the
// chosen project's items in the middle, the opened item on the right.
import { blockedReason } from './skill-display';
import { useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { CodingAppTile, codingAppName } from './CodingAppTile';
import { DiscoveryController, FILE_KIND_LABEL, KIND_LABEL, KIND_SHORT, STATE_LABEL } from './discovery-controller';
import { DISCOVERY_KINDS, DISCOVERY_STATES, FILE_KINDS } from './discovery-contract.js';
import type { DiscoveryItem, DiscoveryKind, DiscoveryPlace } from './discovery-contract.js';
import type { SessionClient } from './session';
import { tr, trn } from './i18n';

const ago = (iso: string | null) => {
  if (!iso) return tr('discovery.agoNever');
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? tr('discovery.agoJustNow') : m < 60 ? tr('discovery.agoMinutes', { m: String(m) }) : tr('discovery.agoHours', { h: String(Math.round(m / 60)) });
};
/** The button word for an item in each state (only the shown label; the state stays the id). */
const action = (state: DiscoveryItem['state']): string => {
  switch (state) {
    case 'new': return tr('discovery.import');
    case 'changed': return tr('discovery.update');
    case 'decision': return tr('discovery.actionReview');
    case 'imported': return tr('discovery.remove');
    case 'ignored': return tr('discovery.actionUndo');
    case 'gone': return tr('discovery.actionKeep');
  }
};
const rules = () => [
  tr('discovery.ruleOnlyReads'),
  tr('discovery.ruleNeverRead'),
  tr('discovery.ruleSecrets'),
  tr('discovery.ruleStartOff'),
  tr('discovery.ruleRemoveKeeps'),
];

export function Discovery({ client, active }: { client: SessionClient; active: boolean }) {
  const [c, setC] = useState<DiscoveryController>();
  useEffect(() => { const x = new DiscoveryController(client); setC(x); return () => x.dispose(); }, [client]);
  return c ? <DiscoveryView c={c} active={active}/> : <p className="fine-print" role="status">{tr('discovery.readingThisComputer')}</p>;
}

/** DISCOVER-02 (board M18): the folders and drives Girru may read; tick several, then allow them at once. */
export function FolderTree({ c }: { c: DiscoveryController }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const [adding, setAdding] = useState(false); const [folder, setFolder] = useState('');
  const pending = c.pendingPlaces(); const changes = pending.allow.length + pending.deny.length + pending.exclude.length;
  const row = (pl: DiscoveryPlace, depth: number): ReactElement => {
    const on = c.ticked(pl), open = s.places.open.includes(pl.id), kids = s.places.children[pl.id];
    const note = pl.state === 'exclude' ? tr('discovery.placeLeftOut') : pl.state === 'allow' ? tr('discovery.placeAllowed') : pl.inherited === 'allow' ? tr('discovery.placeInsideAllowed') : pl.kind === 'drive' ? tr('discovery.placeDrive') : tr('discovery.placeNotAllowed');
    return <li key={pl.id}>
      <div className="disc-place" style={{ paddingInlineStart: 4 + depth * 16 }}>
        {pl.hasChildren ? <button type="button" className="disc-caret" aria-expanded={open} aria-label={open ? tr('discovery.closePlace', { name: String(pl.name) }) : tr('discovery.openPlace', { name: String(pl.name) })} onClick={() => void c.openPlace(pl.id)}>{open ? '▾' : '▸'}</button> : <span className="disc-caret" aria-hidden="true"/>}
        <label className="check"><input type="checkbox" checked={on} onChange={e => c.tick(pl, e.target.checked)} aria-label={tr('discovery.girruMayRead', { name: String(pl.name) })}/><span className="disc-place-name"><b dir="auto">{pl.name}</b><span className="fine-print" dir="auto">{s.places.counts[pl.id] ?? note}{pl.id in s.places.ticks ? tr('discovery.changed') : ''}</span></span></label>
        {!(pl.id in s.places.counts) && <button type="button" className="link-button disc-count" onClick={() => void c.count(pl.id)}>{tr('discovery.count')}</button>}
      </div>
      {open && kids && <ul>{kids.map(k => row(k, depth + 1))}</ul>}
    </li>;
  };
  return <section className="disc-folders" aria-label={tr('discovery.foldersGirruMayRead')}>
    <h4>{tr('discovery.foldersGirruMayRead')}</h4>
    <p className="fine-print">{tr('discovery.tickFoldersThenAllowThem')}</p>
    {!s.places.top ? <p className="fine-print" role="status">{tr('discovery.listingFolders')}</p> : <ul className="disc-tree">{s.places.top.map(pl => row(pl, 0))}</ul>}
    {changes > 0 && <div className="disc-allow"><span className="fine-print">{changes} change{changes === 1 ? '' : 's'}</span><button type="button" className="primary" disabled={s.busy} onClick={() => void c.applyPlaces()}>{pending.allow.length && !pending.deny.length && !pending.exclude.length ? tr('discovery.allowFolder', { length: String(pending.allow.length), value: String(pending.allow.length === 1 ? '' : 's') }) : tr('discovery.saveFolders')}</button></div>}
    {adding ? <div className="disc-add"><input aria-label={tr('discovery.folderOrDrivePath')} placeholder="/Volumes/Work or ~/Projects" value={folder} onChange={e => setFolder(e.target.value)}/><button type="button" disabled={!folder.trim() || s.busy} onClick={() => { void c.addPlace(folder); setFolder(''); setAdding(false); }}>{tr('discovery.allow')}</button><button type="button" className="link-button" onClick={() => setAdding(false)}>{tr('discovery.cancel')}</button></div>
      : <button type="button" onClick={() => setAdding(true)}>{tr('discovery.addADriveOrFolder')}</button>}
    {s.view && <div className="disc-kinds"><b>{tr('discovery.whatToRead')}</b>
      {FILE_KINDS.map(k => <label key={k} className="check"><input type="checkbox" checked={s.view!.settings.kinds[k]} disabled={s.busy} onChange={e => void c.setFileKind(k, e.target.checked)}/>{FILE_KIND_LABEL[k]}</label>)}
      <span className="fine-print">{tr('discovery.wordPdfExcelAndImages')}</span>
    </div>}
    <p className="disc-never">{tr('discovery.neverReadEvenInAn')}</p>
  </section>;
}

/** `kinds` limits the list (Settings › Memory › Sources shows memory kinds; skills, MCP and SSH live in their own sections); `noFolders` leaves the folder tree to Folders and drives. */
export function DiscoveryView({ c, active, kinds, noFolders = false }: { c: DiscoveryController; active: boolean; kinds?: readonly DiscoveryKind[]; noFolders?: boolean }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  useEffect(() => { if (active && s.phase === 'idle') void c.load(); }, [active, c, s.phase]);
  useEffect(() => { if (active && !s.places.top) void c.loadPlaces(); }, [active, c, s.places.top]);
  if (s.phase === 'idle' || (s.phase === 'loading' && !s.view)) return <p className="fine-print" role="status">{tr('discovery.readingThisComputerMemoryFiles')}</p>;
  if (s.phase === 'error' || !s.view) return <p className="fine-print">{s.notice} <button type="button" className="link-button" disabled={s.scanning} onClick={() => void (s.permissionPending ? c.scan() : c.load())}>{s.scanning ? tr('discovery.searching') : tr('discovery.tryAgain')}</button></p>;
  const v = s.view;
  const root = v.roots.find(r => r.id === s.rootId) ?? null;
  const shown = c.shown().filter(i => !kinds || kinds.includes(i.kind)); const counts = c.counts();
  const act = (it: DiscoveryItem) => {
    if (it.state === 'new' || it.state === 'changed') return void c.importIds([it.id]);
    if (it.state === 'ignored') return void c.ignore(it.id, false);
    if (it.state === 'gone') return void c.keep(it.id);
    return void c.open(it.id); // Review, and Remove (confirmed in the opened item)
  };
  const p = s.preview;
  const m = s.merge;
  const otherRoots = v.roots.filter(r => r.id !== 'computer' && r.watch);
  return <div className="disc">
    <div className="disc-side">
    {!noFolders && <FolderTree c={c}/>}
    <nav className="disc-roots" aria-label={tr('discovery.projectsFound')}>
      <span className="fine-print">{tr('discovery.byProjectFolder')}</span>
      {v.roots.map(r => <button key={r.id} type="button" className="disc-root" aria-current={r.id === s.rootId ? 'true' : undefined} onClick={() => c.setRoot(r.id)}>
        <span className="disc-root-name"><b dir="auto">{r.name}</b><span className="fine-print" dir="auto">{r.watch ? r.project : tr('discovery.notWatched')}</span></span>
        <span className="disc-root-count">{r.group && <span className="disc-pill">merged</span>}{r.fresh > 0 && <span className="disc-pill" data-tone="new">{r.fresh} new</span>}<span>{r.count}</span></span>
      </button>)}
    </nav>
    </div>
    <section className="disc-main" aria-label={tr('discovery.foundOnThisComputer')}>
      <div className="disc-head">
        <div><h3>{tr('discovery.foundOnThisComputer')}</h3><p className="fine-print">{tr('discovery.whatCodingAgentsLeftHere')}{v.leftOut > 0 ? tr('discovery.filesWereLeftOutCopies', { leftOut: String(v.leftOut) }) : ''}{v.allowedFolders === 0 ? tr('discovery.tickFoldersOnTheLeft') : ''}</p></div>
        <span className="fine-print">{trn('discovery.lastScan', { ago: ago(v.scannedAt) })}{v.ms ? ` · ${(v.ms / 1000).toFixed(1)} s` : ''}</span>
        <button type="button" disabled={s.scanning} onClick={() => void c.scan()}>{s.scanning ? tr('discovery.scanning') : tr('discovery.scanNow')}</button>
        <label className="term-check check"><input type="checkbox" checked={v.settings.watch} disabled={s.busy} onChange={e => void c.setWatch(e.target.checked, v.settings.intervalMinutes)}/>{tr('discovery.watch')}</label>
        <label className="disc-every check">every<select aria-label={tr('discovery.howOftenToScan')} value={v.settings.intervalMinutes} disabled={s.busy} onChange={e => void c.setWatch(v.settings.watch, Number(e.target.value) as 15 | 30 | 60)}>{[15, 30, 60].map(n => <option key={n} value={n}>{n} min</option>)}</select></label>
      </div>
      <div className="seg small" role="radiogroup" aria-label={tr('discovery.kind')}>
        {(['all', ...DISCOVERY_KINDS.filter(k => !kinds || kinds.includes(k))] as const).map(k => <button key={k} type="button" role="radio" aria-checked={s.kind === k} onClick={() => c.setKind(k)}>{k === 'all' ? tr('discovery.all') : KIND_LABEL[k]} <span className="muted">{counts.kind[k] ?? 0}</span></button>)}
      </div>
      <div className="seg small" role="radiogroup" aria-label={tr('discovery.state')}>
        <button type="button" role="radio" aria-checked={s.state === 'all'} onClick={() => c.setState('all')}>{tr('discovery.anyState')}</button>
        {DISCOVERY_STATES.map(k => <button key={k} type="button" role="radio" aria-checked={s.state === k} onClick={() => c.setState(k)}>{STATE_LABEL[k]} <span className="muted">{counts.state[k] ?? 0}</span></button>)}
      </div>
      {s.result && <p className="card-notice" role="status">{s.result}</p>}
      {s.notice && <p className="card-notice" role="alert">{s.notice}</p>}
      {root && <div className="disc-list">
        <div className="disc-list-head">
          <b dir="auto">{root.name}</b>
          {root.path && <span className="fine-print disc-path" dir="ltr" title={root.path}>{root.path}</span>}
          {root.project && <span className="disc-pill" data-tone="ok">{root.project}</span>}
          <span className="disc-push"/>
          {root.group ? <button type="button" className="link-button" disabled={s.busy} onClick={() => void c.separate(root.id)}>{tr('discovery.separateAgain')}</button>
            : root.id !== 'computer' && root.watch && <button type="button" className="link-button" disabled={s.busy} onClick={() => c.startMerge([root.id], root.name)}>{tr('discovery.mergeWith')}</button>}
          {root.id !== 'computer' && !root.group && <button type="button" className="link-button" disabled={s.busy} onClick={() => void c.setRootWatch(root.id, !root.watch)}>{root.watch ? tr('discovery.stopWatchingThisProject') : tr('discovery.watchThisProjectAgain')}</button>}
        </div>
        {root.group && <p className="fine-print disc-members">{tr('discovery.oneProjectMadeOf')} {root.group.members.map(x => x.path).join('  +  ')}{tr('discovery.theFoldersStayWhereThey')}</p>}
        {(root.hidden ?? []).length > 0 && <p className="fine-print disc-members">{tr('discovery.notShownFromThisProject')} {root.hidden!.map(k => <button key={k} type="button" className="link-button" onClick={() => void c.hideKind(root.id, k, false)}>{trn('discovery.showAgain', { value: KIND_LABEL[k] })}</button>)}</p>}
        {!shown.length ? <p className="fine-print disc-empty">{tr('discovery.nothingHereWithThisKind')}</p> : <ul>
          {shown.map(it => <li key={it.id} className="disc-row" data-open={p?.id === it.id ? 'true' : undefined}>
            <input type="checkbox" aria-label={tr('discovery.select', { name: String(it.name) })} checked={s.selected.includes(it.id)} disabled={s.busy || !(it.state === 'new' || it.state === 'changed')} onChange={() => c.toggle(it.id)}/>
            {codingAppName(it.app) ? <span className="disc-kind disc-kind-app" title={`${codingAppName(it.app)} · ${KIND_SHORT[it.kind]}`}><CodingAppTile app={it.app} size={20}/></span> : <span className="disc-kind">{KIND_SHORT[it.kind]}</span>}
            <button type="button" className="disc-item" onClick={() => void c.open(it.id)}><b dir="auto">{it.name}</b><span className="fine-print" dir="auto">{it.from}</span></button>
            <span className="disc-to" dir="auto">{it.to}</span>
            <span className="disc-pill" data-tone={it.state}>{STATE_LABEL[it.state]}</span>
            <span className="disc-acts">
              <button type="button" className={it.state === 'new' || it.state === 'changed' || it.state === 'decision' ? 'primary' : undefined} disabled={s.busy} onClick={() => act(it)}>{it.kind === 'note' && it.state === 'imported' ? tr('discovery.open') : action(it.state)}</button>
              {(it.state === 'new' || it.state === 'changed' || it.state === 'decision') && <button type="button" className="disc-quiet" disabled={s.busy} onClick={() => void c.ignore(it.id, true)}>{tr('discovery.donTShowAgain')}</button>}
            </span>
          </li>)}
        </ul>}
        <div className="disc-bulk">
          <span className="fine-print">{s.selected.length} selected</span>
          <button type="button" className="primary" disabled={!s.selected.length || s.busy} onClick={() => void c.importIds(s.selected)}>{s.busy ? tr('discovery.working') : tr('discovery.importSelected')}</button>
          <button type="button" disabled={!shown.some(i => i.state === 'new' || i.state === 'changed') || s.busy} onClick={() => { c.clear(); shown.filter(i => i.state === 'new' || i.state === 'changed').slice(0, 100).forEach(i => c.toggle(i.id)); }}>{tr('discovery.selectNewAndChanged')}</button>
          {s.selected.length > 0 && <button type="button" disabled={s.busy} onClick={() => void c.ignoreMany(s.selected)}>{tr('discovery.donTShowTheseAgain')}</button>}
          {s.kind !== 'all' && <button type="button" disabled={s.busy} onClick={() => void c.hideKind(root.id, s.kind as DiscoveryItem['kind'], true)}>{trn('discovery.donTShowFromThis', { toLowerCase: KIND_LABEL[s.kind as DiscoveryItem['kind']].toLowerCase() })}</button>}
          {s.selected.length > 0 && <button type="button" className="link-button" onClick={() => c.clear()}>{tr('discovery.clear')}</button>}
          <span className="fine-print disc-push">{tr('discovery.memoryFilesGoInAs')}</span>
        </div>
      </div>}
    </section>
    <aside className="disc-preview" aria-label={m ? tr('discovery.mergeFolders') : tr('discovery.itemPreview')}>
      {m && <section className="disc-merge" aria-label={tr('discovery.mergeFolders')}>
        <span className="fine-print">{tr('discovery.showAsOneProject')}</span>
        <h4>{trn('discovery.mergeFolder', { length: m.ids.length })}{m.ids.length === 1 ? '' : 's'}</h4>
        <span className="fine-print">{tr('discovery.onlyHowGirruShowsThem')}</span>
        <ul>{m.ids.map(id => { const r = v.roots.find(x => x.id === id); return <li key={id}><b dir="auto">{r?.name ?? id}</b><span className="fine-print" dir="ltr">{r?.path}</span>{m.ids.length > 1 && <button type="button" className="link-button" onClick={() => c.setMerge({ ids: m.ids.filter(x => x !== id) })}>{tr('discovery.remove')}</button>}</li>; })}</ul>
        <label className="disc-field">{tr('discovery.addAProject')}<select value="" onChange={e => e.target.value && c.setMerge({ ids: [...m.ids, e.target.value] })}><option value="">{tr('discovery.choose')}</option>{otherRoots.filter(r => !m.ids.includes(r.id)).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <label className="disc-field">{tr('discovery.projectName')}<input value={m.name} maxLength={80} onChange={e => c.setMerge({ name: e.target.value })}/></label>
        <div className="actions"><button type="button" className="primary" disabled={m.ids.length < 2 || !m.name.trim() || s.busy} onClick={() => void c.merge()}>{tr('discovery.mergeIntoOneProject')}</button><button type="button" onClick={() => c.cancelMerge()}>{tr('discovery.cancel')}</button></div>
      </section>}
      {!m && s.previewLoading && <p className="fine-print" role="status">{tr('discovery.opening')}</p>}
      {!m && !p && !s.previewLoading && <p className="fine-print">{tr('discovery.openAnItemToSee')}</p>}
      {!m && p && <>
        <div className="disc-preview-head">
          <span className="fine-print" data-tone={p.state}>{STATE_LABEL[p.state]}</span>
          <h4 dir="auto">{KIND_SHORT[p.kind]} {p.name}</h4>
          <span className="fine-print" dir="auto">{trn('discovery.fromReadOnly', { from: p.from })}</span>
          <span className="fine-print" dir="auto">{trn('discovery.goesTo', { to: p.to })}</span>
        </div>
        <pre className="disc-text" dir="auto">{p.text}{p.truncated ? '\n…' : ''}</pre>
        {p.blocked && <p className={p.blocked === 'metadata_only' ? 'fine-print' : 'card-notice'} role={p.blocked === 'metadata_only' ? 'status' : 'alert'}>{blockedReason(p.blocked)}</p>}
        {p.kind === 'mcp' && p.secrets.length > 0 && !p.blocked && <fieldset className="disc-secret">
          <legend>{p.secrets.length === 1 ? tr('discovery.aSecretWasFound') : tr('discovery.secretsWereFound', { length: String(p.secrets.length) })} ({p.secrets.join(', ')})</legend>
          <label className="check"><input type="radio" name="disc-secret" checked={s.secret === 'credentials'} onChange={() => c.setSecret('credentials')}/>{tr('discovery.saveItInCredentialsEncrypted')}</label>
          <label className="check"><input type="radio" name="disc-secret" checked={s.secret === 'leave'} onChange={() => c.setSecret('leave')}/>{tr('discovery.leaveItOnThisComputer')}</label>
          <span className="fine-print">{tr('discovery.aSecretNeverBecomesMemory')}</span>
        </fieldset>}
        {p.kind === 'mcp' && <p className="fine-print">{tr('discovery.theServerIsAddedSwitched')}</p>}
        {p.kind === 'skill' && <p className="fine-print">{tr('discovery.theSkillJoinsTheLibrary')}</p>}
        <div className="actions">
          {(p.state === 'new' || p.state === 'changed' || p.state === 'decision' || (p.kind === 'note' && p.state === 'imported')) && !p.blocked &&
            <button type="button" className="primary" disabled={s.busy} onClick={() => void c.importOpen()}>{p.kind === 'mcp' ? tr('discovery.addServerOff') : p.kind === 'skill' ? tr('discovery.addSkillOff') : p.state === 'changed' ? tr('discovery.update') : p.state === 'imported' ? tr('discovery.readAgain') : tr('discovery.import')}</button>}
          {p.state === 'imported' && p.kind !== 'note' && <button type="button" disabled={s.busy} onClick={() => void c.remove(p.id)}>{tr('discovery.removeFromGirru')}</button>}
          {p.state !== 'ignored' && p.state !== 'imported' && <button type="button" disabled={s.busy} onClick={() => void c.ignore(p.id, true)}>{tr('discovery.ignore')}</button>}
          <button type="button" className="link-button" onClick={() => c.close()}>{tr('discovery.close')}</button>
        </div>
      </>}
      {v.suggestions.length > 0 && <section className="disc-suggest" aria-label={tr('discovery.suggestedMerges')}><b>{tr('discovery.suggestedMerges')}</b>
        {v.suggestions.map(x => <div key={x.key}><span dir="auto">{x.a.name} + {x.b.name}</span><button type="button" onClick={() => c.startMerge([x.a.id, x.b.id], x.b.name)}>{tr('discovery.merge')}</button><button type="button" className="link-button" onClick={() => void c.dismissSuggestion(x)}>{tr('discovery.notTheSame')}</button></div>)}
      </section>}
      <section className="disc-rules" aria-label={tr('discovery.rulesOfThisPage')}><b>{tr('discovery.rulesOfThisPage')}</b>{rules().map(r => <span key={r}>· {r}</span>)}</section>
    </aside>
  </div>;
}
