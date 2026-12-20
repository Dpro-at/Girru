// AVATAR-2D-MOTION-01: one card per 2D motion collection (Shapes, Stick Figures, ASCII Souls) in the avatar gallery,
// and its sheet: the characters on the left, the chosen one moving on the right with every move it has, and one main
// action, Use for <agent>. It reuses the avatar set window (AVATAR-SETS-01, boards AS1–AS4). Nothing is downloaded to
// look: the engine draws the preview; only the character used is fetched from the Store, as one avatar.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from '../desktop-ui';
import { UiIcon } from '../ui-icons';
import { tr } from '../i18n';
import { COLLECTIONS, motionsOf, voiceOnly } from './catalog';
import type { MotionEngineId, MotionSpec, MotionView } from './catalog';
import type { SessionClient } from '../session';
import { MotionPlayer } from './MotionPlayer';

export type MotionMember = { id: string; name: string; summary?: string; usable: boolean; motion?: MotionSpec; collection?: { id: string; name: string } };
export type MotionCollection<T extends MotionMember> = { id: MotionEngineId; name: string; items: T[] };

/** The collections in a gallery list, each with its members in the collection's own order (index = character). */
export function motionCollections<T extends MotionMember>(items: readonly T[]): MotionCollection<T>[] {
  const out: MotionCollection<T>[] = [];
  for (const [id, c] of Object.entries(COLLECTIONS) as [Exclude<MotionEngineId, 'painted'>, typeof COLLECTIONS['shapes']][]) {
    const order = new Map(c.options.map(([o], i) => [o, i]));
    const members = items.filter(x => x.collection && x.motion?.engine === id && order.has(x.motion.character)).sort((a, b) => order.get(a.motion!.character)! - order.get(b.motion!.character)!);
    if (members.length) out.push({ id, name: members[0].collection?.name || c.name, items: members });
  }
  return out;
}
/** Whether a gallery item is shown inside its collection's card instead of its own card. */
export const inCollection = (x: MotionMember) => !!x.collection && !!x.motion && x.motion.engine !== 'painted' && x.motion.engine in COLLECTIONS;

const countLine = (c: MotionCollection<MotionMember>) => {
  const moves = c.id === 'ascii-souls' ? tr('avatar.motionSetDrawings') : tr('avatar.motionSetMoves', { count: String(motionsOf(c.items[0]?.motion).length) });
  return tr('avatar.motionSetCount', { count: String(c.items.length), moves });
};

/** A collection's card: four of its characters moving would cost four players; the card shows four still covers. */
export function MotionSetCard({ set, cover, onOpen }: { set: MotionCollection<MotionMember>; cover: (x: MotionMember) => ReactNode; onOpen: () => void }) {
  const picks = useMemo(() => Array.from({ length: Math.min(4, set.items.length) }, (_, i) => set.items[Math.floor(i * set.items.length / Math.min(4, set.items.length))]), [set.items]);
  return <button type="button" className="as-card gm-set-card" onClick={onOpen} title={set.name}>
    <span className="gm-set-covers" data-count={picks.length} aria-hidden="true">{picks.map(x => <span key={x.id}>{cover(x)}</span>)}</span>
    <span className="as-card-text"><b>{set.name}</b><small>{countLine(set)}</small>
      {set.id === 'ascii-souls' ? <span className="as-tag">{tr('avatar.motionSetVoiceOnly')}</span> : <span className="as-tag">{tr('avatar.motionAnimates')}</span>}</span>
  </button>;
}

const VIEWS: { id: MotionView; key: string }[] = [{ id: 'head', key: 'avatar.motionShowHead' }, { id: 'half', key: 'avatar.motionShowHalf' }, { id: 'full', key: 'avatar.motionShowFull' }];

export function MotionSetSheet<T extends MotionMember>({ set, agentName, inUse, busy, cover, onUse, onClose, client }: {
  client?: SessionClient;
  set: MotionCollection<T>; agentName: string; inUse: string | null; busy: string;
  cover: (x: T) => ReactNode;
  /** Use the character for the agent (the gallery's own pick: downloads it from the Store when needed, with Undo). */
  onUse?: (x: T) => void; onClose: () => void;
}) {
  const [chosen, setChosen] = useState<T>(() => set.items.find(x => x.id === inUse) ?? set.items[0]);
  const [move, setMove] = useState<string>('auto');
  const [view, setView] = useState<MotionView>('full');
  const [search, setSearch] = useState('');
  const [moveSearch, setMoveSearch] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const done = useRef(onClose); done.current = onClose;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.dk-menu')) { e.preventDefault(); e.stopPropagation(); done.current(); } };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  useEffect(() => { list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, []);
  const q = search.trim().toLowerCase();
  const shown = q ? set.items.filter(x => x.name.toLowerCase().includes(q)) : set.items;
  const spec = chosen.motion!;
  const [talking, setTalking] = useState(false);
  const [rig, setRig] = useState<{ id: string; images: Record<string, string> | null } | null>(null);
  useEffect(() => {
    if (spec.engine !== 'painted' || !client) return;
    let alive = true;
    void client.request({ method: 'GET', path: `/api/avatar-library/${chosen.id}/rig` } as never).then(r => {
      if (r.status !== 200) throw Error('rig');
      if (alive) setRig({ id: chosen.id, images: (r.body as { images: Record<string, string> }).images });
    }).catch(() => { if (alive) setRig({ id: chosen.id, images: null }); });
    return () => { alive = false; };
  }, [client, chosen.id, spec.engine]);
  const moves = motionsOf(spec);
  // 100 moves do not fit: the list scrolls and a search box finds one by name.
  const mq = moveSearch.trim().toLowerCase();
  const movesShown = [{ id: 'auto', name: tr('avatar.motionAuto') }, ...moves].filter(m => !mq || m.id === move || m.name.toLowerCase().includes(mq));
  const pick = (x: T) => { setChosen(x); };
  const onListKey = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const i = shown.findIndex(x => x.id === chosen.id), next = shown[Math.max(0, Math.min(shown.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (!next) return;
    pick(next);
    list.current?.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.focus();
  };
  const used = inUse === chosen.id;
  const main = used ? tr('avatar.motionInUse') : busy || tr('avatar.motionUseFor', { name: agentName });
  const host = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('.app-shell');
  const win = <div className="avg-scrim as-scrim" data-window={host ? true : undefined} onMouseDown={e => { if (e.target === e.currentTarget) done.current(); }}>
    <section className="as-win gm-sheet" role="dialog" aria-modal="true" aria-label={set.name} onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && onUse && chosen.usable && !used && !busy) { e.preventDefault(); onUse(chosen); } }}>
      <header className="as-head"><b>{set.name}</b><small>{countLine(set)}</small><span className="as-spacer" />
        <label className="avg-search"><UiIcon name="search" size={14} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder={tr('avatar.motionSearch', { set: set.name })} aria-label={tr('avatar.motionSearch', { set: set.name })} /></label>
        <IconButton icon="close" label={tr('avatar.closeEsc')} onClick={() => done.current()} /></header>
      <div className="as-sheet">
        <div className="as-body">
          <div className="as-chars" role="listbox" aria-label={tr('avatar.motionCharacters')} ref={list} onKeyDown={onListKey}>
            {shown.map(x => <button key={x.id} type="button" role="option" data-id={x.id} aria-selected={x.id === chosen.id} tabIndex={x.id === chosen.id ? 0 : -1} className="as-char" title={x.summary || x.name} onClick={() => pick(x)} onDoubleClick={() => !busy && inUse !== x.id && x.usable && onUse?.(x)}>
              <span className="as-char-pic gm-char-pic">{cover(x)}</span>
              <span><b dir="auto">{x.name}</b>{inUse === x.id && <small>{tr('avatar.motionInUse')}</small>}</span>
            </button>)}
          </div>
          <div className="as-stage">
            <div className="as-view gm-view" data-state="ready">
              {spec.engine === 'painted' && (rig?.id !== chosen.id || !rig.images)
                ? <p role="status">{tr(rig?.id === chosen.id ? 'avatar-sets.previewError' : 'avatar-sets.loadingLibrary')}</p>
                : <MotionPlayer images={rig?.id === chosen.id ? rig.images ?? undefined : undefined} key={chosen.id} spec={spec} agentId="" size={360} view={view} talking={talking ? 'preview' : 'quiet'} motion={move === 'auto' ? null : move} className="gm-view-player" />}
              <span className="gm-view-show dk-segmented" role="radiogroup" aria-label={tr('avatar.motionView')}>{VIEWS.map(v => <button key={v.id} type="button" role="radio" aria-checked={view === v.id} onClick={() => setView(v.id)}>{tr(v.key)}</button>)}</span>
              <small className="as-view-note">{voiceOnly(spec) ? tr('avatar.motionVoiceOnly') : tr('avatar.motionAnimates')}</small>
            </div>
            {moves.length > 0 && <div className="as-controls">
              <div className="as-row gm-moves-row"><span className="as-label">{tr('avatar.motionMovesLabel')}</span>
                <span className="gm-moves-box">
                  {moves.length > 12 && <label className="avg-search gm-move-search"><UiIcon name="search" size={13} /><input type="search" value={moveSearch} onChange={e => setMoveSearch(e.target.value)} onKeyDown={e => { if (e.key === 'Escape' && moveSearch) { e.stopPropagation(); setMoveSearch(''); } }} placeholder={tr('avatar.motionFindMove')} aria-label={tr('avatar.motionFindMove')} /></label>}
                  <span className="gm-moves" role="radiogroup" aria-label={tr('avatar.motionMovesLabel')}>
                    {movesShown.map(m => <button key={m.id} type="button" role="radio" aria-checked={move === m.id} onClick={() => setMove(m.id)}>{m.name}</button>)}
                    {movesShown.length === 0 && <small className="gm-moves-none">{tr('avatar.motionNoMove')}</small>}
                  </span>
                </span></div>
            </div>}
          </div>
        </div>
      </div>
      <footer className="as-foot"><span className="as-note">{chosen.name}</span><span className="as-spacer" />
        <button type="button" aria-pressed={talking} onClick={() => setTalking(v => !v)}>{tr(talking ? 'avatar-sets.endTalk' : 'avatar-sets.previewTalk')}</button>
        {onUse && <button type="button" className="primary" disabled={used || !!busy || !chosen.usable} title="⌘↩" onClick={() => onUse(chosen)}>{main}</button>}</footer>
    </section>
  </div>;
  return host ? createPortal(win, host) : win;
}
