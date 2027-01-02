import { AllCompanyModels, CompanyModelGroups } from './CompanyChat';
import { CompanyMark, companyModel } from './company-marks';
import { useCompaniesChanged } from './companies';
import type { SessionClient } from './session';
import { CODING_APPS, ProviderMark } from './providers';
import { isLocalProvider, modelProvider } from './provider-list.js';
import { DepartmentBadge } from './DepartmentBadge';
// CHAT-BUILD-01 stage 3 (CH3, CH5): the composer's controls and the project picker/sheet.
// Left of the box: + (files, long editor) and Mode — how the team works. Right: who answers,
// what it answers with (provider · model · thinking). Everything else is a key, a popover or a menu.
import { AgentFace } from './AgentFace';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import { chatPlace } from './chat-place';
import { createPortal } from 'react-dom';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import type { ConversationsController, ModelOption, ProjectOptions } from './conversations';
import { canThink } from './conversations';
import type { ChatMode, ChatThinking } from './conversation-contract.js';
import { ProjectFolderPicker } from './ProjectFolderPicker';
import { Sheet } from './desktop-ui';
import { UiIcon } from './ui-icons';
import type { UiIconName } from './ui-icons';
import { modelDisplayName } from './model-names';
import { initial } from './memory-desktop';
import { tr, trn } from './i18n';

export const MODES: readonly { id: ChatMode; name: string; note: string; icon: UiIconName; key: string }[] = [
  { id: 'auto', get name() { return tr('chat-composer-controls.modeAuto'); }, get note() { return tr('chat-composer-controls.everydayWorkRunsAnythingRisky'); }, icon: 'shield', key: '1' },
  { id: 'ask', get name() { return tr('chat-composer-controls.modeAskMe'); }, get note() { return tr('chat-composer-controls.anythingThatChangesSomethingAsks'); }, icon: 'lock', key: '2' },
  { id: 'accept_edits', get name() { return tr('chat-composer-controls.modeAcceptEdits'); }, get note() { return tr('chat-composer-controls.fileEditsInThisChat'); }, icon: 'pencil', key: '3' },
  { id: 'plan', get name() { return tr('chat-composer-controls.modePlanFirst'); }, get note() { return tr('chat-composer-controls.theTeamWritesAPlan'); }, icon: 'list', key: '4' },
];
export const THINKING: readonly { id: ChatThinking; name: string }[] = [{ id: 'quick', get name() { return tr('chat-composer-controls.thinkingQuick'); } }, { id: 'normal', get name() { return tr('chat-composer-controls.thinkingNormal'); } }, { id: 'deep', get name() { return tr('chat-composer-controls.thinkingDeep'); } }];
/** One [label, shortcut] row whose label is read in the chosen language each time it is used. */
const keyRow = (key: string, shortcut: string): [string, string] => Object.defineProperty(['', shortcut] as [string, string], 0, { get: () => tr(key), enumerable: true });
export const COMPOSER_KEYS: readonly [string, string][] = [keyRow('chat-composer-controls.keySend', 'Enter'), keyRow('chat-composer-controls.keyNewLine', '⇧ Enter'), keyRow('chat-composer-controls.keyStop', 'Esc'), keyRow('chat-composer-controls.keyEditLast', '↑'), keyRow('chat-composer-controls.keyNewChat', '⌘N'), keyRow('chat-composer-controls.keyNewChatInProject', '⌥⌘N'), keyRow('chat-composer-controls.keySearchChats', '⌘F'), keyRow('chat-composer-controls.keyCommands', '⌘K'), keyRow('chat-composer-controls.keyWhoAnswers', '⌘J'), keyRow('chat-composer-controls.keyAnswersWith', '⇧⌘M'), keyRow('chat-composer-controls.keyMode', '⇧⌘P'), keyRow('chat-composer-controls.keyAddFiles', '⌘U'), keyRow('chat-composer-controls.keyLongEditor', '⇧⌘E'), keyRow('chat-composer-controls.keyRedoFileChange', '⇧⌘Z'), keyRow('chat-composer-controls.keyDictate', '⌥Space'), keyRow('chat-composer-controls.keyKeys', '⌘/')];
export const SLASH: readonly { c: string; d: string }[] = [{ c: '/board', get d() { return tr('chat-composer-controls.slashBoard'); } }, { c: '/remember', get d() { return tr('chat-composer-controls.slashRemember'); } }, { c: '/export', get d() { return tr('chat-composer-controls.slashExport'); } }, { c: '/note', get d() { return tr('chat-composer-controls.slashNote'); } }, { c: '/agent', get d() { return tr('chat-composer-controls.keyWhoAnswers'); } }, { c: '/model', get d() { return tr('chat-composer-controls.keyAnswersWith'); } }];

/** A phone or tablet: the main pointer is a finger. */
export const touchScreen = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

/** A small menu above a composer button; Esc or a click outside closes it. Arrows move, Enter picks.
 * Drawn in the window shell (a portal), so the composer box never clips it; kept inside the window. */
export function Pop({ open, onClose, label, children, wide }: { open: boolean; onClose: () => void; label: string; children: ReactNode; wide?: boolean }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [place, setPlace] = useState<CSSProperties>({ visibility: 'hidden' });
  useLayoutEffect(() => { if (open) setHost(anchor.current?.closest<HTMLElement>('.app-shell') ?? null); }, [open]);
  useLayoutEffect(() => {
    if (!open || !host || !ref.current || !anchor.current?.parentElement) return;
    const r = anchor.current.parentElement.getBoundingClientRect(), h = host.getBoundingClientRect();
    const w = ref.current.offsetWidth;
    const left = Math.max(8, Math.min(r.left, h.right - w - 8)) - h.left;
    // Up from the anchor (the message box), or down when the anchor sits near the top with more room below.
    const above = r.top - h.top - 16, below = h.bottom - r.bottom - 16;
    setPlace(above < 240 && below > above
      ? { position: 'absolute', left, top: r.bottom - h.top + 6, maxHeight: Math.max(160, below) }
      : { position: 'absolute', left, bottom: h.bottom - r.top + 6, maxHeight: Math.max(160, above) });
  }, [open, host]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('[data-pop-anchor]')) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } };
    // pointerdown, not mousedown: a tap on a phone does not always send mousedown, so the menu stayed open.
    window.addEventListener('pointerdown', close, true); window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', key, true); };
  }, [open, onClose]);
  // On a touch screen focusing the search field would open the keyboard over the list; the finger picks instead.
  useEffect(() => { if (open && host && !touchScreen()) (ref.current?.querySelector<HTMLElement>('input') ?? ref.current?.querySelector<HTMLElement>('[aria-checked="true"], button'))?.focus(); }, [open, host]);
  const move = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLElement);
    all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
  };
  const menu = <div ref={ref} className="composer-pop" style={place} data-wide={wide || undefined} role="dialog" aria-label={label} onKeyDown={move}>{children}</div>;
  return <span ref={anchor} hidden>{open && (host ? createPortal(menu, host) : null)}</span>;
}

/** + : add files, or write a long message in the editor. */
export function PlusButton({ onFiles, onLong }: { onFiles: () => void; onLong: () => void }) {
  const [open, setOpen] = useState(false);
  return <span className="composer-anchor" data-pop-anchor>
    <button type="button" className="tool composer-attach" aria-label={tr('chat-composer-controls.add')} title={tr('chat-composer-controls.addFilesULongMessage')} aria-expanded={open} onClick={() => setOpen(v => !v)}><UiIcon name="plus" size={16}/></button>
    <Pop open={open} onClose={() => setOpen(false)} label={tr('chat-composer-controls.add')}>
      <button type="button" className="pop-row" onClick={() => { setOpen(false); onFiles(); }}><UiIcon name="file" size={14}/><span>{tr('chat-composer-controls.addFiles')}</span><kbd>⌘U</kbd></button>
      <button type="button" className="pop-row" onClick={() => { setOpen(false); onLong(); }}><UiIcon name="expand" size={14}/><span>{tr('chat-composer-controls.longMessageEditor')}</span><kbd>⇧⌘E</kbd></button>
    </Pop>
  </span>;
}

/** Mode (⇧⌘P): how freely the team works in this chat. Amber when looser (Accept edits). */
export function ModeButton({ value, onChange, open, setOpen }: { value: ChatMode; onChange: (m: ChatMode) => void; open: boolean; setOpen: (v: boolean) => void }) {
  const mode = MODES.find(m => m.id === value) ?? MODES[0];
  // 1-4 pick a mode while the menu is open, wherever the focus is.
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { const m = MODES.find(x => x.key === e.key); if (m && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); onChange(m.id); setOpen(false); } };
    window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true);
  }, [open, onChange, setOpen]);
  return <span className="composer-anchor" data-pop-anchor>
    <button type="button" className="composer-pill" data-looser={value === 'accept_edits' || undefined} aria-label={tr('chat-composer-controls.mode', { name: String(mode.name) })} title="Mode (⇧⌘P)" aria-expanded={open} onClick={() => setOpen(!open)}>
      <UiIcon name={mode.icon} size={13}/><span>{mode.name}</span><span className="pill-chev" aria-hidden="true"><UiIcon name="chevron" size={11}/></span></button>
    <Pop open={open} onClose={() => setOpen(false)} label={tr('chat-composer-controls.mode2')} wide>
      <p className="pop-title">{tr('chat-composer-controls.mode2')}</p>
      <div role="radiogroup" aria-label={tr('chat-composer-controls.mode2')}>
        {MODES.map(m => <button key={m.id} type="button" role="radio" aria-checked={m.id === value} className="pop-row tall" data-looser={m.id === 'accept_edits' || undefined} onClick={() => { onChange(m.id); setOpen(false); }}>
          <UiIcon name={m.icon} size={15}/><span className="pop-text"><b>{m.name}</b><small>{m.note}</small></span><kbd>{m.key}</kbd></button>)}
      </div>
      <p className="pop-note">{tr('chat-composer-controls.alwaysAsksInEveryMode')}</p>
    </Pop>
  </span>;
}

export type Who = { id: string; name: string; note?: string; department?: string | null };
/** Who answers (⌘J): the team (the main agent leads and hands parts out) or one agent. */
export function WhoButton({ team, agents, value, label, onChange, open, setOpen }: { team: Who; agents: readonly Who[]; value: string; label: string; onChange: (id: string) => void; open: boolean; setOpen: (v: boolean) => void }) {
  const [q, setQ] = useState('');
  const current = value ? agents.find(a => a.id === value) ?? { id: value, name: label } : team;
  const shown = agents.filter(a => !q || a.name.toLowerCase().includes(q.toLowerCase()));
  const pick = (id: string) => { onChange(id); setOpen(false); setQ(''); };
  return <span className="composer-anchor" data-pop-anchor>
    <button type="button" className="composer-pill" aria-label={tr('chat-composer-controls.whoAnswers', { name: String(current.name) })} title={tr('chat-composer-controls.whoAnswersJ')} aria-expanded={open} onClick={() => setOpen(!open)}>
      {value ? <AgentFace className="composer-face" name={current.name} agentId={current.id} size={24}/> : <span className="composer-face" aria-hidden="true">{initial(current.name)}</span>}<span>{value ? current.name : tr('chat-composer-controls.team')}</span>{value && current.department !== undefined && <DepartmentBadge department={current.department} compact/>}<span className="pill-chev" aria-hidden="true"><UiIcon name="chevron" size={11}/></span></button>
    <Pop open={open} onClose={() => { setOpen(false); setQ(''); }} label={tr('chat-composer-controls.whoAnswers2')} wide>
      <input className="pop-search" placeholder={tr('chat-composer-controls.searchAgents')} aria-label={tr('chat-composer-controls.searchAgents2')} value={q} onChange={e => setQ(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && shown[0]) { e.preventDefault(); pick(shown[0].id); } }}/>
      {!q && <><p className="pop-title">{tr('chat-composer-controls.team')}</p>
        <button type="button" role="radio" aria-checked={!value} className="pop-row tall" onClick={() => pick('')}><span className="composer-face" aria-hidden="true">{initial(team.name)}</span><span className="pop-text"><b>{tr('chat-composer-controls.team')}</b><small>{trn('chat-composer-controls.leadsAndHandsOutParts', { name: team.name })}</small></span></button></>}
      {shown.length > 0 && <p className="pop-title">{tr('chat-composer-controls.oneAgent')}</p>}
      {shown.map(a => <button key={a.id} type="button" role="radio" aria-checked={a.id === value} className="pop-row tall" onClick={() => pick(a.id)}>
        <AgentFace className="composer-face" name={a.name} agentId={a.id} size={24}/><span className="pop-text"><b>{a.name}</b>{a.department !== undefined && <DepartmentBadge department={a.department}/>}{a.note && <small>{a.note}</small>}</span></button>)}
      {q && !shown.length && <p className="pop-note">{trn('chat-composer-controls.noAgentIsCalled', { q: q })}</p>}
    </Pop>
  </span>;
}

/** What the model button says: "Auto", "qwen3 8b", "Claude Code · Sonnet · Deep" (the thinking word only for a model that can think). */
export function answersLabel(model: string, models: readonly ModelOption[], thinking: ChatThinking): string {
  const t = thinking === 'normal' || !canThink(model, models) ? '' : ` · ${THINKING.find(x => x.id === thinking)!.name}`;
  if (model === 'auto') return tr('chat-composer-controls.modelAuto');
  if (!model) return tr('chat-composer-controls.modelEachAgentsOwn');
  const store = companyModel(model, models);
  if (store) return `${store.name} · ${store.label}${t}`;
  const [base, variant = ''] = model.split('/');
  const app = CODING_APPS.find(a => base === a.id || base.startsWith(`${a.id}:`));
  if (app) {
    const v = variant ? models.find(m => m.id === app.id)?.variants?.find(x => x.id === variant)?.label ?? variant : '';
    return `${app.name}${base !== app.id ? tr('chat-composer-controls.modelPreviousSessionSuffix') : ''}${v ? ` · ${v}` : ''}${t}`;
  }
  return `${models.find(m => m.id === model)?.label ?? modelDisplayName(model)}${t}`;
}

/** The phone's model button is narrow: "Sonnet 4.5", "Opus" (a coding app's chosen variant), "Claude Code", "qwen3:8b". The full name stays in the menu. */
export function shortAnswersLabel(model: string, models: readonly ModelOption[]): string {
  if (model === 'auto' || !model) return answersLabel(model, models, 'normal');
  const store = companyModel(model, models); if (store) return store.label;
  const [base, variant = ''] = model.split('/');
  const app = CODING_APPS.find(a => base === a.id || base.startsWith(`${a.id}:`));
  if (app) return (variant ? models.find(m => m.id === app.id)?.variants?.find(x => x.id === variant)?.label ?? variant : '') || app.name;
  return answersLabel(model, models, 'normal').replace(/^Claude\s+/, '');
}

/** Answers with (⇧⌘M): Auto, each agent's own, then each provider with its models; how deeply it thinks. */
export function ModelButton({ controller, client, open, setOpen, onPicked }: { controller: ConversationsController; /** Given where favourites can be saved (not on the phone). */ client?: SessionClient | null; open: boolean; setOpen: (v: boolean) => void; onPicked?: () => void }) {
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => { if (open) void controller.loadModels(true); }, [controller, open]);
  const local = s.models.filter(m => isLocalProvider(m.provider));
  const claude = s.models.filter(m => m.provider === 'claude');
  const apps = CODING_APPS.map(a => ({ ...a, model: s.models.find(m => m.id === a.id && m.provider === 'subscription') })).filter(a => a.model);
  const [all, setAll] = useState<string | null>(null), store = companyModel(s.model, s.models), close = () => { setOpen(false); setAll(null); };
  const pick = (id: string) => { controller.selectModel(id); onPicked?.(); close(); };
  useCompaniesChanged(() => void controller.loadModels(true, true));
  const on = (id: string) => s.model === id || (!!id && s.model.split('/')[0] === id && !s.model.includes('/'));
  const label = answersLabel(s.model, s.models, s.thinking), base = answersLabel(s.model, s.models, 'normal');
  const thinks = canThink(s.model, s.models), think = s.thinking === 'normal' || !thinks ? '' : THINKING.find(x => x.id === s.thinking)!.name;
  const app = CODING_APPS.find(a => s.model.startsWith(a.id));
  return <span className="composer-anchor" data-pop-anchor>
    <button type="button" className="composer-pill" aria-label={tr('chat-composer-controls.answersWith', { label: String(label) })} title={s.model.startsWith('subscription:') ? tr('chat-composer-controls.answersWithMUsesYour') : tr('chat-composer-controls.answersWithM')} aria-expanded={open} onClick={() => setOpen(!open)}>
      {store ? <CompanyMark id={store.company} size={14}/> : app ? <app.Icon size={14}/> : <UiIcon name={s.model === 'auto' ? 'sparkle' : 'cpu'} size={13}/>}<span className="pill-long">{base}</span><span className="pill-short">{shortAnswersLabel(s.model, s.models)}</span>{think && <span className="pill-muted">{think}</span>}<span className="pill-chev" aria-hidden="true"><UiIcon name="chevron" size={11}/></span></button>
    <Pop open={open} onClose={close} label={tr('chat-composer-controls.answersWith2')} wide>
      {all ? <AllCompanyModels client={client} company={all} models={s.models} value={s.model} onPick={pick} onBack={() => setAll(null)}/> : <>
      <button type="button" role="radio" aria-checked={s.model === 'auto'} className="pop-row tall" onClick={() => pick('auto')}><UiIcon name="sparkle" size={15}/><span className="pop-text"><b>{tr('chat-composer-controls.auto')}</b><small>{tr('chat-composer-controls.theLeadAgentPicksThe')}</small></span></button>
      <button type="button" role="radio" aria-checked={!s.model} className="pop-row tall" onClick={() => pick('')}><UiIcon name="users" size={15}/><span className="pop-text"><b>{tr('chat-composer-controls.eachAgentSOwn')}</b><small>{tr('chat-composer-controls.whatIsSetOnEach')}</small></span></button>
      {local.length > 0 && <><p className="pop-title"><UiIcon name="cpu" size={12}/>{trn('chat-composer-controls.thisComputer', { span: <span>{tr('chat-composer-controls.freePrivate')}</span> })}</p>
        {local.map(m => <button key={m.id} type="button" role="radio" aria-checked={on(m.id)} className="pop-row" onClick={() => pick(m.id)}><span className="pop-text"><b>{m.label}</b><small>{modelProvider(m.provider)?.name}{m.size ? ` · ${m.size}` : ''}</small></span></button>)}</>}
      {apps.map(a => <div key={a.id}><p className="pop-title"><a.Icon size={12}/>{a.name}<span>{tr('chat-composer-controls.yourPlan')}</span></p>
        <button type="button" role="radio" aria-checked={on(a.id)} className="pop-row" onClick={() => pick(a.id)}><span className="pop-text"><b>{tr('chat-composer-controls.default')}</b></span></button>
        {(a.model?.variants ?? []).map(v => <button key={v.id} type="button" role="radio" aria-checked={s.model === `${a.id}/${v.id}`} className="pop-row" onClick={() => pick(`${a.id}/${v.id}`)}><span className="pop-text"><b>{v.label}</b>{v.note && <small>{v.note}</small>}</span></button>)}</div>)}
      {claude.length > 0 && <><p className="pop-title"><ProviderMark id="claude" size={12}/>Claude (API key)<span>paid</span></p>
        {claude.map(m => <button key={m.id} type="button" role="radio" aria-checked={on(m.id)} className="pop-row" onClick={() => pick(m.id)}><span className="pop-text"><b>{m.label}</b></span></button>)}</>}
      <CompanyModelGroups models={s.models} value={s.model} onPick={pick} onAll={setAll}/>
      {thinks && <div className="pop-think"><span>{tr('chat-composer-controls.howDeeplyItThinks')}</span>
        <span className="segmented" role="radiogroup" aria-label={tr('chat-composer-controls.howDeeplyItThinks')}>{THINKING.map(t => <button key={t.id} type="button" role="radio" aria-checked={s.thinking === t.id} onClick={() => void controller.setThinking(t.id)}>{t.name}</button>)}</span></div>}
      <p className="pop-note">{thinks ? tr('chat-composer-controls.deepIsSlowerAndUses') : tr('chat-composer-controls.thisModelAnswersWithoutThinking')}{tr('chat-composer-controls.codingAppsUseYourOwn')}</p>
      </>}
    </Pop>
  </span>;
}

/** ⌘/ : the chat's keys. */
export function KeysSheet({ onClose }: { onClose: () => void }) {
  return <Sheet title={tr('chat-composer-controls.keys')} onClose={onClose} actions={<button type="button" className="primary" onClick={onClose}>{tr('chat-composer-controls.done')}</button>}>
    <dl className="keys-list">{COMPOSER_KEYS.map(([t, k]) => <div key={t}><dt>{t}</dt><dd><kbd>{k}</kbd></dd></div>)}</dl>
    <p className="fine-print">{tr('chat-composer-controls.onWindowsIsCtrlAnd')}</p>
  </Sheet>;
}

/** CH5: projects ordered by their newest chat (most recently used first); never-used ones follow by name. */
export function projectsByUse<P extends { id: string; name: string }>(projects: readonly P[], conversations: readonly { projectId: string | null; updatedAt: string }[]): P[] {
  const last = new Map<string, string>();
  for (const c of conversations) if (c.projectId && (last.get(c.projectId) ?? '') < c.updatedAt) last.set(c.projectId, c.updatedAt);
  return [...projects].sort((a, b) => (last.get(b.id) ?? '').localeCompare(last.get(a.id) ?? '') || a.name.localeCompare(b.name));
}
/** CH5 picker groups: the three most recently used on top; "This computer" shows one more and folds the rest under More. */
export function projectGroups<P extends { id: string; name: string }>(ordered: readonly P[], more: boolean) {
  const rest = ordered.slice(3);
  return { recent: ordered.slice(0, 3), local: more ? rest : rest.slice(0, 1), hidden: more ? 0 : Math.max(0, rest.length - 1) };
}

/** The project chip of a new chat (until the first message): recent projects (✓ on the current one), no project,
 * a folder on this computer (the folder picker; a folder no project uses opens New project… with it filled in) or New project…. */
export function ProjectChip({ controller, onNewProject }: { controller: ConversationsController; onNewProject: (folder?: string) => void }) {
  const place = useSyncExternalStore(chatPlace.subscribe, chatPlace.getSnapshot, chatPlace.getSnapshot).place;
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [more, setMore] = useState(false);
  const [picking, setPicking] = useState(false);
  const current = s.projects.find(p => p.id === s.projectFilter);
  const ordered = useMemo(() => projectsByUse(s.projects, s.conversations), [s.projects, s.conversations]);
  const shown = ordered.filter(p => !q || p.name.toLowerCase().includes(q.toLowerCase()));
  const groups = projectGroups(ordered, more);
  const close = () => { setOpen(false); setQ(''); setMore(false); };
  const pick = (id: string) => { controller.filterProject(id); close(); };
  const folderPicked = (path: string) => {
    setPicking(false);
    const known = s.projects.find(p => p.folder === path);
    if (known) controller.filterProject(known.id); else onNewProject(path);
  };
  // The desktop app opens its own folder chooser; the browser uses the folder picker of the project sheet.
  const chooseFolder = async () => {
    close();
    const bridge = typeof window === 'undefined' ? undefined : (window as unknown as { dproApp?: { chooseProjectFolders?: () => Promise<string[]> } }).dproApp;
    if (!bridge?.chooseProjectFolders) { setPicking(true); return; }
    try { const [first] = await bridge.chooseProjectFolders(); if (first) folderPicked(first); } catch { setPicking(true); }
  };
  if (s.access === 'denied') return null;
  // CHAT-MODES-01: in Chat (and Meeting) a chat has no project, so there is nothing to choose; Code chooses it here.
  if (place !== 'projects' && !s.projectFilter) return null;
  const row = (p: (typeof ordered)[number]) => <button key={p.id} type="button" role="radio" aria-checked={p.id === s.projectFilter} className="pop-row" title={p.folder ?? ''} onClick={() => pick(p.id)}>
    <UiIcon name="folder" size={14}/><span className="pop-text"><b>{p.name}</b></span>{p.id === s.projectFilter && <span className="pop-check" aria-hidden="true">✓</span>}</button>;
  return <span className="composer-anchor" data-pop-anchor>
    <button type="button" className="composer-chip" aria-label={tr('chat-composer-controls.project', { value: String(current?.name ?? 'No project') })} title={current?.folder ?? tr('chat-composer-controls.chooseAProjectForThis')} aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
      <UiIcon name="folder" size={12}/><span>{current?.name ?? tr('chat-composer-controls.noProject')}</span><UiIcon name="chevron" size={10}/></button>
    <Pop open={open} onClose={close} label={tr('chat-composer-controls.project2')} wide>
      {!q && groups.recent.map(row)}
      {!q && <button type="button" role="radio" aria-checked={!s.projectFilter} className="pop-row" onClick={() => pick('')}><UiIcon name="message" size={14}/><span className="pop-text"><b>{tr('chat-composer-controls.noProject')}</b><small>{tr('chat-composer-controls.aChatWithoutAFolder')}</small></span>{!s.projectFilter && <span className="pop-check" aria-hidden="true">✓</span>}</button>}
      <hr/>
      <input className="pop-search" placeholder={tr('chat-composer-controls.searchProjects')} aria-label={tr('chat-composer-controls.searchProjects2')} value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && shown[0]) { e.preventDefault(); pick(shown[0].id); } }}/>
      {q ? <>{shown.map(row)}{!shown.length && <p className="pop-note">{trn('chat-composer-controls.noProjectIsCalled', { q: q })}</p>}</> : <>
        <p className="pop-title">{tr('chat-composer-controls.thisComputer2')}</p>
        <button type="button" className="pop-row" title={tr('chat-composer-controls.chooseAFolderOnThis')} onClick={() => void chooseFolder()}><UiIcon name="folder" size={14}/><span className="pop-text"><b>{tr('chat-composer-controls.aFolder')}</b></span></button>
        {groups.local.map(row)}
        {groups.hidden > 0 && <button type="button" className="pop-row" aria-expanded={false} onClick={() => setMore(true)}><UiIcon name="arrow-down" size={14}/><span className="pop-text"><b>{tr('chat-composer-controls.more')}</b></span><kbd>{groups.hidden} ›</kbd></button>}</>}
      <hr/>
      <button type="button" className="pop-row" onClick={() => { close(); onNewProject(); }}><UiIcon name="plus" size={14}/><span className="pop-text"><b>{tr('chat-composer-controls.newProject')}</b></span><kbd>⇧⌘N</kbd></button>
    </Pop>
    {picking && <ProjectFolderPicker controller={controller} onClose={() => setPicking(false)} onSelect={folderPicked}/>}
  </span>;
}

/** null means browser fallback; an empty result means the native picker was cancelled. */
export async function chooseProjectDirectories(multiple: boolean, bridge?: {chooseProjectFolders?:(options?:{multiple:boolean})=>Promise<string[]>}):Promise<string[]|null>{
  if(!bridge?.chooseProjectFolders)return null;
  const paths=await bridge.chooseProjectFolders({multiple});
  if(!Array.isArray(paths))throw Error('Invalid folder selection');
  return [...new Set(paths.filter(p=>typeof p==='string'&&p.length>0&&p.length<=4096&&!p.includes('\0')&&/^(?:\/|[A-Za-z]:[\/\\]|\\\\)/.test(p)))].slice(0,multiple?8:1);
}

/**
 * New project / Folders and variables…. PROJECT-CHAT-01: New project asks only for the folder;
 * the name, description, departments and readers are filled from it (the same proposal as the
 * chat card). The project's settings keep every field: name, description, departments, who may
 * read it, folders (main + added, read only or read and write) and encrypted variables.
 */
export function ProjectSheet({ controller, id, folder, onClose }: { controller: ConversationsController; id: string | null; folder?: string; onClose: () => void }) {
  const s = controller.getSnapshot();
  const current = id ? s.projects.find(p => p.id === id) : undefined;
  const folderName = (p: string) => p.split(/[\\/]/).filter(Boolean).at(-1) ?? p;
  // CH5: "A folder…" in the project chip opens New project… with the chosen folder (and its name) filled in.
  const [name, setName] = useState(current?.name ?? (folder ? folderName(folder).slice(0, 80) : ''));
  const [main, setMain] = useState(current?.folder ?? folder ?? '');
  const [folders, setFolders] = useState<{ path: string; write: boolean }[]>(current?.folders ?? []);
  const [picking, setPicking] = useState<'main' | 'add' | null>(null);
  const [vars, setVars] = useState<string[] | null>(id ? null : []);
  const [draftVars, setDraftVars] = useState<{ name: string; value: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [description, setDescription] = useState(current?.description ?? '');
  const [departments, setDepartments] = useState<string[]>(current?.departments ?? []);
  const [readers, setReaders] = useState<string[]>(current?.readers ?? []);
  const [options, setOptions] = useState<ProjectOptions | null>(null);
  useEffect(() => { if (id) void controller.variables(id).then(v => setVars(v ?? [])); }, [controller, id]);
  useEffect(() => { if (id) void controller.projectOptions().then(setOptions); }, [controller, id]);
  const [choosing,setChoosing]=useState(false);
  const present=useRef(true);
  useEffect(()=>{present.current=true;return()=>{present.current=false;};},[]);
  const applyFolders=(kind:'main'|'add',paths:string[])=>{
    if(kind==='main'){const p=paths[0];if(p){setMain(p);setFolders(old=>old.filter(f=>f.path!==p));setName(old=>old.trim()?old:folderName(p).slice(0,80));}}
    else setFolders(old=>{const seen=new Set([main,...old.map(f=>f.path)]);return [...old,...paths.filter(p=>!seen.has(p)&&!!seen.add(p)).map(path=>({path,write:false}))].slice(0,8);});
  };
  const choose=async(kind:'main'|'add')=>{
    if(choosing)return;setError(null);setChoosing(true);
    try{
      const bridge=(window as unknown as {dproApp?:{chooseProjectFolders?:(options?:{multiple:boolean})=>Promise<string[]>}}).dproApp;
      const paths=await chooseProjectDirectories(kind==='add',bridge);
      if(!present.current)return;
      if(paths===null)setPicking(kind);else applyFolders(kind,paths);
    }catch{if(present.current)setError(tr('chat-composer-controls.theFolderChooserCouldNot'));}
    finally{if(present.current)setChoosing(false);}
  };
  const [saved, setSaved] = useState<string | null>(id);
  const save = async () => {
    setBusy(true); setError(null);
    // PROJECT-CHAT-01: a new project is the folder's proposal (name, description, departments, readers).
    let input: Parameters<ConversationsController['createProject']>[0];
    if (saved) input = { name, folder: main, repoUrl: current?.repoUrl ?? '', folders, description, departments, readers };
    else {
      const p = await controller.proposeProject({ folder: main });
      if (typeof p === 'string') { setBusy(false); setError(p); return; }
      if (p.existing) { setBusy(false); setError(tr('chat-composer-controls.thisFolderIsAlreadyThe', { name: String(p.existing.name) })); return; }
      input = { name: p.name, folder: main, folders, description: p.description, departments: p.departments.map(d => d.id), readers: p.everyone ? [] : p.readers.map(r => r.id) };
    }
    // Once created, the sheet edits that project (a second Save never makes a copy).
    const err = saved ? await controller.editProject(saved, { ...input, name: input.name ?? name, repoUrl: input.repoUrl ?? '' }) : await controller.createProject(input);
    if (err) { setBusy(false); setError(err); return; }
    const pid = saved ?? controller.lastCreatedProject;
    if (pid) setSaved(pid);
    for (const v of draftVars.filter(v => v.name && v.value)) {
      const verr = pid ? await controller.setVariable(pid, v.name.trim().toUpperCase(), v.value) : tr('chat-composer-controls.projectSavedVariablesNot');
      if (verr) { setBusy(false); setError(verr); return; }
    }
    setBusy(false); onClose();
  };
  return <Sheet title={id ? tr('chat-composer-controls.foldersAndVariables', { value: String(current?.name ?? 'Project') }) : tr('chat-composer-controls.newProject2')} onClose={onClose} wide actions={<>
    {id && (confirmDelete
      ? <span className="project-delete">{tr('chat-composer-controls.deleteTheProjectItsChats')} <button type="button" className="link-button danger" disabled={busy} onClick={async () => { setBusy(true); await controller.removeProject(id); setBusy(false); onClose(); }}>{tr('chat-composer-controls.delete')}</button></span>
      : <button type="button" className="link-button danger" onClick={() => setConfirmDelete(true)}>{tr('chat-composer-controls.deleteProject')}</button>)}
    <span className="dk-spacer"/>
    <button type="button" onClick={onClose}>{tr('chat-composer-controls.cancel')}</button>
    <button type="button" className="primary" disabled={busy || choosing || (!!id && !name.trim()) || !main} onClick={() => void save()}>{id ? tr('chat-composer-controls.save') : busy ? tr('chat-composer-controls.making') : tr('chat-composer-controls.createProject')}</button></>}>
    {!id && <div className="sheet-field"><span>{tr('chat-composer-controls.folder')}</span>
      <div className="sheet-folders">
        <div className="sheet-folder"><UiIcon name="folder" size={14}/><span className="pop-text"><b>{main ? folderName(main) : tr('chat-composer-controls.chooseAFolder')}</b><small dir="ltr">{main || tr('chat-composer-controls.theFolderThisProjectWorks')}</small></span>
          <button type="button" className="link-button" disabled={choosing} onClick={() => void choose('main')}>{main ? tr('chat-composer-controls.change') : tr('chat-composer-controls.choose')}</button></div>
      </div>
      <small className="fine-print">{tr('chat-composer-controls.theNameDescriptionDepartmentsAnd')}</small></div>}
    {id && <><label className="sheet-field"><span>{tr('chat-composer-controls.name')}</span><input autoFocus value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder={tr('chat-composer-controls.projectName')}/></label>
    <label className="sheet-field"><span>{tr('chat-composer-controls.description')}</span><textarea rows={2} value={description} maxLength={500} onChange={e => setDescription(e.target.value)} placeholder={tr('chat-composer-controls.whatThisProjectIs')}/></label>
    {options && <div className="sheet-field"><span>{trn('chat-composer-controls.departments', { small: <small className="fine-print">{tr('chat-composer-controls.theFirstIsWhereIts')}</small> })}</span>
      <div className="project-offer-picks">{options.departments.map(d => <label key={d.id}><input type="checkbox" checked={departments.includes(d.id)} onChange={() => setDepartments(departments.includes(d.id) ? departments.filter(x => x !== d.id) : [...departments, d.id])}/>{d.name}</label>)}</div></div>}
    {options && <div className="sheet-field"><span>{trn('chat-composer-controls.whoMayReadIt', { small: <small className="fine-print">{tr('chat-composer-controls.noneTickedEveryAgent')}</small> })}</span>
      <div className="project-offer-picks">{options.agents.map(a => <label key={a.id}><input type="checkbox" checked={readers.includes(a.id)} onChange={() => setReaders(readers.includes(a.id) ? readers.filter(x => x !== a.id) : [...readers, a.id])}/>{a.name}</label>)}</div></div>}
    <div className="sheet-field"><span>{tr('chat-composer-controls.folders')} <button type="button" className="link-button" onClick={() => void choose('add')} disabled={!main||choosing||folders.length>=8}><UiIcon name="plus" size={11}/>{tr('chat-composer-controls.add')}</button></span>
      <div className="sheet-folders">
        <div className="sheet-folder"><UiIcon name="folder" size={14}/><span className="pop-text"><b>{main ? tr('chat-composer-controls.mainFolder', { folderName: String(folderName(main)) }) : tr('chat-composer-controls.mainFolder2')}</b><small dir="ltr">{main || tr('chat-composer-controls.chooseTheFolderThisProject')}</small></span>
          <button type="button" className="link-button" disabled={choosing} onClick={() => void choose('main')}>{main ? tr('chat-composer-controls.change') : tr('chat-composer-controls.choose')}</button></div>
        {folders.map((f, i) => <div key={f.path} className="sheet-folder"><UiIcon name="folder" size={14}/><span className="pop-text"><b>{folderName(f.path)}</b><small dir="ltr">{f.path}</small></span>
          <select aria-label={tr('chat-composer-controls.accessTo', { folderName: String(folderName(f.path)) })} value={f.write ? 'write' : 'read'} onChange={e => setFolders(folders.map((x, j) => (j === i ? { ...x, write: e.target.value === 'write' } : x)))}>
            <option value="read">{tr('chat-composer-controls.readOnly')}</option><option value="write">{tr('chat-composer-controls.readAndWrite')}</option></select>
          <button type="button" className="row-tool" aria-label={tr('chat-composer-controls.remove', { folderName: String(folderName(f.path)) })} onClick={() => setFolders(folders.filter((_, j) => j !== i))}><UiIcon name="close" size={12}/></button></div>)}
      </div>
      <small className="fine-print">{tr('chat-composer-controls.theGitRepoIsFound')}</small></div>
    <div className="sheet-field"><span>{tr('chat-composer-controls.variables')} <button type="button" className="link-button" onClick={() => setDraftVars([...draftVars, { name: '', value: '' }])}><UiIcon name="plus" size={11}/>{tr('chat-composer-controls.add')}</button></span>
      <small className="fine-print">{trn('chat-composer-controls.savedEncryptedGivenOnlyTo', { value: (vars?.length ?? 0) + draftVars.filter(v => v.name).length })}</small>
      {vars?.map(v => <div key={v} className="sheet-folder"><UiIcon name="key" size={13}/><span className="pop-text"><b dir="ltr">{v}</b><small>••••••</small></span>
        <button type="button" className="row-tool" aria-label={tr('chat-composer-controls.delete2', { v: String(v) })} onClick={async () => { if (id && await controller.deleteVariable(id, v)) setVars(vars.filter(x => x !== v)); }}><UiIcon name="trash" size={12}/></button></div>)}
      {draftVars.map((v, i) => <div key={i} className="sheet-var"><input aria-label={tr('chat-composer-controls.variableName')} placeholder="NAME" dir="ltr" value={v.name} maxLength={64} onChange={e => setDraftVars(draftVars.map((x, j) => (j === i ? { ...x, name: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_') } : x)))}/>
        <input aria-label={tr('chat-composer-controls.variableValue')} type="password" placeholder={tr('chat-composer-controls.value')} value={v.value} maxLength={8000} autoComplete="off" onChange={e => setDraftVars(draftVars.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}/>
        <button type="button" className="row-tool" aria-label={tr('chat-composer-controls.remove2')} onClick={() => setDraftVars(draftVars.filter((_, j) => j !== i))}><UiIcon name="close" size={12}/></button></div>)}
    </div></>}
    {error && <p className="project-error" role="alert">{error}</p>}
    {picking && <ProjectFolderPicker controller={controller} onClose={() => setPicking(null)} onSelect={p => {
      applyFolders(picking,[p]);
      setPicking(null);
    }}/>}
  </Sheet>;
}

/** Slash commands typed at the start of the box. */
export function SlashList({ query, onPick, index }: { query: string; onPick: (c: string) => void; index: number }) {
  const list = useMemo(() => SLASH.filter(x => x.c.startsWith(query)), [query]);
  if (!list.length) return null;
  return <ul className="mention-list slash-list" role="listbox" aria-label={tr('chat-composer-controls.chatCommands')}>{list.map((x, i) =>
    <li key={x.c} role="option" aria-selected={i === Math.min(index, list.length - 1)}><button type="button" onMouseDown={e => { e.preventDefault(); onPick(x.c); }}><b>{x.c}</b><span>{x.d}</span></button></li>)}</ul>;
}
export const slashMatches = (query: string) => SLASH.filter(x => x.c.startsWith(query));
