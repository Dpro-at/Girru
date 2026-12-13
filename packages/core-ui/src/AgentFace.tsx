// AVATAR-FACE-01 (board AV18): the agent's real face everywhere it shows, as a clear head crop in a circle.
// One component for every page: fixed sizes (24, 32, 44, 72, or larger). From 32 px up the face moves (blinks,
// talks with the agent's voice); the smallest (24) shows the still head. In live places a blue ring shows while
// the agent speaks. Agents without an avatar keep their coloured letter.
import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { SessionClient } from './session';
import { initial, tileColour } from './memory-desktop';
import { avatarPath } from './agent-avatar-contract.js';
import { AVATAR_CHANGED, AvatarFace } from './AvatarFace';
import { speech } from './lip-sync';
import { WORK_GESTURES, WORK_TIMING, useAgentWorking } from './agent-work';

export type FaceAgent = { id: string; name?: string | null };
type Faces = { client: SessionClient | null; byId: Map<string, FaceAgent>; byName: Map<string, string> };
const FacesContext = createContext<Faces>({ client: null, byId: new Map(), byName: new Map() });

/** Gives every face below it the session and the team, so a face found by name can show its picture. */
export function AgentFacesProvider({ client, agents, children }: { client: SessionClient | null; agents: readonly FaceAgent[]; children: ReactNode }) {
  const value = useMemo<Faces>(() => {
    const byId = new Map<string, FaceAgent>(), byName = new Map<string, string>(), twice = new Set<string>();
    for (const a of agents) {
      byId.set(a.id, a);
      const key = (a.name ?? '').trim().toLowerCase();
      if (!key) continue;
      if (byName.has(key)) twice.add(key); else byName.set(key, a.id);
    }
    for (const k of twice) byName.delete(k); // two agents with one name: never guess
    return { client, byId, byName };
  }, [client, agents]);
  return <FacesContext.Provider value={value}>{children}</FacesContext.Provider>;
}

/** NOTIFY-01: an agent's name from its id (a card from an agent shows its face and name, never its id). */
export function useAgentName(agentId: string | null | undefined): string | null { const faces = useContext(FacesContext); return agentId ? faces.byId.get(agentId)?.name ?? null : null; }

/** The face sizes of AV18: small 24, medium 32, large 44, extra large 72; bigger stays as asked. Nothing is under 24. */
export const FACE_SIZES = [24, 32, 44, 72] as const;
export const faceSize = (n: number) => FACE_SIZES.find(s => n <= s) ?? Math.round(n);

type Box = { x: number; y: number; w: number; h: number };
type Face = { src: string; crop: 'head' | 'body'; box?: Box };
const faces = new Map<string, Promise<Face | null>>();
function loadFace(client: SessionClient, agentId: string, fresh: boolean): Promise<Face | null> {
  const hit = faces.get(agentId); if (hit && !fresh) return hit;
  const work = (async () => {
    const r = await client.request({ method: 'GET', path: avatarPath(agentId, '/face') } as never);
    const b = r.body as { type?: string; data?: string; crop?: string; box?: Box } | null;
    return r.status === 200 && b?.type?.startsWith('image/') && b.data ? { src: `data:${b.type};base64,${b.data}`, crop: b.crop === 'body' ? 'body' as const : 'head' as const, ...(b.box ? { box: b.box } : {}) } : null;
  })();
  faces.set(agentId, work); if (faces.size > 120) faces.delete(faces.keys().next().value as string);
  work.catch(() => faces.delete(agentId));
  return work;
}

/** Places the picture so the kit's own head box fills the circle (AV14 boxes are fractions of the canvas). */
const boxStyle = (b: Box) => ({ position: 'absolute' as const, inlineSize: `${100 / b.w}%`, blockSize: `${100 / b.h}%`, maxInlineSize: 'none', insetInlineStart: `${-b.x / b.w * 100}%`, insetBlockStart: `${-b.y / b.h * 100}%`, objectFit: 'fill' as const });

/** The agent a face belongs to: the id given, else the one agent with this name. */
export function useFaceAgent(name: string, agentId?: string | null): string | null {
  const { byId, byName } = useContext(FacesContext);
  if (agentId) return agentId;
  const id = byName.get(name.trim().toLowerCase());
  return id && byId.has(id) ? id : null;
}

function useFacePicture(client: SessionClient | null, agentId: string | null): Face | null {
  const [face, setFace] = useState<Face | null>(null);
  useEffect(() => {
    let alive = true;
    const read = (fresh: boolean) => { if (!client || !agentId) { setFace(null); return; } void loadFace(client, agentId, fresh).then(f => { if (alive) setFace(f); }).catch(() => { if (alive) setFace(null); }); };
    read(false);
    const changed = (e: Event) => { if ((e as CustomEvent).detail === agentId) read(true); };
    window.addEventListener(AVATAR_CHANGED, changed);
    return () => { alive = false; window.removeEventListener(AVATAR_CHANGED, changed); };
  }, [client, agentId]);
  return face;
}

/** True while this agent's voice plays (a yes/no snapshot, so faces do not redraw with every mouth frame). */
function useSpeaking(agentId: string | null, on: boolean): boolean {
  return useSyncExternalStore(speech.subscribe, () => on && !!agentId && speech.getSnapshot().speaking && speech.getSnapshot().agentId === agentId, () => false);
}

const between = ([lo, hi]: readonly [number, number]) => (lo + Math.random() * (hi - lo)) * 1000;
/** While its agent works: a work gesture now and then (think, explain, point), resting in between. */
function useWorkGesture(on: boolean): string | undefined {
  const [g, setG] = useState<string | undefined>();
  useEffect(() => {
    if (!on) { setG(undefined); return; }
    let timer: ReturnType<typeof setTimeout>, i = Math.floor(Math.random() * WORK_GESTURES.length);
    const rest = () => { setG(undefined); timer = setTimeout(play, between(WORK_TIMING.gapS)); };
    const play = () => { if (!document.hidden) setG(WORK_GESTURES[i++ % WORK_GESTURES.length]); timer = setTimeout(rest, between(WORK_TIMING.holdS)); };
    timer = setTimeout(play, 600);
    return () => clearTimeout(timer);
  }, [on]);
  return g;
}

/**
 * An agent's face. `live` lights the blue ring by itself while the agent speaks (chat, meetings, its header);
 * `active` lights it while it works. `person` is for people: always the letter, never an agent's picture.
 */
export function AgentFace({ name, agentId, size = 24, live = false, active = false, person = false, className }: { name: string; agentId?: string | null; size?: number; live?: boolean; active?: boolean; person?: boolean; className?: string }) {
  const { client } = useContext(FacesContext);
  const found = useFaceAgent(name, agentId);
  const id = person ? null : found;
  const face = useFacePicture(client, id);
  const speaking = useSpeaking(id, live);
  const working = useAgentWorking(id);
  const moving = !!face && faceSize(size) >= 32 && !!client && !!id;
  const gesture = useWorkGesture(working && moving);
  const s = faceSize(size);
  const cls = `dk-avatar agent-face${className ? ` ${className}` : ''}`;
  const ring = active || speaking || working ? true : undefined;
  // AV18: from 32 px up the face moves (blinks, talks with its voice); only the smallest (24) stays still.
  if (moving) return <span className={`${cls} agent-face-live`} data-active={ring} title={name} aria-hidden="true" style={{ inlineSize: s, blockSize: s }}><AvatarFace client={client!} agentId={id!} name={name} size={s} view="head" talking="voice" mood={working ? 'thinking' : undefined} gesture={gesture}/></span>;
  if (face) return <span className={`${cls} agent-face-pic`} data-active={ring} data-crop={face.box ? 'box' : face.crop} title={name} aria-hidden="true" style={{ inlineSize: s, blockSize: s }}><img src={face.src} alt="" draggable={false} style={face.box ? boxStyle(face.box) : undefined}/></span>;
  return <span className={cls} data-active={ring} title={name} aria-hidden="true" style={{ background: tileColour(name), inlineSize: s, blockSize: s, fontSize: Math.round(s * .5) }}>{initial(name)}</span>;
}
