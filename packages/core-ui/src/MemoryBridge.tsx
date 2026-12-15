// MEM-FINISH-01 (board M11): Memory › Coding apps — the memory bridge.
import { useSyncExternalStore } from 'react';
import { MemoryBridgeController, activityText } from './memory-bridge';
import { ago } from './memory-store';
import type { BridgeApp } from './memory-bridge-contract.js';
import { tr, trn } from './i18n';

const MARK: Record<string, string> = { 'claude-code': 'CC', codex: 'CX', 'gemini-cli': 'GE', antigravity: 'AG' };
const date = (iso: string) => new Date(Date.parse(iso.length === 19 ? `${iso.replace(' ', 'T')}Z` : iso)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function appState(a: BridgeApp): { reg: string; tone: 'ok' | 'bad' | 'warn'; last: string } {
  const reg = a.registrationId ? (a.enabled ? tr('memory.bridgeRegisteredAt', { date: a.registeredAt ? date(a.registeredAt) : '' }) : tr('memory.bridgeRegisteredOff')) : tr('memory.bridgeNotRegistered');
  const tone = a.registrationId ? (a.enabled ? 'ok' : 'bad') : 'warn';
  const last = !a.enabled && a.registrationId ? tr('memory.bridgeOffEveryCallRefused') : a.lastCallAt ? `${tr('memory.bridgeLastCall', { when: ago(a.lastCallAt) === 'now' ? tr('memory.justNow') : tr('memory.timeAgo', { ago: ago(a.lastCallAt) }) })}${a.lastTool ? ` · ${a.lastTool}` : ''}` : tr('memory.bridgeNoCallsYet');
  return { reg, tone, last };
}

/** A unified diff block: + lines green, - lines red, the rest quiet. */
function Diff({ text }: { text: string }) {
  return <pre className="mem-diff" aria-label={tr('memory.change')}>{text.split('\n').map((l, i) => <span key={i} data-line={l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : undefined}>{l}{'\n'}</span>)}</pre>;
}

export function BridgeView({ c, onChangeFolder }: { c: MemoryBridgeController; onChangeFolder?: (projectId: string) => void }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  if (s.phase === 'error') return <p className="empty-note">{s.notice} <button type="button" className="link-button" onClick={() => void c.load()}>{tr('memory.tryAgain')}</button></p>;
  if (s.phase !== 'ready' || !s.status) return <p className="empty-note" role="status">{tr('memory.loadingCodingApps')}</p>;
  const st = s.status;
  const projectName = (id: string) => st.projects.find(p => p.projectId === id)?.name ?? 'a project';
  const p = s.preview;
  return <div className="mem-bridge">
    <div className="mem-bridge-main">
      <div className="mem-bridge-head">
        <h3>{tr('memory.codingAppsShareThisMemory')}</h3>
        <p className="fine-print">{tr('memory.eachAppReadsApprovedFacts')}</p>
      </div>
      {s.notice && <p className="card-notice" role="alert">{s.notice}</p>}
      {s.result && <p className="memory-status" role="status">{s.result}</p>}
      {!st.serverReady && <p className="card-notice">{tr('memory.theGirruMemoryServerCannot')}</p>}
      <div className="mem-bridge-apps">{st.clients.map(a => {
        const x = appState(a);
        const selected = p?.kind === 'registration' && p.client === a.client;
        return <section key={a.client} className="mem-bridge-app" data-selected={selected || undefined} aria-label={a.name}>
          <div className="mem-bridge-app-head">
            <span className="mem-handoff-mark mem-bridge-mark">{MARK[a.client]}</span>
            <span className="mem-bridge-app-name"><span>{a.name}</span><span className="fine-print">{a.configPath}</span></span>
            <label className="check"><input type="checkbox" checked={a.enabled} disabled={s.busy} aria-label={tr('memory.mayUseGirruMemory', { name: String(a.name) })} onChange={e => void c.setEnabled(a.client, e.target.checked)}/>{tr('memory.on')}</label>
          </div>
          <div className="mem-chips"><span className="mem-pill" data-health={x.tone === 'ok' ? undefined : x.tone === 'bad' ? 'problem' : 'attention'}>{x.reg}</span><span className="mem-pill mem-pill-quiet">{x.last}</span></div>
          <div className="actions">
            <button type="button" className={a.registrationId ? undefined : 'primary'} disabled={s.previewBusy} onClick={() => void c.previewRegistration(a.client)}>{a.registrationId ? tr('memory.checkRegistration') : tr('memory.register')}</button>
            {a.registrationId && (s.confirmUndo === a.client
              ? <span className="confirm-inline">{tr('memory.undoTheRegistration')}<button type="button" className="link-button danger" disabled={s.busy} onClick={() => void c.undo(a.client)}>{tr('memory.undo')}</button><button type="button" className="link-button" onClick={() => c.askUndo(null)}>{tr('memory.keep')}</button></span>
              : <button type="button" className="ghost" onClick={() => c.askUndo(a.client)}>{tr('memory.undoRegistration')}</button>)}
          </div>
        </section>;
      })}</div>
      <section className="mem-card mem-bridge-folders" aria-label={tr('memory.foldersAndProjects')}>
        <div className="mem-card-head"><h3>{tr('memory.foldersAndProjects')}</h3><span className="fine-print">{tr('memory.aFolderBelongsToOne')}</span></div>
        <div className="mem-bridge-row mem-bridge-row-head"><span>{tr('memory.project')}</span><span>{tr('memory.folderOnThisComputer')}</span><span>{tr('memory.managedFiles')}</span><span>{tr('memory.hideFromGit')}</span><span>{tr('memory.bringBackAppNotes')}</span><span/></div>
        {st.projects.length === 0 && <p className="fine-print">{tr('memory.noProjectHasAFolder')}</p>}
        {st.projects.map(f => {
          const files = f.filesEnabled ? (f.writtenAt ? tr('memory.bridgeOnInSync', { when: ago(f.writtenAt) === 'now' ? tr('memory.justNow') : tr('memory.timeAgo', { ago: ago(f.writtenAt) }) }) : tr('memory.bridgeOn')) : tr('memory.off');
          return <div key={f.projectId} className="mem-bridge-row">
            <span className="mem-bridge-project">{f.name}</span>
            <span className="mem-bridge-folder"><span title={f.folder}>{f.folder}</span>{f.linkedAt && <span className="fine-print mem-bridge-auto" title={tr('memory.girruFoundThisFolderBy')}>{tr('memory.linkedAutomatically')} <button type="button" className="link-button" disabled={s.busy} onClick={() => void c.undoFolderLink(f.projectId)}>{tr('memory.undo')}</button></span>}{onChangeFolder && <button type="button" className="link-button" onClick={() => onChangeFolder(f.projectId)}>{tr('memory.change')}</button>}</span>
            <span data-tone={f.filesEnabled ? 'ok' : undefined} className={f.filesEnabled ? undefined : 'fine-print'}>{files}</span>
            <label className="check"><input type="checkbox" checked={f.gitExclude} disabled={s.busy} aria-label={tr('memory.keepTheManagedFilesOut')} onChange={e => void c.setFolder(f.projectId, { gitExclude: e.target.checked })}/>{f.gitExclude ? tr('memory.hidden2') : tr('memory.visible')}</label>
            <span className="mem-bridge-back"><label className="check"><input type="checkbox" checked={f.backflowEnabled} disabled={s.busy} aria-label={tr('memory.importThisFolderSApp')} onChange={e => void c.setFolder(f.projectId, { backflowEnabled: e.target.checked })}/>{f.backflowEnabled ? tr('memory.on') : tr('memory.off')}</label>
              <button type="button" className="link-button" disabled={s.busy} onClick={() => void c.backflowNow(f.projectId)}>{tr('memory.now')}</button></span>
            {f.filesEnabled ? <button type="button" disabled={s.busy} onClick={() => void c.setFolder(f.projectId, { filesEnabled: false })}>{tr('memory.stopUpdating')}</button>
              : <button type="button" className="primary" disabled={s.previewBusy} onClick={() => void c.previewFiles(f.projectId)}>{tr('memory.previewTurnOn')}</button>}
          </div>;
        })}
        <span className="fine-print">{tr('memory.girruWritesOnlyBetweenIts')}</span>
      </section>
    </div>
    <aside className="mem-bridge-side" aria-label={tr('memory.registrationPreview')}>
      {s.previewBusy && !p && <p role="status" className="fine-print">{tr('memory.makingThePreview')}</p>}
      {p?.kind === 'registration' && <>
        <div className="mem-bridge-step"><span className="mem-link-text fine-print">{tr('memory.step1Of2Preview')}</span><h3>{trn('memory.registerGirruMemoryIn', { name: p.preview.name })}</h3><span className="fine-print">{trn('memory.aBackupIsKeptFirst', { configPath: p.preview.configPath })}</span></div>
        {p.preview.action === 'unchanged' ? <p className="memory-status">{tr('memory.alreadyRegisteredTheConfigHas')}</p>
          : p.preview.action === 'conflict' ? <p className="card-notice">{tr('memory.girruCannotChangeThisFile')} {p.preview.reason ?? 'conflict'}.</p> : <Diff text={p.preview.diff}/>}
        <div className="mem-bridge-notes">
          <span>{trn('memory.toolsGetsProjectBriefPinned', { name: p.preview.name })}</span>
          <span data-tone="ok">{tr('memory.noKeyPasswordOrToken')}</span>
          <span className="fine-print">{trn('memory.asksGirruForAShort', { name: p.preview.name, name2: p.preview.name })}</span>
          {p.preview.warnings.map((w, i) => <span key={i} data-tone="warn">{w}</span>)}
        </div>
        <div className="actions">
          <button type="button" className="primary" disabled={s.previewBusy || p.preview.action === 'conflict' || p.preview.action === 'unchanged'} onClick={() => void c.confirm()}>{tr('memory.confirmAndRegister')}</button>
          <button type="button" onClick={() => c.cancelPreview()}>{tr('memory.cancel')}</button>
        </div>
        <p className="mem-bridge-warn">{tr('memory.ifTheFileChangedAfter')}</p>
      </>}
      {p?.kind === 'files' && <>
        <div className="mem-bridge-step"><span className="mem-link-text fine-print">{tr('memory.step1Of2Preview')}</span><h3>{trn('memory.turnOnManagedFilesFor', { projectName: projectName(p.projectId) })}</h3><span className="fine-print">{p.preview.folder}</span></div>
        {p.preview.files.map(f => <div key={f.relative} className="mem-bridge-file"><span className="mem-bridge-file-name">{f.relative} · {f.action}</span>{f.action === 'conflict' ? <span data-tone="warn">{f.reason}</span> : f.action !== 'unchanged' && <Diff text={f.diff}/>}</div>)}
        <div className="actions">
          <button type="button" className="primary" disabled={s.previewBusy || p.preview.conflicts > 0} onClick={() => void c.confirm()}>{tr('memory.confirmAndTurnOn')}</button>
          <button type="button" onClick={() => c.cancelPreview()}>{tr('memory.cancel')}</button>
        </div>
        <p className="mem-bridge-warn">{tr('memory.onlyGirruSSectionChanges')}</p>
      </>}
      {!p && !s.previewBusy && <p className="fine-print">{tr('memory.pickRegisterOnAnApp')}</p>}
      <h4 id="bridge-audit" className="mem-handoff-history-head">{tr('memory.recentBridgeActivity')}</h4>
      {s.audit.length === 0 ? <p className="fine-print">{tr('memory.nothingYet')}</p> : <ul className="mem-bridge-audit">{s.audit.map(e => <li key={e.id}><span className="fine-print">{ago(e.createdAt)}</span><span>{activityText(e, projectName)}</span></li>)}</ul>}
    </aside>
  </div>;
}
