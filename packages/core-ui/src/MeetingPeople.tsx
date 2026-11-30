/**
 * MEETING-JOIN-01 — the meeting's People panel (side panel, beside the meeting chat).
 * Shows who is in the meeting (right-click: answer my next message / remove) and invites
 * Everyone, whole Departments or single People, optionally only department heads.
 * Every change is instant with Undo (the backend returns who was present before);
 * the main agent does the same through its meeting_attendance tool.
 */
import { useEffect, useMemo, useState } from 'react';
import { displayName, type SessionClient } from './session';
import type { MeetingAgent, MeetingRecord, MeetingSelection } from './meetings-contract.js';
import { Avatar, ContextMenu, useMenu } from './desktop-ui';
import { UiIcon } from './ui-icons';
import { MeetingRoster, meetingRequest } from './Meetings';

type Department = { name: string; total: number; heads: number };
type Scope = 'all' | 'departments' | 'agents';
export type AttendanceResult = { meeting: MeetingRecord; joined: number; left: number; present: number; previous: string[]; joinedIds: string[]; leftIds: string[] };

export const departmentLabel = (value: string) => value.replace(/(^|[ _-])([a-z])/g, (_all, space: string, letter: string) => (space ? ' ' : '') + letter.toUpperCase());
const isHead = (a: MeetingAgent) => a.role === 'manager' || a.role === 'main';

/** Puts back exactly who was present before a change (the main agent always stays). */
export async function undoAttendance(client: SessionClient, meeting: MeetingRecord, previous: readonly string[]): Promise<AttendanceResult> {
  return meetingRequest(client, 'POST', `/api/meetings/${meeting.id}/attendance`, { requestId: crypto.randomUUID(), expectedVersion: meeting.version, mode: 'replace', selection: { mode: 'agents', departments: [], agentIds: [...previous].sort(), headsOnly: false } });
}

/** What the Invite button will send, or why it cannot yet. */
export function inviteSelection(scope: Scope, chosen: ReadonlySet<string>, people: ReadonlySet<string>, headsOnly: boolean): MeetingSelection | null {
  if (scope === 'all') return { mode: 'all', departments: [], agentIds: [], headsOnly };
  if (scope === 'departments') return chosen.size ? { mode: 'departments', departments: [...chosen].sort(), agentIds: [], headsOnly } : null;
  return people.size ? { mode: 'agents', departments: [], agentIds: [...people].sort(), headsOnly: false } : null;
}

export function MeetingPeople({ client, meeting, onChanged, onAnswer, onClose }: { client: SessionClient; meeting: MeetingRecord; onChanged: (m: MeetingRecord) => void; onAnswer: (agent: MeetingAgent) => void; onClose: () => void }) {
  const [present, setPresent] = useState<MeetingAgent[]>([]), [departments, setDepartments] = useState<Department[]>([]), [heads, setHeads] = useState<Record<string, string>>({});
  const [scope, setScope] = useState<Scope>('departments'), [chosen, setChosen] = useState<Set<string>>(new Set()), [people, setPeople] = useState<Set<string>>(new Set()), [headsOnly, setHeadsOnly] = useState(false), [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState<{ text: string; previous: string[]; version: number } | null>(null);
  const menu = useMenu();
  const user = client.getSnapshot().user, me = user ? displayName(user) : 'You';
  const live = meeting.state === 'active' || meeting.state === 'paused';
  useEffect(() => { let on = true; void meetingRequest(client, 'GET', `/api/meetings/roster?meetingId=${encodeURIComponent(meeting.id)}&limit=100`).then(r => { if (on) setPresent(r.agents); }).catch(e => { if (on) setError((e as Error).message); }); return () => { on = false; }; }, [client, meeting.id, meeting.version]);
  useEffect(() => { let on = true; void meetingRequest(client, 'GET', '/api/meetings/departments').then(r => { if (on) setDepartments((r.departments as Department[]).filter(d => d.name)); }).catch(e => { if (on) setError((e as Error).message); }); return () => { on = false; }; }, [client]);
  // With "Only department heads" each department row names its head(s).
  useEffect(() => { if (!headsOnly) return; let on = true; void meetingRequest(client, 'GET', '/api/meetings/roster?heads=1&limit=100').then(r => { if (!on) return; const names: Record<string, string[]> = {}; for (const a of r.agents as MeetingAgent[]) if (a.department) (names[a.department.toLowerCase()] ??= []).push(a.name); setHeads(Object.fromEntries(Object.entries(names).map(([k, v]) => [k, v.join(', ')]))); }).catch(() => {}); return () => { on = false; }; }, [client, headsOnly]);
  useEffect(() => { if (!headsOnly) return; setChosen(old => new Set([...old].filter(name => departments.find(d => d.name === name)?.heads))); }, [headsOnly, departments]);

  const selection = inviteSelection(scope, chosen, people, headsOnly);
  const count = useMemo(() => scope === 'agents' ? people.size : departments.filter(d => scope === 'all' || chosen.has(d.name)).reduce((n, d) => n + (headsOnly ? d.heads : d.total), 0), [scope, people, departments, chosen, headsOnly]);
  const what = scope === 'agents' ? `${count} ${count === 1 ? 'agent' : 'agents'}` : `${count} ${headsOnly ? (count === 1 ? 'head' : 'heads') : count === 1 ? 'agent' : 'agents'}`;
  const shown = departments.filter(d => departmentLabel(d.name).toLowerCase().includes(filter.trim().toLowerCase()));

  async function change(mode: 'invite' | 'dismiss', pick: MeetingSelection, text: (r: AttendanceResult) => string) {
    if (busy) return; setBusy(true); setError('');
    try {
      const r: AttendanceResult = await meetingRequest(client, 'POST', `/api/meetings/${meeting.id}/attendance`, { requestId: crypto.randomUUID(), expectedVersion: meeting.version, mode, selection: pick });
      onChanged(r.meeting); setDone({ text: text(r), previous: r.previous, version: r.meeting.version });
      if (mode === 'invite') { setChosen(new Set()); setPeople(new Set()); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function undo() {
    if (!done || busy) return; setBusy(true); setError('');
    try { const r = await undoAttendance(client, { ...meeting, version: done.version }, done.previous); onChanged(r.meeting); setDone(null); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const removeItems = (a: MeetingAgent) => [
    { label: 'Answer my next message', icon: 'message' as const, run: () => onAnswer(a) },
    ...(a.id === meeting.coordinator?.id || !live ? [] : ['sep' as const, { label: 'Remove from meeting', icon: 'close' as const, shortcut: '⌫', run: () => void change('dismiss', { mode: 'agents', departments: [], agentIds: [a.id], headsOnly: false }, () => `${a.name} left`) }]),
  ];

  return <aside className="chat-panel chat-pane meeting-people" aria-label="People" onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) onClose(); }}>
    <header className="meeting-people-head"><b>People</b><button type="button" className="tool" aria-label="Hide people" title="Hide (⌥⌘I)" onClick={onClose}><UiIcon name="close" size={14}/></button></header>
    <section className="meeting-people-sec" aria-label="In the meeting">
      <h3>In the meeting</h3>
      <div role="list">
        <div className="meeting-person" role="listitem"><Avatar name={me} size={26}/><span><b>{me}</b><small>You</small></span></div>
        {present.map(a => <button type="button" key={a.id} role="listitem" className="meeting-person" title="Right-click for more"
          onClick={e => menu.at(e, removeItems(a))} onContextMenu={e => menu.at(e, removeItems(a))}
          onKeyDown={e => { if ((e.key === 'Backspace' || e.key === 'Delete') && a.id !== meeting.coordinator?.id && live) { e.preventDefault(); void change('dismiss', { mode: 'agents', departments: [], agentIds: [a.id], headsOnly: false }, () => `${a.name} left`); } }}>
          <Avatar name={a.name} size={26}/><span><b>{a.name}</b><small>{a.id === meeting.coordinator?.id ? 'Coordinates' : isHead(a) && a.department ? `Head of ${departmentLabel(a.department)}` : a.department ? departmentLabel(a.department) : 'Agent'}</small></span>
        </button>)}
        {meeting.count > present.length && <p className="meeting-fine">and {(meeting.count - present.length).toLocaleString()} more</p>}
      </div>
    </section>
    {live && <section className="meeting-people-sec meeting-people-invite" aria-label="Invite">
      <h3>Invite</h3>
      <div className="meeting-scope" role="radiogroup" aria-label="Who to invite">
        {([['all', 'Everyone'], ['departments', 'Departments'], ['agents', 'People']] as const).map(([value, text]) => <button key={value} type="button" role="radio" aria-checked={scope === value} onClick={() => setScope(value)}>{text}</button>)}
      </div>
      {scope === 'departments' && <>
        {departments.length > 8 && <input className="meeting-people-find" aria-label="Find a department" placeholder="Find a department" value={filter} onChange={e => setFilter(e.target.value)}/>}
        <div className="meeting-people-list">{shown.map(d => { const off = headsOnly && !d.heads; return <label key={d.name} className="meeting-check" data-on={chosen.has(d.name) || undefined} data-off={off || undefined}>
          <input type="checkbox" disabled={off} checked={chosen.has(d.name)} onChange={() => setChosen(old => { const next = new Set(old); next.has(d.name) ? next.delete(d.name) : next.add(d.name); return next; })}/>
          <span>{departmentLabel(d.name)}</span><small>{off ? 'no head' : headsOnly ? (heads[d.name] ? `head: ${heads[d.name]}` : `${d.heads} ${d.heads === 1 ? 'head' : 'heads'}`) : d.total.toLocaleString()}</small>
        </label>; })}{!shown.length && <p className="meeting-fine">{departments.length ? 'No department matches.' : 'No departments yet.'}</p>}</div>
      </>}
      {scope === 'agents' && <MeetingRoster client={client} selected={people} departmentOptions={departments} onPick={agent => setPeople(old => { const next = new Set(old); next.has(agent.id) ? next.delete(agent.id) : next.add(agent.id); return next; })}/>}
      {scope !== 'agents' && <label className="meeting-check"><input type="checkbox" checked={headsOnly} onChange={e => setHeadsOnly(e.target.checked)}/><span>Only department heads</span></label>}
    </section>}
    {error && <p className="meeting-notice" role="alert">{error}</p>}
    {live && <footer className="meeting-people-foot">
      {done ? <span className="meeting-fine" role="status">{done.text}. <button type="button" className="link-button" disabled={busy} onClick={() => void undo()}>Undo</button></span>
        : <span className="meeting-fine" role="status">{selection && count ? what : 'Nobody chosen yet'}</span>}
      <button type="button" className="primary" disabled={busy || !selection || !count} title="Invitations do not start answers by themselves"
        onClick={() => selection && void change('invite', selection, r => r.joined ? `Invited ${r.joined}` : 'They are already here')}>{count && selection ? `Invite ${count.toLocaleString()}` : 'Invite'}</button>
    </footer>}
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
  </aside>;
}
