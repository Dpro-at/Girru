import { useEffect, useState } from 'react';
import type { ConversationsController, ProjectOptions, ProjectProposal } from './conversations';
import type { ProjectAsk } from './turns';
import { UiIcon } from './ui-icons';
import { tr, trn } from './i18n';

const folderName = (p: string) => p.split(/[\\/]/).filter(Boolean).at(-1) ?? p;

/** Plain words for who reads a project: "Every agent", "Main Agent and Coder", "Main Agent and 3 others". */
export function readersLine(readers: readonly { name: string }[], everyone: boolean): string {
  if (everyone || !readers.length) return tr('project.everyAgent');
  if (readers.length <= 3) return readers.length === 1 ? readers[0].name : tr('project.namesAndLast', { names: readers.slice(0, -1).map(r => r.name).join(', '), last: readers.at(-1)!.name });
  return tr('project.namesAndOthers', { names: readers.slice(0, 2).map(r => r.name).join(', '), count: readers.length - 2 });
}

/** The owner's choices on the card (ids), from the proposal. */
type Draft = { name: string; description: string; departments: string[]; readers: string[] };
const draftOf = (p: ProjectProposal): Draft => ({ name: p.name, description: p.description, departments: p.departments.map(d => d.id), readers: p.everyone ? [] : p.readers.map(r => r.id) });

/**
 * PROJECT-CHAT-01: "Make this project?" under the agent's reply. It reads the folder's proposal
 * (nothing is made) and shows name, description, departments and readers. Confirm makes the
 * project through the same owner route as New project; Edit opens the fields here; Cancel
 * leaves everything as it was.
 */
export function ProjectProposalCard({ controller, ask }: { controller: ConversationsController; ask: ProjectAsk }) {
  const [proposal, setProposal] = useState<ProjectProposal | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [options, setOptions] = useState<ProjectOptions | null>(null);
  const [state, setState] = useState<'open' | 'editing' | 'saving' | 'made' | 'cancelled'>('open');
  const key = JSON.stringify(ask);
  useEffect(() => {
    let live = true;
    void controller.proposeProject({ folder: ask.folder, name: ask.name, description: ask.description, departments: ask.departments ? [...ask.departments] : undefined, readers: ask.readers ? [...ask.readers] : undefined }).then(p => {
      if (!live) return;
      if (typeof p === 'string') setError(p); else { setProposal(p); setDraft(draftOf(p)); }
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller, key]);
  const edit = async () => {
    setState('editing');
    if (!options) setOptions(await controller.projectOptions());
  };
  const confirm = async () => {
    if (!proposal || !draft) return;
    setState('saving'); setError('');
    const err = await controller.createProject({ folder: proposal.folder, name: draft.name, description: draft.description, departments: draft.departments, readers: draft.readers }, { stay: true });
    if (err) { setError(err); setState('open'); return; }
    setState('made');
  };
  if (state === 'made') return <p className="moment-line"><UiIcon name="check" size={12}/>{trn('project.madeTheProjectChangeIt', { name: draft?.name })}</p>;
  if (state === 'cancelled') return <p className="moment-line"><UiIcon name="close" size={12}/>{tr('project.noProjectWasMade')}</p>;
  if (!proposal || !draft) return error ? <p className="moment-line" role="status"><UiIcon name="alert" size={12}/>{error}</p> : <p className="moment-line"><UiIcon name="folder" size={12}/>{trn('project.reading', { folderName: folderName(ask.folder) })}</p>;
  if (proposal.existing) return <p className="moment-line"><UiIcon name="folder" size={12}/>{trn('project.isAlreadyTheProject', { folderName: folderName(proposal.folder), name: proposal.existing.name })}</p>;
  const deptName = (id: string) => (options?.departments ?? proposal.departments).find(d => d.id === id)?.name ?? id;
  const shownReaders = draft.readers.length ? draft.readers.map(id => ({ name: (options?.agents ?? proposal.readers).find(a => a.id === id)?.name ?? id })) : [];
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter(x => x !== id) : [...list, id]);
  return <div className="cp-offer project-offer" role="group" aria-label={tr('project.makeThisProject')}>
    <b>{tr('project.makeThisProject2')}</b>
    {state === 'editing' && options
      ? <div className="project-offer-fields">
        <label className="sheet-field"><span>{tr('project.name')}</span><input value={draft.name} maxLength={80} onChange={e => setDraft({ ...draft, name: e.target.value })}/></label>
        <label className="sheet-field"><span>{tr('project.description')}</span><textarea rows={2} value={draft.description} maxLength={500} onChange={e => setDraft({ ...draft, description: e.target.value })}/></label>
        <fieldset className="project-offer-picks"><legend>{tr('project.departmentsTheFirstIsWhere')}</legend>
          {options.departments.map(d => <label key={d.id}><input type="checkbox" checked={draft.departments.includes(d.id)} onChange={() => setDraft({ ...draft, departments: toggle(draft.departments, d.id) })}/>{d.name}</label>)}</fieldset>
        <fieldset className="project-offer-picks"><legend>{tr('project.whoMayReadItNone')}</legend>
          {options.agents.map(a => <label key={a.id}><input type="checkbox" checked={draft.readers.includes(a.id)} onChange={() => setDraft({ ...draft, readers: toggle(draft.readers, a.id) })}/>{a.name}</label>)}</fieldset>
      </div>
      : <dl className="project-offer-facts">
        <dt>{tr('project.name')}</dt><dd dir="auto">{draft.name}</dd>
        <dt>{tr('project.folder')}</dt><dd dir="ltr" title={proposal.folder}>{proposal.folder}</dd>
        {draft.description && <><dt>{tr('project.about')}</dt><dd dir="auto">{draft.description}</dd></>}
        <dt>{tr('project.departments')}</dt><dd>{draft.departments.length ? draft.departments.map(deptName).join(', ') : tr('project.general')}</dd>
        <dt>{tr('project.readers')}</dt><dd>{readersLine(shownReaders, !draft.readers.length)}</dd>
      </dl>}
    {proposal.unknown.length > 0 && <span className="cp-note">{trn('project.notInThisWorkspaceLeft', { join: proposal.unknown.join(', ') })}</span>}
    <span className="cp-offer-actions">
      <button type="button" className="primary" disabled={state === 'saving' || !draft.name.trim()} onClick={() => void confirm()}>{state === 'saving' ? tr('project.making') : tr('project.confirm')}</button>
      {state !== 'editing' && <button type="button" className="cp-soft" title={tr('project.changeTheNameDescriptionDepartments')} onClick={() => void edit()}><UiIcon name="pencil" size={12}/>{tr('project.edit')}</button>}
      <button type="button" className="cp-soft" title={tr('project.makeNoProject')} onClick={() => setState('cancelled')}>{tr('project.cancel')}</button>
    </span>
    {error && <p role="alert" className="cp-note">{error}</p>}
  </div>;
}
