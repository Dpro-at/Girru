/**
 * SESSION-TASK-LINK-01 (board 09): links an outside conversation to a task. The picker and the Task line in Runs, and the
 * conversation lines in "Linked to T-n" on the task page. Only the link and the name are saved; nothing is started or changed on the task.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import type { SessionClient } from './session';
import type { LinkTask, LinkedSession, SessionLink } from './session-links-contract.js';
import { groupTasks, readLinkedSessions, readOpenTasks, readSessionLink, unlinkFromTask, writeSessionLink, type LinkFailure } from './session-links';
import { codingApps } from './provider-list.js';
import { ProviderMark } from './providers';
import { ContextMenu, Sheet, useMenu } from './desktop-ui';
import { UiIcon } from './ui-icons';
import { tr, trn, dateLocale } from './i18n';

const TOOL: Record<string, string> = { 'claude-code': 'claude', codex: 'codex', antigravity: 'gemini', 'gemini-cli': 'gemini' };
const appOf = (source: string) => codingApps.find(a => a.tool === TOOL[source]);
const Mark = ({ source, size = 15 }: { source: string; size?: number }) => { const a = appOf(source); return a ? <ProviderMark id={a.id} size={size}/> : <UiIcon name="code" size={size}/>; };
const FAILED: Record<LinkFailure, string> = { task_closed: 'runs.linkTaskClosed', link_changed: 'runs.linkChanged', refused: 'runs.linkRefused', unknown: 'runs.linkUnsure' };
const nameOf = (t: LinkTask) => t.no ?? t.title;

/** The title with the searched words in bold. */
function Found({ text, query }: { text: string; query: string }) {
  const words = query.split(/\s+/).filter(Boolean).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return <>{text}</>;
  return <>{text.split(new RegExp(`(${words.join('|')})`, 'giu')).map((part, i) => i % 2 ? <b key={i}>{part}</b> : part)}</>;
}

/** Chooses one open task: a click or Enter takes it. */
export function TaskPicker({ client, source, title, own, current, error, busy, onPick, onClose, onOpenBoard }: {
  client: SessionClient; source: string; title: string; own: { id?: string; name?: string | null }; current?: string; error?: string; busy?: boolean;
  onPick: (task: LinkTask) => void; onClose: () => void; onOpenBoard?: () => void;
}) {
  const [tasks, setTasks] = useState<LinkTask[] | null | 'failed'>(null), [query, setQuery] = useState(''), [active, setActive] = useState(''), [round, setRound] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  // Read again after a refusal: the task may be finished or gone by now.
  useEffect(() => { let off = false; void readOpenTasks(client).then(t => { if (!off) setTasks(t ?? 'failed'); }); return () => { off = true; }; }, [client, round, error]);
  const words = query.trim(), groups = Array.isArray(tasks) ? groupTasks(tasks, words, own) : [], rows = groups.flatMap(g => g.tasks), chosen = rows.find(t => t.cardId === active) ?? rows[0];
  useEffect(() => { box.current?.querySelector('[aria-selected=true]')?.scrollIntoView?.({ block: 'nearest' }); }, [chosen?.cardId]);
  const keys = (e: KeyboardEvent) => {
    // Enter that ends a composed word (Japanese, Chinese…) never chooses a task.
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); if (chosen && !busy) onPick(chosen); return; }
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || !rows.length) return;
    e.preventDefault(); const i = rows.indexOf(chosen!); setActive(rows[(i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length].cardId);
  };
  const row = (t: LinkTask) => <button key={t.cardId} id={`link-task-${t.cardId}`} type="button" role="option" tabIndex={-1} aria-selected={t === chosen} disabled={busy} className="lt-row" onMouseMove={() => { if (t !== chosen) setActive(t.cardId); }} onClick={() => onPick(t)}>
    <UiIcon name={t.cardId === current ? 'check' : 'board'} size={14}/><span className="lt-no">{t.no}</span><span className="lt-title" dir="auto"><Found text={t.title} query={words}/></span><small>{words && t.projectName ? <><bdi>{t.projectName}</bdi> · </> : null}{t.state}</small></button>;
  return <Sheet title={tr('runs.linkTitle')} onClose={onClose}>
    <button type="button" className="tool lt-close" aria-label={tr('runs.cancel')} title={tr('runs.cancel')} onClick={onClose}><UiIcon name="close" size={14}/></button>
    <p className="lt-session"><Mark source={source}/><span dir="auto">{title || tr('code.untitledSession')}</span></p>
    <label className="lt-search"><UiIcon name="search" size={13}/><input type="search" role="combobox" aria-expanded={rows.length > 0} aria-controls="link-task-list" aria-activedescendant={chosen ? `link-task-${chosen.cardId}` : undefined} aria-label={tr('runs.linkSearch')} placeholder={tr('runs.linkSearch')} value={query} onChange={e => { setQuery(e.target.value); setActive(''); }} onKeyDown={keys}/></label>
    {error && <p role="alert" className="lt-error"><UiIcon name="alert" size={13}/>{error}</p>}
    {tasks === null ? <p role="status" className="fine-print">{tr('runs.linkReading')}</p>
      : tasks === 'failed' ? <div className="lt-empty" role="alert"><UiIcon name="alert" size={18}/><strong>{tr('runs.linkNotRead')}</strong><span>{tr('runs.linkNothingLinked')}</span><button type="button" onClick={() => { setTasks(null); setRound(n => n + 1); }}><UiIcon name="refresh" size={13}/>{tr('runs.linkTryAgain')}</button></div>
      : !tasks.length ? <div className="lt-empty"><strong>{tr('runs.linkNoTasks')}</strong><span>{tr('runs.linkAddOne')}</span>{onOpenBoard && <button type="button" onClick={onOpenBoard}><UiIcon name="board" size={13}/>{tr('runs.linkOpenBoard')}</button>}</div>
      : !rows.length ? <div className="lt-empty" role="status"><strong>{trn('runs.linkNoMatch', { query: <bdi>{words}</bdi> })}</strong><span>{tr('runs.linkFinishedHidden')}</span></div>
      : <div className="lt-list" id="link-task-list" role="listbox" aria-label={tr('runs.linkTitle')} ref={box}>{groups.map(g => <div key={g.key} role="group" aria-label={g.name ?? tr('runs.linkNoProject')}>{!words && <p className="lt-project"><UiIcon name="folder" size={13}/><bdi>{g.name ?? tr('runs.linkNoProject')}</bdi></p>}{g.tasks.map(row)}</div>)}</div>}
    <p className="fine-print">{tr('runs.linkOnlyName')}</p>
  </Sheet>;
}

export type LinkTools = { client: SessionClient; onOpenCard: (boardId: string, cardId: string) => void; onOpenBoard?: () => void; say: (text: string, undo?: () => void) => void };

/** The link of one conversation in Runs: `line` is the Task row of its facts, `button` shows while it has none. */
export function useTaskLink(x: { id: string; source: string; title: string }, own: { id?: string; name?: string | null }, tools?: LinkTools): { line: ReactNode; button: ReactNode; sheet: ReactNode } {
  const [link, setLink] = useState<SessionLink | null | 'failed'>(null), [picking, setPicking] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), menu = useMenu();
  const client = tools?.client, alive = useRef(true), working = useRef(false), turn = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const read = useCallback(async () => { if (!client) return; const mine = ++turn.current, l = await readSessionLink(client, x.id); if (alive.current && mine === turn.current) setLink(l ?? 'failed'); }, [client, x.id]);
  // Another window, or an Undo after this page was left, may have changed it.
  useEffect(() => { void read(); window.addEventListener(CHANGED, read); return () => window.removeEventListener(CHANGED, read); }, [read]);
  const close = () => { setPicking(false); setError(''); };
  if (!tools || !client || link === null) return { line: null, button: null, sheet: null };
  if (link === 'failed') return { line: <><dt>{tr('runs.linkTask')}</dt><dd>{tr('runs.linkLineNotRead')} <button type="button" className="link" onClick={() => { setLink(null); void read(); }}>{tr('runs.linkTryAgain')}</button></dd></>, button: null, sheet: null };
  const change = async (task: LinkTask | null) => {
    if (working.current) return;
    if (task && task.cardId === link.task?.cardId) return close();
    working.current = true; setBusy(true); setError('');
    const before = link.task, r = await writeSessionLink(client, x.id, task, link.rev);
    working.current = false; if (alive.current) setBusy(false);
    if (typeof r === 'string') {
      if (task && r === 'task_closed') { if (alive.current) setError(tr(FAILED[r])); return; }
      // No clear answer, or someone was faster: shows what is saved now and never sends it again by itself.
      if (alive.current) { close(); setLink(null); } changed(); tools.say(tr(FAILED[r])); return;
    }
    turn.current++; // an older read still on its way must not replace this
    if (alive.current) { setLink(r); close(); }
    changed();
    tools.say(task ? tr('runs.linkedTo', { task: nameOf(task) }) : tr('runs.linkUnlinked'), () => void writeSessionLink(client, x.id, before, r.rev).then(u => {
      changed(); if (typeof u === 'string') tools.say(tr(FAILED[u]));
    }));
  };
  const t = link.task;
  const open = () => { if (t) tools.onOpenCard(t.boardId, t.cardId); };
  return {
    line: t && <><dt>{tr('runs.linkTask')}</dt><dd className="lt-line"><UiIcon name="board" size={14}/><button type="button" className="link" title={tr('runs.linkOpenTask')} onClick={open}><bdi>{t.no ? `${t.no} ` : ''}{t.title}</bdi></button>{t.closed && <small>{tr('runs.linkClosed')}</small>}
      <button type="button" className="tool" aria-label={tr('runs.linkMenu')} title={tr('runs.linkMenu')} aria-haspopup="menu" disabled={busy} onClick={e => menu.at(e, [
        { label: tr('runs.linkOpenTask'), icon: 'open', run: open }, { label: tr('runs.linkAnother'), icon: 'swap', run: () => setPicking(true) }, { label: tr('runs.linkUnlink'), icon: 'unlink', run: () => void change(null) }])}><UiIcon name="more" size={14}/></button>
      <ContextMenu menu={menu.menu} onClose={menu.close}/></dd></>,
    button: !t && <div className="runs-actions"><button type="button" onClick={() => setPicking(true)}><UiIcon name="board" size={14}/>{tr('runs.linkOpen')}</button></div>,
    sheet: picking && <TaskPicker client={client} source={x.source} title={x.title} own={own} current={t?.cardId} error={error} busy={busy} onPick={task => void change(task)} onClose={close} onOpenBoard={tools.onOpenBoard}/>,
  };
}
const CHANGED = 'girru:session-links';
/** Every open page with links reads them again (Runs stays open behind the board). */
const changed = () => { window.dispatchEvent(new Event(CHANGED)); };

const seen = (iso: string) => { const d = new Date(iso), today = d.toDateString() === new Date().toDateString(); return d.toLocaleString(dateLocale(), today ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' }); };

/** The conversations linked to this task, on its page. */
export function LinkedSessions({ client, boardId, cardId, onShow }: { client: SessionClient; boardId: string; cardId: string; onShow?: (id: string) => void }) {
  const [rows, setRows] = useState<LinkedSession[] | 'hidden' | 'failed' | null>(null), [note, setNote] = useState<{ text: string; undo?: () => void } | null>(null), [busy, setBusy] = useState(false), menu = useMenu(), alive = useRef(true), turn = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const read = useCallback(async () => { const mine = ++turn.current, r = await readLinkedSessions(client, boardId, cardId); if (alive.current && mine === turn.current) setRows(r ?? 'failed'); }, [client, boardId, cardId]);
  useEffect(() => { void read(); window.addEventListener(CHANGED, read); return () => window.removeEventListener(CHANGED, read); }, [read]);
  if (rows === null || rows === 'hidden') return null;
  if (rows === 'failed') return <span className="tp-link"><UiIcon name="alert" size={13}/>{tr('runs.linkSessionsNotRead')}<span className="tp-link-end"><button type="button" className="link-button" onClick={() => void read()}>{tr('runs.linkTryAgain')}</button></span></span>;
  const show = (s: LinkedSession) => s.state === 'found' ? onShow?.(s.id) : setNote({ text: tr(s.state === 'missing' ? 'runs.linkWhyGone' : s.state === 'elsewhere' ? 'runs.linkWhyElsewhere' : 'runs.linkWhyUnread') });
  const unlink = async (s: LinkedSession) => {
    if (busy) return; setBusy(true); setNote(null);
    const r = await unlinkFromTask(client, boardId, cardId, s);
    if (typeof r === 'string') { if (alive.current) setNote({ text: tr(FAILED[r]) }); }
    // A link made on another computer can only be made again there.
    else if (alive.current) setNote({ text: tr('runs.linkUnlinked'), ...(s.state === 'elsewhere' ? {} : { undo: () => void writeSessionLink(client, s.id, { boardId, cardId }, r.rev).then(u => { if (alive.current) setNote(typeof u === 'string' ? { text: tr(FAILED[u]) } : null); changed(); }) }) });
    changed(); if (alive.current) setBusy(false);
  };
  return <>
    {rows.map(s => <span key={`${s.id}:${s.rev}`} className="tp-link tp-session" data-gone={s.state === 'missing' || undefined}>
      <button type="button" className="tp-session-open" title={s.state === 'found' ? tr('runs.linkShowInRuns') : undefined} onClick={() => show(s)}><Mark source={s.source} size={13}/><span dir="auto">{s.title || tr('code.untitledSession')}</span></button>
      <span className="tp-session-state">{s.state === 'missing' ? tr('runs.linkGone') : s.state === 'elsewhere' ? tr('runs.linkElsewhere') : <><span className="st-state runs-state" data-state="unknown"><i aria-hidden="true"/>{tr('runs.outsideUnknown')}</span>{s.updatedAt && tr('runs.outsideSeen', { time: seen(s.updatedAt) })}</>}</span>
        <button type="button" className="tool" aria-label={tr('runs.linkMenu')} title={tr('runs.linkMenu')} aria-haspopup="menu" disabled={busy} onClick={e => menu.at(e, [{ label: tr('runs.linkShowInRuns'), icon: 'open', disabled: s.state !== 'found' || !onShow, run: () => show(s) }, { label: tr('runs.linkUnlink'), icon: 'unlink', run: () => void unlink(s) }])}><UiIcon name="more" size={13}/></button>
    </span>)}
    {note && <p className="fine-print tp-session-note" role="status">{note.text}{note.undo && <> <button type="button" className="link-button" onClick={note.undo}>{tr('runs.undoAction')}</button></>}</p>}
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
  </>;
}
