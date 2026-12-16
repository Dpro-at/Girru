// MEM-UI-01 P7 (board M7, with M13 / M15 / M16 changes): health check with the
// safe-fix dialog, review rules per scope, speed, backup.
import { useSyncExternalStore } from 'react';
import { CHECKS, MemoryHealthController } from './memory-health';
import type { RulesDraft } from './memory-health';
import { ago, drawerName } from './memory-store';
import { SafeFixDialog } from './MemoryDialogs';
import type { CacheMetrics } from './memory-recall-contract.js';
import { SLOW_MEMORY_MS, speedRows } from './reply-timings';
import { tr, trn } from './i18n';

const DAYS = ['memory-health.daySunday', 'memory-health.dayMonday', 'memory-health.dayTuesday', 'memory-health.dayWednesday', 'memory-health.dayThursday', 'memory-health.dayFriday', 'memory-health.daySaturday'];
const scopeName = (x: string) => (x === 'default' ? tr('memory-health.scopeDefault') : x === 'company' ? tr('memory-health.scopeCompany') : x.startsWith('department:') ? tr('memory-health.scopeDepartment', { name: x.slice(11) }) : drawerName(x));

/** Speed: cache hit rates as bars, then the numbers (Health › cache and a reply's details, board M15). */
export function SpeedCard({ m, title = tr('memory-health.speedTitle') }: { m: CacheMetrics | null; title?: string }) {
  const rate = (x: number | null | undefined) => (x === null || x === undefined ? null : Math.round(x * 100));
  const bars: Array<[string, string, number | null]> = [['Context pack', tr('memory-health.barContextPack'), rate(m?.recent.packHitRate ?? m?.process.caches.pack.hitRate)], ['Recall', tr('memory-health.barRecall'), rate(m?.process.caches.recall.hitRate)], ['Search by meaning', tr('memory-health.barSearchByMeaning'), rate(m?.process.caches.embedding.hitRate)]];
  const sec = (ms: number | null | undefined) => (ms === null || ms === undefined ? '—' : `${(ms / 1000).toFixed(1)} s`);
  const chars = m?.recent.avgPackChars ?? m?.process.packChars.avg;
  return <section className="mem-card mem-speed" aria-label={tr('memory-health.cacheAndContext')}>
    <div className="mem-card-head"><h3>{title}</h3><span className="fine-print">{m?.recent.turns ? tr('memory-health.lastReplies', { turns: String(m.recent.turns) }) : tr('memory-health.sinceStart')}</span></div>
    {bars.map(([id, label, v]) => <div key={id} className="mem-speed-bar"><span>{label}</span><span className="mem-speed-track"><span style={{ inlineSize: `${v ?? 0}%` }} data-bar={id}/></span><span>{v === null ? '—' : `${v}%`}</span></div>)}
    <span className="mem-line"><span>{tr('memory-health.packSizeAverage')}</span><span>{chars ? tr('memory-health.kTokens', { value2: String((Math.round(chars / 400) / 10).toFixed(1)) }) : '—'}</span></span>
    <span className="mem-line"><span>{tr('memory-health.firstWordP50P90')}</span><span>{sec(m?.recent.ttftMs.p50 ?? m?.process.ttftMs.p50)} · {sec(m?.recent.ttftMs.p90 ?? m?.process.ttftMs.p90)}</span></span>
    <span className="mem-line"><span>{tr('memory-health.modelContextWindow')}</span><span>{m?.budget.numCtx ? `${Math.round(m.budget.numCtx / 1024)}k` : '—'}</span></span>
    <span className="mem-line"><span>{tr('memory-health.summaryBudget')}</span><span>{m ? (m.budget.summaryTokens > 0 ? tr('memory-health.kTokens2', { value2: String((m.budget.summaryTokens / 1000).toFixed(1)) }) : 'off') : '—'}</span></span>
    <span className="mem-line"><span>{tr('memory-health.modelKeptLoaded')}</span><span>{m?.budget.keepAlive || '—'}</span></span>
    <span className="fine-print">{tr('memory-health.aCacheEntryIsDropped')}</span>
  </section>;
}

/**
 * Board RT2 (approved 2026-11-29): reply speed over the last 50 replies, as lines
 * (no tiles). Its own card until Health gets the five-row layout (P9a), where it
 * becomes the Remembering row's inspector.
 */
export function ReplySpeedCard({ m }: { m: CacheMetrics | null }) {
  const rows = speedRows(m?.speed);
  return <section className="mem-card" aria-label={tr('memory-health.replySpeed')} data-attention={m?.speed?.slow || undefined}>
    <div className="mem-card-head"><h3>{tr('memory-health.replySpeed')}</h3><span className="fine-print">{m?.speed?.replies ? tr('memory-health.lastReplies2', { replies: String(m.speed.replies) }) : ''}</span></div>
    {rows ? rows.map(r => <span key={r.label} className="mem-line"><span>{r.label}</span><span>{r.value}</span></span>) : <p className="fine-print">{tr('memory-health.noReplyHasTimesYet')}</p>}
    {m?.speed?.slow && <p className="card-notice" role="status">{trn('memory-health.memoryTookMoreThanS', { value: SLOW_MEMORY_MS / 1000 })}</p>}
    <span className="fine-print">{tr('memory-health.theSlowestMemoryTimesAre')}</span>
  </section>;
}

const TTL = [30, 60, 90, 180, 365];

/** `part` shows only the health and backup half or only the rules half (Settings › Memory has a pane for each). */
export function HealthView({ c, conflicts, onReview, onFiles, part }: { c: MemoryHealthController; conflicts: number | null; onReview: () => void; onFiles: () => void; part?: 'health' | 'rules' }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  if (s.phase === 'error') return <p className="empty-note">{s.notice} <button type="button" className="link-button" onClick={() => void c.load()}>{tr('memory-health.tryAgain')}</button></p>;
  if (s.phase !== 'ready') return <p className="empty-note" role="status">{tr('memory-health.checkingTheMemory')}</p>;
  const r = s.report; const m = s.metrics; const rd = s.retentionDraft; const id = s.importDraft;
  const fixTotal = c.count(c.fixable());
  return <div className="mem-health">
    {s.notice && !s.fixing && <p className="card-notice" role="alert">{s.notice}</p>}
    {s.result && <p className="memory-status" role="status">{s.result}</p>}
    <SafeFixDialog c={c}/>
    <div className="mem-health-grid">
      {part !== 'rules' && <section className="mem-card" aria-label={tr('memory-health.healthCheck')}>
        <div className="mem-card-head"><h3>{tr('memory-health.healthCheck')}</h3><span className="fine-print">{r ? tr('memory-health.checkedMemories', { value: String(ago(r.checkedAt) === 'now' ? 'just now' : `${ago(r.checkedAt)} ago`), total: String(r.total) }) : tr('memory-health.notChecked')}</span></div>
        {CHECKS.map(ch => { const n = c.count(ch.kinds);
          return <div key={ch.label} className="mem-check"><span className="mem-dot" data-health={n ? 'attention' : 'ok'}/><span className="mem-check-label">{ch.label}<small className="fine-print"><span title={ch.kinds.includes('embedding-missing') && r?.embeddingModel ? tr('memory-health.indexedWith', { embeddingModel: String(r.embeddingModel) }) : undefined}>{ch.note}</span></small></span><span className="mem-check-count">{n}</span></div>; })}
        {s.chats && <div className="mem-check" data-check="coding-chats"><span className="mem-dot" data-health={s.chats.state === 'needs_you' ? 'attention' : 'ok'}/>
          <span className="mem-check-label">{tr('memory-health.chatsFromCodingApps')}<small className="fine-print">{s.chats.word}. {s.chats.note}</small></span>
          {s.chats.detail.canReadAgain > 0 && !s.chats.detail.waitingForNight
            ? <button type="button" className="link-button mem-check-count" disabled={s.busy} title={tr('memory-health.readAgainHint')} onClick={() => void c.readChatsAgain()}>{tr('memory-health.readAgain')}</button>
            : <span className="mem-check-count" aria-hidden="true"/>}</div>}
        <div className="mem-check"><span className="mem-dot" data-health={conflicts ? 'problem' : 'ok'}/><span className="mem-check-label">{trn('memory-health.openConflicts', { small: <small className="fine-print">{tr('memory-health.waitingInReview')}</small> })}</span><button type="button" className="link-button mem-check-count" onClick={onReview}>{conflicts ?? '…'}</button></div>
        {!s.fixing && <div className="actions mem-push-down">
          <button type="button" disabled={s.busy} onClick={() => void c.check()}>{tr('memory-health.checkAgain')}</button>
          <button type="button" className="primary" disabled={s.busy || !fixTotal} onClick={() => c.startFix()}>{trn('memory-health.reviewSafeFixes', { fixTotal: fixTotal })}</button>
        </div>}
        {s.fixed && <p className="fine-print" role="status">{trn('memory-health.fixed', { reduce: Object.values(s.fixed.fixed).reduce((a, b) => a + b, 0) })}{s.fixed.skipped.length ? tr('memory-health.skippedChangedMeanwhile', { length: String(s.fixed.skipped.length) }) : ''}.</p>}
        <span className="fine-print">{tr('memory-health.nothingChangesUntilYouConfirm')}</span>
      </section>}
      {part !== 'health' && <section className="mem-card" aria-label={tr('memory-health.rules')}>
        <div className="mem-card-head"><h3>{tr('memory-health.rules')}</h3><span className="fine-print">{s.rules ? (s.rules.scope === 'company' ? tr('memory-health.forTheWholeCompany') : tr('memory-health.forScope', { scope: String(scopeName(s.rules.scope)) })) : ''}</span></div>
        {s.rules && s.rulesDraft ? <RuleFields c={c} d={s.rulesDraft} from={s.rules.effective.from} company={s.rules.scope === 'company'}/> : <>
          <div className="mem-rule"><span>{tr('memory-health.routineFacts')}</span><span className="fine-print">{tr('memory-health.savedAutomatically')}</span></div>
          <div className="mem-rule"><span>{tr('memory-health.importantFactsFamilyMoneyHealth')}</span><span className="fine-print">{tr('memory-health.askMeFirstReview')}</span></div>
          <div className="mem-rule"><span>{tr('memory-health.whenANewFactContradicts')}</span><span className="fine-print">{tr('memory-health.askMeReviewKeepNew')}</span></div>
        </>}
        {rd && <>
          <label className="check mem-rule"><input type="checkbox" checked={rd.enabled} onChange={e => c.editRetention({ enabled: e.target.checked })}/>{tr('memory-health.applyTheKeepingRulesBelow')}</label>
          <label className="mem-rule-field">{tr('memory-health.keepTaskNotes')}<select value={rd.taskTtlDays} onChange={e => c.editRetention({ taskTtlDays: Number(e.target.value) })}>{[...new Set([...TTL, rd.taskTtlDays])].sort((a, b) => a - b).map(d => <option key={d} value={d}>{trn('memory-health.daysThenForget', { d: d })}</option>)}</select></label>
          <label className="mem-rule-field">{tr('memory-health.summariseLessonsOlderThan')}<select value={rd.experienceAfterDays} onChange={e => c.editRetention({ experienceAfterDays: Number(e.target.value) })}>{[...new Set([...TTL, rd.experienceAfterDays])].sort((a, b) => a - b).map(d => <option key={d} value={d}>{d} days</option>)}</select></label>
        </>}
        {id && part !== 'rules' && <label className="mem-rule-field">{tr('memory-health.importFromOtherAgents')}<select value={id.enabled ? id.intervalMinutes : 0} onChange={e => { const v = Number(e.target.value); c.editImport(v ? { enabled: true, intervalMinutes: v as 15 | 30 | 60 } : { enabled: false }); }}>
          <option value={0}>{tr('memory-health.off')}</option><option value={15}>{tr('memory-health.every15Minutes')}</option><option value={30}>{tr('memory-health.every30Minutes')}</option><option value={60}>{tr('memory-health.every60Minutes')}</option></select></label>}
        {!(s.rules?.scope === 'company') && <div className="mem-rule"><span>{tr('memory-health.weeklySummary')}</span><span className="fine-print">{tr('memory-health.builtEachWeekReadIt')}</span></div>}
        <div className="actions"><button type="button" className="primary" disabled={s.busy || !c.rulesChanged()} onClick={() => void c.saveRules()}>{tr('memory-health.saveRules')}</button></div>
        <span className="mem-secret-note">{tr('memory-health.secretsAreNeverSavedTo')}</span>
      </section>}
      {part !== 'rules' && <div className="mem-col">
        <ReplySpeedCard m={m}/>
        <SpeedCard m={m}/>
        <section className="mem-card" aria-label={tr('memory-health.backup')}>
          <h3>{tr('memory-health.backupAndExport')}</h3>
          <p>{tr('memory-health.readableFilesPerDrawerKept')}</p>
          <div className="actions"><button type="button" disabled={s.busy} onClick={() => void download(c)}>{tr('memory-health.exportAllMemory')}</button><button type="button" onClick={onFiles}>{tr('memory-health.openAsFiles')}</button></div>
        </section>
      </div>}
    </div>
  </div>;
}

async function download(c: MemoryHealthController) {
  const out = await c.exportAll();
  if (!out || typeof document === 'undefined') return;
  const url = URL.createObjectURL(new Blob([out.text], { type: 'text/markdown' }));
  const a = document.createElement('a'); a.href = url; a.download = `girru-memory-${new Date().toISOString().slice(0, 10)}.md`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The scope's review rules: its own value or "as <parent>" (inherit); the weekly summary time for the company. */
function RuleFields({ c, d, from, company }: { c: MemoryHealthController; d: RulesDraft; from: Record<'routine' | 'important' | 'contradiction', string>; company: boolean }) {
  const inherit = (k: 'routine' | 'important' | 'contradiction') => <option value="inherit">{company ? tr('memory-health.default') : tr('memory-health.as', { scopeName: String(scopeName(from[k] === 'default' ? 'company' : from[k])) })}</option>;
  return <>
    <label className="mem-rule-field">{tr('memory-health.routineFacts')}<select value={d.routine} onChange={e => c.editScopeRules({ routine: e.target.value as RulesDraft['routine'] })}>{inherit('routine')}<option value="save">{tr('memory-health.saveAutomatically')}</option><option value="ask">{tr('memory-health.askMeFirstReview')}</option></select></label>
    <label className="mem-rule-field">{tr('memory-health.importantFactsFamilyMoneyHealth')}<select value={d.important} onChange={e => c.editScopeRules({ important: e.target.value as RulesDraft['important'] })}>{inherit('important')}<option value="ask">{tr('memory-health.askMeFirstReview')}</option><option value="save">{tr('memory-health.saveAutomatically')}</option></select></label>
    <label className="mem-rule-field">{tr('memory-health.whenANewFactContradicts')}<select value={d.contradiction} onChange={e => c.editScopeRules({ contradiction: e.target.value as RulesDraft['contradiction'] })}>{inherit('contradiction')}<option value="ask">{tr('memory-health.askMeKeepNewOld')}</option><option value="keep_new">{tr('memory-health.keepTheNewOne')}</option><option value="keep_both">{tr('memory-health.keepBoth')}</option></select></label>
    {company && <label className="mem-rule-field">{tr('memory-health.weeklySummary')}<span className="mem-rule-pair">
      <select aria-label={tr('memory-health.weeklySummaryDay')} value={d.weeklyDay} onChange={e => c.editScopeRules({ weeklyDay: Number(e.target.value) })}>{DAYS.map((x, i) => <option key={x} value={i}>{tr(x)}</option>)}</select>
      <select aria-label={tr('memory-health.weeklySummaryHour')} value={d.weeklyHour} onChange={e => c.editScopeRules({ weeklyHour: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select>
    </span></label>}
    <span className="fine-print">{tr('memory-health.credentialsOutsideSendersPermissionsAnd')}</span>
  </>;
}
