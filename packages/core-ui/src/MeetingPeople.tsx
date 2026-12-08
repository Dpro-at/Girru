/**
 * MEETING-JOIN-01/02 — the meeting's side panel, titled "In the meeting".
 * It shows only who is in the meeting (right-click: answer my next message / remove).
 * Inviting is on demand: the "Invite…" button opens a small picker (Everyone or
 * Departments, optionally only department heads). Single agents are invited from
 * the chat by name; the main agent does that with its meeting_attendance tool.
 * Every change is instant with Undo (the backend returns who was present before).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { displayName, type SessionClient } from './session';
import type { MeetingAgent, MeetingRecord, MeetingSelection } from './meetings-contract.js';
import { Avatar, ContextMenu, useMenu } from './desktop-ui';
import { UiIcon } from './ui-icons';
import { meetingRequest } from './Meetings';
import { DepartmentBadge } from './DepartmentBadge';
import { tr, trn } from './i18n';

type Department = { name: string; total: number; heads: number };
export type InviteScope = 'all' | 'departments';
export type AttendanceResult = { meeting: MeetingRecord; joined: number; left: number; present: number; previous: string[]; joinedIds: string[]; leftIds: string[] };

export const departmentLabel = (value: string) => value.replace(/(^|[ _-])([a-z])/g, (_all, space: string, letter: string) => (space ? ' ' : '') + letter.toUpperCase());
const isHead = (a: MeetingAgent) => a.role === 'manager' || a.role === 'main';

/** Puts back exactly who was present before a change (the main agent always stays). */
export async function undoAttendance(client: SessionClient, meeting: MeetingRecord, previous: readonly string[]): Promise<AttendanceResult> {
  return meetingRequest(client, 'POST', `/api/meetings/${meeting.id}/attendance`, { requestId: crypto.randomUUID(), expectedVersion: meeting.version, mode: 'replace', selection: { mode: 'agents', departments: [], agentIds: [...previous].sort(), headsOnly: false } });
}

/** What the Invite button will send, or null while nothing is chosen. */
export function inviteSelection(scope: InviteScope, chosen: ReadonlySet<string>, headsOnly: boolean): MeetingSelection | null {
  if (scope === 'all') return { mode: 'all', departments: [], agentIds: [], headsOnly };
  return chosen.size ? { mode: 'departments', departments: [...chosen].sort(), agentIds: [], headsOnly } : null;
}

/** `inviteRequest`: bump it to open the picker on a scope (the chat's "Invite a department…" suggestion). */
export function MeetingPeople({ client, meeting, onChanged, onAnswer, onClose, inviteRequest }: { client: SessionClient; meeting: MeetingRecord; onChanged: (m: MeetingRecord) => void; onAnswer: (agent: MeetingAgent) => void; onClose: () => void; inviteRequest?: { n: number; scope: InviteScope } }) {
  const [present, setPresent] = useState<MeetingAgent[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState<{ text: string; previous: string[]; version: number } | null>(null);
  const [inviting, setInviting] = useState(false), [scope, setScope] = useState<InviteScope>('departments');
  const menu = useMenu(), inviteButton = useRef<HTMLButtonElement>(null);
  const user = client.getSnapshot().user, me = user ? displayName(user) : tr('meeting.youName');
  const live = meeting.state === 'active' || meeting.state === 'paused';
  useEffect(() => { let on = true; void meetingRequest(client, 'GET', `/api/meetings/roster?meetingId=${encodeURIComponent(meeting.id)}&limit=100`).then(r => { if (on) setPresent(r.agents); }).catch(e => { if (on) setError((e as Error).message); }); return () => { on = false; }; }, [client, meeting.id, meeting.version]);
  const seen = useRef(inviteRequest?.n ?? 0);
  useEffect(() => { if (!inviteRequest || inviteRequest.n === seen.current) return; seen.current = inviteRequest.n; if (live) { setScope(inviteRequest.scope); setInviting(true); } }, [inviteRequest?.n]);

  async function change(mode: 'invite' | 'dismiss', pick: MeetingSelection, text: (r: AttendanceResult) => string) {
    if (busy) return false; setBusy(true); setError('');
    try {
      const r: AttendanceResult = await meetingRequest(client, 'POST', `/api/meetings/${meeting.id}/attendance`, { requestId: crypto.randomUUID(), expectedVersion: meeting.version, mode, selection: pick });
      onChanged(r.meeting); setDone({ text: text(r), previous: r.previous, version: r.meeting.version }); return true;
    } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }
  async function undo() {
    if (!done || busy) return; setBusy(true); setError('');
    try { const r = await undoAttendance(client, { ...meeting, version: done.version }, done.previous); onChanged(r.meeting); setDone(null); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const remove = (a: MeetingAgent) => void change('dismiss', { mode: 'agents', departments: [], agentIds: [a.id], headsOnly: false }, () => `${a.name} left`);
  const items = (a: MeetingAgent) => [
    { label: tr('meeting.answerMyNextMessage'), icon: 'message' as const, run: () => onAnswer(a) },
    ...(a.id === meeting.coordinator?.id || !live ? [] : ['sep' as const, { label: tr('meeting.removeFromMeeting'), icon: 'close' as const, shortcut: '⌫', run: () => remove(a) }]),
  ];
  const closePicker = () => { setInviting(false); requestAnimationFrame(() => inviteButton.current?.focus()); };

  return <aside className="chat-panel chat-pane meeting-people" aria-label={tr('meeting.inTheMeeting')} onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) onClose(); }}>
    <header className="meeting-people-head"><b>{tr('meeting.inTheMeeting')}</b><button type="button" className="tool" aria-label={tr('meeting.hideTheMeetingPanel')} title="Hide (⌥⌘I)" onClick={onClose}><UiIcon name="close" size={14}/></button></header>
    <div className="meeting-people-list" role="list" aria-label={tr('meeting.whoIsInTheMeeting')}>
      <div className="meeting-person" role="listitem"><Avatar person name={me} size={26}/><span><b>{me}</b><small>{tr('meeting.you2')}</small></span></div>
      {present.map(a => <button type="button" key={a.id} role="listitem" className="meeting-person" title={tr('meeting.rightClickForMore')}
        onClick={e => menu.at(e, items(a))} onContextMenu={e => menu.at(e, items(a))}
        onKeyDown={e => { if ((e.key === 'Backspace' || e.key === 'Delete') && a.id !== meeting.coordinator?.id && live) { e.preventDefault(); remove(a); } }}>
        <Avatar agentId={a.id} live name={a.name} size={32}/><span><b>{a.name}</b><small>{a.id === meeting.coordinator?.id ? tr('meeting.coordinates') : isHead(a) && a.department ? tr('meeting.headOf', { departmentLabel: String(departmentLabel(a.department)) }) : a.department ? departmentLabel(a.department) : tr('meeting.agent')}</small></span>
      </button>)}
      {meeting.count > present.length && present.length > 0 && <p className="meeting-fine">and {(meeting.count - present.length).toLocaleString()} more</p>}
    </div>
    <MeetingProposals client={client} meeting={meeting} onChanged={onChanged}/>
    {error && <p className="meeting-notice" role="alert">{error}</p>}
    {live && inviting && <InvitePicker client={client} initialScope={scope} busy={busy} onCancel={closePicker}
      onInvite={async (pick, what) => { if (await change('invite', pick, r => r.joined ? tr(what === 'heads' ? 'meeting.invitedHeads' : 'meeting.invitedAgents', { count: r.joined }) : tr('meeting.theyAreAlreadyHere'))) closePicker(); }}/>}
    {live && <footer className="meeting-people-foot">
      {done ? <span className="meeting-fine" role="status">{done.text}. <button type="button" className="link-button" disabled={busy} onClick={() => void undo()}>{tr('meeting.undo')}</button></span>
        : <span className="meeting-fine" role="status">{trn('meeting.inTheMeeting2', { count2: meeting.count.toLocaleString() })}</span>}
      <button type="button" ref={inviteButton} aria-haspopup="dialog" aria-expanded={inviting} title={tr('meeting.inviteEveryoneOrDepartmentsTo')} onClick={() => inviting ? closePicker() : setInviting(true)}><UiIcon name="users" size={14}/>{tr('meeting.invite')}</button>
    </footer>}
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
  </aside>;
}

/**
 * MEET-TASKS-01: problems and decisions from the meeting summary, each a proposed task with its
 * department. One click adds it to that department's board; Dismiss hides it for good.
 */
export function MeetingProposals({ client, meeting, onChanged }: { client: SessionClient; meeting: MeetingRecord; onChanged: (m: MeetingRecord) => void }) {
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState(''), [note, setNote] = useState('');
  const open = meeting.decisions.filter(d => !d.cardId), added = meeting.decisions.length - open.length;
  async function act(id: string, verb: 'approve' | 'dismiss', title: string) {
    if (busy) return; setBusy(id); setError(''); setNote('');
    try {
      const r = await meetingRequest(client, 'POST', `/api/meetings/${encodeURIComponent(meeting.id)}/decisions/${encodeURIComponent(id)}/${verb}`, {});
      onChanged(r.meeting); setNote(verb === 'approve' ? tr('meeting.titleAddedToTheBoard', { title }) : tr('meeting.dismissed'));
    } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }
  if (!open.length && !added && !meeting.reviewReady) return null;
  return <section className="meeting-proposals" aria-label={tr('meeting.proposedTasks')}>
    <h3>{tr('meeting.proposedTasks')}</h3>
    {!open.length && <p className="meeting-fine">{added ? tr('meeting.everyProposedTaskIsOn') : tr('meeting.theSummaryFoundNoProblem')}</p>}
    <div role="list">{open.map(d => <div key={d.id} role="listitem" className="meeting-proposal" title={d.description || undefined}>
      <span><b dir="auto">{d.title}</b><small>{d.department ? <DepartmentBadge department={d.department}/> : tr('meeting.noDepartment')}{d.description ? <> · <span dir="auto">{d.description}</span></> : null}</small></span>
      <button type="button" className="tool" disabled={!!busy} aria-label={tr('meeting.addToTheBoard', { title: String(d.title) })} title={d.department ? tr('meeting.addToTheBoard2', { departmentLabel: String(departmentLabel(d.department)) }) : tr('meeting.addToTheCompanyBoard')} onClick={() => void act(d.id, 'approve', d.title)}><UiIcon name="check" size={14}/></button>
      <button type="button" className="tool" disabled={!!busy} aria-label={tr('meeting.dismiss', { title: String(d.title) })} title={tr('meeting.dismiss2')} onClick={() => void act(d.id, 'dismiss', d.title)}><UiIcon name="close" size={14}/></button>
    </div>)}</div>
    {added > 0 && open.length > 0 && <p className="meeting-fine">{trn('meeting.alreadyOnTheBoard', { added2: added.toLocaleString() })}</p>}
    {note && <p className="meeting-fine" role="status">{note}</p>}
    {error && <p className="meeting-notice" role="alert">{error}</p>}
  </section>;
}

/** The small picker the Invite… button opens: Everyone or Departments, optionally only heads. */
function InvitePicker({ client, initialScope, busy, onCancel, onInvite }: { client: SessionClient; initialScope: InviteScope; busy: boolean; onCancel: () => void; onInvite: (pick: MeetingSelection, what: 'heads' | 'agents') => void }) {
  const [departments, setDepartments] = useState<Department[]>([]), [heads, setHeads] = useState<Record<string, string>>({});
  const [scope, setScope] = useState<InviteScope>(initialScope), [chosen, setChosen] = useState<Set<string>>(new Set()), [headsOnly, setHeadsOnly] = useState(false), [filter, setFilter] = useState(''), [error, setError] = useState('');
  useEffect(() => { let on = true; void meetingRequest(client, 'GET', '/api/meetings/departments').then(r => { if (on) setDepartments((r.departments as Department[]).filter(d => d.name)); }).catch(e => { if (on) setError((e as Error).message); }); return () => { on = false; }; }, [client]);
  // With "Only department heads" each department row names its head(s).
  useEffect(() => { if (!headsOnly) return; let on = true; void meetingRequest(client, 'GET', '/api/meetings/roster?heads=1&limit=100').then(r => { if (!on) return; const names: Record<string, string[]> = {}; for (const a of r.agents as MeetingAgent[]) if (a.department) (names[a.department.toLowerCase()] ??= []).push(a.name); setHeads(Object.fromEntries(Object.entries(names).map(([k, v]) => [k, v.join(', ')]))); }).catch(() => {}); return () => { on = false; }; }, [client, headsOnly]);
  useEffect(() => { if (headsOnly) setChosen(old => new Set([...old].filter(name => departments.find(d => d.name === name)?.heads))); }, [headsOnly, departments]);
  const selection = inviteSelection(scope, chosen, headsOnly);
  const count = useMemo(() => departments.filter(d => scope === 'all' || chosen.has(d.name)).reduce((n, d) => n + (headsOnly ? d.heads : d.total), 0), [scope, departments, chosen, headsOnly]);
  const what = headsOnly ? 'heads' as const : 'agents' as const;
  const shown = departments.filter(d => departmentLabel(d.name).toLowerCase().includes(filter.trim().toLowerCase()));
  return <div className="meeting-invite-picker" role="dialog" aria-label={tr('meeting.inviteToTheMeeting')} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); } }}>
    <h3>{tr('meeting.inviteToTheMeeting')}</h3>
    <div className="meeting-scope" role="radiogroup" aria-label={tr('meeting.whoToInvite')}>
      {([['all', tr('meeting.everyone')], ['departments', tr('meeting.departments')]] as const).map(([value, text]) => <button key={value} type="button" role="radio" aria-checked={scope === value} onClick={() => setScope(value)}>{text}</button>)}
    </div>
    {scope === 'departments' && <>
      {departments.length > 8 && <input className="meeting-people-find" aria-label={tr('meeting.findADepartment')} placeholder={tr('meeting.findADepartment')} value={filter} onChange={e => setFilter(e.target.value)} autoFocus/>}
      <div className="meeting-department-choices">{shown.map(d => { const off = headsOnly && !d.heads; return <label key={d.name} className="meeting-check" data-on={chosen.has(d.name) || undefined} data-off={off || undefined}>
        <input type="checkbox" disabled={off} checked={chosen.has(d.name)} onChange={() => setChosen(old => { const next = new Set(old); next.has(d.name) ? next.delete(d.name) : next.add(d.name); return next; })}/>
        <span>{departmentLabel(d.name)}</span><small>{off ? tr('meeting.noHead') : headsOnly ? (heads[d.name] ? tr('meeting.headName', { name: String(heads[d.name]) }) : tr('meeting.headCount', { count: d.heads })) : d.total.toLocaleString()}</small>
      </label>; })}{!shown.length && <p className="meeting-fine">{departments.length ? tr('meeting.noDepartmentMatches') : tr('meeting.noDepartmentsYet')}</p>}</div>
    </>}
    <label className="meeting-check"><input type="checkbox" checked={headsOnly} onChange={e => setHeadsOnly(e.target.checked)}/><span>{tr('meeting.onlyDepartmentHeads')}</span></label>
    {error && <p className="meeting-notice" role="alert">{error}</p>}
    <div className="meeting-invite-actions">
      <span className="meeting-fine">{selection && count ? `${count.toLocaleString()} ${what}` : tr('meeting.nobodyChosenYet')}</span>
      <button type="button" onClick={onCancel}>{tr('meeting.cancel')}</button>
      <button type="button" className="primary" disabled={busy || !selection || !count} title={tr('meeting.invitationsDoNotStartAnswers')} onClick={() => selection && onInvite(selection, what)}>{count && selection ? tr('meeting.invite2', { count2: String(count.toLocaleString()) }) : tr('meeting.invite3')}</button>
    </div>
  </div>;
}
