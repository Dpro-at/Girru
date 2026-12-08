// NEEDS-ONE-01 (Mohamed 2026-12-01: one place for decisions): Approvals › Memory
// questions. What memory waits for you to decide — conflicts, facts an agent
// wants to keep, new links, task-number questions, hidden keys, open questions
// and corrections — moved here from Memory › Needs you. It reuses the same
// views (NeedsYou, Corrected after use, Open questions) and their inspectors.
// Reports that need no decision (files read, duplicates found) stay in
// Memory › Memory helper.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { SessionClient } from './session';
import { MemoryDesktopController } from './memory-desktop';
import { MemoryReviewController } from './memory-review';
import { MemoryTrustController } from './memory-trust';
import { ProjectFilesController } from './project-files';
import { HiddenKeysController } from './memory-hidden-keys';
import { NeedsYou } from './MemoryNeeds';
import { CorrectedInspector, CorrectedView, NeedsViews, QuestionInspector, QuestionsView } from './MemoryTrust';
import { IconButton, Notice } from './desktop-ui';
import { storeSwitches, useStoreP6, useStoreP9b } from './store-switches';
import { PROJECT_FILES_NEEDS_PATH } from './project-files-contract.js';
import { TRUST_WAITING_PATH } from './memory-trust-contract.js';
import { tr as i18nTr } from './i18n';

/** Everything that waits for a decision, by kind. */
export type DecisionParts = Readonly<{ reviews: number; taskProblems: number; hiddenKeys: number; openQuestions: number; corrected: number }>;
const n = (v: number | undefined) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
/** The "To decide" view: memory reviews, task-number questions and hidden keys. */
export const toDecideCount = (p: Partial<DecisionParts>) => n(p.reviews) + n(p.taskProblems) + n(p.hiddenKeys);
/** One number for the whole place, the Approvals sidebar and the footer badge (they never disagree). */
export const decisionCount = (p: Partial<DecisionParts>) => toDecideCount(p) + n(p.openQuestions) + n(p.corrected);
/** The line under the title: never "0 questions". */
export const decisionsLine = (total: number) => (total > 0 ? i18nTr('memory.decisionsWaitingForYou', { count: total }) : i18nTr('memory.nothingWaitsForYou'));

type Wire = { request: (r: never) => Promise<{ status: number; body: unknown }> };
async function get(client: Wire, path: string): Promise<unknown | null> {
  try { const r = await client.request({ method: 'GET', path } as never); return r.status === 200 ? r.body : null; } catch { return null; }
}
const list = (body: unknown, key: string): unknown[] | null => {
  const v = body && typeof body === 'object' ? (body as Record<string, unknown>)[key] : null;
  return Array.isArray(v) ? v : null;
};

/** Reads what waits, with the same reads as the page. Null when the reviews cannot be read (unknown). */
export async function readDecisionParts(client: Wire, on: { p6?: boolean; p9b?: boolean }): Promise<DecisionParts | null> {
  const [p, l, k, f, t] = await Promise.all([
    get(client, '/api/memory/proposals?status=pending'),
    get(client, '/api/memory/graph/links?status=pending&limit=500'),
    get(client, '/api/memory/scopes/hidden-keys'),
    on.p6 ? get(client, PROJECT_FILES_NEEDS_PATH) : Promise.resolve(null),
    on.p9b ? get(client, TRUST_WAITING_PATH) : Promise.resolve(null),
  ]);
  const proposals = list(p, 'proposals');
  if (!proposals) return null;
  const w = t && typeof t === 'object' ? t as { questions?: number; corrected?: number } : {};
  return {
    reviews: proposals.filter(x => (x as { status?: string } | null)?.status === 'pending').length + (list(l, 'links')?.length ?? 0),
    taskProblems: list(f, 'items')?.length ?? 0, hiddenKeys: list(k, 'drawers')?.length ?? 0,
    openQuestions: n(w.questions), corrected: n(w.corrected),
  };
}

/** The badge count for Approvals (sidebar place and footer). Owner only; null while unknown. */
export function useMemoryDecisionCount(client: SessionClient, enabled: boolean) {
  const [count, setCount] = useState<number | null>(null), [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion(v => v + 1), []);
  useEffect(() => {
    if (!enabled) { setCount(null); return; }
    let stopped = false, running = false;
    const load = async () => {
      if (running) return; running = true;
      try { const sw = await storeSwitches(client); const parts = await readDecisionParts(client as unknown as Wire, { p6: !!sw.p6, p9b: !!sw.p9b }); if (!stopped) setCount(parts ? decisionCount(parts) : null); }
      finally { running = false; }
    };
    void load(); const timer = setInterval(() => void load(), 30000);
    return () => { stopped = true; clearInterval(timer); };
  }, [client, enabled, version]);
  return { count, reload };
}

/** Another page asks to open one memory question (a night idea, an import to review, a chat's card: "p:<id>" or "q:<id>"). */
export type MemoryDecisionsFocus = Readonly<{ item?: string; n: number }>;

type C = { d: MemoryDesktopController; rv: MemoryReviewController; tr: MemoryTrustController; pf: ProjectFilesController; hk: HiddenKeysController };
const noop = () => () => {};
function useStore<S>(store: { subscribe: (fn: () => void) => () => void; getSnapshot: () => S } | undefined): S | undefined {
  return useSyncExternalStore(store?.subscribe ?? noop, store?.getSnapshot ?? (() => undefined), store?.getSnapshot ?? (() => undefined)) as S | undefined;
}
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent ?? '');

/** Approvals › Memory questions: one toolbar (the three views, list or one at a time, Undo), the list, and an inspector. */
export function MemoryDecisions({ client, active, focus, onOpenChat, onChanged }: {
  client: SessionClient; active: boolean; focus?: MemoryDecisionsFocus | null;
  onOpenChat?: (conversationId: string) => void; /** Something was decided or read again: the badge reads again. */ onChanged?: () => void;
}) {
  const changed = useRef(onChanged); changed.current = onChanged;
  const [k, setK] = useState<C>();
  useEffect(() => {
    const d = new MemoryDesktopController(client);
    const rv = new MemoryReviewController(client, () => changed.current?.());
    const tr = new MemoryTrustController(client, d);
    const pf = new ProjectFilesController(client); pf.say = text => d.say(text); pf.onSuggestions = () => void rv.load();
    const hk = new HiddenKeysController(client);
    setK({ d, rv, tr, pf, hk });
    return () => { d.dispose(); rv.dispose(); tr.dispose(); pf.dispose(); };
  }, [client]);
  const p6 = useStoreP6(client), p9b = useStoreP9b(client);
  const ds = useStore(k?.d), rs = useStore(k?.rv), ts = useStore(k?.tr), fs = useStore(k?.pf), hs = useStore(k?.hk);
  // Read again every time the place opens: questions that came while it was closed show at once.
  useEffect(() => {
    if (!active || !k) return;
    void k.rv.load(); void k.hk.load();
    if (p6) void k.pf.loadProblems();
    if (p9b) void k.tr.loadWaiting();
  }, [active, k, p6, p9b]);
  // Entering with nothing to decide opens the first view that has something.
  const entered = useRef(false);
  useEffect(() => {
    if (!active || !k || !p9b) { entered.current = false; return; }
    if (entered.current || rs?.phase !== 'ready') return;
    const w = k.tr.getSnapshot().waiting;
    if (rs.items.length || (!w.corrected && !w.questions)) { entered.current = rs.items.length > 0; return; }
    entered.current = true;
    if (k.tr.getSnapshot().view === 'decide') k.tr.setView(w.corrected ? 'corrected' : 'questions');
  }, [active, k, p9b, rs?.phase, ts?.waiting]);
  // A question asked for from another page (Memory helper's idea): show it.
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    if (!focus || !k) return;
    // NEEDS-ONE-01: a chat's card opens its open question ("q:<id>") in Open questions.
    const asked = p9b && focus.item?.startsWith('q:') ? focus.item.slice(2) : null;
    if (asked) { wanted.current = null; entered.current = true; k.tr.setView('questions'); k.tr.select(asked); return; }
    wanted.current = focus.item ?? null; if (k.tr.getSnapshot().view !== 'decide') k.tr.setView('decide');
  }, [focus?.n, k]);
  useEffect(() => {
    const key = wanted.current;
    if (!key || !k || rs?.phase !== 'ready') return;
    wanted.current = null;
    if (rs.items.some(i => i.key === key)) void k.rv.openItem(key);
  }, [k, rs?.phase, rs?.items, focus?.n]);
  const undo = useCallback(() => { if (!k) return; void k.d.undo().then(() => { void k.rv.load(); void k.tr.loadWaiting(); k.tr.setView(k.tr.getSnapshot().view); }); }, [k]);
  // ⌘Z undoes the last change here, like in Memory.
  useEffect(() => {
    if (!active || !k) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('.dk-sheet-scrim, .dk-menu')) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && k.d.getSnapshot().undoDepth > 0) { e.preventDefault(); undo(); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [active, k, undo]);
  const toDecide = toDecideCount({ reviews: rs?.phase === 'ready' ? rs.items.length : 0, taskProblems: p6 && Array.isArray(fs?.problems) ? fs.problems.length : 0, hiddenKeys: hs?.drawers.length ?? 0 });
  const total = toDecide + (p9b && ts ? n(ts.waiting.questions) + n(ts.waiting.corrected) : 0);
  useEffect(() => { if (rs?.phase === 'ready') changed.current?.(); }, [total, rs?.phase]);
  if (!k || !ds || !rs || !ts) return <section className="dk-mem" aria-label={i18nTr('memory.memoryQuestions')}><p className="dk-empty" role="status">{i18nTr('memory.readingWhatWaitsForYou')}</p></section>;
  const { d, rv, tr, pf, hk } = k;
  const view = p9b ? ts.view : 'decide';
  const names = rs.agents;
  const drawers = [{ id: 'owner', name: i18nTr('memory.aboutYou') }, ...rs.openProjects.map(slug => ({ id: `project:${slug}`, name: rs.projects[slug] ?? slug }))];
  const content = view === 'corrected' ? <CorrectedView c={tr} names={names}/>
    : view === 'questions' ? <QuestionsView c={tr} names={names}/>
    : <NeedsYou c={rv} mode={ds.needsMode} onOpenChat={onOpenChat} design={d} files={p6 ? pf : undefined} client={client} hidden={hk} projectName={dr => rv.projectName(dr)}/>;
  const inspector = view === 'corrected' ? <CorrectedInspector c={tr} names={names} onOpenChat={onOpenChat}/>
    : view === 'questions' ? <QuestionInspector c={tr} names={names} drawers={drawers}/> : null;
  return <section className="dk-mem memory-decisions" aria-label={i18nTr('memory.memoryQuestions')} data-inspector={inspector ? 'open' : undefined}>
    <div className="dk-content">
      <header className="dk-toolbar">
        <div className="dk-title"><h2>{i18nTr('memory.memoryQuestions')}</h2><span className="dk-sub">{rs.phase === 'ready' ? decisionsLine(total) : ''}</span></div>
        <span className="dk-toolbar-gap"/>
        {p9b && <NeedsViews c={tr} waiting={toDecide}/>}
        {view === 'decide' && <IconButton icon={ds.needsMode === 'one' ? 'list' : 'inbox'} label={ds.needsMode === 'one' ? i18nTr('memory.showAsAList') : i18nTr('memory.oneAtATime')} onClick={() => d.setNeedsMode(ds.needsMode === 'one' ? 'list' : 'one')}/>}
        {ds.undoDepth > 0 && <IconButton icon="undo" label={i18nTr('memory.undo')} shortcut={isMac ? '⌘Z' : 'Ctrl+Z'} disabled={ds.busy} onClick={undo}/>}
        <IconButton icon="refresh" label={i18nTr('memory.readAgain')} onClick={() => { void rv.load(); void hk.load(); if (p6) void pf.loadProblems(); if (p9b) void tr.loadWaiting(); }}/>
      </header>
      <div className="dk-body">{content}</div>
    </div>
    {inspector && <aside className="dk-inspector" aria-label={i18nTr('memory.details')}>{inspector}</aside>}
    <Notice toast={ds.toast} onUndo={undo} onDone={id => d.dismiss(id)}/>
  </section>;
}
