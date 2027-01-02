import {useCallback, useEffect, useRef, useState} from 'react';
import type {SessionClient} from './session';
import {IncomingPersonTasks, PersonTaskRow, people, peopleWords, type PersonTask} from './ComputerPeople';
import {readTaskSetup, type PersonTaskRule} from './PersonTaskApproval';
import {Avatar} from './desktop-ui';
import {tr, trn} from './i18n';

const READ_MS = 5000, EARLIER = 20;

/** Tasks from friends in the Inbox: approve, review the answer, and take "Always allow" back. It reads as long as it is mounted, so the page mounts it only while it is on screen. */
export function InboxTasks({client, onOpenChat}: {client: SessionClient; /** Opens a task's own chat; without it the page stays here. */ onOpenChat?: (id: string) => void}) {
  const [tasks, setTasks] = useState<PersonTask[] | null>(null), [rules, setRules] = useState<PersonTaskRule[]>([]), [problem, setProblem] = useState('');
  const asked = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++asked.current;
    try {
      const [list, setup] = await Promise.all([people(client, {action: 'tasks'}), readTaskSetup(client)]);
      if (mine !== asked.current) return;
      setTasks(list.tasks ?? []); setRules(setup.rules ?? []); setProblem('');
    } catch (e) {
      if (mine !== asked.current) return;
      const code = (e as Error).message;
      // Signed out: the tasks belong to the account, so they are not shown. Any other problem keeps what was read.
      if (code === 'account_sign_in_required') { setTasks([]); setRules([]); }
      setProblem(peopleWords(code));
    }
  }, [client]);
  useEffect(() => {
    setTasks(null); setRules([]); setProblem('');
    void refresh();
    const timer = setInterval(() => void refresh(), READ_MS);
    return () => { asked.current++; clearInterval(timer); };
  }, [refresh]);
  // A start that answers after you left this page, or after the account changed, does not pull you into its chat.
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  return <InboxTasksView client={client} tasks={tasks} rules={rules} problem={problem} onChanged={() => { if (here.current) void refresh(); }} onOpenChat={onOpenChat && (id => { if (here.current) onOpenChat(id); })}/>;
}

export function InboxTasksView({client, tasks, rules, problem, onChanged, onOpenChat}: {client: SessionClient; tasks: PersonTask[] | null; rules: PersonTaskRule[]; problem: string; onChanged: () => void; onOpenChat?: (id: string) => void}) {
  const needsYou = (t: PersonTask) => t.direction === 'in' && (t.state === 'waiting' || t.state === 'review');
  const rest = (tasks ?? []).filter(t => !needsYou(t)).slice(0, EARLIER);
  return <section className="inbox-tasks" aria-label={tr('inbox-tasks.tasksFromFriends')}>
    {problem && <p role="status" className="fine-print">{problem}</p>}
    {!tasks && !problem && <p role="status" className="fine-print">{tr('inbox-tasks.readingTasks')}</p>}
    {tasks && !tasks.length && !problem && <p className="fine-print">{tr('inbox-tasks.noTasks')}</p>}
    {/* Always here: it also says what happened to the last one. */}
    <IncomingPersonTasks client={client} tasks={tasks ?? []} onChanged={onChanged} onOpenChat={onOpenChat}/>
    {rest.length > 0 && <><h3>{tr('inbox-tasks.otherTasks')}</h3><div className="computer-list" role="list" aria-label={tr('inbox-tasks.otherTasks')}>{rest.map(t => <PersonTaskRow key={t.direction + t.id} task={t} name={t.person.name} onOpenChat={onOpenChat}/>)}</div></>}
    <AlwaysAllowed client={client} rules={rules} onChanged={onChanged}/>
  </section>;
}

/** Every friend you always allow, with Stop. */
export function AlwaysAllowed({client, rules, onChanged}: {client: SessionClient; rules: PersonTaskRule[]; onChanged: () => void}) {
  const [notice, setNotice] = useState(''), [busy, setBusy] = useState('');
  if (!rules.length && !notice) return null;
  const stop = async (r: PersonTaskRule) => {
    setBusy(r.linkId); setNotice('');
    try { await people(client, {action: 'stop-always', linkId: r.linkId}); setNotice(tr('inbox-tasks.stopped', {name: r.person.name})); onChanged(); }
    catch (e) { setNotice(peopleWords((e as Error).message)); } finally { setBusy(''); }
  };
  return <>
    {rules.length > 0 && <><h3>{tr('inbox-tasks.alwaysAllowed')}</h3><div className="computer-list" role="list" aria-label={tr('inbox-tasks.alwaysAllowed')}>
      {rules.map(r => <div key={r.linkId} className="computer-task" role="listitem"><Avatar person name={r.person.name} size={28}/>
        <span className="computer-task-text"><b>{r.project.name ? trn('inbox-tasks.friendInProject', {name: <bdi>{r.person.name}</bdi>, project: <bdi>{r.project.name}</bdi>}) : r.person.name}</b>
          <small>{r.state === 'active' ? tr('inbox-tasks.ruleActive') : r.state === 'friend_gone' ? tr('inbox-tasks.ruleFriendGone') : tr('inbox-tasks.ruleProjectChanged')}</small></span>
        <span className="computer-task-actions"><button type="button" disabled={busy === r.linkId} onClick={() => void stop(r)}>{tr('inbox-tasks.stop')}</button></span></div>)}
    </div></>}
    {notice && <p role="status" className="fine-print">{notice}</p>}
  </>;
}
