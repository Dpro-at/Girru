import {useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode} from 'react';
import type {SessionClient} from './session';
import {Avatar} from './desktop-ui';
import {UiIcon, type UiIconName} from './ui-icons';
import {sameDay} from './computers-state';
import {INBOX_TEXT_CHARS, inboxApi, inboxWords, isAgentThread, ownerName, threadName, threadRole, useInboxMessages, type InboxBlock, type InboxMessage, type InboxThread} from './inbox-client';
import {dateLocale, tr, trn} from './i18n';

/** Whether the other side is on; null while nobody knows. */
export type InboxPresence = 'online' | 'offline' | null;

const DAY = 86_400_000;
const clockOf = (at: number) => new Date(at).toLocaleTimeString(dateLocale(), {hour: '2-digit', minute: '2-digit'});
const dayOf = (at: number) => sameDay(at, Date.now()) ? tr('orbit.today') : new Date(at).toLocaleDateString(dateLocale(), {weekday: 'short', day: 'numeric', month: 'short'});
/** “10:42” today, “Thu” this week, “18 Dec” before. */
const whenOf = (at: number) => sameDay(at, Date.now()) ? clockOf(at) : new Date(at).toLocaleDateString(dateLocale(), Date.now() - at < 6 * DAY ? {weekday: 'short'} : {day: 'numeric', month: 'short'});
const presenceWord = (p: InboxPresence) => p === 'online' ? tr('inbox.online') : p === 'offline' ? tr('inbox.offline') : '';

/** A friend is round, an agent is square, a computer and Girru are an icon. An agent from elsewhere never borrows the face of an own agent with the same name. */
export function InboxAvatar({thread, presence, size = 34}: {thread: InboxThread; presence: InboxPresence; size?: number}) {
  const icon: UiIconName | null = thread.kind === 'device' ? 'screen' : thread.kind === 'system' ? 'bell' : null;
  return <span className="inbox-avatar" data-kind={thread.kind} style={{inlineSize: size, blockSize: size}}>
    {icon ? <UiIcon name={icon} size={Math.round(size * .5)}/> : <Avatar person name={threadName(thread)} size={size}/>}
    {presence && <span className={`computer-dot ${presence === 'online' ? 'on' : 'off'}`} title={presenceWord(presence)} aria-hidden="true"/>}
  </span>;
}

export function InboxRow({thread, presence, selected, onSelect}: {thread: InboxThread; presence: InboxPresence; selected: boolean; onSelect: () => void}) {
  const {last, unread} = thread;
  return <button type="button" className="nav-item inbox-row" aria-current={selected ? 'page' : undefined} data-unread={unread > 0 || undefined} onClick={onSelect}>
    <InboxAvatar thread={thread} presence={presence}/>
    <span className="inbox-row-text">
      <span className="inbox-row-top"><b dir="auto">{threadName(thread)}</b>{last && <time dateTime={new Date(last.at).toISOString()}>{whenOf(last.at)}</time>}{unread > 0 && <span className="inbox-new" title={tr('inbox.newMessages', {count: unread})}><span className="sr-only">{tr('inbox.newMessages', {count: unread})}</span></span>}</span>
      <small className="inbox-role" data-kind={thread.kind}>{threadRole(thread)}{presence && <span className="sr-only"> · {presenceWord(presence)}</span>}</small>
      <small className="inbox-preview">{!last ? tr('inbox.noMessagesYet') : last.direction === 'out' ? trn('inbox.youSaid', {text: <bdi>{last.text}</bdi>}) : <bdi>{last.text}</bdi>}</small>
    </span>
  </button>;
}

export function InboxBubble({message, onCancel}: {message: InboxMessage; /** Only while it waits. */ onCancel?: () => void}) {
  const own = message.direction === 'out', word = !own ? '' : message.state === 'waiting' ? tr('inbox.notDeliveredYet') : message.state === 'failed' ? tr('orbit.notSent') : tr('orbit.delivered');
  return <div className={`orbit-message ${own ? 'is-own' : ''}`} data-state={own ? message.state : undefined}>
    <p dir="auto">{message.text}</p>
    <small><time dateTime={new Date(message.at).toISOString()}>{clockOf(message.at)}</time>{own && <span><UiIcon name={message.state === 'waiting' ? 'clock' : message.state === 'failed' ? 'alert' : 'check'} size={12}/>{word}</span>}{onCancel && <button type="button" className="link-button" onClick={onCancel}>{tr('inbox.cancelMessage')}</button>}</small>
  </div>;
}

/** What still waits, why, and the way to take it back. */
export function WaitingNote({thread, waiting, presence, onCancel, busy}: {thread: InboxThread; waiting: InboxMessage[]; presence: InboxPresence; busy: boolean; onCancel: (m: InboxMessage) => void}) {
  const first = waiting[0];
  if (!first) return null;
  const why = first.held === 'refused' ? tr('inbox.heldRefused') : first.held === 'offline' || presence === 'offline' ? tr('inbox.heldOffline') : tr('inbox.heldTrying');
  return <div className="inbox-note" role="status"><UiIcon name="clock" size={16}/><span><b>{tr('inbox.waitingFor', {name: ownerName(thread)})}</b><small>{why}</small></span>
    {waiting.length === 1 && <button type="button" disabled={busy} onClick={() => onCancel(first)}>{tr('inbox.cancelMessage')}</button>}</div>;
}

/** A name inside a sentence: its own direction never reorders the words around it. */
const who = (name: string) => <b><bdi>{name}</bdi></b>;

/** Exactly who gets this message, said above the field every time. */
export function ReplyTarget({thread}: {thread: InboxThread}) {
  const name = who(threadName(thread)), owner = who(ownerName(thread));
  return <p className="inbox-target"><UiIcon name={isAgentThread(thread) ? 'bot' : thread.kind === 'device' ? 'screen' : 'message'} size={14}/><span>
    {thread.kind === 'friend-agent' ? trn('inbox.replyingToAgentOf', {agent: name, name: owner}) : thread.kind === 'device-agent' ? trn('inbox.replyingToAgentOn', {agent: name, name: owner}) : trn('inbox.replyingTo', {name, role: thread.kind === 'device' ? tr('inbox.yourComputer') : tr('inbox.friend')})}
    {thread.as && <> · {trn('inbox.youWriteAs', {agent: who(thread.as.name)})}</>}
  </span></p>;
}

function BlockRow({block, thread, mainName, onOpenComputers}: {block: Exclude<InboxBlock, null>; thread: InboxThread; mainName: string; onOpenComputers: () => void}) {
  if (block === 'reading') return null;
  const row = (icon: UiIconName, text: ReactNode, open = false) => <div className="orbit-calm" role="status"><UiIcon name={icon} size={15}/><span>{text}</span>{open && <button type="button" onClick={onOpenComputers}>{tr('orbit.openComputers')}</button>}</div>;
  switch (block) {
    case 'read-only': return row('lock', tr('inbox.readOnlyText'));
    case 'gone': return row('unlink', tr('inbox.computerUnavailable'));
    case 'ended': return row('unlink', tr('inbox.friendEnded', {name: ownerName(thread)}));
    case 'signed-out': return row('info', tr('orbit.signInToWrite'), true);
    case 'old': return row('clock', tr('orbit.notYet'));
    case 'choose': return row('screen', tr('orbit.chooseMain'), true);
    case 'elsewhere': return row('screen', trn('orbit.onMainComputer', {computer: who(mainName)}), true);
  }
}

export function InboxThreadPane({client, active, thread, presence, block, mainName, draft, notice, onDraft, onNotice, onChanged, onBack, asking = 0, onAsking, onTask, onMenu, onOpenComputers}: {
  client: SessionClient; active: boolean; thread: InboxThread; presence: InboxPresence; block: InboxBlock; mainName: string; draft: string; notice: string;
  onDraft: (text: string) => void; onNotice: (text: string) => void; onChanged: () => void; onBack: () => void;
  /** How many tasks of this friend wait for your answer, and the way to them. */
  asking?: number; onAsking?: () => void;
  /** Opens the separate task form. A message never becomes a task by itself. */
  onTask?: () => void;
  onMenu?: (e: ReactMouseEvent) => void; onOpenComputers: () => void;
}) {
  const {messages, more, refresh, older} = useInboxMessages(client, thread.id, active);
  const [busy, setBusy] = useState(false), sending = useRef(false), list = useRef<HTMLDivElement>(null), atEnd = useRef(true), input = useRef<HTMLTextAreaElement>(null);
  const name = threadName(thread), last = messages?.at(-1)?.id, writable = block === null;
  const waiting = (messages ?? []).filter(m => m.direction === 'out' && m.state === 'waiting');
  // A message that just left needs a moment; only one that really waits is worth a note.
  const stuck = waiting.some(m => m.held || Date.now() - m.at > 5000);
  // Once the messages are on screen the list is asked again, so the unread mark does not stay for the next round.
  const changed = useRef(onChanged); changed.current = onChanged;
  useEffect(() => { if (active && thread.unread > 0 && messages !== null) changed.current(); }, [active, thread.unread, messages === null]);
  // The newest message stays in view, unless you are reading further up.
  useEffect(() => { const el = list.current; if (el && atEnd.current) el.scrollTop = el.scrollHeight; }, [last, messages === null, writable, stuck]);
  useEffect(() => { if (active && writable) input.current?.focus(); }, [active, writable]);

  // The notice line is shared by all threads: an answer that comes after this one was left says nothing there.
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const say = (text: string) => { if (here.current) onNotice(text); };

  const run = async (work: () => Promise<void>) => {
    if (sending.current) return;
    sending.current = true; setBusy(true);
    try { await work(); await refresh(); onChanged(); }
    catch (e) { say(inboxWords((e as Error).message)); if (here.current) void refresh(); }
    finally { sending.current = false; setBusy(false); }
  };
  const send = () => {
    const text = draft.trim();
    if (!text || text.length > INBOX_TEXT_CHARS || !writable) return;
    // The text leaves the field only after Girru has kept it.
    void run(async () => { await inboxApi.send(client, thread.id, text); onDraft(''); say(''); atEnd.current = true; }).finally(() => input.current?.focus());
  };
  const cancel = (m: InboxMessage) => void run(async () => { const r = await inboxApi.cancel(client, thread.id, m.id); say(r.mayHaveArrived ? tr('inbox.cancelledMaybe') : tr('inbox.cancelled')); });
  // Enter sends; while an input method is composing (Arabic, Chinese, Japanese) Enter belongs to it.
  const onKey = (e: ReactKeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } };
  let day = '';
  return <div className="orbit-chat inbox-thread">
    <header className="computers-head">
      <button type="button" className="tool inbox-back" title={tr('inbox.back')} aria-label={tr('inbox.back')} onClick={onBack}><UiIcon name="arrow-left" size={15}/></button>
      <InboxAvatar thread={thread} presence={presence} size={38}/>
      <span className="computers-title"><h2 dir="auto">{name}</h2><small className="inbox-role" data-kind={thread.kind}>{threadRole(thread)}{presence && ` · ${presenceWord(presence)}`}</small></span>
      {onMenu && <button type="button" className="tool" title={tr('orbit.more')} aria-label={tr('orbit.more')} aria-haspopup="menu" onClick={onMenu}><UiIcon name="more" size={15}/></button>}
    </header>
    <div className="orbit-stream" ref={list} tabIndex={0} role="log" aria-label={tr('orbit.messagesWith', {name})} onScroll={e => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
      {more && <button type="button" className="link-button orbit-older" onClick={() => { atEnd.current = false; void older(); }}>{tr('orbit.showOlder')}</button>}
      {(messages ?? []).map(m => { const d = dayOf(m.at), head = d !== day; day = d; return <div key={m.direction + m.id} className="orbit-item">{head && <p className="orbit-day">{d}</p>}
        <InboxBubble message={m} onCancel={waiting.length > 1 && waiting.includes(m) && !busy ? () => cancel(m) : undefined}/></div>; })}
      {messages === null && <p className="fine-print orbit-first" role="status">{tr('inbox.reading')}</p>}
      {messages !== null && !messages.length && <p className="fine-print orbit-first">{writable ? tr('orbit.writeFirst', {name}) : tr('inbox.noMessagesYet')}</p>}
    </div>
    <div className="orbit-foot">
      {(isAgentThread(thread) || thread.as) && <div className="inbox-note" role="note"><UiIcon name="lock" size={16}/><span><b>{tr('inbox.onlyAMessage')}</b><small>{tr('inbox.noWorkStarts')}</small></span></div>}
      {asking > 0 && onAsking && <div className="inbox-note" role="status"><UiIcon name="clipboard" size={16}/><span><b>{tr('inbox.tasksWaiting', {count: asking})}</b></span><button type="button" onClick={onAsking}>{tr('inbox.openTasks')}</button></div>}
      {stuck && <WaitingNote thread={thread} waiting={waiting} presence={presence} busy={busy} onCancel={cancel}/>}
      {notice && <p role="status" className="fine-print">{notice}</p>}
      {block !== null ? <BlockRow block={block} thread={thread} mainName={mainName} onOpenComputers={onOpenComputers}/> : <>
        <ReplyTarget thread={thread}/>
        <div className="inbox-compose">
          <textarea ref={input} rows={Math.min(6, draft.split('\n').length)} dir={draft ? 'auto' : undefined /* empty: the direction of its placeholder */} maxLength={INBOX_TEXT_CHARS} readOnly={busy} aria-label={tr('orbit.messageTo', {name})} placeholder={tr('orbit.messageTo', {name})} value={draft} onChange={e => onDraft(e.target.value)} onKeyDown={onKey}/>
          <button type="button" className="primary" disabled={busy || !draft.trim()} title={tr('orbit.sendEnter')} onClick={send}><UiIcon name="send" size={14}/>{tr('orbit.send')}</button>
          {onTask && <><span className="inbox-separator" aria-hidden="true"/><button type="button" onClick={onTask}><UiIcon name="clipboard" size={14}/>{tr('orbit.sendATask')}</button></>}
        </div></>}
    </div>
  </div>;
}
