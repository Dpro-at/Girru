// MEM-UI-01 P5 (board M5, v3 in M15, desktop in M28): "Used N memories" under
// a reply with what it used, in the order it was loaded and why (Correct →
// Needs you, Move…, Move to Trash with Undo), the drawers open and not loaded; the Details cards
// "Where we left off", how the context was built (summaries) and speed.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ChatRecallController } from './chat-recall';
import { ago, drawerName, oneLine } from './memory-store';
import { SpeedCard } from './MemoryHealth';
import { UiIcon } from './ui-icons';
import { IconButton } from './desktop-ui';
import { citeLabel } from './doc-index';
import { canRevealFile, codeOffered, finderWord, openInCode, revealFile } from './code-open';
import type { RecallItem, RecallTrace } from './memory-recall-contract.js';
import { firstWordLine, memorySteps, seconds, timeParts } from './reply-timings';
import { tr, trn } from './i18n';

// Keys, read when shown so the chosen language is used.
const WHY: Record<string, string> = { pinned: 'chat-recall.whyPinned', topic: 'chat-recall.whyTopic', graph: 'chat-recall.whyMap', meaning: 'chat-recall.whyMeaning', keyword: 'chat-recall.whyWords', handoff: 'chat-recall.whyHandoff', document: 'chat-recall.whyFile' };
const scopeWord = (d: string | null) => (!d || d === 'company' ? tr('chat-recall.scopeCompany') : d.startsWith('department:') ? tr('chat-recall.scopeDepartment', { name: d.slice(11) }) : drawerName(d));
/** Where a used item came from: a pinned scope fact, a handoff, or a memory drawer (with its score for a search hit). */
function whereOf(i: RecallItem): string {
  if (i.kind === 'handoff') return tr('chat-recall.handoffThisChat');
  if (i.kind === 'document') return `${i.cite ? citeLabel(i.cite, false) : tr('chat-recall.aDocument')}${i.state === 'changed' ? ` · ${tr('chat-recall.theFileChangedSince')}` : ''}`;
  if (i.kind === 'fact') return tr('chat-recall.scopePinnedFact', { scope: scopeWord(i.drawer) });
  if (i.state === 'forgotten' || i.state === 'deleted') return i.drawer ? tr('chat-recall.wasInDrawer', { drawer: drawerName(i.drawer) }) : tr('chat-recall.gone');
  const where = i.drawer ? drawerName(i.drawer) : tr('chat-recall.memoryWord');
  return i.state === 'moved' && i.nowIn ? tr('chat-recall.whereNowIn', { where, now: drawerName(i.nowIn) }) : `${where}${typeof i.score === 'number' && (i.why === 'meaning' || i.why === 'keyword') ? ` · ${tr('chat-recall.scoreValue', { score: i.score.toFixed(2) })}` : ''}`;
}
const textOf = (i: RecallItem) => (i.preview ? oneLine(i.preview) : i.state === 'forgotten' ? tr('chat-recall.forgottenSinceThisReply') : i.state === 'deleted' ? tr('chat-recall.movedToTrashSinceThis') : i.kind === 'handoff' ? tr('chat-recall.theNoteFromTheLast') : '—');

/** The chip under a finished reply; opens the list of what it used. */
export function RecallChip({ c, turn }: { c: ChatRecallController; turn: { key: string; role: string; runId: string | null; pending?: boolean; status?: string } }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  useEffect(() => { void c.ensure(turn); }, [c, turn.key, turn.status]);
  const t = c.trace(turn.key);
  // A reply that used nothing still shows the chip when a drawer was closed to it (board M15: "not loaded").
  if (!t || (t.items.length === 0 && !t.notLoaded?.drawers.length && !t.context.drawers?.noAccess.length)) return null;
  const open = s.open === turn.key;
  // Board M28 H1: one quiet chip; it opens what the reply used.
  const docs = t.items.filter(i => i.kind === 'document').length, mems = t.items.length - docs;
  const words = [mems || !docs ? `${mems} ${mems === 1 ? 'memory' : 'memories'}` : '', docs ? `${docs} ${docs === 1 ? 'document' : 'documents'}` : ''].filter(Boolean).join(' · ');
  // Board RT1 (approved 2026-11-29): the first word's time, and why only when a reply was slow.
  const fw = firstWordLine(t.context.timings);
  return <>
    <button type="button" className="recall-chip" aria-expanded={open} title={tr('chat-recall.whatThisReplyUsed')} onClick={() => c.toggle(turn.key)}><UiIcon name="layers" size={12}/>{trn('chat-recall.used', { words: words })}<span className="recall-chevron" data-open={open || undefined}><UiIcon name="chevron" size={10}/></span></button>
    {fw && <span className="recall-time">· {fw.text}{fw.reason && <span className="recall-time-why"> ({fw.reason})</span>}</span>}
  </>;
}

/** "What this reply used" (boards M15, M28 H1): why · what · where, with Correct, Move… and Move to Trash (undo) as icons. */
export function RecallPanel({ c, turnKey, onWrongPlace }: { c: ChatRecallController; turnKey: string; onWrongPlace?: (m: { id: string; text: string; drawerId: string }) => void }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const t = c.trace(turnKey);
  if (s.open !== turnKey || !t) return null;
  const loaded = t.context.drawers?.loaded ?? [...new Set(t.items.filter(i => i.kind === 'memory' && i.drawer).map(i => i.drawer!))];
  // Not loaded: the owner's drawers this reply did not open (closed to this agent = "no access").
  const blocked = (t.context.drawers?.noAccess ?? []).filter(d => !t.notLoaded?.drawers.some(x => x.drawer === d)).map(d => ({ drawer: d, why: 'no_access' as const }));
  const notLoaded = [...(t.notLoaded?.drawers ?? []), ...blocked].map(d => `${drawerName(d.drawer)}${d.why === 'no_access' ? ' (no access)' : d.why === 'archived' ? ' (archived)' : ''}`)
    .concat(t.notLoaded?.more ? [`${t.notLoaded.more} more`] : []);
  const correcting = s.correcting?.key === turnKey ? s.correcting : null;
  const fixing = correcting ? t.items.find(i => i.id === correcting.memoryId) : undefined;
  return <>
    <section className="recall-panel" aria-label={tr('chat-recall.whatThisReplyUsed')}>
      <div className="recall-head"><b>{tr('chat-recall.whatThisReplyUsed')}</b><span className="fine-print">{tr('chat-recall.inTheOrderItWas')}</span></div>
      {t.items.map(i => <div key={`${i.kind}:${i.id}`} className="recall-row" data-state={i.state}>
        <span className="recall-why" data-why={i.why}>{WHY[i.why] ? tr(WHY[i.why]) : i.why}</span>
        <span className="recall-what"><span dir="auto" className="recall-text">{textOf(i)}</span><span className="fine-print">{whereOf(i)}</span></span>
        <span className="recall-actions">
          {['changed', 'moved', 'forgotten'].includes(i.state) && <span className="recall-state" data-state={i.state}>{i.state}</span>}
          {i.kind === 'memory' && ['active', 'changed', 'moved'].includes(i.state) && <>
            <button type="button" className="recall-icon" aria-label={tr('chat-recall.correct')} title={tr('chat-recall.correctTheFixWaitsIn')} onClick={() => c.startCorrect(turnKey, i.id, i.preview ?? '')}><UiIcon name="pencil" size={13}/></button>
            {onWrongPlace && i.drawer && <button type="button" className="recall-icon" aria-label={tr('chat-recall.move')} title={tr('chat-recall.wrongPlaceMoveIt')} onClick={() => onWrongPlace({ id: i.id, text: i.preview ?? '', drawerId: i.nowIn ?? i.drawer! })}><UiIcon name="move" size={13}/></button>}
            <button type="button" className="recall-icon" aria-label={tr('chat-recall.moveToTrash')} title={tr('chat-recall.moveToTrashUndo')} disabled={s.busy} onClick={() => void c.trash(turnKey, i.id)}><UiIcon name="trash" size={13}/></button></>}
          {i.kind === 'document' && i.cite?.path && <DocActions c={c} cite={i.cite}/>}
          {i.kind === 'memory' && i.state === 'deleted' && s.trashed?.key === turnKey && s.trashed.memoryId === i.id && <button type="button" className="link-button" disabled={s.busy} onClick={() => void c.untrash()}>{tr('chat-recall.undo')}</button>}
        </span>
      </div>)}
      {s.notes[turnKey] && <span className="fine-print" role="status">{s.notes[turnKey]}</span>}
      <span className="fine-print">{loaded.length ? tr('chat-recall.drawersOpenForThisReply', { join: String(loaded.map(d => drawerName(d)).join(', ')) }) : tr('chat-recall.noDrawerWasOpenedFor')}{notLoaded.length ? tr('chat-recall.notLoaded', { join: String(notLoaded.join(', ')) }) : ''}{t.context.fromCache.pack ? tr('chat-recall.contextFromCache') : ''}</span>
    </section>
    {correcting && <form className="recall-correct" aria-label={tr('chat-recall.correctAMemory')} onSubmit={e => { e.preventDefault(); void c.correct(); }}>
      <h3>{trn('chat-recall.correct2', { oneLine: oneLine(fixing?.preview ?? '') })}</h3>
      <input aria-label={tr('chat-recall.correctedFact')} dir="auto" value={correcting.text} maxLength={50000} onChange={e => c.editCorrect(e.target.value)}/>
      <span className="actions"><button type="submit" className="primary" disabled={s.busy || !correcting.text.trim()}>{tr('chat-recall.sendFix')}</button><button type="button" onClick={() => c.cancel()}>{tr('chat-recall.cancel')}</button><span className="fine-print">{tr('chat-recall.theFixWaitsInNeeds')}</span></span>
    </form>}
  </>;
}

/** Details › Where we left off: the agent's handoff for this chat (done / left / next), editable by the owner. */
export function HandoffCard({ c, agentId, agentName }: { c: ChatRecallController; agentId: string; agentName: string }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  useEffect(() => { if (s.conversationId && s.handoffPhase === 'idle') void c.loadHandoff(); }, [c, s.conversationId, s.handoffPhase]);
  const h = s.handoff; const d = s.draft;
  return <section className="panel-card handoff-card" aria-label={tr('chat-recall.whereWeLeftOff')}>
    <h3>{tr('chat-recall.whereWeLeftOff')} {!d && <button type="button" className="link-button panel-head-tool" onClick={() => c.startEdit()}>{tr('chat-recall.edit')}</button>}</h3>
    {d ? <form className="handoff-form" onSubmit={e => { e.preventDefault(); void c.saveHandoff(agentId); }}>
      {(['done', 'left', 'next', 'questions'] as const).map(k => <label key={k}><span>{k === 'done' ? tr('chat-recall.done') : k === 'left' ? tr('chat-recall.left') : k === 'next' ? tr('chat-recall.next') : tr('chat-recall.openQuestions')}</span>
        <textarea rows={2} dir="auto" autoFocus={k === 'done'} value={d[k]} placeholder={tr('chat-recall.oneItemPerLine')} onChange={e => c.editDraft({ [k]: e.target.value })}/></label>)}
      <div className="actions"><button type="submit" className="primary" disabled={s.busy}>{tr('chat-recall.saveNote')}</button><button type="button" onClick={() => c.cancelEdit()}>{tr('chat-recall.cancel')}</button></div>
      {s.handoffNotice && <p className="card-notice" role="alert">{s.handoffNotice}</p>}
    </form>
      : s.handoffPhase === 'loading' ? <p className="muted">{tr('chat-recall.reading')}</p>
      : !h ? <p className="muted">{trn('chat-recall.noNoteYetWritesOne', { agentName: agentName })}</p>
      : <>
        <span className="fine-print">{h.source === 'owner' ? tr('chat-recall.you') : agentName} {trn('chat-recall.version', { ago: ago(h.createdAt), version: h.version })}</span>
        {h.done.length > 0 && <p><b className="handoff-done">{tr('chat-recall.done')}</b> — {h.done.join('; ')}</p>}
        {h.left.length > 0 && <p><b className="handoff-left">{tr('chat-recall.left')}</b> — {h.left.join('; ')}</p>}
        {h.next.length > 0 && <p><b className="handoff-next">{tr('chat-recall.next')}</b> — {h.next.join('; ')}</p>}
        {h.questions.length > 0 && <p><b>{tr('chat-recall.questions')}</b> — {h.questions.join('; ')}</p>}
      </>}
    <p className="fine-print">{tr('chat-recall.theAgentReadsThisAt')}</p>
  </section>;
}

/** Board RT1 (approved 2026-11-29): one bar until the first word, three lines, and the folded memory steps. */
function TimeWent({ t }: { t: NonNullable<RecallTrace['context']['timings']> }) {
  const [open, setOpen] = useState(false);
  const parts = timeParts(t);
  const total = parts ? parts.reduce((n, p) => n + p.ms, 0) : 0;
  const steps = memorySteps(t);
  const said = parts ? parts.map(p => `${p.label.toLowerCase()} ${seconds(p.ms)}`).join(', ') : '';
  return <div className="time-went">
    <h4>{tr('chat-recall.whereTheTimeWent')}</h4>
    {parts && total > 0 && <div className="time-bar" role="img" aria-label={tr('chat-recall.untilTheFirstWord', { seconds: String(seconds(t.firstVisibleMs)), said: String(said) })}>
      {parts.map(p => <span key={p.key} data-part={p.key} style={{ inlineSize: `${Math.max(2, (p.ms / total) * 100)}%` }}/>)}
    </div>}
    <div className="time-rows">
      {parts?.map(p => <span key={p.key}><i data-part={p.key} aria-hidden="true"/><span>{p.label}{p.key === 'start' && <span className="fine-print"> {tr('chat-recall.itWasNotLoaded')}</span>}</span><span>{seconds(p.ms)}</span></span>)}
      <span><i aria-hidden="true"/><span className="fine-print">{tr('chat-recall.firstWordReplyDone')}</span><span>{seconds(t.firstVisibleMs)} · {seconds(t.completeMs)}</span></span>
    </div>
    {steps.length > 0 && <button type="button" className="link-button time-steps-toggle" aria-expanded={open} onClick={() => setOpen(!open)}><UiIcon name="chevron" size={10}/>{tr('chat-recall.memorySteps')}</button>}
    {open && <div className="time-steps">{steps.map(x => <span key={x.label}><span>{x.label}</span><span>{x.value}</span></span>)}</div>}
    <span className="fine-print">{tr('chat-recall.timesOnlyNothingOfThe')}</span>
  </div>;
}

/** Details › How this reply's context was built (board M15): kept / summarised / dropped turns, cache, size, time; the stored summaries on request. */
export function ContextCard({ trace, c }: { trace: RecallTrace | null; c?: ChatRecallController }) {
  const s = useSyncExternalStore(c?.subscribe ?? noop, c?.getSnapshot ?? none, c?.getSnapshot ?? none);
  if (!trace) return null;
  const x = trace.context;
  const k = (n: number) => (n >= 1000 ? `${Math.round(n / 1024)}k` : String(n));
  const rows: Array<[string, string, string?]> = [
    [tr('chat-recall.turnsKeptInFull'), String(x.keptTurns)],
    [tr('chat-recall.olderTurnsAsSummaries'), x.summarisedTurns > 0 ? tr('chat-recall.turnsWithSummaries', { turns: String(x.summarisedTurns), summaries: tr('chat-recall.summaryCount', { count: x.summaries.length }) }) : tr('chat-recall.noneLower')],
    [tr('chat-recall.turnsDropped'), String(x.droppedTurns)],
    [tr('chat-recall.contextPackFromCache'), x.fromCache.pack ? tr('chat-recall.yesLower') : tr('chat-recall.noLower'), x.fromCache.pack ? 'ok' : undefined],
    [tr('chat-recall.recallFromCache'), x.fromCache.recall ? tr('chat-recall.yesLower') : tr('chat-recall.noLower'), x.fromCache.recall ? 'ok' : undefined],
    [tr('chat-recall.promptSize'), x.promptTokens ? tr('chat-recall.tokensCount', { n: x.promptTokens.toLocaleString('en') }) : '—'],
    [tr('chat-recall.budgetModelWindow'), x.budgetTokens || x.numCtx ? `${k(x.budgetTokens)} · ${k(x.numCtx)}` : '—'],
  ];
  // Board RT1: with timings the one "Time to first word" line becomes "Where the time went".
  if (!x.timings) rows.push([tr('chat-recall.timeToFirstWord'), x.ttftMs !== null ? tr('chat-recall.seconds', { s: (x.ttftMs / 1000).toFixed(1) }) : '—']);
  return <>
    <section className="panel-card" aria-label={tr('chat-recall.context')}>
      <h3>{tr('chat-recall.howThisReplySContext')}</h3>
      <div className="context-rows">{rows.map(([label, value, tone]) => <span key={label}><span>{label}</span><span data-tone={tone}>{value}</span></span>)}</div>
      {c && x.summaries.length > 0 && <button type="button" className="link-button" aria-expanded={s?.showSummaries} onClick={() => void c.toggleSummaries()}>{s?.showSummaries ? tr('chat-recall.hide') : tr('chat-recall.read')} the {x.summaries.length} {x.summaries.length === 1 ? 'summary' : 'summaries'} {trn('chat-recall.ofTurns1', { summarisedTurns: x.summarisedTurns })}</button>}
      {x.timings && <TimeWent t={x.timings}/>}
    </section>
    {s?.showSummaries && (s.summaries === null ? <p className="fine-print" role="status">{tr('chat-recall.readingTheSummaries')}</p> : s.summaries.map((m, n) => <section key={m.id} className="panel-card" aria-label={tr('chat-recall.summary')}>
      <span className="fine-print">{trn('chat-recall.summaryOfTurns', { value: n + 1, length: s.summaries!.length, firstTurn: m.firstTurn, lastTurn: m.lastTurn })} {m.source === 'model' ? tr('chat-recall.localModel') : m.source === 'fallback' ? tr('chat-recall.keptAutomatically') : 'inline'}</span>
      <p dir="auto">{m.text}</p>
    </section>))}
  </>;
}

/** Details › Speed (Health › cache). */
export function SpeedDetails({ c }: { c: ChatRecallController }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  useEffect(() => { void c.loadMetrics(); }, [c]);
  return s.metrics ? <SpeedCard m={s.metrics} title="Speed (Health › cache)"/> : null;
}
const noop = () => () => {};
const none = () => undefined;

/** KNOW-INDEX-01: Open (a text file, in Code) and Show in Finder for a cited file; a PDF only shows in Finder. */
function DocActions({ c, cite }: { c: ChatRecallController; cite: NonNullable<RecallItem['cite']> }) {
  const [note, setNote] = useState('');
  const path = cite.path!;
  const pdf = /\.pdf$/i.test(path);
  const say = (r: string) => setNote(r === 'outside' || r === 'not_allowed' ? tr('chat-recall.thisFileCanTBeOpened') : r === 'not_found' ? tr('chat-recall.theFileIsNoLonger') : r === 'failed' || r === 'no_code' ? tr('chat-recall.itCouldNotBeOpened') : '');
  return <>
    {!pdf && codeOffered() && <IconButton icon="eye" label={tr('chat-recall.openTheFile')} onClick={() => void openInCode(c.requester, path, null, { readOnly: true }).then(say)}/>}
    {canRevealFile() && <IconButton icon="folder" label={tr('chat-recall.showIn', { finderWord: String(finderWord()) })} onClick={() => void revealFile(c.requester, path).then(say)}/>}
    {note && <span className="fine-print" role="status">{note}</span>}
  </>;
}
