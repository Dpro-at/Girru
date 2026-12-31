// MEM-UI-01 P8 (board M9): the inheritance grid, role templates, "check one
// agent", the preview before saving and the rules that are always true.
import { useSyncExternalStore } from 'react';
import { KIND_COLUMNS, MemoryAccessController, cellText, chain, whyText } from './memory-access';
import type { Level } from './memory-access';
import type { AccessColumn, DrawerKind, ScopeTree } from './memory-pages-contract.js';
import { tr, trn } from './i18n';

/** Column id → its label (a key in memory-access.json, translated where it is shown). */
const WHO_COLUMNS: Array<[AccessColumn, string]> = [['project', 'memory-access.colProjectMemories'], ['owner', 'memory-access.colAboutYou'], ['experience', 'memory-access.colLessons'], ['people', 'memory-access.colPeople'], ['task', 'memory-access.colTasks'], ['company', 'memory-access.colCompanyFacts'], ['department', 'memory-access.colDepartmentFacts']];

export function AccessView({ c, scope, tree }: { c: MemoryAccessController; scope: string; tree: ScopeTree | null }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  if (s.phase === 'error') return <p className="empty-note">{s.notice} <button type="button" className="link-button" onClick={() => void c.load()}>{tr('memory-access.tryAgain')}</button></p>;
  if (s.phase !== 'ready' || !s.overview) return <p className="empty-note" role="status">{tr('memory-access.readingAccess')}</p>;
  const departmentOf = (slug: string) => tree?.projects.find(p => p.slug === slug)?.departmentId ?? 'general';
  const scopes = chain(scope, departmentOf);
  const nameOf = (x: string) => x === 'company' ? tr('memory-access.companyDefaultName') : x.startsWith('department:') ? tree?.departments.find(d => d.id === x.slice(11))?.name ?? x.slice(11) : tree?.projects.find(p => p.slug === x.slice(8))?.name ?? x.slice(8);
  const agentName = (id: string) => s.agents.find(a => a.id === id)?.name ?? id;
  const readers = (slug: string) => s.counts?.projects[slug];
  const noteOf = (x: string) => x === 'company' ? (tree?.agents.total !== undefined ? tr('memory-access.allNAgents', { n: String(tree.agents.total) }) : tr('memory-access.allAgents')) : x.startsWith('department:') ? tr('memory-access.nProjects', { n: String(tree?.departments.find(d => d.id === x.slice(11))?.projects ?? 0) }) : readers(x.slice(8)) !== undefined ? tr('memory-access.thisProjectReadBy', { n: String(readers(x.slice(8))) }) : tr('memory-access.thisProject');
  const levels: Level[] = [
    ...scopes.map(x => ({ key: x, scope: x, agentId: null, label: nameOf(x), note: noteOf(x) })),
    ...c.exceptionAgents(scope).map(a => { const end = c.endsAt(scope, a); return { key: `${scope}|${a}`, scope, agentId: a, label: tr('memory-access.exception', { agentName: String(agentName(a)) }), note: end ? tr('memory-access.temporaryEnds', { slice: String(end.slice(0, 10)) }) : tr('memory-access.onlyIn', { nameOf: String(nameOf(scope)) }) }; }),
  ];
  const project = scope.startsWith('project:') ? scope.slice(8) : null;
  const e = s.effective;
  return <div className="mem-access">
    <div className="mem-access-head">
      <div><h3>{tr('memory-access.whoMayReadAndWrite')}</h3><p className="fine-print">{tr('memory-access.setOncePerLevelLower')}</p></div>
      <button type="button" className="primary" onClick={() => c.startException()} disabled={!!s.exception}>{tr('memory-access.addException')}</button>
    </div>
    {s.notice && <p className="card-notice" role="alert">{s.notice}</p>}
    {s.result && <p className="memory-status" role="status">{s.result}</p>}
    {s.exception && <form className="mem-card mem-exception" aria-label={tr('memory-access.newException')} onSubmit={ev => { ev.preventDefault(); c.addException(scope); }}>
      <div className="mem-add-row">
        <label>{tr('memory-access.agent')}<select value={s.exception.agentId} onChange={ev => c.editException({ agentId: ev.target.value })}><option value="">{tr('memory-access.chooseAnAgent')}</option>{s.agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label>{tr('memory-access.drawer')}<select value={s.exception.kind} onChange={ev => c.editException({ kind: ev.target.value as DrawerKind })}>{KIND_COLUMNS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label>{tr('memory-access.access')}<select value={s.exception.access} onChange={ev => c.editException({ access: ev.target.value as 'read' | 'write' | 'none' })}><option value="read">{tr('memory-access.read')}</option><option value="write">{tr('memory-access.readWrite')}</option><option value="none">{tr('memory-access.noAccess')}</option></select></label>
        <label>Until (optional)<input type="date" value={s.exception.until} onChange={ev => c.editException({ until: ev.target.value })}/></label>
        <label>{tr('memory-access.why')}<input value={s.exception.reason} maxLength={200} placeholder={tr('memory-access.eGLegalReview')} onChange={ev => c.editException({ reason: ev.target.value })}/></label>
      </div>
      <div className="actions"><button type="submit" className="primary" disabled={!s.exception.agentId}>{tr('memory-access.addToThePreview')}</button><button type="button" onClick={() => c.cancelException()}>{tr('memory-access.cancel')}</button></div>
      <p className="fine-print">{trn('memory-access.anExceptionAppliesIn', { nameOf: nameOf(scope) })}{scope === 'company' ? tr('memory-access.everywhereSuffix') : ''}{tr('memory-access.aDateMakesItTemporary')}</p>
    </form>}
    <div className="mem-access-body">
      <section className="mem-access-main" aria-label={tr('memory-access.inheritance')}>
        <div className="mem-grid" role="table" aria-label={tr('memory-access.accessByLevel')}>
          <div className="mem-grid-row mem-grid-head" role="row"><span role="columnheader">{tr('memory-access.level')}</span>{KIND_COLUMNS.map(([k, l]) => <span key={k} role="columnheader">{l}</span>)}</div>
          {levels.map((l, i) => <div key={l.key} className="mem-grid-row" role="row" data-own={i > 0 || undefined}>
            <span role="rowheader" className="mem-grid-level"><b>{l.label}</b><small className="fine-print">{l.note}</small></span>
            {KIND_COLUMNS.map(([k]) => { const cell = c.cell(levels, i, k);
              return <button key={k} type="button" role="cell" className="mem-grid-cell" data-own={cell.own || undefined} title={tr('memory-access.changeAtThisLevel')} disabled={s.busy} onClick={() => c.cycle(l, k, cell)}>{cellText(cell)}</button>; })}
          </div>)}
        </div>
        <p className="fine-print">{tr('memory-access.rReadWWriteNo')}</p>
        <section className="mem-card" aria-label={tr('memory-access.roleTemplates')}>
          <h3>{tr('memory-access.roleTemplates')}</h3>
          {s.overview.templates.length === 0 ? <p className="fine-print">{tr('memory-access.noRoleTemplatesYet')}</p>
            : <div className="mem-templates">{s.overview.templates.map(t => <button key={t.id} type="button" className="mem-template" aria-expanded={s.template?.template.id === t.id} onClick={() => (s.template?.template.id === t.id ? c.closeTemplate() : void c.openTemplate(t.id))}><b>{t.name}</b><span className="fine-print">{trn('memory-access.usedBy', { agents: t.agents })} {tr('memory-access.agentDative', { count: t.agents })} {trn('memory-access.readsWrites', { length: t.memoryRead.length, length2: t.memoryWrite.length })}{t.scopeRead ? tr('memory-access.companyDepartmentFacts', { value: String(t.scopeRead.join(', ') || 'none') }) : ''}</span></button>)}</div>}
          {s.template && <div className="mem-template-agents"><span className="fine-print">{s.template.template.name}: {s.template.agents.length ? s.template.agents.map(a => a.name).join(', ') : tr('memory-access.noAgentUsesItYet')}{s.template.nextCursor ? ' …' : ''}</span></div>}
        </section>
      </section>
      <aside className="mem-side">
        <section className="mem-card mem-check-agent" aria-label={tr('memory-access.checkOneAgent')}>
          <h3>{tr('memory-access.checkOneAgent')}</h3>
          <select aria-label={tr('memory-access.agent')} value={s.checkAgent} onChange={ev => void c.check(ev.target.value, project)}><option value="">{tr('memory-access.chooseAnAgent')}</option>{s.agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
          {e && <>
            <span>{tr('memory-access.effectiveHere')} <b>{KIND_COLUMNS.map(([k, l]) => `${l} ${e.kinds[k]?.write ? 'R+W' : e.kinds[k]?.read ? 'R' : '—'}`).join(' · ')}</b></span>
            <span className="fine-print">{e.template ? tr('memory-access.template', { name: String(e.template.name) }) : ''}{tr('memory-access.whyProjects', { why: whyText(e, 'project') || tr('memory-access.companyDefault') })}</span>
          </>}
        </section>
        <section className="mem-card" aria-label={tr('memory-access.whoReadsIt')}>
          <div className="mem-card-head"><h3>{tr('memory-access.whoReadsItHere')}</h3><select aria-label={tr('memory-access.what')} value={s.whoColumn} onChange={ev => void c.loadWho(scope, ev.target.value as AccessColumn)}>{WHO_COLUMNS.map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}</select></div>
          {!s.who ? <p className="fine-print" role="status">{tr('memory-access.counting')}</p> : <>
            <span>{trn('memory-access.agentsReadIn', { b: <b>{tr('memory-access.countOfTotal', { count: String(s.who.count), total: String(s.who.total) })}</b>, toLowerCase: ((w?: [AccessColumn, string]) => w && tr(w[1]).toLowerCase())(WHO_COLUMNS.find(w => w[0] === s.who!.column)), nameOf: nameOf(scope) })}</span>
            {s.who.agents.length > 0 && <ul className="mem-who">{s.who.agents.map(a => <li key={a.id}>{a.name}{a.write ? tr('memory-access.writes') : ''}{a.template ? ` · ${a.template}` : ''}{a.exception ? tr('memory-access.exception2') : ''}</li>)}</ul>}
            {s.who.nextCursor && <span className="fine-print">{tr('memory-access.andMore')}</span>}
          </>}
        </section>
        {s.changes.length > 0 && <section className="mem-card mem-preview" aria-label={tr('memory-access.previewBeforeSaving')}>
          <h3>{tr('memory-access.previewBeforeSaving')}</h3>
          {!s.preview ? <p className="fine-print" role="status">{s.busy ? tr('memory-access.countingWhoChanges') : tr('memory-access.noPreviewYet')}</p> : <>
            <span>{s.changes.length === 1 ? tr('memory-access.thisChange') : tr('memory-access.theseChanges', { length: String(s.changes.length) })} {s.preview.agentsAffected ? <>{tr('memory-access.changeVerb', { count: s.changes.length })} {tr('memory-access.accessFor')} <b>{s.preview.agentsAffected} {tr('memory-access.agentNoun', { count: s.preview.agentsAffected })}</b> in <b>{s.preview.projectsAffected} {tr('memory-access.projectNoun', { count: s.preview.projectsAffected })}</b></> : tr('memory-access.nobodySAccessToday', { value: tr('memory-access.changeVerb', { count: s.changes.length }) })}{s.preview.widened ? tr('memory-access.getMore', { widened: String(s.preview.widened) }) : ''}{s.preview.narrowed ? tr('memory-access.getLess', { narrowed: String(s.preview.narrowed) }) : ''}.</span>
            <div className="actions"><button type="button" className="primary" disabled={s.busy} onClick={() => void c.apply()}>{s.preview.agentsAffected ? tr('memory-access.applyTo', { n: String(s.preview.agentsAffected) }) : tr('memory-access.apply')}</button><button type="button" onClick={() => c.toggleSample()} disabled={!s.preview.sample.length}>{s.showSample ? tr('memory-access.hideTheList') : tr('memory-access.seeTheList')}</button><button type="button" onClick={() => c.discard()}>{tr('memory-access.discard')}</button></div>
            {s.showSample && <ul className="mem-sample">{s.preview.sample.map(x => <li key={x.agentId + x.project}>{x.agentName}{x.project ? ` · ${x.project}` : ''}{trn('memory-access.readsWrites2', { length: x.before.read.length, length2: x.after.read.length, length3: x.before.write.length, length4: x.after.write.length })}</li>)}</ul>}
          </>}
        </section>}
        <section className="mem-card" aria-label={tr('memory-access.alwaysTrue')}>
          <h3>{tr('memory-access.alwaysTrue')}</h3>
          <span className="fine-print">{tr('memory-access.outsideSendersChannelsNeverRead')}</span>
          <span className="fine-print">{tr('memory-access.anAgentNeverGetsMore')}</span>
          <span className="fine-print">{tr('memory-access.anAgentNeverGetsMore2')}</span>
          <span className="fine-print">{tr('memory-access.everyChangeIsInThe')}</span>
        </section>
      </aside>
    </div>
  </div>;
}
