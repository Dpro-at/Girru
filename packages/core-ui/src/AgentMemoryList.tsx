// Board AG3a: an agent's memories as the same quiet list as the Memory window
// (one search field, no row of filters), grouped by topic, with an inspector
// for the selected memory: Edit, Move, History and Forget.
import { useMemo, useSyncExternalStore } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { MemoryExplorerController } from './memory-explorer';
import type { ExplorerItem } from './memory-pages-contract.js';
import { ago, drawerName, oneLine } from './memory-store';
import { kindOf } from './MemoryDesktop';
import { IconButton, WithSwatches } from './desktop-ui';
import { UiIcon } from './ui-icons';
import { tr, trn, dateLocale } from './i18n';

const CHANGE: Record<string, string> = { create: 'created', update: 'changed', move: 'moved', delete: 'deleted', forget: 'forgotten', restore: 'restored' };
const topicName = (t: string) => t.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());

export function AgentMemoryList({ c }: { c: MemoryExplorerController }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const groups = useMemo(() => {
    const by = new Map<string, ExplorerItem[]>();
    for (const i of s.items) { const key = i.topicKey ?? ''; by.set(key, [...(by.get(key) ?? []), i]); }
    const named = [...by.entries()].filter(([key]) => key).sort((a, b) => b[1].length - a[1].length);
    return [...named, ...(by.has('') ? [['', by.get('')!] as [string, ExplorerItem[]]] : [])];
  }, [s.items]);
  const flat = groups.flatMap(([, items]) => items);
  const open = c.item(s.open);
  function keys(e: ReactKeyboardEvent) {
    if ((e.target as HTMLElement).closest('input, textarea, select')) return;
    const at = flat.findIndex(f => f.id === s.open);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = flat[Math.max(0, Math.min(flat.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) void c.openMemory(next.id);
    } else if (e.key === 'Enter' && s.open) { e.preventDefault(); c.startEdit(); }
    else if ((e.key === 'Backspace' || e.key === 'Delete') && s.open) { e.preventDefault(); c.askForget(); }
    else if (e.key === 'Escape' && s.open) { e.preventDefault(); c.close(); }
  }
  return <div className="ag-mem">
    <form className="ag-mem-search" role="search" onSubmit={e => { e.preventDefault(); void c.searchMeaning(); }}>
      <UiIcon name="search" size={13}/>
      <input type="search" aria-label={tr('agent.searchThisAgentSMemories')} placeholder={tr('agent.searchEnterSearchesByMeaning')} value={s.query} onChange={e => c.setQuery(e.target.value)} onKeyUp={e => { if (e.key !== 'Enter' && !s.query) void c.load(); }}/>
    </form>
    {s.notice && s.phase !== 'error' && <p className="card-notice" role="alert">{s.notice}</p>}
    {s.result && <p className="dk-inline-ok" role="status">{s.result}</p>}
    <div className="ag-mem-split" data-open={open ? 'true' : undefined}>
      <div className="dk-list" tabIndex={0} role="listbox" aria-label={tr('agent.memories')} onKeyDown={keys}>
        {s.phase === 'error' && <div className="dk-empty"><p>{s.notice}</p><button type="button" onClick={() => void c.load()}>{tr('agent.tryAgain')}</button></div>}
        {(s.phase === 'loading' || s.phase === 'idle') && <p className="dk-empty" role="status">{tr('agent.readingMemories')}</p>}
        {s.meaning && <p className="dk-inline-ok">{tr('agent.foundByMeaning')} <button type="button" className="link-button" onClick={() => void c.load()}>{tr('agent.showWordMatches')}</button></p>}
        {s.phase === 'ready' && s.items.length === 0 && <p className="dk-empty">{s.query ? tr('agent.noMemoryMatches') : tr('agent.itHasNotSavedAnything')}</p>}
        {groups.map(([topic, items]) => <section key={topic || '_'} className="dk-list-group">{(topic || groups.length > 1) && <h3>{topic ? topicName(topic) : tr('agent.other')}</h3>}
          {items.map(i => { const kind = kindOf(i); return <div key={i.id} className="dk-row" role="option" aria-selected={s.open === i.id} onClick={() => void c.openMemory(i.id)} onDoubleClick={() => void c.openMemory(i.id).then(() => c.startEdit())}>
            <span className="dk-row-icon" title={kind.word}><UiIcon name={kind.icon} size={14}/></span>
            <span className="dk-row-text"><span className="dk-row-main" dir="auto"><WithSwatches text={oneLine(i.preview)}/></span><span className="dk-row-sub">{kind.word} · {ago(i.createdAt)} · {drawerName(i.drawerId)}</span></span>
          </div>; })}
        </section>)}
        {s.nextCursor && !s.meaning && <p className="dk-more-row" role="status">{s.busy ? tr('agent.loadingMore') : <button type="button" className="link-button" onClick={() => void c.more()}>{tr('agent.loadMore')}</button>}</p>}
      </div>
      {open && <aside className="dk-insp ag-mem-insp" aria-label={tr('agent.selectedMemory')}>
        {s.editing ? <form className="dk-edit" onSubmit={e => { e.preventDefault(); void c.saveEdit(); }}>
          <textarea aria-label={tr('agent.memoryText')} dir="auto" rows={6} value={s.draft} maxLength={50000} autoFocus onChange={e => c.editDraft(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void c.saveEdit(); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); c.cancelEdit(); } }}/>
          <label className="dk-field-inline">{tr('agent.importance')}<input type="range" min={1} max={10} value={s.draftImportance} onChange={e => c.editImportance(Number(e.target.value))}/><span>{s.draftImportance}</span></label>
          <div className="actions"><button type="button" onClick={() => c.cancelEdit()}>{tr('agent.cancel')}</button><button type="submit" className="primary" disabled={s.busy || !s.draft.trim()}>{tr('agent.save')}</button></div>
          <p className="fine-print">{tr('agent.savedAsANewVersion')}</p>
        </form> : <p className="dk-insp-text" dir="auto"><WithSwatches text={s.full ?? open.preview}/></p>}
        {!s.editing && !s.moving && !s.confirmForget && <div className="dk-insp-icons">
          <IconButton icon="pencil" label={tr('agent.edit')} shortcut="↩" onClick={() => c.startEdit()}/>
          <IconButton icon="move" label={tr('agent.move')} onClick={() => c.startMove()}/>
          <IconButton icon="trash" label={tr('agent.forget')} shortcut="⌫" onClick={() => c.askForget()} danger/>
          <IconButton icon="close" label={tr('agent.close')} shortcut="esc" onClick={() => c.close()}/>
        </div>}
        {s.moving && <div className="ag-mem-ask">
          <label className="field">{tr('agent.moveTo')}<select value={s.moveTo} onChange={e => c.setMoveTo(e.target.value)}><option value="">{tr('agent.chooseAPlace')}</option>
            {[...new Set(['owner', 'experience', ...Object.keys(s.facets.drawer)])].filter(d => d && d !== '?' && d !== open.drawerId).map(d => <option key={d} value={d}>{drawerName(d)}</option>)}</select></label>
          <div className="actions"><button type="button" onClick={() => c.cancelMove()}>{tr('agent.cancel')}</button><button type="button" className="primary" disabled={!s.moveTo || s.busy} onClick={() => void c.move()}>{tr('agent.move2')}</button></div>
        </div>}
        {s.confirmForget && <div className="ag-mem-ask"><p>{tr('agent.forgetThisMemoryForGood')}</p>
          <div className="actions"><button type="button" onClick={() => c.cancelForget()}>{tr('agent.keep')}</button><button type="button" className="danger-solid" disabled={s.busy} onClick={() => void c.forget()}>{tr('agent.forget2')}</button></div></div>}
        <dl className="dk-facts">
          <dt>{tr('agent.kind')}</dt><dd><UiIcon name={kindOf(open).icon} size={13}/>{trn('agent.importance2', { word: kindOf(open).word, importance: open.importance })}</dd>
          <dt>{tr('agent.where')}</dt><dd>{drawerName(open.drawerId)}</dd>
          <dt>{tr('agent.from')}</dt><dd>{new Date(`${open.createdAt}Z`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })}</dd>
          {s.detail && s.detail.id === open.id && <><dt>{tr('agent.used')}</dt><dd>{s.detail.usage.usedIn ? tr('agent.inReplies', { count: s.detail.usage.usedIn }) : tr('agent.notUsedInAReply')}</dd></>}
          <dt>{tr('agent.history')}</dt><dd>{s.versions === null ? '…' : tr('agent.versionCount', { count: s.versions.length })}</dd>
        </dl>
        {s.versions && s.versions.length > 1 && <ol className="ag-mem-history">{s.versions.map(v => <li key={v.version}><span className="fine-print">{ago(v.createdAt)} · {CHANGE[v.change] ?? v.change}</span><span dir="auto">{v.content ? oneLine(v.content) : '—'}</span></li>)}</ol>}
      </aside>}
    </div>
  </div>;
}
