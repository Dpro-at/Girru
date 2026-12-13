// CHAT-TIDY-01 (Mohamed 2026-12-13): the JSON render's AudioPlayer part in a chat. It plays a file from the chat's own
// folder only (read through the owner's folder pane, sent as data — no outside links, which the app does not load),
// and never starts by itself: the owner presses play.
import { useEffect, useState } from 'react';
import { chatPanePath } from './conversation-contract.js';
import type { SessionClient } from './session';
import type { WireMedia } from './panes';
import { tr } from './i18n';

type Load = { phase: 'loading' } | { phase: 'ready'; src: string } | { phase: 'failed'; why: string };

export function ChatAudio({ client, chatId, file, title }: { client: SessionClient; chatId: string; file: string; title: string }) {
  const [load, setLoad] = useState<Load>({ phase: 'loading' });
  useEffect(() => {
    let live = true; setLoad({ phase: 'loading' });
    client.request({ method: 'GET', path: chatPanePath(chatId, 'media', file) } as never).then(r => {
      if (!live) return;
      const m = r.body as WireMedia | null;
      if (r.status !== 200 || !m) { setLoad({ phase: 'failed', why: tr('chat.audioNoFile') }); return; }
      if (m.reason || !m.base64 || !m.mime?.startsWith('audio/')) {
        setLoad({ phase: 'failed', why: m.reason === 'too_large' ? tr('chat.audioTooLarge') : m.reason === 'hidden' ? tr('chat.audioHidden') : tr('chat.audioCannotPlay') });
        return;
      }
      setLoad({ phase: 'ready', src: `data:${m.mime};base64,${m.base64}` });
    }, () => { if (live) setLoad({ phase: 'failed', why: tr('chat.audioNoConnection') }); });
    return () => { live = false; };
  }, [client, chatId, file]);
  if (load.phase === 'loading') return <small role="status">{tr('chat.audioLoading')}</small>;
  if (load.phase === 'failed') return <small role="status">{load.why}</small>;
  return <audio controls preload="metadata" src={load.src} aria-label={title}/>;
}
