import {useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent} from 'react';
import {createPortal} from 'react-dom';
import type {SessionClient} from './session';
import {ContextMenu, useMenu, type MenuItem} from './desktop-ui';
import {useAccountStatus} from './ComputerJoin';
import {SendToPersonSheet, people, personName, personOnline, type LinkedPerson, type PersonTask} from './ComputerPeople';
import {useMainComputer} from './orbit-state';
import {InboxSharing} from './InboxSharing';
import {InboxTasks} from './InboxTasks';
import {InboxRow, InboxThreadPane, type InboxPresence} from './InboxThread';
import {inboxApi, inboxBlock, inboxWords, nextOwner, signOf, threadMatches, useInbox, withOpened, type InboxFocus, type InboxTarget, type InboxThread} from './inbox-client';
import {UiIcon} from './ui-icons';
import {tr} from './i18n';

/** The friends as the account knows them (who is connected, who is on) and the tasks that wait for your answer. Null until it answered. */
function useFriends(client: SessionClient, active: boolean, ready: boolean, scope: string) {
  const [friends, setFriends] = useState<LinkedPerson[] | null>(null), [needs, setNeeds] = useState<PersonTask[]>([]);
  useEffect(() => { setFriends(null); setNeeds([]); }, [client, scope]);
  useEffect(() => {
    if (!active || !ready) return;
    let live = true;
    const load = () => {
      void people(client, {action: 'list'}).then(r => { if (live) setFriends(r.people ?? []); }).catch(() => undefined);
      void people(client, {action: 'tasks'}).then(r => { if (live) setNeeds(((r.tasks ?? []) as PersonTask[]).filter(t => t.direction === 'in' && (t.state === 'waiting' || t.state === 'review'))); }).catch(() => undefined);
    };
    load(); const t = setInterval(load, 10_000);
    return () => { live = false; clearInterval(t); };
  }, [client, active, ready, scope]);
  return {friends, needs};
}

/** The place of the tasks in the sidebar; no thread has this ID. */
const TASKS = 'place:tasks';

/**
 * Inbox (INBOX-BUILD-01): every conversation in one list, each with who is really on the other side. Orbit stays the
 * directory of friends and Computers the list of your computers; both open the same thread here.
 */
export function InboxSection({focus = null, ...props}: InboxProps) {
  const {client, active} = props, account = useAccountStatus(client, active);
  const now = {client, visit: client.getSnapshot?.().epoch ?? 0, scope: account?.mapping?.accountId ?? '', focus, sign: signOf(account)};
  const [kept, setKept] = useState(() => nextOwner(null, now)), owner = nextOwner(kept, now);
  if (owner !== kept) setKept(owner);
  // What another page asked for under an earlier account is not opened under this one.
  return <InboxPage key={owner.n} {...props} account={account} scope={now.scope} focus={owner.focusOf === owner.n ? focus : null}/>;
}

interface InboxProps {
  client: SessionClient;
  active: boolean;
  sidebarSlot?: HTMLElement | null;
  /** A thread asked for by another page or a notice. */
  focus?: InboxFocus | null;
  /** Opens the chat a task runs in. */
  onOpenChat?: (id: string) => void;
  onOpenOrbit: () => void;
  onOpenComputers: () => void;
  onUnread?: (n: number) => void;
}

/** One person's Inbox under one account; another one gets a page of its own. */
function InboxPage({client, active, sidebarSlot, focus, onOpenChat, onOpenOrbit, onOpenComputers, onUnread, account, scope}: InboxProps & {account: ReturnType<typeof useAccountStatus>; scope: string}) {
  const signedIn = account === undefined ? null : !!account?.connected && account.view?.deviceStatus === 'approved', ready = signedIn === true;
  const {threads, unread, failed, refresh} = useInbox(client, active, scope);
  const {main} = useMainComputer(client, active, ready, scope), {friends, needs} = useFriends(client, active, ready, scope);
  const devices = ready ? account?.view?.devices : undefined;
  const [selected, setSelected] = useState(''), [opened, setOpened] = useState<InboxThread | null>(null), [query, setQuery] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({}), [notice, setNotice] = useState(''), [taskFor, setTaskFor] = useState<LinkedPerson | null>(null);
  const [sharing, setSharing] = useState<{linkId: string; name: string} | null>(null), shareButton = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null), menu = useMenu(), wish = useRef(0), menuAsked = useRef(0), shownId = useRef('');
  shownId.current = selected;
  useEffect(() => { onUnread?.(unread); }, [unread, onUnread]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 12_000); return () => clearTimeout(t); }, [notice]);
  // A late answer does nothing once this page is gone.
  useEffect(() => () => { wish.current++; menuAsked.current++; }, []);

  const select = (id: string) => { wish.current++; setSelected(id); setNotice(''); };
  /** `stay`: asked for from the thread on screen, which stays when it does not work. */
  const open = useCallback(async (target: InboxTarget, stay = false) => {
    const mine = ++wish.current;
    setNotice('');
    try { const {thread} = await inboxApi.open(client, target); if (mine !== wish.current) return; setOpened(thread); setSelected(thread.id); void refresh(); }
    catch (e) { if (mine === wish.current) { if (!stay) setSelected(''); setNotice(inboxWords((e as Error).message)); } }
  }, [client, refresh]);
  useEffect(() => { if (!focus) return; if ('threadId' in focus) select(focus.threadId); else void open(focus.target); }, [focus]);

  const all = withOpened(threads ?? [], opened), shown = all.filter(t => threadMatches(t, query)), thread = all.find(t => t.id === selected) ?? null;
  const linkOf = (t: InboxThread) => t.peer.type === 'friend' ? friends?.find(f => f.person.publicId === (t.peer as {publicId: string}).publicId) ?? null : null;
  const deviceOf = (t: InboxThread) => t.peer.type === 'device' ? devices?.find(d => d.id === (t.peer as {deviceId: string}).deviceId && d.status === 'approved') ?? null : null;
  const reached = ready && account?.accountReached !== false;
  const presenceOf = (t: InboxThread): InboxPresence => {
    if (!reached) return null;
    const link = linkOf(t), device = deviceOf(t);
    return link ? personOnline(link) ? 'online' : 'offline' : device ? device.presence === 'online' ? 'online' : 'offline' : null;
  };
  const link = thread && linkOf(thread), device = thread && deviceOf(thread);

  // The agents of this friend or computer that may be written to; each one opens a thread of its own.
  const linkId = link?.linkId, deviceId = device?.id, personal = !!thread && (thread.kind === 'friend' || thread.kind === 'device') && !thread.as;
  const target: InboxTarget | null = personal && ready ? linkId ? {linkId} : deviceId ? {deviceId} : null : null;
  const closeMenu = useCallback(() => { menuAsked.current++; menu.close(); }, []);
  // Asked every time the menu opens: an agent may be shared, or not any more, while the thread is on screen.
  const agentMenu = (e: ReactMouseEvent) => {
    if (!target) return;
    const mine = ++menuAsked.current, button = e.currentTarget, none = 'linkId' in target ? tr('inbox-sharing.noAgentsShared') : tr('inbox-sharing.noAgentsThere');
    const show = (items: MenuItem[]) => { if (mine === menuAsked.current && button.isConnected) menu.at({type: 'click', currentTarget: button, preventDefault() {}, stopPropagation() {}} as unknown as ReactMouseEvent, items); };
    const say = (label: string) => show([{label, icon: 'bot', disabled: true, run: () => undefined}]);
    say(tr('inbox-sharing.checkingAgents'));
    void inboxApi.agents(client, target).then(({agents = [], live}) => agents.length ? show(agents.map(a => ({label: tr('inbox.messageAgent', {name: a.name}), icon: 'bot' as const, run: () => void open({...target, agentId: a.agentId}, true)}))) : say(live === false ? tr('inbox-sharing.cannotAsk') : none))
      .catch(() => say(tr('inbox-sharing.cannotAsk')));
  };
  // The menu belongs to the thread it was opened from.
  useEffect(() => { closeMenu(); }, [selected, active, linkId, deviceId, closeMenu]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'f' && searchRef.current?.offsetParent) { e.preventDefault(); searchRef.current.focus(); } };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [active]);

  // Tasks have their own place, apart from the messages. It reads only while it is on screen.
  const atTasks = selected === TASKS;
  // A task always comes from you personally, so an agent's thread never offers one.
  const friend = personal && thread?.kind === 'friend' ? link : null, asking = friend ? needs.filter(t => t.linkId === friend.linkId).length : 0;
  const block = thread && inboxBlock(thread, {signedIn, main, linked: friends && !!link, listed: devices ? !!device : null});
  // Both sheets are for the friend whose thread is on screen: not drawn for any other, and gone for good once that changes.
  const sheetLink = active && reached && friend && block === null ? friend.linkId : null;
  useEffect(() => { setSharing(null); setTaskFor(null); }, [selected, sheetLink]);

  const nav = <nav className="dk-sidebar inbox-places" aria-label={tr('inbox.conversations')}>
    <div className="computers-search"><input ref={searchRef} type="search" dir={query ? 'auto' : undefined /* an empty field keeps the direction of its placeholder */} aria-label={tr('inbox.search')} placeholder={tr('inbox.search')} title={tr('inbox.searchF')} value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setQuery(''); }}/></div>
    {ready && <button type="button" className="nav-item dk-place" aria-current={atTasks ? 'page' : undefined} onClick={() => select(TASKS)}><UiIcon name="clipboard" size={15}/><span className="dk-place-name">{tr('inbox-tasks.tasksFromFriends')}</span>{needs.length > 0 && <span className="dk-badge-pill" title={tr('inbox.tasksWaiting', {count: needs.length})}>{needs.length}</span>}</button>}
    {shown.map(t => <InboxRow key={t.id} thread={t} presence={presenceOf(t)} selected={t.id === selected} onSelect={() => select(t.id)}/>)}
    {query.trim() && !shown.length && <p className="fine-print computers-none">{tr('inbox.nothingMatches', {query: query.trim()})}</p>}
  </nav>;

  const home = <div className="computers-main inbox-home">
    <header className="computers-head"><span className="computers-tile"><UiIcon name="inbox" size={22}/></span><span className="computers-title"><h2>{tr('inbox.inbox')}</h2><small>{tr('inbox.whatItIs')}</small></span></header>
    {notice && <p role="status" className="fine-print">{notice}</p>}
    <p role="status" className="fine-print">{threads === null ? failed ? tr('inbox.cannotRead') : tr('inbox.reading') : all.length ? tr('inbox.choose') : tr('inbox.empty')}</p>
    {threads !== null && !all.length && <p className="inbox-ways"><button type="button" onClick={onOpenOrbit}><UiIcon name="orbit" size={14}/>{tr('inbox.openOrbit')}</button><button type="button" onClick={onOpenComputers}><UiIcon name="screen" size={14}/>{tr('orbit.openComputers')}</button></p>}
  </div>;

  return <section className="computers inbox" data-inspector="closed" data-inline-sidebar={!sidebarSlot || undefined} data-thread={thread || atTasks ? 'open' : 'closed'} aria-label={tr('inbox.inbox')}>
    {sidebarSlot ? (active ? createPortal(nav, sidebarSlot) : null) : nav}
    <div className="inbox-main">
      {atTasks && <div className="computers-main inbox-tasks-place">
        <header className="computers-head"><button type="button" className="tool inbox-back" title={tr('inbox.back')} aria-label={tr('inbox.back')} onClick={() => select('')}><UiIcon name="arrow-left" size={15}/></button><span className="computers-tile"><UiIcon name="clipboard" size={22}/></span><span className="computers-title"><h2>{tr('inbox-tasks.tasksFromFriends')}</h2><small>{tr('inbox.noWorkStarts')}</small></span></header>
        {active && <InboxTasks client={client} onOpenChat={onOpenChat}/>}
      </div>}
      {/* Only on the main computer: a friend's messages go there, so sharing has no effect on another one. */}
      {friend && sheetLink && <div className="inbox-share-bar"><button ref={shareButton} type="button" aria-haspopup="dialog" onClick={() => setSharing({linkId: friend.linkId, name: personName(friend.person)})}><UiIcon name="bot" size={14}/>{tr('inbox-sharing.shareYourAgents')}</button></div>}
      {atTasks ? null : thread ? <InboxThreadPane key={thread.id} client={client} active={active} thread={thread} presence={presenceOf(thread)}
        block={block} mainName={devices?.find(d => d.id === main?.deviceId)?.label ?? tr('orbit.anotherComputer')}
        draft={drafts[thread.id] ?? ''} notice={notice} onDraft={text => setDrafts(d => text || (d[thread.id] ?? '') === (drafts[thread.id] ?? '') ? {...d, [thread.id]: text} : d /* sent late: what was written since stays */)} onNotice={text => { if (shownId.current === thread.id) setNotice(text); }} onChanged={() => void refresh()} onBack={() => select('')}
        asking={asking} onAsking={() => select(TASKS)} onTask={friend && sheetLink ? () => setTaskFor({...friend}) /* a new object each time, so an older form's late close cannot match it */ : undefined}
        onMenu={target ? agentMenu : undefined}
        onOpenComputers={onOpenComputers}/> : home}
    </div>
    <ContextMenu menu={menu.menu} onClose={closeMenu}/>
    {sharing && sharing.linkId === sheetLink && <InboxSharing key={sharing.linkId} client={client} {...sharing} onClose={() => { setSharing(null); shareButton.current?.focus(); }}/>}
    {taskFor && taskFor.linkId === sheetLink && <SendToPersonSheet key={taskFor.linkId} client={client} person={taskFor} onClose={() => setTaskFor(now => now === taskFor ? null : now) /* a late answer never closes a newer form */} onSent={text => { if (shownId.current === selected) setNotice(text); }}/>}
  </section>;
}
