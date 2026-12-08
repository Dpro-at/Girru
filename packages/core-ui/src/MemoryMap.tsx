// MEM-UI-01 P4 (board M4): the map canvas with kind chips, depth and zoom,
// and the selected node's links, facts and timeline.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { KIND_COLOR, KIND_PLURAL, MemoryMapController } from './memory-map';
import type { GraphCluster } from './memory-pages-contract.js';
import { ENTITY_KINDS } from './memory-pages-contract.js';
import { ago, drawerName, oneLine } from './memory-store';
import { UiIcon } from './ui-icons';
import { tr, trn } from './i18n';

// Keys, read when shown so the chosen language is used.
const KIND_WORD: Record<string, string> = { person: 'memory-map.kindPerson', project: 'memory-map.kindProject', topic: 'memory-map.kindTopic', agent: 'memory-map.kindAgent', decision: 'memory-map.kindDecision', place: 'memory-map.kindPlace', task: 'memory-map.kindTask' };
const linkWord = (t: string) => t.replace(/_/g, ' ');

export function KnowledgeMap({ c, onOpenMemories, agents = {} }: { c: MemoryMapController; onOpenMemories: (name: string) => void; agents?: Readonly<Record<string, string>> }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const canvas = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => c.fit(el.clientWidth - 24, el.clientHeight - 70));
    ro.observe(el);
    return () => ro.disconnect();
  }, [c, s.phase, !!s.detail]);
  if (s.phase === 'error') return <p className="empty-note">{s.notice} <button type="button" className="link-button" onClick={() => void c.load()}>{tr('memory-map.tryAgain')}</button></p>;
  if (s.phase !== 'ready') return <p className="empty-note" role="status">{tr('memory-map.drawingTheMap')}</p>;
  const waiting = c.pending().length;
  const views = <div className="mem-map-views" role="group" aria-label={tr('memory-map.mapViews')}>
    <button type="button" aria-pressed={s.view === 'map'} onClick={() => c.setView('map')}>{tr('memory-map.map')}</button>
    <button type="button" aria-pressed={s.view === 'links'} onClick={() => c.setView('links')}>{trn('memory-map.waitingLinks', { waiting: waiting })}</button>
    <button type="button" aria-pressed={s.view === 'clusters'} onClick={() => c.setView('clusters')}>{tr('memory-map.clusters')}</button>
    <label className="mem-chip-select">{tr('memory-map.as')}<select value={s.asAgent} onChange={e => c.setAgent(e.target.value)}><option value="">You (everything)</option>{Object.entries(agents).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
    <button type="button" disabled={s.busy} onClick={() => void c.rebuild()}>{tr('memory-map.rebuildMap')}</button>
  </div>;
  if (s.view !== 'map') return <div className="mem-map">{views}{s.notice && <p className="card-notice" role="alert">{s.notice}</p>}{s.result && <p className="memory-status" role="status">{s.result}</p>}<MapReview c={c}/></div>;
  const { nodes, links } = c.visible();
  const pos = s.positions;
  const d = s.detail;
  return <div className="mem-map">
    {views}
    {s.result && <p className="memory-status" role="status">{s.result}</p>}
    {s.agentView && <p className="fine-print mem-map-as">{trn('memory-map.theMapAsSeesIt', { agentName: s.agentView.agentName })} {s.agentView.readable.length ? s.agentView.readable.map(k => drawerName(k)).join(', ') : tr('memory-map.noDrawer')}{s.agentView.project ? tr('memory-map.inProject', { project: String(s.agentView.project) }) : ''}.</p>}
    <div className="mem-map-bar">
      <form className="memory-search mem-map-search" role="search" onSubmit={e => { e.preventDefault(); c.clearSelection(); void c.load(); }}>
        <UiIcon name="search" size={13}/><input type="search" aria-label={tr('memory-map.findInTheMap')} placeholder={tr('memory-map.startFromAPersonProject')} value={s.query} onChange={e => c.setQuery(e.target.value)}/>
      </form>
      <div className="mem-map-kinds" role="group" aria-label={tr('memory-map.show')}>{ENTITY_KINDS.filter(k => k !== 'task').map(k => <button key={k} type="button" aria-pressed={s.kinds.includes(k)} onClick={() => c.toggleKind(k)}><span className="mem-dot" style={{ background: KIND_COLOR[k] }}/>{KIND_PLURAL[k]}</button>)}</div>
    </div>
    {s.notice && <p className="card-notice" role="alert">{s.notice}</p>}
    <div className="mem-map-body" data-open={d ? 'true' : undefined}>
      <section className="mem-map-canvas" aria-label={tr('memory-map.map')} ref={canvas}>
        {nodes.length === 0 ? <p className="empty-note">{s.entities.length ? tr('memory-map.nothingOfTheseKindsTurn') : tr('memory-map.theMapIsEmptyAgents')}</p> : <>
          <div className="mem-map-stage" style={{ transform: `scale(${s.zoom})`, inlineSize: s.size[0] + 80, blockSize: s.size[1] + 40 }}>
            <svg className="mem-map-lines" width={s.size[0] + 80} height={s.size[1] + 40} aria-hidden="true">
              {links.map(l => { const a = pos[l.from.id], b = pos[l.to.id]; if (!a || !b) return null; const pending = l.status === 'pending';
                return <g key={l.id}><line x1={a[0] + 50} y1={a[1] + 16} x2={b[0] + 50} y2={b[1] + 16} className="mem-map-line" data-pending={pending || undefined}/>
                  <text x={(a[0] + b[0]) / 2 + 50} y={(a[1] + b[1]) / 2 + 12} className="mem-map-label" data-pending={pending || undefined}>{pending ? tr('memory-map.linkInReview', { link: String(linkWord(l.type)) }) : linkWord(l.type)}</text></g>; })}
            </svg>
            {nodes.map(n => { const p = pos[n.id]; if (!p) return null;
              return <button key={n.id} type="button" className="mem-node" aria-pressed={s.selected === n.id} style={{ left: p[0], top: p[1] }} onClick={() => void c.select(n.id)}><span className="mem-dot" style={{ background: KIND_COLOR[n.kind] }}/>{n.name}</button>; })}
          </div>
          <div className="mem-map-foot">
            <label className="mem-chip-select">{tr('memory-map.depth')}<select value={s.depth} onChange={e => c.setDepth(Number(e.target.value) as 1 | 2)}><option value={1}>1 link</option><option value={2}>2 links</option></select></label>
            <span className="fine-print">{nodes.length} of {s.entities.length} shown{s.entities.length >= 150 ? tr('memory-map.theFirst150SearchTo') : ''}</span>
            {s.selected && <button type="button" className="link-button" onClick={() => c.clearSelection()}>{tr('memory-map.showEverything')}</button>}
          </div>
          <div className="mem-map-zoom"><button type="button" aria-label={tr('memory-map.zoomIn')} onClick={() => c.zoomBy(1.2)}>+</button><button type="button" aria-label={tr('memory-map.zoomOut')} onClick={() => c.zoomBy(1 / 1.2)}>−</button></div>
        </>}
      </section>
      {d && <aside className="mem-map-side" aria-label={tr('memory-map.selected')}>
        <div><span className="fine-print">{(KIND_WORD[d.entity.kind] ? tr(KIND_WORD[d.entity.kind]) : d.entity.kind)}</span><h3>{d.entity.name}</h3>{d.entity.aliases.length > 0 && <span className="fine-print">{trn('memory-map.also', { join: d.entity.aliases.join(', ') })}</span>}</div>
        <h4>{tr('memory-map.links')}</h4>
        {d.links.length === 0 ? <p className="fine-print">{tr('memory-map.noLinksYet')}</p> : <ul className="mem-map-links">{d.links.map(l => {
          const other = l.from.id === d.entity.id ? l.to : l.from; const out = l.from.id === d.entity.id;
          return <li key={l.id} data-pending={l.status === 'pending' || undefined}>
            <span>{out ? '' : `${l.from.name} `}{linkWord(l.type)} → <button type="button" className="link-button" onClick={() => void c.select(other.id)}>{out ? other.name : d.entity.name}</button>{l.status === 'pending' ? tr('memory-map.waitingForYourReview') : ''}</span>
            {l.status === 'pending' && <span className="mem-row-actions"><button type="button" className="link-button" disabled={s.busy} onClick={() => void c.decideLink(l.id, 'approve')}>{tr('memory-map.approve')}</button><button type="button" className="link-button danger" disabled={s.busy} onClick={() => void c.decideLink(l.id, 'reject')}>{tr('memory-map.reject')}</button></span>}
          </li>; })}</ul>}
        <h4>{trn('memory-map.factsAbout', { name: d.entity.name })}</h4>
        <ul className="mem-map-facts">{d.timeline.slice(-6).reverse().map(t => <li key={t.memoryId} dir="auto">{oneLine(t.preview)}</li>)}</ul>
        <h4>{tr('memory-map.timeline')}</h4>
        <ul className="mem-map-time fine-print">{[...d.timeline].reverse().slice(0, 8).map(t => <li key={t.memoryId}>{ago(t.createdAt)} · {t.type} · {drawerName(t.drawer)}</li>)}</ul>
        <button type="button" className="link-button mem-push-down" onClick={() => onOpenMemories(d.entity.name)}>{trn('memory-map.openAll', { memories: d.entity.memories })} {d.entity.memories === 1 ? 'memory' : 'memories'} about {d.entity.name}</button>
      </aside>}
    </div>
  </div>;
}

const RING = ['#4A84FE', '#3FB37F', '#F0C27A', '#C79BFF', '#F29BB0', '#7FD3E6'];
/** Clusters drawn in rings, one ring per drawer (project), at most 150 entities (board M14). */
function ClusterCanvas({ clusters }: { clusters: readonly GraphCluster[] }) {
  const byDrawer = new Map<string, GraphCluster[]>();
  for (const c of clusters) byDrawer.set(c.drawer, [...(byDrawer.get(c.drawer) ?? []), c]);
  const groups = [...byDrawer].slice(0, 6);
  let shown = 0;
  return <section className="mem-cluster-canvas" aria-label={tr('memory-map.mapClusteredByProject')}>
    {groups.length === 0 && <p className="empty-note">{tr('memory-map.noGroupsYetTheyAppear')}</p>}
    {groups.map(([drawer, cs], gi) => {
      const ents = [...new Map(cs.flatMap(c => c.entities).map(e => [e.id, e])).values()].slice(0, Math.max(0, 150 - shown));
      shown += ents.length;
      const color = RING[gi % RING.length];
      return <div key={drawer} className="mem-cluster-ring" style={{ boxShadow: `inset 0 0 0 1.5px ${color}55`, background: `${color}0F` }}>
        <span className="mem-cluster-label" style={{ color }}>{drawerName(drawer)} · {ents.length} things</span>
        <div className="mem-cluster-nodes">{ents.map(e => <span key={e.id} className="mem-node mem-node-static"><span className="mem-dot" style={{ background: KIND_COLOR[e.kind] }}/>{e.name}</span>)}</div>
      </div>;
    })}
    <div className="mem-map-foot"><span className="mem-chip-select">{tr('memory-map.clustersByProject')}</span><span className="fine-print">{tr('memory-map.max150Shown')}</span></div>
  </section>;
}

/** Board M14: links waiting for review | the clustered map | groups that could become topics. */
function MapReview({ c }: { c: MemoryMapController }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const waiting = c.pending();
  const t = s.topic;
  return <div className="mem-map-review" data-focus={s.view}>
    <section className="mem-links-waiting" aria-label={tr('memory-map.linksWaitingForReview')}>
      <div className="mem-links-head"><b>{trn('memory-map.linksWaiting', { length: waiting.length })}</b>
        <button type="button" disabled={s.busy || !s.checkedLinks.length} onClick={() => void c.decideSelected('approve')}>{tr('memory-map.approveSelected')}</button>
        <button type="button" className="mem-reject" disabled={s.busy || !s.checkedLinks.length} onClick={() => void c.decideSelected('reject')}>{tr('memory-map.reject')}</button></div>
      <p className="fine-print mem-links-why">{tr('memory-map.aLinkWaitsWhenIt')}</p>
      {waiting.length === 0 && <p className="empty-note">{tr('memory-map.noLinkWaitsForYou')}</p>}
      {waiting.map(l => { const from = l.memoryIds[0] ? s.linkText[l.memoryIds[0]] : undefined;
        return <div key={l.id} className="mem-link-row" data-checked={s.checkedLinks.includes(l.id) || undefined}>
          <input type="checkbox" aria-label={tr('memory-map.selectLink')} checked={s.checkedLinks.includes(l.id)} onChange={() => c.toggleLink(l.id)}/>
          <div>
            <span className="mem-link-text-row"><b>{l.from.name}</b> <span data-tone="warn">— {linkWord(l.type)} →</span> <b>{l.to.name}</b></span>
            {from && <span className="fine-print mem-link-from" dir="auto">{trn('memory-map.from', { oneLine: oneLine(from) })}</span>}
            <span className="actions"><button type="button" className="primary" disabled={s.busy} onClick={() => void c.decideLink(l.id, 'approve')}>{tr('memory-map.approve')}</button><button type="button" disabled={s.busy} onClick={() => void c.decideLink(l.id, 'reject')}>{tr('memory-map.reject')}</button><button type="button" className="link-button" onClick={() => c.showOnMap(l.from.id)}>{tr('memory-map.showOnMap')}</button></span>
          </div>
        </div>; })}
    </section>
    <ClusterCanvas clusters={s.clusters ?? []}/>
    <aside className="mem-topics" aria-label={tr('memory-map.clustersToTopics')}>
      <div><h3>{tr('memory-map.groupsThatCouldBecomeTopics')}</h3><span className="fine-print">{tr('memory-map.thingsTheMapKeepsSeeing')}</span></div>
      {s.clusters === null && <p className="fine-print" role="status">{tr('memory-map.lookingForGroups')}</p>}
      {s.clusters?.length === 0 && <p className="fine-print">{tr('memory-map.noGroupToSuggest')}</p>}
      {(s.clusters ?? []).slice(0, 8).map(g => <div key={g.id} className="mem-topic-card">
        <span className="mem-line"><b>{g.name}</b><span className="fine-print">{g.memoryIds.length} memories</span></span>
        <span className="fine-print">{g.entities.map(e => e.name).join(' · ')}</span>
        <label className="mem-topic-key">{tr('memory-map.topicKey')}<input value={s.keys[g.id] ?? ''} onChange={e => c.setKey(g.id, e.target.value)}/></label>
        {t?.cluster.id === g.id ? <div className="mem-topic-preview">
          {t.blocked ? <span data-tone="warn">{t.blocked.code === 'key_taken' ? tr('memory-map.anotherMemoryOfThisDrawer') : t.blocked.code === 'already_topic' ? tr('memory-map.aMemoryAlreadyHoldsThis') : tr('memory-map.everyMemoryHereAlreadyHas')}</span>
            : <span>{trn('memory-map.getsTheKey', { preview: oneLine(t.target!.preview), key: <code>{t.topicKey}</code> })}</span>}
          {t.keepKey.length > 0 && <span className="fine-print">{trn('memory-map.keepTheirOwnKeyNever', { length: t.keepKey.length })}</span>}
          {t.related.length > 0 && <span className="fine-print">{trn('memory-map.relatedStayAsTheyAre', { length: t.related.length })}</span>}
          <span className="actions"><button type="button" className="primary" disabled={s.busy || !!t.blocked} onClick={() => void c.makeTopic()}>{tr('memory-map.makeTopic')}</button><button type="button" onClick={() => c.cancelTopic()}>{tr('memory-map.cancel')}</button></span>
        </div> : <span className="actions"><button type="button" className="primary" disabled={s.busy} onClick={() => void c.previewTopic(g.id)}>{tr('memory-map.previewTopic')}</button><button type="button" disabled={s.busy} onClick={() => void c.dismiss(g.id)}>{tr('memory-map.notATopic')}</button></span>}
      </div>)}
      <p className="mem-bridge-warn mem-push-down">{tr('memory-map.previewListsTheMemoriesThat')}</p>
    </aside>
  </div>;
}
