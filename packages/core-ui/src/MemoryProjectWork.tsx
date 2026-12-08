// MEM-READ-01 MR6: a project's Key files (in its Files tab) and "Where the work stands" (under its memories).
import { useEffect, useState } from 'react';
import { UiIcon } from './ui-icons';
import { ago } from './memory-store';
import type { MemoryScopesController } from './memory-scopes';
import type { PeriodSummary, ProjectDocument, ProjectDocuments } from './memory-pages-contract.js';
import type { MemoryWhere, OwnerFileMatch, ProjectFile, ProjectFiles, UpdatePreview } from './project-files-contract.js';
import type { UiIconName } from './ui-icons';
import { tr, trn } from './i18n';

/** Today / This week / Month: quiet rows made from the handoffs, only when there was work. Read more shows each session's handoff. */
export function WorkStands({ sc, slug }: { sc: MemoryScopesController; slug: string }) {
  const [list, setList] = useState<PeriodSummary[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { let live = true; setList(null); void sc.summaries(slug).then(x => { if (live) setList(x ?? []); }); return () => { live = false; }; }, [sc, slug]);
  if (!list?.length) return null;
  return <section className="dk-list-group dk-work" aria-label={tr('memory.whereTheWorkStands')}><h3>{tr('memory.whereTheWorkStands')}</h3>
    {list.map(s => <article key={s.period} className="dk-work-row">
      <p className="dk-row-title"><UiIcon name="history" size={13}/>{s.label}<span className="fine-print"> · {s.sessions} {s.sessions === 1 ? 'session' : 'sessions'} · {s.sources.join(', ')}</span></p>
      <p className="dk-row-lines">{s.done.length > 0 && <><b>{tr('memory.done2')}</b> {s.done.slice(0, 2).join('; ')}. </>}{s.left.length > 0 && <><b>{tr('memory.left2')}</b> {s.left[0]}. </>}{s.next.length > 0 && <><b>{tr('memory.next2')}</b> {s.next[0]}.</>}</p>
      <button type="button" className="link-button dk-read-more" aria-expanded={open === s.period} onClick={() => setOpen(open === s.period ? null : s.period)}>{open === s.period ? tr('memory.showLess') : tr('memory.readMore')}</button>
      {open === s.period && <ul className="dk-work-sessions">{s.handoffs.map((h, i) => <li key={i}><span className="fine-print">{h.from} · {ago(h.at)}</span>
        {h.done.length > 0 && <p><b>{tr('memory.done')}</b> {h.done.join('; ')}</p>}{h.left.length > 0 && <p><b>{tr('memory.left')}</b> {h.left.join('; ')}</p>}{h.next.length > 0 && <p><b>{tr('memory.next')}</b> {h.next.join('; ')}</p>}</li>)}</ul>}
    </article>)}
    <p className="fine-print">{tr('memory.madeFromTheHandoffsOf')}</p>
  </section>;
}

/** MR8: the file's type as a short badge (PDF, DOC, XLS, PPT, CSV, MD …). */
const TYPE_BADGE: Record<string, string> = { pdf: 'PDF', docx: 'DOC', doc: 'DOC', odt: 'DOC', rtf: 'DOC', xlsx: 'XLS', xls: 'XLS', ods: 'XLS', pptx: 'PPT', ppt: 'PPT', odp: 'PPT', csv: 'CSV', md: 'MD', markdown: 'MD', txt: 'TXT', html: 'HTML', htm: 'HTML', json: 'JSON', yaml: 'YAML', yml: 'YAML', zip: 'ZIP', mdc: 'MD' };
const PLAIN_REASON: Record<string, string> = { encoding: 'memory.notUtf8Text', binary: 'memory.notATextFile' };
/** How Girru read it: "Read · 3 sheets", "Read · 12 pages", or "Not read · why". */
export function readLine(d: ProjectDocument): string {
  if (d.status === 'unreadable') return tr('memory.notReadWhy', { why: PLAIN_REASON[d.reason ?? ''] ? tr(PLAIN_REASON[d.reason ?? '']) : d.reason ?? tr('memory.unreadable') });
  if (d.reason) return tr('memory.readWhy', { why: d.reason });
  return d.pages ? tr('memory.readPages', { count: d.pages }) : tr('memory.readPlain');
}
/** MEM-PANEL-01: when the memory helper last read it ("read last night", "read 3 days ago"). */
export function readWhen(iso: string | null, now = new Date()): string | null {
  if (!iso) return null;
  // The page contract keeps times as UTC without the zone (19 characters); read them as UTC.
  const t = new Date(iso.length === 19 ? `${iso}Z` : iso); if (Number.isNaN(t.getTime())) return null;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(t)) / 86_400_000);
  if (days <= 0) return t.getHours() < 7 ? tr('memory.readLastNight') : tr('memory.readToday');
  if (days === 1) return t.getHours() >= 20 ? tr('memory.readLastNight') : tr('memory.readYesterday');
  return tr('memory.readDaysAgo', { count: days });
}
function DocRow({ d }: { d: ProjectDocument }) {
  const ext = (/\.([a-z0-9]+)$/i.exec(d.path)?.[1] ?? '').toLowerCase();
  return <li className="dk-doc"><span className="dk-doc-type" data-unread={d.status === 'unreadable' || undefined}>{TYPE_BADGE[ext] ?? (ext.slice(0, 4).toUpperCase() || 'FILE')}</span><span className="dk-row-text"><span className="dk-row-main">{d.path}</span>
    <span className="dk-row-sub">{d.purpose ?? readLine(d)}{d.status !== 'unreadable' && readWhen(d.readAt) ? ` · ${readWhen(d.readAt)}` : ''}</span></span>
    <span className="fine-print">{ago(d.updatedAt)}</span></li>;
}

/** Files tab: the files every coding app reads first ("Key files"), then the project's other documents. */
export function ProjectDocumentsList({ sc, slug }: { sc: MemoryScopesController; slug: string }) {
  const [docs, setDocs] = useState<ProjectDocuments | null>(null);
  useEffect(() => { let live = true; setDocs(null); void sc.documents(slug).then(x => { if (live) setDocs(x ?? { key: [], other: [] }); }); return () => { live = false; }; }, [sc, slug]);
  if (!docs || (!docs.key.length && !docs.other.length)) return null;
  return <div className="dk-docs">
    {docs.key.length > 0 && <section className="dk-list-group"><h3>{trn('memory.keyFiles', { length: docs.key.length })}</h3><ul className="dk-doc-list">{docs.key.map(d => <DocRow key={d.path} d={d}/>)}</ul></section>}
    {docs.other.length > 0 && <section className="dk-list-group"><h3>{trn('memory.otherDocuments', { length: docs.other.length })}</h3><ul className="dk-doc-list">{docs.other.map(d => <DocRow key={d.path} d={d}/>)}</ul></section>}
    <p className="fine-print">{tr('memory.keyFilesAreFoundBy')}</p>
  </div>;
}

/** MemorySearchProject S1d: how a memory file Girru writes into the project folder stands, in plain words. */
export function writtenLine(f: Pick<ProjectFile, 'state' | 'version'>): string {
  switch (f.state) {
    case 'up_to_date': return tr('memory.writtenByGirruUpToDate');
    case 'waiting': return tr('memory.writtenByGirruWaiting');
    case 'changed_in_both': return tr('memory.changedInTheFolderToo');
    case 'folder_not_found': return tr('memory.theProjectFolderWasNotFound');
    case 'could_not_write': return tr('memory.couldNotBeWrittenTryAgain');
  }
}

/** Memory › a project › Memory files: the files Girru writes for coding apps (only when the project has a folder for them). */
export function GirruFilesList({ files, onOpen }: { files: ProjectFiles | null; onOpen?: () => void }) {
  if (!files || !files.files.length) return null;
  return <section className="dk-list-group"><h3>{trn('memory.memoryFilesGirruWrites', { length: files.files.length })}</h3>
    <ul className="dk-doc-list">{files.files.map(f => <li key={f.path} className="dk-doc" data-attention={f.state !== 'up_to_date' || undefined}>
      <span className="dk-doc-type"><UiIcon name="file" size={13}/></span>
      <span className="dk-row-text"><span className="dk-row-main">{f.path}</span><span className="dk-row-sub">{writtenLine(f)}</span></span></li>)}</ul>
    {onOpen && <p className="fine-print"><button type="button" className="link-button" onClick={onOpen}>{tr('memory.codingAppsAndTheseFiles')}</button></p>}
  </section>;
}

/** MemorySearchProject S1e: the names people know for the files Girru writes memories into. */
const WHERE_FILE_NAME: Readonly<Record<string, string>> = { 'AGENTS.md': 'memory.agentsMdGirruSection' };

export type WhereRow = Readonly<{ key: string; icon: UiIconName; name: string; line: string; attention: boolean; /** An owner's file line that says something else: "Update the file" offers the change. */ update?: OwnerFileMatch }>;

/**
 * S1e "Where it appears": the memory itself, then each of Girru's files that holds it
 * (same as the memory, or an older copy Girru writes again), and a note when no file holds it.
 */
export function whereRows(w: MemoryWhere): { rows: WhereRow[]; note: string | null; stale: boolean } {
  const rows: WhereRow[] = [{
    key: 'memory', icon: w.kind === 'pinned' ? 'pin' : 'brain',
    name: w.kind === 'pinned' ? tr('memory.girruMemoryPinned') : tr('memory.girruMemoryTheOriginal'),
    line: w.version ? tr('memory.versionNumber', { version: String(w.version) }) : w.kind === 'pinned' ? tr('memory.pinnedForEveryAgent') : tr('memory.theNewestVersion'), attention: false,
  }];
  for (const f of w.files) rows.push({
    key: f.path, icon: 'file', name: WHERE_FILE_NAME[f.path] ? tr(WHERE_FILE_NAME[f.path]) : f.path,
    line: f.current ? tr('memory.sameAsMemoryWrittenByGirru') : f.version ? tr('memory.anOlderCopyVersion', { version: String(f.version) }) : tr('memory.anOlderCopy'),
    attention: !f.current,
  });
  for (const f of w.ownerFiles ?? []) rows.push({
    key: `own:${f.path}`, icon: 'file', name: f.line ? tr('memory.yourFileLine', { path: f.path, line: String(f.line) }) : tr('memory.yourFile', { path: f.path }),
    line: f.state === 'same' ? tr('memory.saysTheSame') : f.state === 'different' ? (f.text ? tr('memory.saysSomethingElseText', { text: f.text }) : tr('memory.saysSomethingElse')) : tr('memory.mentionsIt'),
    attention: f.state === 'different', ...(f.state === 'different' && f.line ? { update: f } : {}),
  });
  const note = w.folderMissing ? tr('memory.theProjectFolderIsNotOnThisComputer')
    : w.files.length || (w.ownerFiles ?? []).length ? null
    : w.inBrief ? tr('memory.notInTheProjectFilesYet')
    : tr('memory.notInTheProjectFilesOnlyImportant');
  return { rows, note, stale: w.files.some((f) => !f.current) };
}

/** S1e: the memory's number as people read it ("#3f9a1c02"); the full id is what agents pass to memory_where. */
export const memoryNumber = (id: string): string => `#${id.replace(/^mem[_-]?/i, '').slice(0, 8)}`;

/** S1e: the "Where it appears" part of a memory's panel (pure; the window loads the answer). */
export function WhereItAppears({ where, busy = false, onWriteAgain, onCopy, onUpdate }: { where: MemoryWhere | null | 'error' | 'loading'; busy?: boolean; onWriteAgain?: () => void; onCopy?: () => void; onUpdate?: (f: OwnerFileMatch) => void }) {
  if (where === 'loading') return <section className="dk-where" aria-label={tr('memory.whereItAppears')}><h3>{tr('memory.whereItAppears')}</h3><p className="fine-print">{tr('memory.lookingInTheProjectFiles')}</p></section>;
  if (where === 'error') return <section className="dk-where" aria-label={tr('memory.whereItAppears')}><h3>{tr('memory.whereItAppears')}</h3><p className="fine-print">{tr('memory.couldNotLookInThe')}</p></section>;
  if (!where) return null;
  const r = whereRows(where);
  return <section className="dk-where" aria-label={tr('memory.whereItAppears')}>
    <h3>{tr('memory.whereItAppears')}</h3>
    <p className="fine-print dk-where-number">{trn('memory.memory', { span: <span title={where.id}>{memoryNumber(where.id)}</span> })}{where.version ? tr('memory.version', { version: String(where.version) }) : ''}
      {onCopy && <button type="button" className="link-button" onClick={onCopy}>{tr('memory.copyItsNumber')}</button>}</p>
    <ul className="dk-where-rows">{r.rows.map((x) => <li key={x.key} data-attention={x.attention || undefined}>
      <UiIcon name={x.icon} size={13}/><span><b>{x.name}</b><small>{x.line}</small>
        {x.update && onUpdate && <button type="button" className="link-button" disabled={busy} onClick={() => onUpdate(x.update!)}>{tr('memory.updateTheFile')}</button>}</span></li>)}</ul>
    {r.note && <p className="fine-print">{r.note}</p>}
    {r.stale && onWriteAgain && <div className="actions"><button type="button" disabled={busy} onClick={onWriteAgain}>{tr('memory.writeTheFilesAgain')}</button></div>}
    <p className="fine-print">{tr('memory.editItOnceGirruS')}</p>
  </section>;
}

/** S1e part 2: the one line of the owner's file before and after "Update the file" (the sheet's body). */
export function UpdatePreviewBody({ preview }: { preview: UpdatePreview }) {
  return <div className="dk-update-preview">
    <p className="fine-print">{trn('memory.lineOnlyThisLineChanges', { path: preview.path, line: preview.line })}</p>
    <p className="dk-update-before" dir="auto"><small>{tr('memory.now')}</small>{preview.before}</p>
    <p className="dk-update-after" dir="auto"><small>{tr('memory.after')}</small>{preview.after}</p>
  </div>;
}
