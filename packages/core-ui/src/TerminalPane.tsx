import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { TerminalController, TerminalPrefsController, TerminalTabs } from './terminal';
import { MAX_TERMINAL_TABS } from './terminal';
import { TERMINAL_CURSORS, TERMINAL_FONTS, TERMINAL_THEMES } from './terminal-contract.js';
import type { TerminalPrefs } from './terminal-contract.js';
import { FONTS, PALETTES } from './terminal-themes';
import { UiIcon } from './ui-icons';
import { PHONE_KEYS, isPhoneShell, pastedLines, withCtrl } from './phone-terminal-keys';
import { tr, trn } from './i18n';

type Xterm = import('@xterm/xterm').Terminal;
/** What the phone's key row needs from the shown terminal. */
type ScreenApi = { send: (d: string) => void; paste: (text: string) => void; focus: () => void; blur: () => void };
const shortPath = (p: string) => { const home = p.match(/^\/Users\/[^/]+/)?.[0]; return home ? `~${p.slice(home.length)}` : p; };
const xtermOptions = (p: TerminalPrefs) => ({
  theme: PALETTES[p.theme], fontFamily: FONTS[p.fontFamily].stack, fontSize: p.fontSize, lineHeight: p.lineHeight, letterSpacing: p.letterSpacing,
  cursorStyle: p.cursorStyle, cursorBlink: p.cursorBlink, scrollback: p.scrollback,
});

/**
 * The terminal pane: tabs of real shells in the project folder, a toolbar
 * (new tab, clear, settings, maximize) and a status line. The look is the
 * owner's saved terminal settings, applied live.
 */
export function TerminalPane({ tabs, prefs, projectId, maximized, onToggleMax, onClose, canAddTabs = true, maxShortcut }: { tabs: TerminalTabs; prefs: TerminalPrefsController; projectId: string | null; maximized: boolean; onToggleMax: () => void; onClose?: () => void; canAddTabs?: boolean; maxShortcut?: string }) {
  const t = useSyncExternalStore(tabs.subscribe, tabs.getSnapshot, tabs.getSnapshot);
  const p = useSyncExternalStore(prefs.subscribe, prefs.getSnapshot, prefs.getSnapshot);
  const [settings, setSettings] = useState(false);
  const [size, setSize] = useState<Record<string, string>>({});
  const project = useRef<string | null | undefined>(undefined);
  useEffect(() => { void prefs.load(); }, [prefs]);
  // Opening the pane, or a different project, starts one shell in its folder. Closing the
  // last tab closes the pane instead of starting a new shell.
  useEffect(() => {
    if (project.current !== undefined && project.current !== projectId) tabs.closeAll();
    project.current = projectId;
    if (!tabs.getSnapshot().tabs.length) tabs.add();
  }, [tabs, projectId]);
  // CP15: the Agent commands tab appears once an agent has run a command.
  useEffect(() => { void tabs.syncAgentLog(); const timer = setInterval(() => void tabs.syncAgentLog(), 4000); return () => clearInterval(timer); }, [tabs]);
  const closeTab = (key: string) => { const last = tabs.getSnapshot().tabs.length === 1; tabs.close(key); if (last) onClose?.(); };
  const active = t.tabs.find(x => x.key === t.active) ?? null;
  const pal = PALETTES[p.theme];
  // Inside the Girru phone app (boards P24–P26): a slim header, keys above the phone's keyboard,
  // tap to show or hide the keyboard, and a check before pasting several lines.
  const phone = isPhoneShell();
  const screens = useRef<Record<string, ScreenApi>>({});
  const ctrl = useRef(false);
  const [ctrlOn, setCtrlOn] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [menu, setMenu] = useState(false);
  const [paste, setPaste] = useState<string | null>(null);
  const shown = () => (active ? screens.current[active.key] : undefined);
  const askPaste = (text: string) => { if (!text) return; if (pastedLines(text).length > 1) setPaste(text); else shown()?.paste(text); };
  const pasteFromPhone = async () => {
    try { askPaste(await navigator.clipboard.readText()); } catch { /* not allowed: the long-press Paste on the terminal still works */ }
  };
  const press = (send: string | undefined, id: string) => {
    if (id === 'ctrl') { ctrl.current = !ctrl.current; setCtrlOn(ctrl.current); return; }
    if (!send) return;
    shown()?.send(ctrl.current && send.length === 1 ? withCtrl(send) : send);
    if (ctrl.current) { ctrl.current = false; setCtrlOn(false); }
  };
  // Phone: the app answers "forbidden" when its Face ID check was cancelled; then the terminal page closes and the chat stays.
  useEffect(() => {
    if (!phone || !active) return;
    const check = () => { const st = active.terminal.getSnapshot(); if (st.phase === 'error' && st.code === 'forbidden') closeTab(active.key); };
    check(); return active.terminal.subscribe(check);
  }, [phone, active?.key]);
  if (phone) {
    const s0 = active ? active.terminal.getSnapshot() : null;
    return <div className="pane terminal-pane phone-terminal" aria-label={tr('terminal.terminal')} data-term-dark={pal.dark || undefined} data-keyboard={keyboard || undefined}
      style={{ ['--term-bg' as string]: pal.background, ['--term-fg' as string]: pal.foreground }}>
      <div className="phone-term-head">
        <button type="button" className="phone-term-icon" aria-label={tr('terminal.backToChat')} onClick={onClose}><UiIcon name="chevron-left" size={20}/></button>
        <span className="phone-term-title"><strong>{tr('terminal.terminal')}{t.tabs.length > 1 && active ? ` ${active.n}` : ''}</strong>
          <small><i className="term-dot" aria-hidden="true" data-phase={s0?.phase}/>{s0?.shell || 'shell'} {tr('terminal.onYourComputer')}</small></span>
        <button type="button" className="phone-term-icon" aria-label={tr('terminal.more')} aria-expanded={menu} onClick={() => setMenu(v => !v)}><UiIcon name="more" size={20}/></button>
        {menu && <div className="phone-term-menu" role="menu">
          {t.tabs.length > 1 && t.tabs.map(x => <button key={x.key} type="button" role="menuitemradio" aria-checked={x.key === t.active} onClick={() => { tabs.select(x.key); setMenu(false); }}>{trn('terminal.terminal2', { n: x.n })}</button>)}
          <button type="button" role="menuitem" disabled={!tabs.canAdd()} onClick={() => { tabs.add(); setMenu(false); }}>{tr('terminal.newTerminal')}</button>
          <button type="button" role="menuitem" disabled={!active} onClick={() => { active?.terminal.clear(); setMenu(false); }}>{tr('terminal.clearTheScreen')}</button>
          <button type="button" role="menuitem" onClick={() => { setSettings(true); setMenu(false); }}>{tr('terminal.terminalSettings')}</button>
          <button type="button" role="menuitem" disabled={!active} onClick={() => { if (active) closeTab(active.key); setMenu(false); }}>{tr('terminal.closeThisTerminal')}</button>
        </div>}
      </div>
      {settings && <TerminalSettings prefs={prefs} p={p} onClose={() => setSettings(false)}/>}
      <div className="term-body">
        {t.tabs.map(x => <TerminalScreen key={x.key} terminal={x.terminal} p={p} projectId={projectId} visible={x.key === t.active} onSize={s => setSize(v => ({ ...v, [x.key]: s }))}
          phone={{ register: api => { if (api) screens.current[x.key] = api; else delete screens.current[x.key]; }, ctrl, ctrlUsed: () => setCtrlOn(false), keyboard: setKeyboard, paste: askPaste }}/>)}
      </div>
      {keyboard ? <div className="phone-term-keys" role="toolbar" aria-label={tr('terminal.terminalKeys')}>
        <button type="button" className="phone-key paste" aria-label={tr('terminal.paste')} onPointerDown={e => e.preventDefault()} onClick={() => void pasteFromPhone()}><UiIcon name="clipboard" size={14}/>{tr('terminal.paste')}</button>
        {PHONE_KEYS.map(k => <button key={k.id} type="button" className={`phone-key${k.mono ? ' mono' : ''}${k.strong ? ' strong' : ''}`} aria-label={k.aria}
          aria-pressed={k.id === 'ctrl' ? ctrlOn : undefined} onPointerDown={e => e.preventDefault()} onClick={() => press(k.send, k.id)}>{k.label}</button>)}
        <button type="button" className="phone-key hide" aria-label={tr('terminal.hideTheKeyboard')} onPointerDown={e => e.preventDefault()} onClick={() => shown()?.blur()}><UiIcon name="chevron-down" size={18}/></button>
      </div> : <p className="phone-term-hint">{tr('terminal.tapTheTerminalToType')}</p>}
      {paste !== null && <div className="phone-term-sheet-back" onClick={() => setPaste(null)}>
        <section className="phone-term-sheet" role="dialog" aria-modal="true" aria-labelledby="phone-paste-title" onClick={e => e.stopPropagation()}>
          <h2 id="phone-paste-title">{trn('terminal.pasteLines', { length: pastedLines(paste).length })}</h2>
          <p>{tr('terminal.eachLineRunsAsIts')}</p>
          <pre>{paste}</pre>
          <div className="phone-term-sheet-actions">
            <button type="button" onClick={() => setPaste(null)}>{tr('terminal.cancel')}</button>
            <button type="button" className="primary" onClick={() => { const text = paste; setPaste(null); shown()?.paste(text); shown()?.focus(); }}>{tr('terminal.paste')}</button>
          </div>
          <small>{tr('terminal.oneLinePastesAtOnce')}</small>
        </section>
      </div>}
    </div>;
  }
  return <div className="pane terminal-pane" aria-label={tr('terminal.terminal')} data-term-dark={pal.dark || undefined}
    style={{ ['--term-bg' as string]: pal.background, ['--term-fg' as string]: pal.foreground }}>
    <div className="term-bar">
      <div className="term-tabs" role="tablist" aria-label={tr('terminal.terminals')}>
        {t.tabs.map(x => <TabButton key={x.key} n={x.n} terminal={x.terminal} active={x.key === t.active} onSelect={() => tabs.select(x.key)} onClose={() => closeTab(x.key)}/>)}
        {canAddTabs && <button type="button" className="term-tool" aria-label={tr('terminal.newTerminal')} title={!tabs.canAdd() ? tr('terminal.upToTerminals', { MAX_TERMINAL_TABS: String(MAX_TERMINAL_TABS) }) : tr('terminal.newTerminal2')}
          disabled={!tabs.canAdd()} onClick={() => tabs.add()}><UiIcon name="plus" size={12}/></button>}
      </div>
      <div className="term-actions">
        <button type="button" className="term-tool" aria-label={tr('terminal.stop')} title={tr('terminal.stopWhatRunsHereC')} disabled={!active} onClick={() => active?.terminal.write('\x03')}><UiIcon name="stop" size={12}/></button>
        <button type="button" className="term-tool" aria-label={tr('terminal.clear')} title={tr('terminal.clearTheScreen')} disabled={!active} onClick={() => active?.terminal.clear()}><UiIcon name="eraser" size={12}/></button>
        <button type="button" className="term-tool" aria-label={tr('terminal.terminalSettings')} aria-expanded={settings} title={tr('terminal.themeFontAndCursor')} onClick={() => setSettings(v => !v)}><UiIcon name="gear" size={12}/></button>
        <button type="button" className="term-tool" aria-label={maximized ? tr('terminal.restore') : tr('terminal.maximize')} title={maxShortcut ? tr(maximized ? 'terminal.restoreShortcut' : 'terminal.maximizeShortcut', { shortcut: maxShortcut }) : maximized ? tr('terminal.restore') : tr('terminal.maximize')} aria-pressed={maximized} onClick={onToggleMax}><UiIcon name={maximized ? 'shrink' : 'expand'} size={12}/></button>
        {onClose && <button type="button" className="term-tool" aria-label={tr('terminal.hideTerminal')} title={tr('terminal.hideTerminalShellsKeepRunning')} onClick={onClose}><UiIcon name="close" size={11}/></button>}
      </div>
    </div>
    {settings && <TerminalSettings prefs={prefs} p={p} onClose={() => setSettings(false)}/>}
    <div className="term-body">
      {t.tabs.map(x => <TerminalScreen key={x.key} terminal={x.terminal} p={p} projectId={projectId} visible={x.key === t.active} onSize={s => setSize(v => ({ ...v, [x.key]: s }))}/>)}
    </div>
    {active && <TermStatus terminal={active.terminal} size={size[active.key]} theme={pal.label}/>}
  </div>;
}

/** A command tab is named after its command: the first line, kept short. */
export const commandLabel = (command: string) => { const first = command.split('\n')[0].trim(); const more = command.includes('\n') ? ' …' : ''; return (first.length > 32 ? `${first.slice(0, 31)}…` : first) + more; };

function TabButton({ n, terminal, active, onSelect, onClose }: { n: number; terminal: TerminalController; active: boolean; onSelect: () => void; onClose: () => void }) {
  const s = useSyncExternalStore(terminal.subscribe, terminal.getSnapshot, terminal.getSnapshot);
  const folder = s.cwd ? s.cwd.split('/').filter(Boolean).at(-1) : '';
  return <span className="term-tab" role="tab" aria-selected={active} data-phase={s.phase}>
    <button type="button" className="term-tab-open" onClick={onSelect} title={s.cwd ? shortPath(s.cwd) : undefined}>
      <i className="term-dot" aria-hidden="true"/>{s.readOnly ? <span title={tr('terminal.whatAgentsRanWithIts')}>{tr('terminal.agentCommands')}</span> : s.command ? <span className="term-tab-command" dir="ltr">{commandLabel(s.command)}</span> : <>{s.shell || 'shell'}{n > 1 ? ` ${n}` : ''} {tr('terminal.you')}</>}{folder ? <span className="term-tab-dir"> · {folder}</span> : null}
    </button>
    <button type="button" className="term-tab-close" aria-label={tr('terminal.closeTerminal', { n: String(n) })} onClick={onClose}><UiIcon name="close" size={9}/></button>
  </span>;
}

function TermStatus({ terminal, size, theme }: { terminal: TerminalController; size?: string; theme: string }) {
  const s = useSyncExternalStore(terminal.subscribe, terminal.getSnapshot, terminal.getSnapshot);
  return <div className="term-status" dir="ltr">
    <span className="term-status-item" title={s.cwd}><UiIcon name="folder" size={10}/>{s.cwd ? shortPath(s.cwd) : '…'}</span>
    <span className="term-status-item">{s.phase === 'open' ? 'running' : s.phase === 'starting' ? 'starting' : s.phase}</span>
    <span className="term-status-spacer"/>
    {size && <span className="term-status-item">{size}</span>}
    <span className="term-status-item">{theme}</span>
  </div>;
}

/** One shell's screen. Stays mounted while hidden so its scrollback is kept. */
type PhoneHooks = { register: (api: ScreenApi | null) => void; ctrl: { current: boolean }; ctrlUsed: () => void; keyboard: (shown: boolean) => void; paste: (text: string) => void };
export function TerminalScreen({ terminal, p, projectId, visible, onSize, phone, passive = false }: { terminal: TerminalController; p: TerminalPrefs; projectId: string | null; visible: boolean; onSize: (s: string) => void; phone?: PhoneHooks; passive?: boolean }) {
  const phoneRef = useRef(phone); phoneRef.current = phone;
  const tapStartedFocused = useRef(false);
  const s = useSyncExternalStore(terminal.subscribe, terminal.getSnapshot, terminal.getSnapshot);
  const host = useRef<HTMLDivElement>(null);
  const term = useRef<Xterm | null>(null);
  const fitRef = useRef<(() => void) | null>(null);
  const size = useRef({ cols: 80, rows: 24 });
  const prefsRef = useRef(p); prefsRef.current = p;

  useEffect(() => { if (s.phase === 'idle' && !s.command) void terminal.open(projectId, size.current); }, [terminal, projectId, s.phase]);
  useEffect(() => {
    const el = host.current; if (!el) return;
    let stop = () => {}; let cancelled = false;
    void (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit'), import('@xterm/xterm/css/xterm.css')]);
      if (cancelled) return;
      const x = new Terminal({ ...xtermOptions(prefsRef.current), allowProposedApi: false, disableStdin: passive, ...(passive ? { cursorInactiveStyle: 'none' as const } : {}), macOptionIsMeta: true, rightClickSelectsWord: true, drawBoldTextInBrightColors: true });
      const fit = new FitAddon(); x.loadAddon(fit);
      x.open(el); term.current = x;
      const refit = () => { if (!el.offsetParent) return; try { fit.fit(); size.current = { cols: x.cols, rows: x.rows }; if (!passive) terminal.resize(x.cols, x.rows); onSize(`${x.cols}×${x.rows}`); } catch { /* hidden */ } };
      fitRef.current = refit; refit();
      const offOut = terminal.onOutput(d => x.write(d));
      const offClear = terminal.onClear(() => x.clear());
      const input = x.onData(d => {
        if (passive) return;
        const ph = phoneRef.current;
        // The phone's Ctrl key: the next letter typed goes with Control.
        if (ph?.ctrl.current) { ph.ctrl.current = false; ph.ctrlUsed(); terminal.write(withCtrl(d)); return; }
        terminal.write(d);
      });
      let offPhone = () => {};
      const ta = x.textarea;
      if (phoneRef.current && ta) {
        // Commands are not words: no autocorrect, no capital first letter.
        for (const [k, v] of [['autocorrect', 'off'], ['autocapitalize', 'off'], ['autocomplete', 'off'], ['spellcheck', 'false'], ['enterkeyhint', 'send']]) ta.setAttribute(k, v);
        const shownKb = () => phoneRef.current?.keyboard(true), hiddenKb = () => phoneRef.current?.keyboard(false);
        // The phone's own Paste (long press) goes through the same check as the Paste key.
        const onPaste = (e: ClipboardEvent) => { const text = e.clipboardData?.getData('text/plain') ?? ''; e.preventDefault(); e.stopImmediatePropagation(); phoneRef.current?.paste(text); };
        ta.addEventListener('focus', shownKb); ta.addEventListener('blur', hiddenKb); ta.addEventListener('paste', onPaste, true);
        phoneRef.current.register({ send: d => terminal.write(d), paste: text => x.paste(text), focus: () => x.focus(), blur: () => x.blur() });
        offPhone = () => { ta.removeEventListener('focus', shownKb); ta.removeEventListener('blur', hiddenKb); ta.removeEventListener('paste', onPaste, true); phoneRef.current?.register(null); };
      }
      const sel = x.onSelectionChange(() => { const text = x.getSelection(); if (prefsRef.current.copyOnSelect && text) void navigator.clipboard?.writeText(text).catch(() => {}); });
      const ro = new ResizeObserver(refit); ro.observe(el);
      // On the phone the keyboard stays hidden until the owner taps the terminal.
      if (el.offsetParent && !phoneRef.current && !passive) x.focus();
      stop = () => { offPhone(); ro.disconnect(); input.dispose(); sel.dispose(); offOut(); offClear(); x.dispose(); term.current = null; fitRef.current = null; };
    })();
    return () => { cancelled = true; stop(); };
  }, [terminal]);
  // Settings apply live; the grid is measured again after a font change.
  useEffect(() => { const x = term.current; if (!x) return; Object.assign(x.options, xtermOptions(p)); fitRef.current?.(); }, [p]);
  useEffect(() => { if (visible) { fitRef.current?.(); if (!phoneRef.current && !passive) term.current?.focus(); } }, [visible]);

  // On the phone a tap shows the keyboard, and a tap while it shows hides it.
  return <div className="term-screen-wrap" hidden={!visible}
    onPointerDown={phone ? () => { tapStartedFocused.current = !!term.current?.textarea && document.activeElement === term.current.textarea; } : undefined}
    onClick={phone ? () => { if (tapStartedFocused.current && !term.current?.hasSelection()) term.current?.blur(); else term.current?.focus(); } : undefined}>
    {(s.phase === 'off' || s.phase === 'error' || (s.phase === 'exited' && !passive)) && <p className={s.phase === 'exited' ? 'term-note' : 'term-note error'} role="status">
      {s.phase === 'exited' ? s.command ? tr('terminal.theCommandHasFinished') : tr('terminal.theShellHasExited') : s.message} {s.phase !== 'off' && !s.command && <button type="button" className="link-button" onClick={() => void terminal.close()}>{tr('terminal.startAgain')}</button>}</p>}
    <div className="terminal-screen" ref={host} dir="ltr"/>
  </div>;
}

/** Theme, font, cursor and buffer settings, saved for this owner. */
function TerminalSettings({ prefs, p, onClose }: { prefs: TerminalPrefsController; p: TerminalPrefs; onClose: () => void }) {
  const set = (c: Partial<TerminalPrefs>) => prefs.update(c);
  return <section className="term-settings" aria-label={tr('terminal.terminalSettings')} onKeyDown={e => { if (e.key === 'Escape') onClose(); }}>
    <div className="term-settings-head"><strong>{tr('terminal.terminal')}</strong><button type="button" className="term-tool" aria-label={tr('terminal.closeSettings')} onClick={onClose}><UiIcon name="close" size={10}/></button></div>
    <fieldset className="term-themes"><legend>{tr('terminal.theme')}</legend>
      {TERMINAL_THEMES.map(id => { const pal = PALETTES[id]; return <button key={id} type="button" className="term-theme" aria-pressed={p.theme === id} onClick={() => set({ theme: id })} title={pal.label}
        style={{ background: pal.background, color: pal.foreground, borderColor: p.theme === id ? pal.cursor : undefined }}>
        <span className="term-theme-name">{pal.label}</span>
        <span className="term-theme-dots" aria-hidden="true">{[pal.red, pal.green, pal.yellow, pal.blue, pal.magenta, pal.cyan].map(c => <i key={c} style={{ background: c }}/>)}</span>
      </button>; })}
    </fieldset>
    <div className="term-grid">
      <label>{tr('terminal.font')}<select value={p.fontFamily} onChange={e => set({ fontFamily: e.target.value as TerminalPrefs['fontFamily'] })}>
        {TERMINAL_FONTS.map(f => <option key={f} value={f}>{FONTS[f].label}</option>)}</select></label>
      <label>{tr('terminal.size')}<span className="term-stepper">
        <button type="button" aria-label={tr('terminal.smallerText')} onClick={() => set({ fontSize: Math.max(9, p.fontSize - 1) })}>−</button>
        <output>{p.fontSize}px</output>
        <button type="button" aria-label={tr('terminal.largerText')} onClick={() => set({ fontSize: Math.min(24, p.fontSize + 1) })}>+</button></span></label>
      <label>{tr('terminal.lineHeight')}<input type="range" min={1} max={1.8} step={0.05} value={p.lineHeight} onChange={e => set({ lineHeight: Number(e.target.value) })}/><output>{p.lineHeight.toFixed(2)}</output></label>
      <label>{tr('terminal.letterSpacing')}<input type="range" min={0} max={3} step={0.5} value={p.letterSpacing} onChange={e => set({ letterSpacing: Number(e.target.value) })}/><output>{p.letterSpacing}</output></label>
      <label>{tr('terminal.cursor')}<span className="seg small" role="radiogroup" aria-label={tr('terminal.cursorStyle')}>{TERMINAL_CURSORS.map(c =>
        <button key={c} type="button" role="radio" aria-checked={p.cursorStyle === c} onClick={() => set({ cursorStyle: c })}>{c === 'block' ? '█' : c === 'bar' ? '▏' : '▁'} {c}</button>)}</span></label>
      <label className="term-check"><input type="checkbox" checked={p.cursorBlink} onChange={e => set({ cursorBlink: e.target.checked })}/>{tr('terminal.blinkingCursor')}</label>
      <label>{tr('terminal.history')}<select value={p.scrollback} onChange={e => set({ scrollback: Number(e.target.value) })}>
        {[1000, 5000, 10000, 25000, 50000].map(n => <option key={n} value={n}>{n.toLocaleString('en')} lines</option>)}</select></label>
      <label className="term-check"><input type="checkbox" checked={p.copyOnSelect} onChange={e => set({ copyOnSelect: e.target.checked })}/>{tr('terminal.copyOnSelect')}</label>
    </div>
    <div className="term-settings-foot"><button type="button" className="link-button" onClick={() => prefs.reset()}>{tr('terminal.resetToDefaults')}</button><span className="muted">{tr('terminal.savedForYourAccount')}</span></div>
  </section>;
}
