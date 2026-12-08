// MEM-FINISH-01 (board M12): Memory › Handoffs — see and edit what each agent
// left for its next session, per chat or board task, with versions.
import { AgentFace } from './AgentFace';
import { useSyncExternalStore } from 'react';
import { MemoryHandoffsController } from './memory-handoffs';
import type { HandoffDraft, HandoffFilter } from './memory-handoffs';
import { agentLabel, ago } from './memory-store';
import type { CodingHandoff, Handoff } from './memory-pages-contract.js';
import { ExactItems } from './HandoffExact';
import { tr, trn } from './i18n';

const APP: Record<string, { mark: string; name: string }> = { 'claude-code': { mark: 'CC', name: 'Claude Code' }, codex: { mark: 'CX', name: 'Codex' }, 'gemini-cli': { mark: 'GE', name: 'Gemini CLI' }, antigravity: { mark: 'AG', name: 'Antigravity' } };
const KINDS: Array<{ value: HandoffFilter; label: string }> = [{ value: 'all', get label() { return tr('memory.all'); } }, { value: 'conversation', get label() { return tr('memory.chats'); } }, { value: 'task', get label() { return tr('memory.boardTasks'); } }, { value: 'coding', get label() { return tr('memory.codingApps'); } }];
const FIELDS: Array<{ key: Exclude<keyof HandoffDraft, 'blockers'>; label: string; tone: string }> = [
  { key: 'done', get label() { return tr('memory.done'); }, tone: 'ok' }, { key: 'left', get label() { return tr('memory.left'); }, tone: 'warn' }, { key: 'next', get label() { return tr('memory.next'); }, tone: 'link' }, { key: 'questions', get label() { return tr('memory.questionsForYou'); }, tone: 'bad' },
];
const SOURCE: Record<Handoff['source'], string> = { agent: 'memory.handoffSourceSessionEnd', model: 'memory.handoffSourceSummarised', fallback: 'memory.handoffSourceKeptAutomatically', owner: 'memory.handoffSourceYou' };

/** The first line worth showing: "Left: …", "Next: …" or "Done: …". */
function lineOf(h: Pick<Handoff, 'done' | 'left' | 'next' | 'questions'>): string {
  if (h.left.length) return `Left: ${h.left.join('; ')}`;
  if (h.next.length) return `Next: ${h.next.join('; ')}`;
  if (h.questions.length) return `Questions: ${h.questions.join('; ')}`;
  return h.done.length ? `Done: ${h.done.join('; ')}` : '';
}

export function HandoffsView({ c, onOpenChat, onOpenCard }: { c: MemoryHandoffsController; onOpenChat?: (conversationId: string) => void; /** STORE-MAP-01 P8: "Open the task T-12". */ onOpenCard?: (boardId: string, cardId: string) => void }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  if (s.phase === 'error') return <p className="empty-note">{s.notice} <button type="button" className="link-button" onClick={() => void c.load()}>{tr('memory.tryAgain')}</button></p>;
  if (s.phase !== 'ready') return <p className="empty-note" role="status">{tr('memory.loadingHandoffNotes')}</p>;
  const counts = c.counts();
  const items = c.visible();
  const name = (id: string) => agentLabel(id, s.agents);
  const open = s.open;
  const coding = open && 'coding' in open ? s.coding.find(x => x.id === open.coding) ?? null : null;
  return <div className="mem-handoffs">
    <nav className="mem-handoffs-filters" aria-label={tr('memory.handoffFilters')}>
      <label className="field"><span>{tr('memory.agent')}</span><select value={s.agent} onChange={e => c.setAgent(e.target.value)}><option value="">{tr('memory.allAgents')}</option>{Object.entries(s.agents).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
      <label className="field"><span>{tr('memory.project')}</span><select value={s.project} onChange={e => c.setProject(e.target.value)}><option value="">{tr('memory.allProjects')}</option>{s.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <div className="mem-handoffs-kinds">{KINDS.map(k => <button key={k.value} type="button" aria-pressed={s.kind === k.value} onClick={() => c.setKind(k.value)}><span>{k.label}</span><span className="count">{counts[k.value]}</span></button>)}</div>
      <p className="fine-print">{tr('memory.anAgentWritesANote')}</p>
    </nav>
    <section className="mem-handoffs-list" aria-label={tr('memory.newestNotePerChatOr')}>
      <div className="mem-handoffs-list-head">{trn('memory.newestNotePerChatOr2', { length: items.length })}</div>
      {items.length === 0 && <p className="empty-note">{tr('memory.noHandoffNotesYetAgents')}</p>}
      {items.map(it => {
        const n = it.note, a = it.coding;
        const title = n ? n.title || (n.kind === 'task' ? tr('memory.boardTask') : tr('memory.chat')) : tr('memory.projectFolder', { name: s.projects.find(p => p.id === a!.projectId)?.name ?? tr('memory.project') });
        const kind = n ? (n.kind === 'task' ? tr('memory.handoffKindTask') : tr('memory.chat')) : APP[a!.client].name;
        const meta = n ? `${name(n.agentId)} · v${n.version} · ${ago(n.createdAt)}${n.source === 'owner' ? ` · ${tr('memory.editedByYou')}` : ''}` : `${APP[a!.client].name} · ${tr('memory.readOnlyLower')} · ${ago(a!.createdAt)}`;
        return <button key={'coding' in it.ref ? it.ref.coding : `${it.ref.kind}:${it.ref.scopeId}:${it.ref.agentId}`} type="button" className="mem-handoff-row" aria-current={c.isOpen(it.ref) || undefined} onClick={() => void c.openNote(it)}>
          {n ? <AgentFace className="mem-handoff-mark" name={name(n.agentId)} agentId={n.agentId} size={32}/> : <span className="mem-handoff-mark">{APP[a!.client].mark}</span>}
          <span className="mem-handoff-main">
            <span className="mem-handoff-title"><span dir="auto">{title}</span><span className="mem-handoff-kind" data-kind={n ? n.kind : 'coding'}>{kind}</span>{n?.taskNo && <span className="task-number">{n.taskNo}</span>}</span>
            <span className="mem-handoff-line" dir="auto">{lineOf(n ?? a!)}</span>
            <span className="fine-print">{meta}</span>
          </span>
        </button>;
      })}
    </section>
    <section className="mem-handoff-edit" aria-label={tr('memory.editHandoff')}>
      {coding ? <CodingNote h={coding} project={s.projects.find(p => p.id === coding.projectId)?.name ?? tr('memory.project')}/>
        : !open || !s.draft ? <p className="empty-note">{s.busy ? tr('memory.opening') : tr('memory.pickANoteOnThe')}</p>
        : <>
          {(() => {
            const o = open as { kind: 'conversation' | 'task'; scopeId: string; agentId: string };
            const listed = s.notes.find(x => x.kind === o.kind && x.scopeId === o.scopeId && x.agentId === o.agentId);
            const h = s.current;
            return <div className="mem-handoff-edit-head">
              <div>
                <span className="fine-print">{o.kind === 'task' ? tr('memory.boardTask') : tr('memory.chat')} · {name(o.agentId)}{listed?.projectId ? ` · ${s.projects.find(p => p.id === listed.projectId)?.name ?? 'project'}` : ''}</span>
                <h3 dir="auto">{listed?.title || (o.kind === 'task' ? tr('memory.boardTask') : tr('memory.chat'))}</h3>
                {h && <span className="fine-print">{trn('memory.versionWrittenBy', { version: h.version })} {h.source === 'owner' ? 'you' : name(h.agentId)} · {ago(h.createdAt)}</span>}
              </div>
              {listed?.cardId && listed.boardId && onOpenCard && <button type="button" className="link-button" onClick={() => onOpenCard(listed.boardId!, listed.cardId!)}>{tr('memory.openTheTask')}{listed.taskNo ? ` ${listed.taskNo}` : ''}</button>}
              {o.kind === 'conversation' && onOpenChat && <button type="button" className="link-button" onClick={() => onOpenChat(o.scopeId)}>{tr('memory.openTheChat')}</button>}
            </div>;
          })()}
          <div className="mem-handoff-fields">{FIELDS.map(f => <label key={f.key} className="mem-handoff-field">
            <span data-tone={f.tone === 'link' ? undefined : f.tone} className={f.tone === 'link' ? 'mem-link-text' : undefined}>{f.label}</span>
            <textarea rows={4} dir="auto" value={s.draft![f.key]} placeholder={tr('memory.oneItemPerLine')} onChange={e => c.edit({ [f.key]: e.target.value })}/>
          </label>)}
            {s.draft.blockers !== undefined && <label className="mem-handoff-field"><span data-tone="bad">{tr('memory.blockers')}</span>
              <textarea rows={3} dir="auto" value={s.draft.blockers} placeholder={tr('memory.oneBlockerPerLineLeave')} onChange={e => c.edit({ blockers: e.target.value })}/></label>}
            {s.current?.files && <div className="mem-handoff-field"><span>{trn('memory.filesTouched', { small: <small className="fine-print">{tr('memory.listedByTheAgentRead')}</small> })}</span>
              <p dir="ltr" className="mem-handoff-files">{s.current.files.length ? s.current.files.join('\n') : '—'}</p></div>}
            {s.current?.exact?.length ? <div className="mem-handoff-field"><span data-tone="exact">{trn('memory.exact', { small: <small className="fine-print">{tr('memory.keptExactlyAsTheAgent')}</small> })}</span><ExactItems h={s.current}/></div> : null}
          </div>
          <div className="actions">
            <button type="button" className="primary" disabled={s.busy || !c.changed()} onClick={() => void c.save()}>{c.changed() && !c.textChanged() && s.current ? tr('memory.save') : tr('memory.saveAsVersion', { value: String((s.current?.version ?? 0) + 1) })}</button>
            <button type="button" disabled={s.busy || !c.changed()} onClick={() => c.discard()}>{tr('memory.discardChanges')}</button>
            <span className="fine-print">{tr('memory.keysPasswordsAndTokensAre')}</span>
          </div>
          {s.notice && <p className="card-notice" role="alert">{s.notice}</p>}
          {s.saved && <p className="memory-status" role="status">{s.saved}</p>}
          <h4 className="mem-handoff-history-head">History (last 20 kept)</h4>
          <ol className="mem-handoff-history">{s.history.map((h, i) => <li key={h.version}>
            <span className="mem-dot" data-health={i === 0 ? 'link' : undefined}/>
            <span><span className="fine-print">v{h.version} · {ago(h.createdAt)} · {h.source === 'owner' ? tr('memory.handoffSourceYou') : `${name(h.agentId)} (${tr(SOURCE[h.source])})`}</span><span dir="auto">{lineOf(h)}</span></span>
            <button type="button" className="link-button" onClick={() => c.copyIntoEditor(h.version)}>{tr('memory.copyIntoEditor')}</button>
          </li>)}</ol>
        </>}
      <p className="mem-handoff-foot fine-print">{tr('memory.codingAppNotesClaudeCode')}</p>
    </section>
  </div>;
}

function CodingNote({ h, project }: { h: CodingHandoff; project: string }) {
  return <>
    <div className="mem-handoff-edit-head"><div><span className="fine-print">{trn('memory.codingApp', { name: APP[h.client].name, project: project })}</span><h3>{project} folder</h3><span className="fine-print">{trn('memory.readOnly', { ago: ago(h.createdAt) })}</span></div></div>
    <div className="mem-handoff-fields">{FIELDS.map(f => <div key={f.key} className="mem-handoff-field"><span data-tone={f.tone === 'link' ? undefined : f.tone} className={f.tone === 'link' ? 'mem-link-text' : undefined}>{f.label}</span>
      <p dir="auto">{h[f.key].length ? h[f.key].join('\n') : '—'}</p></div>)}</div>
  </>;
}
