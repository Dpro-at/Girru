// MEM-FINISH-01 (board M13): the "Review safe fixes" dialog (memory doctor)
// and the "Move to another drawer" dialog.
import { useState, useSyncExternalStore } from 'react';
import { MemoryMoveController } from './memory-move';
import { MemoryHealthController, CHECKS } from './memory-health';
import { ago, drawerName, oneLine } from './memory-store';
import { tr, trn } from './i18n';

const agentsWord = (n: number | null) => (n === null ? '…' : String(n));

export function MoveDialog({ c, from }: { c: MemoryMoveController; from?: string }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  if (!s.memory) return null;
  const m = s.memory;
  const toName = s.to ? s.targets.find(t => t.drawer === s.to)?.name ?? drawerName(s.to) : null;
  return <section className="mem-modal" role="dialog" aria-modal="false" aria-labelledby="mem-move-title">
    <div className="mem-modal-head"><span className="fine-print">{from ?? tr('memory.fromExplorerMoveDrawerOr')}</span><h3 id="mem-move-title">{tr('memory.moveToAnotherDrawer')}</h3></div>
    <div className="mem-modal-quote">
      <span dir="auto">{oneLine(m.text)}</span>
      <span className="fine-print">{trn('memory.nowIn', { drawerName: drawerName(m.drawerId) })}{m.topicKey ? tr('memory.topic', { topicKey: String(m.topicKey) }) : ''}{s.usedIn !== null ? tr('memory.usedIn', { usedIn: String(s.usedIn), value: String(s.usedIn === 1 ? 'reply' : 'replies') }) : ''}</span>
    </div>
    <label className="mem-modal-field">{tr('memory.moveTo')}<input type="search" placeholder={tr('memory.searchDrawersAndProjects')} value={s.query} onChange={e => void c.search(e.target.value)}/></label>
    <div className="mem-modal-list" role="listbox" aria-label={tr('memory.drawers')}>
      {s.targets.length === 0 && <p className="fine-print">{tr('memory.noDrawerOrProjectMatches')}</p>}
      {s.targets.map(t => <button key={t.drawer} type="button" role="option" aria-selected={s.to === t.drawer} onClick={() => void c.pick(t.drawer)}><span>{t.name}</span><span className="fine-print">{t.note}</span></button>)}
    </div>
    <label className="mem-modal-field">{tr('memory.whyOptionalKeptInIts')}<input placeholder={tr('memory.savedInTheWrongProject')} value={s.reason} maxLength={200} onChange={e => c.setReason(e.target.value)}/></label>
    <div className="mem-modal-quote">
      {toName ? <span>{trn('memory.afterTheMoveItIs', { toName: toName, agentsWord: agentsWord(s.readersAfter), drawerName: drawerName(m.drawerId), agentsWord2: agentsWord(s.readersNow) })}</span> : <span>{tr('memory.pickWhereItBelongs')}</span>}
      <span className="fine-print">{tr('memory.theMoveIsANew')}</span>
    </div>
    {s.notice && <p className="card-notice" role="alert">{s.notice}</p>}
    <div className="actions mem-push-down"><button type="button" className="primary" disabled={!s.to || s.busy} onClick={() => void c.move()}>{tr('memory.move')}</button><button type="button" onClick={() => c.close()}>{tr('memory.cancel')}</button></div>
  </section>;
}

/** The doctor's kinds as the dialog names them (board M13). */
export const FIX_TEXT: Record<string, string> = {
  duplicate: 'Keep the one with a topic key (else the oldest); delete the extra copies',
  expired: 'Delete working / experience items past their expiry',
  'embedding-missing': 'Index with the current model',
  'embedding-stale': 'Re-index (skipped while the model does not answer)',
  'orphan-versions': 'Close the history of a memory that no longer exists',
  'broken-drawer': 'Move to the default drawer of its type',
  'topic-key-invalid': 'Normalise, or clear when the standard key is taken',
  'graph-orphan': 'Remove map links and entities that no memory mentions',
};

export function SafeFixDialog({ c }: { c: MemoryHealthController }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const [groups, setGroups] = useState(false);
  if (!s.fixing || !s.report) return null;
  const r = s.report;
  const kinds = CHECKS.flatMap(ch => ch.kinds.map(k => ({ kind: k, label: ch.kinds.length > 1 ? (k === 'embedding-missing' ? tr('memory.missingMeaningIndex') : tr('memory.oldMeaningIndex')) : ch.label })));
  const dupGroups = r.issues.filter(i => i.kind === 'duplicate');
  const items = c.count(s.kinds);
  return <section className="mem-modal" role="dialog" aria-modal="false" aria-labelledby="mem-fix-title">
    <div className="mem-modal-head"><span className="fine-print">{tr('memory.fromHealthCheckChecked')} {ago(r.checkedAt) === 'now' ? tr('memory.justNow') : tr('memory.timeAgo', { ago: String(ago(r.checkedAt)) })}</span><h3 id="mem-fix-title">{tr('memory.reviewSafeFixes')}</h3><span className="fine-print">{tr('memory.pickWhatToFixDeleted')}</span></div>
    <div className="mem-modal-kinds">{kinds.map(k => { const n = r.counts[k.kind] ?? 0; return <label key={k.kind}>
      <input type="checkbox" checked={s.kinds.includes(k.kind)} disabled={n === 0} aria-label={k.label} onChange={() => c.toggleKind(k.kind)}/>
      <span><b>{k.label}</b><span className="fine-print">{FIX_TEXT[k.kind]}</span></span>
      <span className="mem-modal-count" data-tone={n === 0 ? 'ok' : s.kinds.includes(k.kind) ? 'warn' : undefined}>{n}</span>
    </label>; })}</div>
    {dupGroups.length > 0 && <button type="button" className="link-button" aria-expanded={groups} onClick={() => setGroups(!groups)}>{groups ? tr('memory.hide') : tr('memory.show')} the {dupGroups.length} duplicate {dupGroups.length === 1 ? 'group' : 'groups'} ›</button>}
    {groups && <ul className="mem-modal-groups">{dupGroups.map((g, i) => <li key={i}>{drawerName(g.drawerId)} · {g.memoryIds.length} copies{g.detail ? ` · ${g.detail}` : ''}</li>)}</ul>}
    {s.stale && <div className="mem-bridge-warn mem-modal-stale"><span>{tr('memory.memoryChangedSinceThisCheck')}</span><button type="button" disabled={s.busy} onClick={() => void c.check(true)}>{tr('memory.checkAgain')}</button></div>}
    {s.notice && !s.stale && <p className="card-notice" role="alert">{s.notice}</p>}
    <div className="actions mem-push-down">
      <button type="button" className="primary" disabled={s.busy || !s.kinds.length || s.stale} onClick={() => void c.fix()}>{trn('memory.fix', { length: s.kinds.length })} {s.kinds.length === 1 ? 'kind' : 'kinds'} · {items} {items === 1 ? 'item' : 'items'}</button>
      <button type="button" onClick={() => c.cancelFix()}>{tr('memory.cancel')}</button>
    </div>
  </section>;
}
