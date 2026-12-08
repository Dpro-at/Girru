import { tr } from './i18n';
/**
 * The phone's terminal keys (phone boards P24–P26): what each key above the
 * phone's keyboard sends to the shell, and the rules the page keeps inside the
 * Girru phone app (window.girruShell). Pure, so it runs in node tests.
 */

/** True inside the Girru phone app, which sets window.girruShell before the page loads. */
export function isPhoneShell(w: unknown = typeof window === 'undefined' ? undefined : window): boolean {
  const shell = (w as { girruShell?: unknown } | undefined)?.girruShell;
  return !!shell && typeof shell === 'object';
}

/**
 * Asks the Girru phone app to open its own Settings (phone board P33): the iPhone app
 * takes { type: 'settings.open' }, the Android app { method: 'settings.open', id, args: {} }.
 * False outside the app.
 */
export function openPhoneSettings(w: unknown = typeof window === 'undefined' ? undefined : window): boolean {
  if (!isPhoneShell(w)) return false;
  const ios = (w as { webkit?: { messageHandlers?: { girru?: { postMessage?: (m: unknown) => unknown } } } }).webkit?.messageHandlers?.girru;
  if (typeof ios?.postMessage === 'function') { void Promise.resolve(ios.postMessage({ type: 'settings.open' })).catch(() => undefined); return true; }
  const android = (w as { girruNative?: { postMessage?: (m: string) => void } }).girruNative;
  if (typeof android?.postMessage === 'function') { android.postMessage(JSON.stringify({ method: 'settings.open', id: 'settings-open', args: {} })); return true; }
  return false;
}

export interface PhoneKey { id: string; label: string; aria: string; send?: string; mono?: boolean; strong?: boolean }

/** In board order: the most used first, then arrows, then symbols the phone keyboard hides. */
export const PHONE_KEYS: readonly PhoneKey[] = Object.freeze([
  { id: 'ctrl-c', label: '^C', get aria() { return tr('phone-settings.keyStop'); }, send: '\x03', mono: true, strong: true },
  { id: 'ctrl-d', label: '^D', get aria() { return tr('phone-settings.keyExit'); }, send: '\x04', mono: true, strong: true },
  { id: 'esc', get label() { return tr('phone-settings.esc'); }, get aria() { return tr('phone-settings.keyEscape'); }, send: '\x1b' },
  { id: 'tab', get label() { return tr('phone-settings.tab'); }, get aria() { return tr('phone-settings.keyTab'); }, send: '\t' },
  { id: 'ctrl', get label() { return tr('phone-settings.ctrl'); }, get aria() { return tr('phone-settings.keyControl'); } },
  { id: 'up', label: '↑', get aria() { return tr('phone-settings.keyUp'); }, send: '\x1b[A' },
  { id: 'down', label: '↓', get aria() { return tr('phone-settings.keyDown'); }, send: '\x1b[B' },
  { id: 'left', label: '←', get aria() { return tr('phone-settings.keyLeft'); }, send: '\x1b[D' },
  { id: 'right', label: '→', get aria() { return tr('phone-settings.keyRight'); }, send: '\x1b[C' },
  { id: 'pipe', label: '|', get aria() { return tr('phone-settings.keyPipe'); }, send: '|', mono: true },
  { id: 'tilde', label: '~', get aria() { return tr('phone-settings.keyTilde'); }, send: '~', mono: true },
  { id: 'slash', label: '/', get aria() { return tr('phone-settings.keySlash'); }, send: '/', mono: true },
  { id: 'dash', label: '-', get aria() { return tr('phone-settings.keyDash'); }, send: '-', mono: true },
].map(k => Object.freeze(k)));

/** With the Ctrl key held: a letter or one of @[\]^_ becomes its control code; anything else goes as it is. */
export function withCtrl(data: string): string {
  if (data.length !== 1) return data;
  const c = data.toUpperCase().charCodeAt(0);
  if (c >= 0x40 && c <= 0x5f) return String.fromCharCode(c - 0x40);
  if (data === ' ') return '\x00';
  if (data === '?') return '\x7f';
  return data;
}

/** Lines in pasted text: more than one asks first (each line runs as its own command). */
export function pastedLines(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
}
