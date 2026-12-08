// STORE-MAP-01 P6 (boards P6a–P6c): Memory › Coding apps › Project files — a
// quiet list of projects ("Needs you" first) and an inspector with each file
// Girru writes, its version and state; the Compare sheet; the project and place
// switches; and the task-number questions shown in Needs you. Shown only while
// the backend's P6 switch is on.
import { OpenInCodeIcon, fileKeys, openFile } from './CodeOpen';
import { codeOpenNotice, finderWord, joinPath, revealFile } from './code-open';
type CodeRequester = Parameters<typeof openFile>[0];
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, RefObject } from 'react';
import { UiIcon } from './ui-icons';
import { IconButton, Sheet, Tile } from './desktop-ui';
import type { MenuItem } from './desktop-ui';
import { canRevealFolder, revealFolder } from './chat-actions';
import { STATE_TONE, STATE_WORD, comparable, groupProjects, projectLine } from './project-files';
import type { ProjectFilesController } from './project-files';
import type { MemoryDesktopController } from './memory-desktop';
import type { FileState, ProjectFiles, TaskProblem } from './project-files-contract.js';
import { tr, trn } from './i18n';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent ?? '');
const mod = isMac ? '⌘' : 'Ctrl+';
const finder = () => (typeof navigator !== 'undefined' && /Win/.test(navigator.platform ?? '') ? tr('memory-project-files.showInExplorer') : tr('memory-project-files.showInFinder'));
const fileName = (path: string) => path.split('/').pop() ?? path;

function useStore<S>(c: { subscribe: (fn: () => void) => () => void; getSnapshot: () => S }): S {
  return useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
}

export function StateChip({ state, off = false }: { state: FileState; off?: boolean }) {
  // MEM-TRUST-01 (B5): files off = nothing is written, whatever Girru would write.
  if (off && state !== 'folder_not_found') return <span className="dk-chip dk-state" data-tone="mute">{tr('memory-project-files.off')}</span>;
  return <span className="dk-chip dk-state" data-tone={STATE_TONE[state]}>{STATE_WORD[state]}</span>;
}

/** The same actions on the toolbar's ⋯ and on a right-click of the project. */
export function projectFilesMenu(c: ProjectFilesController, d: MemoryDesktopController, p: ProjectFiles): MenuItem[] {
  return [
    { label: tr('memory-project-files.writeTheFilesAgain'), icon: 'refresh', shortcut: `${mod}R`, disabled: !p.writeFiles, run: () => void c.rewrite(p.projectId) },
    ...(p.folder && canRevealFolder() ? [{ label: finder(), icon: 'open' as const, run: () => revealFolder(p.folder!) }] : []),
    'sep',
    p.writeFiles ? { label: tr('memory-project-files.stopWritingFiles'), icon: 'close', run: () => void setWrite(c, d, p, false) }
      : { label: tr('memory-project-files.writeProjectFilesAgain'), icon: 'file', run: () => void setWrite(c, d, p, true) },
  ];
}
async function setWrite(c: ProjectFilesController, d: MemoryDesktopController, p: ProjectFiles, on: boolean) {
  if (!(await c.setProject(p.projectId, { writeFiles: on }))) return;
  d.remember(on ? `${p.name} writes its project files again.` : `Stopped writing files for ${p.name}.`, () => c.setProject(p.projectId, { writeFiles: !on }));
}
async function setFacts(c: ProjectFilesController, d: MemoryDesktopController, p: ProjectFiles, on: boolean) {
  if (!(await c.setProject(p.projectId, { companyFacts: on }))) return;
  d.remember(on ? `Coding apps in ${p.name} may read company facts.` : `Company facts stay out of ${p.name}.`, () => c.setProject(p.projectId, { companyFacts: !on }));
}
/** "Use Girru's version": the folder's text becomes a suggestion; ⌘Z puts it back. */
export async function applyGirru(c: ProjectFilesController, d: MemoryDesktopController, p: ProjectFiles, path: string) {
  const undo = await c.useGirru(p.projectId, path);
  if (undo) d.remember(`Used Girru’s version of ${fileName(path)}. The folder’s text waits in Approvals.`, () => c.undo(p.projectId, undo), 'needs');
}

/** The middle list: projects that need you, then the ones up to date. */
export function ProjectFilesView({ c, onMenu, searchRef }: { c: ProjectFilesController; onMenu: (e: ReactMouseEvent, p: ProjectFiles) => void; searchRef?: RefObject<HTMLInputElement | null> }) {
  const s = useStore(c);
  useEffect(() => { if (s.phase === 'idle') void c.load(); }, [c, s.phase]);
  if (s.phase === 'missing') return <div className="dk-empty"><p>{tr('memory-project-files.projectFilesAreNotAvailable')}</p></div>;
  if (s.phase === 'error') return <div className="dk-empty"><p>{tr('memory-project-files.theProjectFilesCouldNot')}</p><button type="button" onClick={() => void c.load()}>{tr('memory-project-files.tryAgain')}</button></div>;
  if (s.phase !== 'ready') return <p className="dk-empty" role="status">{tr('memory-project-files.readingTheProjectFolders')}</p>;
  if (!s.projects.length) return <div className="dk-empty"><UiIcon name="code" size={20}/><p>{tr('memory-project-files.noProjectWritesFilesYet')}</p></div>;
  const g = groupProjects(s.projects, s.query);
  function keys(e: ReactKeyboardEvent) {
    if ((e.target as HTMLElement).closest('input, textarea, select')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); c.step(e.key === 'ArrowDown' ? 1 : -1); }
  }
  const row = (p: ProjectFiles) => <div key={p.projectId} className="dk-row" role="option" aria-selected={s.selected === p.projectId} onClick={() => c.select(p.projectId)}
    onContextMenu={e => { c.select(p.projectId); onMenu(e, p); }}>
    <span className="dk-row-icon"><Tile name={p.name}/></span>
    <span className="dk-row-text"><span className="dk-row-main">{p.name}</span><span className="dk-row-sub" title={p.folder ?? undefined}>{projectLine(p)}</span></span>
    <StateChip state={p.state} off={!p.writeFiles}/>
  </div>;
  return <div className="dk-list" tabIndex={0} role="listbox" aria-label={tr('memory-project-files.projects')} onKeyDown={keys}>
    <div className="dk-pad"><label className="dk-search"><UiIcon name="search" size={13}/><input ref={searchRef} type="search" placeholder={tr('memory-project-files.searchProjects')} aria-label={tr('memory-project-files.searchProjectsF', { mod: String(mod) })} value={s.query} onChange={e => c.setQuery(e.target.value)}/></label></div>
    {g.needs.length > 0 && <section className="dk-list-group"><h3>{tr('memory-project-files.needsYou')}</h3>{g.needs.map(row)}</section>}
    {g.rest.length > 0 && <section className="dk-list-group"><h3>{tr('memory-project-files.upToDate')}</h3>{g.rest.map(row)}</section>}
    {g.off.length > 0 && <section className="dk-list-group"><h3>{tr('memory-project-files.filesOff')}</h3>{g.off.map(row)}</section>}
    {!g.needs.length && !g.rest.length && !g.off.length && <div className="dk-empty"><p>{tr('memory-project-files.noProjectMatches')}</p></div>}
  </div>;
}

/** The inspector of the selected project: each file Girru writes, its version and state. */
export function ProjectFilesInspector({ c, d, project, onMenu, client, onFileMenu }: { c: ProjectFilesController; d: MemoryDesktopController; project: ProjectFiles; onMenu: (e: ReactMouseEvent, p: ProjectFiles) => void;
  /** CODE-OPEN-01: Open in Code for each file (the window's client and right-click menu). */ client?: CodeRequester; onFileMenu?: (e: ReactMouseEvent, path: string) => void }) {
  const s = useStore(c); const p = project;
  const [sel, setSel] = useState<string | null>(null);
  const say = (t: string) => d.say(t);
  const abs = (f: string) => (p.folder ? joinPath(p.folder, f) : null);
  const selected = sel && p.files.some(f => f.path === sel) ? sel : null;
  return <div className="dk-insp">
    <div className="dk-insp-head dk-pf-insp-head"><Tile name={p.name} size={28}/><div className="dk-pf-head"><h3>{p.name}</h3>
      <p className="fine-print" title={p.folder ?? undefined}>{p.folder ? <span className="dk-path">{p.folder}</span> : <span>{tr('memory-project-files.noFolder')}</span>}<span>{p.files.length} {p.files.length === 1 ? 'file' : 'files'} {tr('memory-project-files.girruWrites')}</span></p></div>
      <span className="dk-toolbar-gap"/>
      <IconButton icon="refresh" label={tr('memory-project-files.writeTheFilesAgain')} shortcut={`${mod}R`} disabled={s.busy || !p.writeFiles} onClick={() => void c.rewrite(p.projectId)}/>
      {p.folder && canRevealFolder() && <IconButton icon="open" label={finder()} onClick={() => revealFolder(p.folder!)}/>}
      <IconButton icon="more" label={tr('memory-project-files.moreForThisProject')} onClick={e => onMenu(e, p)}/>
    </div>
    {p.state === 'folder_not_found' && <div className="dk-ask" role="alert"><p>{tr('memory-project-files.theFolderMovedOrThe')}</p>
      <div className="actions"><button type="button" disabled={s.busy} onClick={() => void setWrite(c, d, p, false)}>{tr('memory-project-files.stopWritingFilesForThis')}</button></div></div>}
    {p.state === 'could_not_write' && <div className="dk-ask" role="alert"><p>{tr('memory-project-files.girruTriedSeveralTimesAnd')}</p>
      <div className="actions"><button type="button" className="primary" disabled={s.busy} onClick={() => void c.rewrite(p.projectId)}>{tr('memory-project-files.tryAgain')}</button></div></div>}
    <ul className="dk-pf-files" aria-label={tr('memory-project-files.filesGirruWrites')}>{p.files.map(f => { const path = abs(f.path); return <li key={f.path} data-state={f.state} className="dk-file-row" tabIndex={client && path ? 0 : undefined} aria-selected={selected === f.path || undefined}
      onClick={() => setSel(f.path)} onContextMenu={client && path && onFileMenu ? e => { setSel(f.path); onFileMenu(e, path); } : undefined} onKeyDown={client && path ? e => fileKeys(e, client, path, null, say) : undefined}>
      <span className="dk-row-icon"><UiIcon name="file" size={14}/></span>
      <span className="dk-row-text"><span className="dk-row-main dk-path">{f.path}</span>
        <span className="dk-row-sub">{f.what}{f.state === 'changed_in_both' ? tr('memory-project-files.changedInTheFolderAnd') : f.version !== null ? tr('memory-project-files.version', { version: String(f.version) }) : ''}</span>
        {f.reason && f.state !== 'up_to_date' && <span className="dk-row-sub">{f.reason}</span>}</span>
      {client && path && <OpenInCodeIcon client={client} path={path} say={say}/>}
      <StateChip state={f.state} off={!p.writeFiles}/>
      {f.state === 'changed_in_both' && comparable(f.path) && <span className="actions dk-pf-actions">
        <button type="button" disabled={s.busy} onClick={() => void c.openCompare(p.projectId, f.path)}>{tr('memory-project-files.compare')}</button>
        <button type="button" className="primary" disabled={s.busy} onClick={() => void applyGirru(c, d, p, f.path)}>{tr('memory-project-files.useGirruSVersion')}</button></span>}
    </li>; })}</ul>
    {client && selected && abs(selected) && <div className="actions"><button type="button" onClick={() => void revealFile(client, abs(selected)!).then(r => { const n = r === 'revealed' ? null : codeOpenNotice(r); if (n) say(n); })}>{trn('memory-project-files.showIn', { finderWord: finderWord() })}</button>
      <button type="button" className="primary" onClick={() => void openFile(client, abs(selected)!, null, say)}>{tr('memory-project-files.openInCode')}</button></div>}
    <p className="fine-print">{tr('memory-project-files.everyFileSaysWhichVersion')}</p>
    <ProjectSwitches c={c} d={d} project={p}/>
    <p className="fine-print">{trn('memory-project-files.textOutsideGirruSPart', { mod: mod })}</p>
  </div>;
}

/** Board P6c1: the two switches of a project (also in Memory › Projects › a project). */
export function ProjectSwitches({ c, d, project }: { c: ProjectFilesController; d: MemoryDesktopController; project: ProjectFiles }) {
  const s = useStore(c); const p = project;
  return <section className="dk-pf-switches" aria-label={tr('memory-project-files.codingApps')}>
    <label className="dk-switch"><input type="checkbox" role="switch" checked={p.writeFiles} disabled={s.busy} onChange={e => void setWrite(c, d, p, e.target.checked)}/>
      <span><span>{tr('memory-project-files.writeProjectFiles')}</span><span className="fine-print">{tr('memory-project-files.briefTasksAndTheGirru')}</span></span></label>
    <label className="dk-switch"><input type="checkbox" role="switch" checked={p.companyFacts} disabled={s.busy} onChange={e => void setFacts(c, d, p, e.target.checked)}/>
      <span><span>{tr('memory-project-files.companyFactsReachCodingApps')}</span><span className="fine-print">{tr('memory-project-files.factsAboutYourCompanyNot')}</span></span></label>
    <p className="fine-print">{tr('memory-project-files.offByDefaultAboutYou')}</p>
  </section>;
}

/** Board P6c2: "Stays on this computer" in a memory place's details. Not rendered yet: the backend stores
 *  the setting but no reply path honours it, so the words would promise something untrue. */
export function PlaceSwitch({ c, d, placeKey, name }: { c: ProjectFilesController; d: MemoryDesktopController; placeKey: string; name: string }) {
  const s = useStore(c);
  useEffect(() => { if (s.places === null) void c.loadPlaces(); }, [c]);
  if (s.places === 'missing') return null;
  const on = c.staysLocal(placeKey);
  async function flip(next: boolean) {
    if (!(await c.setStaysLocal(placeKey, next))) return;
    d.remember(next ? `${name} stays on this computer.` : `${name} may be sent to an online model again.`, () => c.setStaysLocal(placeKey, !next));
  }
  return <label className="dk-switch"><input type="checkbox" role="switch" checked={on} disabled={s.places === null} onChange={e => void flip(e.target.checked)}/>
    <span><span>{tr('memory-project-files.staysOnThisComputer')}</span><span className="fine-print">{tr('memory-project-files.neverSentToAnOnline')}</span></span></label>;
}

/** The sheet "AGENTS.md changed in the folder": Girru's text next to the folder's. */
export function CompareSheet({ c, d }: { c: ProjectFilesController; d: MemoryDesktopController }) {
  const s = useStore(c); const cmp = s.compare;
  if (!cmp) return null;
  const p = c.project(cmp.projectId); const name = fileName(cmp.path); const v = cmp.data?.version;
  return <Sheet wide title={tr('memory-project-files.changedInTheFolder', { name: String(name) })} onClose={() => c.closeCompare()}
    actions={<><button type="button" onClick={() => c.closeCompare()}>{tr('memory-project-files.cancel')}</button>
      <button type="button" className="primary" disabled={s.busy || cmp.busy || !p} onClick={() => { if (p) void applyGirru(c, d, p, cmp.path); }}>{tr('memory-project-files.useGirruSVersion')}</button></>}>
    {cmp.busy || !cmp.data ? <p className="dk-empty" role="status">{tr('memory-project-files.readingBothVersions')}</p> : <>
      <p><b>{name}</b>{/^(AGENTS|CLAUDE|GEMINI)\.md$/.test(name) ? tr('memory-project-files.inGirruSPart') : ''} {tr('memory-project-files.wasChangedInTheFolder')}</p>
      <div className="dk-versus">
        <div><span className="fine-print">Girru{v !== null && v !== undefined ? tr('memory-project-files.version2', { v: String(v) }) : ''}</span><pre className="dk-pf-text" dir="auto">{cmp.data.girruText}</pre></div>
        <div data-new><span className="fine-print">{tr('memory-project-files.inTheFolderNow')}</span><pre className="dk-pf-text" dir="auto">{cmp.data.folderText}</pre></div>
      </div>
      <p className="fine-print">{trn('memory-project-files.writesGirruSTextInto', { b: <b>{tr('memory-project-files.useGirruSVersion')}</b> })}</p>
    </>}
  </Sheet>;
}

/** Board P6b1: task-number questions from .girru/tasks.md, one action each. */
export function TaskProblems({ c, client, say }: { c: ProjectFilesController; client?: CodeRequester; say?: (text: string) => void }) {
  const s = useStore(c);
  /** CODE-OPEN-01: the task's line in tasks.md. */
  const at = (q: TaskProblem) => { const folder = c.project(q.projectId)?.folder; return client && say && folder ? <button type="button" className="link-button" onClick={() => void openFile(client, joinPath(folder, q.file), q.line, say)}>{trn('memory-project-files.openInCodeAtLine', { line: q.line })}</button> : null; };
  useEffect(() => { void c.loadProblems(); }, [c]);
  if (!Array.isArray(s.problems) || !s.problems.length) return null;
  return <>{(s.problems as readonly TaskProblem[]).map(q => <article key={q.id} className="dk-question">
    {q.kind === 'duplicate_number' ? <>
      <h3><UiIcon name="check" size={15}/>{trn('memory-project-files.twoTasksInTasksMd', { number: q.number })}</h3>
      <p className="fine-print">{q.projectName} · {q.file}{q.titles.length >= 2 ? <> {trn('memory-project-files.and', { value: q.titles[0], value2: q.titles[1] })}</> : null}{trn('memory-project-files.nothingInTheFileWas', { at: at(q) })}</p>
      <div className="actions"><button type="button" className="primary" disabled={s.busy} onClick={() => void c.solve(q, 'new_task')}>{tr('memory-project-files.makeTheSecondOneA')}</button></div>
    </> : <>
      <h3><UiIcon name="check" size={15}/>{trn('memory-project-files.aTaskInTasksMd', { number: q.number })}</h3>
      <p className="fine-print">{trn('memory-project-files.itWasProbablyCopiedFrom', { projectName: q.projectName, file: q.file, at: at(q) })}</p>
      <div className="actions"><button type="button" disabled={s.busy} onClick={() => void c.solve(q, 'leave')}>{tr('memory-project-files.leaveIt')}</button><button type="button" className="primary" disabled={s.busy} onClick={() => void c.solve(q, 'add_task')}>{tr('memory-project-files.addItAsANew')}</button></div>
    </>}
  </article>)}</>;
}
