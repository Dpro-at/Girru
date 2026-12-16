import { useEffect, useMemo } from 'react';

/**
 * Window sizes for the desktop program. At NARROW_WINDOW or less a side panel (the inspector on the
 * trailing side) is not a column any more: it starts closed, closes when the window shrinks, and opens
 * as a layer over the page (styles.css), so the page keeps its width.
 */
export const NARROW_WINDOW = '(max-width: 1100px)';
/** Under this width the shell's sidebar is a drawer over the page. */
export const DRAWER_WINDOW = '(max-width: 640px)';

function query(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_WINDOW) : null;
}

/** True when the window is narrow right now (for a panel's first state). */
export function isNarrowWindow(): boolean {
  return !!query()?.matches;
}

/** Calls onShrink each time the window becomes narrow. */
export function useOnNarrowWindow(onShrink: () => void): void {
  const q = useMemo(query, []);
  useEffect(() => {
    if (!q) return;
    const change = (e: MediaQueryListEvent) => { if (e.matches) onShrink(); };
    q.addEventListener('change', change);
    return () => q.removeEventListener('change', change);
  }, [q, onShrink]);
}
