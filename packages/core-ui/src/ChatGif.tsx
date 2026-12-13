// GIF-01 (Mohamed 2026-12-13): the GifCard display part in a chat. The picture comes through Girru's own server by
// its GIPHY id and is shown as data (the app loads nothing from outside links). When the computer asks for less
// motion the GIF waits for a press; if it cannot be loaded the reply simply shows the title.
import { useEffect, useState } from 'react';
import type { SessionClient } from './session';
import { tr } from './i18n';

type Load = { phase: 'loading' } | { phase: 'ready'; src: string } | { phase: 'failed' };
const lessMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function ChatGif({ client, id, title }: { client: SessionClient; id: string; title: string }) {
  const [load, setLoad] = useState<Load>({ phase: 'loading' });
  const [play, setPlay] = useState(() => !lessMotion());
  useEffect(() => {
    let live = true; setLoad({ phase: 'loading' });
    client.request({ method: 'GET', path: `/api/gifs/${encodeURIComponent(id)}` } as never).then(r => {
      if (!live) return;
      const m = r.body as { mime?: string; base64?: string } | null;
      if (r.status !== 200 || !m?.base64 || m.mime !== 'image/gif') { setLoad({ phase: 'failed' }); return; }
      setLoad({ phase: 'ready', src: `data:image/gif;base64,${m.base64}` });
    }, () => { if (live) setLoad({ phase: 'failed' }); });
    return () => { live = false; };
  }, [client, id]);
  if (load.phase === 'loading') return <span className="spec-gif-none" role="status">{tr('chat.gifLoading')}</span>;
  if (load.phase === 'failed') return <span className="spec-gif-none">{title}</span>;
  if (!play) return <button type="button" className="spec-gif-still" title={tr('chat.gifPlay')} aria-label={`${tr('chat.gifPlay')}: ${title}`} onClick={() => setPlay(true)}>
    <span className="spec-gif-none">{title}</span>
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l10-6.5z"/></svg>
  </button>;
  return <img src={load.src} alt={title} loading="lazy" decoding="async"/>;
}
