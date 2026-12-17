import { useEffect, useSyncExternalStore } from 'react';
import { traitNames } from './personality-contract.js';
import { labels } from './personality-library';
import type { PersonalityController } from './personality';
import { tr, trn, dateLocale } from './i18n';

const STATUS_KEYS: Record<string, string> = { pending: 'personality.statusPending', approved: 'personality.statusApproved', rejected: 'personality.statusRejected', cancelled: 'personality.statusCancelled', stale: 'personality.statusStale', expired: 'personality.statusExpired' };
const SOURCE_KEYS: Record<string, string> = { agent: 'personality.sourceAgent', evolution: 'personality.sourceEvolution', owner: 'personality.sourceOwner' };
const statusText = (status: string) => STATUS_KEYS[status] ? tr(STATUS_KEYS[status]) : status;
const sourceText = (source: string) => SOURCE_KEYS[source] ? tr(SOURCE_KEYS[source]) : source;
const when = (t: string | null | undefined) => t ? new Date(t).toLocaleString(dateLocale()) : '—';
const label = (n: string) => (labels as Record<string, string>)[n] ?? n;

/**
 * PL5 "Needs you": changes an agent suggests about its own personality, one
 * question at a time. Nothing changes until the owner agrees (the decision
 * carries the review hash it was shown); agreeing never grants tools or permissions.
 */
export function PersonalityReview({ controller, agentName = tr('personality.thisAgent') }: { controller: PersonalityController; agentName?: string }) {
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const p = s.detail, busy = s.phase === 'loading' || s.phase === 'deciding';
  const canDecide = s.owner && s.phase === 'ready' && p?.status === 'pending' && s.consent;
  const pending = s.proposals.filter(x => x.status === 'pending');
  useEffect(() => { if (s.owner && s.agentId && s.phase === 'idle') void controller.list(); }, [controller, s.owner, s.agentId, s.phase]);
  useEffect(() => { if (s.phase === 'ready' && !p && pending[0]) void controller.open(pending[0].id); }, [controller, s.phase, p, pending[0]?.id]);
  if (!s.owner) return null;
  if (['error', 'conflict', 'unknown', 'denied'].includes(s.phase)) return <section className="ag-needs" aria-label={tr('personality.suggestedPersonaChanges')}><p role="status">{s.notice ?? tr('personality.suggestionsCouldNotBeRead')} <button type="button" className="link-button" onClick={() => void controller.list()}>{tr('personality.readAgain')}</button></p></section>;
  const earlier = s.proposals.filter(x => x.status !== 'pending');
  // Decided, cancelled or out-of-date suggestions stay readable, newest first as the server lists them.
  const history = earlier.length > 0 && <details className="ag-details ag-earlier"><summary>{trn('personality.earlierSuggestions', { small: <small>({earlier.length})</small> })}</summary>
    <ul>{earlier.map(x => <li key={x.id}><button type="button" className="link-button" disabled={busy} aria-pressed={p?.id === x.id} onClick={() => void controller.open(x.id)}>{statusText(x.status)} · {when(x.createdAt)}</button><small className="personality-copy" dir="auto">{x.reason}</small></li>)}</ul></details>;
  if (!p) return history ? <section className="ag-earlier-box" aria-label={tr('personality.earlierSuggestions2')}>{history}</section> : null;
  const changed = traitNames.filter(n => p.delta[n] !== undefined && p.delta[n] !== 0);
  const at = Math.max(0, pending.findIndex(x => x.id === p.id));
  // STORE-MAP-01 P4 (T7b, T7d): a text change shows before → after next to the trait bars.
  const textChange = p.proposedText !== undefined && p.proposedText !== p.baseText;
  const outside = p.origin === 'file';
  return <section className="ag-needs" aria-label={tr('personality.suggestedPersonaChanges')}>
    <div className="ag-head-row"><b>{outside ? <>{trn('personality.sPersonalityTextChangedOutside', { bdi: <bdi>{agentName}</bdi> })}</> : <>{trn('personality.suggestsASmallChange', { bdi: <bdi>{agentName}</bdi> })}</>}</b><small className="ag-muted">{p.status === 'pending' ? tr('personality.ofItChangesNothingUntil', { value: String(at + 1), length: String(pending.length) }) : statusText(p.status)}</small></div>
    {outside ? <p className="personality-copy">{tr('personality.theFilePersonalityMdWas')}</p>
      : <p className="personality-copy" dir="auto">“{p.reason}”</p>}
    {textChange && <div className="ag-text-diff" aria-label={tr('personality.textBeforeAndAfter')}>
      <pre className="ag-text-before" dir="auto" aria-label={tr('personality.now')}>{p.baseText || tr('personality.noText')}</pre>
      <pre className="ag-text-after" dir="auto" aria-label={tr('personality.suggested')}>{p.proposedText || tr('personality.noText')}</pre>
    </div>}
    <div className="ag-delta">{changed.map(n => <span key={n} className="ag-delta-row"><span>{label(n)}</span>
      <span className="ag-bar"><i style={{ inlineSize: `${p.baseTraits[n]}%` }}/><i data-next style={{ inlineSize: `${p.proposedTraits[n]}%` }}/></span><span className="ag-delta-n">{p.baseTraits[n]} → {p.proposedTraits[n]}</span></span>)}</div>
    <details className="ag-details"><summary>{trn('personality.whatItNoticedAndEvery', { length: p.evidence.length })}</summary>
      {p.evidence.length > 0 && <ul>{p.evidence.map((e, i) => <li className="personality-copy" key={i}><bdi>{e}</bdi></li>)}</ul>}
      <p className="fine-print">{tr('personality.writtenByTheAgentInformation')}</p>
      <table className="persona-delta"><caption>{changed.length ? tr('personality.allTraits0100Would', { length: String(changed.length) }) : tr('personality.allTraits0100None')}</caption><thead><tr><th>{tr('personality.trait')}</th><th>{tr('personality.now')}</th><th>{tr('personality.suggested')}</th><th>{tr('personality.change')}</th></tr></thead>
        <tbody>{traitNames.map(n => <tr key={n} data-changed={changed.includes(n) || undefined}><th scope="row">{n}</th><td>{p.baseTraits[n]}</td><td>{p.proposedTraits[n]}</td><td>{p.delta[n] === undefined || p.delta[n] === 0 ? '—' : `${p.delta[n]! > 0 ? '+' : ''}${p.delta[n]}`}</td></tr>)}</tbody></table>
      <dl className="ag-tech"><dt>{tr('personality.suggestion')}</dt><dd><bdi dir="ltr">{p.id}</bdi></dd><dt>{tr('personality.fromVersion')}</dt><dd>{p.baseVersion}</dd><dt>{tr('personality.source')}</dt><dd>{sourceText(p.source)}</dd><dt>{tr('personality.created')}</dt><dd>{when(p.createdAt)}</dd><dt>{tr('personality.reviewHash')}</dt><dd className="personality-hash"><bdi dir="ltr">{p.reviewHash}</bdi></dd>
        {p.appliedVersion !== null && p.appliedVersion !== undefined && <><dt>{tr('personality.appliedAsVersion')}</dt><dd>{p.appliedVersion}</dd></>}</dl>
    </details>
    {p.status === 'pending' ? <div className="ag-needs-foot">
      <label className="ag-check"><input type="checkbox" checked={s.consent} disabled={s.phase !== 'ready'} onChange={e => controller.review(e.target.checked)}/>{tr('personality.iReadTheChangeAnd')}</label>
      <button type="button" disabled={!canDecide} onClick={() => void controller.decide('reject')}>{tr('personality.no')}</button>
      <button type="button" className="primary" disabled={!canDecide} onClick={() => void controller.decide('approve')}>{tr('personality.agree')}</button>
    </div> : <p className="fine-print">{statusText(p.status)}{p.decidedAt ? ` · ${new Date(p.decidedAt).toLocaleString(dateLocale())}` : ''}{p.decisionNote ? ` · ${p.decisionNote}` : ''}{busy ? '' : ' '}{pending.length > 0 && <button type="button" className="link-button" onClick={() => void controller.open(pending[0].id)}>{tr('personality.nextSuggestion')}</button>}</p>}
    {history}
  </section>;
}
