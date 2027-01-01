// AVATAR-01 (boards AV4, AV6, AV7): an agent's face wherever it shows. A 2D layer set is played by
// Girru's own player: it blinks and its mouth follows the agent's voice (lip-sync.ts). One picture is shown as it is and breathes; a 3D model
// shows its card picture here (GenVRAvatar draws the moving one); no avatar shows the agent's letter. Large faces show the owner's
// choice of view (head, half or full, AV14); small faces show half a square kit or the head of a full-body kit.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { SessionClient } from './session';
import { Avatar } from './desktop-ui';
import { UiIcon } from './ui-icons';
import { avatarPath } from './agent-avatar-contract.js';
import { TALK_FPS, mouthPart, nextBlinkDelay, nextVisemeMouth, previewTrack, previewViseme, speech } from './lip-sync';
import type { Mouth, Wanted } from './lip-sync';
import { cellOrigin, hasTalkTake, nextTalkBlink, nextTalkCell, planTalk, talkIndexOf, talkJumps } from './talk-take';
import type { TalkIndex } from './talk-take';
import { tr } from './i18n';
import { MotionPlayer, MOTION_MIN_SIZE, canPlayMotion } from './avatar-motion/MotionPlayer';
import type { MotionSpec } from './avatar-motion/catalog';
import { genvrBodyPicture } from './genvr-bodies';

type Version = { id: string; kind: 'picture' | 'layers' | 'model'; /** One of GenVR's own bodies. */ body?: string; parts?: string[]; info?: { expressions?: { id: string; label: string; talk?: boolean }[]; views?: Partial<Record<AvatarView, Box>>; motion?: MotionSpec } | null };
/** How much of the avatar shows (Settings › Avatar › Show, MCP set_view): the face, half the body or the whole body. */
export type AvatarView = 'head' | 'half' | 'full';
/** A box on the kit's canvas, in fractions of its width and height. */
export type Box = { x: number; y: number; w: number; h: number };
export type LoadedAvatar = { version: Version | null; images: Record<string, string>; view?: AvatarView; /** Where the head is in a 3D character's picture. */ head?: Box };

/** Places a picture so that this box of it fills the frame (the frame is positioned and cuts off the rest). */
export const boxStyle = (b: Box) => ({ position: 'absolute' as const, inlineSize: `${100 / b.w}%`, blockSize: `${100 / b.h}%`, maxInlineSize: 'none', insetInlineStart: `${-b.x / b.w * 100}%`, insetBlockStart: `${-b.y / b.h * 100}%`, objectFit: 'fill' as const });

/** Tells every face of this agent to read its avatar again (after a change in Settings or by an agent). */
export const AVATAR_CHANGED = 'girru-avatar-changed';
/** How many times each agent's avatar changed in this window: every face that reloads for the same change shares one read. */
const changes = new Map<string, number>();
export const avatarChanged = (agentId: string) => { changes.set(agentId, (changes.get(agentId) ?? 0) + 1); window.dispatchEvent(new CustomEvent(AVATAR_CHANGED, { detail: agentId })); };

const loaded = new Map<string, { change: number; work: Promise<LoadedAvatar> }>();
const picture = async (client: SessionClient, agentId: string, version: string, part?: string) => {
  const r = await client.request({ method: 'GET', path: avatarPath(agentId, '/picture', part ? { version, part } : { version }) } as never);
  const b = r.body as { type?: string; data?: string } | null;
  return r.status === 200 && b?.type && b.data ? `data:${b.type};base64,${b.data}` : '';
};
/** Layer pictures read this many at a time (a kit can have more than a hundred; all at once froze the window). */
export const PICTURE_READS = 6;
/** Runs `work` on every item with at most `limit` running at once. */
export async function inBatches<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (next < items.length) await work(items[next++]!); }));
}
/**
 * The avatar an agent uses now, with its pictures (one request per layer, read once). `fresh` reads it again after
 * a change, but only once per change: the other faces of the same agent get that same read.
 */
export function loadAvatar(client: SessionClient, agentId: string, fresh = false): Promise<LoadedAvatar> {
  const change = changes.get(agentId) ?? 0;
  const hit = loaded.get(agentId); if (hit && (!fresh || hit.change === change)) return hit.work;
  const work = (async (): Promise<LoadedAvatar> => {
    const r = await client.request({ method: 'GET', path: avatarPath(agentId) } as never);
    const body = r.status === 200 ? (r.body as { current?: Version | null; view?: AvatarView } | null) : null;
    const version = body?.current ?? null, view = body?.view ?? 'half';
    if (!version) return { version, images: {}, view };
    // A 3D file is drawn by GenVR (GenVRAvatar); small faces show its card picture when it has one.
    if (version.kind === 'model') {
      if (version.body) { const own = await genvrBodyPicture(version.body); return { version, images: own ? { picture: own.src } : {}, view, ...(own ? { head: own.head } : {}) }; }
      const f = await client.request({ method: 'GET', path: avatarPath(agentId, '/face') } as never).catch(() => null);
      const b = f?.status === 200 ? f.body as { type?: string; data?: string; box?: Box } | null : null;
      return { version, images: b?.type?.startsWith('image/') && b.data ? { picture: `data:${b.type};base64,${b.data}` } : {}, view, ...(b?.box ? { head: b.box } : {}) };
    }
    if (version.kind === 'picture') return { version, images: { picture: await picture(client, agentId, version.id) }, view };
    // AVATAR-2D-MOTION-01: the engine draws Shapes, Stick Figures and ASCII Souls itself; only the pictures a small still face uses are read.
    const drawn = version.info?.motion && version.info.motion.engine !== 'painted';
    const parts = (version.parts ?? []).filter(p => p !== 'preview' && (!drawn || STILL_PARTS.includes(p)));
    const images: Record<string, string> = {};
    await inBatches(parts, PICTURE_READS, async p => { const src = await picture(client, agentId, version.id, p).catch(() => ''); if (src) images[p] = src; });
    return { version, images, view };
  })();
  loaded.set(agentId, { change, work }); if (loaded.size > 60) loaded.delete(loaded.keys().next().value as string);
  work.catch(() => { if (loaded.get(agentId)?.work === work) loaded.delete(agentId); });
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

type Shape = { aspect: number; face: Box | null };
const shapes = new Map<string, Promise<Shape>>();
/** The canvas shape of a layer kit and where its face is (from the face layer's opaque pixels), read once per kit. */
function kitShape(images: Record<string, string>): Promise<Shape> {
  const src = images.face ?? images.body ?? Object.values(images)[0] ?? '';
  const hit = shapes.get(src); if (hit) return hit;
  const work = new Promise<Shape>(resolve => {
    const img = new Image();
    img.onerror = () => resolve({ aspect: 1, face: null });
    img.onload = () => {
      const aspect = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1;
      let face: Box | null = null;
      if (images.face) try {
        const w = 96, h = Math.max(1, Math.round(w / aspect)), c = document.createElement('canvas'); c.width = w; c.height = h;
        const g = c.getContext('2d'); g?.drawImage(img, 0, 0, w, h);
        const a = g?.getImageData(0, 0, w, h).data;
        let x0 = w, y0 = h, x1 = -1, y1 = -1;
        if (a) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[(y * w + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 > x0 && y1 > y0) face = { x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h };
      } catch { face = null; }
      resolve({ aspect, face });
    };
    img.src = src;
  });
  shapes.set(src, work); if (shapes.size > 60) shapes.delete(shapes.keys().next().value as string);
  return work;
}
/**
 * The part of the canvas a view shows: the kit's own crop box when its manifest has one, else worked out from
 * the face layer. A full view needs a tall (full-body) kit; otherwise it shows the half view.
 */
export function viewBox(view: AvatarView, shape: Shape, own?: Partial<Record<AvatarView, Box>>): Box {
  const tall = shape.aspect < 0.75;
  if (own?.[view] && (view !== 'full' || tall)) return own[view]!;
  if (view === 'full' && tall) return { x: 0, y: 0, w: 1, h: 1 };
  if (view === 'head') {
    const f = shape.face;
    if (!f) return tall ? { x: 0.15, y: 0.02, w: 0.7, h: 0.35 } : { x: 0.2, y: 0.02, w: 0.6, h: 0.6 };
    // A square around the face with room for the hair and the neck, kept on the canvas.
    const side = Math.min(1, Math.max(f.w * shape.aspect, f.h) * 1.6), cx = (f.x + f.w / 2) * shape.aspect, cy = f.y + f.h * 0.42;
    const left = Math.max(0, Math.min(shape.aspect - side, cx - side / 2)), top = Math.max(0, Math.min(1 - side, cy - side / 2));
    return { x: left / shape.aspect, y: top, w: side / shape.aspect, h: side };
  }
  return tall ? { x: 0.046, y: 0.023, w: 0.908, h: 0.596 } : { x: 0, y: 0, w: 1, h: 1 };
}
/** Where the whole canvas sits in the square frame so that the box fills it (in % of the frame). */
export function viewPlacement(box: Box, aspect: number) {
  const bw = box.w * aspect, bh = box.h, k = 1 / Math.max(bw, bh);
  const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;
  return { width: pct(aspect * k), height: pct(k), left: pct((1 - bw * k) / 2 - box.x * aspect * k), top: pct((1 - bh * k) / 2 - box.y * k) };
}

/** The pictures a still face of a 2D motion avatar needs (small faces; an app that cannot play the motion). */
const STILL_PARTS = ['body', 'face', 'eyes_open', 'eyes_closed', 'mouth_closed', 'legs', 'arm_left', 'arm_right'];
/** Layers drawn back to front; the eyes, mouth and expression pick one picture each. */
const BACK = ['back_hair', 'legs', 'body', 'arm_left', 'arm_right', 'face'] as const;
const FRONT = ['brows', 'front_hair'] as const;

/**
 * The face. `talking`: 'voice' follows this agent's voice when it plays; 'preview' talks without sound
 * (the Settings preview); 'quiet' only blinks. `mood` is a standard expression id (smile,
 * thinking, surprised, shy, sad …): its layer shows when the set has it, and its talking version
 * (`<id>_talk`) while the mouth moves (AV11).
 */
export function AvatarFace({ client, agentId, name, size, talking = 'voice', mood, gesture, view, motion, working, paused, still, className }: { client: SessionClient | null; agentId: string; name: string; size: number; talking?: 'voice' | 'preview' | 'quiet'; mood?: string; gesture?: string; view?: AvatarView;
  /** Shown while the moving face loads or when it cannot be read; without it, the letter. */ still?: ReactNode;
  /** AVATAR-2D-MOTION-01: a move picked by hand (its id) for a 2D motion avatar; the agent's work state; a still frame. */ motion?: string | null; working?: boolean; paused?: boolean; className?: string }) {
  const avatar = useAvatar(client, agentId);
  const v = avatar?.version;
  // A small face shows only the head; a big one the whole picture.
  const headOnly = v?.kind === 'model' && size < 120 ? avatar?.head : undefined;
  if (v?.kind === 'model' && avatar?.images.picture) return <span className={`avatar-face avatar-face-model ${className ?? ''}`} data-small={size < 120 && !headOnly || undefined} style={{ inlineSize: size, blockSize: size }} title={tr('avatar.n3dModel')}><img src={avatar.images.picture} alt="" draggable={false} style={headOnly ? boxStyle(headOnly) : undefined} /></span>;
  if (v?.kind === 'model') return <span className={`avatar-face avatar-face-3d ${className ?? ''}`} style={{ inlineSize: size, blockSize: size }} title={tr('avatar.n3dModel')}><UiIcon name="cube" size={Math.round(size * 0.45)} /></span>;
  if (v?.kind === 'picture' && avatar?.images.picture) return <span className={`avatar-face ${className ?? ''}`} style={{ inlineSize: size, blockSize: size }}><img className="avatar-face-breath" src={avatar.images.picture} alt="" draggable={false} /></span>;
  const spec = v?.kind === 'layers' ? v.info?.motion : undefined;
  if (spec && size >= MOTION_MIN_SIZE && canPlayMotion(spec, avatar?.images)) return <MotionPlayer spec={spec} images={avatar?.images} agentId={agentId} size={size} view={view ?? (size >= 120 ? avatar!.view ?? 'half' : 'head')} talking={talking} mood={mood} gesture={gesture} motion={motion} working={working} paused={paused} className={className} />;
  if (v?.kind === 'layers' && Object.keys(avatar?.images ?? {}).length) return <LayerPlayer images={avatar!.images} agentId={agentId} size={size} talking={talking} mood={mood} gesture={gesture} view={view ?? (size >= 120 ? avatar!.view ?? 'half' : 'small')} views={v.info?.views ?? undefined} className={className} />;
  // Never the agent's own small face here: that one is drawn with this component, so it would hold itself without end.
  return <>{still ?? <Avatar name={name} person size={size} />}</>;
}

export function LayerPlayer({ images, agentId, size, talking, mood, gesture, view, views, className }: { images: Record<string, string>; agentId: string; size: number; talking: 'voice' | 'preview' | 'quiet'; mood?: string; gesture?: string; view: AvatarView | 'small'; views?: Partial<Record<AvatarView, Box>>; className?: string }) {
  const [shape, setShape] = useState<Shape | null>(null);
  useEffect(() => { let alive = true; void kitShape(images).then(s => { if (alive) setShape(s); }); return () => { alive = false; }; }, [images]);
  // Small faces (lists, cards) show half a square kit, and the head of a full-body kit.
  const shown: AvatarView = view === 'small' ? (shape && shape.aspect < 0.75 ? 'head' : 'half') : view;
  const place = shape && (shown !== 'half' || shape.aspect < 0.75 || views?.half) ? viewPlacement(viewBox(shown, shape, views), shape.aspect) : null;
  const live = useSyncExternalStore(speech.subscribe, speech.getSnapshot, speech.getSnapshot);
  const [blink, setBlink] = useState(false);
  const [preview, setPreview] = useState<Mouth>({ open: 0, shape: 'closed' });
  // Blink at random; never while the page is hidden.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>, open: ReturnType<typeof setTimeout>;
    const schedule = () => { timer = setTimeout(() => { if (!document.hidden) { setBlink(true); open = setTimeout(() => setBlink(false), 130); } schedule(); }, nextBlinkDelay()); };
    schedule(); return () => { clearTimeout(timer); clearTimeout(open); };
  }, []);
  // No body motion at all: the owner found breathing stretched the neck (2026-12-06). The face lives by
  // blinking, its mouth and (when the kit has an iris layer) its eyes.
  // Preview: talk without sound.
  useEffect(() => {
    if (talking !== 'preview') { setPreview({ open: 0, shape: 'closed' }); return; }
    // The preview says a sample sentence without sound: its mouth makes the shapes of those sounds.
    let frame = 0, last = performance.now(), held = 0, m: Mouth = { open: 0, shape: 'closed' };
    const begin = last;
    const step = (now: number) => { const dt = (now - last) / 1000, before = m.shape; last = now; const v = previewViseme((now - begin) / 1000); m = nextVisemeMouth(m, v, v === 'rest' ? 0 : 0.7, dt, held); held = m.shape === before ? held + dt : 0; setPreview(m); frame = requestAnimationFrame(step); };
    frame = requestAnimationFrame(step); return () => cancelAnimationFrame(frame);
  }, [talking]);
  const has = (p: string) => !!images[p];
  const mouth = talking === 'preview' ? preview : talking === 'voice' && live.speaking && (!live.agentId || live.agentId === agentId) ? live.mouth : { open: 0, shape: 'closed' as const };
  const moving = mouth.open > 0.05;
  // An expression may bring its own mouth at rest; talking always uses the shared mouth frames.
  const mouthLayer = !moving && mood && has(`${mood}_mouth`) ? `${mood}_mouth` : mouthPart(mouth.shape, has);
  const eyes = blink && has('eyes_closed') ? 'eyes_closed' : has('eyes_open') ? 'eyes_open' : null;
  const expression = mood && moving && has(`${mood}_talk`) ? `${mood}_talk` : mood && has(mood) ? mood : null;
  // A hand pose swaps only the arms that the kit draws for it; the hand to the chin (think) is drawn over the face.
  // With in-between frames (`<pose>_arm_<side>_<n>`) the arm moves through them instead of jumping.
  // While it talks with no pose asked for, the face gestures by itself now and then (Mohamed 2026-12-06).
  const talkingNow = talking === 'preview' || (talking === 'voice' && live.speaking && (!live.agentId || live.agentId === agentId));
  // Talking take (AVATAR-TALK-RUNTIME-01): the kit talks with frames of its own talking video over that video's
  // pause frame; the head, neck and body stay still, so no painted layers, no gestures of its own while it talks,
  // and an asked-for gesture waits for a pause in the voice.
  const take = useMemo(() => hasTalkTake(images) ? talkIndexOf(images.talk) : null, [images]);
  const talkFrame = useTalkTake(take, talking === 'quiet' ? null : talking, agentId);
  const auto = useTalkGestures(images, talkingNow && !gesture && !take && view !== 'small' && view !== 'head');
  const asked = useTalkPauseGate(take && gesture && has(`${gesture}_clip`) ? gesture : null, talkingNow, agentId);
  const wanted = (take ? asked : gesture) || auto || null;
  // Clip mode (AVATAR-MOTION-REST-01): a kit whose clips come with their own rest frame (`clip_rest`) shows that
  // frame while still, so a clip starts and ends on the same pixels. Speech, expressions and drawn poses keep the
  // painted layers: the painted mouth fits the painted face, not the face in the video. So the gestures the face
  // makes by itself while talking use the painted frames there; a clip plays only when a gesture is asked for.
  const clipRest = has('clip_rest') && Object.keys(images).some(k => k.endsWith('_clip'));
  const clipWanted = wanted && has(`${wanted}_clip`) && (gesture || !clipRest) ? wanted : null;
  const clip = useMotionClip(images, clipWanted);
  const backdrop = useClipBackdrop(images, take ? 'talk_rest' : 'clip_rest');
  // A gesture drawn as a motion clip does not also move the painted arms.
  const pose = usePoseFrames(images, wanted && !clipWanted && !take ? wanted : undefined);
  const still = clipRest && !clip.ready && !talkingNow && !mood && !pose.gesture;
  const arm = (p: 'arm_left' | 'arm_right') => {
    if (pose.gesture === 'ready') return has(`ready_${p}`) ? `ready_${p}` : p;
    if (pose.gesture && pose.frame > 0) { const f = `${pose.gesture}_${p}_${pose.frame}`; if (has(f)) return f; }
    if (pose.gesture && pose.frame === 0) return p;
    return pose.gesture && has(`${pose.gesture}_${p}`) ? `${pose.gesture}_${p}` : p;
  };
  const overFace = pose.gesture === 'think' && pose.frame !== 0 && (has('think_arm_left') || has('think_arm_right') || has('think_arm_right_1'));
  const layer = (part: string | null, extra = '') => part && images[part] ? <img key={part} className={`avatar-layer avatar-layer-${part} ${extra}`} src={images[part]} alt="" draggable={false} /> : null;
  if (take) {
    // The clip and the take come from two videos: the take fades out over 150 ms when a clip starts and back in as it ends.
    const covered = clip.ready && !clip.ending;
    return <span className={`avatar-face avatar-player ${className ?? ''}`} style={{ inlineSize: size, blockSize: size, ...(backdrop ? { background: backdrop } : {}) }} data-take="" data-speaking={talkFrame.cell !== null || undefined} data-gesture={(clip.ready ? wanted : null) || undefined} data-clip={clip.ready || undefined} data-view={shown} data-tall={shape && shape.aspect < 0.75 || undefined}>
      <span className="avatar-head" style={place ? { inset: 'auto', ...place } : undefined}>
        {clip.src && <img key={clip.src.slice(0, 48)} className="avatar-layer avatar-layer-clip" src={clip.src} alt="" draggable={false} onLoad={clip.loaded} style={clip.ready ? undefined : { opacity: 0 }} />}
        <span className="avatar-layer avatar-talk" style={{ opacity: covered ? 0 : 1 }}>
          {layer('talk_rest')}
          {talkFrame.cell !== null && <TalkCell src={images.talk_mouths!} ix={take} at={take.at} cell={take.cell} cols={take.cols} count={take.frames} k={talkFrame.cell} part="mouth" />}
          {talkFrame.eye !== null && take.eyes && images.talk_eyes && <TalkCell src={images.talk_eyes} ix={take} at={take.eyes.at} cell={take.eyes.cell} cols={take.eyes.frames} count={take.eyes.frames} k={talkFrame.eye} part="eyes" />}
        </span>
      </span>
    </span>;
  }
  return <span className={`avatar-face avatar-player ${className ?? ''}`} style={{ inlineSize: size, blockSize: size, ...(backdrop ? { background: backdrop } : {}) }} data-speaking={moving || undefined} data-mood={mood || undefined} data-gesture={(clip.ready ? wanted : pose.gesture) || undefined} data-clip={clip.ready || undefined} data-view={shown} data-tall={shape && shape.aspect < 0.75 || undefined}>
    <span className="avatar-head" style={place ? { inset: 'auto', ...place } : undefined}>
      {clip.ready || still ? null : <>
        {BACK.map(p => p === 'arm_left' || p === 'arm_right' ? (overFace ? null : layer(arm(p))) : layer(p))}
        {overFace && layer(arm('arm_left'))}
        {overFace && layer(arm('arm_right'))}
        {layer(eyes)}
        {layer(eyes === 'eyes_open' && has('iris') ? 'iris' : null, 'avatar-iris')}
      </>}
      {still && layer('clip_rest')}
      {/* The motion clip draws the whole figure (its own eyes included); only the talking mouth goes over it, and
          not in clip mode, where the video face differs from the painted one. */}
      {clip.src && <img key={clip.src.slice(0, 48)} className="avatar-layer avatar-layer-clip" src={clip.src} alt="" draggable={false} onLoad={clip.loaded} style={clip.ready ? undefined : { opacity: 0 }} />}
      {clip.ready ? (moving && !clipRest ? layer(mouthLayer) : null) : still ? null : <>
        {layer(mouthLayer)}
        {layer(expression)}
        {layer('glasses')}
        {FRONT.map(p => layer(p))}
      </>}
    </span>
  </span>;
}

/**
 * One cell of a talking-take atlas, laid on the canvas where the tool cut it (percent of the canvas, so it scales
 * with the face). Drawn on a <canvas> from its exact source rectangle: a scaled CSS sprite lets the neighbouring
 * cell bleed in at the edges (Mohamed saw an extra strip over the face, 2026-12-07).
 */
const atlasImages = new Map<string, HTMLImageElement>();
function atlasImage(src: string): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  let img = atlasImages.get(src);
  if (!img) { if (atlasImages.size > 8) atlasImages.clear(); img = new Image(); img.decoding = 'async'; img.src = src; atlasImages.set(src, img); }
  return img;
}
function TalkCell({ src, ix, at, cell, cols, k, part }: { src: string; ix: TalkIndex; at: [number, number]; cell: [number, number]; cols: number; count: number; k: number; part: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [W, H] = ix.size, [ox, oy] = cellOrigin(cols, cell, k);
  useEffect(() => {
    const c = ref.current, img = atlasImage(src); if (!c || !img) return;
    const draw = () => { const g = c.getContext('2d'); if (!g) return; g.clearRect(0, 0, cell[0], cell[1]); g.drawImage(img, ox, oy, cell[0], cell[1], 0, 0, cell[0], cell[1]); };
    if (img.complete && img.naturalWidth) draw(); else { img.addEventListener('load', draw, { once: true }); return () => img.removeEventListener('load', draw); }
  }, [src, ox, oy, cell]);
  const pct = (n: number) => `${Math.round(n * 1e6) / 1e4}%`;
  return <canvas ref={ref} width={cell[0]} height={cell[1]} className={`avatar-layer avatar-talk-${part}`} style={{ inset: 'auto', left: pct(at[0] / W), top: pct(at[1] / H), width: pct(cell[0] / W), height: pct(cell[1] / H) }} />;
}

/**
 * Which take cell the mouth shows now and which blink cell the eyes show (null = the pause frame's own).
 * A reply is planned once its voice is read: the cell follows the voice's clock, so a slow screen never puts the
 * mouth out of step. Until then (a moment), or for a voice with no text, it picks one frame at a time.
 * The preview plays the sample sentence on repeat.
 */
function useTalkTake(take: TalkIndex | null, mode: 'voice' | 'preview' | null, agentId: string): { cell: number | null; eye: number | null } {
  const [cell, setCell] = useState<number | null>(null);
  const [eye, setEye] = useState<number | null>(null);
  const jumps = useMemo(() => take ? talkJumps(take) : null, [take]);
  useEffect(() => {
    setCell(null);
    if (!take || !jumps || !mode) return;
    let raf = 0, now0 = performance.now(), cur = take.rest, lastK = -1, planned: Wanted[] | null = null, plan: number[] = [];
    let loop: number[] | null = null;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (typeof document !== 'undefined' && document.hidden) return;
      let next: number | null = null;
      if (mode === 'preview') {
        loop ??= planTalk(take, previewTrack(), jumps);
        next = loop[Math.floor((now - now0) / 1000 * TALK_FPS) % loop.length]!;
      } else {
        const s = speech.getSnapshot();
        if (s.speaking && (!s.agentId || s.agentId === agentId)) {
          if (s.track && s.track !== planned) { planned = s.track; plan = planTalk(take, s.track, jumps); }
          if (planned && s.track === planned && plan.length) next = plan[Math.min(plan.length - 1, Math.max(0, Math.floor((s.at ?? 0) * TALK_FPS)))]!;
          else {
            const k = Math.floor(now / 1000 * TALK_FPS);
            if (k !== lastK) { lastK = k; cur = nextTalkCell(take, jumps, cur, { shape: s.mouth.open > 0.05 ? s.mouth.shape : 'closed', open: s.mouth.open }); }
            next = cur;
          }
        } else { planned = null; cur = take.rest; }
      }
      if (next !== null) cur = next;
      setCell(c => c === next ? c : next);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [take, jumps, mode, agentId]);
  // Blinks from the take's own blink, at its pace; never while the page is hidden.
  useEffect(() => {
    setEye(null);
    const eyes = take?.eyes; if (!eyes) return;
    let timer: ReturnType<typeof setTimeout>;
    const blink = (k: number) => {
      if (k >= eyes.frames) { setEye(null); timer = setTimeout(() => blink(0), nextTalkBlink(eyes) * 1000); return; }
      if (k === 0 && typeof document !== 'undefined' && document.hidden) { timer = setTimeout(() => blink(0), nextTalkBlink(eyes) * 1000); return; }
      setEye(k); timer = setTimeout(() => blink(k + 1), 1000 / TALK_FPS);
    };
    timer = setTimeout(() => blink(0), eyes.firstSeconds * 1000);
    return () => clearTimeout(timer);
  }, [take]);
  return { cell, eye };
}

/**
 * A gesture asked for while the take talks waits for a pause in the voice (0.4 s), or for the end of the reply when
 * no pause comes within 3 s: a clip moves the head, so the mouth cannot talk over it (Mohamed 2026-12-07).
 */
export const GESTURE_PAUSE_SECONDS = 0.4, GESTURE_WAIT_SECONDS = 3;
function useTalkPauseGate(gesture: string | null, talkingNow: boolean, agentId: string): string | null {
  const [open, setOpen] = useState<string | null>(null);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (!gesture) { shown.current = null; setOpen(null); return; }
    if (shown.current === gesture) return;
    const let_ = () => { shown.current = gesture; setOpen(gesture); };
    if (!talkingNow) { let_(); return; }
    let raf = 0, last = performance.now(), quiet = 0, endOnly = false;
    const start = last;
    const tick = (now: number) => {
      const s = speech.getSnapshot();
      if (!s.speaking || (s.agentId && s.agentId !== agentId)) { let_(); return; }
      quiet = s.mouth.open < 0.05 ? quiet + (now - last) / 1000 : 0; last = now;
      if (!endOnly && quiet >= GESTURE_PAUSE_SECONDS) { let_(); return; }
      if (now - start > GESTURE_WAIT_SECONDS * 1000) endOnly = true;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [gesture, talkingNow, agentId]);
  return open;
}

/** Number of in-between frames a kit has for a pose (1 = rest … n = the pose). */
export function poseFrameCount(images: Record<string, string>, gesture: string): number {
  let n = 0;
  while (n < 24 && (images[`${gesture}_arm_right_${n + 1}`] || images[`${gesture}_arm_left_${n + 1}`])) n++;
  return n;
}
/** Eases out of rest, moves quicker mid-way and slows before the contact. */
export const poseEase = (t: number) => { const x = Math.max(0, Math.min(1, t)); return x * x * x * (x * (x * 6 - 15) + 10); };
/** Seconds an animated WebP plays (the sum of its ANMF frame durations); null when it is not an animation. */
export function webpClipSeconds(bytes: Uint8Array): number | null {
  if (bytes.length < 12 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'RIFF' || String.fromCharCode(...bytes.subarray(8, 12)) !== 'WEBP') return null;
  let i = 12, ms = 0, frames = 0;
  while (i + 8 <= bytes.length) {
    const id = String.fromCharCode(...bytes.subarray(i, i + 4)), size = (bytes[i + 4]! | bytes[i + 5]! << 8 | bytes[i + 6]! << 16 | bytes[i + 7]! << 24) >>> 0;
    // ANMF payload: x, y, width-1, height-1 (3 bytes each), then the frame duration (3 bytes, ms).
    if (id === 'ANMF' && size >= 16 && i + 23 <= bytes.length) { ms += bytes[i + 20]! | bytes[i + 21]! << 8 | bytes[i + 22]! << 16; frames++; }
    i += 8 + size + (size & 1);
  }
  return frames > 1 && ms > 0 ? ms / 1000 : null;
}
/**
 * The same animated WebP played `factor` times faster: every frame is kept, only the frame durations shrink. The
 * first and last frames (the rest hold) keep their length. Returns the bytes unchanged when nothing applies.
 */
export function retimeWebp(bytes: Uint8Array, factor: number): Uint8Array {
  if (!(factor > 0) || factor === 1 || bytes.length < 12 || String.fromCharCode(...bytes.subarray(8, 12)) !== 'WEBP') return bytes;
  const at: number[] = [];
  for (let i = 12; i + 8 <= bytes.length;) {
    const id = String.fromCharCode(...bytes.subarray(i, i + 4)), size = (bytes[i + 4]! | bytes[i + 5]! << 8 | bytes[i + 6]! << 16 | bytes[i + 7]! << 24) >>> 0;
    if (id === 'ANMF' && size >= 16 && i + 23 <= bytes.length) at.push(i + 20);
    i += 8 + size + (size & 1);
  }
  if (at.length < 3) return bytes;
  const out = bytes.slice();
  for (const o of at.slice(1, -1)) {
    const ms = out[o]! | out[o + 1]! << 8 | out[o + 2]! << 16, next = Math.max(20, Math.round(ms / factor));
    out[o] = next & 255; out[o + 1] = next >> 8 & 255; out[o + 2] = next >> 16 & 255;
  }
  return out;
}
/** How much faster than recorded each motion clip plays (Mohamed 2026-12-07: a little quicker, rest kept). */
export const CLIP_SPEED: Record<string, number> = { wave: 1.15, clap: 1.15, ok: 1.2, point: 1.2, explain: 1.2, think: 1.2 };
const retimed = new Map<string, string>();
const clipAtSpeed = (src: string, factor: number) => {
  if (factor === 1) return src;
  const key = `${factor}:${src.length}:${src.slice(-64)}`;
  const hit = retimed.get(key); if (hit) return hit;
  let out = src;
  try {
    const comma = src.indexOf(','), raw = atob(src.slice(comma + 1)), bytes = new Uint8Array(raw.length);
    for (let k = 0; k < raw.length; k++) bytes[k] = raw.charCodeAt(k);
    const fast = retimeWebp(bytes, factor);
    let bin = ''; for (let k = 0; k < fast.length; k += 0x8000) bin += String.fromCharCode(...fast.subarray(k, k + 0x8000));
    out = `${src.slice(0, comma + 1)}${btoa(bin)}`;
  } catch { out = src; }
  retimed.set(key, out); if (retimed.size > 12) retimed.delete(retimed.keys().next().value as string);
  return out;
};
const clipTimes = new Map<string, number | null>();
const clipSeconds = (src: string) => {
  if (clipTimes.has(src)) return clipTimes.get(src)!;
  let s: number | null = null;
  try { const b64 = src.slice(src.indexOf(',') + 1), raw = atob(b64), bytes = new Uint8Array(raw.length); for (let k = 0; k < raw.length; k++) bytes[k] = raw.charCodeAt(k); s = webpClipSeconds(bytes); } catch { s = null; }
  clipTimes.set(src, s); if (clipTimes.size > 20) clipTimes.delete(clipTimes.keys().next().value as string);
  return s;
};
/**
 * A gesture the kit draws as one motion clip (`<pose>_clip`, AVATAR-MOTION-CLIP-01): asked for, it plays once from
 * its first frame to its last (rest to the pose and back to rest) at the clip's own speed, and is not cut short when
 * the gesture ends early. Each play gets its own address so the animation starts again from the first frame.
 */
/**
 * Motion clips keep the background they were made on (cutting it out costs quality). The colour of a clip's first
 * corner pixel becomes the avatar's backdrop, so the still layers and the clip sit on one colour with no jump.
 */
function useClipBackdrop(images: Record<string, string>, first: 'clip_rest' | 'talk_rest' = 'clip_rest'): string | null {
  const src = images[first] ?? images.clip_rest ?? Object.keys(images).filter(k => k.endsWith('_clip')).sort().map(k => images[k])[0] ?? null;
  const [colour, setColour] = useState<string | null>(null);
  useEffect(() => {
    setColour(null);
    if (!src || typeof Image === 'undefined' || typeof document === 'undefined') return;
    let alive = true;
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = 4; c.height = 4;
        const g = c.getContext('2d'); if (!g) return;
        g.drawImage(img, 0, 0, 4, 4, 0, 0, 4, 4);
        const [r, gr, b] = g.getImageData(1, 1, 1, 1).data;
        if (alive) setColour(`rgb(${r}, ${gr}, ${b})`);
      } catch { /* no backdrop */ }
    };
    img.src = src;
    return () => { alive = false; };
  }, [src]);
  return colour;
}
/** How long a talking take and a motion clip cross-fade (two videos, two still frames). */
export const CLIP_FADE_MS = 150;
function useMotionClip(images: Record<string, string>, gesture: string | null): { src: string | null; ready: boolean; ending: boolean; loaded: () => void } {
  const raw = gesture ? images[`${gesture}_clip`] ?? null : null;
  const src = raw && gesture ? clipAtSpeed(raw, CLIP_SPEED[gesture] ?? 1.15) : null;
  const [play, setPlay] = useState<{ src: string; ready: boolean; ending?: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const count = useRef(0), seconds = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!src || play) return;
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const s = clipSeconds(src); if (!s) return;
    seconds.current = s; count.current += 1;
    setPlay({ src: src.replace(/^data:([^;,]+)/, `data:$1;play=${count.current}`), ready: false });
  }, [src, play]);
  // The clock starts when the first frame is on screen; until then the painted layers stay.
  const loaded = () => setPlay(p => {
    if (!p || p.ready) return p;
    // The last frame stays 150 ms more while a talking take fades back in over it.
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { setPlay(q => q && { ...q, ending: true }); timer.current = setTimeout(() => setPlay(null), CLIP_FADE_MS); }, seconds.current * 1000);
    return { ...p, ready: true };
  });
  return { src: play?.src ?? null, ready: !!play?.ready, ending: !!play?.ending, loaded };
}
/**
 * How fast each hand pose plays, adjustable per pose: `inS` = rest to the pose, `outS` = back to rest.
 * `loop` (optional): the kit's last `frames` frames are one small repeating motion (a wave of the hand) that
 * plays every `cycleS` seconds while the pose is held; the raise uses the frames before them. A kit uses the loop
 * only when it draws at least `frames + 3` frames, so older kits with a short raise keep their plain hold.
 * Wave timing follows the approved reference clip: about 1.1 s up, one hand wave in about 0.6 s, 1.2 s down.
 */
export type PoseTiming = { inS: number; outS: number; loop?: { frames: number; cycleS: number } };
export const POSE_TIMING: Record<string, PoseTiming> = {
  default: { inS: 0.95, outS: 0.8 },
  wave: { inS: 1.1, outS: 1.2, loop: { frames: 8, cycleS: 0.6 } },
};
export const poseTiming = (gesture: string | null | undefined): PoseTiming => ({ ...POSE_TIMING.default!, ...(gesture ? POSE_TIMING[gesture] : undefined) });
/** The frames a pose's raise uses and its hold loop (none when the kit draws too few frames for one). */
export function poseLoop(total: number, timing: PoseTiming): { raise: number; loop: number } {
  const loop = timing.loop && timing.loop.frames >= 2 && total >= timing.loop.frames + 3 ? timing.loop.frames : 0;
  return { raise: total - loop, loop };
}
/** Which frame shows `heldS` seconds after a looping pose reached the top: the loop frames in order, round and round. */
export const loopFrame = (raise: number, loop: number, cycleS: number, heldS: number) =>
  raise + 1 + (Math.floor(Math.max(0, heldS) / cycleS * loop) % loop);
const POSE_IN_S = POSE_TIMING.default!.inS, POSE_OUT_S = POSE_TIMING.default!.outS;
/** Progress at which a pose shows its 25 % key, the frame drawn close to the shared ready arm. */
export const POSE_READY_PROGRESS = (() => { let lo = 0, hi = 1; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (poseEase(m) < 0.25) lo = m; else hi = m; } return hi; })();
const READY_HOLD_S = 0.12;
/** The kit draws the shared ready arm (hand raised at the waist) used to pass from one pose to the next. */
export const hasReadyArm = (images: Record<string, string>) => !!(images.ready_arm_right || images.ready_arm_left);
/**
 * Which hand pose and which of its frames to draw. A pose with frames plays them forward from rest; going back
 * (or to another pose) plays them backward first. frame -1 = the pose has no frames (shown at once); 0 = rest arms.
 */
function usePoseFrames(images: Record<string, string>, gesture: string | undefined): { gesture: string | null; frame: number } {
  const target = gesture || null;
  const [state, setState] = useState<{ gesture: string | null; frame: number }>({ gesture: null, frame: 0 });
  const progress = useRef(0);
  const shownGesture = useRef<string | null>(null);
  const readyLeft = useRef(0);
  const heldS = useRef(0);
  useEffect(() => {
    const count = (g: string | null) => g ? poseFrameCount(images, g) : 0;
    const ready = hasReadyArm(images);
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0, last = performance.now();
    // Raise frames and the hold loop of a pose (the loop only while the pose is still wanted and motion is allowed).
    const parts = (g: string | null) => poseLoop(count(g), poseTiming(g));
    const looping = (g: string | null) => !reduced && !!g && g === target && progress.current >= 1 && parts(g).loop > 0;
    const show = () => {
      const g = shownGesture.current, n = count(g), { raise, loop } = parts(g);
      const frame = !g ? 0 : n < 2 ? -1 : progress.current <= 0 ? 0
        : looping(g) ? loopFrame(raise, loop, poseTiming(g).loop!.cycleS, heldS.current)
        : 1 + Math.round(poseEase(progress.current) * (Math.max(2, raise) - 1));
      setState(s => s.gesture === g && s.frame === frame ? s : { gesture: g, frame });
    };
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const g = shownGesture.current;
      if (readyLeft.current > 0) {
        // Holding the ready arm between two poses.
        readyLeft.current -= dt;
        if (readyLeft.current <= 0) { shownGesture.current = target; progress.current = target && count(target) >= 2 ? POSE_READY_PROGRESS : 0; }
        else { setState(s => s.gesture === 'ready' ? s : { gesture: 'ready', frame: 0 }); raf = requestAnimationFrame(step); return; }
      } else if (g !== target) {
        // Pose to pose: go back only to the ready-like frame, hold the ready arm, then rise into the next pose.
        const chain = !reduced && ready && g && target && count(g) >= 2 && count(target) >= 2;
        const floor = chain ? POSE_READY_PROGRESS : 0;
        if (g && count(g) >= 2 && progress.current > floor && !reduced) progress.current = Math.max(floor, progress.current - dt / poseTiming(g).outS);
        else if (chain) { readyLeft.current = READY_HOLD_S; setState({ gesture: 'ready', frame: 0 }); raf = requestAnimationFrame(step); return; }
        else { shownGesture.current = target; progress.current = 0; }
      } else if (target && count(target) >= 2 && progress.current < 1) progress.current = reduced ? 1 : Math.min(1, progress.current + dt / poseTiming(target).inS);
      heldS.current = looping(shownGesture.current) ? heldS.current + dt : 0;
      show();
      const settled = readyLeft.current <= 0 && shownGesture.current === target && (!target || count(target) < 2 || progress.current >= 1) && !looping(target);
      if (!settled) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [images, target]);
  return state;
}

/** Poses the face may use by itself while talking, most common first (wave and think are kept for meaning). */
const TALK_GESTURES = ['explain', 'point'];
/** Timing of gestures while talking: a first beat, how long each is held, the rest between, and how often two chain. */
export const TALK_GESTURE_TIMING = { firstS: [0.6, 1.4], holdS: [1, 2], gapS: [2, 5], chainChance: 0.25, chainGapS: 0.4 } as const;
/** The next pose to make while talking: one the kit draws with frames, rarely the same twice in a row. */
export function nextTalkGesture(images: Record<string, string>, last: string | null, rnd: () => number = Math.random): string | null {
  const ok = TALK_GESTURES.filter(g => poseFrameCount(images, g) >= 2);
  if (!ok.length) return null;
  const pool = ok.length > 1 && last ? ok.filter(g => g !== last) : ok;
  return rnd() < 0.7 ? pool[0] : pool[Math.floor(rnd() * pool.length)];
}
const between = ([a, b]: readonly [number, number], rnd: () => number) => (a + (b - a) * rnd()) * 1000;
/**
 * While `active` (the face is talking), make a gesture on a beat, hold it, return to rest, wait a few seconds
 * and make another; sometimes the next one follows at once and passes through the ready arm. Silence = rest.
 */
function useTalkGestures(images: Record<string, string>, active: boolean): string | null {
  const [g, setG] = useState<string | null>(null);
  useEffect(() => {
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!active || reduced || !nextTalkGesture(images, null)) { setG(null); return; }
    const t = TALK_GESTURE_TIMING;
    let timer: ReturnType<typeof setTimeout>, last: string | null = null;
    const start = () => {
      last = nextTalkGesture(images, last); setG(last);
      timer = setTimeout(() => {
        if (hasReadyArm(images) && Math.random() < t.chainChance) { timer = setTimeout(start, t.chainGapS * 1000); return; }
        setG(null); timer = setTimeout(start, between(t.gapS, Math.random) + POSE_OUT_S * 1000);
      }, POSE_IN_S * 1000 + between(t.holdS, Math.random));
    };
    timer = setTimeout(start, between(t.firstS, Math.random));
    return () => { clearTimeout(timer); setG(null); };
  }, [images, active]);
  return g;
}

/**
 * The expression and hand pose an agent asked its face to show (MCP show_expression / show_gesture, AV11, AV13).
 * Read only while `active` (the agent is working or talking), every 1.5 s; null when there is none.
 */
export type ShownLook = { expression: string | null; gesture: string | null; /** AVATAR-2D-MOTION-01 (MCP show_motion). */ motion: string | null };
const NO_LOOK: ShownLook = { expression: null, gesture: null, motion: null };
export function useShownLook(client: SessionClient | null, agentId: string, active: boolean): ShownLook {
  const [value, setValue] = useState<ShownLook>(NO_LOOK);
  useEffect(() => {
    if (!client || !agentId || !active) { setValue(NO_LOOK); return; }
    let alive = true, timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      try {
        const r = await client.request({ method: 'GET', path: avatarPath(agentId, '/expression') } as never);
        const b = r.body as { expression?: string | null; gesture?: string | null; motion?: string | null } | null;
        const ok = r.status === 200, str = (x: unknown) => ok && typeof x === 'string' ? x : null;
        if (alive) setValue(v => { const n = { expression: str(b?.expression), gesture: str(b?.gesture), motion: str(b?.motion) }; return n.expression === v.expression && n.gesture === v.gesture && n.motion === v.motion ? v : n; });
      } catch { /* keep the last one */ }
      if (alive) timer = setTimeout(read, document.hidden ? 4000 : 1500);
    };
    void read();
    return () => { alive = false; clearTimeout(timer); };
  }, [client, agentId, active]);
  return value;
}
/** The expression an agent asked its face to show (see useShownLook). */
export function useShownExpression(client: SessionClient | null, agentId: string, active: boolean): string | null {
  return useShownLook(client, agentId, active).expression;
}
