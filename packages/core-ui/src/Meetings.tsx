import { DepartmentBadge } from './DepartmentBadge';
import { AgentFace } from './AgentFace';
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { SessionClient } from './session';
import type { ConversationsController } from './conversations';
import type { MeetingRecord, MeetingAgent, MeetingDecision } from './meetings-contract.js';
import { Sheet } from './desktop-ui';
import { UiIcon } from './ui-icons';
import { MeetingCall } from './MeetingCall';
import { tr, trn } from './i18n';
const ROOT = '/api/meetings';
const uuid = () => crypto.randomUUID();
export async function meetingRequest(client: SessionClient, method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<any> {
 const response = await client.request({ method, path, ...(body === undefined ? {} : { body }) } as never);
 if (response.status >= 400) { const b = response.body as { error?: string; code?: string }; throw Error(b?.error ?? ({ meeting_conflict: 'The meeting changed. Reload and try again.', forbidden: 'Meetings are available to the owner.', not_found: 'Meeting not found.' }[b?.code ?? ''] ?? 'The meeting could not be updated. Try again.')); }
 return response.body;
}
type Department = { name: string; total: number; heads: number };
const label = (value: string | null) => value ? value.replace(/(^|[ _-])([a-z])/g, (_all, space: string, letter: string) => (space ? ' ' : '') + letter.toUpperCase()) : tr('meeting.noDepartment');

export function MeetingRoundControls({remaining,selected,busy,automatic,onNext,onAutomatic}:{remaining:number;selected:boolean;busy:boolean;automatic:boolean;onNext:()=>void;onAutomatic:()=>void}) {
 return <>{(remaining>0||selected)&&<button type="button" disabled={busy} onClick={onNext}>{selected?tr('meeting.askSelectedParticipant'):tr('meeting.nextSpeaker')}</button>}{(remaining>0||automatic)&&<button type="button" aria-pressed={automatic} disabled={busy&&!automatic} onClick={onAutomatic}>{automatic?tr('meeting.stopAutomaticTurns'):tr('meeting.inviteRemainingSpeakers', { remaining: String(remaining) })}</button>}</>;
}

export function MeetingRoster({ client, meetingId, departments, headsOnly, selected, onPick, departmentOptions = [] }: { client: SessionClient; meetingId?: string; departments?: readonly string[]; headsOnly?: boolean; selected?: ReadonlySet<string>; onPick: (agent: MeetingAgent) => void; departmentOptions?: readonly Department[] }) {
 const [search, setSearch] = useState(''), [department, setDepartment] = useState(''), [offset, setOffset] = useState(0), [page, setPage] = useState<{ agents: MeetingAgent[]; total: number; nextOffset: number | null }>({ agents: [], total: 0, nextOffset: null }), [loading, setLoading] = useState(true), [error, setError] = useState(''), [top, setTop] = useState(0), [focus, setFocus] = useState(0);
 const viewport = useRef<HTMLDivElement>(null), scope = departments?.join(',') ?? '';
 useEffect(() => { let cancelled = false; setLoading(true); setError(''); const timer = setTimeout(() => { const params = new URLSearchParams({ offset: String(offset), limit: '50', q: search, heads: headsOnly ? '1' : '0' }); if (meetingId) params.set('meetingId', meetingId); const chosen = department ? [department] : departments; if (chosen?.length) { params.set('mode', 'departments'); params.set('departments', chosen.join(',')); } void meetingRequest(client, 'GET', ROOT + '/roster?' + params).then(value => { if (!cancelled) { setPage(value); setTop(0); setFocus(0); if (viewport.current) viewport.current.scrollTop = 0; } }).catch(e => { if (!cancelled) setError(e.message); }).finally(() => { if (!cancelled) setLoading(false); }); }, 180); return () => { cancelled = true; clearTimeout(timer); }; }, [client, meetingId, scope, headsOnly, department, offset, search]);
 const start = Math.max(0, Math.floor(top / 48) - 1), end = Math.min(page.agents.length, start + 10);
 function move(key: string) { const next = key === 'Home' ? 0 : key === 'End' ? page.agents.length - 1 : Math.max(0, Math.min(page.agents.length - 1, focus + (key === 'ArrowDown' ? 1 : -1))); setFocus(next); if (viewport.current) viewport.current.scrollTop = next * 48; }
 return <div className="meeting-roster"><div className="meeting-roster-filters"><input aria-label={tr('meeting.findMeetingParticipants')} placeholder={tr('meeting.findAnAgentOrDepartment')} value={search} onChange={e => { setSearch(e.target.value); setOffset(0); }}/>{departmentOptions.length > 0 && <select aria-label={tr('meeting.participantDepartment')} value={department} onChange={e => { setDepartment(e.target.value); setOffset(0); }}><option value="">{tr('meeting.allInvitedDepartments')}</option>{departmentOptions.filter(d => !departments?.length || departments.includes(d.name)).map(d => <option key={d.name} value={d.name}>{label(d.name)}</option>)}</select>}</div>
  <p className="meeting-fine" role="status">{loading ? tr('meeting.findingParticipants') : error || (selected ? tr('meeting.matchingSelected', { total: page.total.toLocaleString(), selected: selected.size.toLocaleString() }) : tr('meeting.matching', { total: page.total.toLocaleString() }))}</p>
  <div className="meeting-roster-list" ref={viewport} role="listbox" aria-label={tr('meeting.meetingParticipants')} tabIndex={0} aria-activedescendant={focus >= start && focus < end ? `meeting-agent-${page.agents[focus]?.id}` : undefined} onScroll={e => setTop(e.currentTarget.scrollTop)} onKeyDown={e => { if (['ArrowDown','ArrowUp','Home','End'].includes(e.key)) { e.preventDefault(); move(e.key); } else if ((e.key === 'Enter' || e.key === ' ') && page.agents[focus]) { e.preventDefault(); onPick(page.agents[focus]); } }}>
   <div style={{ height: page.agents.length * 48, position: 'relative' }}>{!loading && page.agents.slice(start, end).map((agent, n) => <button type="button" role="option" tabIndex={-1} id={`meeting-agent-${agent.id}`} aria-selected={selected ? selected.has(agent.id) : focus === start + n} aria-posinset={offset + start + n + 1} aria-setsize={page.total} className="meeting-roster-row" style={{ top: (start + n) * 48 }} key={agent.id} onClick={() => { setFocus(start + n); onPick(agent); }}><AgentFace className="meeting-face" name={agent.name} agentId={agent.id} size={32}/><span><b dir="auto">{agent.name}</b><small><DepartmentBadge department={agent.department}/>{agent.role === 'manager' || agent.role === 'main' ? tr('meeting.head') : ''}</small></span>{selected?.has(agent.id) && <UiIcon name="check" size={14}/>}</button>)}</div>
  </div>{!loading && !page.agents.length && !error && <p>{tr('meeting.noMatchingAgentsChangeThe')}</p>}
  <div className="meeting-paging"><button type="button" disabled={loading || offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>{tr('meeting.previous')}</button><span>{page.total ? tr('meeting.of', { value: String(offset + 1), value2: String(offset + page.agents.length), total2: String(page.total.toLocaleString()) }) : tr('meeting.noAgents')}</span><button type="button" disabled={loading || page.nextOffset === null} onClick={() => setOffset(page.nextOffset ?? 0)}>{tr('meeting.next')}</button></div>
 </div>;
}
function ReviewMeeting({ client, meeting, onClose, onChanged, onOpenCard }: { client: SessionClient; meeting: MeetingRecord; onClose: () => void; onChanged: (m: MeetingRecord) => void; onOpenCard?: (board: string, card: string) => void }) {
 const [summary, setSummary] = useState(meeting.summary), [decisions, setDecisions] = useState<MeetingDecision[]>(meeting.decisions.map(d => ({ ...d }))), [version, setVersion] = useState(meeting.version), [boards, setBoards] = useState<{ id: string; name: string }[]>([]), [boardId, setBoardId] = useState(''), [assign, setAssign] = useState<string | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [filter, setFilter] = useState(''), [department, setDepartment] = useState('');
 const [removed, setRemoved] = useState<MeetingDecision | null>(null);
 // Tasks approved one by one in the side panel are already on the board and are not created again.
 const completed = meeting.state === 'completed', selected = decisions.filter(d => d.enabled && !d.cardId), missing = selected.some(d => !d.agentId);
 useEffect(() => { let active = true; void client.request({ method: 'GET', path: '/api/boards' }).then(r => { const values = (r.body as { boards?: { id: string; name: string; archived?: boolean }[] }).boards?.filter(b => !b.archived) ?? []; if (active) { setBoards(values); setBoardId(values[0]?.id ?? ''); } }).catch(() => { if (active) setError(tr('meeting.taskBoardsCouldNotBe')); }); return () => { active = false; }; }, [client]);
 const change = (id: string, patch: Partial<MeetingDecision>) => setDecisions(old => old.map(d => d.id === id ? { ...d, ...patch } : d));
 async function save(approve: boolean) { if (busy) return; setBusy(true); setError(''); try { const payload = decisions.map(({ boardId: _board, cardId: _card, ...d }) => d); const r = await meetingRequest(client, 'PUT', `${ROOT}/${meeting.id}/decisions`, { expectedVersion: version, summary, decisions: payload }); setVersion(r.meeting.version); onChanged(r.meeting); if (approve) { const approved = await meetingRequest(client, 'POST', `${ROOT}/${meeting.id}/approve`, { expectedVersion: r.meeting.version, boardId }); onChanged(approved.meeting); onClose(); } } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }
 return <Sheet title={completed ? tr('meeting.meetingDecisions') : tr('meeting.reviewMeetingDecisions')} wide onClose={() => { if (!busy) onClose(); }} actions={completed ? <button type="button" onClick={onClose}>{tr('meeting.close')}</button> : <><button type="button" disabled={busy} onClick={() => void save(false)}>{tr('meeting.saveDraft')}</button><button type="button" className="primary" disabled={busy || missing || !boardId} onClick={() => void save(true)}>{busy ? tr('meeting.saving') : tr('meeting.approveAndCreateTasks', { length: String(selected.length) })}</button></>}>
  <label className="meeting-field">{tr('meeting.meetingSummary')}<textarea readOnly={completed} rows={4} maxLength={20000} value={summary} onChange={e => setSummary(e.target.value)}/></label>
  {!completed && <label className="meeting-field">{tr('meeting.taskBoard')}<select value={boardId} onChange={e => setBoardId(e.target.value)}><option value="">{tr('meeting.chooseABoard')}</option>{boards.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
  <div className="meeting-review-filters"><input aria-label={tr('meeting.findDecisions')} placeholder={tr('meeting.findADecisionOrTask')} value={filter} onChange={e => setFilter(e.target.value)}/><select aria-label={tr('meeting.decisionDepartment')} value={department} onChange={e => setDepartment(e.target.value)}><option value="">{tr('meeting.allDepartments')}</option>{[...new Set(decisions.map(d => d.department).filter((d): d is string => !!d))].map(d => <option key={d} value={d}>{label(d)}</option>)}</select></div>
  {decisions.filter(d => (!department || d.department === department) && (d.title + ' ' + d.description).toLowerCase().includes(filter.toLowerCase())).map(d => <div className="meeting-decision" key={d.id}><label className="meeting-check"><input type="checkbox" disabled={completed} checked={d.enabled} onChange={e => change(d.id, { enabled: e.target.checked })}/><input aria-label={tr('meeting.taskTitle')} readOnly={completed} maxLength={160} value={d.title} onChange={e => change(d.id, { title: e.target.value })}/></label><label className="meeting-field">{tr('meeting.details')}<textarea readOnly={completed} rows={2} maxLength={8000} value={d.description} onChange={e => change(d.id, { description: e.target.value })}/></label><div className="meeting-decision-meta">{!completed && <button type="button" onClick={() => { setRemoved(d); setDecisions(old => old.filter(item => item.id !== d.id)); }}>{tr('meeting.removeAction')}</button>}<button type="button" disabled={completed} onClick={() => setAssign(d.id)}>{d.agentId ? tr('meeting.assigned', { label: String(label(d.department)) }) : tr('meeting.chooseResponsibleAgent')}</button><label>{tr('meeting.due')} <input type="date" readOnly={completed} value={d.dueDate ?? ''} onChange={e => change(d.id, { dueDate: e.target.value || null })}/></label>{d.cardId && d.boardId && <button type="button" onClick={() => onOpenCard?.(d.boardId!, d.cardId!)}>{tr('meeting.openTask')}</button>}</div></div>)}
  {removed && !completed && <p role="status">{tr('meeting.actionRemoved')} <button type="button" onClick={() => { setDecisions(old => [...old, removed]); setRemoved(null); }}>{tr('meeting.undo')}</button></p>}{!decisions.length && <p>{tr('meeting.noTasksProposedYetAdd')}</p>}{!completed && <button type="button" disabled={decisions.length >= 200} onClick={() => setDecisions(old => [...old, { id: uuid(), title: '', description: '', agentId: null, department: null, dueDate: null, enabled: true, boardId: null, cardId: null }])}>{tr('meeting.addAction')}</button>}
  {missing && !completed && <p className="meeting-fine">{tr('meeting.chooseAResponsibleInvitedAgent')}</p>}{error && <p className="meeting-notice" role="alert">{error}</p>}
  {assign && <Sheet title={tr('meeting.assignMeetingAction')} onClose={() => setAssign(null)}><MeetingRoster key={meeting.id+':'+meeting.version} client={client} meetingId={meeting.id} onPick={agent => { change(assign, { agentId: agent.id, department: agent.department }); setAssign(null); }}/></Sheet>}
 </Sheet>;
}
export function Meetings({ client, controller, onMeetingChanged, onOpenCard, callTarget, onCallChanged, active = true, createRequest = 0, onStarted, onOpenPeople }: { createRequest?: number; onStarted?: (m: MeetingRecord) => void; onOpenPeople?: () => void; callTarget?: HTMLElement | null; onCallChanged?: (open: boolean) => void; active?: boolean; client: SessionClient; controller: ConversationsController; onMeetingChanged: (m: MeetingRecord | null) => void; onOpenCard?: (board: string, card: string) => void }) {
 const chat = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
 const [meeting, setMeeting] = useState<MeetingRecord | null>(null), [participants, setParticipants] = useState(false), [review, setReview] = useState(false), [call, setCall] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(''), [auto, setAuto] = useState(false), [pendingSummary, setPendingSummary] = useState(false);
 const mounted = useRef(true), loading = useRef(false), turnKey = useRef<string | null>(null), autoBusy = useRef(false);
 useEffect(() => { onCallChanged?.(!!call && !!meeting && meeting.state !== 'completed'); return () => onCallChanged?.(false); }, [call, meeting?.id, meeting?.state, onCallChanged]);
 // MEETING-JOIN-01: the chat's ⋯ menu › Start meeting (⇧⌘M) starts it at once with only the main agent;
 // the owner talks right away and invites on the People panel or by asking the main agent.
 const seenCreate = useRef(createRequest);
 useEffect(() => { if (createRequest !== seenCreate.current) { seenCreate.current = createRequest; void action(start); } }, [createRequest]);
 async function start() {
  const projectId = chat.conversations.find(c => c.id === chat.activeId)?.projectId ?? chat.projectFilter ?? null;
  const r = await meetingRequest(client, 'POST', ROOT, { requestId: uuid(), ...(projectId ? { projectId } : {}) });
  await controller.load(); await controller.open(r.meeting.conversationId); update(r.meeting); onStarted?.(r.meeting);
 }
 useEffect(() => { if (!active) { setCall(false); setAuto(false); } }, [active]);
 function update(m: MeetingRecord | null) { if (!mounted.current) return; setMeeting(m); onMeetingChanged(m); }
 async function refresh() { if (loading.current || !chat.activeId) return; loading.current = true; try { const r = await meetingRequest(client, 'GET', ROOT + '?conversationId=' + encodeURIComponent(chat.activeId)); update(r.meetings[0] ?? null); } catch (e) { if (mounted.current) setError((e as Error).message); } finally { loading.current = false; } }
 useEffect(() => { mounted.current = true; void refresh(); const timer = setInterval(() => { if (active && document.visibilityState !== 'hidden') void refresh(); }, 2000); return () => { mounted.current = false; clearInterval(timer); onMeetingChanged(null); }; }, [client, chat.activeId, active]);
 useEffect(() => { if (chat.meetingRevision) { setAuto(false); void refresh(); } }, [chat.meetingRevision]);
 async function action(work: () => Promise<void>) { if (busy) return; setBusy(true); setError(''); try { await work(); } catch (e) { if (mounted.current) { setAuto(false); setError((e as Error).message); } } finally { if (mounted.current) setBusy(false); } }
 async function next(kind: 'discussion' | 'summary' = 'discussion') { if (!meeting || chat.runId || autoBusy.current) return; autoBusy.current = true; const requestId = turnKey.current ?? (turnKey.current = uuid()); try { await meetingRequest(client, 'POST', `${ROOT}/${meeting.id}/turns`, { requestId, kind, ...(kind === 'discussion' && chat.replyAgent ? { agentId: chat.replyAgent } : {}) }); turnKey.current = null; await controller.open(meeting.conversationId); await refresh(); } catch (e) { if ((e as Error).message.includes('already used')) turnKey.current = null; throw e; } finally { autoBusy.current = false; } }
 useEffect(() => { if (!active || !auto || !meeting || meeting.state !== 'active' || meeting.activeRunId || chat.runId || chat.starting || busy || autoBusy.current || document.visibilityState === 'hidden') return; if (meeting.cursor >= meeting.count) { setAuto(false); return; } const timer = setTimeout(() => { void action(() => next()); }, 500); return () => clearTimeout(timer); }, [active, auto, meeting?.version, meeting?.activeRunId, chat.runId, chat.starting, busy]);
 useEffect(() => { if (!pendingSummary || !meeting || meeting.activeRunId || chat.runId || !meeting.reviewReady) return; setPendingSummary(false); void action(async () => { const r = await meetingRequest(client, 'POST', `${ROOT}/${meeting.id}/review`, {}); update(r.meeting); setReview(true); }); }, [pendingSummary, meeting?.activeRunId, meeting?.reviewReady, chat.runId]);
 async function state(value: string) { if (!meeting) return; setAuto(false); const r = await meetingRequest(client, 'POST', `${ROOT}/${meeting.id}/state`, { expectedVersion: meeting.version, state: value }); update(r.meeting); if (value !== 'active') await controller.refreshActive(); }
 async function finish() { if (!meeting) return; setAuto(false); if (meeting.state === 'review' || meeting.state === 'completed') { setReview(true); return; } if (meeting.reviewReady) { const r = await meetingRequest(client, 'POST', `${ROOT}/${meeting.id}/review`, {}); update(r.meeting); setReview(true); return; } if (meeting.state !== 'active') { await state('review'); setReview(true); return; } setPendingSummary(true); await next('summary'); }
 return <div className="meetings-workspace">{meeting && <div className="meeting-toolbar"><div>{meeting ? <><b dir="auto">{meeting.title}</b><span className="meeting-fine">{meeting.count.toLocaleString()} {meeting.inChat ? tr('meeting.inThisChat') : 'present'}{meeting.coordinator ? tr('meeting.coordinates2', { name: String(meeting.coordinator.name) }) : ''} · {meeting.state === 'completed' ? tr('meeting.finished') : meeting.state === 'review' ? tr('meeting.reviewingDecisions') : meeting.state === 'paused' ? tr('meeting.paused') : meeting.speaker ? tr('meeting.isAnswering', { name: String(meeting.speaker.name) }) : meeting.cursor>=meeting.count ? tr('meeting.askAParticipantOrAsk') : tr('meeting.ofInitialTurns', { min: String(Math.min(meeting.cursor, meeting.count)), count: String(meeting.count) })}</span></> : null}</div>
  {meeting && <><button type="button" className="tool" title={meeting.inChat ? tr('meeting.whoIsInThisChat') : tr('meeting.whoIsInTheMeeting2')} aria-label={meeting.inChat ? tr('meeting.whoIsInThisChat2') : tr('meeting.whoIsInTheMeeting')} onClick={() => onOpenPeople ? onOpenPeople() : setParticipants(true)}><UiIcon name="users"/></button>{meeting.state !== 'completed' && <button type="button" className="tool" title={call ? tr('meeting.leaveMeetingCall') : tr('meeting.joinMeetingCall')} aria-label={call ? tr('meeting.leaveMeetingCall') : tr('meeting.joinMeetingCall')} aria-pressed={call} onClick={() => setCall(v => !v)}><UiIcon name="phone"/></button>}
   {meeting.state === 'active' && <><MeetingRoundControls remaining={Math.max(0,meeting.count-meeting.cursor)} selected={!!chat.replyAgent} busy={busy||!!chat.runId||!!meeting.activeRunId} automatic={auto} onNext={() => void action(() => next())} onAutomatic={() => { if(auto)setAuto(false);else {controller.setReplyAgent('');setAuto(true);} }}/><button type="button" disabled={busy} onClick={() => void action(() => state('paused'))}>{tr('meeting.pause')}</button></>}
   {meeting.state === 'paused' && <button type="button" disabled={busy} onClick={() => void action(() => state('active'))}>{tr('meeting.resume')}</button>}
   <button type="button" disabled={busy || !!chat.runId || !!meeting.activeRunId} onClick={() => void action(finish)}>{meeting.state === 'completed' || meeting.state === 'review' ? tr('meeting.decisions') : meeting.reviewReady ? tr('meeting.reviewSummary') : tr('meeting.finishMeeting')}</button>
  </>}
 </div>}{meeting?.state === 'review' && <p className="meeting-fine">{tr('meeting.decisionsWaitForYourApproval')} <button type="button" className="link-button" disabled={busy} onClick={() => void action(() => state('active'))}>{tr('meeting.returnToDiscussion')}</button></p>}
 {auto && <p className="meeting-fine">{tr('meeting.agentsAnswerOneAtA')}</p>}{error && <p className="meeting-notice" role="alert">{error} <button type="button" onClick={() => void refresh()}>{tr('meeting.reload')}</button>{meeting && meeting.state !== 'completed' && <button type="button" onClick={() => void action(async () => { await state('review'); setReview(true); })}>{tr('meeting.writeDecisionsMyself')}</button>}</p>}
 {call && meeting && meeting.state !== 'completed' && (callTarget ? createPortal(<MeetingCall key={meeting.id} client={client} controller={controller} meeting={meeting} onMicrophoneEnabled={() => setAuto(false)} onLeave={() => setCall(false)}/>, callTarget) : <MeetingCall key={meeting.id} client={client} controller={controller} meeting={meeting} onMicrophoneEnabled={() => setAuto(false)} onLeave={() => setCall(false)}/>)}
 {participants && meeting && <Sheet title={tr('meeting.meetingParticipants')} onClose={() => setParticipants(false)}><p className="meeting-fine">{trn('meeting.presentSelectWhoShouldAnswer', { count2: meeting.count.toLocaleString() })}</p><MeetingRoster key={meeting.id+':'+meeting.version} client={client} meetingId={meeting.id} onPick={agent => { controller.setMeetingReplyAgent(agent); setParticipants(false); }}/></Sheet>}
 {review && meeting && <ReviewMeeting key={meeting.id} client={client} meeting={meeting} onChanged={update} onClose={() => setReview(false)} onOpenCard={onOpenCard}/>}
 </div>;
}

const stateWords = (m: MeetingRecord) => m.state === 'completed' ? tr('meeting.stateFinished') : m.state === 'review' ? tr('meeting.stateReviewingDecisions') : m.state === 'paused' ? tr('meeting.statePaused') : tr('meeting.stateLive');
/**
 * Phone boards P27/P29: the open chat's meeting, read only. A small bar above the
 * conversation when there is one; tap for who is in and what is decided so far.
 * Starting, steering and reviewing a meeting stay on the computer (the phone's
 * list allows only GET /api/meetings?conversationId=…). A failed read shows nothing.
 */
export function PhoneMeetingBar({ client, controller, active = true }: { client: SessionClient; controller: ConversationsController; active?: boolean }) {
 const chat = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
 const [meeting, setMeeting] = useState<MeetingRecord | null>(null), [open, setOpen] = useState(false);
 useEffect(() => {
  setMeeting(null); setOpen(false);
  const id = chat.activeId; if (!id || !active) return;
  let live = true;
  const read = () => { if (document.visibilityState === 'hidden') return; void meetingRequest(client, 'GET', ROOT + '?conversationId=' + encodeURIComponent(id)).then(r => { if (live) setMeeting(r.meetings?.[0] ?? null); }, () => { if (live) setMeeting(null); }); };
  read(); const timer = setInterval(read, 5000);
  return () => { live = false; clearInterval(timer); };
 }, [client, chat.activeId, active, chat.meetingRevision]);
 if (!meeting) return null;
 // A live meeting's open proposals are not decided yet; only tasks already on the board are.
 const decided = meeting.decisions.filter(d => d.enabled && (d.cardId || meeting.state === 'review' || meeting.state === 'completed'));
 return <>
  <button type="button" className="phone-meeting-bar" data-state={meeting.state} aria-label={tr('meeting.meetingInThisChatOpen', { title: String(meeting.title), stateWords: String(stateWords(meeting)) })} onClick={() => setOpen(true)}>
   <span className="phone-meeting-dot" aria-hidden="true"/>
   <span className="phone-meeting-text"><b dir="auto">{trn('meeting.meeting', { title: meeting.title })}</b> · {stateWords(meeting).toLowerCase()} · {tr('meeting.presentCount', { count: meeting.count, n: meeting.count.toLocaleString() })}</span>
   <span className="phone-meeting-open">{tr('meeting.open')}<UiIcon name="arrow-right" size={13}/></span>
  </button>
  {open && <Sheet title={meeting.title} onClose={() => setOpen(false)} actions={<button type="button" className="primary" onClick={() => setOpen(false)}>{tr('meeting.backToTheChat')}</button>}>
   <div className="phone-meeting-sheet">
    <p className="meeting-fine">{stateWords(meeting)} · {tr('meeting.presentCount', { count: meeting.count, n: meeting.count.toLocaleString() })}{meeting.coordinator ? tr('meeting.leads', { name: String(meeting.coordinator.name) }) : ''}{meeting.speaker ? tr('meeting.isSpeaking', { name: String(meeting.speaker.name) }) : ''}</p>
    {meeting.objective && <p dir="auto">{meeting.objective}</p>}
    {decided.length > 0 && <><b>{tr('meeting.decidedSoFar')}</b><ul>{decided.map(d => <li key={d.id} dir="auto">{d.title}</li>)}</ul></>}
    <p className="meeting-fine">{tr('meeting.startAMeetingOrReview')}</p>
   </div>
  </Sheet>}
 </>;
}
