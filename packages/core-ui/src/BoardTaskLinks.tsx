// STORE-MAP-01 P8 (board P8a): the parts of the task page that make the task number
// T-n the link hub — the "Linked to T-n" group in the side (task notes, handoffs,
// chats, task file), the T-n list that opens from the crumb (⌘⇧L), and the "Latest
// handoff" card in the middle (newest first; older ones folded; blockers editable,
// files touched read only). Shown only while the backend's P8 switch is on.
import { AgentFace } from './AgentFace';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { UiIcon } from './ui-icons';
import type { UiIconName } from './ui-icons';
import { AppLogo, TaskWorkedOn, appOf } from './BoardTaskFile';
import type { TaskDetail, TaskMark } from './board';
import { ago } from './memory-store';
import { ExactItems, exactItemsText } from './HandoffExact';
import { countLine, handedWords, handoffLine, linksText, whoWords } from './task-links';
import type { TaskLinksController } from './task-links';
import type { TaskHandoff, TaskLinks } from './task-links-contract.js';
import { tr, trn } from './i18n';

/** Where a link opens: a memory place (task notes) or Memory › Handoffs. */
export type MemoryTarget = { scope: string } | { handoffs: true };

const agoWords = (iso: string) => { const a = ago(iso); return !a ? '' : a === 'now' ? tr('board-task-links.justNow') : /^\d/.test(a) ? tr('board-task-links.timeAgo', { time: a }) : a; };
function Face({ name, size = 24 }: { name: string; size?: number }) {
  return <AgentFace className="tp-face agent" name={name} size={size}/>;
}
function Tool({ icon, label, onClick, disabled, expanded }: { icon: UiIconName; label: string; onClick: () => void; disabled?: boolean; expanded?: boolean }) {
  return <button type="button" className="tool" aria-label={label} title={label} disabled={disabled} aria-expanded={expanded} onClick={onClick}><UiIcon name={icon} size={14}/></button>;
}

/** "Omar through Codex" with the agent's face and the app's mark. */
export function Who({ h }: { h: TaskHandoff }) {
  const via = h.app && whoWords(h) !== h.agentName ? h.app : null;
  return <span className="tp-handoff-who"><Face name={h.agentName}/><b>{h.agentName}</b>{via && <> through {appOf(via) && <AppLogo name={via} size={12}/>}{via}</>}</span>;
}

// ---------------------------------------------------------------------------
// Side: "Linked to T-n"
// ---------------------------------------------------------------------------

export function LinkedGroup({ links, mark, title, sessions, onOpenMemory, onOpenChat, onShowFile, onShowHandoff }: {
  /** The linked conversations of coding apps outside Girru. */ sessions?: ReactNode;
  links: TaskLinks; mark: TaskMark | null | undefined; title: string;
  onOpenMemory?: (to: MemoryTarget) => void; onOpenChat?: (id: string) => void; onShowFile?: () => void; onShowHandoff: () => void;
}) {
  const [all, setAll] = useState(false);
  const n = links.taskNo ?? mark?.no ?? null;
  const newest = links.handoffs[0];
  const chats = all ? links.chats : links.chats.slice(0, 3);
  const notes = links.notesPlace;
  const place = notes?.place;
  return <section className="tp-group tp-linked" aria-label={n ? tr('board-task-links.linkedTo', { n: String(n) }) : tr('board-task-links.linked')}>
    <header><h4>{tr('board-task-links.linkedTo2')} {n ? <span className="task-number">{n}</span> : tr('board-task-links.thisTask')}</h4>
      <Tool icon="copy" label={tr('board-task-links.copyTheLinksOf', { value: String(n ?? 'this task') })} onClick={() => void navigator.clipboard?.writeText(linksText(links, title))}/></header>
    <span className="tp-link"><UiIcon name="brain" size={13}/>{tr('board-task-links.taskNotes')}<span className="tp-link-end">{notes && notes.count > 0 ? tr('board-task-links.agentsRemember', { count: notes.count }) : tr('board-task-links.noneYet')}
      {place && onOpenMemory && <button type="button" className="tool" aria-label={tr('board-task-links.openTheTaskNotesIn', { value: String(n ? ` › Tasks › ${n}` : '') })} title={tr('board-task-links.openInMemory', { value: String(n ? ` › Tasks › ${n}` : '') })} onClick={() => onOpenMemory({ scope: place })}><UiIcon name="open" size={12}/></button>}</span></span>
    <button type="button" className="tp-link tp-link-button" disabled={!newest} onClick={onShowHandoff} title={newest ? tr('board-task-links.showTheLatestHandoff') : undefined}><UiIcon name="handoff" size={13}/>{tr('board-task-links.handoffs')}<span className="tp-link-end">{countLine(links.handoffs.length, newest?.at)}
      {links.blocked && <span className="dk-chip dk-state" data-tone="warn" title={newest?.blockers.length ? tr('board-task-links.blocked2', { join: String(newest.blockers.join('; ')) }) : tr('board-task-links.blocked')}>{tr('board-task-links.blocked')}</span>}</span></button>
    <span className="tp-link"><UiIcon name="message" size={13}/>{tr('board-task-links.chats')}<span className="tp-link-end">{links.chats.length ? tr('board-task-links.newest', { length: String(links.chats.length), value: String(agoWords(links.chats[0].at) || 'today') }) : tr('board-task-links.noneYet')}</span></span>
    {chats.map(c => <button key={c.id} type="button" className="tp-chat tp-linked-chat" disabled={!onOpenChat} onClick={() => onOpenChat?.(c.id)}><UiIcon name="message" size={12}/><span>{c.title || tr('board-task-links.untitledChat')}</span>{c.at && <small>{agoWords(c.at)}</small>}</button>)}
    {links.chats.length > 3 && <button type="button" className="link-button tp-linked-more" onClick={() => setAll(!all)}>{all ? tr('board-task-links.showFewer') : tr('board-task-links.showMore', { value: String(links.chats.length - 3) })}</button>}
    {sessions}
    {(links.taskFile || mark) && <button type="button" className="tp-link tp-link-button" disabled={!onShowFile} onClick={onShowFile} title={onShowFile ? tr('board-task-links.showItInTheTask') : undefined}>
      <UiIcon name={mark?.problem ? 'alert' : 'file'} size={13}/>{tr('board-task-links.taskFile')}<span className="tp-link-end">{(links.taskFile?.path ?? '.girru/tasks.md').replace('.girru/', '')}{links.taskFile?.line ? `:${links.taskFile.line}` : ''} · {mark?.problem ? tr('board-task-links.aLineToFix') : tr('board-task-links.upToDate')}</span></button>}
  </section>;
}

/** The T-n list from the crumb or ⌘⇧L: arrows move, Enter opens, Esc closes. */
export function LinkedList({ links, onClose, onOpenMemory, onOpenChat, onShowFile, onShowHandoff }: {
  links: TaskLinks; onClose: () => void; onOpenMemory?: (to: MemoryTarget) => void; onOpenChat?: (id: string) => void; onShowFile?: () => void; onShowHandoff: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector<HTMLButtonElement>('[role=menuitem]:not(:disabled)')?.focus(); }, []);
  const place = links.notesPlace?.place, newest = links.handoffs[0];
  const items: Array<{ key: string; icon: UiIconName; label: string; side: string; run?: () => void }> = [
    { key: 'notes', icon: 'brain', label: tr('board-task-links.taskNotes'), side: links.taskNo ? tr('board-task-links.memoryTasksNo', { no: String(links.taskNo) }) : tr('board-task-links.memoryTasks'), run: place && onOpenMemory ? () => onOpenMemory({ scope: place }) : undefined },
    { key: 'handoff', icon: 'handoff', label: tr('board-task-links.latestHandoff'), side: newest ? `${whoWords(newest)} · ${agoWords(newest.at)}` : tr('board-task-links.noneYetLower'), run: newest ? onShowHandoff : undefined },
    ...links.chats.map(c => ({ key: `chat:${c.id}`, icon: 'message' as UiIconName, label: c.title || tr('board-task-links.untitledChat'), side: 'chat', run: onOpenChat ? () => onOpenChat(c.id) : undefined })),
    ...(links.taskFile ? [{ key: 'file', icon: 'file' as UiIconName, label: tr('board-task-links.taskFile'), side: links.taskFile.path, run: onShowFile }] : []),
  ];
  const move = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...(box.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
  };
  return <div className="tp-linked-list" role="menu" aria-label={tr('board-task-links.linkedTo3', { value: String(links.taskNo ?? 'this task') })} ref={box} onKeyDown={move}>
    <p className="fine-print">{tr('board-task-links.linkedTo2')} {links.taskNo ?? tr('board-task-links.thisTask')} {tr('board-task-links.arrowsMoveEnterOpensEsc')}</p>
    {items.map(it => <button key={it.key} type="button" role="menuitem" disabled={!it.run} onClick={() => { onClose(); it.run?.(); }}>
      <UiIcon name={it.icon} size={14}/><span>{it.label}</span><small>{it.side}</small></button>)}
  </div>;
}

// ---------------------------------------------------------------------------
// Middle: "Latest handoff"
// ---------------------------------------------------------------------------

const TONE: Record<string, string | undefined> = { Done: 'ok', Left: 'warn', Next: undefined, Blockers: 'bad', Exact: 'exact', 'Files touched': undefined, 'Questions for you': 'bad' };
function Field({ label, items, mono, children }: { label: string; items: readonly string[]; mono?: boolean; children?: ReactNode }) {
  return <div className="tp-handoff-field"><span data-tone={TONE[label]} className={label === 'Next' ? 'mem-link-text' : undefined}>{label}</span>
    {children ?? <span className={mono ? 'tp-handoff-files' : undefined} dir="auto">{items.map((t, i) => <span key={i}>{t}</span>)}</span>}</div>;
}

/** One handoff: who (and from whom), when, from which chat, then its fields. */
function HandoffBlock({ h, c, onOpenChat, canEdit }: { h: TaskHandoff; c: TaskLinksController; onOpenChat?: (id: string) => void; canEdit: boolean }) {
  const [edit, setEdit] = useState<string | null>(null);
  const s = c.getSnapshot();
  const handed = handedWords(h);
  return <div className="tp-handoff">
    <span className="tp-handoff-meta">{handed && <b>{handed}</b>}{handed && <i aria-hidden="true">·</i>}<Who h={h}/>{h.at && <><i aria-hidden="true">·</i><time dateTime={h.at}>{agoWords(h.at)}</time></>}
      {h.conversationId && <>{trn('board-task-links.fromTheChat', { i: <i aria-hidden="true">·</i> })} {onOpenChat ? <button type="button" className="link-button" onClick={() => onOpenChat(h.conversationId!)}>{h.conversationTitle || tr('board-task-links.itsChat')}</button> : <span>{h.conversationTitle || tr('board-task-links.itsChat')}</span>}</>}</span>
    {h.done.length > 0 && <Field label={tr('board-task-links.done')} items={h.done}/>}
    {h.left.length > 0 && <Field label={tr('board-task-links.left')} items={h.left}/>}
    {h.next.length > 0 && <Field label={tr('board-task-links.next')} items={h.next}/>}
    {(h.blockers.length > 0 || edit !== null || canEdit) && <Field label={tr('board-task-links.blockers')} items={h.blockers}>
      {edit !== null ? <form className="tp-handoff-edit" onSubmit={e => { e.preventDefault(); void c.saveBlockers(h.id, edit).then(ok => { if (ok) setEdit(null); }); }}>
        <textarea autoFocus rows={3} aria-label={tr('board-task-links.blockersOnePerLine')} placeholder={tr('board-task-links.oneBlockerPerLineLeave')} value={edit} onChange={e => setEdit(e.target.value)}
          onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setEdit(null); } if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit(); } }}/>
        <span className="tp-handoff-edit-end"><button type="button" onClick={() => setEdit(null)}>{tr('board-task-links.cancel')}</button><button type="submit" disabled={s.busy}>{tr('board-task-links.save')}</button></span>
      </form> : <span className="tp-handoff-blockers" dir="auto">{h.blockers.length ? h.blockers.map((t, i) => <span key={i}>{t}</span>) : <span className="fine-print">{tr('board-task-links.none')}</span>}
        {canEdit && <Tool icon="pencil" label={tr('board-task-links.editTheBlockers')} disabled={s.busy} onClick={() => setEdit(h.blockers.join('\n'))}/>}</span>}
    </Field>}
    {h.exact?.length ? <Field label={tr('board-task-links.exact')} items={[]}><ExactItems h={h}/></Field> : null}
    {h.files.length > 0 && <Field label={tr('board-task-links.filesTouched')} items={h.files} mono/>}
    {h.questions.length > 0 && <Field label={tr('board-task-links.questionsForYou')} items={h.questions}/>}
  </div>;
}

export function LatestHandoffCard({ c, links, detail, onOpenChat, onOpenMemory, focus }: {
  c: TaskLinksController; links: TaskLinks; detail: TaskDetail | null; onOpenChat?: (id: string) => void; onOpenMemory?: (to: MemoryTarget) => void; focus?: number;
}) {
  const [shown, setShown] = useState<string | null>(null), [older, setOlder] = useState(false), [menu, setMenu] = useState(false);
  const card = useRef<HTMLElement>(null);
  useEffect(() => { if (focus) card.current?.scrollIntoView({ block: 'nearest' }); }, [focus]);
  const s = c.getSnapshot();
  const list = links.handoffs;
  const open = list.find(h => h.id === shown) ?? list[0] ?? null;
  const rest = list.filter(h => h !== open);
  const fileLine = detail && (detail.task.left.length || detail.task.next.length) ? (detail.task.left.length ? `Left: ${detail.task.left[0]}` : `Next: ${detail.task.next[0]}`) : '';
  const copy = (h: TaskHandoff) => void navigator.clipboard?.writeText([`${whoWords(h)}${h.at ? ` · ${h.at}` : ''}`, ...(['done', 'left', 'next', 'blockers', 'files'] as const).filter(k => h[k].length).map(k => `${k === 'files' ? 'Files touched' : k[0].toUpperCase() + k.slice(1)}: ${h[k].join('; ')}`)].join('\n'));
  const olderCount = rest.length + (fileLine && list.length ? 1 : 0);
  return <section className="tp-card" aria-label={tr('board-task-links.latestHandoff')} ref={card} onContextMenu={open ? e => { e.preventDefault(); setMenu(true); } : undefined}>
    <header><UiIcon name="handoff" size={14}/><strong>{tr('board-task-links.latestHandoff')}</strong>
      <span className="tp-card-tools">
        {onOpenMemory && <Tool icon="history" label={tr('board-task-links.allHandoffsInMemoryHandoffs', { value: String(links.taskNo ? ` of ${links.taskNo}` : '') })} onClick={() => onOpenMemory({ handoffs: true })}/>}
        {open && <span className="tp-menu"><Tool icon="more" label={tr('board-task-links.moreCopyOpenInMemory')} expanded={menu} onClick={() => setMenu(!menu)}/>{menu && <span role="menu" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setMenu(false); } }}>
          <button role="menuitem" type="button" onClick={() => { setMenu(false); copy(open); }}><UiIcon name="copy" size={13}/>{tr('board-task-links.copyThisHandoff')}</button>
          {open.exact?.length ? <button role="menuitem" type="button" onClick={() => { setMenu(false); void navigator.clipboard?.writeText(exactItemsText(open)); }}><UiIcon name="copy" size={13}/>{tr('board-task-links.copyExactItemsWithTheir')}</button> : null}
          {onOpenMemory && <button role="menuitem" type="button" onClick={() => { setMenu(false); onOpenMemory({ handoffs: true }); }}><UiIcon name="open" size={13}/>{tr('board-task-links.openInMemoryToEdit')}</button>}</span>}</span>}
      </span></header>
    <div className="tp-card-body tp-file">
      {detail?.problem && <p className="task-file-problem" role="status"><UiIcon name="alert" size={13}/>{trn('board-task-links.fixThatLineInThe', { problem: detail.problem })}</p>}
      {detail && <TaskWorkedOn detail={detail}/>}
      {open ? <HandoffBlock key={open.id} h={open} c={c} onOpenChat={onOpenChat} canEdit={open === list[0]}/>
        : fileLine ? <>
          <span className="fine-print">{tr('board-task-links.fromTheTaskFile')}</span>
          {detail!.task.left.length > 0 && <span><b>{tr('board-task-links.left')}</b> {detail!.task.left.join(' · ')}</span>}
          {detail!.task.next.length > 0 && <span><b>{tr('board-task-links.next')}</b> {detail!.task.next.join(' · ')}</span>}
        </> : <p className="fine-print">{tr('board-task-links.noHandoffYetAgentsWrite')}</p>}
      {olderCount > 0 && <>
        <button type="button" className="tp-soft tp-handoff-fold" aria-expanded={older} onClick={() => setOlder(!older)}><UiIcon name="chevron" size={12}/>{olderCount} older {olderCount === 1 ? 'handoff' : 'handoffs'}</button>
        {older && <ul className="tp-handoff-older">
          {rest.map(h => { const handed = handedWords(h); return <li key={h.id}><button type="button" onClick={() => { setShown(h.id); setOlder(false); }} title={tr('board-task-links.showThisHandoff')}>
            <UiIcon name="handoff" size={13}/><span>{handed ? <b>{handed}</b> : whoWords(h)}{handoffLine(h) ? ` · ${handoffLine(h)}` : ''}</span><time dateTime={h.at}>{agoWords(h.at)}</time></button></li>; })}
          {fileLine && list.length > 0 && <li><span className="tp-handoff-older-file"><UiIcon name="file" size={13}/><span>{trn('board-task-links.fromTheTaskFile2', { fileLine: fileLine })}</span></span></li>}
        </ul>}
      </>}
      {open && open !== list[0] && <button type="button" className="link-button" onClick={() => setShown(null)}>{tr('board-task-links.backToTheNewestHandoff')}</button>}
      {s.notice && <p className="card-notice" role="alert">{s.notice}</p>}
      {s.saved && <p className="fine-print" role="status">{s.saved}</p>}
    </div>
  </section>;
}

/** Activity › All also lists "wrote a handoff" and "handed this to" (control map row 11). */
export function handoffEvents(links: TaskLinks | null): Array<{ id: string; at: string; node: ReactNode }> {
  if (!links) return [];
  return links.handoffs.filter(h => h.at).map(h => {
    const handed = handedWords(h);
    return { id: `handoff:${h.id}`, at: h.at, node: <div className="tp-event" key={`handoff:${h.id}`}>
      <Face name={handed ? h.fromAgentName ?? tr('board-task-links.agentFallback') : h.agentName} size={18}/>
      <span>{handed ? <><b>{h.fromAgentName ?? tr('board-task-links.anAgent')}</b> {trn('board-task-links.handedThisTo', { b: <b>{h.agentName}</b> })}</> : <>{trn('board-task-links.wroteAHandoff', { b: <b>{h.agentName}</b> })}{h.blockers.length ? <span className="fine-print"> {trn('board-task-links.blocked3', { value: h.blockers[0] })}</span> : null}</>}</span>
      <time dateTime={h.at}>{agoWords(h.at)}</time></div> };
  });
}
