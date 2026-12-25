// AVATAR-01 board AV11 (approved by the owner 2026-12-06): a click on an agent's face fills the window
// between the top bar and the footer: the face big in the middle, its expressions in the right side
// panel. A click on an expression shows it; "Try talking" makes the face talk in it. Esc or × goes back.
// AV13: when the kit has hand poses, a Hands list below swaps the arms (rest, think, point, wave, explain, clap, ok).
// Nothing is saved: it is a look, not a setting. It is drawn inside the app shell so it keeps the theme.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { SessionClient } from './session';
import { AvatarFace, loadAvatar, type AvatarView } from './AvatarFace';
import { GenVRAvatar } from './GenVRAvatar';
import { UiIcon } from './ui-icons';
import { AVATAR_EXPRESSIONS, AVATAR_GESTURES } from './agent-avatar-contract.js';
import { tr } from './i18n';
import { motionsOf, voiceOnly } from './avatar-motion/catalog';
import type { Motion, MotionSpec } from './avatar-motion/catalog';

/** Asks the live talk to start (ChatVoice listens; it starts only when a voice is set up). */
export const LIVE_TALK_EVENT = 'girru-live-talk';
/** AV7: the agent a "Talk live" asked for (from its page or its avatar), waiting until its chat is open. */
export const liveTalkRequest: { agentId: string | null } = { agentId: null };
/** AV7: asks for a live talk with this agent from any page; the shell opens Chat, the chat opens the agent's chat and starts. */
export function requestLiveTalk(agentId: string | null) {
  liveTalkRequest.agentId = agentId;
  window.dispatchEvent(new CustomEvent(LIVE_TALK_EVENT, { detail: agentId }));
}

type Expression = { id: string; label: string };
const title = (id: string) => id.charAt(0).toUpperCase() + id.slice(1).replace(/_/g, ' ');

/** The expressions this avatar can show: its manifest's labels when it came from the gallery, else its parts. */
export function stageExpressions(parts: readonly string[] = [], info?: { expressions?: { id: string; label: string }[] } | null): Expression[] {
  const labels = new Map((info?.expressions ?? []).map(e => [e.id, e.label]));
  return [{ id: 'normal', label: tr('avatar.normal') }, ...AVATAR_EXPRESSIONS.filter(e => parts.includes(e)).map(id => ({ id, label: labels.get(id) || title(id) }))];
}

// Keys, read when shown so the chosen language is used.
const HAND_WORDS: Record<string, string> = { rest: 'avatar.rest', think: 'avatar.handThink', point: 'avatar.handPoint', wave: 'avatar.handWave', explain: 'avatar.handExplain', clap: 'avatar.handClap', ok: 'avatar.handOk' };
/** The hand poses this avatar can show: rest plus each pose the kit draws at least one arm for. */
export function stageGestures(parts: readonly string[] = []): Expression[] {
  const poses = AVATAR_GESTURES.filter(g => parts.includes(`${g}_arm_left`) || parts.includes(`${g}_arm_right`) || parts.includes(`${g}_clip`));
  return poses.length ? [{ id: 'rest', label: tr('avatar.rest') }, ...poses.map(id => ({ id, label: HAND_WORDS[id] ? tr(HAND_WORDS[id]) : title(id) }))] : [];
}

/** The window area between the top bar and the footer (the page area's top and bottom). */
function useStageBox() {
  const [box, setBox] = useState({ top: 40, bottom: 32 });
  useLayoutEffect(() => {
    const read = () => {
      const main = document.getElementById('content');
      if (!main) return;
      const r = main.getBoundingClientRect();
      setBox({ top: Math.max(0, Math.round(r.top)), bottom: Math.max(0, Math.round(window.innerHeight - r.bottom)) });
    };
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);
  return box;
}

export function AvatarStage({ client, agentId, name, onClose, onSettings }: { client: SessionClient; agentId: string; name: string; onClose: () => void; onSettings?: () => void }) {
  const [list, setList] = useState<Expression[]>([{ id: 'normal', label: tr('avatar.normal') }]);
  const [kind, setKind] = useState<string | null>(null);
  // A 3D avatar: GenVR draws it here too, and a file's own moves are the list on the right.
  const [model, setModel] = useState<{ version: string; body?: string; picture?: string; view?: AvatarView } | null>(null);
  const [mood, setMood] = useState('normal');
  const [hands, setHands] = useState<Expression[]>([]);
  const [hand, setHand] = useState('rest');
  const [trying, setTrying] = useState(false);
  // AVATAR-2D-MOTION-01: a 2D motion avatar lists its own moves; one picked here plays until another or Automatic.
  const [spec, setSpec] = useState<MotionSpec | null>(null);
  const [moves, setMoves] = useState<Motion[]>([]);
  const [picked, setPicked] = useState<string>('auto');
  const [moveFind, setMoveFind] = useState('');
  const box = useStageBox();
  const panel = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let alive = true;
    void loadAvatar(client, agentId).then(a => {
      if (!alive) return;
      const v = a.version as ({ id: string; kind: string; body?: string; parts?: string[]; info?: { expressions?: { id: string; label: string }[]; motion?: MotionSpec } } | null);
      const m = v?.kind === 'layers' ? v.info?.motion ?? null : null;
      setSpec(m); setMoves(motionsOf(m));
      setKind(v?.kind ?? 'none');
      setModel(v?.kind === 'model' ? { version: v.id, body: v.body, picture: a.images.picture, view: a.view } : null);
      setList(v?.kind === 'layers' ? stageExpressions(v.parts, v.info) : [{ id: 'normal', label: tr('avatar.normal') }]);
      setHands(v?.kind === 'layers' && !m ? stageGestures(v.parts) : []);
    }).catch(() => { if (alive) setKind('none'); });
    return () => { alive = false; };
  }, [client, agentId]);

  // Focus moves into the view once; Esc closes it and focus goes back where it was. It must not run again on every
  // render: taking the focus back from the 3D frame each time made the window lose and get it in an endless loop.
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    back.current = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close.current(); } };
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('keydown', esc); back.current?.focus?.(); };
  }, []);

  const move = (items: Expression[], now: string, set: (id: string) => void, group: string) => (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const i = items.findIndex(x => x.id === now), n = items[Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    set(n.id);
    panel.current?.querySelector<HTMLElement>(`[data-group="${group}"] [data-id="${n.id}"]`)?.focus();
  };
  const size = Math.max(200, Math.min(520, window.innerHeight - box.top - box.bottom - 190));
  const talkable = kind === 'layers';
  const only = list.length === 1 && !moves.length;
  const moveList: Expression[] = moves.length ? [{ id: 'auto', label: tr('avatar.motionAuto') }, ...moves.map(x => ({ id: x.id, label: x.name }))] : [];
  // Long move lists scroll; a search box narrows them by name (the picked move always stays visible).
  const findQ = moveFind.trim().toLowerCase();
  const movesShown = findQ ? moveList.filter(x => x.id === picked || x.label.toLowerCase().includes(findQ)) : moveList;
  const silent = !!spec && voiceOnly(spec);

  return createPortal(<div className="avatar-stage-view" role="dialog" aria-modal="true" aria-label={tr('avatar.sFaceAndExpressions', { name: String(name) })} style={{ top: box.top, bottom: box.bottom }}>
    <main className="avatar-stage-main">
      <button type="button" className="avatar-stage-close" aria-label="Back (Esc)" title="Back (Esc)" onClick={onClose}><UiIcon name="close" size={16} /></button>
      <b className="avatar-stage-name" dir="auto">{name}</b>
      {model ? (model.body ? <GenVRAvatar body={model.body} view={model.view} name={name} size={size} className="avatar-stage-model" />
        : <GenVRAvatar key={model.version} file={{ client, agentId }} picture={model.picture} play={picked === 'auto' ? ['Idle'] : [picked]} onClips={list => setMoves(list.map(id => ({ id, name: id }) as Motion))} view={model.view} name={name} size={size} className="avatar-stage-model" />)
      : <AvatarFace client={client} agentId={agentId} name={name} size={size} talking={trying ? 'preview' : 'voice'} mood={mood === 'normal' ? undefined : mood} gesture={hand === 'rest' ? undefined : hand} motion={picked === 'auto' ? null : picked} className="avatar-stage avatar-stage-big" />}
      {silent ? <span className="avatar-stage-empty">{tr('avatar.motionVoiceOnly')}</span>
        : only ? <span className="avatar-stage-empty">{talkable ? tr('avatar.thisAvatarHasNoExpressions') : kind === 'none' ? tr('avatar.thisAgentHasNoAvatar') : tr('avatar.thisAvatarShowsAsIt')}</span>
        : <span className="avatar-stage-state">{[trying ? tr('avatar.speaking') : '', model ? '' : list.find(x => x.id === mood)?.label, hand !== 'rest' ? hands.find(x => x.id === hand)?.label : '', picked !== 'auto' ? moveList.find(x => x.id === picked)?.label : ''].filter(Boolean).join(' · ')}</span>}
      <span className="avatar-stage-actions">
        {talkable && <button type="button" className="primary" aria-pressed={trying} onClick={() => setTrying(v => !v)}><UiIcon name={trying ? 'stop' : 'play'} size={14} />{trying ? tr('avatar.stop') : tr('avatar.tryTalking')}</button>}
        <button type="button" onClick={() => { requestLiveTalk(agentId); onClose(); }}><UiIcon name="waveform" size={14} />{tr('avatar.talkLive')}</button>
        {onSettings && <button type="button" className="avatar-stage-icon" aria-label={tr('avatar.avatarSettings')} title={tr('avatar.avatarSettings')} onClick={() => { onClose(); onSettings(); }}><UiIcon name="gear" size={15} /></button>}
      </span>
    </main>
    <aside className="avatar-stage-panel" aria-label={tr('avatar.expressions')} ref={panel}>
      {!only && <>
        {!model && <><span className="avatar-stage-label">{tr('avatar.expressions')}</span>
        <div role="listbox" aria-label={tr('avatar.expressions')} data-group="mood" className="avatar-stage-list" onKeyDown={move(list, mood, setMood, 'mood')}>
          {list.map(x => <button type="button" role="option" key={x.id} data-id={x.id} aria-selected={mood === x.id} tabIndex={mood === x.id ? 0 : -1} className="avatar-stage-row" onClick={() => { setMood(x.id); if (spec) setPicked('auto'); }}>
            {spec ? <UiIcon name="smile" size={16} /> : <AvatarFace client={client} agentId={agentId} name={name} size={44} talking="quiet" mood={x.id === 'normal' ? undefined : x.id} className="avatar-stage-thumb" />}
            <span dir="auto">{x.label}</span>
          </button>)}
        </div></>}
        {hands.length > 0 && <>
          <span className="avatar-stage-label">{tr('avatar.hands')}</span>
          <div role="listbox" aria-label={tr('avatar.hands')} data-group="hand" className="avatar-stage-list avatar-stage-hands" onKeyDown={move(hands, hand, setHand, 'hand')}>
            {hands.map(x => <button type="button" role="option" key={x.id} data-id={x.id} aria-selected={hand === x.id} tabIndex={hand === x.id ? 0 : -1} className="avatar-stage-row" onClick={() => setHand(x.id)}>
              <AvatarFace client={client} agentId={agentId} name={name} size={44} talking="quiet" view="half" gesture={x.id === 'rest' ? undefined : x.id} className="avatar-stage-thumb" />
              <span dir="auto">{x.label}</span>
            </button>)}
          </div>
        </>}
        {moveList.length > 0 && <>
          <span className="avatar-stage-label">{tr('avatar.motionMoves', { count: String(moves.length) })}</span>
          {moves.length > 12 && <label className="avg-search avatar-stage-move-search"><UiIcon name="search" size={13} /><input type="search" value={moveFind} onChange={e => setMoveFind(e.target.value)} onKeyDown={e => { if (e.key === 'Escape' && moveFind) { e.stopPropagation(); setMoveFind(''); } }} placeholder={tr('avatar.motionFindMove')} aria-label={tr('avatar.motionFindMove')} /></label>}
          <div role="listbox" aria-label={tr('avatar.motionMovesLabel')} data-group="motion" className="avatar-stage-list avatar-stage-moves" onKeyDown={move(movesShown, picked, setPicked, 'motion')}>
            {movesShown.map(x => <button type="button" role="option" key={x.id} data-id={x.id} aria-selected={picked === x.id} tabIndex={picked === x.id ? 0 : -1} className="avatar-stage-row avatar-stage-move" onClick={() => setPicked(x.id)}>
              <UiIcon name={x.id === 'auto' ? 'sparkle' : 'play'} size={14} /><span dir="auto">{x.label}</span>
            </button>)}
          </div>
        </>}
        <small className="avatar-stage-hint">{tr('avatar.clickOneToSeeIt')}</small>
      </>}
    </aside>
  </div>, document.querySelector('.shell') ?? document.body);
}
