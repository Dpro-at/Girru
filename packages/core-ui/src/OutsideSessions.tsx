/**
 * Runs › Running now: conversations of the coding apps that run outside Girru (board 06). Only watched, never stopped
 * or steered. All Girru has is the app's own history file, so the state is always "Unknown": the time of a file proves
 * neither that the app still works nor that it is done. Nothing is looked for until the owner asks.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { LocalImportController, SuggestResult } from './local-import';
import type { LocalSession } from './local-import-contract';
import { SUGGESTION_CHARS } from './local-import-contract.js';
import type { Project } from './conversations';
import { codingApps } from './provider-list.js';
import { ProviderMark } from './providers';
import { useNewestScroll } from './newest-scroll';
import { useTaskLink, type LinkTools } from './SessionTaskLink';
import { UiIcon } from './ui-icons';
import { tr, trn, dateLocale } from './i18n';

/** Opens the copy in a new chat of the named project; false when that project or its folder is not there any more. */
export type ContinueCopy = (target: { projectId: string; folder: string }, id: string, source: 'claude-code' | 'codex') => boolean;
const DAY = 86_400_000, MAX_SHOWN = 30;
const APP: Record<string, { id: string; name: string }> = Object.fromEntries(([['claude-code', 'claude'], ['codex', 'codex'], ['antigravity', 'gemini']] as const).map(([source, tool]) => { const a = codingApps.find(x => x.tool === tool)!; return [source, { id: a.id, name: a.name }]; }));

/** The conversations written to in the last 24 hours, newest first. */
export function outsideSessions(sessions: readonly LocalSession[], query = '', now = Date.now()): LocalSession[] {
  const words = query.trim().toLowerCase();
  return sessions.filter(s => APP[s.source] && now - Date.parse(s.updatedAt) < DAY && (!words || `${s.title} ${APP[s.source].name} ${s.project?.name ?? s.rootName ?? ''}`.toLowerCase().includes(words)))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}
/** A file time in the future (a wrong clock) says nothing about when it was used; small differences are normal. */
export const aheadOfClock = (iso: string, now = Date.now()) => Date.parse(iso) - now > 2 * 60_000;
const old = (x: LocalSession) => Date.now() - Date.parse(x.updatedAt) >= DAY;
const date = (iso: string) => new Date(iso).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
const clock = (iso: string) => new Date(iso).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' });
const quiet = (iso: string) => { if (aheadOfClock(iso)) return tr('runs.outsideClockAhead'); const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000)); return m < 60 ? tr('runs.outsideQuietMinutes', { count: m }) : tr('runs.outsideQuietHours', { count: Math.round(m / 60) }); };
const Unknown = () => <span className="st-state runs-state" data-state="unknown"><i aria-hidden="true"/>{tr('runs.outsideUnknown')}</span>;

export function OutsideList({ reader, query, selected, onSelect, asked }: { reader: LocalImportController; query: string; selected: string; onSelect: (id: string) => void; /** A conversation opened from its task: shown whatever its age and the search. */ asked?: string }) {
  const s = useSyncExternalStore(reader.subscribe, reader.getSnapshot, reader.getSnapshot), rows = outsideSessions(s.sessions, query), shown = rows.slice(0, MAX_SHOWN), extra = asked && !shown.some(x => x.id === asked) ? s.sessions.find(x => x.id === asked && APP[x.source]) : undefined;
  const row = (x: LocalSession) => <button key={x.id} type="button" role="option" aria-selected={selected === x.id} aria-current={selected === x.id ? 'true' : undefined} className="runs-row" onClick={() => onSelect(x.id)}>
      <span className="runs-kind" title={APP[x.source].name}><ProviderMark id={APP[x.source].id} size={15}/></span>
      <span className="runs-name"><span dir="auto">{x.title || tr('code.untitledSession')}</span></span>
      <span className="runs-who"><small>{x.project?.name ?? x.rootName}</small></span>
      <Unknown/>
      <span className="runs-when" title={day(x.updatedAt)}>{aheadOfClock(x.updatedAt) ? tr('runs.outsideTimeUnclear') : tr('runs.outsideSeen', { time: old(x) ? date(x.updatedAt) : clock(x.updatedAt) })}</span>
    </button>;
  return <div className="runs-outside" role="group" aria-label={tr('runs.outsideGirru')}>
    <p className="runs-outside-head"><strong>{tr('runs.outsideGirru')}</strong><small>{tr('runs.outsideOnlyWatched')}</small>
      <button type="button" disabled={s.phase === 'loading'} onClick={() => void reader.load()}><UiIcon name={s.phase === 'ready' ? 'refresh' : 'search'} size={13}/>{s.phase === 'loading' ? tr('runs.outsideLooking') : s.phase === 'ready' ? tr('runs.outsideLookAgain') : tr('runs.outsideLook')}</button></p>
    {s.phase === 'error' && <p role="alert" className="fine-print">{s.notice}</p>}
    {extra && <>{old(extra) && <p className="fine-print">{tr('runs.outsideOlder')}</p>}{row(extra)}</>}
    {s.phase === 'ready' && !rows.length && !extra && <p className="fine-print" role="status">{tr('runs.outsideNone')}</p>}
    {shown.map(row)}
    {rows.length > MAX_SHOWN && <p className="fine-print">{tr('runs.outsideNewest', { n: String(MAX_SHOWN), all: String(rows.length) })}</p>}
  </div>;
}

/** SESSION-MEMORY-01 (board 07): a short text, started from the last answer and changed by the owner, for the project's shared memory. */
const SUGGESTED: Record<SuggestResult, string> = { proposed: 'runs.suggestSent', already_known: 'runs.suggestKnown', not_proposed: 'runs.suggestNotAdded', no_project: 'runs.suggestNoProject', has_secret: 'runs.suggestSecret', unknown: 'runs.suggestFailed' };
export function SuggestToMemory({ reader, id, project, last, onClose }: { reader: LocalImportController; id: string; project: { id: string; name: string }; last: string; onClose: () => void }) {
  const [text, setText] = useState(last.slice(0, 1000)), [sending, setSending] = useState(false), [result, setResult] = useState<SuggestResult | null>(null);
  const done = result === 'proposed' || result === 'already_known';
  return <section className="runs-sect runs-suggest" aria-label={tr('runs.suggestTitle')}>
    <h4><UiIcon name="brain" size={14}/>{tr('runs.suggestTitle')}</h4>
    {!done && <><p className="runs-suggest-where"><UiIcon name="folder" size={13}/><span>{trn('runs.suggestWhere', { project: <bdi><strong>{project.name}</strong></bdi> })}</span></p>
      <label><small>{tr('runs.suggestSummary')}</small><textarea rows={5} dir="auto" maxLength={SUGGESTION_CHARS} value={text} disabled={sending} onChange={e => { setText(e.target.value); setResult(null); }}/></label>
      <p className="fine-print">{tr('runs.suggestOnlyThis')}</p></>}
    {result && <p role={done ? 'status' : 'alert'} className="fine-print">{tr(SUGGESTED[result])}</p>}
    <div className="runs-actions">{!done && <button type="button" className="primary" disabled={!text.trim() || sending} onClick={() => { setSending(true); setResult(null); void reader.suggest(id, project.id, text.trim()).then(r => { setResult(r); setSending(false); }); }}><UiIcon name="send" size={14}/>{tr('runs.suggest')}</button>}
      <button type="button" onClick={onClose}>{done ? tr('runs.suggestClose') : tr('runs.cancel')}</button></div>
  </section>;
}

/** The picked conversation, only while the list on screen still has it. */
export function OutsideInspector({ id, asked, ...rest }: { reader: LocalImportController; id: string; asked?: string; projects: readonly Project[]; onContinue?: ContinueCopy; links?: LinkTools }) {
  const s = useSyncExternalStore(rest.reader.subscribe, rest.reader.getSnapshot, rest.reader.getSnapshot), session = (asked === id ? s.sessions.filter(x => APP[x.source]) : outsideSessions(s.sessions)).find(x => x.id === id);
  return session ? <OutsideDetails {...rest} session={session}/> : <p className="fine-print">{tr('runs.chooseARunToSee')}</p>;
}

/** The newest messages of the picked conversation, and a copy of it in a new chat. */
function OutsideDetails({ reader, session: x, projects, onContinue, links }: { reader: LocalImportController; session: LocalSession; projects: readonly Project[]; onContinue?: ContinueCopy; links?: LinkTools }) {
  const s = useSyncExternalStore(reader.subscribe, reader.getSnapshot, reader.getSnapshot), app = APP[x.source], preview = s.preview?.id === x.id ? s.preview : undefined, box = useNewestScroll<HTMLDivElement>(preview), [refused, setRefused] = useState(false), [suggesting, setSuggesting] = useState(false);
  useEffect(() => { void reader.preview(x.id); return () => reader.closePreview(); }, [reader, x.id]);
  const source = x.source === 'claude-code' || x.source === 'codex' ? x.source : null, here = projects.filter(p => p.folder && p.folder === x.cwd), project = here.length === 1 ? here[0] : undefined;
  const task = useTaskLink(x, { id: project?.id, name: x.project?.name }, links);
  return <div className="runs-insp">
    <p className="runs-insp-kind">{tr('runs.outsideSession')} · {tr('runs.outsideUnknown')}</p>
    <h3 dir="auto">{x.title || tr('code.untitledSession')}</h3>
    <dl className="runs-facts">
      <dt>{tr('runs.app')}</dt><dd><ProviderMark id={app.id} size={15}/>{app.name}</dd>
      {(x.project?.name ?? x.rootName) && <><dt>{tr('runs.project')}</dt><dd>{x.project?.name ?? x.rootName}</dd></>}
      {task.line}
      <dt>{tr('runs.outsideLastSeen')}</dt><dd>{aheadOfClock(x.updatedAt) ? tr('runs.outsideTimeUnclear') : tr('runs.outsideFromHistory', { time: day(x.updatedAt) })}</dd>
    </dl>
    <div className="runs-outside-why"><UiIcon name="info" size={15}/><div><strong>{tr('runs.outsideCannotTell')}</strong><p>{quiet(x.updatedAt)}</p></div></div>
    <section className="runs-sect"><h4>{tr('runs.outsideLatest')}</h4>
      {s.previewLoading === x.id && <p role="status" className="fine-print">{tr('code.readingConversation')}</p>}
      {s.previewError && <p role="alert" className="fine-print">{s.previewError}</p>}
      <div className="runs-outside-box" ref={box}>
      {preview && preview.older !== null && <button type="button" className="link" disabled={s.olderLoading} onClick={() => void reader.olderMessages()}>{s.olderLoading ? tr('code.readingConversation') : tr('code.showOlderMessages')}</button>}
      {preview?.messages.map((m, i) => <div className="runs-outside-msg" key={i}><small>{m.role === 'user' ? tr('code.you') : app.name}</small><p dir="auto">{m.text}{m.cut ? '…' : ''}</p></div>)}
      </div>
    </section>
    {source ? <>
      <div className="runs-actions"><button type="button" className="primary" disabled={!project || !onContinue} onClick={() => { if (project?.folder) setRefused(!onContinue?.({ projectId: project.id, folder: project.folder }, x.id, source)); }}><UiIcon name="copy" size={14}/>{tr('runs.outsideContinue')}</button></div>
      {refused && <p role="alert" className="fine-print">{tr('runs.outsideCopyRefused')}</p>}
      <p className="fine-print">{project ? tr('runs.outsideCopyNote') : here.length > 1 ? tr('runs.outsideTwoProjects') : tr('runs.outsideNeedsProject')}</p></>
      : <p className="fine-print">{tr('code.antigravityTextOnly')}</p>}
    {task.button}{task.sheet}
    {project && preview && (suggesting ? <SuggestToMemory reader={reader} id={x.id} project={project} last={preview.messages.filter(m => m.role === 'assistant').at(-1)?.text ?? ''} onClose={() => setSuggesting(false)}/>
      : <div className="runs-actions"><button type="button" onClick={() => setSuggesting(true)}><UiIcon name="brain" size={14}/>{tr('runs.suggestOpen')}</button></div>)}
  </div>;
}
