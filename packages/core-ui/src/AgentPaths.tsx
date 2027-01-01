// TEAM-FILES-01 (approved boards): the folders an agent may work in, and the files agents are editing now.
import { useEffect, useState } from 'react';
import type { PartDone } from './agent-card';
import type { AgentPathRow, AgentPathsView, FileInUse, PathAccess } from './agent-paths-contract.js';
import { GIVEN_PATHS, RESERVATIONS } from './agent-paths-contract.js';
import { chooseProjectDirectories } from './ChatComposerControls';
import type { ConversationsController } from './conversations';
import { ProjectFolderPicker } from './ProjectFolderPicker';
import { Avatar, IconButton, Sheet } from './desktop-ui';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import type { UiIconName } from './ui-icons';
import { tr } from './i18n';

const SAY: Record<string, string> = { closed_folder: 'agent-paths.closedFolder', not_found: 'agent-paths.noSuchFolder', invalid_path: 'agent-paths.noSuchFolder', not_a_folder: 'agent-paths.noSuchFolder', too_many: 'agent-paths.tooMany' };
const say = (body: unknown) => { const code = (body as { code?: string } | null)?.code ?? ''; return tr(Object.hasOwn(SAY, code) ? SAY[code] : 'agent-paths.notSaved'); };
const parts = (p: string) => p.split(/[\\/]/).filter(Boolean);
export const pathName = (p: string) => parts(p).at(-1) ?? p;
/** Where it is: the folder above, with the home folder written as ~. */
export const placeOf = (p: string) => { const up = p.slice(0, Math.max(1, p.length - pathName(p).length - 1)); return up.replace(/^(?:\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)(?=$|[\\/])/, '~'); };
const request = (client: SessionClient) => async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown) => {
  try { const r = await client.request({ method, path, ...(body === undefined ? {} : { body }) } as never); return { status: r.status, body: r.body as unknown }; }
  catch { return { status: 0, body: null as unknown }; }
};
const accessWord = (a: PathAccess) => tr(a === 'edit' ? 'agent-paths.readAndEdit' : 'agent-paths.read');

function AccessChoice({ value, label, disabled, onChange }: { value: PathAccess | null; label: string; disabled?: boolean; onChange: (a: PathAccess) => void }) {
  return <span className="dk-segmented" role="radiogroup" aria-label={label}>{([['read', 'eye'], ['edit', 'pencil']] as [PathAccess, UiIconName][]).map(([a, icon]) =>
    <button type="button" key={a} role="radio" aria-checked={value === a} disabled={disabled} onClick={() => { if (value !== a) onChange(a); }}><UiIcon name={icon} size={13}/>{accessWord(a)}</button>)}</span>;
}
function Folder({ path, icon, why, children, agent }: { path: string; icon?: UiIconName; why: string; children?: React.ReactNode; agent?: string }) {
  return <li className="ap-row">{agent !== undefined ? <Avatar name={agent} size={26}/> : <UiIcon name="folder" size={18}/>}
    <span className="ap-text"><b dir="auto" title={path}>{agent !== undefined ? `${agent} · ${pathName(path)}` : pathName(path)}</b><small dir="ltr">{placeOf(path)}</small></span>
    <span className="ap-why">{icon && <UiIcon name={icon} size={13}/>}<span dir="auto">{why}</span></span>{children}</li>;
}

/** Agent › Permissions › Paths. The main agent shows its own reach and what it gave to others. */
export function AgentPaths({ client, agentId, name, onDone }: { client: SessionClient; agentId: string; name: string; onDone: PartDone }) {
  const [view, setView] = useState<AgentPathsView | null | undefined>(), [adding, setAdding] = useState(false), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
  const req = request(client), base = `/api/agents/${agentId}/paths`;
  const load = async () => { const r = await req('GET', base); setView(r.status === 200 ? r.body as AgentPathsView : null); };
  useEffect(() => { setView(undefined); setProblem(''); void load(); }, [client, agentId]);
  const act = async (run: () => Promise<{ status: number; body: unknown }>) => {
    setBusy(true); setProblem('');
    const r = await run(); const ok = r.status === 200 || r.status === 201;
    if (!ok) setProblem(say(r.body));
    await load(); setBusy(false); return ok;
  };
  const change = async (row: AgentPathRow, access: PathAccess, undoable = true) => {
    if (await act(() => req('PUT', `${base}/${row.id}`, { access }))) onDone(undoable ? tr('agent-paths.accessChanged', { folder: pathName(row.path), access: accessWord(access) }) : tr('agent.changeUndone'), undoable ? () => change(row, row.access, false) : undefined);
  };
  const take = async (row: AgentPathRow) => {
    // A folder the owner gave can be put back; one given for a task belongs to the main agent's work.
    if (await act(() => req('DELETE', `${base}/${row.id}`))) onDone(tr('agent-paths.taken', { folder: pathName(row.path) }), row.lasting ? async () => { if (await act(() => req('POST', base, { path: row.path, access: row.access }))) onDone(tr('agent.changeUndone')); } : undefined);
  };
  const add = async (path: string, access: PathAccess) => {
    setBusy(true); const r = await req('POST', base, { path, access }); setBusy(false);
    if (r.status !== 201) return say(r.body);
    setAdding(false); await load(); onDone(tr('agent-paths.added', { folder: pathName(path) })); return null;
  };
  const closed = <p className="ag-muted ap-closed"><UiIcon name="lock" size={13}/>{tr('agent-paths.alwaysClosed')}</p>;
  if (view === undefined) return <section className="ag-wide ap-part" aria-label={tr('agent-paths.paths')}><h3>{tr('agent-paths.paths')}</h3><p className="ag-muted" role="status">{tr('agent-paths.reading')}</p></section>;
  if (view === null) return <section className="ag-wide ap-part" aria-label={tr('agent-paths.paths')}><h3>{tr('agent-paths.paths')}</h3><p className="ag-muted" role="status">{tr('agent-paths.couldNotBeRead')} <button type="button" className="link-button" onClick={() => void load()}>{tr('agent.tryAgain')}</button></p></section>;
  if (view.main) return <MainPaths client={client} name={name} onDone={onDone} closed={closed}/>;
  return <section className="ag-wide ap-part" aria-label={tr('agent-paths.paths')}>
    <div className="ag-head-row"><h3>{tr('agent-paths.paths')}</h3><button type="button" className="ap-add" disabled={busy} onClick={() => setAdding(true)}><UiIcon name="plus" size={14}/>{tr('agent-paths.addFolder')}</button></div>
    <p className="ag-muted">{tr('agent-paths.whereItMayWork', { name })}</p>
    {problem && <p className="ag-alert" role="alert">{problem}</p>}
    {view.own.length + view.paths.length > 0 ? <ul className="ap-list">
      {view.own.map(p => <Folder key={p.path} path={p.path} icon="home" why={tr('agent-paths.ownProject')}/>)}
      {view.paths.map(row => <Folder key={row.id} path={row.path} icon={row.lasting ? 'check' : 'clock'} why={row.lasting ? tr('agent-paths.addedByYou') : row.task ? tr('agent-paths.untilTaskEnds', { task: row.task }) : tr('agent-paths.untilWorkEnds')}>
        <AccessChoice value={row.access} label={tr('agent-paths.accessTo', { folder: pathName(row.path) })} disabled={busy} onChange={a => void change(row, a)}/>
        <IconButton icon="close" label={tr('agent-paths.takeAway', { folder: pathName(row.path) })} disabled={busy} onClick={() => void take(row)}/></Folder>)}
    </ul> : <p className="ag-muted">{tr('agent-paths.onlyItsProject')}</p>}
    {closed}
    {adding && <AddFolderSheet client={client} name={name} busy={busy} onClose={() => setAdding(false)} onAdd={add}/>}
  </section>;
}

function MainPaths({ client, name, onDone, closed }: { client: SessionClient; name: string; onDone: PartDone; closed: React.ReactNode }) {
  const [level, setLevel] = useState<'projects' | 'read' | 'change' | null>(null), [given, setGiven] = useState<AgentPathRow[] | null>([]), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
  const req = request(client);
  const load = async () => {
    const [a, b] = await Promise.all([req('GET', '/api/me/mind-reach'), req('GET', GIVEN_PATHS)]);
    if (a.status === 200) setLevel((a.body as { level: 'projects' | 'read' | 'change' }).level);
    setGiven(b.status === 200 ? (b.body as { paths: AgentPathRow[] }).paths : null);
  };
  useEffect(() => { void load(); }, [client]);
  const act = async (run: () => Promise<{ status: number; body: unknown }>) => { setBusy(true); setProblem(''); const r = await run(); if (r.status !== 200) setProblem(say(r.body)); await load(); setBusy(false); return r.status === 200; };
  const reach = async (next: 'projects' | 'read' | 'change', undoable = true) => {
    const before = level;
    if (await act(() => req('PUT', '/api/me/mind-reach', { level: next }))) {
      window.dispatchEvent(new Event('girru:mind-reach'));
      onDone(undoable ? tr('agent-paths.homeChanged', { access: accessWord(next === 'change' ? 'edit' : 'read') }) : tr('agent.changeUndone'), undoable && before ? () => reach(before, false) : undefined);
    }
  };
  return <section className="ag-wide ap-part" aria-label={tr('agent-paths.paths')}>
    <h3>{tr('agent-paths.paths')}</h3>
    {problem && <p className="ag-alert" role="alert">{problem}</p>}
    <ul className="ap-list"><li className="ap-row"><UiIcon name="home" size={18}/><span className="ap-text"><b>{level === 'projects' ? tr('agent-paths.projectsOnly') : tr('agent-paths.everywhere')}</b><small>{tr('agent-paths.noListNeeded')}</small></span>
      <AccessChoice value={level === 'change' ? 'edit' : level === 'read' ? 'read' : null} label={tr('agent-paths.everywhere')} disabled={busy || !level} onChange={a => void reach(a === 'edit' ? 'change' : 'read')}/></li></ul>
    {closed}
    <div className="ag-head-row"><h3>{tr('agent-paths.gaveToOthers')}</h3>{!!given?.length && <button type="button" disabled={busy} onClick={() => void act(() => req('DELETE', GIVEN_PATHS)).then(ok => { if (ok) onDone(tr('agent-paths.allTakenBack')); })}><UiIcon name="undo" size={14}/>{tr('agent-paths.takeAllBack')}</button>}</div>
    {given === null ? <p className="ag-muted" role="status">{tr('agent-paths.couldNotBeRead')} <button type="button" className="link-button" onClick={() => void load()}>{tr('agent.tryAgain')}</button></p>
      : !given.length ? <p className="ag-muted">{tr('agent-paths.gaveNothing', { name })}</p>
      : <ul className="ap-list">{given.map(row => <Folder key={row.id} agent={row.agentName ?? ''} path={row.path} icon="clock" why={row.task ? tr('agent-paths.untilTaskEnds', { task: row.task }) : tr('agent-paths.untilWorkEnds')}>
        <AccessChoice value={row.access} label={tr('agent-paths.accessTo', { folder: pathName(row.path) })} disabled={busy} onChange={a => void act(() => req('PUT', `/api/agents/${row.agentId}/paths/${row.id}`, { access: a }))}/>
        <IconButton icon="close" label={tr('agent-paths.takeAway', { folder: pathName(row.path) })} disabled={busy} onClick={() => void act(() => req('DELETE', `/api/agents/${row.agentId}/paths/${row.id}`)).then(ok => { if (ok) onDone(tr('agent-paths.taken', { folder: pathName(row.path) })); })}/></Folder>)}</ul>}
  </section>;
}

function AddFolderSheet({ client, name, busy, onClose, onAdd }: { client: SessionClient; name: string; busy: boolean; onClose: () => void; onAdd: (path: string, access: PathAccess) => Promise<string | null> }) {
  const [path, setPath] = useState(''), [access, setAccess] = useState<PathAccess>('read'), [problem, setProblem] = useState(''), [browse, setBrowse] = useState(false);
  const req = request(client);
  // The system's folder window in the app; Girru's own folder list in a browser tab.
  const choose = () => { const bridge = (window as unknown as { dproApp?: { chooseProjectFolders?: (o?: { multiple: boolean }) => Promise<string[]> } }).dproApp;
    void chooseProjectDirectories(false, bridge).then(p => { if (p === null) setBrowse(true); else if (p[0]) { setPath(p[0]); setProblem(''); } }).catch(() => setBrowse(true)); };
  const folders = { browseProjectFolders: async (p?: string) => { const r = await req('POST', '/api/chat/project-folders', p ? { path: p } : {}); if (r.status !== 200) throw Error('Folder unavailable'); return r.body; } } as unknown as ConversationsController;
  if (browse) return <ProjectFolderPicker controller={folders} onClose={() => setBrowse(false)} onSelect={p => { setPath(p); setProblem(''); setBrowse(false); }}/>;
  const option = (a: PathAccess, icon: UiIconName, words: string) => <button type="button" role="radio" aria-checked={access === a} className="sa-start" onClick={() => setAccess(a)}><UiIcon name={icon} size={16}/><b>{accessWord(a)}</b><small>{words}</small></button>;
  return <Sheet title={tr('agent-paths.addFolderFor', { name })} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('agent.cancel')}</button><button type="button" className="primary" disabled={!path || busy} onClick={() => void onAdd(path, access).then(p => { if (p) setProblem(p); })}>{tr('agent-paths.addFolder')}</button></>}>
    <div className="sa-sheet">
      <div className="ap-row ap-chosen"><UiIcon name="folder" size={18}/><span className="ap-text"><b dir="auto">{path ? pathName(path) : tr('agent-paths.noFolderYet')}</b>{path && <small dir="ltr">{placeOf(path)}</small>}</span><button type="button" onClick={choose}>{tr('agent-paths.choose')}</button></div>
      <div className="sa-starts ap-access" role="radiogroup" aria-label={tr('agent-paths.access')}>{option('read', 'eye', tr('agent-paths.readWords'))}{option('edit', 'pencil', tr('agent-paths.editWords'))}</div>
      {problem && <p className="ag-alert" role="alert">{problem}</p>}
      <p className="ag-muted">{tr('agent-paths.staysUntil')}</p>
    </div>
  </Sheet>;
}

/** Agent › Files › Files in use: who is editing which file now; Release frees one that is stuck. */
export function FilesInUse({ client, onDone }: { client: SessionClient; onDone: PartDone }) {
  const [files, setFiles] = useState<FileInUse[] | null | undefined>(), [problem, setProblem] = useState('');
  const req = request(client);
  const load = async () => { const r = await req('GET', RESERVATIONS); setFiles(r.status === 200 ? (r.body as { files: FileInUse[] }).files : null); };
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 10_000); return () => clearInterval(t); }, [client]);
  const release = async (f: FileInUse) => { setProblem(''); const r = await req('DELETE', `${RESERVATIONS}/${f.id}`); if (r.status === 200) onDone(tr('agent-paths.released', { file: pathName(f.path) })); else if (r.status !== 404) setProblem(tr('agent-paths.notSaved')); await load(); };
  const since = (at: string) => { const m = Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 60_000)); return m < 1 ? tr('agent-paths.justNow') : tr('agent-paths.minutes', { count: m }); };
  return <section className="ap-part ap-files" aria-label={tr('agent-paths.filesInUse')}><h3>{tr('agent-paths.filesInUse')}</h3>
    {problem && <p className="ag-alert" role="alert">{problem}</p>}
    {files === undefined ? <p className="ag-muted" role="status">{tr('agent-paths.reading')}</p>
      : files === null ? <p className="ag-muted" role="status">{tr('agent-paths.couldNotBeRead')} <button type="button" className="link-button" onClick={() => void load()}>{tr('agent.tryAgain')}</button></p>
      : !files.length ? <p className="ag-muted">{tr('agent-paths.noFileInUse')}</p>
      : <ul className="ap-list">{files.map(f => <li key={f.id} className="ap-row"><UiIcon name="file" size={18}/><span className="ap-text"><b dir="auto" title={f.path}>{pathName(f.path)}</b><small dir="ltr">{placeOf(f.path)}</small></span>
        <span className="ap-who"><Avatar name={f.agentName} size={22}/>{f.agentName}</span><span className="ap-why"><span dir="auto">{f.task}</span></span><small className="ap-time">{since(f.takenAt)}</small>
        <button type="button" title={tr('agent-paths.releaseTip')} onClick={() => void release(f)}><UiIcon name="unlock" size={14}/>{tr('agent-paths.release')}</button></li>)}</ul>}
  </section>;
}
