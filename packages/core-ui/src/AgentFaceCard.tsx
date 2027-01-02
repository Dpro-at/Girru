// AVATAR-01 (boards AV6 a, AV11) and AVATAR-PANEL-01 (board AV16): the agent's face at the top of the chat's
// side panel (Details). It is the same live avatar as the Avatar page, drawn as a square across the panel with
// the name and state under it: it blinks, talks with the voice, shows the expression and hand pose the agent
// asks for (MCP show_expression / show_gesture) and the owner's saved Head / Half / Full view. Several agents in
// the chat: the one speaking (else the lead) is shown. A click opens the avatar view (AV11/AV13); hover shows
// an open button and the Head / Half / Full switch; right-click: Open the avatar view, Change avatar…, Hide the
// avatar. Hidden (a view setting of this window) = the small face of before.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { SessionClient } from './session';
import type { ConversationsController } from './conversations';
import { AVATAR_CHANGED, AvatarFace, avatarChanged, loadAvatar, useShownLook } from './AvatarFace';
import type { AvatarView } from './AvatarFace';
import { AvatarStage, LIVE_TALK_EVENT, liveTalkRequest, requestLiveTalk } from './AvatarStage';
import { AvatarGallery } from './AvatarSettings';
import { avatarPath } from './agent-avatar-contract.js';
import { speech } from './lip-sync';
import { ContextMenu, Notice, useMenu } from './desktop-ui';
import type { MenuItem } from './desktop-ui';
import { UiIcon } from './ui-icons';
import { GenVRAvatar } from './GenVRAvatar';
import { initial } from './memory-desktop';
import { isRtl } from './direction';
import { tr } from './i18n';
import { isPhoneShell } from './phone-terminal-keys';

export { LIVE_TALK_EVENT, liveTalkRequest, requestLiveTalk };

/** "Hide the avatar" is a view setting of this window (kept with its other view choices, not on the server). */
export const AVATAR_HIDDEN_KEY = 'girru.chat.avatarHidden';
export function readAvatarHidden(): boolean { try { return localStorage.getItem(AVATAR_HIDDEN_KEY) === '1'; } catch { return false; } }
// The owner drags the avatar's corner to size it (Mohamed 2026-12-13); kept in this window like the hide choice.
export const AVATAR_SIZE_KEY = 'girru.chat.avatarSize';
export const AVATAR_MIN = 96, AVATAR_MAX = 320;
/** A size made safe: whole pixels between the smallest and largest; anything else means "fill the panel". */
export function avatarSize(v: unknown): number | null { const n = typeof v === 'string' ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.round(Math.min(AVATAR_MAX, Math.max(AVATAR_MIN, n))) : null; }
export function readAvatarSize(): number | null { try { return avatarSize(localStorage.getItem(AVATAR_SIZE_KEY)); } catch { return null; } }
function saveAvatarSize(size: number | null) { try { if (size) localStorage.setItem(AVATAR_SIZE_KEY, String(size)); else localStorage.removeItem(AVATAR_SIZE_KEY); } catch { /* this window only */ } }
function saveAvatarHidden(hidden: boolean) { try { if (hidden) localStorage.setItem(AVATAR_HIDDEN_KEY, '1'); else localStorage.removeItem(AVATAR_HIDDEN_KEY); } catch { /* this window only */ } }

/** Which agent the panel shows: the one whose voice plays now (when it is one of the agents), else the chat's lead. */
export function panelAgentId(agents: readonly { id: string; primary?: boolean }[], speakingId: string | null, leadId: string | null | undefined): string | null {
  if (speakingId && agents.some(a => a.id === speakingId)) return speakingId;
  if (leadId && agents.some(a => a.id === leadId)) return leadId;
  return agents.find(a => a.primary)?.id ?? null;
}

const VIEW_WORDS: Record<AvatarView, string> = { head: 'agent.faceViewHead', half: 'agent.faceViewHalf', full: 'agent.faceViewFull' };
type Info = { kind: 'none' | 'picture' | 'layers' | 'model'; view: AvatarView; views: AvatarView[]; source: string | null; /** AV17: a GenVR body GenVR draws. */ body?: string; format?: string; /** The version in use and a 3D file's still picture. */ version?: string; picture?: string };

/** What the panel needs to know about the avatar: its kind, the saved view and the views the kit can show. */
function useAvatarInfo(client: SessionClient, agentId: string): Info | null {
  const [info, setInfo] = useState<Info | null>(null);
  useEffect(() => {
    let alive = true;
    const read = (fresh: boolean) => {
      if (!agentId) { setInfo(null); return; }
      void loadAvatar(client, agentId, fresh).then(a => {
        if (!alive) return;
        const v = a.version as ({ id: string; kind: 'picture' | 'layers' | 'model'; body?: string; format?: string; info?: { source?: string; framing?: string; views?: Partial<Record<AvatarView, unknown>> } | null } | null);
        const view = a.view ?? 'half';
        const full = v?.info?.framing === 'full-body' || !!v?.info?.views?.full || view === 'full' || v?.kind === 'model';
        setInfo({ kind: v?.kind ?? 'none', view, views: full ? ['head', 'half', 'full'] : ['head', 'half'], source: v?.info?.source ?? null, ...(v?.body ? { body: v.body } : {}), ...(v?.format ? { format: v.format } : {}), ...(v ? { version: v.id } : {}), ...(v?.kind === 'model' && a.images.picture ? { picture: a.images.picture } : {}) });
      }).catch(() => { if (alive) setInfo({ kind: 'none', view: 'half', views: [], source: null }); });
    };
    read(false);
    const changed = (e: Event) => { if ((e as CustomEvent).detail === agentId) read(true); };
    window.addEventListener(AVATAR_CHANGED, changed);
    return () => { alive = false; window.removeEventListener(AVATAR_CHANGED, changed); };
  }, [client, agentId]);
  return info;
}

/** The square's width in CSS px (the player draws at a number of pixels). */
function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const read = () => { const w = Math.floor(el.clientWidth); if (w > 0) setWidth(w); };
    read();
    const o = new ResizeObserver(read); o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, width] as const;
}

type Toast = { id: number; text: string; undo: boolean; then?: () => void } | null;

export function AgentFaceCard({ client, controller, onAvatarSettings }: { client: SessionClient; controller: ConversationsController; onAvatarSettings: () => void }) {
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const voice = useSyncExternalStore(speech.subscribe, speech.getSnapshot, speech.getSnapshot);
  const menu = useMenu();
  const [stage, setStage] = useState(false);
  const [hidden, setHiddenState] = useState(readAvatarHidden);
  const [size, setSizeState] = useState(readAvatarSize);
  const [gallery, setGallery] = useState(false);
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState<Toast>(null);
  const [square, width] = useWidth(280);
  const conv = s.conversations?.find(c => c.id === s.activeId);
  const id = panelAgentId(s.agents, voice.speaking ? voice.agentId : null, conv?.agentId ?? s.agentId);
  const agent = s.agents.find(a => a.id === id) ?? null;
  const speaking = !!agent && voice.speaking && (!voice.agentId || voice.agentId === agent.id);
  const look = useShownLook(client, agent?.id ?? '', !!agent && (speaking || !!s.runId));
  const info = useAvatarInfo(client, agent?.id ?? '');
  if (!agent) return null;
  const state = speaking ? 'speaking' : s.runId ? 'working' : 'ready';
  const mood = look.expression ?? (state === 'working' ? 'thinking' : undefined);

  const setHidden = (v: boolean) => { setHiddenState(v); saveAvatarHidden(v); };
  const setSize = (v: number | null) => { const n = v === null ? null : avatarSize(v); setSizeState(n); saveAvatarSize(n); };
  // Drag the corner: the square follows the pointer; it is saved when you let go.
  const drag = (e: React.PointerEvent<HTMLSpanElement>) => {
    e.preventDefault(); e.stopPropagation();
    const el = e.currentTarget; const box = el.parentElement?.getBoundingClientRect(); if (!box) return;
    const from = { x: e.clientX, y: e.clientY, w: box.width }, out = isRtl(el) ? -1 : 1; let last = from.w;
    el.setPointerCapture?.(e.pointerId);
    const move = (m: PointerEvent) => { last = avatarSize(from.w + Math.max((m.clientX - from.x) * out, m.clientY - from.y)) ?? from.w; setSizeState(last); };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); setSize(last); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };
  const call = async (body: Record<string, unknown>) => {
    const r = await client.request({ method: 'POST', path: avatarPath(agent.id), body } as never);
    if (r.status !== 200 && r.status !== 201) throw Error();
    avatarChanged(agent.id);
    return (r.body ?? {}) as Record<string, unknown>;
  };
  const act = async (text: string, work: () => Promise<void>) => {
    if (busy) return; setBusy(text);
    try { await work(); } catch { setToast({ id: Date.now(), text: tr('agent.avatarCouldNotChange'), undo: false }); } finally { setBusy(''); }
  };
  const showAs = (v: AvatarView) => { if (info && info.view !== v) void act(tr('agent.avatarChanging'), async () => { await call({ action: 'view', view: v }); }); };
  const pick = (x: { id: string; name: string }) => void act(tr('agent.avatarGetting', { name: x.name }), async () => {
    const r = await call({ action: 'use_library', avatar: x.id }); setGallery(false);
    const previous = typeof r.previous === 'string' ? r.previous : null;
    setToast({ id: Date.now(), text: tr('agent.avatarNowUses', { agent: agent.name, name: x.name }), undo: true, then: () => void act(tr('agent.avatarUndoing'), async () => { await call(previous ? { action: 'use', version: previous } : { action: 'remove' }); }) });
  });
  const items: MenuItem[] = [
    { label: tr('agent.openTheAvatarView'), icon: 'expand', run: () => setStage(true) },
    { label: tr('agent.changeAvatar'), icon: 'person', run: () => setGallery(true) },
    'sep',
    ...(size && !hidden ? [{ label: tr('agent.avatarFullSize'), icon: 'expand', run: () => setSize(null) } as MenuItem] : []),
    hidden ? { label: tr('agent.showTheAvatar'), icon: 'eye', run: () => setHidden(false) } : { label: tr('agent.hideTheAvatar'), icon: 'eye', run: () => setHidden(true) },
  ];
  const label = `${agent.name}, ${state}`;

  return <>
    {hidden
      ? <button type="button" className="agent-face-card" aria-label={tr('agent.openTheAvatarView2', { label: String(label) })} title={tr('agent.clickToOpenTheAvatar', { name: String(agent.name) })}
          onClick={() => setStage(true)} onContextMenu={e => menu.at(e, items)}>
          <AvatarFace client={client} agentId={agent.id} name={agent.name} size={34} mood={mood} />
          <span className="agent-face-text"><b dir="auto">{agent.name}</b><small>{state}</small></span>
        </button>
      : <div className="panel-avatar" data-speaking={speaking || undefined}>
          <div ref={square} className="panel-avatar-square" style={size ? { maxInlineSize: size } : undefined} aria-label={label} title={tr('agent.clickToOpenTheAvatar', { name: String(agent.name) })}
            onClick={() => { if (info && info.kind !== 'none') setStage(true); }} onContextMenu={e => menu.at(e, items)}>
            {info?.kind === 'none'
              ? <span className="panel-avatar-empty">
                  <span className="panel-avatar-letter" aria-hidden="true">{agent.name.trim() ? initial(agent.name) : 'G'}</span>
                  <small>{tr('agent.noAvatarYet')}</small>
                  {/* Phone board P18: no avatar picker on the phone; it stays on the computer. */}{!isPhoneShell() && <button type="button" className="link-button" onClick={e => { e.stopPropagation(); setGallery(true); }}>{tr('agent.chooseOne')}</button>}
                </span>
              : info?.kind === 'model' ? (info.body
                ? <GenVRAvatar body={info.body} view={info.view} name={agent.name} size={Math.max(120, width)} className="panel-avatar-face" />
                : <GenVRAvatar key={`${agent.id}/${info.version}`} file={{ client, agentId: agent.id }} picture={info.picture} play={speaking ? ['Talk', 'Idle'] : state === 'working' ? ['Think', 'Type', 'Idle'] : ['Idle']} view={info.view} name={agent.name} size={Math.max(120, width)} className="panel-avatar-face" />)
              : info ? <AvatarFace client={client} agentId={agent.id} name={agent.name} size={Math.max(120, width)} mood={mood} gesture={look.gesture ?? undefined} motion={look.motion} working={state === 'working'} className="panel-avatar-face" /> : null}
            {speaking && <span className="panel-avatar-chip" role="status"><span className="dot" aria-hidden="true" />{tr('agent.speaking')}</span>}
            {info && info.kind !== 'none' && <button type="button" className="panel-avatar-open" aria-label={tr('agent.openTheAvatarView')} title={tr('agent.openTheAvatarView')}
              onClick={e => { e.stopPropagation(); setStage(true); }} onKeyDown={e => { if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') menu.at(e, items); }}><UiIcon name="expand" size={13} /></button>}
            {(info?.kind === 'layers' || info?.kind === 'model') && info.views.length > 1 && <span className="segmented panel-avatar-views" role="radiogroup" aria-label={tr('agent.howMuchOfTheAvatar')} onClick={e => e.stopPropagation()}>
              {info.views.map(v => <button key={v} type="button" role="radio" aria-checked={info.view === v} disabled={!!busy} title={v === 'full' ? tr('agent.theWholeBody') : v === 'half' ? tr('agent.halfTheBody') : tr('agent.theFace')} onClick={() => showAs(v)}>{tr(VIEW_WORDS[v])}</button>)}
            </span>}
            <span className="panel-avatar-resize" role="slider" tabIndex={0} aria-label={tr('agent.avatarSize')} title={tr('agent.avatarSizeHint')}
              aria-valuemin={AVATAR_MIN} aria-valuemax={AVATAR_MAX} aria-valuenow={size ?? Math.round(width)}
              onPointerDown={drag} onClick={e => e.stopPropagation()} onDoubleClick={e => { e.stopPropagation(); setSize(null); }}
              onKeyDown={e => { const rtl = isRtl(e.currentTarget), by = e.key === 'ArrowUp' || e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') ? 16 : e.key === 'ArrowDown' || e.key === (rtl ? 'ArrowRight' : 'ArrowLeft') ? -16 : 0; if (by) { e.preventDefault(); e.stopPropagation(); setSize((size ?? width) + by); } }}/>
          </div>
          <span className="panel-avatar-name"><b dir="auto">{agent.name}</b><small>{state}</small></span>
        </div>}
    <ContextMenu menu={menu.menu} onClose={menu.close} />
    {/* Esc closes the open view or gallery only, not the side panel around it (React events bubble through portals). */}
    {(stage || gallery) && <span style={{ display: 'contents' }} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setStage(false); setGallery(false); } }}>
      {stage && <AvatarStage client={client} agentId={agent.id} name={agent.name} onClose={() => setStage(false)} onSettings={onAvatarSettings} />}
      {gallery && createPortal(<AvatarGallery client={client} agentName={agent.name} current={info?.source ?? null} busy={busy} onPick={pick} onOwnFile={() => { setGallery(false); onAvatarSettings(); }} onClose={() => setGallery(false)} />, document.querySelector('.shell') ?? document.body)}
    </span>}
    <Notice toast={toast} onUndo={() => { const t = toast?.then; setToast(null); t?.(); }} onDone={i => setToast(t => t?.id === i ? null : t)} />
  </>;
}
