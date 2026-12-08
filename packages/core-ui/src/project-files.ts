// STORE-MAP-01 P6 (boards P6a–P6c): Memory › Coding apps › Project files. One
// row per project folder Girru writes into; the inspector shows each file with
// its version and state. Girru never overwrites a file changed in the folder by
// itself: "Use Girru's version" writes its text and keeps the folder's text as
// a labelled suggestion in Needs you (⌘Z puts it back). Also the task-number
// questions from .girru/tasks.md and the "stays on this computer" switch of
// each memory place (stored only; not shown until a reply path honours it).
// Routes answer 404 while the backend's P6 switch is off;
// the window then says "not available yet".
import { Store, codeOf, ago } from './memory-store';
import type { Requester } from './memory-store';
import type { Place } from './memory-desktop';
import {
  PLACE_SETTINGS_PATH, PROJECT_FILES_NEEDS_PATH, PROJECT_FILES_PATH,
  placeSettingPath, projectFilesActionPath, projectFilesComparePath, projectFilesPath, projectFilesUpdatePath, projectFilesWherePath, taskProblemPath,
} from './project-files-contract.js';
import type { FileCompare, FileState, MemoryWhere, PlaceSettings, UpdatePreview, ProblemAction, ProjectFiles, TaskProblem } from './project-files-contract.js';
import { tr } from './i18n';

export type Missing = 'missing';
export type CompareOpen = Readonly<{ projectId: string; path: string; data: FileCompare | null; busy: boolean }>;
export type ProjectFilesState = Readonly<{
  phase: 'idle' | 'loading' | 'ready' | 'error' | Missing;
  projects: readonly ProjectFiles[]; selected: string | null; query: string; busy: boolean;
  compare: CompareOpen | null;
  problems: readonly TaskProblem[] | null | Missing;
  places: PlaceSettings | null | Missing;
}>;

/** The words and tone of a state chip (board P6a "The states"). */
export const STATE_WORD: Record<FileState, string> = {
  get up_to_date() { return tr('project-files-text.stateUpToDate'); }, get waiting() { return tr('project-files-text.stateWaiting'); }, get changed_in_both() { return tr('project-files-text.stateChangedInBoth'); },
  get folder_not_found() { return tr('project-files-text.stateFolderNotFound'); }, get could_not_write() { return tr('project-files-text.stateCouldNotWrite'); },
};
export const STATE_TONE: Record<FileState, 'ok' | 'mute' | 'warn' | 'bad'> = { up_to_date: 'ok', waiting: 'mute', changed_in_both: 'warn', folder_not_found: 'bad', could_not_write: 'bad' };
/** The language key of the notice for a refusal code. */
const NOTICES: Record<string, string> = {
  not_found: 'project-files-text.noticeNotFound',
  folder_not_found: 'project-files-text.noticeFolderNotFound',
  bad_path: 'project-files-text.noticeBadPath',
  undo_expired: 'project-files-text.noticeUndoExpired',
  could_not_write: 'project-files-text.noticeCouldNotWrite',
  conflict: 'project-files-text.noticeConflict',
  bad_place: 'project-files-text.noticeBadPlace',
  invalid_request: 'project-files-text.nothingChanged',
  invalid_board: 'project-files-text.nothingChanged',
};
/** The task file is the owner's: it has no "Girru version" to compare or write back. */
export const comparable = (path: string) => path !== '.girru/tasks.md';

/** The second line of a project row in plain words. */
export function projectLine(p: ProjectFiles, now = Date.now()): string {
  // MEM-TRUST-01 (B5): with files off Girru writes nothing, so no "Writing…" or "Up to date" for it.
  if (!p.writeFiles && p.state !== 'folder_not_found') return tr('project-files-text.filesNotWritten');
  const changed = p.files.filter(f => f.state === 'changed_in_both').length;
  switch (p.state) {
    case 'folder_not_found': return p.folder ? tr('project-files-text.folderNotFoundAt', { folder: p.folder }) : tr('project-files-text.stateFolderNotFound');
    case 'could_not_write': return tr('project-files-text.triedAndStopped');
    case 'changed_in_both': return tr('project-files-text.changedInBoth', { count: changed || 1 });
    case 'waiting': return tr('project-files-text.writing');
    default: { const a = p.writtenAt ? ago(p.writtenAt, now) : ''; return !p.writeFiles ? tr('project-files-text.filesNotWritten') : a ? (a === 'now' ? tr('project-files-text.writtenJustNow') : tr('project-files-text.writtenAgo', { time: a })) : tr('project-files-text.stateUpToDate'); }
  }
}

/** Projects split into "Needs you", "Up to date" and "Files off" (MEM-TRUST-01 B5), filtered by a search. */
export function groupProjects(projects: readonly ProjectFiles[], query = ''): { needs: ProjectFiles[]; rest: ProjectFiles[]; off: ProjectFiles[] } {
  const q = query.trim().toLowerCase();
  const shown = q ? projects.filter(p => p.name.toLowerCase().includes(q) || (p.folder ?? '').toLowerCase().includes(q)) : [...projects];
  const on = shown.filter(p => p.writeFiles);
  return { needs: on.filter(p => p.needsYou), rest: on.filter(p => !p.needsYou), off: shown.filter(p => !p.writeFiles) };
}

/** The bridge project of a memory project: the same id (projects by id, P3), else the one project with the same name. */
export function bridgeProjectFor(slug: string, name: string, projects: readonly ProjectFiles[]): ProjectFiles | null {
  const same = projects.find(p => p.projectId === slug);
  if (same) return same;
  const named = projects.filter(p => p.name.trim().toLowerCase() === name.trim().toLowerCase());
  return named.length === 1 ? named[0] : null;
}

/** The place-settings key of a Memory window place (null: the place has no switch). */
export function placeKeyOf(place: Place): string | null {
  if (place === 'all') return 'company';
  if (place === 'owner' || place === 'people' || place === 'experience' || place === 'tasks') return place;
  return place.startsWith('project:') ? place : null;
}
/** People stays on this computer unless the owner turned it off; other places go online unless turned on. */
export const staysLocalDefault = (key: string) => key === 'people';

export class ProjectFilesController extends Store<ProjectFilesState> {
  #ticket = 0;
  /** Where short results go (the window's notice). */
  say: (text: string) => void = () => {};
  /** Called when a suggestion was added or withdrawn (Use Girru’s version, its undo), so Needs you reads again. */
  onSuggestions: () => void = () => {};
  constructor(client: Requester) {
    super({ phase: 'idle', projects: [], selected: null, query: '', busy: false, compare: null, problems: null, places: null }, client);
  }

  async load() {
    const t = ++this.#ticket;
    if (this.getSnapshot().phase !== 'ready') this.publish({ phase: 'loading' });
    try {
      const r = await this.req('GET', PROJECT_FILES_PATH);
      if (t !== this.#ticket) return;
      if (r.status === 404) { this.publish({ phase: 'missing', projects: [] }); return; }
      if (r.status !== 200) { this.publish({ phase: 'error' }); return; }
      const projects = (r.body as { projects: ProjectFiles[] }).projects;
      const sel = this.getSnapshot().selected;
      this.publish({ phase: 'ready', projects, selected: sel && projects.some(p => p.projectId === sel) ? sel : projects[0]?.projectId ?? null });
    } catch { if (t === this.#ticket) this.publish({ phase: 'error' }); }
  }
  /** How many projects need the owner (the sidebar badge). */
  needsCount(): number { return this.getSnapshot().projects.filter(p => p.needsYou).length; }
  project(id: string | null): ProjectFiles | null { return id ? this.getSnapshot().projects.find(p => p.projectId === id) ?? null : null; }
  select(selected: string | null) { this.publish({ selected }); }
  setQuery(query: string) { this.publish({ query }); }
  /** Arrow keys: the next or previous project in the shown order. */
  step(by: 1 | -1) {
    const s = this.getSnapshot(); const g = groupProjects(s.projects, s.query); const flat = [...g.needs, ...g.rest, ...g.off];
    if (!flat.length) return;
    const at = flat.findIndex(p => p.projectId === s.selected);
    this.select(flat[Math.max(0, Math.min(flat.length - 1, at < 0 ? 0 : at + by))].projectId);
  }
  private put(p: ProjectFiles) {
    const s = this.getSnapshot();
    const projects = s.projects.some(x => x.projectId === p.projectId) ? s.projects.map(x => x.projectId === p.projectId ? p : x) : [...s.projects, p];
    this.publish({ projects: [...projects].sort((a, b) => Number(b.needsYou) - Number(a.needsYou) || a.name.localeCompare(b.name)) });
  }
  private fail(r: { status: number; body: unknown }, fallback: string) { const code = codeOf(r as never); this.say(r.status === 404 && !code ? tr('project-files-text.notAvailable') : NOTICES[code ?? ''] ? tr(NOTICES[code ?? '']) : fallback); }

  /** S1e: where one memory appears in this project's files; null when it is not there, 'error' when the answer did not come. */
  async where(projectId: string, memoryId: string): Promise<MemoryWhere | null | 'error'> {
    try {
      const r = await this.req('GET', projectFilesWherePath(projectId, memoryId));
      if (r.status === 404) return null;
      if (r.status !== 200) return 'error';
      return (r.body as { where: MemoryWhere }).where ?? null;
    } catch { return 'error'; }
  }

  /** S1e part 2: before -> after for one line of the owner's file (nothing is written); null with a notice when it cannot. */
  async previewUpdate(projectId: string, q: { id: string; path: string; line: number }): Promise<UpdatePreview | null> {
    try {
      const r = await this.req('GET', projectFilesUpdatePath(projectId, q));
      if (r.status !== 200) { this.say((r.body as { error?: string })?.error ?? tr('project-files-text.fileNotRead')); return null; }
      return (r.body as { preview: UpdatePreview }).preview;
    } catch { this.say(tr('project-files-text.fileNotReadOffline')); return null; }
  }
  /** S1e part 2: writes the previewed line; returns the Undo token, or null with a notice. */
  async applyUpdate(projectId: string, id: string, p: UpdatePreview): Promise<string | null> {
    this.publish({ busy: true });
    try {
      const r = await this.req('POST', projectFilesUpdatePath(projectId), { id, path: p.path, line: p.line, previewHash: p.previewHash });
      this.publish({ busy: false });
      if (r.status !== 200) { this.say((r.body as { error?: string })?.error ?? tr('project-files-text.fileNotChanged')); return null; }
      return (r.body as { undo: string }).undo;
    } catch { this.publish({ busy: false }); this.say(tr('project-files-text.fileNotChangedOffline')); return null; }
  }
  /** S1e part 2: puts the file back (Undo). */
  async undoUpdate(projectId: string, token: string): Promise<boolean> {
    try { const r = await this.req('POST', `${projectFilesUpdatePath(projectId)}/undo`, { undo: token }); return r.status === 200; } catch { return false; }
  }

  /** ⌘R: write the files again (a file changed in both stays as it is). */
  async rewrite(id: string): Promise<boolean> {
    this.publish({ busy: true });
    try {
      const r = await this.req('POST', projectFilesActionPath(id, 'rewrite'));
      this.publish({ busy: false });
      if (r.status !== 200) { this.fail(r, tr('project-files-text.filesNotWrittenAction')); return false; }
      const p = (r.body as { project: ProjectFiles }).project; this.put(p);
      this.say(p.state === 'changed_in_both' ? tr('project-files-text.writtenAgainWaits') : p.needsYou ? tr('project-files-text.stillCouldNot') : tr('project-files-text.wroteAgain', { name: p.name }));
      return true;
    } catch { this.publish({ busy: false }); this.say(tr('project-files-text.filesNotWrittenOffline')); return false; }
  }

  async openCompare(projectId: string, path: string) {
    this.publish({ compare: { projectId, path, data: null, busy: true } });
    try {
      const r = await this.req('GET', projectFilesComparePath(projectId, path));
      if (this.getSnapshot().compare?.path !== path) return;
      if (r.status !== 200) { this.publish({ compare: null }); this.fail(r, tr('project-files-text.versionsNotRead')); return; }
      this.publish({ compare: { projectId, path, data: r.body as FileCompare, busy: false } });
    } catch { this.publish({ compare: null }); this.say(tr('project-files-text.versionsNotReadOffline')); }
  }
  closeCompare() { this.publish({ compare: null }); }

  /** Writes Girru's version; the folder's text becomes a suggestion. Returns the undo token. */
  async useGirru(projectId: string, path: string): Promise<string | null> {
    this.publish({ busy: true });
    try {
      const r = await this.req('POST', projectFilesActionPath(projectId, 'use-girru'), { path });
      this.publish({ busy: false });
      if (r.status !== 200) { this.fail(r, tr('project-files-text.girruNotWritten')); return null; }
      const out = r.body as { project: ProjectFiles; undo: string };
      this.put(out.project); this.publish({ compare: null }); this.onSuggestions();
      return out.undo;
    } catch { this.publish({ busy: false }); this.say(tr('project-files-text.girruNotWrittenOffline')); return null; }
  }
  /** Puts the folder's text back and withdraws the suggestion (409 when the file changed since). */
  async undo(projectId: string, undo: string): Promise<boolean> {
    try {
      const r = await this.req('POST', projectFilesActionPath(projectId, 'undo'), { undo });
      if (r.status !== 200) { this.fail(r, tr('project-files-text.notPutBack')); return false; }
      this.put((r.body as { project: ProjectFiles }).project); this.onSuggestions();
      return true;
    } catch { return false; }
  }

  /** "Write project files" and "Company facts reach coding apps" (both reversible with ⌘Z). */
  async setProject(projectId: string, patch: { writeFiles?: boolean; companyFacts?: boolean }): Promise<boolean> {
    this.publish({ busy: true });
    try {
      const r = await this.req('PATCH', projectFilesPath(projectId), patch);
      this.publish({ busy: false });
      if (r.status !== 200) { this.fail(r, tr('project-files-text.switchNotChanged')); return false; }
      this.put((r.body as { project: ProjectFiles }).project);
      return true;
    } catch { this.publish({ busy: false }); this.say(tr('project-files-text.switchNotChangedOffline')); return false; }
  }

  // ---- Needs you: task numbers in .girru/tasks.md ----
  async loadProblems() {
    try {
      const r = await this.req('GET', PROJECT_FILES_NEEDS_PATH);
      this.publish({ problems: r.status === 200 ? (r.body as { items: TaskProblem[] }).items : r.status === 404 ? 'missing' : null });
    } catch { this.publish({ problems: null }); }
  }
  problemCount(): number { const p = this.getSnapshot().problems; return Array.isArray(p) ? p.length : 0; }
  async solve(problem: TaskProblem, action: ProblemAction): Promise<boolean> {
    this.publish({ busy: true });
    try {
      const r = await this.req('POST', taskProblemPath(problem.id), { action });
      this.publish({ busy: false });
      if (r.status !== 200) { this.fail(r, tr('project-files-text.nothingChanged')); return false; }
      const p = this.getSnapshot().problems;
      if (Array.isArray(p)) this.publish({ problems: p.filter(x => x.id !== problem.id) });
      this.say(action === 'leave' ? tr('project-files-text.leftAsIs', { number: problem.number }) : action === 'new_task' ? tr('project-files-text.secondIsNewTask', { number: problem.number }) : tr('project-files-text.addedAsNewTask', { number: problem.number }));
      return true;
    } catch { this.publish({ busy: false }); this.say(tr('project-files-text.nothingChangedOffline')); return false; }
  }

  // ---- "Stays on this computer" per memory place ----
  async loadPlaces() {
    try {
      const r = await this.req('GET', PLACE_SETTINGS_PATH);
      this.publish({ places: r.status === 200 ? (r.body as { places: PlaceSettings }).places : r.status === 404 ? 'missing' : null });
    } catch { this.publish({ places: null }); }
  }
  staysLocal(key: string): boolean {
    const p = this.getSnapshot().places;
    return p && p !== 'missing' && p[key] ? p[key].staysLocal : staysLocalDefault(key);
  }
  async setStaysLocal(key: string, staysLocal: boolean): Promise<boolean> {
    try {
      const r = await this.req('PUT', placeSettingPath(key), { staysLocal });
      if (r.status !== 200) { this.fail(r, tr('project-files-text.switchNotChanged')); return false; }
      const p = this.getSnapshot().places;
      this.publish({ places: { ...(p && p !== 'missing' ? p : {}), [key]: { staysLocal: (r.body as { staysLocal: boolean }).staysLocal } } });
      return true;
    } catch { this.say(tr('project-files-text.switchNotChangedOffline')); return false; }
  }
}
