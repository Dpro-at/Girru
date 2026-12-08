// MEM-UI-01 P2 (board M2): filters, the list with bulk approve / reject, and
// the detail of the open item (a conflict: saved vs new, keep new / old / both
// / edit first; a proposal: its changes; a link: who → what).
import { useSyncExternalStore } from 'react';
import type { KeyboardEvent } from 'react';
import { FILTERS, KIND_WORD, MemoryReviewController, plainReasons } from './memory-review';
import { ago, drawerName } from './memory-store';
import type { Entry } from './memory';
import { tr, trn } from './i18n';

export function ReviewInbox({ c }: { c: MemoryReviewController }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  if (s.phase === 'error') return <p className="empty-note">{s.notice} <button type="button" className="link-button" onClick={() => void c.load()}>{tr('memory-review-inbox.tryAgain')}</button></p>;
  if (s.phase !== 'ready') return <p className="empty-note" role="status">{tr('memory-review-inbox.loadingWhatWaitsForYou')}</p>;
  const visible = c.visible();
  const item = s.items.find(i => i.key === s.open);
  function keys(e: KeyboardEvent<HTMLElement>) {
    if ((e.target as HTMLElement).closest('input, textarea, select')) return;
    const k = e.key.toLowerCase();
    if (k === 'j') { e.preventDefault(); c.step(1); }
    else if (k === 'k') { e.preventDefault(); c.step(-1); }
    else if (s.detail?.conflictWith && !s.busy && (k === 'a' || k === 'o' || k === 'b')) { e.preventDefault(); void c.decide(k === 'a' ? 'keep_new' : k === 'o' ? 'keep_old' : 'keep_both'); }
  }
  const all = visible.length > 0 && visible.every(i => s.checked.includes(i.key));
  return <div className="mem-inbox" onKeyDown={keys}>
    <nav className="mem-inbox-filters" aria-label={tr('memory-review-inbox.reviewFilters')}>
      <label className="mem-chip-select">{tr('memory-review-inbox.groupBy')}<select value={s.groupBy} onChange={e => void c.setGroupBy(e.target.value as typeof s.groupBy)}><option value="kind">{tr('memory-review-inbox.type')}</option><option value="scope">{tr('memory-review-inbox.scope')}</option><option value="department">{tr('memory-review-inbox.department')}</option><option value="agent">{tr('memory-review-inbox.agent')}</option></select></label>
      {s.groupBy === 'kind' ? FILTERS.map(([f, label]) => <button key={f} type="button" aria-pressed={s.filter === f} onClick={() => c.setFilter(f)}><span>{label}</span><span className="mem-count">{c.count(f)}</span></button>)
        : <>
          <button type="button" aria-pressed={s.group === null} onClick={() => c.setGroup(null)}><span>{tr('memory-review-inbox.all')}</span><span className="mem-count">{s.items.length}</span></button>
          {s.groups === null ? <p className="fine-print" role="status">{tr('memory-review-inbox.grouping')}</p> : s.groups.map(g => <button key={g.key} type="button" aria-pressed={s.group === g.key} onClick={() => c.setGroup(g.key)}>
            <span>{c.groupName(g.key)}{g.conflicts ? tr('memory-review-inbox.conflict', { conflicts: String(g.conflicts), value: String(g.conflicts === 1 ? '' : 's') }) : ''}{g.reviewerAgentId ? tr('memory-review-inbox.reviewer', { groupName: String(c.groupName(`agent:${g.reviewerAgentId}`)) }) : ''}</span><span className="mem-count">{g.count}</span></button>)}
        </>}
      {s.routine ? <div className="mem-routine">
        {s.routine.count ? <span>{trn('memory-review-inbox.acceptRoutine', { count: s.routine.count })} {s.routine.count === 1 ? 'fact' : 'facts'}{s.group ? tr('memory-review-inbox.inGroup', { group: String(c.groupName(s.group)) }) : ''}{tr('memory-review-inbox.conflictsAndImportantFactsStay')}</span> : <span>{tr('memory-review-inbox.noRoutineFactWaits')}{s.group ? tr('memory-review-inbox.inGroup', { group: String(c.groupName(s.group)) }) : ''}.</span>}
        <span className="actions">{s.routine.count > 0 && <button type="button" className="primary" disabled={s.busy} onClick={() => void c.acceptRoutine()}>{trn('memory-review-inbox.accept', { count: s.routine.count })}</button>}<button type="button" onClick={() => c.cancelRoutine()}>{tr('memory-review-inbox.cancel')}</button></span>
      </div> : <button type="button" className="ghost-outline" disabled={s.busy || !s.items.length} onClick={() => void c.previewRoutine()}>{tr('memory-review-inbox.acceptAllRoutine')}</button>}
      <p className="fine-print">{tr('memory-review-inbox.routineFactsAreSavedOn')}</p>
    </nav>
    <section className="mem-inbox-list" aria-label={tr('memory-review-inbox.itemsToReview')}>
      <div className="mem-inbox-bar">
        <label className="check"><input type="checkbox" aria-label={tr('memory-review-inbox.selectAll')} checked={all} disabled={!visible.length || s.busy} onChange={e => c.checkAll(e.target.checked)}/>{visible.length} {visible.length === 1 ? 'item' : 'items'}</label>
        {s.confirmBulk ? <span className="confirm-inline">{s.confirmBulk === 'approve' ? tr('memory-review-inbox.approve') : tr('memory-review-inbox.reject')} {s.checked.length}?<button type="button" className="link-button" onClick={() => void c.bulk()}>{tr('memory-review-inbox.confirm')}</button><button type="button" className="link-button" onClick={() => c.cancelBulk()}>{tr('memory-review-inbox.cancel')}</button></span>
          : <><button type="button" disabled={!s.checked.length || s.busy} onClick={() => c.askBulk('approve')}>{tr('memory-review-inbox.approveSelected')}</button>
            <button type="button" className="mem-reject" disabled={!s.checked.length || s.busy} onClick={() => c.askBulk('reject')}>{tr('memory-review-inbox.reject')}</button></>}
      </div>
      {visible.length === 0 && <p className="empty-note">{tr('memory-review-inbox.nothingWaitsHere')}</p>}
      <ul className="mem-inbox-items">{visible.map(i => <li key={i.key} data-open={i.key === s.open || undefined}>
        <input type="checkbox" aria-label={tr('memory-review-inbox.select')} checked={s.checked.includes(i.key)} disabled={s.busy} onChange={() => c.toggleCheck(i.key)}/>
        <button type="button" className="mem-inbox-item" aria-current={i.key === s.open ? 'true' : undefined} onClick={() => void c.openItem(i.key)}>
          <span className="mem-inbox-meta"><span className="mem-kind" data-kind={i.kind}>{KIND_WORD[i.kind]}</span><span className="fine-print">{c.label(i)}</span></span>
          <span className="mem-inbox-text" dir="auto">{s.texts[i.key] ?? '…'}</span>
        </button>
      </li>)}</ul>
    </section>
    <section className="mem-inbox-detail" aria-label={tr('memory-review-inbox.detail')}>
      {s.result && <p className="memory-status" role="status">{s.result}</p>}
      {s.notice && <p className="card-notice" role="alert">{s.notice}</p>}
      {!item ? <p className="empty-note">{s.items.length ? tr('memory-review-inbox.chooseAnItemOnThe') : tr('memory-review-inbox.allDoneNothingWaitsFor')}</p>
        : item.link ? <LinkDetail c={c}/>
        : s.detailBusy || !s.detail ? <p className="empty-note" role="status">{s.detailBusy ? tr('memory-review-inbox.reading') : ''}</p>
        : s.detail.conflictWith ? <ConflictDetail c={c}/> : <ProposalDetail c={c}/>}
      <div className="mem-inbox-keys fine-print"><span>{tr('memory-review-inbox.jKNext')}{s.detail?.conflictWith ? tr('memory-review-inbox.aKeepNewOKeep') : ''}</span></div>
    </section>
  </div>;
}

function ConflictDetail({ c }: { c: MemoryReviewController }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const d = s.detail!; const ch = d.changes[0];
  const before: Entry | undefined = ch && 'before' in ch ? ch.before : undefined;
  const after: Entry | undefined = ch && 'after' in ch ? ch.after : undefined;
  return <>
    <div className="mem-detail-head"><span className="mem-kind" data-kind="conflict">{tr('memory-review-inbox.conflict2')}</span><span className="fine-print">{trn('memory-review-inbox.from', { drawerName: drawerName(d.drawerId), pop: c.label({ key: '', kind: 'conflict', id: d.id, drawerId: d.drawerId, agent: d.agentId, createdAt: d.createdAt }).split(' · ').pop(), ago: ago(d.createdAt) })}</span></div>
    <h3 className="mem-detail-title">{tr('memory-review-inbox.aNewFactContradictsOne')}</h3>
    <div className="mem-versus">
      <div className="mem-card"><span className="fine-print">{trn('memory-review-inbox.savedBaseRevision', { baseRevision: d.baseRevision })}</span><span className="mem-versus-text" dir="auto">{before?.content ?? '—'}</span></div>
      <div className="mem-card mem-new"><span className="fine-print mem-new-label">{trn('memory-review-inbox.new', { ago: ago(d.createdAt) })}</span>
        {s.editing !== null ? <textarea aria-label={tr('memory-review-inbox.editTheNewFact')} dir="auto" rows={4} value={s.editing} maxLength={50000} onChange={e => c.editText(e.target.value)}/> : <span className="mem-versus-text" dir="auto">{after?.content ?? '—'}</span>}
      </div>
    </div>
    <div className="mem-why"><h4>{tr('memory-review-inbox.whyTheAgentAsks')}</h4><p>{d.note ?? tr('memory-review-inbox.sameTopicOppositeMeaningKeeping')}</p>
      {plainReasons(d.reasons).length > 0 && <p className="fine-print">{trn('memory-review-inbox.reasons', { join: plainReasons(d.reasons).join(', ') })}</p>}
      <p className="fine-print">{tr('memory-review-inbox.theAgentWroteThisText')}</p></div>
    <div className="actions">
      <button type="button" className="primary" disabled={s.busy || (s.editing !== null && !s.editing.trim())} onClick={() => void c.decide('keep_new')}>{s.editing !== null ? tr('memory-review-inbox.keepNewWithMyEdit') : tr('memory-review-inbox.keepNew')}</button>
      <button type="button" disabled={s.busy} onClick={() => void c.decide('keep_old')}>{tr('memory-review-inbox.keepOld')}</button>
      <button type="button" disabled={s.busy} onClick={() => void c.decide('keep_both')}>{tr('memory-review-inbox.keepBothDifferentTimes')}</button>
      {s.editing === null ? <button type="button" className="ghost-outline" disabled={s.busy || !after} onClick={() => c.startEdit()}>{tr('memory-review-inbox.editFirst')}</button>
        : <button type="button" className="ghost-outline" disabled={s.busy} onClick={() => c.cancelEdit()}>{tr('memory-review-inbox.cancelEdit')}</button>}
    </div>
  </>;
}

function ProposalDetail({ c }: { c: MemoryReviewController }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const d = s.detail!;
  const item = s.items.find(i => i.key === s.open)!;
  return <>
    <div className="mem-detail-head"><span className="mem-kind" data-kind={item.kind}>{KIND_WORD[item.kind]}</span><span className="fine-print">{c.label(item)} · {ago(d.createdAt)}</span></div>
    <h3 className="mem-detail-title">{d.changes.length === 1 ? (d.changes[0].op === 'add' ? tr('memory-review-inbox.rememberThis') : d.changes[0].op === 'update' ? tr('memory-review-inbox.changeThisMemory') : tr('memory-review-inbox.forgetThisMemory')) : tr('memory-review-inbox.changesToReview', { length: String(d.changes.length) })}</h3>
    {(d.note || plainReasons(d.reasons).length > 0) && <div className="mem-why">{d.note && <><h4>{tr('memory-review-inbox.whyTheAgentAsks')}</h4><p dir="auto">{d.note}</p></>}{plainReasons(d.reasons).length > 0 && <p className="fine-print">{trn('memory-review-inbox.reasons', { join: plainReasons(d.reasons).join(', ') })}</p>}</div>}
    <ol className="mem-changes">{d.changes.map((ch, i) => <li key={i} className="mem-versus">
      {'before' in ch && <div className="mem-card"><span className="fine-print">{tr('memory-review-inbox.now')}</span><span className="mem-versus-text" dir="auto">{ch.before.content}</span></div>}
      {'after' in ch && <div className="mem-card mem-new"><span className="fine-print mem-new-label">{ch.op === 'add' ? tr('memory-review-inbox.new2') : tr('memory-review-inbox.after')} {trn('memory-review-inbox.importance', { type: ch.after.type, importance: ch.after.importance })}</span><span className="mem-versus-text" dir="auto">{ch.after.content}</span></div>}
    </li>)}</ol>
    <p className="fine-print">{tr('memory-review-inbox.theAgentWroteThisText')}</p>
    <div className="actions">
      <button type="button" className="primary" disabled={s.busy} onClick={() => void c.approve('approve')}>{tr('memory-review-inbox.approve')}</button>
      <button type="button" className="mem-reject" disabled={s.busy} onClick={() => void c.approve('reject')}>{tr('memory-review-inbox.reject')}</button>
    </div>
  </>;
}

function LinkDetail({ c }: { c: MemoryReviewController }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const item = s.items.find(i => i.key === s.open)!; const l = item.link!;
  return <>
    <div className="mem-detail-head"><span className="mem-kind" data-kind="link">{tr('memory-review-inbox.newLink')}</span><span className="fine-print">{trn('memory-review-inbox.knowledgeMap', { ago: ago(l.createdAt) })}</span></div>
    <h3 className="mem-detail-title">{l.from.name} — {l.type.replace(/_/g, ' ')} → {l.to.name}</h3>
    <p>{trn('memory-review-inbox.foundIn', { length: l.memoryIds.length })} {l.memoryIds.length === 1 ? 'memory' : 'memories'}{tr('memory-review-inbox.anApprovedLinkHelpsReplies')}</p>
    <div className="actions">
      <button type="button" className="primary" disabled={s.busy} onClick={() => void c.approve('approve')}>{tr('memory-review-inbox.approveLink')}</button>
      <button type="button" className="mem-reject" disabled={s.busy} onClick={() => void c.approve('reject')}>{tr('memory-review-inbox.reject')}</button>
    </div>
  </>;
}
