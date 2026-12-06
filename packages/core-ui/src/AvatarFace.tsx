// AVATAR-01 (boards AV4, AV6, AV7): an agent's face wherever it shows. A 2D layer set is played by
// Girru's own player: it blinks, breathes, sways a little (front hair more than back hair) and its
// mouth follows the agent's voice (lip-sync.ts). One picture is shown as it is and breathes; a 3D model
// shows its cube until the 3D view comes; no avatar shows the agent's letter.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { SessionClient } from './session';
import { Avatar } from './desktop-ui';
import { UiIcon } from './ui-icons';
import { avatarPath } from './agent-avatar-contract.js';
import { mouthPart, nextBlinkDelay, nextMouth, previewLevel, speech } from './lip-sync';
import type { Mouth } from './lip-sync';

type Version = { id: string; kind: 'picture' | 'layers' | 'model'; parts?: string[]; info?: { expressions?: { id: string; label: string; talk?: boolean }[] } | null };
export type LoadedAvatar = { version: Version | null; images: Record<string, string> };

/** Tells every face of this agent to read its avatar again (after a change in Settings or by an agent). */
export const AVATAR_CHANGED = 'girru-avatar-changed';
export const avatarChanged = (agentId: string) => window.dispatchEvent(new CustomEvent(AVATAR_CHANGED, { detail: agentId }));

const loaded = new Map<string, Promise<LoadedAvatar>>();
const picture = async (client: SessionClient, agentId: string, version: string, part?: string) => {
  const r = await client.request({ method: 'GET', path: avatarPath(agentId, '/picture', part ? { version, part } : { version }) } as never);
  const b = r.body as { type?: string; data?: string } | null;
  return r.status === 200 && b?.type && b.data ? `data:${b.type};base64,${b.data}` : '';
};
/** The avatar an agent uses now, with its pictures (one request per layer, read once). */
export function loadAvatar(client: SessionClient, agentId: string, fresh = false): Promise<LoadedAvatar> {
  const hit = loaded.get(agentId); if (hit && !fresh) return hit;
  const work = (async (): Promise<LoadedAvatar> => {
    const r = await client.request({ method: 'GET', path: avatarPath(agentId) } as never);
    const version = r.status === 200 ? ((r.body as { current?: Version | null } | null)?.current ?? null) : null;
    if (!version || version.kind === 'model') return { version, images: {} };
    if (version.kind === 'picture') return { version, images: { picture: await picture(client, agentId, version.id) } };
    const parts = (version.parts ?? []).filter(p => p !== 'preview');
    const images: Record<string, string> = {};
    await Promise.all(parts.map(async p => { const src = await picture(client, agentId, version.id, p).catch(() => ''); if (src) images[p] = src; }));
    return { version, images };
  })();
  loaded.set(agentId, work); if (loaded.size > 60) loaded.delete(loaded.keys().next().value as string);
  work.catch(() => loaded.delete(agentId));
  return work;
}

function useAvatar(client: SessionClient | null, agentId: string): LoadedAvatar | null {
  const [value, setValue] = useState<LoadedAvatar | null>(null);
  useEffect(() => {
    let alive = true;
    const read = (fresh: boolean) => { if (!client || !agentId) { setValue(null); return; } void loadAvatar(client, agentId, fresh).then(v => { if (alive) setValue(v); }).catch(() => { if (alive) setValue({ version: null, images: {} }); }); };
    read(false);
    const changed = (e: Event) => { if ((e as CustomEvent).detail === agentId) read(true); };
    window.addEventListener(AVATAR_CHANGED, changed);
    return () => { alive = false; window.removeEventListener(AVATAR_CHANGED, changed); };
  }, [client, agentId]);
  return value;
}

/** Layers drawn back to front; the eyes, mouth and expression pick one picture each. */
const BACK = ['back_hair', 'body', 'face'] as const;
const FRONT = ['brows', 'front_hair'] as const;

/**
 * The face. `talking`: 'voice' follows this agent's voice when it plays; 'preview' talks without sound
 * (the Settings preview); 'quiet' only blinks and breathes. `mood` is a standard expression id (smile,
 * thinking, surprised, shy, sad …): its layer shows when the set has it, and its talking version
 * (`<id>_talk`) while the mouth moves (AV11).
 */
export function AvatarFace({ client, agentId, name, size, talking = 'voice', mood, className }: { client: SessionClient | null; agentId: string; name: string; size: number; talking?: 'voice' | 'preview' | 'quiet'; mood?: string; className?: string }) {
  const avatar = useAvatar(client, agentId);
  const v = avatar?.version;
  if (v?.kind === 'model') return <span className={`avatar-face avatar-face-3d ${className ?? ''}`} style={{ inlineSize: size, blockSize: size }} title="3D model"><UiIcon name="cube" size={Math.round(size * 0.45)} /></span>;
  if (v?.kind === 'picture' && avatar?.images.picture) return <span className={`avatar-face ${className ?? ''}`} style={{ inlineSize: size, blockSize: size }}><img className="avatar-face-breath" src={avatar.images.picture} alt="" draggable={false} /></span>;
  if (v?.kind === 'layers' && Object.keys(avatar?.images ?? {}).length) return <LayerPlayer images={avatar!.images} agentId={agentId} size={size} talking={talking} mood={mood} className={className} />;
  return <Avatar name={name} size={size} />;
}

function LayerPlayer({ images, agentId, size, talking, mood, className }: { images: Record<string, string>; agentId: string; size: number; talking: 'voice' | 'preview' | 'quiet'; mood?: string; className?: string }) {
  const live = useSyncExternalStore(speech.subscribe, speech.getSnapshot, speech.getSnapshot);
  const [blink, setBlink] = useState(false);
  const [preview, setPreview] = useState<Mouth>({ open: 0, shape: 'closed' });
  const root = useRef<HTMLSpanElement>(null);
  // Blink at random; never while the page is hidden.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>, open: ReturnType<typeof setTimeout>;
    const schedule = () => { timer = setTimeout(() => { if (!document.hidden) { setBlink(true); open = setTimeout(() => setBlink(false), 130); } schedule(); }, nextBlinkDelay()); };
    schedule(); return () => { clearTimeout(timer); clearTimeout(open); };
  }, []);
  // Breath and a small sway, written straight to CSS variables (no re-render per frame).
  useEffect(() => {
    let frame = 0; const start = performance.now();
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const step = (now: number) => {
      const t = (now - start) / 1000, el = root.current;
      if (el && !reduce) { el.style.setProperty('--av-breath', String(1 + 0.008 * Math.sin(t * 1.6))); el.style.setProperty('--av-sway', `${(Math.sin(t * 0.7) * 1.4).toFixed(2)}deg`); el.style.setProperty('--av-look', `${(Math.sin(t * 0.43) * 1.5).toFixed(2)}%`); }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step); return () => cancelAnimationFrame(frame);
  }, []);
  // Preview: talk without sound.
  useEffect(() => {
    if (talking !== 'preview') { setPreview({ open: 0, shape: 'closed' }); return; }
    let frame = 0, last = performance.now(), m: Mouth = { open: 0, shape: 'closed' };
    const step = (now: number) => { const b = previewLevel(now / 1000); m = nextMouth(m, b.level, b.tilt, (now - last) / 1000); last = now; setPreview(m); frame = requestAnimationFrame(step); };
    frame = requestAnimationFrame(step); return () => cancelAnimationFrame(frame);
  }, [talking]);
  const has = (p: string) => !!images[p];
  const mouth = talking === 'preview' ? preview : talking === 'voice' && live.speaking && (!live.agentId || live.agentId === agentId) ? live.mouth : { open: 0, shape: 'closed' as const };
  const mouthLayer = mouthPart(mouth.shape, has);
  const eyes = blink && has('eyes_closed') ? 'eyes_closed' : has('eyes_open') ? 'eyes_open' : null;
  const moving = mouth.open > 0.05;
  const expression = mood && moving && has(`${mood}_talk`) ? `${mood}_talk` : mood && has(mood) ? mood : null;
  const layer = (part: string | null, extra = '') => part && images[part] ? <img key={part} className={`avatar-layer avatar-layer-${part} ${extra}`} src={images[part]} alt="" draggable={false} /> : null;
  return <span ref={root} className={`avatar-face avatar-player ${className ?? ''}`} style={{ inlineSize: size, blockSize: size }} data-speaking={moving || undefined} data-mood={mood || undefined}>
    <span className="avatar-head">
      {BACK.map(p => layer(p))}
      {layer(eyes)}
      {layer(eyes === 'eyes_open' && has('iris') ? 'iris' : null, 'avatar-iris')}
      {layer(mouthLayer)}
      {layer(expression)}
      {layer('glasses')}
      {FRONT.map(p => layer(p))}
    </span>
  </span>;
}

/**
 * The expression an agent asked its face to show (MCP show_expression, AV11). Read only while `active`
 * (the agent is working or talking), every 1.5 s; null when there is none.
 */
export function useShownExpression(client: SessionClient | null, agentId: string, active: boolean): string | null {
  const [value, setValue] = useState<string | null>(null);
  useEffect(() => {
    if (!client || !agentId || !active) { setValue(null); return; }
    let alive = true, timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      try {
        const r = await client.request({ method: 'GET', path: avatarPath(agentId, '/expression') } as never);
        const b = r.body as { expression?: string | null } | null;
        if (alive) setValue(r.status === 200 && typeof b?.expression === 'string' ? b.expression : null);
      } catch { /* keep the last one */ }
      if (alive) timer = setTimeout(read, document.hidden ? 4000 : 1500);
    };
    void read();
    return () => { alive = false; clearTimeout(timer); };
  }, [client, agentId, active]);
  return value;
}
