import {useCallback, useEffect, useRef, useState} from 'react';
import type {SessionClient} from './session';
import {call, computerAccountWords} from './ComputerJoin';
import {QrImage} from './PhonePairing';
import {Avatar, Sheet} from './desktop-ui';
import {UiIcon} from './ui-icons';
import {TaskApproval} from './PersonTaskApproval';
import { tr, trn } from './i18n';

/**
 * Friends (CP17, shown in Orbit): your fixed Girru ID and nickname, adding a friend by either one with a code
 * that changes every 90 seconds, their request, and the tasks you send each other.
 * A friend only exchanges messages and tasks with you; nothing else is shared.
 */
export interface Person {publicId: string; nickname: string | null}
/** Your own: whether this computer may exchange tasks with people, and whether the account has two-step sign-in. */
export interface Me extends Person {confirmed?: boolean; twoFactor?: boolean}
/** Only what delivery needs; a person's computers are never shown (names, count or system). */
export interface PersonComputer {publicKey: string; presence: 'online' | 'unknown'; viaGoogle?: boolean; /** Their main computer: messages and tasks go there. */ main?: boolean}
export interface LinkedPerson {linkId: string; person: Person; linkedAt: number; computers: PersonComputer[]}
export interface PeopleRequest {linkId: string; person: Person; expiresAt: number; code: string; codeExpiresAt: number}
export interface PersonTask {id: string; direction: 'out' | 'in'; linkId: string; person: {publicId: string; name: string}; text: string; state: 'waiting' | 'running' | 'review' | 'done' | 'declined' | 'failed'; answer: string; sessionId: string | null; createdAt: number}
export interface PeopleState {me: Me | null; people: LinkedPerson[]; blocked: {linkId: string; person: Person}[]; incoming: PeopleRequest[]; outgoing: PeopleRequest[]; tasks: PersonTask[]}

const PATH = '/api/computers/account/people';
export const people = (client: SessionClient, body: Record<string, unknown>) => call(client, PATH, body);
export const personName = (p: Person) => p.nickname ?? p.publicId;
export const personOnline = (p: LinkedPerson) => p.computers.some(c => c.presence === 'online' && !c.viaGoogle);

/** A name inside a sentence: a Latin name never turns the Arabic words or marks around it. */
const named = (name: string) => <bdi>{name}</bdi>;

export function peopleWords(code: string) {
  const words: Record<string, () => string> = {
    account_people_nickname_invalid: () => tr('computer-people.nicknameInvalid'),
    account_people_nickname_taken: () => tr('computer-people.nicknameTaken'),
    account_people_wait: () => tr('computer-people.tooManyTries'),
    account_people_unavailable: () => tr('computer-people.nobodyCanBeAdded'),
    account_people_linked: () => tr('computer-people.alreadyWorkWithPerson'),
    account_people_request_waiting: () => tr('computer-people.personAlreadyAsked'),
    account_people_code_changed: () => tr('computer-people.codeChanged'),
    account_people_capacity: () => tr('computer-people.tooManyOpenRequests'),
    account_sign_in_required: () => tr('computer-people.signInFirst'),
    account_people_offline: () => tr('computer-people.noComputerOn'),
    account_people_task_text: () => tr('computer-people.taskLength'),
    account_friends_text: () => tr('orbit.messageLength'),
    account_friends_waiting_full: () => tr('orbit.tooManyWaiting'),
    account_friends_not_main: () => tr('orbit.notMain'),
    account_friends_key_missing: () => tr('orbit.keyMissing'),
    account_people_task_start: () => tr('computer-people.taskCouldNotStart'),
    account_people_project_required: () => tr('inbox-tasks.chooseProjectFirst'),
    account_people_project_missing: () => tr('inbox-tasks.projectMissing'),
    account_people_link_changed: () => tr('inbox-tasks.linkChanged'),
  };
  return Object.hasOwn(words, code) ? words[code]() : tr('computer-people.thatDidNotWork');
}

/** Reads your ID, people and requests every few seconds while Orbit is shown. */
export function usePeople(client: SessionClient, active: boolean, ready: boolean, accountId?: string) {
  const [state, setState] = useState<PeopleState | null>(null);
  const refresh = useCallback(async () => {
    // Each part on its own: one that fails keeps what was shown and never hides your ID.
    const read = (action: string) => people(client, {action}).catch(() => null), asked = scope.current;
    const [me, list, requests, tasks] = await Promise.all([read('me'), read('list'), read('requests'), read('tasks')]);
    if (asked !== scope.current) return;
    setState(old => !me && !list && !requests && !tasks ? old : {me: me ?? old?.me ?? null, people: list ? list.people ?? [] : old?.people ?? [], blocked: list ? list.blocked ?? [] : old?.blocked ?? [], incoming: requests ? requests.incoming ?? [] : old?.incoming ?? [], outgoing: requests ? requests.outgoing ?? [] : old?.outgoing ?? [], tasks: tasks ? tasks.tasks ?? [] : old?.tasks ?? []});
  }, [client]);
  // Another account: never show the people of the one before.
  const scope = useRef({client, accountId});
  if (scope.current.client !== client || accountId && scope.current.accountId !== accountId) { const other = scope.current.client !== client || !!scope.current.accountId; scope.current = {client, accountId}; if (other && state) setState(null); }
  useEffect(() => {
    if (!active || !ready) return;
    void refresh();
    const timer = setInterval(() => void refresh(), 5000);
    return () => clearInterval(timer);
  }, [active, ready, refresh]);
  return {state, refresh};
}

/** Board A: on your own computer's page only. Signed out or offline (`kept`) it still shows your ID to copy; changing and adding need the account. */
const NICKNAME = /^[a-z0-9][a-z0-9.-]{1,22}[a-z0-9]$/;
export type NicknameState = 'same' | 'invalid' | 'checking' | 'free' | 'taken' | 'unknown';
/** The same rule as the account service: 3–24 letters, numbers, dots or dashes, never shaped like an ID. */
export const nicknameOk = (name: string) => NICKNAME.test(name) && !name.startsWith('gr-') && !/[.-]{2}/.test(name);
/** While typing: is this nickname free? Saving still decides, the account service keeps each name once. */
function useNicknameState(client: SessionClient, name: string | null, mine: string | null): NicknameState {
  const [state, setState] = useState<NicknameState>('same'), known = useRef(new Map<string, NicknameState>());
  const text = name?.trim() ?? '';
  useEffect(() => {
    if (!text || text === mine) { setState('same'); return; }
    if (!nicknameOk(text)) { setState('invalid'); return; }
    const before = known.current.get(text); if (before) { setState(before); return; }
    setState('checking'); let live = true;
    const t = setTimeout(() => { void people(client, {action: 'find', query: text}).then(r => { const s: NicknameState = r.found ? 'taken' : 'free'; known.current.set(text, s); if (live) setState(s); }).catch(() => { if (live) setState('unknown'); }); }, 500);
    return () => { live = false; clearTimeout(t); };
  }, [client, text, mine]);
  return state;
}

export function YouOnGirru({client, me, kept, passwordFirst, onAdd, onChanged, onSettings}: {client: SessionClient; me: Me; kept?: boolean; /** The Girru password row below already says how to confirm this computer. */ passwordFirst?: boolean; onAdd: () => void; onChanged: () => void; onSettings?: () => void}) {
  const [editing, setEditing] = useState<string | null>(null), [notice, setNotice] = useState(''), [copied, setCopied] = useState(false);
  const typed = useNicknameState(client, editing, me.nickname);
  const save = async () => {
    if (typed === 'taken' || typed === 'invalid') return;
    try { await people(client, {action: 'nickname', nickname: editing?.trim() ? editing.trim() : null}); setEditing(null); setNotice(''); onChanged(); }
    catch (e) { setNotice(peopleWords((e as Error).message)); }
  };
  const copy = () => { void navigator.clipboard?.writeText(me.publicId).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); };
  return <section className="people-you" aria-label={tr('computer-people.youOnGirru')}>
    <span className="people-you-head"><b>{tr('computer-people.youOnGirru')}</b>{!kept && <button type="button" onClick={onAdd} title={tr('computer-people.addAPersonN')}><UiIcon name="user-plus" size={14}/>{tr('computer-people.add')}</button>}</span>
    <span className="people-you-row"><small>{tr('computer-people.nickname')}</small>
      {editing === null || kept ? <><span className="people-id">{me.nickname ?? tr('computer-people.noneYet')}</span>{!kept && <button type="button" onClick={() => setEditing(me.nickname ?? '')}>{me.nickname ? tr('computer-people.change') : tr('computer-people.choose')}</button>}</>
        : <><input autoFocus aria-label={tr('computer-people.nickname')} maxLength={24} value={editing} placeholder={tr('computer-people.lettersAndNumbers')} onChange={e => setEditing(e.target.value.toLowerCase())} onKeyDown={e => { if (e.key === 'Enter') void save(); else if (e.key === 'Escape') setEditing(null); }}/><button type="button" className="primary" disabled={typed === 'taken' || typed === 'invalid'} onClick={() => void save()}>{tr('computer-people.save')}</button></>}
    </span>
    {editing !== null && !kept && typed !== 'same' && typed !== 'unknown' && <span className="people-you-row"><small/><span role="status" className="fine-print people-nickname-state"><UiIcon name={typed === 'free' ? 'check' : typed === 'checking' ? 'clock' : 'alert'} size={13}/> {typed === 'free' ? tr('computer-people.nicknameFree') : typed === 'checking' ? tr('computer-people.nicknameChecking') : typed === 'taken' ? tr('computer-people.nicknameTaken') : tr('computer-people.nicknameInvalid')}</span></span>}
    <span className="people-you-row"><small>{tr('computer-people.yourId')}</small><span className="people-id">{me.publicId}</span><button type="button" onClick={copy} title={tr('computer-people.copyYourId')}><UiIcon name="copy" size={13}/>{copied ? tr('computer-people.copied') : tr('computer-people.copy')}</button></span>
    <small className="fine-print">{tr('computer-people.giveEitherOneToA')}</small>
    {!kept && !passwordFirst && me.confirmed === false && <ConfirmThisComputer client={client} twoFactor={!!me.twoFactor} onDone={onChanged} onSettings={onSettings}/>}
    {notice && <p role="status" className="fine-print">{notice}</p>}
  </section>;
}

/** Board B: add someone by nickname or ID, then both compare the code. */
export function AddPersonSheet({client, outgoing, onClose, onChanged}: {client: SessionClient; outgoing: PeopleRequest[]; onClose: () => void; onChanged: () => void}) {
  const [query, setQuery] = useState(''), [found, setFound] = useState<{person: Person; linked: boolean; waiting: boolean} | null>(null);
  const [notice, setNotice] = useState(''), [sentId, setSentId] = useState(''), [busy, setBusy] = useState(false);
  const sent = outgoing.find(r => r.linkId === sentId);
  // Answered only once the request was on the list and left it, not while the list is still being read.
  const listed = useRef(''); if (sent) listed.current = sentId;
  const answered = !!sentId && !sent && listed.current === sentId;
  const find = async () => {
    if (!query.trim()) return;
    setBusy(true); setNotice(''); setFound(null);
    try { const r = await people(client, {action: 'find', query: query.trim()}); if (r.found) setFound(r); else setNotice(tr('computer-people.nobodyWithThatNicknameOr')); }
    catch (e) { setNotice(peopleWords((e as Error).message)); } finally { setBusy(false); }
  };
  const ask = async () => {
    if (!found) return;
    setBusy(true); setNotice('');
    try { const r = await people(client, {action: 'request', publicId: found.person.publicId}); setSentId(r.linkId); onChanged(); }
    catch (e) { setNotice(peopleWords((e as Error).message)); } finally { setBusy(false); }
  };
  return <Sheet title={tr('computer-people.addAPerson')} onClose={onClose} actions={<button type="button" onClick={onClose}>{sentId ? tr('computer-people.done') : tr('computer-people.cancel')}</button>}>
    {!sentId && <span className="people-find"><input autoFocus aria-label={tr('computer-people.nicknameOrId')} placeholder={tr('computer-people.nicknameOrIdGr')} maxLength={40} value={query} onChange={e => { setQuery(e.target.value); setFound(null); }} onKeyDown={e => { if (e.key === 'Enter') void find(); }}/><button type="button" className={found ? undefined : 'primary'} disabled={busy || !query.trim()} onClick={() => void find()}>{tr('computer-people.find')}</button></span>}
    {found && <span className="people-person"><Avatar person name={personName(found.person)} size={28}/><span><b>{personName(found.person)}</b><small>{found.person.publicId}</small></span>
      {found.linked ? <span className="people-pill">{tr('computer-people.alreadyAdded')}</span> : answered ? null : sentId ? <span className="people-pill warn">{trn('computer-people.waitingFor', { personName: named(personName(found.person)) })}</span> : <button type="button" className="primary" disabled={busy} onClick={() => void ask()}>{tr('computer-people.add')}</button>}
    </span>}
    {sent && found && <><div className="people-code" dir="ltr" aria-label={tr('computer-people.code')}>{sent.code.slice(0, 4)} {sent.code.slice(4)}</div>
      <p className="fine-print">{trn('computer-people.readThisCodeToCall', { personName: named(personName(found.person)) })}</p></>}
    {answered && <p role="status" className="fine-print">{tr('computer-people.done2')} {found ? personName(found.person) : tr('computer-people.thePerson')} {tr('computer-people.answeredLookUnderPeople')}</p>}
    {!found && !sentId && <p className="fine-print">{tr('computer-people.typeThePersonSNickname')}</p>}
    {notice && <p role="status" className="fine-print">{notice}</p>}
  </Sheet>;
}

/** Board C: the other person's request, in Needs you on your own computer. */
export function PeopleRequests({client, incoming, onChanged}: {client: SessionClient; incoming: PeopleRequest[]; onChanged: () => void}) {
  const [notice, setNotice] = useState('');
  if (!incoming.length) return notice ? <p role="status" className="fine-print">{notice}</p> : null;
  const act = async (body: Record<string, unknown>, done: string) => {
    try { await people(client, body); setNotice(done); onChanged(); } catch (e) { setNotice(peopleWords((e as Error).message)); }
  };
  return <div className="computer-list" role="list" aria-label={tr('computer-people.peopleWhoWantToWork')}>
    {incoming.map(r => <div key={r.linkId} className="computer-task people-request" role="listitem">
      <Avatar person name={personName(r.person)} size={28}/>
      <span className="computer-task-text"><b>{trn('computer-people.wantsToWorkWithYou', { personName: named(personName(r.person)) })}</b><small>{trn('computer-people.onlyTasksAreShared', { publicId: r.person.publicId })}</small>
        <span className="people-code" dir="ltr" aria-label={tr('computer-people.code')}>{r.code.slice(0, 4)} {r.code.slice(4)}</span>
        <small>{trn('computer-people.isItTheSameCode', { personName: named(personName(r.person)) })}</small></span>
      <span className="computer-task-actions">
        <button type="button" className="primary" onClick={() => void act({action: 'accept', linkId: r.linkId, code: r.code, confirmed: true}, tr('computer-people.isAdded', { personName: personName(r.person) }))}>{tr('computer-people.sameCodeAdd')}</button>
        <button type="button" onClick={() => void act({action: 'decline', linkId: r.linkId, block: false}, tr('computer-people.notAdded'))}>{tr('computer-people.notNow')}</button>
        <button type="button" className="danger-text" onClick={() => void act({action: 'decline', linkId: r.linkId, block: true}, tr('computer-people.canNoLongerFindYou', { personName: personName(r.person) }))}>{tr('computer-people.block')}</button>
      </span>
    </div>)}
    {notice && <p role="status" className="fine-print">{notice}</p>}
  </div>;
}

const taskWords = (t: PersonTask, name: string) => t.direction === 'out'
  ? {waiting: tr('computer-people.waitsForTheirOk', { name }), running: tr('computer-people.runningOnTheirComputer', { name }), review: tr('computer-people.runningOnTheirComputer', { name }), done: tr('computer-people.taskDone'), declined: tr('computer-people.theySaidNo', { name }), failed: tr('computer-people.didNotFinish')}[t.state]
  : {waiting: tr('computer-people.waitsForYourOk'), running: tr('computer-people.runningHere'), review: tr('computer-people.answerReady'), done: tr('computer-people.doneAnswerSent'), declined: tr('computer-people.youSaidNo'), failed: tr('computer-people.didNotFinishTheyWereTold')}[t.state];

/** One task with a friend, in their chat. */
export function PersonTaskRow({task, name, onOpenChat}: {task: PersonTask; name: string; onOpenChat?: (id: string) => void}) {
  return <div className="computer-task" role="listitem">
    <UiIcon name={task.state === 'done' ? 'check' : task.direction === 'in' ? 'inbox' : 'send'} size={15}/>
    <span className="computer-task-text"><b>{task.text.split('\n')[0].slice(0, 120)}</b><small>{taskWords(task, name)} · {task.direction === 'out' ? tr('computer-people.sentTo', { name: String(name) }) : tr('computer-people.fromName', { name: String(name) })}</small>
      {task.direction === 'out' && task.answer && <span className="computer-task-answer"><pre dir="auto">{task.answer}</pre></span>}</span>
    <span className="computer-task-actions">{task.direction === 'in' && task.sessionId && onOpenChat && <button type="button" onClick={() => onOpenChat(task.sessionId!)}>{tr('computer-people.openItsChat')}</button>}</span>
  </div>;
}

/** CP17 D: send a task to a person; it goes to one of their computers that is on and waits for their OK. */
export function SendToPersonSheet({client, person, onClose, onSent}: {client: SessionClient; person: LinkedPerson; onClose: () => void; onSent: (text: string) => void}) {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  const name = personName(person.person), on = person.computers.some(c => c.presence === 'online' && !c.viaGoogle);
  const send = async () => {
    setBusy(true); setNotice('');
    try { const r = await people(client, {action: 'send', linkId: person.linkId, text: text.trim()}); onSent(tr('orbit.taskSent', {name})); onClose(); }
    catch (e) { setNotice(peopleWords((e as Error).message)); } finally { setBusy(false); }
  };
  return <Sheet title={tr('computer-people.sendATaskTo', { name: String(name) })} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('computer-people.cancel')}</button><button type="button" className="primary" disabled={busy || !text.trim() || text.length > 4000} onClick={() => void send()}>{tr('computer-people.send')}</button></>}>
    <label className="phone-field"><span>{tr('computer-people.theTask')}</span><textarea autoFocus rows={6} maxLength={4000} value={text} onChange={e => setText(e.target.value)} placeholder={tr('computer-people.whatShouldTheyDoAnd')} onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && text.trim()) void send(); }}/></label>
    <p className="fine-print">{trn('computer-people.runsOn', { name: named(name) })}{on ? '' : tr('computer-people.notOnRightNow')}{tr('computer-people.itWaitsForTheirOk')}</p>
    {notice && <p role="status" className="fine-print">{notice}</p>}
  </Sheet>;
}

/** CP17 D: on your own computer, tasks people sent you wait here. Allow opens the choice of project and permission; nothing starts before it. */
export function IncomingPersonTasks({client, tasks, onChanged, onOpenChat}: {client: SessionClient; tasks: PersonTask[]; onChanged: () => void; onOpenChat?: (id: string) => void}) {
  const [notice, setNotice] = useState(''), [busy, setBusy] = useState(''), [open, setOpen] = useState('');
  const waiting = tasks.filter(t => t.direction === 'in' && t.state === 'waiting'), review = tasks.filter(t => t.direction === 'in' && t.state === 'review');
  if (!waiting.length && !review.length) return notice ? <p role="status" className="fine-print">{notice}</p> : null;
  const decline = async (t: PersonTask) => {
    setBusy(t.id);
    try { await people(client, {action: 'decline-task', taskId: t.id}); setNotice(tr('computer-people.isToldYouSaidNo', { name: String(t.person.name) })); onChanged(); }
    catch (e) { setNotice(peopleWords((e as Error).message)); } finally { setBusy(''); }
  };
  const decided = (text: string, sessionId?: string) => { setOpen(''); setNotice(text); onChanged(); if (sessionId) onOpenChat?.(sessionId); };
  return <div className="computer-list" role="list" aria-label={tr('computer-people.tasksFromPeople')}>
    {review.map(t => <AnswerReview key={t.id} client={client} task={t} onChanged={onChanged} onOpenChat={onOpenChat} onNotice={setNotice}/>)}
    {waiting.map(t => open === t.id ? <div key={t.id} role="listitem"><TaskApproval client={client} task={t} onBack={() => setOpen('')} onDone={decided}/></div> : <div key={t.id} className="computer-task people-request" role="listitem">
      <Avatar person name={t.person.name} size={28}/>
      <span className="computer-task-text"><b>{tr('orbit.asks', {name: t.person.name, task: t.text.split('\n')[0].slice(0, 120)})}</b>
        {t.text.length > 120 || t.text.includes('\n') ? <span className="computer-task-answer"><pre dir="auto">{t.text}</pre></span> : null}
        <small>{tr('computer-people.runsHereInANew')}</small></span>
      <span className="computer-task-actions"><button type="button" className="primary" disabled={busy === t.id} onClick={() => { setNotice(''); setOpen(t.id); }}>{tr('computer-people.allow')}</button><button type="button" disabled={busy === t.id} onClick={() => void decline(t)}>{tr('computer-people.decline')}</button></span>
    </div>)}
    {notice && <p role="status" className="fine-print">{notice}</p>}
  </div>;
}

/** The answer never leaves by itself: the owner reads the draft, may edit it, then sends it. */
function AnswerReview({client, task, onChanged, onOpenChat, onNotice}: {client: SessionClient; task: PersonTask; onChanged: () => void; onOpenChat?: (id: string) => void; onNotice: (t: string) => void}) {
  const [text, setText] = useState(task.answer), [busy, setBusy] = useState(false);
  const act = async (send: boolean) => {
    setBusy(true);
    try { await people(client, send ? {action: 'send-answer', taskId: task.id, text: text.trim(), confirmed: true} : {action: 'drop-answer', taskId: task.id}); onNotice(tr(send ? 'orbit.answerSent' : 'orbit.toldNotFinished', {name: task.person.name})); onChanged(); }
    catch (e) { onNotice(peopleWords((e as Error).message)); } finally { setBusy(false); }
  };
  return <div className="computer-task people-request" role="listitem">
    <Avatar person name={task.person.name} size={28}/>
    <span className="computer-task-text"><b>{trn('computer-people.answerFor', { name: named(task.person.name), slice: task.text.split('\n')[0].slice(0, 80) })}</b>
      <textarea aria-label={tr('computer-people.answer')} className="people-answer" rows={5} maxLength={8000} value={text} onChange={e => setText(e.target.value)} placeholder={tr('computer-people.writeWhatTheyShouldGet')}/>
      <small>{trn('computer-people.onlyThisTextGoesTo', { name: named(task.person.name) })}</small></span>
    <span className="computer-task-actions"><button type="button" className="primary" disabled={busy || !text.trim()} onClick={() => void act(true)}>{tr('computer-people.sendAnswer')}</button>{task.sessionId && onOpenChat && <button type="button" onClick={() => onOpenChat(task.sessionId!)}>{tr('computer-people.openItsChat')}</button>}<button type="button" disabled={busy} onClick={() => void act(false)}>{tr('computer-people.donTSend')}</button></span>
  </div>;
}

/** CP17: a computer added by Google sign-in alone exchanges tasks with people only after the owner confirms it with the
 *  account's two-step code (your other computers you trusted are then confirmed by themselves). */
function ConfirmThisComputer({client, twoFactor, onDone, onSettings}: {client: SessionClient; twoFactor: boolean; onDone: () => void; onSettings?: () => void}) {
  const [open, setOpen] = useState(false), [code, setCode] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState<{secret: string; uri: string} | null>(null);
  /* Two-step sign-in is turned on right here; the code that turns it on also confirms this computer. */
  const startSetup = async () => { setNotice(''); try { setSetup(await call(client, '/api/computers/account/twofactor', {action: 'setup'})); } catch (e) { setNotice(computerAccountWords((e as Error).message)); } };
  const enable = async () => { setBusy(true); setNotice(''); try { await call(client, '/api/computers/account/twofactor', {action: 'enable', code}); setSetup(null); setCode(''); onDone(); } catch (e) { setNotice(computerAccountWords((e as Error).message)); } finally { setBusy(false); } };
  const confirm = async () => {
    setBusy(true); setNotice('');
    try { await call(client, '/api/computers/account/twofactor', {action: 'confirm', code: code.trim(), confirmed: true}); setCode(''); setOpen(false); onDone(); }
    catch (e) { const c = (e as Error).message; setNotice(c === 'account_twofactor_code_wrong' ? tr('computer-people.thatCodeWasNotRight') : c === 'account_twofactor_wait' ? tr('computer-people.tooManyWrongCodesWait') : tr('computer-people.thatDidNotWorkTry')); }
    finally { setBusy(false); }
  };
  return <div className="people-confirm" role="group" aria-label={tr('computer-people.confirmThisComputer')}>
    <UiIcon name="shield" size={13}/>
    <span className="people-confirm-text" title={tr('computer-people.itWasAddedByGoogle')}>{tr('computer-people.notConfirmedForPeopleYet')}</span>
    {open && twoFactor
      ? <><input aria-label={tr('computer-people.twoStepCode')} inputMode="numeric" maxLength={6} placeholder={tr('computer-people.code')} autoFocus value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} onKeyDown={e => { if (e.key === 'Enter' && code.length === 6) void confirm(); else if (e.key === 'Escape') setOpen(false); }}/><button type="button" className="primary" disabled={busy || code.length !== 6} onClick={() => void confirm()}>{tr('computer-people.confirm')}</button></>
      : <button type="button" className="cp-link" title={twoFactor ? tr('computer-people.typeYourTwoStepCode') : tr('computer-people.turnOnTwoStepSign')} onClick={() => twoFactor ? setOpen(true) : void startSetup()}>{twoFactor ? tr('computer-people.confirm2') : tr('computer-people.turnOnTwoStepSign2')}</button>}
    {notice && !setup && <small role="status">{notice}</small>}
    {setup && <Sheet title={tr('computer-people.turnOnTwoStepSign3')} onClose={() => { setSetup(null); setCode(''); }} actions={<><button type="button" onClick={() => { setSetup(null); setCode(''); }}>{tr('computer-people.cancel')}</button><button type="button" className="primary" disabled={busy || code.length !== 6} onClick={() => void enable()}>{tr('computer-people.turnOn')}</button></>}>
      <p>{tr('computer-people.scanThisWithYourAuthenticator')}</p>
      <QrImage text={setup.uri}/>
      <p className="fine-print">{trn('computer-people.canTScanTypeThis', { secret: setup.secret })}</p>
      <label className="phone-field"><span>{tr('computer-people.code')}</span><input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} onKeyDown={e => { if (e.key === 'Enter' && code.length === 6) void enable(); }}/></label>
      {notice && <p role="status">{notice}</p>}
    </Sheet>}
  </div>;
}
