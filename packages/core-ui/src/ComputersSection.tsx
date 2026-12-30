import {useCallback, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {isNarrowWindow, useOnNarrowWindow} from './window-size';
import {createPortal} from 'react-dom';
import type {SessionClient} from './session';
import type {ComputerAttempt} from './computer-contract.js';
import {COMPUTERS_CHANGED, useComputerOverview, computerStateLabel} from './ComputerDevices';
import {ComputerTaskRequest} from './ComputerTaskRequest';
import {ComputerTaskTiming} from './ComputerTaskTiming';
import {ContextMenu, useMenu, type MenuItem} from './desktop-ui';
import {computerIcon, computerName, useComputerLook, type ComputerIconKey} from './ComputerLook';
import {AddThisComputer, ComputerJoinRequests, accountPlace, retryAccountNow, useAccountStatus, TrustCompare, call, computerAccountWords, type Status} from './ComputerJoin';
import {PasswordRow, passwordStep} from './PasswordGate';
import {ACCOUNT_MOVE, ContinuityRequests, SameSetupArrived} from './ComputerStart';
import {AllowTask, TakesNewTasks} from './ComputerTaskRules';
import {ComputerWorksOn, ProjectCopyAsks} from './ComputerWorksOn';
import {RenameComputerSheet, forgetComputerLater, ForgetNotice, useForgetPending} from './ComputerActions';
import {UiIcon} from './ui-icons';
import {AddPersonSheet, IncomingPersonTasks, PeopleRequests, PersonPage, SendToPersonSheet, YouOnGirru, people as peopleCall, peopleWords, personName, personOnline, usePeople} from './ComputerPeople';
import {Avatar} from './desktop-ui';
import { tr, trn } from './i18n';

/** Tasks that wait for this computer's owner to allow them. */
const WAITING = new Set(['waiting_approval', 'blocked']);
/** Tasks that are on their way or running. */
type Place = 'all' | 'online' | 'offline';
let lastPlace: Place = 'all';
const WORKING = new Set(['queued', 'scheduled', 'accepted', 'running', 'cancel_requested']);
type Sent = Pick<ComputerAttempt, 'state' | 'sourceDevice' | 'targetDevice'>;
/** A task this computer sent that waits on the other one: its sender sees where it stands and can stop it. */
export const sentAndWaiting = (a: Sent, selfId: string | undefined) => !!selfId && a.sourceDevice === selfId && a.targetDevice !== selfId && WAITING.has(a.state);
/** “Working on” of the selected computer: running, finished, and the ones you sent that still wait there. */
export const workingOn = <T extends Sent>(attempts: T[], selfId: string | undefined, selected: string): T[] =>
  attempts.filter(a => a.targetDevice === selected && (sentAndWaiting(a, selfId) || WORKING.has(a.state) || a.state === 'completed' || a.state === 'cancelled' || a.state === 'unknown')).slice(0, 30);

/**
 * Computers (DEVICES-PROJECT-01, board CP3): a footer section with its own sidebar.
 * The sidebar lists my computers; the selected one shows what needs me and what it
 * works on; its details sit in the inspector. One main action: Send a task.
 * Rare and technical controls live in Settings › Computers.
 */
export function ComputersSection({client, active, sidebarSlot, onOpenChat, onApprovals, onSettings, onAccount, onUpdates}: {
  client: SessionClient;
  active: boolean;
  sidebarSlot?: HTMLElement | null;
  onUpdates?: () => void;
  onOpenChat: (id: string) => void;
  onApprovals: () => void;
  onSettings: () => void;
  /** Settings › Account, where a workspace is chosen. */
  onAccount: () => void;
}) {
  const view = useComputerOverview();
  const account = useAccountStatus(client, active);
  const [selected, setSelected] = useState('');
  // CP17 E: the sidebar's search and filter; the filter is remembered while Girru is open (no browser storage).
  const [query, setQuery] = useState('');
  // Owner, 2026-12-18: linking this computer to the account is optional; the Google question shows only when asked for.
  const [linking, setLinking] = useState(false);
  const [place, setPlaceState] = useState<Place>(() => lastPlace);
  const setPlace = (v: Place) => { lastPlace = v; setPlaceState(v); };
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f' && searchRef.current?.offsetParent) { e.preventDefault(); searchRef.current.focus(); } }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, []);
  const [notice, setNotice] = useState('');
  // What just happened is said once; the list below shows how things stand.
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 12_000); return () => clearTimeout(t); }, [notice]);
  // Narrow window: the panel starts closed and opens as a layer (window-size.ts, computers.css).
  const [inspector, setInspector] = useState(() => !isNarrowWindow());
  useOnNarrowWindow(useCallback(() => setInspector(false), []));
  const [worksOn, setWorksOn] = useState(false);
  const [renaming, setRenaming] = useState<{id: string; name: string; icon: ComputerIconKey | null} | null>(null);
  const [sending, setSending] = useState('');
  // ACCOUNT-ONLINE-01: computers added with the owner's sign-in are trusted by themselves; the owner may still check one by hand.
  const [checking, setChecking] = useState<{deviceId: string; label: string; code: string} | null>(null);
  const {look, save, group} = useComputerLook(client, active);
  const [newGroup, setNewGroup] = useState<string | null>(null), [groupRenaming, setGroupRenaming] = useState<{id: string; name: string} | null>(null);
  const groups = look?.groups ?? [];
  const groupOf = (id: string) => groups.find(g => g.members.includes(id));
  const menu = useMenu();
  // CP17 people: your ID and nickname, people you work with, their requests.
  const peopleReady = !!account?.connected && account?.view?.deviceStatus === 'approved';
  const {state: ppl, refresh: refreshPeople} = usePeople(client, active, peopleReady, account?.mapping?.accountId);
  const [addingPerson, setAddingPerson] = useState(false);
  // Shown only once the account service answers (an older service has no people yet).
  const peopleOn = peopleReady && !!ppl?.me;
  // Your ID never disappears: the last one read stays while signed out, offline or still starting.
  const me = peopleOn ? ppl!.me : account?.person ?? null;
  const folk = peopleOn ? ppl!.people : [];
  useEffect(() => { if (!active) return; const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'n' && peopleOn) { e.preventDefault(); setAddingPerson(true); } }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [active, peopleOn]);
  const selectedPerson = selected.startsWith('person:') ? folk.find(p => p.linkId === selected.slice(7)) : undefined;
  const incoming = peopleOn ? ppl!.incoming : [];
  const personTasksWaiting = (peopleOn ? ppl!.tasks : []).filter(t => t.direction === 'in' && (t.state === 'waiting' || t.state === 'review')).length;
  const [sendingPerson, setSendingPerson] = useState(false);
  // CP9c: the account knows each computer's system; its key ties it to the computer in this list.
  const accountDevice = (publicKey?: string) => account?.view?.devices?.find(d => d.publicKey && d.publicKey === publicKey);
  /** The account sees it online but the direct link is not up yet: “Connecting…”, not “Off”. */
  const shownState = (d: {state: string; publicKey?: string}) => (d.state === 'offline' || d.state === 'unknown') && accountDevice(d.publicKey)?.presence === 'online' ? 'connecting' : d.state;
  const stateWords = (d: {state: string; publicKey?: string}) => shownState(d) === 'connecting' ? tr('computers-section.connecting') : computerStateLabel(d.state);
  const iconOf = (id: string, publicKey?: string) => computerIcon(look, id, id === self?.id ? account?.view?.devices?.find(d => d.id === account?.view?.deviceId)?.osFamily : accountDevice(publicKey)?.osFamily);
  const nameOf = (id: string, name: string) => computerName(look, id, name);
  // CP11e (D10): computers take tasks from each other only on the same Girru version.
  const ownVersion = account?.view?.devices?.find(d => d.id === account?.view?.deviceId)?.appVersion;
  // CP11e (D10): this computer sees by itself that another of your computers runs a newer Girru.
  const newerElsewhere = (account?.view?.devices ?? []).filter(d => d.id !== account?.view?.deviceId && d.status === 'approved' && !!ownVersion && (d.appVersion ?? '').localeCompare(ownVersion, undefined, {numeric: true}) > 0).sort((a, b) => (b.appVersion ?? '').localeCompare(a.appVersion ?? '', undefined, {numeric: true}))[0];
  const older = (publicKey?: string) => { const v = accountDevice(publicKey)?.appVersion; return !!v && !!ownVersion && v !== ownVersion ? v : null; };
  const self = view?.self ?? null;
  // While this computer waits to be added, the coordinator has no list yet; the account still knows it.
  const accountSelf = account?.view?.devices?.find(d => d.id === account?.view?.deviceId) ?? null;
  const stand = accountPlace(account, !!view && (view.testOnly || !!view.configured));
  // One entry for this computer in the list and in the counts, whether the computers part or only the account knows it.
  const own = self ? {id: self.id, name: nameOf(self.id, self.name), icon: iconOf(self.id)}
    : {id: accountSelf?.id ?? account?.mapping?.deviceId ?? '', name: nameOf(accountSelf?.id ?? account?.mapping?.deviceId ?? '', accountSelf?.label ?? '').trim() || tr('computers-section.thisComputer'), icon: computerIcon(look, accountSelf?.id ?? account?.mapping?.deviceId ?? '', accountSelf?.osFamily)};
  useEffect(() => { if (account?.active) window.dispatchEvent(new Event(COMPUTERS_CHANGED)); }, [account?.active]);
  useEffect(() => { if (account?.connected) setLinking(false); }, [account?.connected]);
  // “A few seconds” that became longer says so and offers Try again.
  const waitingNow = stand === 'connecting' || stand === 'starting';
  const [slow, setSlow] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => { setSlow(false); if (!waitingNow || !active) return; const t = setTimeout(() => setSlow(true), 20_000); return () => clearTimeout(t); }, [waitingNow, active, tries]);
  const tryAgain = () => { setTries(n => n + 1); retryAccountNow(); };
  const devices = useMemo(() => (view?.devices ?? []).filter(d => d.state !== 'revoked'), [view]);
  const forgetting = useForgetPending();
  // The same computer signed in again shows once (the newest); the older copies wait on one line to be forgotten.
  const newestFirst = [...devices].filter(d => d.id !== forgetting).sort((a, b) => (accountDevice(b.publicKey)?.registeredAt ?? 0) - (accountDevice(a.publicKey)?.registeredAt ?? 0));
  const seenNames = new Set<string>(), listed: typeof devices = [], olderCopies: typeof devices = [];
  for (const d of newestFirst) { const key = nameOf(d.id, d.name).trim().toLowerCase(); if (seenNames.has(key)) olderCopies.push(d); else { seenNames.add(key); listed.push(d); } }
  const attempts = view?.attempts ?? [];
  useEffect(() => { if (!selected && self) setSelected(self.id); }, [selected, self]);
  const device = devices.find(d => d.id === selected);
  const isSelf = !!self && selected === self.id;
  const waitingFrom = (id: string) => attempts.filter(a => self && a.targetDevice === self.id && a.sourceDevice === id && WAITING.has(a.state));
  const needs = isSelf ? attempts.filter(a => self && a.targetDevice === self.id && (WAITING.has(a.state) || (a.runWaiting ?? 0) > 0)) : waitingFrom(selected);
  const sentAndWaits = (a: ComputerAttempt) => sentAndWaiting(a, self?.id);
  const working = workingOn(attempts, self?.id, selected);
  const usable = !!view && (view.testOnly || !!view.configured);
  const showOwn = () => setSelected(self?.id ?? '');

  const cancel = async (a: ComputerAttempt) => {
    try { const r = await client.request({method: 'POST', path: `/api/computers/tasks/${encodeURIComponent(a.taskId)}/cancel`}); setNotice(r.status === 200 ? tr('computers-section.stoppingTheTask') : tr('computers-section.theTaskCouldNotBe')); }
    catch { setNotice(tr('computers-section.theTaskCouldNotBe')); }
  };

  const renameItem = (id: string, name: string): MenuItem => ({label: tr('computers-section.renameAndIcon'), icon: 'pencil', shortcut: '↩', run: () => setRenaming({id, name, icon: look?.icons[id] as ComputerIconKey ?? null})});
  const menuFor = (d: {id: string; name: string; publicKey?: string}): MenuItem[] => [
    {label: tr('computers-section.sendATask'), icon: 'send', shortcut: '⌘↩', run: () => setSending(d.id)},
    {label: tr('computers-section.project'), icon: 'board', run: () => { setSelected(d.id); setInspector(true); }},
    renameItem(d.id, nameOf(d.id, d.name)),
    ...(groups.length ? ['sep' as const, ...groups.filter(g => !g.members.includes(d.id)).map(g => ({label: tr('computers-section.moveTo', { name: String(g.name) }), icon: 'folder' as const, run: () => void group({action: 'move', id: g.id, deviceId: d.id}).catch(() => setNotice(tr('computers-section.theGroupCouldNotBe')))})), ...(groupOf(d.id) ? [{label: tr('computers-section.removeFromGroup'), icon: 'close' as const, run: () => void group({action: 'move', id: null, deviceId: d.id}).catch(() => setNotice(tr('computers-section.theGroupCouldNotBe')))}] : [])] : []),
    {label: tr('computers-section.checkTheCode'), icon: 'shield', run: () => { setSelected(d.id); void call(client, '/api/computers/account/devices/check-code', {deviceId: d.id}).then(setChecking).catch(e => setNotice(computerAccountWords((e as Error).message))); }},
    'sep',
    {label: tr('computers-section.forgetThisComputer'), icon: 'trash', shortcut: '⌫', danger: true, run: () => { forgetComputerLater(client, {id: d.id, name: nameOf(d.id, d.name), publicKey: d.publicKey}); setSelected(self?.id ?? ''); }},
  ];
  const menuForPerson = (p: {linkId: string; person: {publicId: string; nickname: string | null}}): MenuItem[] => [
    {label: tr('computers-section.copyId'), icon: 'copy', run: () => void navigator.clipboard?.writeText(p.person.publicId).catch(() => {})},
    'sep',
    {label: tr('computers-section.removePerson'), icon: 'trash', danger: true, run: () => { void peopleCall(client, {action: 'remove', linkId: p.linkId, confirmed: true}).then(() => { setNotice(tr('computers-section.isRemoved', { personName: String(personName(p.person)) })); setSelected(self?.id ?? ''); void refreshPeople(); }).catch(e => setNotice(peopleWords((e as Error).message))); }},
  ];
  const menuForSelf = (): MenuItem[] => [renameItem(self?.id ?? '', nameOf(self?.id ?? '', self?.name ?? tr('computers-section.thisComputer'))), {label: tr('computers-section.settingsComputers'), icon: 'gear', run: onSettings}];
  // CP17 E: search (name or id, as you type) and an All / Online / Offline filter with counts.
  const isOn = (d: {state?: string}) => d.state === 'available' || d.state === 'busy';
  const q = query.trim().toLowerCase();
  const matches = (id: string, name: string) => !q || name.toLowerCase().includes(q) || id.toLowerCase().includes(q);
  const shown = listed.filter(d => matches(d.id, nameOf(d.id, d.name)) && (place === 'all' || (place === 'online') === isOn(d)));
  const shownPeople = folk.filter(p => (!q || personName(p.person).toLowerCase().includes(q) || p.person.publicId.toLowerCase().includes(q)) && (place === 'all' || (place === 'online') === personOnline(p)));
  // This computer is always one of them, and it is on: you are looking at it.
  const onCount = listed.filter(isOn).length + 1 + folk.filter(personOnline).length, offCount = listed.filter(d => !isOn(d)).length + folk.filter(p => !personOnline(p)).length;
  const selfShown = matches(own.id, own.name) && place !== 'offline';
  const ownWaiting = (self ? attempts.filter(a => a.targetDevice === self.id && WAITING.has(a.state)).length : 0) + incoming.length + personTasksWaiting;
  const placeButton = (d: (typeof listed)[number]) => <button key={d.id} type="button" className="nav-item dk-place" aria-current={selected === d.id ? 'page' : undefined} onClick={() => setSelected(d.id)} onContextMenu={e => { setSelected(d.id); menu.at(e, menuFor(d)); }}>
      <UiIcon name={iconOf(d.id, d.publicKey)} size={15}/><span className="dk-place-name">{nameOf(d.id, d.name)}</span>
      <span className={`computer-dot ${d.state === 'available' || d.state === 'busy' ? 'on' : shownState(d) === 'connecting' ? 'connecting' : 'off'}`} title={stateWords(d)} aria-label={stateWords(d)}/>
      {waitingFrom(d.id).length > 0 && <span className="dk-badge-pill" title={tr('computers-section.needsYou')}>{waitingFrom(d.id).length}</span>}
    </button>;
  const nav = <nav className="dk-sidebar computers-places" aria-label={tr('computers-section.myComputers')}>
    <div className="computers-search"><input ref={searchRef} type="search" aria-label={tr('computers-section.searchComputers')} placeholder={tr('computers-section.search')} title={peopleOn ? tr('computers-section.searchComputersAndPeopleF') : tr('computers-section.searchComputersF')} value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setQuery(''); }}/>{peopleOn && <button type="button" className="tool computers-add" title={tr('computers-section.addAPersonN')} aria-label={tr('computers-section.add')} onClick={() => setAddingPerson(true)}><UiIcon name="plus" size={13}/>{tr('computers-section.add')}</button>}</div>
    <div className="computers-filter" role="radiogroup" aria-label={tr('computers-section.show')}>
      {([['all', tr('computers-section.placeAll'), onCount + offCount], ['online', tr('computers-section.placeOnline'), onCount], ['offline', tr('computers-section.placeOffline'), offCount]] as const).map(([k, label, n]) => <button key={k} type="button" role="radio" aria-checked={place === k} onClick={() => setPlace(k)}>{label} <span>{n}</span></button>)}
    </div>
    <p className="section-label dk-label computers-label"><span>{tr('computers-section.myComputers')}</span></p>
    {selfShown && <button type="button" className="nav-item dk-place" aria-current={self ? isSelf ? 'page' : undefined : selectedPerson ? undefined : 'page'} title={stand === 'pending' ? tr('computers-section.waitingToBeAddedTo') : undefined} onClick={showOwn} onContextMenu={e => { showOwn(); if (self) menu.at(e, menuForSelf()); }}>
      <UiIcon name={own.icon} size={15}/><span className="dk-place-name">{own.name}</span>{(stand === 'pending' || own.name !== tr('computers-section.thisComputer')) && <span className="dk-count">{stand === 'pending' ? tr('computers-section.waiting') : tr('computers-section.thisOne')}</span>}
      {ownWaiting > 0 && <span className="dk-badge-pill" title={tr('computers-section.needsYou')}>{ownWaiting}</span>}
    </button>}
    {shown.filter(d => !groupOf(d.id)).map(d => placeButton(d))}
    {groups.map(g => { const inGroup = shown.filter(d => g.members.includes(d.id)); if (q && !inGroup.length) return null; return <div key={g.id} className="computers-group" role="group" aria-label={g.name}>
      {groupRenaming?.id === g.id ? <input className="computers-group-input" autoFocus aria-label={tr('computers-section.groupName')} maxLength={40} value={groupRenaming.name} onChange={e => setGroupRenaming({id: g.id, name: e.target.value})} onKeyDown={e => { if (e.key === 'Enter' && groupRenaming.name.trim()) { void group({action: 'rename', id: g.id, name: groupRenaming.name.trim()}).catch(() => setNotice(tr('computers-section.theGroupCouldNotBe2'))); setGroupRenaming(null); } else if (e.key === 'Escape') setGroupRenaming(null); }} onBlur={() => setGroupRenaming(null)}/>
      : <p className="section-label dk-label computers-label" onContextMenu={e => menu.at(e, [{label: tr('computers-section.renameGroup'), icon: 'pencil', run: () => setGroupRenaming({id: g.id, name: g.name})}, {label: tr('computers-section.deleteGroup'), icon: 'trash', danger: true, run: () => void group({action: 'delete', id: g.id}).catch(() => setNotice(tr('computers-section.theGroupCouldNotBe3')))}])}><span>{g.name}</span></p>}
      {inGroup.map(d => placeButton(d))}{!inGroup.length && <p className="fine-print computers-none">{trn('computers-section.emptyRightClickAComputer', { name: g.name })}</p>}
    </div>; })}
    {newGroup !== null ? <input className="computers-group-input" autoFocus aria-label={tr('computers-section.newGroupName')} placeholder={tr('computers-section.groupName')} maxLength={40} value={newGroup} onChange={e => setNewGroup(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && newGroup.trim()) { void group({action: 'create', name: newGroup.trim()}).catch(() => setNotice(tr('computers-section.theGroupCouldNotBe4'))); setNewGroup(null); } else if (e.key === 'Escape') setNewGroup(null); }} onBlur={() => setNewGroup(null)}/>
      : <button type="button" className="nav-item dk-place computers-new-group" onClick={() => setNewGroup('')}><UiIcon name="plus" size={14}/><span className="dk-place-name">{tr('computers-section.newGroup')}</span></button>}
    {peopleOn && <div className="computers-group" role="group" aria-label={tr('computers-section.people')}>
      <p className="section-label dk-label computers-label"><span>{tr('computers-section.people')}</span><button type="button" className="computers-label-add" title={tr('computers-section.addAPersonN')} aria-label={tr('computers-section.addAPerson')} onClick={() => setAddingPerson(true)}><UiIcon name="plus" size={12}/></button></p>
      {shownPeople.map(p => <button key={p.linkId} type="button" className="nav-item dk-place" aria-current={selected === 'person:' + p.linkId ? 'page' : undefined} onClick={() => setSelected('person:' + p.linkId)} onContextMenu={e => { setSelected('person:' + p.linkId); menu.at(e, menuForPerson(p)); }}>
        <Avatar person name={personName(p.person)} size={16}/><span className="dk-place-name">{personName(p.person)}</span>
        <span className={`computer-dot ${personOnline(p) ? 'on' : 'off'}`} title={personOnline(p) ? tr('computers-section.on') : tr('computers-section.off')} aria-label={personOnline(p) ? tr('computers-section.on') : tr('computers-section.off')}/>
      </button>)}
      {!q && <button type="button" className="nav-item dk-place computers-new-group" onClick={() => setAddingPerson(true)}><UiIcon name="user-plus" size={14}/><span className="dk-place-name">{tr('computers-section.add2')}</span></button>}
    </div>}
    {q && !shown.length && !selfShown && !shownPeople.length && <p className="fine-print computers-none">{peopleOn ? tr('computers-section.nothing') : tr('computers-section.noComputer')} {trn('computers-section.matches', { trim: query.trim() })}</p>}
    {!q && place !== 'all' && !shown.length && !selfShown && !shownPeople.length && <p className="fine-print computers-none">{place === 'offline' ? tr('computers-section.noComputerIsOffline') : tr('computers-section.noComputerIsOnline')}</p>}
    {olderCopies.length > 0 && <button type="button" className="nav-item dk-place computers-older" title={tr('computers-section.theSameComputersSignedIn')} onClick={() => { for (const d of olderCopies) forgetComputerLater(client, {id: d.id, name: nameOf(d.id, d.name), publicKey: d.publicKey}); }}>
      <UiIcon name="trash" size={14}/><span className="dk-place-name">{trn('computers-section.olderCopies', { length: olderCopies.length })}</span><span className="dk-count">{tr('computers-section.forget')}</span>
    </button>}
  </nav>;

  /** CP16: this computer sent the task (its chat lives on the other computer). */
  const sentHere = (a: ComputerAttempt) => !!self && a.sourceDevice === self.id && a.targetDevice !== self.id;
  const row = (a: ComputerAttempt, actions: ReactNode) => <div key={a.attemptId} className="computer-task" role="listitem">
    <UiIcon name={a.state === 'completed' ? 'check' : WAITING.has(a.state) ? 'inbox' : 'play'} size={15}/>
    <span className="computer-task-text"><b>{(a as {title?: string}).title || (sentHere(a) ? '' : a.detail?.split('\n')[0]?.slice(0, 120)) || tr('computers-section.task')}</b>
      {/* CP16 B: the computer that sent a task says where it went; the one that ran it says who sent it. */}
      <small>{a.state === 'completed' ? tr('computers-section.done') : a.state === 'waiting_approval' && sentHere(a) || a.state === 'running' && /^Waits for your OK/.test(a.detail ?? '') ? tr('computers-section.waitsForYourOkThere') : a.state === 'unknown' && sentHere(a) ? tr('computers-section.didNotFinishOn', { targetName: String(a.targetName) }) : a.statusLabel} · {sentHere(a) ? tr('computers-section.sentFromHereTo', { targetName: String(a.targetName) }) : tr('computers-section.fromName', { name: String(a.sourceName) })}</small>
      {a.state === 'blocked' && a.detail && <small className="cp-warn">{a.detail.split('\n')[0].slice(0, 200)}</small>}
      {sentHere(a) && a.state === 'completed' && a.detail && <TaskAnswer text={a.detail} where={a.targetName}/>}
      {sentHere(a) && a.state === 'unknown' && a.detail && !a.detail.startsWith('girru-device-sealed:') && <small className="cp-warn">{a.detail.split('\n')[0].slice(0, 200)}</small>}</span>
    <span className="computer-task-actions">{actions}</span>
  </div>;

  // What this computer needs from its account, said once under your ID (CP17 look, one row).
  // After an account recovery the owner chooses the workspace: it never starts by itself.
  const choose = account?.startProblem === 'account_workspace_choice_required';
  const states: Partial<Record<typeof stand, {icon: 'clock' | 'lock' | 'alert' | 'screen'; title: string; text: string}>> = {
    connecting: {icon: 'clock', title: tr('computers-section.connectingToYourAccount'), text: slow ? tr('computers-section.takesLonger') : tr('computers-section.thisTakesAFewSeconds')},
    starting: choose ? {icon: 'alert', title: tr('computers-section.chooseWorkspace'), text: tr('computers-section.chooseWorkspaceText')}
      // Started already, only the list is late: never say that it did not start.
      : account?.active ? {icon: 'clock', title: tr('computers-section.readingYourComputers'), text: slow ? tr('computers-section.takesLonger') : tr('computers-section.thisTakesAFewSeconds')}
      : slow || account?.startProblem ? {icon: 'alert', title: tr('computers-section.notReadyYet'), text: tr('computers-section.notReadyText')}
      : {icon: 'clock', title: tr('computers-section.gettingYourComputersReady'), text: tr('computers-section.thisTakesAFewSeconds')},
    unreachable: {icon: 'alert', title: tr('computers-section.couldNotConnect'), text: tr('computers-section.couldNotConnectText')},
    'signed-out': {icon: 'lock', title: tr('computers-section.youAreSignedOut'), text: tr('computers-section.signedOutText')},
    alone: {icon: 'screen', title: tr('computers-section.worksOnItsOwn'), text: tr('computers-section.linkIsOptional')},
  };
  const state = states[stand], canTry = !choose && (stand === 'unreachable' || slow || stand === 'starting' && !!account?.startProblem);

  let main: ReactNode;
  if (selectedPerson) main = <div className="computers-main">
      <header className="computers-head">
        <span className="computers-tile"><Avatar person name={personName(selectedPerson.person)} size={26}/></span>
        <span className="computers-title"><h2>{personName(selectedPerson.person)}</h2><small>{selectedPerson.person.publicId} · {personOnline(selectedPerson) ? tr('computers-section.on') : tr('computers-section.off')}</small></span>
        <button type="button" className="primary" onClick={() => setSendingPerson(true)}>{tr('computers-section.sendATask2')}</button>
        <button type="button" className="tool" title={tr('computers-section.more')} aria-label={tr('computers-section.more')} onClick={e => menu.at(e, menuForPerson(selectedPerson))}><UiIcon name="more" size={15}/></button>
      </header>
      {notice && <p role="status" className="fine-print">{notice}</p>}
      <PersonPage person={selectedPerson} tasks={ppl?.tasks ?? []} onOpenChat={onOpenChat}/>
      {sendingPerson && <SendToPersonSheet client={client} person={selectedPerson} onClose={() => setSendingPerson(false)} onSent={text => { setNotice(text); void refreshPeople(); }}/>}
    </div>;
  else if (stand === 'reading' || !view && !me) main = <div className="dk-empty"><p role="status">{tr('computers-section.readingYourComputers')}</p></div>;
  else if (stand !== 'ready' || !view) main = <div className="computers-main">
      <header className="computers-head">
        <span className="computers-tile"><UiIcon name={own.icon} size={22}/></span>
        <span className="computers-title"><h2>{own.name}</h2>{own.name !== tr('computers-section.thisComputer') && <small>{tr('computers-section.thisComputer')}</small>}</span>
      </header>
      {notice && <p role="status" className="fine-print">{notice}</p>}
      {me && <YouOnGirru client={client} me={me} kept={!peopleOn} onAdd={() => setAddingPerson(true)} onChanged={() => void refreshPeople()} onSettings={onSettings}/>}
      {peopleOn && <PeopleRequests client={client} incoming={incoming} onChanged={() => void refreshPeople()}/>}
      {peopleOn && <IncomingPersonTasks client={client} tasks={ppl!.tasks} onChanged={() => void refreshPeople()} onOpenChat={onOpenChat}/>}
      {stand === 'pending' || linking ? <>
        {stand !== 'pending' && <p><button type="button" className="link-button" onClick={() => setLinking(false)}>{tr('computers-section.notNow')}</button></p>}
        <AddThisComputer client={client} status={account} knownName={own.name === tr('computers-section.thisComputer') ? undefined : own.name}/>
      </> : state && <div className="computer-task computers-state" role="status">
        <UiIcon name={state.icon} size={18}/>
        <span className="computer-task-text"><b>{state.title}</b><small>{state.text}</small></span>
        <span className="computer-task-actions">
          {stand === 'signed-out' && <button type="button" className="primary" onClick={() => setLinking(true)}>{tr('computers-section.signInAgain')}</button>}
          {stand === 'alone' && <button type="button" onClick={() => setLinking(true)}>{tr('computers-section.linkThisComputer')}</button>}
          {canTry && <button type="button" onClick={tryAgain}>{tr('computers-section.tryAgain')}</button>}
          {/* Any other refusal: signing in again always helps, so it is always offered. */}
          {stand === 'unreachable' && <button type="button" onClick={() => setLinking(true)}>{tr('computers-section.signInAgain')}</button>}
          {/* Recovery lives there, for a computer the account no longer accepts. */}
          {(stand === 'signed-out' || stand === 'starting' && choose) && <button type="button" className={choose ? 'primary' : undefined} onClick={onAccount}>{tr('computers-section.settingsAccount')}</button>}
        </span>
      </div>}
    </div>;
  else {
    const name = isSelf ? nameOf(self?.id ?? '', self?.name ?? tr('computers-section.thisComputer')) : device ? nameOf(device.id, device.name) : tr('computers-section.computer');
    // CP12 A: one short line: on or off, and the project it works on.
    const project = (isSelf ? view.dispatchOptions : device?.dispatchOptions ?? [])[0]?.label;
    const onWord = isSelf ? tr('computers-section.on') : device ? (shownState(device) === 'connecting' ? tr('computers-section.connecting') : device.state === 'available' || device.state === 'busy' ? tr('computers-section.on') : device.state === 'paused' ? tr('computers-section.onNotTakingNewTasks') : tr('computers-section.off')) : '';
    const status = project ? tr('computers-section.statusWorksOn', { state: onWord, project: String(project) }) : tr('computers-section.statusNoProject', { state: onWord });
    main = <div className="computers-main">
      <header className="computers-head">
        <span className="computers-tile"><UiIcon name={isSelf ? iconOf(self?.id ?? '') : iconOf(device?.id ?? '', device?.publicKey)} size={22}/></span>
        <span className="computers-title"><h2>{name}</h2><small>{status}</small></span>
        {!isSelf && device && <ComputerTaskRequest key={sending} client={client} presetTarget={device.id} label={tr('computers-section.sendATask2')} openNow={sending === device.id || undefined} onClosed={() => setSending('')}/>}
        {(isSelf ? self : device) && <button type="button" className="tool" title={tr('computers-section.more')} aria-label={tr('computers-section.more')} onClick={e => menu.at(e, isSelf ? menuForSelf() : menuFor(device!))}><UiIcon name="more" size={15}/></button>}
        <button type="button" className="tool" title={inspector ? tr('computers-section.hideDetails') : tr('computers-section.showDetails')} aria-label={inspector ? tr('computers-section.hideDetails') : tr('computers-section.showDetails')} aria-pressed={inspector} onClick={() => setInspector(v => !v)}><UiIcon name="inspector" size={15}/></button>
      </header>
      {notice && <p role="status" className="fine-print">{notice}</p>}
      <ForgetNotice/>
      <ProjectCopyAsks client={client}/>
      {isSelf && me && <YouOnGirru client={client} me={me} kept={!peopleOn} passwordFirst={passwordStep(account) === 'enter' || passwordStep(account) === 'choose-elsewhere'} onAdd={() => setAddingPerson(true)} onChanged={() => void refreshPeople()} onSettings={onSettings}/>}
      {isSelf && <PasswordRow client={client} status={account}/>}
      {isSelf && newerElsewhere && <div className="computer-task computer-version" role="status"><UiIcon name="download" size={16}/><span className="computer-task-text"><b>{tr('computers-section.updateGirruOnThisComputer')}</b><small>{trn('computers-section.hasANewerGirruUntil', { label: newerElsewhere.label, appVersion: newerElsewhere.appVersion })}</small></span>{onUpdates && <span className="computer-task-actions"><button type="button" className="primary" onClick={onUpdates}>{tr('computers-section.update')}</button></span>}</div>}
      {!isSelf && device && older(device.publicKey) && <div className="computer-task computer-version" role="status"><UiIcon name="download" size={16}/><span className="computer-task-text"><b>{trn('computers-section.hasAnotherGirruVersion', { nameOf: nameOf(device.id, device.name) })}</b><small>{tr('computers-section.itCanStillBeSeen')}</small></span></div>}
      {!isSelf && checking && checking.deviceId === selected && <div className="computer-task" role="group"><TrustCompare client={client} item={checking}
        intro={<>{trn('computers-section.checkTheCodeIntro', { b: <b>{nameOf(checking.deviceId, checking.label)}</b> })}</>}
        onTrusted={() => setChecking(null)}
        extra={<><button type="button" className="danger-text" onClick={() => { forgetComputerLater(client, {id: checking.deviceId, name: nameOf(checking.deviceId, checking.label), publicKey: device?.publicKey}); setChecking(null); setSelected(self?.id ?? ''); }}>{tr('computers-section.removeItFromYourAccount')}</button><button type="button" onClick={() => setChecking(null)}>{tr('computers-section.close')}</button></>}/></div>}
      <section aria-label={tr('computers-section.needsYou')}><p className="section-label">{tr('computers-section.needsYou')}</p>{isSelf && <ComputerJoinRequests client={client} status={account}/>}{isSelf && ACCOUNT_MOVE && <ContinuityRequests client={client} status={account}/>}{isSelf && ACCOUNT_MOVE && <SameSetupArrived client={client} status={account}/>}{isSelf && <TrustRequests client={client} status={account}/>}{isSelf && <PeopleRequests client={client} incoming={incoming} onChanged={() => void refreshPeople()}/>}{isSelf && <IncomingPersonTasks client={client} tasks={ppl?.tasks ?? []} onChanged={() => void refreshPeople()} onOpenChat={onOpenChat}/>}{needs.length > 0 ? <div className="computer-list" role="list">
        {needs.map(a => (a.runWaiting ?? 0) > 0 && !WAITING.has(a.state) ? row(a, <><span className="fine-print">{tr('computers-section.aCommandWaitsForYour')}</span>{a.sessionId && <button type="button" onClick={() => onOpenChat(a.sessionId!)}>{tr('computers-section.openItsChat')}</button>}</>) : row(a, <>{a.state === 'blocked' ? null : a.approvalId ? <AllowTask client={client} approvalId={a.approvalId} sourceName={nameOf(a.sourceDevice, a.sourceName)} onDone={setNotice} onApprovals={onApprovals}/> : <button type="button" onClick={onApprovals}>{tr('computers-section.openApprovals')}</button>}{a.state === 'blocked' ? <><TryAgain client={client} taskId={a.taskId} onDone={setNotice}/><button type="button" className="danger-text" onClick={() => void cancel(a)}>{tr('computers-section.stop')}</button></> : <ComputerTaskTiming client={client} taskId={a.taskId} onPrepared={onApprovals}/>}</>))}
      </div> : !(isSelf && ((account?.pairing?.addedWithCode?.length ?? 0) > 0 || (account?.pairing?.requests?.length ?? 0) > 0 || incoming.length > 0 || personTasksWaiting > 0)) && <p className="fine-print">{tr('computers-section.nothingWaitsForYou')}</p>}</section>
      <section aria-label={tr('computers-section.workingOn')}><p className="section-label">{tr('computers-section.workingOn')}</p>
        {working.length ? <div className="computer-list" role="list">
          {working.map(a => row(a, <>{a.sessionId && !sentHere(a) && <button type="button" onClick={() => onOpenChat(a.sessionId!)}>{tr('computers-section.openItsChat')}</button>}{(WORKING.has(a.state) || sentAndWaits(a)) && a.state !== 'cancel_requested' && <button type="button" className="danger-text" onClick={() => void cancel(a)}>{tr('computers-section.stop')}</button>}</>))}
        </div> : <p className="fine-print">{tr('computers-section.nothingRightNow')}{!isSelf && device && device.state !== 'available' && device.state !== 'busy' ? tr('computers-section.tasksYouSendWaitOn') : ''}</p>}
      </section>
      {/* CP3b: only this computer in the account. */}
      {isSelf && !devices.length && <div className="computers-alone"><UiIcon name="screen" size={22}/><span><b>{tr('computers-section.yourAgentsCanAlsoWork')}</b><small>{tr('computers-section.installGirruOnYourOther')}</small></span></div>}
    </div>;
  }

  const inspectorPane = usable && inspector && (isSelf || device) ? <aside className="computers-inspector" aria-label={tr('computers-section.aboutThisComputer')}>
    {/* The computer's name already heads the page beside this panel; the panel names what it holds instead of repeating it. */}
    <b>{tr('computers-section.aboutThisComputer')}</b>
    <span className="computers-field"><small>{tr('computers-section.project2')}</small>{((isSelf ? view?.dispatchOptions : device?.dispatchOptions) ?? []).map(o => <span key={o.id}><UiIcon name="folder" size={14}/>{o.label}</span>)}{!((isSelf ? view?.dispatchOptions : device?.dispatchOptions) ?? []).length && <span>{isSelf ? tr('computers-section.noneYet') : tr('computers-section.noneYetChooseItsFolder')}</span>}
      {isSelf && <button type="button" className="cp-link" onClick={() => setWorksOn(true)}>{(view?.dispatchOptions ?? []).length ? tr('computers-section.change') : tr('computers-section.chooseAFolder')}</button>}</span>
    {isSelf && <TakesNewTasks client={client}/>}
  </aside> : null;

  return <section className="computers" data-inspector={inspectorPane ? 'open' : 'closed'} data-inline-sidebar={!sidebarSlot || undefined} aria-label={tr('computers-section.computers')}>
    {sidebarSlot ? (active ? createPortal(nav, sidebarSlot) : null) : nav}
    {main}
    {inspectorPane}
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
    {worksOn && <ComputerWorksOn client={client} currentName={view?.dispatchOptions?.[0]?.label} onClose={() => setWorksOn(false)}/>}
    {addingPerson && <AddPersonSheet client={client} outgoing={ppl?.outgoing ?? []} onClose={() => setAddingPerson(false)} onChanged={() => void refreshPeople()}/>}
    {renaming && <RenameComputerSheet target={renaming} onSave={save} onClose={() => setRenaming(null)}/>}
  </section>;
}

/** CP13: a task that could not start tries again after the owner fixed the reason shown above it. */
function TryAgain({client, taskId, onDone}: {client: SessionClient; taskId: string; onDone: (text: string) => void}) {
  const [busy, setBusy] = useState(false);
  return <button type="button" disabled={busy} onClick={() => { setBusy(true); void client.request({method: 'POST', path: `/api/computers/tasks/${taskId}/timing`, body: {timing: {mode: 'immediate'}}}).then(r => onDone(r.status === 200 ? tr('computers-section.tryingAgain') : tr('computers-section.stillCannotStart'))).catch(() => onDone(tr('computers-section.stillCannotStart'))).finally(() => setBusy(false)); }}>{tr('computers-section.tryAgain')}</button>;
}

/** CP16 B: the answer of a task this computer sent, on its row (the chat stays on the computer that ran it). */
function TaskAnswer({text, where}: {text: string; where: string}) {
  const [copied, setCopied] = useState(false);
  const copy = () => { void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); };
  return <span className="computer-task-answer">
    <pre dir="auto">{text}</pre>
    <span className="computer-task-answer-foot"><button type="button" onClick={copy}>{copied ? tr('computers-section.copied') : tr('computers-section.copyAnswer')}</button><small>{trn('computers-section.theChatStaysOn', { where: where })}</small></span>
  </span>;
}

/** CP16 A: on each of your computers, the others it does not trust yet: compare the code shown on both, then Same code (or remove a computer that is not yours). */
function TrustRequests({client, status}: {client: SessionClient; status: Status | null | undefined}) {
  const [removing, setRemoving] = useState(''), [notice, setNotice] = useState('');
  const items = status?.trust ?? [];
  if (!items.length) return notice ? <p role="status" className="fine-print">{notice}</p> : null;
  const remove = async (deviceId: string) => { try { await call(client, '/api/computers/account/devices/revoke', {deviceId, confirmed: true}); setNotice(tr('computers-section.removedFromYourAccount')); } catch (e) { setNotice(computerAccountWords((e as Error).message)); } finally { setRemoving(''); } };
  return <div className="computer-list" role="list" aria-label={tr('computers-section.computersToTrust')}>
    {items.map(t => <div key={t.deviceId} className="computer-task" role="listitem"><TrustCompare client={client} item={t}
      intro={<>{trn('computers-section.isInYourAccountIs', { b: <b>{t.label}</b>, label: t.label })}</>}
      extra={removing === t.deviceId ? <button type="button" className="danger-text" onClick={() => void remove(t.deviceId)}>{tr('computers-section.removeItFromYourAccount')}</button> : <button type="button" onClick={() => setRemoving(t.deviceId)}>{tr('computers-section.notMine')}</button>}/></div>)}
    {notice && <p role="status" className="fine-print">{notice}</p>}
  </div>;
}
