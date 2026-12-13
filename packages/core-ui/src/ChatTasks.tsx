// CHAT-TASKS-01 (CH14, Mohamed 2026-12-02): the chat's tasks live in the side panel's Tasks tab (Details · Tasks ·
// Changes · Files). A task is one reply's plan; its id is the reply. The tab shows the task now (its steps as they
// tick, who does each, what waits for you), other work running in this chat, and the tasks it finished (folded, D4).
// In the conversation a task is one line; clicking it opens this tab on that task. Sessions this chat started are
// listed too, marked "from" (D2). The tab never opens by itself when a plan starts; it gets a dot (D1).
import { createContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { rtlText } from './ChatMoments';
import { duration, planOf, type PlanStep, type Turn } from './turns';
import { UiIcon, type UiIconName } from './ui-icons';
import { ContextMenu, useMenu, type MenuItem } from './desktop-ui';
import type { SessionClient } from './session';
import { tr, trn } from './i18n';

export type TaskState = 'working' | 'waits' | 'done' | 'stopped';
export type TaskView = Readonly<{ id: string; title: string; who: string; state: TaskState; steps: readonly PlanStep[]; done: number; total: number; from?: string; chatId?: string }>;
const short = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 120);

/** The tasks of this chat's replies, newest first; the open task waits for you when something waits in the chat. */
/** CHAT-AUTO-LINE-01: true for a user turn Girru wrote itself, never the owner's words. */
/**
 * Owner 2026-12-08: in the Tasks tab every card (task or board card) is one closed line; a click opens it and closes
 * the one that was open. The tab shares which one is open with the board cards through this context.
 */
export const OpenCardContext = createContext<{ open: string | null; toggle: (id: string) => void } | null>(null);

export function automaticAsk(runId: string | null | undefined, content: string): boolean {
  return !!runId?.startsWith('auto-') || content.startsWith('I decided the waiting approval.') || content.startsWith('Continue the interrupted work');
}
export function tasksOfTurns(turns: readonly Turn[], who: (agentId?: string) => string, waits = 0): TaskView[] {
  const out: TaskView[] = [];
  let asked = '';
  for (const t of turns) {
    // A turn Girru started by itself (auto-continue, a wake note, an approval decided) is not the owner's ask.
    if (t.role === 'user') { if (!automaticAsk(t.runId, t.content)) asked = t.content; continue; }
    const steps = planOf(t);
    if (!steps?.length) continue;
    const main = steps.filter(s => !s.parent);
    const closed = main.filter(s => s.status === 'done' || s.status === 'skipped').length;
    const state: TaskState = closed === main.length && t.status !== 'running' ? 'done' : t.status === 'running' ? 'working' : 'stopped';
    out.push({ id: t.key, title: short(asked) || short(main[0]?.title ?? tr('chat.task2')), who: who(t.agentId), state, steps, done: main.filter(s => s.status === 'done').length, total: main.length });
  }
  const open = [...out].reverse().find(t => t.state !== 'done');
  return out.map(t => (t === open && waits > 0 ? { ...t, state: 'waits' as const } : t)).reverse();
}

/** The task's words for its line in the chat and its head: "4 of 8 · Working now: Run it". */
export function taskSummary(t: TaskView): string {
  const now = t.steps.find(s => s.status === 'active' && s.parent) ?? t.steps.find(s => s.status === 'active');
  const where = tr('chat.stepsOfTotal', { done: t.done, total: t.total });
  if (t.state === 'waits') return tr('chat.stepsWaitsForYou', { where });
  if (t.state === 'done') return tr('chat.stepsDone', { where });
  if (t.state === 'stopped') return tr('chat.stepsStopped', { where });
  return now ? tr('chat.stepsWorkingNow', { where, step: now.title }) : where;
}

/** Plain text of a plan, for Copy as a checklist. */
export function checklistText(t: TaskView): string {
  return [t.title, ...t.steps.map(s => `${s.parent ? '  ' : ''}- [${s.status === 'done' ? 'x' : s.status === 'skipped' ? '-' : ' '}] ${s.title}`)].join('\n');
}

const STEP_WORDS: Record<PlanStep['status'], string> = { pending: 'chat.stepWaiting', active: 'chat.stepWorkingNow', done: 'chat.done', skipped: 'chat.stepSkipped' };
function StepDot({ status, waits }: { status: PlanStep['status']; waits?: boolean }) {
  if (waits) return <span className="task-dot" data-state="you" aria-hidden="true"/>;
  // CHAT-TIDY-01: a neutral spinning ring for the step working now (no colour).
  if (status === 'active') return <span className="task-dot" data-state="active" aria-hidden="true"/>;
  return <span className="task-dot" data-state={status} aria-hidden="true">{status === 'done' ? <UiIcon name="check" size={10}/> : status === 'skipped' ? <UiIcon name="close" size={9}/> : null}</span>;
}

/** CH14b-1: the task as one line in the reply. Click (or Enter) opens the Tasks tab on it. */
export function TaskLine({ task, onOpen }: { task: TaskView; onOpen?: (id: string) => void }) {
  return <button type="button" className="task-line moment-line" data-state={task.state} onClick={() => onOpen?.(task.id)} title={tr('chat.openInTasksT')}>
    <StepDot status={task.state === 'working' ? 'active' : task.state === 'done' ? 'done' : 'pending'} waits={task.state === 'waits'}/>
    <span className="task-line-title" dir="auto">{task.title}</span><span className="task-line-sum">{taskSummary(task)}</span>
  </button>;
}

/**
 * CHAT-TIDY-01 RT1 (D1, D3; Mohamed 2026-12-13): the task as a quiet card right under the agent's message — one row
 * per step (tick done, spinning ring now, white ring when it waits for you, dashed ring later), no colours. When the
 * reply has ended and every step is closed it folds to one line "Done · 5 steps · 6 min ›" that opens again.
 */
export function StepCard({ task, live, ms, onOpen, askSlot }: { task: TaskView; live: boolean; ms?: number | null; onOpen?: (id: string) => void; /** D2: receives the place under the waiting step where the ask shows. */ askSlot?: (el: HTMLElement | null) => void }) {
  const [open, setOpen] = useState(false);
  if (!live && task.state === 'done' && !open) {
    const parts = [tr('chat.stepCardDone', { count: task.total }), ms ? duration(ms) : ''].filter(Boolean).join(' · ');
    return <button type="button" className="step-card step-card-fold" aria-expanded={false} onClick={() => setOpen(true)} title={tr('chat.stepCardShow')}>
      <StepDot status="done"/><span>{parts}</span><UiIcon name="chevron" size={11}/>
    </button>;
  }
  // CHAT-TIDY-01: Arabic steps read from the right, marks included (like the question card).
  return <section className="step-card" dir={task.steps?.[0] && rtlText(String(task.steps[0].title)) ? 'rtl' : undefined} data-state={task.state} aria-label={tr('chat.task', { title: String(task.title) })}>
    <ol className="step-card-list">{task.steps.map((s, i) => {
      const waits = task.state === 'waits' && s.status === 'active';
      return <li key={i} data-state={waits ? 'you' : s.status} data-sub={s.parent !== undefined || undefined}>
        <StepDot status={s.status} waits={waits}/><span className="step-card-title" dir="auto">{s.title}</span>
        {waits ? <span className="step-card-who">{tr('chat.stepCardNeedsYou')}</span> : s.status === 'active' && !s.parent ? <span className="step-card-who">{task.who}</span> : null}
        {waits && live && askSlot && <div className="step-card-ask" ref={askSlot}/>}
      </li>;
    })}</ol>
    {(onOpen || open) && <span className="step-card-foot">
      {open && <button type="button" className="link-button" onClick={() => setOpen(false)}>{tr('chat.stepCardFold')}</button>}
      {onOpen && <button type="button" className="link-button" onClick={() => onOpen(task.id)} title={tr('chat.openInTasksT')}>{tr('chat.stepCardOpenTab')}</button>}
    </span>}
  </section>;
}

/** The Tasks tab. `focus` = a task id to show selected (from a task line). */
export function ChatTasksPanel({ tasks, focus, running, ended, memory, board, onGoTo, onDraft, onStop, onAddToBoard, onOpenSession }: {
  tasks: readonly TaskView[]; focus?: { id: string; n: number } | null;
  /** Other work running in this chat now: hand-offs, coding apps, sessions it started (with Stop). */
  running?: readonly { id: string; name: string; about: string; icon?: UiIconName; onStop?: () => void; onOpen?: () => void }[];
  /** CHAT-BG-01 (CH15): how many runs of this chat ended; opens Runs filtered to this chat. Hidden while both are 0. */
  ended?: { finished: number; failed: number; onOpen?: () => void };
  /** MEM-SIDE-01 (CH15): memory work of this chat — notes it saved and notes that wait for the owner. Hidden when empty. */
  memory?: { learned: number; waiting: readonly { id: string; text: string }[]; onCheck?: () => void };
  /** The board card(s) this chat made, shown at the top of the tab. */
  board?: ReactNode;
  onGoTo?: (id: string) => void; onDraft?: (text: string) => void; onStop?: () => void; onAddToBoard?: () => void; onOpenSession?: (chatId: string) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [step, setStep] = useState<number | null>(null);
  const [doneOpen, setDoneOpen] = useState(false);
  const [hideFinished, setHideFinished] = useState(false);
  const menu = useMenu();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { if (focus) { setSelected(focus.id); setStep(null); if (tasks.find(t => t.id === focus.id)?.state === 'done') setDoneOpen(true); } }, [focus?.n]);
  const now = tasks.filter(t => t.state !== 'done' && !t.from);
  const others = tasks.filter(t => t.state !== 'done' && t.from);
  const done = tasks.filter(t => t.state === 'done');
  const current = selected;
  const copy = (text: string) => { void navigator.clipboard?.writeText(text).catch(() => {}); };
  const taskItems = (t: TaskView, s?: PlanStep): MenuItem[] => [
    { label: tr('chat.copyAsAChecklist'), icon: 'copy', run: () => copy(checklistText(t)) },
    ...(onGoTo && !t.from ? [{ label: tr('chat.goToItInThe'), icon: 'chevron' as const, shortcut: 'Enter', run: () => onGoTo(t.id) }] : []),
    ...(t.from && t.chatId && onOpenSession ? [{ label: tr('chat.openThatChat'), icon: 'chevron' as const, run: () => onOpenSession(t.chatId!) }] : []),
    ...(s && onDraft && t.state !== 'done' && s.status !== 'done' && s.status !== 'skipped' ? [{ label: tr('chat.skipThisStep'), icon: 'close' as const, run: () => onDraft(`Skip this step: ${s.title}`) }] : []),
    { label: hideFinished ? tr('chat.showFinishedSteps') : tr('chat.hideFinishedSteps'), icon: 'list', run: () => setHideFinished(v => !v) },
    ...(onStop && t.state === 'working' && !t.from ? ['sep' as const, { label: tr('chat.stopTheTask'), icon: 'stop' as const, danger: true, run: onStop }] : []),
  ];
  // ↑ ↓ move between the steps of the selected task, Enter shows the step, Esc goes back.
  const keys = (e: React.KeyboardEvent, t: TaskView) => {
    const shown = t.steps.map((s, i) => ({ s, i })).filter(x => !hideFinished || (x.s.status !== 'done' && x.s.status !== 'skipped'));
    const at = shown.findIndex(x => x.i === step);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = shown[Math.max(0, Math.min(shown.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) setStep(n.i); }
    else if (e.key === 'Escape' && step !== null) { e.preventDefault(); e.stopPropagation(); setStep(null); }
  };
  const card = (t: TaskView) => {
    const open = t.id === current;
    const steps = t.steps.map((s, i) => ({ s, i })).filter(x => !hideFinished || (x.s.status !== 'done' && x.s.status !== 'skipped'));
    return <section key={t.id} className="task-card" data-state={t.state} data-open={open || undefined} aria-label={tr('chat.task', { title: String(t.title) })} onContextMenu={e => menu.at(e, taskItems(t))}>
      <button type="button" className="task-card-head" aria-expanded={open} title={t.title} onClick={() => { setSelected(open ? null : t.id); setStep(null); }}>
        <StepDot status={t.state === 'working' ? 'active' : t.state === 'done' ? 'done' : 'pending'} waits={t.state === 'waits'}/>
        <span className="task-card-title" dir="auto">{t.from ? <small className="task-from">{trn('chat.from', { from: t.from })} </small> : null}{t.title}</span>
        <span className="task-card-sum">{t.done} of {t.total}</span>
      </button>
      {open && <><p className="task-card-who">{t.who} · {taskSummary(t).split(' · ').slice(1).join(' · ') || tr('chat.notStarted')}</p>
        {t.total > 0 && <span className="task-bar" aria-hidden="true"><span style={{ width: `${Math.round(t.done / t.total * 100)}%` }}/></span>}
        <ol className="task-steps" tabIndex={0} aria-label={tr('chat.steps')} onKeyDown={e => keys(e, t)}>{steps.map(({ s, i }) => {
          const waits = t.state === 'waits' && s.status === 'active';
          return <li key={i} data-state={waits ? 'you' : s.status} data-sub={s.parent ? true : undefined} aria-selected={step === i}
            onClick={() => setStep(step === i ? null : i)} onContextMenu={e => menu.at(e, taskItems(t, s))}>
            <StepDot status={s.status} waits={waits}/><span dir="auto">{s.title}</span>
            {step === i && <div className="task-step-detail" role="status">{waits ? tr('chat.needsYouAnOkOr') : `${tr(STEP_WORDS[s.status])} · ${t.who}`}
              {onGoTo && !t.from && <button type="button" className="link-button" onClick={e => { e.stopPropagation(); onGoTo(t.id); }}>{tr('chat.goToItInThe')}</button>}</div>}
          </li>;
        })}</ol></>}
    </section>;
  };
  const endedAny = !!ended && (ended.finished > 0 || ended.failed > 0);
  const memoryAny = !!memory && (memory.learned > 0 || memory.waiting.length > 0);
  const empty = !tasks.length && !running?.length && !board && !endedAny && !memoryAny;
  return <OpenCardContext.Provider value={{ open: selected, toggle: id => { setSelected(v => (v === id ? null : id)); setStep(null); } }}><div className="chat-tasks" ref={list} aria-label={tr('chat.tasks')}>
    {empty && <div className="tasks-empty"><UiIcon name="list" size={22}/><p>{tr('chat.noTasksInThisChat')}</p><small>{tr('chat.whenWorkTakes3Or')}</small>
      {onAddToBoard && <button type="button" className="ghost-action" onClick={onAddToBoard} title={tr('chat.addToBoardB')}>{tr('chat.addToBoard')}</button>}</div>}
    {board}
    {now.length > 0 && <><h3 className="tasks-group">{tr('chat.now')}</h3>{now.map(card)}</>}
    {(running?.length || others.length || endedAny) ? <><h3 className="tasks-group">{tr('chat.runningNow')}</h3>
      {others.map(card)}
      {running?.map(r => <div key={r.id} className="task-running">{r.icon ? <UiIcon name={r.icon} size={13}/> : <span className="task-dot" data-state="active" aria-hidden="true"/>}<span><b>{r.name}</b> · {r.about}</span>
        {r.onOpen && <button type="button" className="link-button" onClick={r.onOpen}>{tr('chat.open')}</button>}
        {r.onStop && <button type="button" className="row-tool" aria-label={tr('chat.stop', { name: String(r.name) })} title={tr('chat.stopOnlyThisPart', { name: String(r.name) })} onClick={r.onStop}><UiIcon name="stop" size={10}/></button>}</div>)}
      {endedAny && <button type="button" className="tasks-ended link-button" disabled={!ended!.onOpen} title={tr('chat.openTheRunsOfThis')} onClick={ended!.onOpen}>
        {tr('chat.runsFinished', { count: ended!.finished })}{ended!.failed > 0 && <> · <span className="tasks-ended-failed">{tr('chat.runsFailed', { count: ended!.failed })}</span></>}</button>}</> : null}
    {memoryAny && <><h3 className="tasks-group"><UiIcon name="brain" size={12}/>{tr('chat.memory')}</h3>
      {memory!.learned > 0 && <p className="task-memory">{tr('chat.notesSavedFromThisChat', { count: memory!.learned })}</p>}
      {memory!.waiting.slice(0, 3).map(w => <div key={w.id} className="task-memory task-memory-waits"><span dir="auto">{tr('chat.waitsForYou')}: “{w.text.slice(0, 90)}”</span>
        {memory!.onCheck && <button type="button" className="link-button" onClick={memory!.onCheck}>{tr('chat.check')}</button>}</div>)}</>}
    {done.length > 0 && <details className="tasks-done" open={doneOpen} onToggle={e => setDoneOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="tasks-group">{trn('chat.doneInThisChat', { length: done.length })}</summary>{done.map(card)}</details>}
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
  </div></OpenCardContext.Provider>;
}

/** D2: the tasks of sessions this chat started (read from the server), marked "from" that session. */
export type ChatRunningRow = { id: string; kind: string; title: string; agentId: string | null; agentName: string | null; app: string | null; startedAt: string; sessionId: string | null; card: boolean };
export type ChatWork = { tasks: TaskView[]; running: ChatRunningRow[]; ended: { finished: number; failed: number } };
const NO_WORK: ChatWork = { tasks: [], running: [], ended: { finished: 0, failed: 0 } };
/** CHAT-BG-01: the tasks of the sessions this chat started, plus what the chat has running now and how many runs ended. */
export async function sessionTasks(client: SessionClient, chatId: string, who: (agentId?: string) => string): Promise<ChatWork> {
  try {
    const r = await client.request({ method: 'GET', path: `/api/chat/conversations/${chatId}/tasks` } as never);
    const body = r.body as { tasks?: unknown; running?: unknown; ended?: { finished?: unknown; failed?: unknown } } | null;
    const tasks = body?.tasks;
    if (r.status !== 200 || !Array.isArray(tasks)) return NO_WORK;
    const running = Array.isArray(body?.running) ? (body!.running as any[]).filter(x => x && typeof x.id === 'string' && typeof x.title === 'string').slice(0, 20).map((x): ChatRunningRow => ({
      id: x.id, kind: String(x.kind ?? ''), title: String(x.title).slice(0, 160), agentId: typeof x.agentId === 'string' ? x.agentId : null, agentName: typeof x.agentName === 'string' ? x.agentName : null,
      app: typeof x.app === 'string' ? x.app : null, startedAt: String(x.startedAt ?? ''), sessionId: typeof x.sessionId === 'string' ? x.sessionId : null, card: x.card === true })) : [];
    const ended = { finished: Number(body?.ended?.finished) || 0, failed: Number(body?.ended?.failed) || 0 };
    return { running, ended, tasks: tasks.filter((t: any) => t && t.chatId !== chatId && typeof t.id === 'string' && Array.isArray(t.steps)).slice(0, 20).map((t: any) => ({
      id: t.id, chatId: t.chatId, from: typeof t.chatTitle === 'string' && t.chatTitle ? t.chatTitle : tr('chat.aSession'), title: String(t.title ?? tr('chat.task2')).slice(0, 120), who: who(t.agentId ?? undefined),
      state: (['working', 'waits', 'done', 'stopped'].includes(t.state) ? t.state : 'stopped') as TaskState, steps: t.steps as PlanStep[], done: Number(t.done) || 0, total: Number(t.total) || 0 })) };
  } catch { return NO_WORK; }
}
