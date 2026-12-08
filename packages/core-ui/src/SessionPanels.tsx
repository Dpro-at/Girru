import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AgentFace } from './AgentFace';
import { bindMemorySession } from './session';
import type { SessionClient } from './session';
import { createMemoryAdapter, MemoryController, validDrawer } from './memory';
import { AgentsController } from './agents';
import { MemoryReview } from './MemoryDestination';
import { MemoryBulkReview } from './MemoryBulkReview';
import { BulkReviewController } from './memory';
import { Markdown } from './markdown';
import { tr, trn } from './i18n';

/** Readable status for each memory review phase. */
const memoryLabel: Record<string, string> = {
  idle: 'chat.memoryIdle', loading: 'chat.memoryLoading', ready: 'chat.memoryReady', deciding: 'chat.memoryDeciding',
  rejected: 'chat.memoryRejected', denied: 'chat.memoryDenied', error: 'chat.memoryError', stale: 'chat.memoryStale',
  pending: 'chat.memoryPending', expired: 'chat.memoryExpired', unavailable: 'chat.memoryUnavailable', unknown: 'chat.memoryUnknown',
};
type DrawerKind = 'owner' | 'experience' | 'project' | 'task' | 'people';
const drawerTabs: readonly { kind: DrawerKind; label: string; help: string }[] = [
  { kind: 'owner', get label() { return tr('chat.aboutYou'); }, get help() { return tr('chat.whatTheAgentKnowsAbout'); } },
  { kind: 'experience', get label() { return tr('chat.lessons'); }, get help() { return tr('chat.whatTheAgentLearnedFrom'); } },
  { kind: 'project', get label() { return tr('chat.project'); }, get help() { return tr('chat.memoryForOneProjectLowercase'); } },
  { kind: 'task', get label() { return tr('chat.task2'); }, get help() { return tr('chat.memoryForOneTaskBy'); } },
  { kind: 'people', get label() { return tr('chat.person'); }, get help() { return tr('chat.whatTheAgentKnowsAbout2'); } },
];
/** Drawer ID for a tab and key, or '' when the key is missing or invalid. */
export function drawerId(kind: DrawerKind, key: string): string {
  if (kind === 'owner' || kind === 'experience') return kind;
  const id = `${kind}:${key.trim()}`;
  return key.trim() && validDrawer(id) ? id : '';
}
export function MemoryPanel({ client, active = false }: { client: SessionClient; active?: boolean }) {
  const state = client.getSnapshot();
  const [agent, setAgent] = useState('');
  const [kind, setKind] = useState<DrawerKind>('owner'); const [key, setKey] = useState('');
  const [query, setQuery] = useState('');
  const [bulk, setBulk] = useState(false);
  const [team, setTeam] = useState<AgentsController>();
  useEffect(() => { const c = new AgentsController(client); setTeam(c); return () => c.dispose(); }, [client]);
  const teamState = useSyncExternalStore(team ? team.subscribe : noop, team ? team.getSnapshot : nothing, team ? team.getSnapshot : nothing);
  const controller = useMemo(() => new MemoryController(createMemoryAdapter(client.request, c => { const current = client.getSnapshot(); return current.phase === 'authenticated' && current.user?.role === 'owner' && current.user.id === c.userId && String(current.epoch) === c.session; }), {
    userId: state.user!.id, agentId: '', drawerId: 'owner', access: state.user!.role === 'owner' ? 'owner' : 'denied', session: String(state.epoch),
  }), [client, state.epoch, state.user]);
  const memory = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => bindMemorySession(client, controller), [client, controller]);
  const busy = memory.phase === 'loading' || memory.phase === 'deciding';
  const owner = state.user!.role === 'owner';
  const tab = drawerTabs.find(t => t.kind === kind)!;
  const agents = teamState?.agents ?? [];
  const chosen = agents.find(a => a.id === agent);
  const shown = agents.filter(a => !query.trim() || (a.name ?? '').toLowerCase().includes(query.trim().toLowerCase()));
  /** Read one drawer of one agent (each click is an explicit read). */
  const read = (agentId: string, drawer: string) => { if (!owner || !agentId || !drawer) return; setBulk(false); controller.setContext({ ...memory.context, agentId, drawerId: drawer }); void controller.load(); };
  const keyed = kind === 'project' || kind === 'task' || kind === 'people';
  // Opening the page shows the team at once (one read the first time the page is shown).
  useEffect(() => { if (active && owner && team && teamState?.phase === 'idle' && !agents.length) void team.list(); }, [active, owner, team, teamState?.phase, agents.length]);

  return <section className="memory-page" aria-label={tr('chat.memoryReview')}>
    <header className="memory-head">
      <h2>{tr('chat.memory')}</h2>
      <p>{tr('chat.whatEachAgentRemembersAbout')}{state.mode === 'mock' ? tr('chat.offlinePracticeFictionalMemoryOnly') : ''}</p>
    </header>
    {!agents.length
      ? <div className="memory-start">{owner ? <button type="button" className="primary" disabled={teamState?.phase === 'listing'} onClick={() => void team?.list()}>{teamState?.phase === 'listing' ? tr('chat.opening') : tr('chat.openMemory')}</button>
        : <p className="fine-print">{tr('chat.onlyTheOwnerCanRead')}</p>}</div>
      : <div className="memory-layout">
        <nav className="memory-team" aria-label={tr('chat.agents')}>
          {agents.length > 8 && <input aria-label={tr('chat.findAnAgent')} placeholder={tr('chat.findAnAgent')} value={query} onChange={e => setQuery(e.target.value)}/>}
          <ul>{shown.map(a => <li key={a.id}>
            <button type="button" className="memory-agent" aria-current={agent === a.id ? 'true' : undefined} disabled={busy}
              onClick={() => { setAgent(a.id); setKind('owner'); setKey(''); read(a.id, 'owner'); }}>
              <AgentFace className="board-avatar" name={a.name ?? '?'} agentId={a.id} size={24}/>
              <bdi>{a.name ?? tr('chat.nameUnavailable')}</bdi>
            </button>
          </li>)}</ul>
        </nav>
        <div className="memory-main">
          {!chosen ? <p className="memory-empty">{tr('chat.chooseAnAgentToRead')}</p> : <>
            <div className="memory-agent-head">
              <AgentFace className="board-avatar large" name={chosen.name ?? '?'} agentId={chosen.id} size={44}/>
              <div><h3><bdi>{chosen.name}</bdi></h3><p className="fine-print">{tab.help}</p></div>
            </div>
            <div className="memory-tabs" role="tablist" aria-label={tr('chat.memoryDrawers')}>{drawerTabs.map(t =>
              <button key={t.kind} type="button" role="tab" aria-selected={kind === t.kind} disabled={busy}
                onClick={() => { setKind(t.kind); setKey(''); if (t.kind === 'owner' || t.kind === 'experience') read(agent, t.kind); else controller.invalidate(); }}>{t.label}</button>)}
            </div>
            {keyed && <form className="memory-key" onSubmit={e => { e.preventDefault(); read(agent, drawerId(kind, key)); }}>
              <label>{kind === 'project' ? tr('chat.projectName') : kind === 'task' ? tr('chat.taskId') : tr('chat.personId')}<input value={key} maxLength={128} placeholder={kind === 'project' ? tr('chat.eGWebsite') : kind === 'task' ? 'e.g. T-12' : tr('chat.eGMiraExampleCom')} onChange={e => setKey(e.target.value)}/></label>
              <button type="submit" disabled={busy || !drawerId(kind, key)}>{tr('chat.open')}</button>
            </form>}
            {(memory.phase !== 'ready' && memory.phase !== 'idle' || memory.unknownOutcome || memory.decisionNotice) && <p role="status" className="memory-status">
              {memory.unknownOutcome ? tr('chat.decisionOutcomeUnknownReadAgain') : memory.decisionNotice ? tr('chat.openTheChangeAgainBefore', { decisionNotice: String(memory.decisionNotice) }) : memory.phase === 'accepted' ? tr('chat.approvedAndSaved') : (memoryLabel[memory.phase] ? tr(memoryLabel[memory.phase]) : memory.phase)}</p>}
            {bulk && <MemoryBulkReview adapter={controller.adapter} context={memory.context} proposals={memory.proposals} onClose={changed => { setBulk(false); if (changed) void controller.load(); }}/>}
            {!bulk && memory.proposals.length > 0 && <section className="memory-pending" aria-label={tr('chat.waitingForYourReview')}>
              <h4>{memory.proposals.length} {memory.proposals.length === 1 ? tr('chat.changeWaits') : tr('chat.changesWait')} {tr('chat.forYourReview')}</h4>
              {BulkReviewController.eligible(memory.proposals).length > 1 && !!controller.adapter.decide && <button type="button" className="memory-bulk-open" disabled={memory.phase === 'deciding'} onClick={() => setBulk(true)}>{trn('chat.reviewImportedMemoriesTogether', { length: BulkReviewController.eligible(memory.proposals).length })}</button>}
              <ul>{memory.proposals.map(p => <li key={p.id}>
                <span>{sourceLabel[p.source] ? tr(sourceLabel[p.source]) : p.source}</span><span className="fine-print">{p.createdAt.slice(0, 16).replace('T', ' ')}</span>
                <button type="button" aria-pressed={memory.detail?.id === p.id} disabled={memory.phase === 'deciding'} onClick={() => void controller.open(p.id)}>{tr('chat.review')}</button>
              </li>)}</ul>
            </section>}
            <MemoryReview key={memory.review ?? memory.phase} state={memory} locale="en" contract canDecide={!!controller.adapter.decide} onDecision={(action, reviewed) => void controller.decide(action, reviewed)}/>
            {memory.drawer && memory.context.agentId === agent && <article className="memory-body" aria-label={tr('chat.storedMemory')}>
              {memory.drawer.count === 0
                ? <p className="memory-empty">{trn('chat.nothingStoredHereYetAdds', { name: chosen.name })}</p>
                : <><p className="fine-print">{memory.drawer.count} {memory.drawer.count === 1 ? 'entry' : 'entries'}</p><div className="memory-text" dir="auto"><Markdown text={readableDrawer(memory.drawer.content)}/></div></>}
            </article>}
          </>}
        </div>
      </div>}
  </section>;
}
const noop = () => () => {};
const nothing = () => undefined;
/** The drawer text without the generated file header comments (display only). */
export function readableDrawer(content: string): string {
  return content.replace(/<!--[\s\S]*?-->[ \t]*\n?/g, '').replace(/^\s+/, '');
}
const sourceLabel: Record<string, string> = { file: 'chat.sourceEditedFile', upload: 'chat.sourceUpload', learning: 'chat.sourceLearned', agent: 'chat.sourceAgentProposal', import: 'chat.sourceImport' };
