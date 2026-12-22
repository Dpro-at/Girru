// MEM-UI-01 P3 (board M3): search + filter chips, the memory table (server
// paged), and the topic history side panel with Edit, Move drawer, Forget.
import { useSyncExternalStore } from 'react';
import { MemoryExplorerController, searchTime } from './memory-explorer';
import { ago, agentLabel, drawerName, oneLine } from './memory-store';
import { drawerKinds, memoryTypes } from './agent-card-contract.js';
import type { Drawer, MemoryType } from './agent-card-contract.js';
import { UiIcon } from './ui-icons';
import { tr, trn } from './i18n';

/** Drawer kind → label key (translated where it is shown). */
const KIND_LABEL: Record<string, string> = { owner: 'memory-explorer.kindAboutYou', experience: 'memory-explorer.kindLessons', project: 'memory-explorer.kindProject', task: 'memory-explorer.kindTask', people: 'memory-explorer.kindPerson' };
const KIND_NAME: Record<string, string> = { project: 'memory-explorer.projectName', task: 'memory-explorer.taskName', people: 'memory-explorer.personName' };
const Bars = ({ n }: { n: number }) => { const on = Math.round(n / 2); return <span className="imp" role="img" aria-label={tr('memory-explorer.importanceOf10', { n: String(n) })}>{[0, 1, 2, 3, 4].map(i => <i key={i} data-on={i < on || undefined}/>)}</span>; };
const CHANGE: Record<string, string> = { create: 'memory-explorer.changeCreated', update: 'memory-explorer.changeChanged', move: 'memory-explorer.changeMoved', delete: 'memory-explorer.changeDeleted', forget: 'memory-explorer.changeForgotten', restore: 'memory-explorer.changeRestored' };
function byLine(by: string | undefined, agents: Readonly<Record<string, string>>): string {
  if (!by) return '';
  if (by === 'you') return tr('memory-explorer.byYou');
  if (by.startsWith('agent:')) return agentLabel(by, agents);
  return by;
}

/** Drawers a memory can move to: the fixed ones plus every project / person drawer seen in this scope. */
function drawerChoices(facets: Readonly<Record<string, number>>, extra: string[]): string[] {
  return [...new Set(['owner', 'experience', ...Object.keys(facets), ...extra])].filter(d => d && d !== '?');
}

const SOURCE: Record<string, string> = { owner: 'memory-explorer.sourceYou', agent: 'memory-explorer.sourceAgent', outsider: 'memory-explorer.sourceOutsider', chat: 'memory-explorer.sourceChat', conversation: 'memory-explorer.sourceChat', learning: 'memory-explorer.sourceLearned', import: 'memory-explorer.sourceImport', memory_file: 'memory-explorer.sourceMemoryFile', retention: 'memory-explorer.sourceRetention' };

export function Explorer({ c, agents, onMove }: { c: MemoryExplorerController; agents: Readonly<Record<string, string>>; onMove?: (m: { id: string; text: string; drawerId: string; topicKey: string | null }) => void }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const open = c.item(s.open);
  const choices = drawerChoices(s.facets.drawer, open ? [open.drawerId] : []);
  const shownAll = s.items.length > 0 && s.items.every(i => s.checked.includes(i.id));
  return <div className="mem-explorer">
    <div className="mem-explorer-bar">
      <form className="memory-search mem-explorer-search" role="search" onSubmit={e => { e.preventDefault(); void c.searchMeaning(); }}>
        <UiIcon name="search" size={13}/>
        <input type="search" aria-label={tr('memory-explorer.searchMemories')} placeholder={c.fixedScope?tr('memory-explorer.searchThisAgentSMemories'):tr('memory-explorer.searchEnterSearchesByMeaning')} value={s.query} onChange={e => c.setQuery(e.target.value)} onBlur={() => { if (!s.meaning) void c.load(); }} onKeyUp={e => { if (e.key !== 'Enter' && !s.query) void c.load(); }}/>
      </form>
      {s.meaning ? <span className="fine-print">{tr('memory-explorer.byMeaning')} <button type="button" className="link-button" onClick={() => void c.load()}>{tr('memory-explorer.showWordMatches')}</button></span> : <button type="button" className="link-button" onClick={() => void c.load()}>{tr('memory-explorer.findWords')}</button>}
      {!c.fixedScope&&<>      <label className="mem-chip-select">{tr('memory-explorer.drawer')}<select value={s.scope.startsWith('agent:') || s.scope.startsWith('department:') ? '' : s.scope} onChange={e => c.setScope(e.target.value || 'company')}>
        <option value="company">{tr('memory-explorer.allDrawers')}</option>
        {drawerChoices(s.facets.drawer, s.scope.includes(':') && !s.scope.startsWith('agent:') ? [s.scope] : ['owner', 'experience']).map(d => <option key={d} value={d}>{drawerName(d)}{s.facets.drawer[d] !== undefined ? ` · ${s.facets.drawer[d]}` : ''}</option>)}
      </select></label>
      <label className="mem-chip-select">{tr('memory-explorer.agent')}<select value={s.scope.startsWith('agent:') ? s.scope : ''} onChange={e => c.setScope(e.target.value || 'company')}>
        <option value="">{tr('memory-explorer.anyAgent')}</option>
        {Object.entries(agents).sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => <option key={id} value={`agent:${id}`}>{name}</option>)}
      </select></label>
</>}
      <label className="mem-chip-select">{tr('memory-explorer.type')}<select value={s.type} onChange={e => c.setType(e.target.value)}>
        <option value="">{tr('memory-explorer.anyType')}</option>
        {[...new Set([...Object.keys(s.facets.type), ...(s.type ? [s.type] : [])])].map(t => <option key={t} value={t}>{t}{s.facets.type[t] !== undefined ? ` · ${s.facets.type[t]}` : ''}</option>)}
      </select></label>
      <label className="mem-chip-select">{tr('memory-explorer.topic')}<select value={s.topic} onChange={e => c.setTopic(e.target.value as '' | 'has' | 'none')}>
        <option value="">{tr('memory-explorer.any')}</option><option value="has">{tr('memory-explorer.hasATopic')}</option><option value="none">{tr('memory-explorer.noTopic')}</option>
      </select></label>
      <label className="mem-chip-select">{tr('memory-explorer.source')}<select value={s.source} onChange={e => c.setSource(e.target.value)}>
        <option value="">{tr('memory-explorer.anyone')}</option>
        {[...new Set([...Object.keys(s.facets.source ?? {}), ...(s.source ? [s.source] : [])])].map(x => <option key={x} value={x}>{SOURCE[x] ? tr(SOURCE[x]) : x}{s.facets.source?.[x] !== undefined ? ` · ${s.facets.source[x]}` : ''}</option>)}
      </select></label>
      <label className="mem-chip-select">{tr('memory-explorer.importance')}<select value={s.importance} onChange={e => c.setImportance(e.target.value as typeof s.importance)}>
        <option value="">{tr('memory-explorer.any')}</option><option value="8-10">High (8–10)</option><option value="5-7">Medium (5–7)</option><option value="1-4">Low (1–4)</option>
      </select></label>
      <label className="mem-chip-select">{tr('memory-explorer.date')}<select value={s.since} onChange={e => c.setSince(e.target.value as typeof s.since)}>
        <option value="">{tr('memory-explorer.anyTime')}</option><option value="7">{tr('memory-explorer.last7Days')}</option><option value="30">{tr('memory-explorer.last30Days')}</option><option value="90">{tr('memory-explorer.last90Days')}</option>
      </select></label>
    </div>
    {s.notice && <p className="card-notice" role="alert">{s.notice}</p>}
    {s.result && <p className="memory-status" role="status">{s.result}</p>}
    {s.adding && <AddMemory c={c}/>}
    {s.checked.length > 0 && <div className="mem-bulk-bar">
      <span>{s.checked.length} selected</span>
      {s.bulk === null ? <><button type="button" onClick={() => c.askBulk('move')} disabled={s.busy}>{tr('memory-explorer.move')}</button><button type="button" className="mem-reject" onClick={() => c.askBulk('forget')} disabled={s.busy}>{tr('memory-explorer.forget')}</button><button type="button" className="link-button" onClick={() => c.checkAllShown(false)}>{tr('memory-explorer.clear')}</button></>
        : s.bulk === 'move' ? <><label className="mem-chip-select">{tr('memory-explorer.to')}<select value={s.bulkTo} onChange={e => c.setBulkTo(e.target.value)}><option value="">{tr('memory-explorer.chooseADrawer')}</option>{choices.map(d => <option key={d} value={d}>{drawerName(d)}</option>)}</select></label>
          <button type="button" className="primary" disabled={!s.bulkTo || s.busy} onClick={() => void c.runBulk()}>{trn('memory-explorer.move2', { length: s.checked.length })}</button><button type="button" onClick={() => c.cancelBulk()}>{tr('memory-explorer.cancel')}</button></>
        : <><span className="mem-warn-text">{trn('memory-explorer.forgetForGoodTheirHistory', { length: s.checked.length })}</span><button type="button" className="danger-solid" disabled={s.busy} onClick={() => void c.runBulk()}>{trn('memory-explorer.forget2', { length: s.checked.length })}</button><button type="button" onClick={() => c.cancelBulk()}>{tr('memory-explorer.keep')}</button></>}
    </div>}
    {s.meaning && !c.fixedScope && <div className="mem-search-line fine-print" role="status">
      <label className="mem-chip-select mem-as" title={tr('memory-explorer.searchAsSeeWhatAn')}>{tr('memory-explorer.as')}<select aria-label={tr('memory-explorer.searchAs')} value={s.as} onChange={e => c.setAs(e.target.value)}>
        <option value="">{tr('memory-explorer.you')}</option>
        {Object.entries(agents).sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <span>{s.searchInfo?.as ? tr('memory-explorer.asFindsIt', { name: String(s.searchInfo.as.name), length: String(s.items.length), value: tr('memory.entryNoun', { count: s.items.length }), value2: s.docs.length ? tr('memory-explorer.fileParts', { count: s.docs.length }) : '' })
        : tr('memory-explorer.foundBy', { length: String(s.items.length), value: s.searchInfo?.mode === 'words' ? tr('memory-explorer.wordSearch') : tr('memory-explorer.semanticSearch'), value2: String(s.meaningIn ? ` in ${drawerName(`project:${s.meaningIn}`)}` : '') })}
        {s.searchInfo && <> · <span className="mem-search-time" title={tr('memory-explorer.timeTheSearchTookOn')}>{searchTime(s.searchInfo)}</span></>}</span>
      {s.searchInfo?.mode === 'words' && <span>{tr('memory-explorer.meaningSearchIsOffThe')}</span>}
    </div>}
    <div className="mem-explorer-body" data-open={open ? 'true' : undefined}>
      <section className="mem-table" aria-label={tr('memory-explorer.memories')}>
        <div className="mem-table-head"><input type="checkbox" aria-label={tr('memory-explorer.selectAllShown')} checked={shownAll} onChange={e => c.checkAllShown(e.target.checked)}/><span>{tr('memory-explorer.memory')}</span><span>{tr('memory-explorer.topic')}</span><span>{tr('memory-explorer.drawer')}</span><span>{tr('memory-explorer.importance')}</span><span>{tr('memory-explorer.updated')}</span></div>
        {s.phase === 'loading' && <p className="empty-note" role="status">{tr('memory-explorer.loadingMemory')}</p>}
        {s.phase === 'error' && <p className="empty-note">{s.notice} <button type="button" className="link-button" onClick={() => void c.load()}>{tr('memory-explorer.tryAgain')}</button></p>}
        {s.phase === 'ready' && s.items.length === 0 && s.docs.length === 0 && (s.searchInfo?.as
          ? <p className="empty-note">{trn('memory-explorer.findsNothingForInA', { name: s.searchInfo.as.name, oneLine: oneLine(s.query), name2: s.searchInfo.as.name })} <button type="button" className="link-button" onClick={() => c.startAdd()}>{tr('memory-explorer.addToMemory')}</button></p>
          : <p className="empty-note">{s.query ? tr('memory-explorer.noMemoryMatches') : tr('memory-explorer.thisScopeHasNoMemories')}</p>)}
        {s.items.map(i => <div key={i.id} className="mem-table-row" data-open={i.id === s.open || undefined} id={`memory-${i.id}`}>
          <input type="checkbox" aria-label={tr('memory-explorer.select')} checked={s.checked.includes(i.id)} onChange={() => c.toggleCheck(i.id)}/>
          <button type="button" className="mem-table-text" dir="auto" onClick={() => void c.openMemory(i.id)}>{oneLine(i.preview)}</button>
          <span className="mem-topic">{i.topicKey ?? ''}</span>
          <span className="fine-print">{drawerName(i.drawerId)}</span>
          <Bars n={i.importance}/>
          <span className="fine-print">{ago(i.createdAt)}</span>
        </div>)}
        {s.docs.map((d, n) => <div key={`doc-${n}`} className="mem-table-row mem-doc-row">
          <UiIcon name="file" size={13}/>
          <span className="mem-table-text" dir="auto" title={d.text}>{d.file}{d.page ? tr('memory-explorer.page', { page: String(d.page) }) : ''}: “{oneLine(d.text).slice(0, 160)}”</span>
          <span className="fine-print">{tr('memory-explorer.partOfAProjectFile')}</span>
        </div>)}
        <div className="mem-table-foot fine-print" role="status">
          {s.meaning ? tr('memory-explorer.foundByMeaning', { length: String(s.items.length) }) : tr('memory-explorer.showingOf', { length: String(s.items.length), total: String(s.total) })}
          {s.nextCursor && !s.meaning && <button type="button" onClick={() => void c.more()} disabled={s.busy}>{tr('memory-explorer.loadMore')}</button>}
        </div>
      </section>
      {open && <aside className="mem-history" aria-label={tr('memory-explorer.topicHistory')}>
        <div className="mem-history-head"><span className="fine-print">{open.topicKey ? tr('memory-explorer.topic2', { topicKey: String(open.topicKey) }) : ''}{drawerName(open.drawerId)}</span><button type="button" className="link-button" aria-label={tr('memory-explorer.close')} onClick={() => c.close()}>×</button></div>
        <h3 dir="auto">{oneLine(s.full ?? open.preview)}</h3>
        <div className="mem-chips"><span className="mem-chip">{open.type}</span><span className="mem-chip">{tr('memory-explorer.importanceN', { n: String(open.importance) })}</span>{open.sourceAgentId && <span className="mem-chip">{tr('memory-explorer.fromAgent', { agent: agentLabel(open.sourceAgentId, agents) })}</span>}</div>
        {s.detail && s.detail.id === open.id && <div className="mem-detail-facts">
          <span className="fine-print">{trn('memory-explorer.usedIn', { usedIn: s.detail.usage.usedIn })} {s.detail.usage.usedIn === 1 ? 'reply' : 'replies'}{s.detail.usage.lastUsedAt ? tr('memory-explorer.last', { ago: String(ago(s.detail.usage.lastUsedAt)) }) : ''} · {s.detail.readers.all ? tr('memory-explorer.readByEveryAgent') : tr('memory-explorer.readByOfAgents', { count: String(s.detail.readers.count), total: String(s.detail.readers.total) })}{s.detail.readers.archived ? tr('memory-explorer.archivedProjectNeverLoaded') : ''}</span>
          {s.detail.graph.entities.length > 0 && <span className="mem-chips">{tr('memory-explorer.onTheMap')} {s.detail.graph.entities.map(e => <span key={e.id} className="mem-chip" data-kind={e.kind}>{e.name}</span>)}</span>}
        </div>}
        {s.editing ? <div className="mem-edit">
          <textarea aria-label={tr('memory-explorer.memoryText')} dir="auto" rows={6} value={s.draft} maxLength={50000} onChange={e => c.editDraft(e.target.value)}/>
          <label className="field inline"><span>{tr('memory-explorer.importance')}</span><input type="range" min={1} max={10} value={s.draftImportance} onChange={e => c.editImportance(Number(e.target.value))}/><span>{s.draftImportance}</span></label>
          <div className="actions"><button type="button" className="primary" disabled={s.busy || !s.draft.trim()} onClick={() => void c.saveEdit()}>{tr('memory-explorer.saveAsANewVersion')}</button><button type="button" onClick={() => c.cancelEdit()}>{tr('memory-explorer.cancel')}</button></div>
        </div> : <>
          <h4>{tr('memory-explorer.history')}</h4>
          {s.versions === null ? <p className="fine-print" role="status">{tr('memory-explorer.readingTheHistory')}</p> : s.versions.length === 0 ? <p className="fine-print">{tr('memory-explorer.noHistoryRecorded')}</p>
            : <ol className="mem-timeline">{s.versions.map((v, n) => <li key={v.version} data-current={n === 0 || undefined}>
              <span className="fine-print">v{v.version} · {ago(v.createdAt)} · {CHANGE[v.change] ? tr(CHANGE[v.change]) : v.change}{v.by ? ` ${byLine(v.by, agents)}` : ''}{v.proposal ? tr('memory-explorer.approvedByYou') : ''}</span>
              <span dir="auto">{v.content ? oneLine(v.content) : '—'}</span>
            </li>)}</ol>}
        </>}
        {s.moving && <div className="mem-move">
          <label className="mem-chip-select">{tr('memory-explorer.moveTo')}<select value={s.moveTo} onChange={e => c.setMoveTo(e.target.value)}><option value="">{tr('memory-explorer.chooseADrawer')}</option>{choices.filter(d => d !== open.drawerId).map(d => <option key={d} value={d}>{drawerName(d)}</option>)}</select></label>
          <div className="actions"><button type="button" className="primary" disabled={!s.moveTo || s.busy} onClick={() => void c.move()}>{tr('memory-explorer.move3')}</button><button type="button" onClick={() => c.cancelMove()}>{tr('memory-explorer.cancel')}</button></div>
          <p className="fine-print">{tr('memory-explorer.theMemoryKeepsItsHistory')}</p>
        </div>}
        {s.confirmForget && <div className="mem-move"><p className="mem-warn-text">{tr('memory-explorer.forgetThisMemoryForGood')}</p>
          <div className="actions"><button type="button" className="danger-solid" disabled={s.busy} onClick={() => void c.forget()}>{tr('memory-explorer.forgetForGood')}</button><button type="button" onClick={() => c.cancelForget()}>{tr('memory-explorer.keep')}</button></div></div>}
        {!s.editing && !s.moving && !s.confirmForget && <div className="mem-history-actions">
          <button type="button" onClick={() => c.startEdit()}>{tr('memory-explorer.edit')}</button>
          <button type="button" onClick={() => (onMove ? onMove({ id: open.id, text: s.full ?? open.preview, drawerId: open.drawerId, topicKey: open.topicKey }) : c.startMove())}>{tr('memory-explorer.moveDrawer')}</button>
          <button type="button" className="mem-reject mem-push" onClick={() => c.askForget()}>{tr('memory-explorer.forget')}</button>
        </div>}
      </aside>}
    </div>
  </div>;
}

function AddMemory({ c }: { c: MemoryExplorerController }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const a = s.adding!;
  const keyed = a.drawer.kind === 'project' || a.drawer.kind === 'task' || a.drawer.kind === 'people';
  return <form className="mem-card mem-add" aria-label={tr('memory-explorer.newMemory')} onSubmit={e => { e.preventDefault(); void c.saveAdd(); }}>
    <div className="mem-add-row">
      <label>{tr('memory-explorer.drawer')}<select value={a.drawer.kind} onChange={e => c.editAdd({ drawer: { kind: e.target.value as Drawer['kind'] } })}>{drawerKinds.map(k => <option key={k} value={k}>{KIND_LABEL[k] ? tr(KIND_LABEL[k]) : k}</option>)}</select></label>
      {keyed && <label>{KIND_NAME[a.drawer.kind] ? tr(KIND_NAME[a.drawer.kind]) : a.drawer.kind}<input value={a.drawer.key ?? ''} maxLength={64} placeholder={a.drawer.kind === 'project' ? tr('memory-explorer.eGFlowxtra') : tr('memory-explorer.eGAhmed')} onChange={e => c.editAdd({ drawer: { kind: a.drawer.kind, key: e.target.value } })}/></label>}
      <label>{tr('memory-explorer.type')}<select value={a.type} onChange={e => c.editAdd({ type: e.target.value as MemoryType })}>{memoryTypes.map(t => <option key={t} value={t}>{t}</option>)}</select></label>
      <label>{tr('memory-explorer.topicKey')}<input value={a.topicKey} maxLength={80} placeholder="e.g. owner-drinks" onChange={e => c.editAdd({ topicKey: e.target.value })}/></label>
    </div>
    <label>{tr('memory-explorer.whatToRemember')}<textarea rows={3} autoFocus dir="auto" value={a.content} maxLength={50000} onChange={e => c.editAdd({ content: e.target.value })}/></label>
    <div className="actions">
      <label className="field inline"><span>{tr('memory-explorer.importance')}</span><input type="range" min={1} max={10} value={a.importance} onChange={e => c.editAdd({ importance: Number(e.target.value) })}/><span>{a.importance}</span></label>
      <button type="submit" className="primary" disabled={s.busy || !a.content.trim()}>{tr('memory-explorer.saveMemory')}</button>
      <button type="button" onClick={() => c.cancelAdd()}>{tr('memory-explorer.cancel')}</button>
    </div>
    <p className="fine-print">{tr('memory-explorer.withATopicKeyA')}</p>
  </form>;
}
