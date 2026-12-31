// AV17 (AVATAR-ONE-01, D2): GenVR draws 3D avatars in a square, through the same local GenVR avatar frame the
// meetings use: one of GenVR's own bodies (robot, warrior…), or the agent's own 3D file (a character of an avatar
// set, or an uploaded GLB/VRM). For a body the parent sends only its name; for a file it hands over the bytes the
// local bridge gave it, shown here only. Without GenVR the square shows the agent's picture (or the cube) and the words.
import { useEffect, useRef, useState } from 'react';
import type { SessionClient } from './session';
import { avatarPath } from './agent-avatar-contract.js';
import type { AvatarView } from './AvatarFace';
import { UiIcon } from './ui-icons';
import { tr } from './i18n';

/** GenVR's own words for how much of a character shows. */
const FRAMING = { head: 'face', half: 'bust', full: 'full' } as const;

type State = 'loading' | 'ready' | 'unavailable' | 'failed';
/** What the avatar frame takes at once (genvr-avatar-host.js). */
const FILE_LIMIT = 20 * 1024 * 1024;

/** The first of these moves the file really has ('' when it has none of them). */
export const firstClip = (clips: readonly string[], wanted: readonly string[]) => wanted.find(w => clips.includes(w)) ?? '';

type Props = { name: string; size: number; className?: string; /** The still picture until the 3D view is there. */ picture?: string } & (
  { body: string; file?: undefined; view?: AvatarView } |
  /** The agent's own 3D file. Give the element the version id as its key: one frame shows one file. */
  { body?: undefined; file: { client: SessionClient; agentId: string }; /** The moves to play, best first. */ play?: readonly string[]; /** How much shows (Settings › Avatar › Show). */ view?: AvatarView; onClips?: (clips: string[]) => void });

export function GenVRAvatar(props: Props) {
  const { body, name, size, className, picture } = props;
  const file = props.file, play = 'play' in props ? props.play : undefined, view = props.view ?? 'full';
  const frame = useRef<HTMLIFrameElement>(null), channel = useRef(typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random()).slice(2));
  const [state, setState] = useState<State>('loading');
  const [clips, setClips] = useState<string[]>([]);
  const latest = useRef(props); latest.current = props;
  const shown = useRef(view); shown.current = view;
  const post = (value: Record<string, unknown>, transfer?: Transferable[]) => frame.current?.contentWindow?.postMessage({ type: 'dpro-avatar', channel: channel.current, ...value }, window.location.origin, transfer ?? []);
  useEffect(() => {
    let alive = true, ready = false, bytes: ArrayBuffer | null = null;
    const timer = setTimeout(() => setState(s => s === 'loading' ? 'unavailable' : s), 30000);
    const hand = () => { if (ready && bytes) { post({ operation: 'file', data: bytes, name: latest.current.name, framing: FRAMING[shown.current] }, [bytes]); bytes = null; } };
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== window.location.origin || event.data?.type !== 'dpro-avatar' || event.data.channel !== channel.current) return;
      const op = event.data.operation, now = latest.current;
      if (op === 'ready') { ready = true; if (now.file) hand(); else post({ operation: 'start', layout: 'compact', framing: FRAMING[shown.current], agentName: now.name, voiceId: '', body: now.body, bare: true }); }
      else if (op === 'mounted') {
        const list = Array.isArray(event.data.clips) ? (event.data.clips as unknown[]).filter((c): c is string => typeof c === 'string') : [];
        setClips(list); if (now.file) now.onClips?.(list);
        setState('ready');
      }
      else if (op === 'unavailable') setState('unavailable');
      else if (op === 'failed') setState('failed');
    };
    window.addEventListener('message', receive);
    const own = latest.current.file;
    if (own) void own.client.request({ method: 'GET', path: avatarPath(own.agentId, '/model') } as never).then(r => {
      const data = (r.body as { data?: unknown } | null)?.data;
      if (!alive) return;
      if (r.status !== 200 || typeof data !== 'string' || data.length * 3 / 4 > FILE_LIMIT + 2) { setState('failed'); return; }
      const raw = atob(data), out = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
      bytes = out.buffer; hand();
    }).catch(() => { if (alive) setState('failed'); });
    return () => { alive = false; clearTimeout(timer); window.removeEventListener('message', receive); };
  }, []);
  useEffect(() => { if (state === 'ready' && body) post({ operation: 'body', body }); }, [body]);
  const clip = firstClip(clips, play ?? []);
  useEffect(() => { if (state === 'ready' && clip) post({ operation: 'play', clip }); }, [state, clip]);
  useEffect(() => { if (state === 'ready') post({ operation: 'frame', framing: FRAMING[view] }); }, [state, view]);
  const words = state === 'loading' ? tr('avatar.genvrIsDrawing') : state === 'failed' ? tr('avatar.genvrCannotDraw') : tr('avatar.genvrDraws3dAvatarsGet');
  return <span className={`genvr-avatar${className ? ` ${className}` : ''}`} style={{ inlineSize: size, blockSize: size }} data-state={state} data-file={file ? true : undefined}>
    <iframe ref={frame} title={tr('avatar.n3dAvatar', { name: String(name) })} className="genvr-avatar-frame" src={`/genvr/avatar.html#${channel.current}`} sandbox="allow-scripts allow-same-origin" tabIndex={-1} />
    {state !== 'ready' && <span className="genvr-avatar-wait" role="status">{picture ? <img className="genvr-avatar-still" src={picture} alt="" draggable={false} /> : <UiIcon name="cube" size={Math.max(20, Math.round(size / 6))} />}<small>{words}</small></span>}
  </span>;
}
