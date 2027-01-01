// Small desktop building blocks: right-click menus, popovers, sheets, a quiet
// notice with Undo, icon buttons with tooltips, project tiles and avatars.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode, MouseEvent as ReactMouseEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { UiIcon } from './ui-icons';
import type { UiIconName } from './ui-icons';
import { initial, tileColour } from './memory-desktop';
import { AgentFace } from './AgentFace';
import { tr } from './i18n';

export type MenuItem = { label: string; run: () => void; icon?: UiIconName; shortcut?: string; danger?: boolean; disabled?: boolean; checked?: boolean; /** A quiet second line (where a moved section lives now). */ hint?: string; /** A picture in place of the icon. */ picture?: ReactNode; /** Quiet words at the end of the row. */ note?: string; /** Opens a second menu beside this one. */ more?: { title?: string; items: MenuItem[] } } | 'sep';
export type MenuAt = { x: number; y: number; items: MenuItem[]; title?: string; invoker?: HTMLElement } | null;

/** Opens a menu at the pointer (right-click) or under a button (⋯). */
export function useMenu() {
  const [menu, setMenu] = useState<MenuAt>(null);
  const at = (e: ReactMouseEvent | ReactKeyboardEvent, items: MenuItem[], more: { title?: string; /** Lined up with the start of its button. */ start?: boolean } = {}) => {
    e.preventDefault(); e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const anchored = e.type === 'click' || e.type === 'keydown';
    const startX = document.documentElement.dir === 'rtl' ? Math.max(0, r.right - 260) : r.left > window.innerWidth - 268 ? r.right - 260 : r.left;
    setMenu({ title: more.title, x: anchored ? (more.start ? startX : r.right) : (e as ReactMouseEvent).clientX, y: anchored ? r.bottom + 4 : (e as ReactMouseEvent).clientY, items, invoker: e.currentTarget as HTMLElement });
  };
  return { menu, at, close: () => setMenu(null) };
}

export function ContextMenu({ menu, onClose }: { menu: MenuAt; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState<{ i: number; left: number; top: number } | null>(null);
  useEffect(() => setSide(null), [menu]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); if (menu.invoker?.isConnected) menu.invoker.focus(); } };
    window.addEventListener('mousedown', close, true); window.addEventListener('keydown', key, true); window.addEventListener('blur', onClose);
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    return () => { window.removeEventListener('mousedown', close, true); window.removeEventListener('keydown', key, true); window.removeEventListener('blur', onClose); };
  }, [menu, onClose]);
  if (!menu) return null;
  const width = 260, tall = (items: MenuItem[], title?: string) => (title ? 26 : 0) + items.reduce((n, m) => n + (m !== 'sep' && m.picture ? 34 : 28), 0);
  const left = typeof window === 'undefined' ? menu.x : Math.max(8, Math.min(menu.x - (menu.x > window.innerWidth - width ? width : 0), window.innerWidth - width - 8));
  const top = typeof window === 'undefined' ? menu.y : Math.min(menu.y, window.innerHeight - 24 - tall(menu.items, menu.title));
  function move(e: React.KeyboardEvent) {
    const inside = (e.target as HTMLElement).closest('.dk-menu'), rtl = document.documentElement.dir === 'rtl';
    if (side && inside !== ref.current && e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) { e.preventDefault(); ref.current?.querySelector<HTMLButtonElement>('button[aria-expanded=true]')?.focus(); setSide(null); return; }
    if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') && (e.target as HTMLElement).getAttribute('aria-haspopup')) { e.preventDefault(); (e.target as HTMLElement).click(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...(inside?.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
  }
  // Drawn in the app shell, so a blurred or transformed bar (the chat's top bar) cannot shift or clip it.
  const host = typeof document === 'undefined' ? null : menu.invoker?.closest<HTMLElement>('.app-shell') ?? null;
  const beside = (el: HTMLElement, i: number, more: { title?: string; items: MenuItem[] }) => {
    const r = el.getBoundingClientRect(), after = r.right + 8, before = r.left - width - 8, rtl = document.documentElement.dir === 'rtl';
    const fits = after + width <= window.innerWidth - 8;
    setSide({ i, left: rtl ? (before >= 8 ? before : after) : fits ? after : Math.max(8, before), top: Math.max(8, Math.min(r.top - 4, window.innerHeight - 24 - tall(more.items, more.title))) });
  };
  const rows = (items: MenuItem[], first: boolean) => items.map((m, i) => {
    if (m === 'sep') return <hr key={i}/>;
    const label = <span className="dk-menu-label" title={m.label.length > 32 ? m.label : undefined}>{m.label}</span>, atEnd = m.checked !== undefined && !!m.picture;
    return <button key={i} type="button" role={m.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={m.checked} aria-haspopup={m.more ? 'menu' : undefined} aria-expanded={m.more ? side?.i === i : undefined} disabled={m.disabled} data-danger={m.danger || undefined} data-picture={m.picture ? true : undefined}
      onMouseEnter={first ? e => { if (m.more) beside(e.currentTarget, i, m.more); else setSide(null); } : undefined}
      onClick={e => { if (m.more) { beside(e.currentTarget, i, m.more); setTimeout(() => ref.current?.querySelector<HTMLButtonElement>(':scope .dk-menu button')?.focus(), 0); return; } onClose(); m.run(); }}>
      {m.checked !== undefined && !atEnd && <span className="dk-menu-check">{m.checked && <UiIcon name="check" size={13}/>}</span>}{m.picture ?? (m.icon ? <UiIcon name={m.icon} size={14}/> : <span className="dk-menu-gap"/>)}{m.hint ? <span className="dk-menu-two">{label}<small className="dk-menu-hint">{m.hint}</small></span> : label}{m.note && <small className="dk-menu-hint">{m.note}</small>}{atEnd && m.checked && <UiIcon name="check" size={14}/>}{m.shortcut && <kbd>{m.shortcut}</kbd>}{m.more && <UiIcon name="chevron" size={13}/>}
    </button>;
  });
  const head = (title?: string) => title ? <p className="dk-menu-title">{title}</p> : null, open = side ? menu.items[side.i] : undefined, more = open && open !== 'sep' ? open.more : undefined;
  const list = <div ref={ref} className="dk-menu" role="menu" aria-label={menu.title} style={{ left, top, inlineSize: width }} onKeyDown={move}>
    {head(menu.title)}{rows(menu.items, true)}
    {side && more && <div className="dk-menu" role="menu" aria-label={more.title} style={{ left: side.left, top: side.top, inlineSize: width }}>{head(more.title)}{rows(more.items, false)}</div>}
  </div>;
  return host ? createPortal(list, host) : list;
}

/** An icon-only button with a tooltip and an accessible name (shortcut shown in the tooltip). */
export function IconButton({ icon, label, shortcut, onClick, pressed, disabled, badge, danger }: { icon: UiIconName; label: string; shortcut?: string; onClick: (e: ReactMouseEvent<HTMLButtonElement>) => void; pressed?: boolean; disabled?: boolean; badge?: number; danger?: boolean }) {
  const tip = shortcut ? `${label} (${shortcut})` : label;
  return <button type="button" className="dk-icon" aria-label={label} title={tip} aria-pressed={pressed} disabled={disabled} data-danger={danger || undefined} onClick={onClick}>
    <UiIcon name={icon} size={15}/>{badge ? <span className="dk-badge">{badge}</span> : null}
  </button>;
}

/** A small popover under its button; Esc or a click outside closes it. */
export function Popover({ open, onClose, label, children, wide }: { open: boolean; onClose: () => void; label: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { const t = e.target as HTMLElement; if (!ref.current?.contains(t) && !t.closest?.('[data-popover-anchor]')) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
    // pointerdown, not mousedown: a tap on a phone does not always send mousedown.
    window.addEventListener('pointerdown', close, true); window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', key, true); };
  }, [open, onClose]);
  if (!open) return null;
  return <div ref={ref} className="dk-popover" data-wide={wide || undefined} role="dialog" aria-label={label}>{children}</div>;
}

/** A sheet: a short task that blocks only this window (Esc = Cancel, Enter in a field = the main button). */
export function Sheet({ title, mark, onClose, children, actions, wide }: { title: string; /** A logo before the title. */ mark?: ReactNode; onClose: () => void; children: ReactNode; actions?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    // Esc closes a menu opened from this sheet first, the sheet after that.
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.dk-menu[role=menu]')) { e.preventDefault(); e.stopPropagation(); close.current(); } };
    window.addEventListener('keydown', key, true);
    const first = ref.current?.querySelector<HTMLElement>('[autofocus], textarea, input, select, button.primary');
    first?.focus();
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  // CHAT-LIVE-01 (LW6): drawn over the whole window (like menus), so a sheet opened from the narrow sidebar is never cut off.
  const host = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('.app-shell');
  const sheet = <div className="dk-sheet-scrim" data-window={host ? true : undefined} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div ref={ref} className="dk-sheet" data-wide={wide || undefined} role="dialog" aria-modal="true" aria-label={title}>
      <h3 className="dk-sheet-title" data-mark={mark ? true : undefined}>{mark}{title}</h3>
      <div className="dk-sheet-body">{children}</div>
      {actions && <div className="dk-sheet-actions">{actions}</div>}
    </div>
  </div>;
  return host ? createPortal(sheet, host) : sheet;
}

/** The quiet notice at the bottom of the window; fades after a few seconds. */
export function Notice({ toast, onUndo, onShow, onAgain, onDone }: { toast: { id: number; text: string; undo: boolean; show?: unknown; again?: unknown } | null; onUndo: () => void; onShow?: () => void; /** AV20: "Try again" (a random pick). */ onAgain?: () => void; onDone: (id: number) => void }) {
  useEffect(() => { if (!toast) return; const t = setTimeout(() => onDone(toast.id), toast.undo ? 8000 : 4000); return () => clearTimeout(t); }, [toast?.id]);
  if (!toast) return null;
  return <div className="dk-notice" role="status"><span dir="auto">{toast.text}</span>
    {toast.again !== undefined && onAgain && <button type="button" className="link-button" onClick={onAgain}>{tr('shell.tryAgain')}</button>}
    {toast.undo && <button type="button" className="link-button" onClick={onUndo}>{tr('shell.undo')}</button>}
    {toast.show !== undefined && onShow && <button type="button" className="link-button" onClick={onShow}>{tr('shell.show')}</button>}
  </div>;
}

/** A project's coloured tile (its first letter on its colour). */
export function Tile({ name, colour, size = 16 }: { name: string; colour?: string; size?: number }) {
  return <span className="dk-tile" aria-hidden="true" style={{ background: colour ?? tileColour(name), inlineSize: size, blockSize: size, fontSize: Math.round(size * .62) }}>{initial(name)}</span>;
}
/** A person's or agent's round avatar (AV18): an agent shows its real face, a person or an agent without an avatar the coloured letter. */
export function Avatar({ name, size = 24, agentId, person, live, active }: { name: string; size?: number; agentId?: string | null; person?: boolean; live?: boolean; active?: boolean }) {
  return <AgentFace name={name} size={size} agentId={agentId} person={person} live={live} active={active}/>;
}
export function Avatars({ names, max = 3 }: { names: readonly string[]; max?: number }) {
  return <span className="dk-avatars" aria-label={names.join(', ')}>{names.slice(0, max).map(n => <Avatar key={n} name={n}/>)}{names.length > max && <span className="dk-more">+{names.length - max}</span>}</span>;
}
/** A colour value with its swatch. */
export function Swatch({ value, label }: { value: string; label?: string }) {
  return <span className="dk-swatch-wrap"><span className="dk-swatch" style={{ background: value }} aria-hidden="true"/>{label ?? value}</span>;
}
/** Text with every colour code drawn as a swatch ("teal #003f4d" → teal ■ #003f4d). */
export function WithSwatches({ text }: { text: string }) {
  const parts = text.split(/(#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b)/g);
  return <>{parts.map((p, i) => i % 2 ? <span key={i} className="dk-inline-swatch"><span className="dk-swatch" style={{ background: p }} aria-hidden="true"/>{p}</span> : p)}</>;
}
