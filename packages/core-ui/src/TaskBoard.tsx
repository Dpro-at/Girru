import {ComputerCardStatus, useComputerOverview} from './ComputerDevices';
import { AgentFace } from './AgentFace';
import {ComputerTaskRequest} from './ComputerTaskRequest';
import {ContextMenu, useMenu} from './desktop-ui';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { DragEvent, ReactNode } from 'react';
import {createPortal} from 'react-dom';
import {footerSections} from './footer-prefs';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import { cardTypeLabel, cardsIn, matches, priorityLabel, repeatWords } from './board';
import type { BoardColor, BoardController, BoardSummary, Card, CardType, Column } from './board';
import { Icon } from './icons';
import { CalendarView, TableView, ViewSwitch, WorkloadView } from './BoardViews';
import { TaskFileMark, TaskHandoffMark } from './BoardTaskFile';
import { TaskPage } from './BoardTaskPage';
import type { MemoryTarget } from './BoardTaskLinks';
import type { BoardView } from './BoardViews';
import { tr, trn } from './i18n';

const DRAG_TYPE = 'application/x-dpro-card';

const kindLabel = { company: 'Whole company', department: 'Department', shared: 'Shared' } as const;
const typeMark: Record<CardType, UiIconName> = {task:'check',idea:'sun',bug:'alert',milestone:'pin',request:'message'};
const colorLabel: Record<BoardColor, string> = { get blue() { return tr('task-board.colorBlue'); }, get green() { return tr('task-board.colorGreen'); }, get orange() { return tr('task-board.colorOrange'); }, get red() { return tr('task-board.colorRed'); }, get purple() { return tr('task-board.colorPurple'); }, get pink() { return tr('task-board.colorPink'); }, get teal() { return tr('task-board.colorTeal'); }, get gray() { return tr('task-board.colorGray'); } };

/** The company's boards: a list of boards (company, per department, shared), the open board's columns, and a card panel. */
/** FOOTER-FULL-01: Board's Work group at the top of its sidebar: Runs and Reports, the sections that moved into Board. */
export type BoardWorkPlace={id:'runs'|'reports';run:()=>void};
export function TaskBoard({controller,active=false,onOpenChat,onOpenMemory,onShowSession,sidebarSlot,work}:{/** An outside conversation, in Runs. */onShowSession?:(id:string)=>void;controller:BoardController;active?:boolean;onOpenChat?:(id:string)=>void;onOpenMemory?:(to:MemoryTarget)=>void;sidebarSlot?:HTMLElement|null;work?:BoardWorkPlace[]}){
 const s=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 const [mode,setMode]=useState<'board'|'new'|'settings'|'column'|'task'>('board'),[view,setView]=useState<BoardView>('board'),[menu,setMenu]=useState(false),[filters,setFilters]=useState(false),[newColumn,setNewColumn]=useState(''),[title,setTitle]=useState(''),[target,setTarget]=useState('');
 const search=useRef<HTMLInputElement>(null),popup=useRef<HTMLDivElement>(null),commentDrafts=useRef(new Map<string,string>());
 useEffect(()=>{if(!s.owner)commentDrafts.current.clear();},[s.owner]);
 const busy=s.phase==='loading'||s.phase==='saving',departments=[...new Set(s.cards.flatMap(c=>c.departments))].sort(),openCard=s.cards.find(c=>c.id===s.open);
 // TASKLOG-01: the projects whose task files fill this board, the apps that worked on its tasks.
 const fileProjects=[...new Set(s.cards.flatMap(c=>c.taskFile?[c.taskFile.projectName]:[]))].sort(),fileProblems=s.cards.filter(c=>c.taskFile?.problem).length,apps=[...new Set(s.cards.flatMap(c=>c.taskFile?.apps??[]))].sort();
 useEffect(()=>{if(active&&s.owner&&!controller.hasUnsavedDraft())void controller.load(s.boardId);},[active,s.owner,controller]);
 useEffect(()=>{if(!menu)return;const close=(e:PointerEvent)=>{if(!popup.current?.contains(e.target as Node))setMenu(false);};document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close);},[menu]);
 const rail=<BoardRail work={work} controller={controller} onNew={()=>setMode('new')} onPick={id=>{setMode('board');void controller.openBoard(id);}} busy={busy}/>;
 return <section aria-label={tr('task-board.taskBoard')} className={`board board-desktop ${openCard?'board-page-open':''} ${sidebarSlot?'board-portal':''}`} data-color={s.meta?.color} onKeyDown={e=>{if(!active)return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();search.current?.focus();}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='n'){e.preventDefault();setMode('task');}if(e.key==='Escape')setMenu(false);}}>
 {sidebarSlot?(active?createPortal(rail,sidebarSlot):null):rail}
 <div className="board-main">{openCard&&s.draft?<TaskPage key={openCard.id} card={openCard} controller={controller} busy={busy} onOpenChat={onOpenChat} onOpenMemory={onOpenMemory} onShowSession={onShowSession} draftCache={commentDrafts.current} onBack={()=>controller.closeCard()}/>:<><header className="board-commandbar"><span className="board-swatch" data-color={s.meta?.color} aria-hidden="true"/><h2>{s.name||tr('task-board.boards')}</h2>{fileProjects.length>0&&<span className="task-file-board" title={tr('task-board.tasksOnThisBoardCome', { join: String(fileProjects.join(', ')) })}><UiIcon name="file" size={13}/>{trn('task-board.taskFile', { join: fileProjects.join(', ') })}{fileProblems>0&&<span className="task-file-badge" title={tr('task-board.tasksHaveALineTo', { fileProblems: String(fileProblems) })}>{fileProblems}</span>}</span>}<span className="dk-segmented board-kind" role="group" aria-label={tr('task-board.showTasks')}>{(['all','tasks','scheduled'] as const).map(k=><button key={k} type="button" aria-pressed={(s.filter.kind??'all')===k} onClick={()=>controller.setFilter({kind:k})}>{k==='all'?tr('task-board.all'):k==='tasks'?tr('task-board.tasks'):tr('task-board.scheduled')}</button>)}</span><label className="mcp-search"><UiIcon name="search" size={14}/><input ref={search} type="search" aria-label={tr('task-board.searchCards')} placeholder={tr('task-board.searchTasks')} value={s.filter.text} onChange={e=>controller.setFilter({text:e.target.value})}/></label><ViewSwitch view={view} onChange={setView}/><button className={openCard?'':'primary'} disabled={busy||!s.columns.length} onClick={()=>{setTitle('');setTarget(s.columns[0]?.id??'');setMode('task');}}><UiIcon name="plus" size={16}/>{tr('task-board.newTask')}</button><button className="mcp-command" aria-label={tr('task-board.filterTasks')} title={tr('task-board.filterTasksByAgentDepartment')} aria-pressed={filters} onClick={()=>setFilters(v=>!v)}><UiIcon name="sliders" size={17}/></button><div className="mcp-menu" ref={popup}><button className="mcp-command" aria-label={tr('task-board.boardActions')} title={tr('task-board.boardActions')} aria-expanded={menu} onClick={()=>setMenu(v=>!v)}><UiIcon name="more" size={18}/></button>{menu&&<div role="menu"><button role="menuitem" disabled={busy} onClick={()=>{setMode('new');setMenu(false);}}>{tr('task-board.newBoard')}</button><button role="menuitem" disabled={busy||!s.boardId} onClick={()=>{setMode('column');setMenu(false);}}>{tr('task-board.addColumn')}</button><button role="menuitem" disabled={busy||!s.meta} onClick={()=>{setMode('settings');setMenu(false);}}>{tr('task-board.boardSettings')}</button><button role="menuitem" disabled={busy} onClick={()=>{setMenu(false);void controller.load(s.boardId);}}>{tr('task-board.reloadBoard')}</button><button role="menuitem" onClick={()=>{setMenu(false);controller.setFilter({text:'',agent:'',department:''});}}>{tr('task-board.clearFilters')}</button></div>}</div></header>
 {filters&&<div className="board-filterbar" role="search"><label>{tr('task-board.assignedAgent')}<select aria-label={tr('task-board.filterByAgent')} value={s.filter.agent} onChange={e=>controller.setFilter({agent:e.target.value})}><option value="">{tr('task-board.allAgents')}</option>{s.agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>{tr('task-board.department')}<select aria-label={tr('task-board.filterByDepartment')} value={s.filter.department} onChange={e=>controller.setFilter({department:e.target.value})}><option value="">{tr('task-board.allDepartments')}</option>{departments.map(d=><option key={d}>{d}</option>)}</select></label>{apps.length>0&&<label>{tr('task-board.app')}<select aria-label={tr('task-board.filterByApp')} value={s.filter.app??''} onChange={e=>controller.setFilter({app:e.target.value})}><option value="">{tr('task-board.allApps')}</option>{apps.map(a=><option key={a}>{a}</option>)}</select></label>}<button onClick={()=>controller.setFilter({agent:'',department:'',app:''})}>{tr('task-board.clearFilters')}</button></div>}
 {(s.notice||s.phase==='loading')&&<p role="status" className="board-notice">{s.notice??tr('task-board.readingTheBoard')}</p>}
 {s.boardId&&<RelatedTasks controller={controller}/>}
 {!s.boardId?<div className="mcp-empty"><UiIcon name="board" size={28}/><p>{s.owner?tr('task-board.openABoardToOrganise'):tr('task-board.onlyTheOwnerCanUse')}</p>{s.owner&&<button disabled={busy} onClick={()=>void controller.load()}>{tr('task-board.openTheBoards')}</button>}</div>:<div className="board-view-content" id="board-view-content" role="tabpanel" aria-labelledby={`board-view-${view}`}>{view==='board'&&<div className="board-columns">{s.columns.filter(col=>col.name!=='To sort'||s.cards.some(c=>c.columnId===col.id)).map(col=><BoardColumn key={col.id} col={col} controller={controller} busy={busy}/>)}{!s.columns.length&&<div className="mcp-empty"><p>{tr('task-board.addAColumnToStart')}</p><button onClick={()=>setMode('column')}>{tr('task-board.addColumn2')}</button></div>}</div>}{view==='table'&&<TableView controller={controller} busy={busy}/>}{view==='calendar'&&<CalendarView controller={controller}/>}{view==='workload'&&<WorkloadView controller={controller}/>}</div>}
 </>}</div>
 {mode!=='board'&&<BoardSheet title={mode==='new'?tr('task-board.newBoard2'):mode==='settings'?tr('task-board.boardSettings2'):mode==='column'?tr('task-board.addColumn2'):tr('task-board.newTask')} onClose={()=>{if(!busy)setMode('board');}}>{mode==='new'?<NewBoardForm controller={controller} busy={busy} onDone={()=>setMode('board')}/>:mode==='settings'&&s.meta?<BoardSettings controller={controller} busy={busy} onDone={()=>setMode('board')}/>:mode==='column'?<form className="board-form" onSubmit={e=>{e.preventDefault();void controller.addColumn(newColumn).then(ok=>{if(ok){setNewColumn('');setMode('board');}});}}><label>{tr('task-board.columnName')}<input autoFocus value={newColumn} maxLength={60} onChange={e=>setNewColumn(e.target.value)}/></label><button className="primary" disabled={busy||!newColumn.trim()}>{tr('task-board.addColumn2')}</button>{s.notice&&<p role="status">{s.notice}</p>}</form>:<form className="board-form" onSubmit={e=>{e.preventDefault();void controller.addCard(target||s.columns[0]?.id,title).then(ok=>{if(ok){setTitle('');setMode('board');}});}}><label>{tr('task-board.taskTitle')}<input autoFocus value={title} maxLength={200} onChange={e=>setTitle(e.target.value)} placeholder={tr('task-board.whatNeedsToBeDone')}/></label><label>{tr('task-board.status')}<select value={target||s.columns[0]?.id} onChange={e=>setTarget(e.target.value)}>{s.columns.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><p className="fine-print">{tr('task-board.createTheTaskThenOpen')}</p><button className="primary" disabled={busy||!title.trim()||!s.columns.length}>{tr('task-board.createTask')}</button>{s.notice&&<p role="status">{s.notice}</p>}</form>}</BoardSheet>}
 </section>;
}
function RelatedTasks({controller}:{controller:BoardController}){
 const s=controller.getSnapshot(),[query,setQuery]=useState('');const rows=(s.overview?.tasks??[]).filter(t=>`${t.title} ${t.boardName} ${t.status}`.toLowerCase().includes(query.trim().toLowerCase()));
 return <details className="board-related" open={s.meta?.kind==='company'}><summary><UiIcon name="board" size={14}/>{s.meta?.kind==='company'?tr('task-board.acrossDepartments'):tr('task-board.relatedDepartmentTasks')}<button className="tool" aria-label={tr('task-board.refreshRelatedTasks')} title={tr('task-board.refreshRelatedTasks')} disabled={s.phase==='loading'||s.phase==='saving'} onClick={e=>{e.preventDefault();e.stopPropagation();void controller.refreshOverview();}}><UiIcon name="reconnect" size={14}/></button></summary><div><p>{tr('task-board.opensTheOriginalTaskAnd')}</p>{s.overviewError?<p role="status">{tr('task-board.relatedTasksCouldNotBe')}</p>:!s.overview?<p role="status">{tr('task-board.readingRelatedTasks')}</p>:<>{s.overview.tasks.length>8&&<input type="search" aria-label={tr('task-board.searchRelatedTasks')} placeholder={tr('task-board.searchRelatedTasks')} value={query} onChange={e=>setQuery(e.target.value)}/>}<ul>{rows.map(t=><li key={t.cardId}><button onClick={()=>void controller.reveal(t.boardId,t.cardId)}><strong>{t.title}</strong><span>{t.boardName} · {t.status}</span></button></li>)}</ul>{!rows.length&&<p>{query?tr('task-board.noRelatedTasksMatch'):s.meta?.kind==='company'?tr('task-board.tasksFromDepartmentAndShared'):tr('task-board.tasksLinkedToThisDepartment')}</p>}{s.overview.limited&&<p>{trn('task-board.showingTheLatest500Of', { total: s.overview.total })}</p>}</>}</div></details>;
}
function BoardSheet({title,children,onClose}:{title:string;children:ReactNode;onClose:()=>void}){const dialog=useRef<HTMLDialogElement>(null);useEffect(()=>{dialog.current?.showModal();return()=>dialog.current?.close();},[]);return <dialog ref={dialog} className="mcp-sheet board-sheet" aria-label={title} onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();onClose();}}><header><h2>{title}</h2><button className="tool" aria-label={tr('task-board.close', { title: String(title) })} onClick={onClose}><UiIcon name="close" size={17}/></button></header><div className="mcp-sheet-body">{children}</div></dialog>;}

/** Boards grouped: whole company, each department, shared by departments. */
function BoardRail({ controller, onNew, onPick, busy, work }: { controller: BoardController; onNew: () => void; onPick: (id: string) => void; busy: boolean; work?: BoardWorkPlace[] }) {
  const s = controller.getSnapshot();
  const company = s.boards.filter(b => b.kind === 'company');
  const past=s.boards.filter(b=>b.managedDepartment&&b.departmentActive===false);
  const byDep = new Map<string, BoardSummary[]>();
  for (const b of s.boards.filter(x => x.kind === 'department'&&x.departmentActive!==false)) byDep.set(b.departments[0], [...(byDep.get(b.departments[0]) ?? []), b]);
  const shared = s.boards.filter(b => b.kind === 'shared');
  const item = (b: BoardSummary) => <li key={b.id}>
    <button type="button" className="board-rail-item" aria-current={b.id === s.boardId ? 'page' : undefined} disabled={busy} onClick={() => onPick(b.id)} title={b.description || b.name}>
      <span className="board-swatch small" data-color={b.color} aria-hidden="true"/><span className="board-rail-name">{b.name.charAt(0).toUpperCase()+b.name.slice(1)}</span>{(b.toSort??0)>0&&<span className="task-file-badge" title={tr('task-board.tasksFromProjectFilesWait', { toSort: String(b.toSort) })}>{b.toSort}</span>}{b.cards>0&&<span className="board-count">{b.cards}</span>}
    </button>
  </li>;
  return <nav className="board-rail" aria-label={tr('task-board.boards')}>
    <button type="button" className="board-new" disabled={busy} onClick={onNew}><UiIcon name="plus" size={15}/>{tr('task-board.newBoard2')}</button>
    {!!work?.length && <><p className="board-rail-label">{tr('task-board.work')}</p><ul className="board-work">{work.map(w => <li key={w.id}><button type="button" className="board-rail-item" data-place={w.id} onClick={w.run}><UiIcon name={footerSections[w.id].icon} size={14}/><span className="board-rail-name">{footerSections[w.id].label}</span></button></li>)}</ul></>}
    {company.length > 0 && <><p className="board-rail-label">{tr('task-board.wholeCompany')}</p><ul>{company.map(item)}</ul></>}
    {[...byDep.keys()].sort().map(dep => <div key={dep}><p className="board-rail-label">{dep}</p><ul>{byDep.get(dep)!.map(item)}</ul></div>)}
    {shared.length > 0 && <><p className="board-rail-label">{tr('task-board.sharedByDepartments')}</p><ul>{shared.map(item)}</ul></>}{past.length>0&&<><p className="board-rail-label">{tr('task-board.pastDepartments')}</p><ul>{past.map(item)}</ul></>}
  </nav>;
}

function ColorPicker({ value, onChange, colors }: { value: BoardColor; onChange: (c: BoardColor) => void; colors: readonly BoardColor[] }) {
  return <div className="board-colors" role="radiogroup" aria-label={tr('task-board.boardColour')}>{colors.map(c =>
    <label key={c} className="board-color" title={colorLabel[c]}>
      <input type="radio" name="board-color" aria-label={colorLabel[c]} checked={value === c} onChange={() => onChange(c)}/>
      <span className="board-swatch" data-color={c} aria-hidden="true"/>
    </label>)}
  </div>;
}

function DepartmentsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [dep, setDep] = useState('');
  const add = () => { const d = dep.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase(); if (d && !value.includes(d) && value.length < 12) onChange([...value, d]); setDep(''); };
  return <div className="board-panel-deps">
    <span className="board-chips">{value.map(x => <span key={x} className="board-chip">{x} <button type="button" aria-label={tr('task-board.remove', { x: String(x) })} onClick={() => onChange(value.filter(v => v !== x))}><UiIcon name="close" size={13}/></button></span>)}
      {value.length === 0 && <span className="fine-print">{tr('task-board.noneTheBoardIsFor')}</span>}</span>
    <div className="board-inline"><input aria-label={tr('task-board.addADepartment')} placeholder={tr('task-board.eGMarketing')} maxLength={64} value={dep} onChange={e => setDep(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}/><button type="button" disabled={!dep.trim()} onClick={add}>{tr('task-board.add')}</button></div>
  </div>;
}

function NewBoardForm({ controller, busy, onDone }: { controller: BoardController; busy: boolean; onDone: () => void }) {
  const s = controller.getSnapshot();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [template, setTemplate] = useState(s.templates[0]?.id ?? 'kanban');
  const [color, setColor] = useState<BoardColor>('blue');
  const [deps, setDeps] = useState<string[]>([]);
  return <form className="board-form" aria-label={tr('task-board.newBoard2')} onSubmit={e => { e.preventDefault(); void controller.createBoard({ name, description, template, color, departments: deps }).then(ok => { if (ok) onDone(); }); }}>
    <h2>{tr('task-board.newBoard2')}</h2>
    {s.notice && <p role="status" className="board-notice">{s.notice}</p>}
    <label>{tr('task-board.name')}<input value={name} maxLength={80} placeholder={tr('task-board.eGMarketingContent')} onChange={e => setName(e.target.value)}/></label>
    <label>{trn('task-board.description', { small: <small className="fine-print">(optional)</small> })}<input value={description} maxLength={500} onChange={e => setDescription(e.target.value)}/></label>
    <fieldset className="board-templates"><legend>{tr('task-board.startFromATemplate')}</legend>
      {s.templates.map(t => <label key={t.id} className="board-template" data-on={template === t.id || undefined}>
        <input type="radio" name="board-template" checked={template === t.id} onChange={() => setTemplate(t.id)}/>
        <span><strong>{t.name}</strong><small>{t.description}</small><span className="board-template-cols">{t.columns.map(c => <span key={c}>{c}</span>)}</span></span>
      </label>)}
    </fieldset>
    <fieldset className="board-fieldset"><legend>{tr('task-board.colour')}</legend><ColorPicker value={color} onChange={setColor} colors={s.colors}/></fieldset>
    <fieldset className="board-fieldset"><legend>{tr('task-board.departments')}</legend><p className="fine-print">{tr('task-board.oneDepartmentMakesItThat')}</p><DepartmentsInput value={deps} onChange={setDeps}/></fieldset>
    <div className="hire-actions"><button type="submit" className="primary" disabled={busy || !name.trim()}>{tr('task-board.createBoard')}</button><button type="button" disabled={busy} onClick={onDone}>{tr('task-board.cancel')}</button></div>
  </form>;
}

function BoardSettings({ controller, busy, onDone }: { controller: BoardController; busy: boolean; onDone: () => void }) {
  const m = controller.getSnapshot().meta!;
  const colors = controller.getSnapshot().colors;
  const [name, setName] = useState(m.name);
  const [description, setDescription] = useState(m.description);
  const [color, setColor] = useState<BoardColor>(m.color);
  const [deps, setDeps] = useState<string[]>([...m.departments]);
  const [confirmArchive, setConfirmArchive] = useState(false);
  return <form className="board-form" aria-label={tr('task-board.boardSettings2')} onSubmit={e => { e.preventDefault(); void controller.updateBoard({ name, description, color, departments: deps }).then(ok => { if (ok) onDone(); }); }}>
    <h2>{tr('task-board.boardSettings2')}</h2>
    {controller.getSnapshot().notice && <p role="status" className="board-notice">{controller.getSnapshot().notice}</p>}
    <label>{tr('task-board.name')}<input value={name} maxLength={80} onChange={e => setName(e.target.value)}/></label>
    <label>{tr('task-board.description2')}<input value={description} maxLength={500} onChange={e => setDescription(e.target.value)}/></label>
    <fieldset className="board-fieldset"><legend>{tr('task-board.colour')}</legend><ColorPicker value={color} onChange={setColor} colors={colors}/></fieldset>
    <fieldset className="board-fieldset" disabled={m.managedDepartment}><legend>{tr('task-board.departments')}</legend>{m.managedDepartment&&<p className="fine-print">{tr('task-board.linkedToTheCompanyDepartment')}</p>}<DepartmentsInput value={deps} onChange={setDeps}/></fieldset>
    <div className="hire-actions"><button type="submit" className="primary" disabled={busy}>{tr('task-board.save')}</button><button type="button" disabled={busy} onClick={onDone}>{tr('task-board.cancel')}</button></div>
    <fieldset className="board-fieldset danger"><legend>{tr('task-board.archiveThisBoard')}</legend>
      <p className="fine-print">{tr('task-board.theBoardAndItsCards')}</p>
      <label className="check"><input type="checkbox" checked={confirmArchive} onChange={e => setConfirmArchive(e.target.checked)}/> {trn('task-board.iWantToArchive', { name: m.name })}</label>
      <button type="button" disabled={busy || !confirmArchive} onClick={() => void controller.updateBoard({ archived: true }).then(ok => { if (ok) onDone(); })}>{tr('task-board.archiveBoard')}</button>
    </fieldset>
  </form>;
}

function BoardColumn({ col, controller, busy }: { col: Column; controller: BoardController; busy: boolean }) {
  const s = controller.getSnapshot();
  const cards = cardsIn(s.cards, col.id).filter(c => matches(c, s.filter));
  const [title, setTitle] = useState('');
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const drop = (e: DragEvent, before: string | null) => {
    e.preventDefault(); e.stopPropagation(); setOver(false);
    const id = e.dataTransfer.getData(DRAG_TYPE);
    if (id) void controller.move(id, col.id, before);
  };
  return <section className="board-column" aria-label={col.name} data-over={over || undefined}
    onDragOver={e => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={e => drop(e, null)}>
    <header className="board-column-head">
      {renaming === null
        ? <><h3>{col.name}</h3><span className="board-count">{cards.length}</span>
          <button type="button" className="board-ghost" aria-label={tr('task-board.rename', { name: String(col.name) })} disabled={busy} onClick={() => setRenaming(col.name)}><UiIcon name="pencil" size={13}/></button></>
        : <form className="board-rename" onSubmit={e => { e.preventDefault(); void controller.renameColumn(col.id, renaming).then(ok => { if (ok) setRenaming(null); }); }}>
          <input aria-label={tr('task-board.columnName')} value={renaming} maxLength={60} autoFocus onChange={e => setRenaming(e.target.value)}/>
          <button type="submit" disabled={busy}>{tr('task-board.save')}</button><button type="button" onClick={() => setRenaming(null)}>{tr('task-board.cancel')}</button>
        </form>}
    </header>
    <ol className="board-cards">
      {cards.map(card => <li key={card.id} onDragOver={e => { if (e.dataTransfer.types.includes(DRAG_TYPE)) e.preventDefault(); }} onDrop={e => drop(e, card.id)}>
        <CardTile card={card} controller={controller}/>
      </li>)}
    </ol>
    {adding
      ? <form className="board-new-card" onSubmit={e => { e.preventDefault(); const text = title; if (!text.trim()) return;
        // Clear at once so the next title can be typed while this one saves; put it back if it was not added.
        setTitle(''); void controller.addCard(col.id, text).then(ok => { if (!ok) setTitle(cur => cur || text); }); }}>
        <input aria-label={tr('task-board.newCardIn', { name: String(col.name) })} placeholder={tr('task-board.whatNeedsToBeDone2')} maxLength={200} value={title} autoFocus
          onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit(); } if (e.key === 'Escape') setAdding(false); }}/>
        <div className="board-new-actions"><button type="submit" className="primary" disabled={busy || !title.trim()}>{tr('task-board.addCard')}</button><button type="button" onClick={() => { setAdding(false); setTitle(''); }}>{tr('task-board.cancel')}</button></div>
      </form>
      : <button type="button" className="board-add-card" disabled={busy} onClick={() => setAdding(true)}><UiIcon name="plus" size={14}/>{tr('task-board.addTask')}</button>}
  </section>;
}

function CardTile({ card, controller }: { card: Card; controller: BoardController }) {
  const overdue = card.dueDate !== null && card.dueDate < new Date().toISOString().slice(0, 10);
  // CP5: right-click › Send to computer opens the one Send a task sheet with this card and its title.
  const menu = useMenu();
  const computers = useComputerOverview();
  const [sending, setSending] = useState(false);
  const canSend = !!computers?.devices.some(d => d.state !== 'revoked') && (!!computers.configured || computers.testOnly);
  const boardId = controller.getSnapshot().boardId;
  return <article className="board-card" data-priority={card.priority} data-repeat={card.repeat ? true : undefined} draggable
    onDragStart={e => { e.dataTransfer.setData(DRAG_TYPE, card.id); e.dataTransfer.effectAllowed = 'move'; }}
    onContextMenu={e => menu.at(e, [
      { label: tr('task-board.open'), icon: 'open', shortcut: '↩', run: () => void controller.openCard(card.id) },
      ...(canSend && boardId ? [{ label: tr('task-board.sendToComputer'), icon: 'send' as const, run: () => setSending(true) }] : []),
    ])}>
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
    {sending && boardId && <ComputerTaskRequest client={controller.client} card={{ boardId, cardId: card.id, cardVersion: card.version }} title={card.description ? `${card.title}\n\n${card.description}`.slice(0, 8000) : card.title} openNow onClosed={() => setSending(false)}/>}
    {card.cover && <span className="board-cover" data-color={card.cover} aria-hidden="true"/>}
    <button type="button" className="board-card-open" onClick={() => void controller.openCard(card.id)} aria-label={tr('task-board.open2', { toLowerCase: String(cardTypeLabel[card.type].toLowerCase()), title: String(card.title) })}>
      {card.labels.length > 0 && <span className="board-labels">{card.labels.map(id => { const l = controller.getSnapshot().labels.find(x => x.id === id); return l ? <span key={id} className="board-label" data-color={l.color}>{l.name}</span> : null; })}</span>}
      {card.departments.length > 0 && <span className="board-chips">{card.departments.map(d => <span key={d} className="board-chip">{d}</span>)}</span>}
      <span className="board-card-title">{card.type !== 'task' && <span className={`board-type t-${card.type}`} title={cardTypeLabel[card.type]}><UiIcon name={typeMark[card.type]} size={13}/> {cardTypeLabel[card.type]}</span>}{card.title}</span>
      <ComputerCardStatus sessionId={card.conversationId} cardId={card.id}/><span className="board-card-meta">
        {card.priority !== 'normal' && <span className={`board-priority p-${card.priority}`}>{priorityLabel[card.priority]}</span>}
        {card.startDate && <span className="board-due">{trn('task-board.from', { startDate: card.startDate })}</span>}
        {card.dueDate && <span className={overdue ? 'board-due overdue' : 'board-due'}>{trn('task-board.due', { dueDate: card.dueDate })}</span>}
        {card.checklist.total > 0 && <span className={card.checklist.done === card.checklist.total ? 'board-check complete' : 'board-check'} aria-label={tr('task-board.checklistOf', { done: String(card.checklist.done), total: String(card.checklist.total) })}><UiIcon name="check" size={12}/>{card.checklist.done}/{card.checklist.total}</span>}
        {card.comments > 0 && <span className="board-comments" aria-label={tr('task-board.commentCount', { count: card.comments })}><Icon name="message-circle"/>{card.comments}</span>}
        {card.taskFile && <TaskFileMark mark={card.taskFile}/>}
        <TaskHandoffMark count={card.handoffCount} blocked={card.blocked}/>
        {card.repeat && <span className="board-repeat" title={card.repeat.paused ? tr('task-board.repeatsPaused') : tr('task-board.repeats', { repeatWords: String(repeatWords(card.repeat)) })}><UiIcon name="refresh" size={11}/>{repeatWords(card.repeat)}{card.repeat.paused ? tr('task-board.paused') : ''}{card.repeat.lastResult === 'failed' ? tr('task-board.lastRunFailed') : ''}</span>}
        <span className="board-avatars">{card.agents.slice(0, 4).map(a => <AgentFace key={a} className="board-avatar" name={controller.agentName(a)} agentId={a} size={24}/>)}
          {card.agents.length > 4 && <span className="board-avatar more">+{card.agents.length - 4}</span>}</span>
      </span>
    </button>
  </article>;
}
