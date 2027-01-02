import {useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import type {SessionClient} from './session';
import {Avatar, ContextMenu, Sheet, useMenu, type MenuItem} from './desktop-ui';
import {accountPlace, useAccountStatus} from './ComputerJoin';
import {passwordStep} from './PasswordGate';
import {AddPersonSheet, IncomingPersonTasks, PeopleRequests, PersonTaskRow, SendToPersonSheet, YouOnGirru, people, peopleWords, personOnline, usePeople} from './ComputerPeople';
import {chatStream, friendRows, useFriendChats, useFriendMessages, useMainComputer, type FriendMessage, type FriendRow, type MainView} from './orbit-state';
import {sameDay} from './computers-state';
import {UiIcon, type UiIconName} from './ui-icons';
import {dateLocale, tr, trn} from './i18n';

const clockOf = (at: number) => new Date(at).toLocaleTimeString(dateLocale(), {hour: '2-digit', minute: '2-digit'});
const dayOf = (at: number) => sameDay(at, Date.now()) ? tr('orbit.today') : new Date(at).toLocaleDateString(dateLocale(), {weekday: 'short', day: 'numeric', month: 'short'});
const LIMIT = 4000;

/** One calm row: what is so, and at most one way on. */
function CalmRow({icon, text, children}: {icon: UiIconName; text: ReactNode; children?: ReactNode}) {
  return <div className="orbit-calm" role="status"><UiIcon name={icon} size={15}/><span>{text}</span>{children}</div>;
}

/** Why nothing can be written in this chat now, or null. What was written before stays readable. */
export function writingBlock(o: {linked: boolean; signedIn: boolean; main: MainView | null}): 'ended' | 'signed-out' | 'reading' | 'old' | 'choose' | 'elsewhere' | null {
  if (!o.signedIn) return 'signed-out';
  if (!o.linked) return 'ended';
  if (!o.main) return 'reading';
  return o.main.state === 'old' ? 'old' : o.main.state !== 'set' ? 'choose' : o.main.here ? null : 'elsewhere';
}

/** One message. Its menu opens with a right click, with the ⋯ button, or with the keyboard on the message. */
export function MessageBubble({message, name, reachable, onMenu}: {message: FriendMessage; name: string; /** The friend's main computer is known: without it nothing can arrive there yet. */ reachable: boolean; onMenu: (e: React.MouseEvent) => void}) {
  const own = message.direction === 'out';
  const word = !own ? '' : message.state === 'waiting' ? reachable ? tr('orbit.waitsUntilOn', {name}) : tr('orbit.waitsForNewer', {name}) : message.state === 'failed' ? tr('orbit.notSent') : tr('orbit.delivered');
  return <div className={`orbit-message ${own ? 'is-own' : ''}`} onContextMenu={onMenu}>
    <p dir="auto">{message.text}</p>
    <small>{clockOf(message.at)}{own && <span title={word} className={message.state === 'delivered' ? undefined : 'orbit-state'}><UiIcon name={message.state === 'waiting' ? 'clock' : message.state === 'failed' ? 'alert' : 'check'} size={12}/>{message.state === 'delivered' ? <span className="sr-only">{word}</span> : word}</span>}</small>
    <button type="button" className="tool orbit-message-more" title={tr('orbit.more')} aria-label={tr('orbit.more')} onClick={onMenu}><UiIcon name="more" size={13}/></button>
  </div>;
}

type Ask = {kind: 'message'; row: FriendRow; message: FriendMessage} | {kind: 'chat'; row: FriendRow} | {kind: 'friend'; row: FriendRow};

/**
 * Orbit (D-ORBIT-FRIENDS): the people you know on Girru. Friends, their requests, messages and the tasks you send
 * each other. Opening the page enrols nobody. Messages are encrypted between the two main computers and kept only there.
 */
export function OrbitSection({client, active, sidebarSlot, focus, onMessage, onOpenChat, onOpenComputers, onSettings, onWaiting}: {
  client: SessionClient;
  active: boolean;
  sidebarSlot?: HTMLElement | null;
  /** A friend opened from a notice. */
  focus?: {id: string; n: number} | null;
  /** Opens this friend's thread in the Inbox. */
  onMessage?: (linkId: string) => void;
  onOpenChat: (id: string) => void;
  onOpenComputers: () => void;
  onSettings: () => void;
  /** How many requests and tasks wait for you here. New messages are counted once, by the Inbox. */
  onWaiting?: (n: number) => void;
}) {
  const account = useAccountStatus(client, active), scope = account?.mapping?.accountId ?? '';
  const ready = !!account?.connected && account.view?.deviceStatus === 'approved', reached = account?.accountReached !== false;
  const {state: ppl, refresh: refreshPeople} = usePeople(client, active, ready, account?.mapping?.accountId);
  const {chats, refresh: refreshChats} = useFriendChats(client, active, scope);
  const {main} = useMainComputer(client, active, ready, scope);
  const on = ready && !!ppl?.me, me = on ? ppl!.me : account?.person ?? null, canAdd = on && reached;
  const [selected, setSelected] = useState(''), [query, setQuery] = useState(''), [adding, setAdding] = useState(false), [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(''), [ask, setAsk] = useState<Ask | null>(null), [drafts, setDrafts] = useState<Record<string, string>>({});
  const searchRef = useRef<HTMLInputElement>(null), menu = useMenu();
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 12_000); return () => clearTimeout(t); }, [notice]);
  useEffect(() => { setSelected(''); setDrafts({}); setAsk(null); }, [client, scope]);
  useEffect(() => { if (focus) setSelected(focus.id); }, [focus]);

  const {friends, former} = useMemo(() => friendRows(on ? ppl!.people : [], chats, on), [on, ppl, chats]);
  const row = [...friends, ...former].find(f => f.publicId === selected) ?? null;
  const tasks = on ? ppl!.tasks : [], incoming = on ? ppl!.incoming : [];
  const needsMe = (t: {direction: string; state: string}) => t.direction === 'in' && (t.state === 'waiting' || t.state === 'review');
  const taskCount = (linkId?: string) => tasks.filter(t => needsMe(t) && (!linkId || t.linkId === linkId)).length;
  const waiting = incoming.length + taskCount();
  useEffect(() => { onWaiting?.(waiting); }, [waiting, onWaiting]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key.toLowerCase() === 'f' && !e.shiftKey && searchRef.current?.offsetParent) { e.preventDefault(); searchRef.current.focus(); }
      else if (e.key.toLowerCase() === 'n' && e.shiftKey && canAdd) { e.preventDefault(); setAdding(true); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [active, canAdd]);

  const menuFor = (f: FriendRow): MenuItem[] => [
    ...(f.link && onMessage ? [{label: tr('inbox.message'), icon: 'message' as const, run: () => onMessage(f.link!.linkId)}] : []),
    ...(f.link && canAdd ? [{label: tr('orbit.sendATask'), icon: 'send' as const, run: () => { setSelected(f.publicId); setSending(true); }}] : []),
    {label: tr('orbit.copyId'), icon: 'copy', run: () => void navigator.clipboard?.writeText(f.publicId).catch(() => {})},
    'sep',
    ...(f.chat ? [{label: tr('orbit.deleteChat'), icon: 'trash' as const, danger: true, run: () => setAsk({kind: 'chat', row: f})}] : []),
    ...(f.link && canAdd ? [{label: tr('orbit.removeFriend'), icon: 'unlink' as const, danger: true, run: () => setAsk({kind: 'friend', row: f})}] : []),
  ];
  const q = query.trim().toLowerCase(), fits = (f: FriendRow) => !q || f.name.toLowerCase().includes(q) || f.publicId.toLowerCase().includes(q);
  const place = (f: FriendRow) => { const count = (f.chat?.unread ?? 0) + (f.link ? taskCount(f.link.linkId) : 0); return <button key={f.publicId} type="button" className="nav-item dk-place orbit-place" aria-current={selected === f.publicId ? 'page' : undefined} onClick={() => setSelected(f.publicId)} onContextMenu={e => { setSelected(f.publicId); menu.at(e, menuFor(f)); }}>
    <Avatar person name={f.name} size={26}/>
    <span className="orbit-place-text"><span className="dk-place-name">{f.name}</span>{f.chat && <small dir="auto">{f.chat.last.text}</small>}</span>
    {count > 0 ? <span className="dk-badge-pill" title={tr('orbit.newForYou')}>{count}</span> : f.link && reached && <span className={`computer-dot ${personOnline(f.link) ? 'on' : 'off'}`} title={personOnline(f.link) ? tr('orbit.on') : tr('orbit.off')} aria-label={personOnline(f.link) ? tr('orbit.on') : tr('orbit.off')}/>}
  </button>; };
  const shown = friends.filter(fits), shownFormer = former.filter(fits), mine = incoming.length;
  const nav = <nav className="dk-sidebar orbit-places" aria-label={tr('orbit.friends')}>
    {(friends.length + former.length > 0 || canAdd) && <div className="computers-search"><input ref={searchRef} type="search" aria-label={tr('orbit.searchFriends')} placeholder={tr('orbit.search')} title={tr('orbit.searchFriendsF')} value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setQuery(''); }}/></div>}
    <button type="button" className="nav-item dk-place" aria-current={row ? undefined : 'page'} onClick={() => setSelected('')}><UiIcon name="person" size={15}/><span className="dk-place-name">{tr('orbit.youAndRequests')}</span>{mine > 0 && <span className="dk-badge-pill" title={tr('orbit.newForYou')}>{mine}</span>}</button>
    {(shown.length > 0 || canAdd) && <p className="section-label dk-label computers-label"><span>{tr('orbit.friends')}</span></p>}
    {shown.map(place)}
    {canAdd && !q && <button type="button" className="nav-item dk-place computers-new-group" title={tr('orbit.addAFriendN')} onClick={() => setAdding(true)}><UiIcon name="user-plus" size={15}/><span className="dk-place-name">{tr('orbit.addAFriend')}</span></button>}
    {shownFormer.length > 0 && <><p className="section-label dk-label computers-label"><span>{tr('orbit.notConnected')}</span></p>{shownFormer.map(place)}</>}
    {q && !shown.length && !shownFormer.length && <p className="fine-print computers-none">{tr('orbit.nobodyMatches', {query: query.trim()})}</p>}
  </nav>;

  const mainName = account?.view?.devices?.find(d => d.id === main?.deviceId)?.label ?? tr('orbit.anotherComputer');
  const stand = accountPlace(account, true), step = passwordStep(account);
  const home = <div className="computers-main orbit-home">
    <header className="computers-head"><span className="computers-tile"><UiIcon name="orbit" size={22}/></span><span className="computers-title"><h2>{tr('orbit.friends')}</h2><small>{tr('orbit.whatItIs')}</small></span></header>
    {notice && <p role="status" className="fine-print">{notice}</p>}
    {me && <YouOnGirru client={client} me={me} kept={!canAdd} passwordFirst={step === 'enter' || step === 'choose-elsewhere'} onAdd={() => setAdding(true)} onChanged={() => void refreshPeople()} onSettings={onSettings}/>}
    {stand === 'reading' || stand === 'connecting' || stand === 'starting' && !on ? <CalmRow icon="clock" text={tr('orbit.connecting')}/>
      : stand === 'unreachable' || ready && !reached ? <CalmRow icon="clock" text={tr('orbit.accountSilent')}/>
      : !ready ? <CalmRow icon="info" text={stand === 'pending' ? tr('orbit.waitingToBeAdded') : chats.length ? tr('orbit.signedOut') : tr('orbit.needsAccount')}><button type="button" className="primary" onClick={onOpenComputers}>{stand === 'pending' ? tr('orbit.openComputers') : tr('orbit.signInInComputers')}</button></CalmRow>
      : main && main.state !== 'set' && main.state !== 'old' && <CalmRow icon="screen" text={tr('orbit.chooseMain')}><button type="button" className="primary" onClick={onOpenComputers}>{tr('orbit.openComputers')}</button></CalmRow>}
    {on && <PeopleRequests client={client} incoming={incoming} onChanged={() => void refreshPeople()}/>}
    {on && <IncomingPersonTasks client={client} tasks={tasks} onChanged={() => void refreshPeople()} onOpenChat={onOpenChat}/>}
    {canAdd && !friends.length && !incoming.length && <p className="fine-print">{tr('orbit.noFriendsYet')}</p>}
  </div>;

  return <section className="computers orbit" data-inspector="closed" data-inline-sidebar={!sidebarSlot || undefined} aria-label={tr('orbit.orbit')}>
    {sidebarSlot ? (active ? createPortal(nav, sidebarSlot) : null) : nav}
    {row ? <FriendChatPage key={row.publicId} client={client} active={active} row={row} main={main} mainName={mainName} signedIn={ready} known={on}
      tasks={row.link ? tasks.filter(t => t.linkId === row.link!.linkId) : []} notice={notice} draft={drafts[row.publicId] ?? ''} onDraft={text => setDrafts(d => ({...d, [row.publicId]: text}))}
      onMessage={row.link && onMessage ? () => onMessage(row.link!.linkId) : undefined} onTask={row.link && canAdd ? () => setSending(true) : undefined} onMenu={e => menu.at(e, menuFor(row))} onMessageMenu={(e, message) => menu.at(e, [
        {label: tr('orbit.copyText'), icon: 'copy', run: () => void navigator.clipboard?.writeText(message.text).catch(() => {})}, 'sep',
        {label: tr('orbit.delete'), icon: 'trash', danger: true, run: () => setAsk({kind: 'message', row, message})}])}
      onOpenChat={onOpenChat} onOpenComputers={onOpenComputers} onChanged={() => { void refreshPeople(); void refreshChats(); }} onNotice={setNotice}/> : home}
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
    {adding && <AddPersonSheet client={client} outgoing={ppl?.outgoing ?? []} onClose={() => setAdding(false)} onChanged={() => void refreshPeople()}/>}
    {sending && row?.link && <SendToPersonSheet client={client} person={row.link} onClose={() => setSending(false)} onSent={text => { setNotice(text); void refreshPeople(); }}/>}
    {ask && <AskSheet client={client} ask={ask} onClose={() => setAsk(null)} onDone={text => { if (ask.kind === 'friend' || ask.kind === 'chat' && !ask.row.link) setSelected(''); setAsk(null); setNotice(text); void refreshPeople(); void refreshChats(); window.dispatchEvent(new Event('girru:orbit-changed')); }}/>}
  </section>;
}

/** What cannot be undone is asked once, with what really happens. */
export function AskSheet({client, ask, onClose, onDone}: {client: SessionClient; ask: Ask; onClose: () => void; onDone: (notice: string) => void}) {
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), {name, publicId, link} = ask.row;
  const run = async (body: Record<string, unknown>, done: string) => { setBusy(true); setProblem(''); try { await people(client, body); onDone(done); } catch (e) { setProblem(peopleWords((e as Error).message)); setBusy(false); } };
  const own = ask.kind === 'message' && ask.message.direction === 'out', gone = ask.kind === 'message' && ask.message.state !== 'failed' && !!link;
  const erase = (both: boolean) => ask.kind === 'message' && void run({action: 'delete-message', publicId, messageId: ask.message.id, mine: own, both}, both ? tr('orbit.deletedForBoth') : tr('orbit.deletedForYou'));
  return <Sheet title={ask.kind === 'message' ? tr('orbit.deleteMessageTitle') : ask.kind === 'chat' ? tr('orbit.deleteChatTitle', {name}) : tr('orbit.removeFriendTitle', {name})} onClose={onClose} actions={<>
    <button type="button" onClick={onClose}>{tr('orbit.cancel')}</button>
    {ask.kind === 'message' ? <><button type="button" className="danger-text" disabled={busy} onClick={() => erase(false)}><UiIcon name="trash" size={14}/>{tr('orbit.deleteForMe')}</button>{own && gone && <button type="button" className="danger-text" disabled={busy} onClick={() => erase(true)}><UiIcon name="users" size={14}/>{tr('orbit.deleteForBoth')}</button>}</>
      : ask.kind === 'chat' ? <button type="button" className="danger-text" disabled={busy} onClick={() => void run({action: 'clear-chat', publicId, confirmed: true}, tr('orbit.chatDeleted'))}><UiIcon name="trash" size={14}/>{tr('orbit.deleteChatNow')}</button>
      : <button type="button" className="danger-text" disabled={busy} onClick={() => void run({action: 'remove', linkId: link!.linkId, confirmed: true}, tr('orbit.friendRemoved', {name}))}><UiIcon name="unlink" size={14}/>{tr('orbit.removeNow')}</button>}
  </>}>
    <p>{ask.kind === 'message' ? own && gone ? tr('orbit.deleteOwnText', {name}) : tr('orbit.deleteTheirsText', {name}) : ask.kind === 'chat' ? tr('orbit.deleteChatText', {name}) : tr('orbit.removeFriendText', {name})}</p>
    {problem && <p role="status" className="fine-print">{problem}</p>}
  </Sheet>;
}

function FriendChatPage({client, active, row, main, mainName, signedIn, known, tasks, notice, draft, onDraft, onMessage, onTask, onMenu, onMessageMenu, onOpenChat, onOpenComputers, onChanged, onNotice}: {
  client: SessionClient; active: boolean; row: FriendRow; main: MainView | null; mainName: string; signedIn: boolean; known: boolean; tasks: Parameters<typeof chatStream>[1]; notice: string; draft: string;
  onDraft: (text: string) => void; onMessage?: () => void; onTask?: () => void; onMenu: (e: React.MouseEvent<HTMLButtonElement>) => void; onMessageMenu: (e: React.MouseEvent, m: FriendMessage) => void;
  onOpenChat: (id: string) => void; onOpenComputers: () => void; onChanged: () => void; onNotice: (text: string) => void;
}) {
  const {messages, more, refresh, older} = useFriendMessages(client, row.publicId, active);
  const [busy, setBusy] = useState(false), list = useRef<HTMLDivElement>(null), atEnd = useRef(true), input = useRef<HTMLTextAreaElement>(null);
  const block = writingBlock({linked: !!row.link || !known, signedIn, main}), {name} = row;
  const needs = tasks.filter(t => t.direction === 'in' && (t.state === 'waiting' || t.state === 'review'));
  const stream = chatStream(messages ?? [], tasks.filter(t => !needs.includes(t)));
  const last = stream.at(-1)?.key;
  useEffect(() => { const again = () => void refresh(); window.addEventListener('girru:orbit-changed', again); return () => window.removeEventListener('girru:orbit-changed', again); }, [refresh]);
  // Once the messages are on screen the badge is asked again, so it does not stay for the next round.
  const unread = row.chat?.unread ?? 0, changed = useRef(onChanged); changed.current = onChanged;
  useEffect(() => { if (active && unread > 0 && messages !== null) changed.current(); }, [active, unread, messages === null]);
  // The newest message stays in view, unless you are reading further up.
  useEffect(() => { const el = list.current; if (el && atEnd.current) el.scrollTop = el.scrollHeight; }, [last, messages === null, block]);
  useEffect(() => { if (active && !block) input.current?.focus(); }, [active, block]);
  const send = async () => {
    const text = draft.trim();
    if (!text || text.length > LIMIT || busy || !row.link) return;
    setBusy(true);
    try { await people(client, {action: 'send-message', linkId: row.link.linkId, text}); onDraft(''); atEnd.current = true; await refresh(); onChanged(); }
    catch (e) { onNotice(peopleWords((e as Error).message)); } finally { setBusy(false); input.current?.focus(); }
  };
  // Enter sends; while an input method is composing (Arabic, Chinese, Japanese) Enter belongs to it.
  const onKey = (e: ReactKeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } };
  let day = '';
  return <div className="orbit-chat">
    <header className="computers-head">
      <Avatar person name={name} size={34}/>
      <span className="computers-title"><h2>{name}</h2><small>{row.publicId}{row.link && ` · ${personOnline(row.link) ? tr('orbit.on') : tr('orbit.off')}`}</small></span>
      {onMessage && <button type="button" onClick={onMessage}><UiIcon name="message" size={14}/>{tr('inbox.message')}</button>}
      {onTask && <button type="button" onClick={onTask}><UiIcon name="send" size={14}/>{tr('orbit.sendATask')}</button>}
      <button type="button" className="tool" title={tr('orbit.more')} aria-label={tr('orbit.more')} onClick={onMenu}><UiIcon name="more" size={15}/></button>
    </header>
    <div className="orbit-stream" ref={list} tabIndex={0} role="log" aria-label={tr('orbit.messagesWith', {name})} onScroll={e => { const el = e.currentTarget; atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
      {more && <button type="button" className="link-button orbit-older" onClick={() => { atEnd.current = false; void older(); }}>{tr('orbit.showOlder')}</button>}
      <p className="orbit-private"><UiIcon name="lock" size={12}/>{tr('orbit.encrypted')}</p>
      {stream.map(item => { const d = dayOf(item.at), head = d !== day; day = d; return <div key={item.key} className="orbit-item">{head && <p className="orbit-day">{d}</p>}
        {item.message ? <MessageBubble message={item.message} name={name} reachable={!row.link || row.link.computers.some(c => c.main)} onMenu={e => onMessageMenu(e, item.message!)}/> : <PersonTaskRow task={item.task!} name={name} onOpenChat={onOpenChat}/>}</div>; })}
      {messages !== null && !stream.length && !block && <p className="fine-print orbit-first">{tr('orbit.writeFirst', {name})}</p>}
    </div>
    <div className="orbit-foot">
      {needs.length > 0 && <IncomingPersonTasks client={client} tasks={needs} onChanged={onChanged} onOpenChat={onOpenChat}/>}
      {notice && <p role="status" className="fine-print">{notice}</p>}
      {block === null ? <div className="orbit-compose">
        <textarea ref={input} rows={Math.min(6, draft.split('\n').length)} dir={draft ? 'auto' : undefined /* empty: the direction of its placeholder */} maxLength={LIMIT} aria-label={tr('orbit.messageTo', {name})} placeholder={tr('orbit.messageTo', {name})} value={draft} onChange={e => onDraft(e.target.value)} onKeyDown={onKey}/>
        <button type="button" className="primary" disabled={busy || !draft.trim()} title={tr('orbit.sendEnter')} aria-label={tr('orbit.send')} onClick={() => void send()}><UiIcon name="arrow-up" size={15}/></button>
      </div> : block === 'reading' ? null
        : block === 'ended' ? <CalmRow icon="unlink" text={tr('orbit.endedText', {name})}/>
        : block === 'signed-out' ? <CalmRow icon="info" text={tr('orbit.signInToWrite')}><button type="button" onClick={onOpenComputers}>{tr('orbit.openComputers')}</button></CalmRow>
        : block === 'old' ? <CalmRow icon="clock" text={tr('orbit.notYet')}/>
        : block === 'choose' ? <CalmRow icon="screen" text={tr('orbit.chooseMain')}><button type="button" onClick={onOpenComputers}>{tr('orbit.openComputers')}</button></CalmRow>
        : <CalmRow icon="screen" text={trn('orbit.onMainComputer', {computer: <b>{mainName}</b>})}><button type="button" onClick={onOpenComputers}>{tr('orbit.openComputers')}</button></CalmRow>}
    </div>
  </div>;
}
