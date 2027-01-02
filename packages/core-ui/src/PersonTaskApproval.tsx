import {useCallback, useEffect, useRef, useState, type ReactNode} from 'react';
import type {SessionClient} from './session';
import {people, peopleWords, type PersonTask} from './ComputerPeople';
import {Avatar} from './desktop-ui';
import {UiIcon} from './ui-icons';
import {tr, trn} from './i18n';

/** A friend whose tasks start in one project without asking. Anything but `active` means their tasks wait again. */
export interface PersonTaskRule {linkId: string; person: {publicId: string; name: string}; project: {id: string; name: string | null}; state: 'active' | 'friend_gone' | 'project_changed'; createdAt: number}
/** Your own projects by name, the one from this computer's task setup, and the friends you always allow. */
export interface TaskSetup {projects: {id: string; name: string}[]; suggestedProjectId: string | null; rules: PersonTaskRule[]}
export const readTaskSetup = async (client: SessionClient): Promise<TaskSetup> => await people(client, {action: 'task-setup'}) as TaskSetup;

interface ViewProps {
  task: PersonTask; setup: TaskSetup | null; projectId: string | null; always: boolean; busy: boolean; notice: string;
  onProject: (id: string) => void; onAlways: (always: boolean) => void; onAllow: () => void; onDecline: () => void; onBack?: () => void; onRetry: () => void;
}

/** Board 4: what the friend asks, the project you pick for it, and for how long you allow it. */
export function TaskApprovalView({task, setup, projectId, always, busy, notice, onProject, onAlways, onAllow, onDecline, onBack, onRetry}: ViewProps) {
  const name = task.person.name, project = setup?.projects.find(p => p.id === projectId) ?? null;
  const choice = (group: string, on: boolean, pick: () => void, icon: ReactNode, title: string, detail?: string, disabled = false) =>
    <label className={on ? 'task-choice is-on' : 'task-choice'}><input type="radio" name={group + task.id} checked={on} disabled={busy || disabled} onChange={pick}/>{icon}<span><b dir="auto">{title}</b>{detail && <small>{detail}</small>}</span></label>;
  return <section className="task-approval" aria-label={tr('inbox-tasks.taskFrom', {name})}>
    <header><Avatar person name={name} size={32}/><span><b>{trn('inbox-tasks.taskFrom', {name: <bdi>{name}</bdi>})}</b><small>{tr('inbox-tasks.friend')}</small></span>
      {onBack && <button type="button" disabled={busy} onClick={onBack}>{tr('inbox-tasks.back')}</button>}</header>
    <div><h4>{trn('inbox-tasks.asksFor', {name: <bdi>{name}</bdi>})}</h4><p className="task-approval-text" dir="auto">{task.text}</p></div>
    <fieldset><legend>{tr('inbox-tasks.chooseProject')}</legend>
      {!setup ? <p className="fine-print" role="status">{notice ? <button type="button" onClick={onRetry}>{tr('inbox-tasks.tryAgain')}</button> : tr('inbox-tasks.readingProjects')}</p>
        : !setup.projects.length ? <p className="fine-print">{tr('inbox-tasks.noProjects')}</p>
        : <div className="task-choices is-projects">{setup.projects.map(p => <div key={p.id}>{choice('project-', p.id === projectId, () => onProject(p.id), <UiIcon name="folder" size={15}/>, p.name)}</div>)}</div>}
      <p className="fine-print">{tr('inbox-tasks.onlyYouChoose')}</p>
    </fieldset>
    <fieldset><legend>{tr('inbox-tasks.permission')}</legend>
      <div className="task-choices">
        {choice('permission-', !always, () => onAlways(false), <UiIcon name="check" size={15}/>, tr('inbox-tasks.allowOnce'), tr('inbox-tasks.justThisTask'))}
        {choice('permission-', always, () => onAlways(true), <UiIcon name="refresh" size={15}/>, tr('inbox-tasks.alwaysAllow'), project ? tr('inbox-tasks.onlyIn', {name, project: project.name}) : tr('inbox-tasks.chooseProjectFirst'), !project)}
      </div>
      {always && <p className="fine-print">{tr('inbox-tasks.startsByItself', {name})}</p>}
    </fieldset>
    {notice && <p role="status" className="fine-print">{notice}</p>}
    <footer><button type="button" disabled={busy} onClick={onDecline}>{tr('inbox-tasks.decline')}</button>
      <button type="button" className="primary" disabled={busy || !project} onClick={onAllow}><UiIcon name="check" size={14}/>{always ? tr('inbox-tasks.alwaysAllow') : tr('inbox-tasks.allowOnce')}</button></footer>
  </section>;
}

export function TaskApproval({client, task, onBack, onDone}: {client: SessionClient; task: PersonTask; onBack?: () => void; onDone: (notice: string, sessionId?: string) => void}) {
  const [setup, setSetup] = useState<TaskSetup | null>(null), [picked, setPicked] = useState<string | null>(null), [always, setAlways] = useState(false);
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  const asked = useRef(0), about = useRef(0), acting = useRef(false);
  /** True when the projects on screen are the ones of now. */
  const load = useCallback(async () => {
    const mine = ++asked.current;
    try { const next = await readTaskSetup(client); if (mine !== asked.current) return false; setSetup(next); setNotice(''); return true; }
    catch { if (mine === asked.current) setNotice(tr('inbox-tasks.cannotReadProjects')); return false; }
  }, [client]);
  // A choice is for one task of one person: another task starts from nothing, and late answers for the one before are dropped.
  useEffect(() => {
    acting.current = false; setSetup(null); setPicked(null); setAlways(false); setBusy(false); setNotice('');
    void load();
    return () => { asked.current++; about.current++; };
  }, [load, task.id]);
  const projectId = picked ?? setup?.suggestedProjectId ?? null, name = task.person.name;
  const act = async (allow: boolean) => {
    const project = setup?.projects.find(p => p.id === projectId);
    // Two quick clicks are one answer.
    if (acting.current || allow && !project) return;
    const mine = about.current;
    acting.current = true; setBusy(true); setNotice('');
    try {
      if (!allow) { await people(client, {action: 'decline-task', taskId: task.id}); if (mine === about.current) onDone(tr('computer-people.isToldYouSaidNo', {name})); return; }
      const r = await people(client, {action: 'allow', taskId: task.id, projectId: project!.id, always, confirmed: true});
      if (mine === about.current) onDone(!always ? tr('computer-people.startedInANewChat') : r.always === true ? tr('inbox-tasks.startedAlways', {name, project: project!.name}) : tr('inbox-tasks.alwaysNotSaved'), r.sessionId);
    } catch (e) {
      if (mine !== about.current) return;
      const code = (e as Error).message;
      // The project left in the meantime: show what is here now, and never keep a wider choice for another project.
      // When that cannot be read, the old list stays away and its own notice offers to try again.
      if (code === 'account_people_project_missing') { setSetup(null); setPicked(null); setAlways(false); if (!await load() || mine !== about.current) return; }
      setNotice(peopleWords(code));
    } finally { if (mine === about.current) { acting.current = false; setBusy(false); } }
  };
  // "Always" was chosen for the project that was picked then; another project starts at "once" again.
  return <TaskApprovalView task={task} setup={setup} projectId={projectId} always={always} busy={busy} notice={notice}
    onProject={id => { setPicked(id); setAlways(false); }} onAlways={setAlways} onAllow={() => void act(true)} onDecline={() => void act(false)} onBack={onBack} onRetry={() => { setNotice(''); void load(); }}/>;
}
