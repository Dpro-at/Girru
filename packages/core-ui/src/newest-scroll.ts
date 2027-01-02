import { useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { ConversationPreview } from './local-import';

/** A scrolling box that opens a conversation at its newest message; older ones added above leave the reader where they were. */
export function useNewestScroll<T extends HTMLElement>(preview: ConversationPreview | undefined): RefObject<T | null> {
  const box = useRef<T>(null), shown = useRef<{ id?: string; height: number }>({ height: 0 });
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    if (preview) { if (preview.id !== shown.current.id) el.scrollTop = el.scrollHeight; else el.scrollTop += el.scrollHeight - shown.current.height; }
    shown.current = { id: preview?.id, height: el.scrollHeight };
  }, [preview]);
  return box;
}
