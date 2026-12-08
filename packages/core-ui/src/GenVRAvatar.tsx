// AV17 (AVATAR-ONE-01, D2): GenVR draws 3D avatars. One GenVR body (robot, warrior, Ready Player Me…) in a
// square, through the same local GenVR avatar frame the meetings use. The parent sends only the body's name
// and display choices, never files. Without GenVR (not installed) the square shows the cube and the words.
import { useEffect, useRef, useState } from 'react';
import { UiIcon } from './ui-icons';
import { tr } from './i18n';

type State = 'loading' | 'ready' | 'unavailable';

export function GenVRAvatar({ body, name, size, className }: { body: string; name: string; size: number; className?: string }) {
  const frame = useRef<HTMLIFrameElement>(null), channel = useRef(typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random()).slice(2));
  const [state, setState] = useState<State>('loading');
  const latest = useRef({ body, name }); latest.current = { body, name };
  const post = (value: Record<string, unknown>) => frame.current?.contentWindow?.postMessage({ type: 'dpro-avatar', channel: channel.current, ...value }, window.location.origin);
  useEffect(() => {
    const timer = setTimeout(() => setState(s => s === 'loading' ? 'unavailable' : s), 15000);
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== window.location.origin || event.data?.type !== 'dpro-avatar' || event.data.channel !== channel.current) return;
      const op = event.data.operation;
      if (op === 'ready') post({ operation: 'start', layout: 'compact', framing: 'full', agentName: latest.current.name, voiceId: '', body: latest.current.body, bare: true });
      else if (op === 'mounted') setState('ready');
      else if (op === 'unavailable') setState('unavailable');
    };
    window.addEventListener('message', receive);
    return () => { clearTimeout(timer); window.removeEventListener('message', receive); };
  }, []);
  useEffect(() => { if (state === 'ready') post({ operation: 'body', body }); }, [body]);
  return <span className={`genvr-avatar${className ? ` ${className}` : ''}`} style={{ inlineSize: size, blockSize: size }} data-state={state}>
    <iframe ref={frame} title={tr('avatar.n3dAvatar', { name: String(name) })} className="genvr-avatar-frame" src={`/genvr/avatar.html#${channel.current}`} sandbox="allow-scripts allow-same-origin" tabIndex={-1} />
    {state !== 'ready' && <span className="genvr-avatar-wait" role="status"><UiIcon name="cube" size={Math.max(20, Math.round(size / 6))} /><small>{state === 'loading' ? tr('avatar.genvrIsDrawing') : tr('avatar.genvrDraws3dAvatarsGet')}</small></span>}
  </span>;
}
