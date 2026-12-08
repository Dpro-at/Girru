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
import { AvatarStage, LIVE_TALK_EVENT } from './AvatarStage';
import { AvatarGallery } from './AvatarSettings';
import { avatarPath } from './agent-avatar-contract.js';
import { speech } from './lip-sync';
import { ContextMenu, Notice, useMenu } from './desktop-ui';
import type { MenuItem } from './desktop-ui';
import { UiIcon } from './ui-icons';
import { GenVRAvatar } from './GenVRAvatar';

export { LIVE_TALK_EVENT };

/** "Hide the avatar" is a view setting of this window (kept with its other view choices, not on the server). */
export const AVATAR_HIDDEN_KEY = 'girru.chat.avatarHidden';
export function readAvatarHidden(): boolean { try { return localStorage.getItem(AVATAR_HIDDEN_KEY) === '1'; } catch { return false; } }
function saveAvatarHidden(hidden: boolean) { try { if (hidden) localStorage.setItem(AVATAR_HIDDEN_KEY, '1'); else localStorage.removeItem(AVATAR_HIDDEN_KEY); } catch { /* this window only */ } }

/** Which agent the panel shows: the one whose voice plays now (when it is one of the agents), else the chat's lead. */
export function panelAgentId(agents: readonly { id: string; primary?: boolean }[], speakingId: string | null, leadId: string | null | undefined): string | null {
  if (speakingId && agents.some(a => a.id === speakingId)) return speakingId;
  if (leadId && agents.some(a => a.id === leadId)) return leadId;
  return agents.find(a => a.primary)?.id ?? null;
}

const VIEW_WORDS: Record<AvatarView, string> = { head: 'Head', half: 'Half', full: 'Full' };
type Info = { kind: 'none' | 'picture' | 'layers' | 'model'; view: AvatarView; views: AvatarView[]; source: string | null; /** AV17: a GenVR body GenVR draws. */ body?: string; format?: string };

/** What the panel needs to know about the avatar: its kind, the saved view and the views the kit can show. */
function useAvatarInfo(client: SessionClient, agentId: string): Info | null {
  const [info, setInfo] = useState<Info | null>(null);
  useEffect(() => {
    let alive = true;
    const read = (fresh: boolean) => {
      if (!agentId) { setInfo(null); return; }
      void loadAvatar(client, agentId, fresh).then(a => {
        if (!alive) return;
        const v = a.version as ({ kind: 'picture' | 'layers' | 'model'; body?: string; format?: string; info?: { source?: string; framing?: string; views?: Partial<Record<AvatarView, unknown>> } | null } | null);
        const view = a.view ?? 'half';
        const full = v?.info?.framing === 'full-body' || !!v?.info?.views?.full || view === 'full';
        setInfo({ kind: v?.kind ?? 'none', view, views: full ? ['head', 'half', 'full'] : ['head', 'half'], source: v?.info?.source ?? null, ...(v?.body ? { body: v.body } : {}), ...(v?.format ? { format: v.format } : {}) });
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
  const call = async (body: Record<string, unknown>) => {
    const r = await client.request({ method: 'POST', path: avatarPath(agent.id), body } as never);
    if (r.status !== 200 && r.status !== 201) throw Error();
    avatarChanged(agent.id);
    return (r.body ?? {}) as Record<string, unknown>;
  };
  const act = async (text: string, work: () => Promise<void>) => {
    if (busy) return; setBusy(text);
    try { await work(); } catch { setToast({ id: Date.now(), text: 'The avatar could not be changed. Try again.', undo: false }); } finally { setBusy(''); }
  };
  const showAs = (v: AvatarView) => { if (info && info.view !== v) void act('Changing…', async () => { await call({ action: 'view', view: v }); }); };
  const pick = (x: { id: string; name: string }) => void act(`Getting ${x.name}…`, async () => {
    const r = await call({ action: 'use_library', avatar: x.id }); setGallery(false);
    const previous = typeof r.previous === 'string' ? r.previous : null;
    setToast({ id: Date.now(), text: `${agent.name} now uses ${x.name}`, undo: true, then: () => void act('Undoing…', async () => { await call(previous ? { action: 'use', version: previous } : { action: 'remove' }); }) });
  });
  const items: MenuItem[] = [
    { label: 'Open the avatar view', icon: 'expand', run: () => setStage(true) },
    { label: 'Change avatar…', icon: 'person', run: () => setGallery(true) },
    'sep',
    hidden ? { label: 'Show the avatar', icon: 'eye', run: () => setHidden(false) } : { label: 'Hide the avatar', icon: 'eye', run: () => setHidden(true) },
  ];
  const label = `${agent.name}, ${state}`;

  return <>
    {hidden
      ? <button type="button" className="agent-face-card" aria-label={`${label}. Open the avatar view`} title={`${agent.name} · click to open the avatar view, right-click for the menu`}
          onClick={() => setStage(true)} onContextMenu={e => menu.at(e, items)}>
          <AvatarFace client={client} agentId={agent.id} name={agent.name} size={34} mood={mood} />
          <span className="agent-face-text"><b dir="auto">{agent.name}</b><small>{state}</small></span>
        </button>
      : <div className="panel-avatar" data-speaking={speaking || undefined}>
          <div ref={square} className="panel-avatar-square" aria-label={label} title={`${agent.name} · click to open the avatar view, right-click for the menu`}
            onClick={() => { if (info && info.kind !== 'none') setStage(true); }} onContextMenu={e => menu.at(e, items)}>
            {info?.kind === 'none'
              ? <span className="panel-avatar-empty">
                  <span className="panel-avatar-letter" aria-hidden="true">{agent.name.trim().slice(0, 1).toUpperCase() || 'G'}</span>
                  <small>No avatar yet</small>
                  <button type="button" className="link-button" onClick={e => { e.stopPropagation(); setGallery(true); }}>Choose one…</button>
                </span>
              : info?.kind === 'model' ? (info.body
                ? <GenVRAvatar body={info.body} name={agent.name} size={Math.max(120, width)} className="panel-avatar-face" />
                : <span className="panel-avatar-empty"><UiIcon name="cube" size={34} /><small>3D model · {info.format || 'GLB'}</small><small>GenVR shows your own 3D models after its next update.</small></span>)
              : info ? <AvatarFace client={client} agentId={agent.id} name={agent.name} size={Math.max(120, width)} mood={mood} gesture={look.gesture ?? undefined} className="panel-avatar-face" /> : null}
            {speaking && <span className="panel-avatar-chip" role="status"><span className="dot" aria-hidden="true" />Speaking</span>}
            {info && info.kind !== 'none' && <button type="button" className="panel-avatar-open" aria-label="Open the avatar view" title="Open the avatar view"
              onClick={e => { e.stopPropagation(); setStage(true); }} onKeyDown={e => { if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') menu.at(e, items); }}><UiIcon name="expand" size={13} /></button>}
            {info?.kind === 'layers' && info.views.length > 1 && <span className="segmented panel-avatar-views" role="radiogroup" aria-label="How much of the avatar shows" onClick={e => e.stopPropagation()}>
              {info.views.map(v => <button key={v} type="button" role="radio" aria-checked={info.view === v} disabled={!!busy} title={v === 'full' ? 'The whole body' : v === 'half' ? 'Half the body' : 'The face'} onClick={() => showAs(v)}>{VIEW_WORDS[v]}</button>)}
            </span>}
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
