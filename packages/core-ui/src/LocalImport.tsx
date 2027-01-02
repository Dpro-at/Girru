import { useEffect, useState, useSyncExternalStore } from 'react';
import { ViewTabs } from './ViewTabs';
import { LocalImportController } from './local-import';
import { AutomaticProjectImport } from './AutomaticProjectImport';
import { ProjectFilesImport } from './ProjectFilesImport';
import { Discovery } from './Discovery';
import { LOCAL_SOURCES } from './local-import-contract.js';
import type { LocalSession, LocalSource } from './local-import-contract.js';
import type { SessionClient } from './session';
import { tr, trn, dateLocale } from './i18n';

const SOURCE: Record<LocalSource, string> = { 'claude-code': 'Claude Code', codex: 'Codex', antigravity: 'Antigravity', 'gemini-cli': 'Gemini CLI' };
const shortPath = (p: string) => { const home = p.match(/^\/Users\/[^/]+/)?.[0]; return home ? `~${p.slice(home.length)}` : p; };
const size = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
/** Rows shown per project; the count shows them all and search finds the rest. */
const ROWS_PER_PROJECT = 25;

/** Bring in what you told other agents: pick conversations, the local model proposes memories, you approve each one. */
export function LocalImport({ client, active, onReview }: { client: SessionClient; active: boolean; onReview: () => void }) {
  const [controller, setController] = useState<LocalImportController>();
  useEffect(() => {
    const current = new LocalImportController(client);
    setController(current);
    return () => current.dispose();
  }, [client]);
  return controller ? <LocalImportView controller={controller} client={client} active={active} onReview={onReview}/> : <section aria-label={tr('discovery.importFromOtherAgents')}><h3>{tr('discovery.importFromOtherAgents')}</h3><p>{tr('discovery.manualImportsWaitForYour')}</p><p role="status">{tr('discovery.lookingForConversations')}</p></section>;
}

export function LocalImportView({ controller: c, active, onReview, client }: { controller: LocalImportController; active: boolean; onReview: () => void; client?: SessionClient }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const [importKind,setImportKind]=useState<'found'|'conversations'|'files'>(client ? 'found' : 'files');
  const [source, setSource] = useState<'all' | LocalSource>('all');
  const [query, setQuery] = useState('');
  const [onlyNew, setOnlyNew] = useState(true);
  useEffect(() => { if (active && s.phase === 'idle') void c.load(); }, [active, c, s.phase]);
  const q = query.trim().toLowerCase();
  const shown = s.sessions.filter(x => (source === 'all' || x.source === source) && (!onlyNew || !x.imported || x.imported.grown) && (!q || [x.title, x.cwd, x.root, x.rootName, x.project?.name].some(t => (t ?? '').toLowerCase().includes(q))));
  // One group per project folder (a worktree or the same folder on an older computer joins its project), newest first.
  const groups = new Map<string, LocalSession[]>();
  for (const x of shown) { const k = x.root ?? ''; groups.set(k, [...(groups.get(k) ?? []), x]); }
  const running = s.busy || s.job?.status === 'running';
  return <section className="local-import" aria-label={tr('discovery.importFromOtherAgents')}>
    <div className="local-import-head">
      <div><h3>{tr('discovery.importFromOtherAgents')}</h3>
        <p className="fine-print">{tr('discovery.chooseConversationsOrProjectDocuments')} <code>{s.archive || '~/.dpro/imports'}</code>{tr('discovery.andTheLocalModelSuggests')}</p></div>
    </div>
    <ViewTabs id="import-source" label={tr('discovery.importSourceType')} value={importKind} onChange={setImportKind} tabs={[{value:'found',label:tr('discovery.foundOnThisComputer')},{value:'conversations',label:tr('discovery.conversations')},{value:'files',label:tr('discovery.projectFiles')}]}/>
    <div id="import-source-panel" role="tabpanel" aria-labelledby={`import-source-${importKind}`}>
    {importKind !== 'found' && <p className="fine-print">{importKind === 'conversations' ? tr('discovery.savedConversationsFromClaudeCode') : tr('discovery.projectNotesClaudeMdAgents')}</p>}
    {client && importKind === 'found' && <Discovery client={client} active={active}/>}
    {client && importKind==='files' && <><AutomaticProjectImport client={client}/><ProjectFilesImport client={client} controller={c} busy={!!running}/></>}
    {s.progress && <p role="status">{trn('discovery.processedOfSelectedSources', { done: s.progress.done, total: s.progress.total, proposed: s.progress.proposed })} {s.job?.automatic?tr('discovery.memoriesProcessedAutomatically'):tr('discovery.memoriesProposedForReview')}</p>}
    {s.job && <div className="local-import-job" role="status" data-status={s.job.status}>
      {running ? <>{trn('discovery.readingOf', { done: s.job.done, total: s.job.total })} <span className="local-import-bar" aria-hidden="true"><i style={{ inlineSize: `${s.job.total ? Math.round((s.job.done / s.job.total) * 100) : 0}%` }}/></span></>
        : <>{s.job.notice ?? (s.job.status === 'done' ? tr('discovery.done') : tr('discovery.theImportStopped'))}{s.job.errors > 0 && tr('discovery.couldNotBeRead', { errors: String(s.job.errors) })}
          {(s.job.status === 'error' || s.job.status === 'paused') && s.job.done < s.job.total && <button type="button" onClick={() => void c.resume()}>{tr('discovery.resumeImport')}</button>}
          {s.job.proposed > 0 && <> <button type="button" className="link-button" onClick={onReview}>{tr('discovery.reviewThemNow')}</button></>}</>}
      {s.job.status === 'running' && <button type="button" onClick={() => void c.pause()}>{tr('discovery.pauseImport')}</button>}
    </div>}
    {importKind==='conversations' && (s.preview || s.previewLoading || s.previewError) && <aside className="local-import-preview" aria-label={tr('discovery.conversationPreview')}>
      <header><h4>{tr('discovery.conversationPreview')}</h4><button type="button" onClick={() => c.closePreview()}>{tr('discovery.closePreview')}</button></header>
      <p className="fine-print">{tr('discovery.readOnlyPreviewSecretsAre')}</p>
      {s.previewLoading && <p role="status">{tr('discovery.openingConversation')}</p>}
      {s.previewError && <p role="alert">{s.previewError}</p>}
      {s.preview && <><p>{SOURCE[s.preview.source]} · {s.sessions.find(x => x.id === s.preview?.id)?.title}</p>
        {s.preview.older !== null && <button type="button" className="link-button" disabled={s.olderLoading} onClick={() => void c.olderMessages()}>{s.olderLoading ? tr('code.readingConversation') : tr('code.showOlderMessages')}</button>}
        <div className="local-import-messages">{s.preview.messages.map((m,i) => <article key={i} data-role={m.role}><strong>{m.role === 'user' ? tr('discovery.you') : SOURCE[s.preview!.source]}</strong><p dir="auto">{m.text}</p></article>)}</div>
        {(s.preview.older !== null || s.preview.messages.some(m => m.cut)) && <p className="fine-print">{tr('discovery.showingAShortenedPreviewImport')}</p>}
      </>}
    </aside>}
    {s.notice && <p className="card-notice" role="alert">{s.notice}</p>}
    {(importKind==='conversations' || !client) && (s.phase === 'loading' && !s.sessions.length ? <p className="fine-print" role="status">{tr('discovery.lookingForConversations')}</p>
      : s.phase === 'error' ? <p className="fine-print">{s.notice} <button type="button" className="link-button" onClick={() => void c.load()}>{tr('discovery.tryAgain')}</button></p>
      : <>
        <div className="local-import-tools">
          <div className="seg small" role="radiogroup" aria-label={tr('discovery.source')}>
            {(['all', ...LOCAL_SOURCES] as const).map(k => <button key={k} type="button" role="radio" aria-checked={source === k} onClick={() => setSource(k)}>
              {k === 'all' ? tr('discovery.all') : SOURCE[k]} <span className="muted">{k === 'all' ? s.sessions.length : s.sessions.filter(x => x.source === k).length}</span></button>)}
          </div>
          <input type="search" placeholder={tr('discovery.findByWordsOrFolder')} aria-label={tr('discovery.findConversations')} value={query} onChange={e => setQuery(e.target.value)}/>
          <label className="term-check"><input type="checkbox" checked={onlyNew} onChange={e => setOnlyNew(e.target.checked)}/>{tr('discovery.notImportedYet')}</label>
          <button type="button" disabled={!shown.length || running} onClick={() => c.selectAll(shown.map(x => x.id))}>{trn('discovery.selectAllMatching', { length: shown.length })}</button>
          <p className="fine-print">{trn('discovery.selectedTheImportContinuesWhen', { length: s.selected.length })}</p>
          <button type="button" className="primary" disabled={!s.selected.length || running} onClick={() => void c.start()}>{running ? tr('discovery.importing') : `Import ${s.selected.length || ''} ${s.selected.length === 1 ? 'conversation' : 'conversations'}`.replace('  ', ' ')}</button>
          {s.selected.length > 0 && !running && <button type="button" className="link-button" onClick={() => c.clear()}>{tr('discovery.clear')}</button>}
        </div>
        {!shown.length ? <p className="fine-print">{s.sessions.length ? tr('discovery.noConversationMatches') : tr('discovery.noConversationsFromOtherAgents')}</p>
          : [...groups].map(([root, list]) => <div key={root} className="local-import-group">
            <p className="local-import-folder"><b dir="ltr">{list[0].rootName ?? tr('discovery.noFolder')}</b> · {list.length} {list.length === 1 ? 'conversation' : 'conversations'}
              {' · '}{list[0].project?.linked ? tr('discovery.girruProject', { name: String(list[0].project.name) }) : list[0].project ? tr('discovery.projectFactsGoToProjects', { slug: String(list[0].project.slug) }) : tr('discovery.projectFactsGoToAbout')}
              {root && <span className="fine-print" dir="ltr" title={root}> · {shortPath(root)}</span>}</p>
            <ul>{list.slice(0, ROWS_PER_PROJECT).map(x => <li key={x.id}>
              <div className="local-import-row">
                <input type="checkbox" aria-label={tr('discovery.select2', { value: String(x.title || 'conversation') })} checked={s.selected.includes(x.id)} disabled={running} onChange={() => c.toggle(x.id)}/>
                <button type="button" className="local-import-open" onClick={() => void c.preview(x.id)} aria-label={tr('discovery.preview', { value: String(x.title || 'conversation') })}>
                  <span className="local-import-title" dir="auto">{x.title || tr('discovery.noText')}</span>
                  <span className="local-import-meta">{SOURCE[x.source]} · {new Date(x.updatedAt).toLocaleDateString(dateLocale())} · {x.turns === null ? size(x.bytes) : tr('discovery.messageCount', { count: x.turns })}{x.cwd && x.root && x.cwd !== x.root ? ` · ${shortPath(x.cwd)}` : ''}{x.imported ? tr('discovery.importedSuggested', { proposed: String(x.imported.proposed) }) : ''}{x.imported?.grown ? tr('discovery.newMessagesSince') : ''} {tr('discovery.preview2')}</span>
                </button>
              </div>
            </li>)}</ul>
            {list.length > ROWS_PER_PROJECT && <p className="fine-print">{trn('discovery.showingTheNewestOfSearch', { ROWS_PER_PROJECT: ROWS_PER_PROJECT, length: list.length })}</p>}
          </div>)}
      </>)}
    </div>
  </section>;
}
