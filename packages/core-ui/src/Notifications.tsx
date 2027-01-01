// NOTIFY-01 (board NT1–NT6): Girru's one notification system on the page.
// Side cards (where the person chose: top or bottom, left, centre or right), the notification
// center from the footer bell (⇧⌘N), do not disturb, and the card settings. Every part of the
// app, every Store app and every agent sends through it; this file only shows and collects answers.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';
import type { SessionClient } from './session';
import type { Notice, NoticeSettings, CardPosition } from './notifications-contract';
import { CARD_POSITIONS } from './notifications-contract.js';
import { noticeStoreFor, dndActive, waitsForYou, placeFor, type NoticeStore } from './notice-store';
import { UiIcon, type UiIconName } from './ui-icons';
import { ContextMenu, useMenu, type MenuItem } from './desktop-ui';
import { AgentFace, useAgentName } from './AgentFace';
import { SpecView } from './spec';
import { call, computerAccountWords, type Status } from './ComputerJoin';
import { computerIcon } from './ComputerLook';
import { PreferenceGroup, PreferenceRow } from './Preferences';
import { tr, trn, dateLocale } from './i18n';

const useNotices = (store: NoticeStore) => useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
const rtl = () => typeof document !== 'undefined' && document.documentElement.dir === 'rtl';

/** Who sent it, drawn: Girru's own parts by their icon, apps by the Store icon, agents by their face. */
function SourceMark({ source, size = 16 }: { source: string; size?: number }) {
  const agentId = source.startsWith('agent:') ? source.slice(6) : null;
  const name = useAgentName(agentId);
  if (agentId) return <span className="notice-source"><AgentFace name={name ?? agentId} agentId={agentId} size={Math.max(24, size)}/></span>;
  const icon: UiIconName = source === 'system:computers' ? 'screen' : source === 'system:friends' ? 'message' : source.startsWith('system:security') ? 'shield' : source.startsWith('app:') ? 'store' : source.startsWith('system:chat') ? 'message' : 'bell';
  return <span className="notice-source notice-source-icon" aria-hidden="true"><UiIcon name={icon} size={size}/></span>;
}
function useSourceName(source: string): string {
  const agentId = source.startsWith('agent:') ? source.slice(6) : null;
  const agent = useAgentName(agentId);
  if (agentId) return agent ?? tr('notifications.anAgent');
  if (source === 'system:computers') return tr('notifications.fromComputers');
  if (source === 'system:friends') return tr('orbit.friends');
  if (source.startsWith('system')) return tr('notifications.fromGirru');
  if (source.startsWith('app:')) return source.slice(4).replace(/[-_.]+/g, ' ').replace(/^./, c => c.toUpperCase());
  return source.replace(/[-_.]+/g, ' ').replace(/^./, c => c.toUpperCase());
}

const timeOf = (iso: string) => { const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z'); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }); };
const dayOf = (iso: string) => { const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z'); return Number.isNaN(d.getTime()) ? new Date(0) : d; };

/** NC2 inside the card: Allow → pick the number the new computer shows → (Touch ID) → allowed. */
function JoinCardBody({ client, store, notice, onDone }: { client: SessionClient; store: NoticeStore; notice: Notice; onDone: () => void }) {
  const join = notice.meta!.join!;
  const [step, setStep] = useState<'ask' | 'loading' | 'pick' | 'busy' | 'allowed' | 'stopped' | 'denied'>('ask');
  const [pick, setPick] = useState<{ choices: number[]; publicKey: string; checkCode?: string } | null>(null);
  const [problem, setProblem] = useState('');
  const settings = useNotices(store).settings;
  const allow = async () => {
    setStep('loading'); setProblem('');
    try {
      const s = await call(client, '/api/computers/account') as Status;
      const r = join.kind === 'add' ? s.pairing?.requests.find(x => x.deviceId === join.deviceId && !x.elsewhere && !x.changed) : undefined;
      const a = join.kind === 'joined' ? s.pairing?.addedWithCode.find(x => x.deviceId === join.deviceId) : undefined;
      if (r?.choices && r.publicKey) { setPick({ choices: r.choices, publicKey: r.publicKey }); setStep('pick'); return; }
      if (a) { setPick({ choices: a.choices, publicKey: a.publicKey, checkCode: a.checkCode }); setStep('pick'); return; }
      setProblem(r ? tr('computer-join.gettingTheNumberReady') : tr('notifications.joinNotWaiting')); setStep('ask');
    } catch (e) { setProblem(computerAccountWords((e as Error).message)); setStep('ask'); }
  };
  const choose = async (n: number) => {
    if (!pick) return;
    setStep('busy'); setProblem('');
    // D8: Touch ID after the number, when this Mac has it and the switch is on.
    const touch = (window as unknown as { dproApp?: { confirmTouchId?: (reason: string) => Promise<{ available: boolean; ok: boolean }> } }).dproApp?.confirmTouchId;
    if (settings.touchIdJoin && touch) {
      const t = await touch(tr('notifications.touchIdReason')).catch(() => ({ available: false, ok: false }));
      if (t.available && !t.ok) { setProblem(tr('notifications.touchIdNotConfirmed')); setStep('pick'); return; }
    }
    try {
      if (join.kind === 'add') await call(client, '/api/computers/account/requests/approve', { deviceId: join.deviceId, number: n, publicKey: pick.publicKey, confirmed: true });
      else await call(client, '/api/computers/account/requests/keep', { deviceId: join.deviceId, publicKey: pick.publicKey, number: n, checkCode: pick.checkCode, confirmed: true });
      setStep('allowed');
    } catch (e) {
      const code = (e as Error).message;
      if (code === 'account_join_number_wrong') setStep('stopped');
      else { setProblem(computerAccountWords(code)); setStep('pick'); }
    }
  };
  const deny = async () => {
    setStep('busy'); setProblem('');
    try { await store.answer(notice.id, { actionId: 'deny' }); setStep('denied'); }
    catch (e) { setProblem(computerAccountWords((e as Error).message)); setStep('ask'); }
  };
  useEffect(() => { if (step === 'allowed' || step === 'denied' || step === 'stopped') { const t = setTimeout(onDone, 6000); return () => clearTimeout(t); } }, [step]);
  const label = join.label || tr('notifications.aNewComputer');
  if (step === 'allowed') return <div className="notice-result" role="status"><UiIcon name="check" size={15}/><span>{trn('notifications.joinAllowed', { label: <b>{label}</b> })}</span><button type="button" className="link-button" onClick={() => { onDone(); window.dispatchEvent(new CustomEvent('girru:open-place', { detail: { place: 'computers' } })); }}>{tr('notifications.show')}</button></div>;
  if (step === 'stopped') return <div className="notice-result is-warn" role="alert"><UiIcon name="shield" size={15}/><span>{trn('notifications.joinStopped', { label: <b>{label}</b> })}</span></div>;
  if (step === 'denied') return <div className="notice-result" role="status"><UiIcon name="close" size={15}/><span>{join.kind === 'add' ? tr('computer-join.itWasStoppedNothingWas') : tr('computer-join.itWasForgotten')}</span></div>;
  return <>
    {(step === 'pick' || (step === 'busy' && pick)) && pick ? <div className="notice-join-pick">
      <p>{tr('computer-join.whichNumberDoesItShow')}</p>
      {pick.checkCode && <code className="computer-check-code" dir="ltr">{pick.checkCode.slice(0, 4)} {pick.checkCode.slice(4, 8)} {pick.checkCode.slice(8, 12)}</code>}
      <span className="join-number-pick" role="group" aria-label={tr('computer-join.pickTheNumberItShows')}>{pick.choices.map(n => <button key={n} type="button" disabled={step === 'busy'} onClick={() => void choose(n)}>{n}</button>)}</span>
      <button type="button" className="link-button" disabled={step === 'busy'} onClick={() => void deny()}>{join.kind === 'add' ? tr('computer-join.noneOfTheseItS') : tr('computer-join.noneOfTheseRemoveIt')}</button>
    </div> : <div className="notice-actions">
      <button type="button" className="primary" disabled={step !== 'ask'} onClick={() => void allow()}>{join.kind === 'add' ? tr('notifications.allow') : tr('notifications.keep')}</button>
      <button type="button" disabled={step !== 'ask'} onClick={() => void deny()}>{join.kind === 'add' ? tr('notifications.dontAllow') : tr('notifications.forget')}</button>
    </div>}
    {problem && <p className="notice-problem" role="alert">{problem}</p>}
  </>;
}

/** A question: choices, a typed answer, or both. */
function QuestionBody({ store, notice }: { store: NoticeStore; notice: Notice }) {
  const q = notice.payload.question!;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const send = async (input: { choiceId: string } | { text: string }) => { setBusy(true); setProblem(''); try { await store.answer(notice.id, input); } catch { setProblem(tr('notifications.answerNotSent')); } finally { setBusy(false); } };
  return <>
    {q.choices?.length ? <div className="notice-choices" role="group" aria-label={tr('notifications.choices')}>{q.choices.map(c => <button key={c.id} type="button" disabled={busy} onClick={() => void send({ choiceId: c.id })}>{c.label}</button>)}</div> : null}
    {q.text && <form className="notice-reply" onSubmit={e => { e.preventDefault(); if (text.trim()) void send({ text: text.trim() }); }}>
      <textarea rows={2} maxLength={q.text.max} value={text} placeholder={q.text.placeholder ?? tr('notifications.typeAnAnswer')} aria-label={tr('notifications.yourAnswer')} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim()) { e.preventDefault(); void send({ text: text.trim() }); } }}/>
      <button type="submit" className="tool" disabled={busy || !text.trim()} aria-label={tr('notifications.send')} title={`${tr('notifications.send')} (⌘↩)`}><UiIcon name="send" size={14}/></button>
    </form>}
    {problem && <p className="notice-problem" role="alert">{problem}</p>}
  </>;
}

function ActionsBody({ store, notice }: { store: NoticeStore; notice: Notice }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const actions = notice.payload.actions ?? [];
  if (!actions.length) return null;
  return <><div className="notice-actions">{actions.map(a => <button key={a.id} type="button" className={a.style === 'primary' ? 'primary' : a.style === 'danger' ? 'danger' : undefined} disabled={busy} onClick={async () => { setBusy(true); setProblem(''); try { await store.answer(notice.id, { actionId: a.id }); } catch { setProblem(tr('notifications.answerNotSent')); } finally { setBusy(false); } }}>{a.label}</button>)}</div>{problem && <p className="notice-problem" role="alert">{problem}</p>}</>;
}

function ProgressBody({ notice }: { notice: Notice }) {
  const p = notice.payload.progress!;
  return <div className="notice-progress"><span className={`notice-bar${p.value === null ? ' is-unknown' : ''}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.value === null ? undefined : Math.round(p.value * 100)} aria-label={p.label ?? notice.title}><span style={p.value === null ? undefined : { inlineSize: `${Math.round(p.value * 100)}%` }}/></span>{p.label && <small>{p.label}</small>}</div>;
}

function AnsweredLine({ notice }: { notice: Notice }) {
  const a = notice.answer; if (!a) return null;
  const label = a.actionId ? notice.payload.actions?.find(x => x.id === a.actionId)?.label : a.choiceId ? notice.payload.question?.choices?.find(x => x.id === a.choiceId)?.label : a.text;
  return <p className="notice-answered"><UiIcon name="check" size={12}/> {trn('notifications.youAnswered', { answer: <b>{label ?? ''}</b> })}</p>;
}

const OWN_CARD: Record<string, { icon: UiIconName; title: string; body: string } | undefined> = {
  removed: { icon: 'shield', title: 'notifications.ownRemoved', body: 'notifications.ownRemovedBody' },
  silent: { icon: 'clock', title: 'notifications.ownSilent', body: 'notifications.ownSilentBody' },
  'silent-signed-out': { icon: 'clock', title: 'notifications.ownSilent', body: 'notifications.ownSilentSignIn' },
};
/** One card, at the side of the window or as a row in the center. */
export function NoticeCard({ client, store, notice, mode, onOpen, onContext }: { client: SessionClient; store: NoticeStore; notice: Notice; mode: 'side' | 'row'; onOpen?: (place: string, id?: string) => void; onContext?: (e: ReactMouseEvent, n: Notice) => void }) {
  const from = useSourceName(notice.source);
  const isJoin = notice.source === 'system:computers' && !!notice.meta?.join;
  // ACCOUNT-ONLINE-01: a computer added with the owner's own sign-in is already trusted; the card only tells and offers Remove.
  const isAdded = isJoin && notice.meta!.join!.kind === 'added';
  const open = notice.state === 'open';
  // What happened to this computer's own place in the account (removed, or the account did not answer a sign-in).
  const own = notice.source === 'system:computers' ? OWN_CARD[notice.meta?.account?.kind as string] : undefined;
  const joinTitle = own ? <b>{tr(own.title, { name: String(notice.meta?.account?.label || tr('notifications.thisComputer')) })}</b> : isAdded ? trn('notifications.joinAdded', { label: <b>{notice.meta!.join!.label || tr('notifications.aNewComputer')}</b> }) : isJoin ? (notice.meta!.join!.kind === 'add' ? trn('notifications.joinWants', { label: <b>{notice.meta!.join!.label || tr('notifications.aNewComputer')}</b> }) : trn('notifications.joinJoined', { label: <b>{notice.meta!.join!.label || tr('notifications.aNewComputer')}</b> })) : null;
  const goTo = notice.payload.open && onOpen ? () => { onOpen(notice.payload.open!.place, notice.payload.open!.id); if (mode === 'side') store.later(notice.id); if (!notice.isRead) void store.markRead(notice.id).catch(() => {}); } : undefined;
  const body = <>
    <div className="notice-head">
      {isJoin ? <span className="notice-source notice-source-icon" aria-hidden="true"><UiIcon name={computerIcon(null, notice.meta!.join!.deviceId, notice.meta!.join!.osFamily ?? undefined)} size={16}/></span> : own ? <span className="notice-source notice-source-icon" aria-hidden="true"><UiIcon name={own.icon} size={16}/></span> : <SourceMark source={notice.source}/>}
      <div className="notice-text">
        <b className="notice-title">{joinTitle ?? notice.title}</b>
        <small className="notice-from">{from}{mode === 'row' && <> · {timeOf(notice.createdAt)}</>}{notice.priority === 'security' && <> · <UiIcon name="shield" size={11}/> {tr('notifications.security')}</>}</small>
        {(() => { const text = own ? tr(own.body) : isAdded ? tr('notifications.joinAddedBody') : isJoin ? (notice.meta!.join!.kind === 'add' ? tr('notifications.joinWantsBody') : tr('notifications.joinJoinedBody')) : notice.body; return text && <p className="notice-body">{text}</p>; })()}
      </div>
      {mode === 'side' && <button type="button" className="tool notice-later" aria-label={waitsForYou(notice) ? tr('notifications.later') : tr('notifications.close')} title={waitsForYou(notice) ? tr('notifications.laterTip') : tr('notifications.close')} onClick={e => { e.stopPropagation(); store.later(notice.id); }}><UiIcon name="close" size={12}/></button>}
    </div>
    {open && isJoin && !isAdded && <JoinCardBody client={client} store={store} notice={notice} onDone={() => store.later(notice.id)}/>}
    {open && !isJoin && notice.kind === 'question' && notice.payload.question && <QuestionBody store={store} notice={notice}/>}
    {open && (!isJoin || isAdded) && notice.kind !== 'question' && <ActionsBody store={store} notice={notice}/>}
    {notice.kind === 'progress' && notice.payload.progress && <ProgressBody notice={notice}/>}
    {notice.kind === 'rich' && notice.payload.display && <div className="notice-rich"><SpecView text={JSON.stringify(notice.payload.display)}/></div>}
    {notice.kind === 'pointer' && notice.payload.pointTo && <p className="notice-point"><UiIcon name="arrow-down" size={12}/> {tr('notifications.lookHere')}</p>}
    {notice.state === 'answered' && <AnsweredLine notice={notice}/>}
    {notice.state === 'expired' && <p className="notice-answered">{tr('notifications.expired')}</p>}
    {goTo && !waitsForYou(notice) && <button type="button" className="link-button notice-open" onClick={goTo}>{own ? tr('notifications.openComputers') : tr('notifications.open')}</button>}
  </>;
  if (mode === 'row') return <li className={`notice-row${notice.isRead ? '' : ' is-unread'}`} onContextMenu={onContext ? e => onContext(e, notice) : undefined} onDoubleClick={goTo}>{body}</li>;
  return <div className={`notice-card is-${notice.kind}${notice.priority === 'security' ? ' is-security' : ''}`} role={waitsForYou(notice) ? 'alertdialog' : 'status'} aria-label={notice.title}
    onMouseEnter={() => store.holdFade(notice.id, true)} onMouseLeave={() => store.holdFade(notice.id, false)} onContextMenu={onContext ? e => onContext(e, notice) : undefined}>{body}</div>;
}

/** A ring around the place a pointer card points at (footer:<section>, sidebar:<place>, toolbar:<tool>). */
function PointerRing({ target }: { target: string }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    const find = () => { const el = document.querySelector<HTMLElement>(`[data-notice-place="${CSS.escape(target)}"]`); setRect(el ? el.getBoundingClientRect() : null); };
    find(); const t = setInterval(find, 1000); window.addEventListener('resize', find);
    return () => { clearInterval(t); window.removeEventListener('resize', find); };
  }, [target]);
  if (!rect) return null;
  return <span className="notice-pointer-ring" aria-hidden="true" style={{ insetInlineStart: rtl() ? undefined : rect.left - 4, left: rect.left - 4, top: rect.top - 4, inlineSize: rect.width + 8, blockSize: rect.height + 8 }}/>;
}

function useCardMenu(store: NoticeStore, onOpen: (place: string, id?: string) => void, onSettings: () => void) {
  const { menu, at, close } = useMenu();
  const items = (n: Notice): MenuItem[] => [
    ...(n.payload.open ? [{ label: tr('notifications.open'), icon: 'open' as const, run: () => onOpen(n.payload.open!.place, n.payload.open!.id) }] : []),
    { label: n.isRead ? tr('notifications.markAsUnread') : tr('notifications.markAsRead'), icon: 'check', run: () => void store.markRead(n.id, !n.isRead).catch(() => {}) },
    ...(n.priority !== 'security' && n.source !== 'system:computers' ? [{ label: tr('notifications.turnOffFrom'), icon: 'bell-off' as const, run: () => { void store.muteSource(n.source).catch(() => {}); onSettings(); } }] : []),
    'sep',
    { label: tr('notifications.forget'), icon: 'trash', danger: true, run: () => store.forget(n.id) },
  ];
  return { menu, close, open: (e: ReactMouseEvent, n: Notice) => at(e, items(n)) };
}

/** The side cards, where the person chose. At most three show; "N more" opens the center. */
export function NoticeCards({ client, onOpen, onSettings }: { client: SessionClient; onOpen: (place: string, id?: string) => void; onSettings: () => void }) {
  const store = noticeStoreFor(client);
  const snap = useNotices(store);
  const cardMenu = useCardMenu(store, onOpen, onSettings);
  const cards = snap.stack.map(id => snap.notices.find(n => n.id === id)).filter((n): n is Notice => !!n && (n.state === 'open' || !!n.answer));
  if (snap.centerOpen || !cards.length) return <>{snap.forgetting && <ForgetNotice store={store}/>}</>;
  const place = placeFor(snap.settings.cardPosition, rtl());
  const shown = place.startsWith('top') ? cards.slice(-3).reverse() : cards.slice(-3);
  const more = cards.length - 3;
  return <>
    <div className={`notice-stack at-${place}`} aria-live="polite">
      {place.startsWith('bottom') && more > 0 && <button type="button" className="link-button notice-more" onClick={() => store.open(true)}>{tr('notifications.more', { n: String(more) })}</button>}
      {shown.map(n => <NoticeCard key={n.id} client={client} store={store} notice={n} mode="side" onOpen={onOpen} onContext={cardMenu.open}/>)}
      {place.startsWith('top') && more > 0 && <button type="button" className="link-button notice-more" onClick={() => store.open(true)}>{tr('notifications.more', { n: String(more) })}</button>}
    </div>
    {shown.filter(n => n.kind === 'pointer' && n.payload.pointTo).map(n => <PointerRing key={n.id} target={n.payload.pointTo!}/>)}
    <ContextMenu menu={cardMenu.menu} onClose={cardMenu.close}/>
    {snap.forgetting && <ForgetNotice store={store}/>}
  </>;
}

function ForgetNotice({ store }: { store: NoticeStore }) {
  return <div className="dk-notice notice-undo" role="status"><span>{tr('notifications.forgotten')}</span><button type="button" className="link-button" onClick={() => store.undoForget()}>{tr('notifications.undo')}</button></div>;
}

function dndUntilMorning() { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); return d.toISOString(); }
function dndItems(store: NoticeStore, settings: NoticeSettings, onSettings: () => void): MenuItem[] {
  const on = dndActive(settings);
  return [
    ...(on ? [{ label: tr('notifications.dndTurnOff'), icon: 'bell' as const, run: () => void store.saveSettings({ dndUntil: null, ...(settings.dndEnabled && !settings.dndUntil ? {} : {}) }).catch(() => {}) }, 'sep' as const] : []),
    { label: tr('notifications.dndHour'), icon: 'clock', run: () => void store.saveSettings({ dndUntil: new Date(Date.now() + 3600_000).toISOString() }).catch(() => {}) },
    { label: tr('notifications.dndMorning'), icon: 'moon', run: () => void store.saveSettings({ dndUntil: dndUntilMorning() }).catch(() => {}) },
    { label: tr('notifications.dndUntilOff'), icon: 'bell-off', run: () => void store.saveSettings({ dndUntil: new Date(Date.now() + 3650 * 86_400_000).toISOString() }).catch(() => {}) },
    'sep',
    { label: tr('notifications.dndSchedule'), icon: 'calendar', run: onSettings },
  ];
}

/** The notification center: slides over the trailing side from the footer bell (⇧⌘N). */
export function NoticeCenter({ client, onOpen, onSettings }: { client: SessionClient; onOpen: (place: string, id?: string) => void; onSettings: () => void }) {
  const store = noticeStoreFor(client);
  const snap = useNotices(store);
  const cardMenu = useCardMenu(store, (p, id) => { store.open(false); onOpen(p, id); }, onSettings);
  const toolMenu = useMenu();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (!snap.centerOpen) return; const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); store.open(false); } }; window.addEventListener('keydown', key); ref.current?.focus(); return () => window.removeEventListener('keydown', key); }, [snap.centerOpen]);
  const groups = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
    const visible = snap.notices.filter(n => n.state !== 'withdrawn');
    const needs = visible.filter(waitsForYou);
    const rest = visible.filter(n => !waitsForYou(n));
    return [
      { key: 'needs', label: tr('notifications.needsYou'), list: needs },
      { key: 'today', label: tr('notifications.today'), list: rest.filter(n => dayOf(n.createdAt) >= today) },
      { key: 'yesterday', label: tr('notifications.yesterday'), list: rest.filter(n => dayOf(n.createdAt) >= yesterday && dayOf(n.createdAt) < today) },
      { key: 'earlier', label: tr('notifications.earlier'), list: rest.filter(n => dayOf(n.createdAt) < yesterday) },
    ].filter(g => g.list.length);
  }, [snap.notices]);
  if (!snap.centerOpen) return null;
  const quiet = dndActive(snap.settings);
  return <aside ref={ref} tabIndex={-1} className="notice-center" aria-label={tr('notifications.title')}>
    <header className="notice-center-head">
      <h2>{tr('notifications.title')}</h2>
      <button type="button" className="tool" aria-pressed={quiet} aria-label={quiet ? tr('notifications.dndOn') : tr('notifications.dnd')} title={quiet ? tr('notifications.dndOn') : tr('notifications.dnd')} onClick={e => toolMenu.at(e, dndItems(store, snap.settings, onSettings))}><UiIcon name={quiet ? 'bell-off' : 'moon'} size={15}/></button>
      <button type="button" className="tool" aria-label={tr('notifications.more2')} title={tr('notifications.more2')} onClick={e => toolMenu.at(e, [
        { label: tr('notifications.markAllAsRead'), icon: 'check', run: () => void store.markAllRead().catch(() => {}) },
        'sep',
        { label: tr('notifications.settings'), icon: 'gear', run: () => { store.open(false); onSettings(); } },
      ])}><UiIcon name="more" size={15}/></button>
      <button type="button" className="tool" aria-label={tr('notifications.close')} title={tr('notifications.closeEsc')} onClick={() => store.open(false)}><UiIcon name="close" size={14}/></button>
    </header>
    {quiet && <p className="notice-dnd-line"><UiIcon name="moon" size={12}/> {tr('notifications.dndLine')}</p>}
    {!groups.length ? <div className="notice-empty"><UiIcon name="bell" size={22}/><p>{tr('notifications.empty')}</p></div>
      : groups.map(g => <section key={g.key} className="notice-group" aria-label={g.label}><h3>{g.label}</h3><ul>{g.list.map(n => <NoticeCard key={n.id} client={client} store={store} notice={n} mode="row" onOpen={(p, id) => { store.open(false); onOpen(p, id); }} onContext={cardMenu.open}/>)}</ul></section>)}
    <p className="notice-keep fine-print">{tr('notifications.keepLine')}</p>
    <ContextMenu menu={cardMenu.menu} onClose={cardMenu.close}/>
    <ContextMenu menu={toolMenu.menu} onClose={toolMenu.close}/>
  </aside>;
}

/** The footer bell: a badge only when something waits for you; ⇧⌘N opens the center. */
export function NoticeBell({ client }: { client: SessionClient }) {
  const store = noticeStoreFor(client);
  const snap = useNotices(store);
  useEffect(() => { void store.start(); }, [store]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n') { e.preventDefault(); store.toggle(); } }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [store]);
  const waiting = snap.notices.filter(waitsForYou).length;
  const quiet = dndActive(snap.settings);
  const label = waiting ? tr('notifications.bellWaiting', { n: String(waiting) }) : tr('notifications.title');
  return <button type="button" className="status-item statusbar-button notice-bell" data-notice-place="footer:notifications" aria-pressed={snap.centerOpen} aria-label={label} title={`${label} (⇧⌘N)`} onClick={() => store.toggle()}>
    <UiIcon name={quiet ? 'bell-off' : 'bell'} size={13}/>{waiting > 0 && <span className="notice-badge">{waiting > 9 ? '9+' : waiting}</span>}
  </button>;
}

/** A page of Girru sends a card: `const notify = useNotify(client); notify({title, kind, payload})`. */
export function useNotify(client: SessionClient) {
  const store = noticeStoreFor(client);
  return (card: Parameters<NoticeStore['send']>[0]) => store.send({ source: 'system', ...card });
}

const POSITION_LABEL: Record<CardPosition, string> = { 'top-left': 'notifications.posTopLeft', 'top-center': 'notifications.posTopCenter', 'top-right': 'notifications.posTopRight', 'bottom-left': 'notifications.posBottomLeft', 'bottom-center': 'notifications.posBottomCenter', 'bottom-right': 'notifications.posBottomRight' };

/** Settings › General › Notifications (board NT5): where cards appear, quiet hours, sound, senders, Touch ID. */
export function NoticeSettingsPanel({ client }: { client: SessionClient }) {
  const store = noticeStoreFor(client);
  const snap = useNotices(store);
  useEffect(() => { void store.start(); }, [store]);
  const s = snap.settings;
  const [problem, setProblem] = useState('');
  const save = (change: Partial<NoticeSettings>) => { setProblem(''); void store.saveSettings(change).catch(() => setProblem(tr('notifications.notSaved'))); };
  const [preview, setPreview] = useState<CardPosition | null>(null);
  const shownPlace = placeFor(preview ?? s.cardPosition, rtl());
  const senders = useMemo(() => [...new Set([...snap.notices.map(n => n.source).filter(x => x !== 'system:computers'), ...s.mutedSources])].slice(0, 30), [snap.notices, s.mutedSources]);
  const desktop = typeof window !== 'undefined' && !!(window as unknown as { dproApp?: { confirmTouchId?: unknown } }).dproApp?.confirmTouchId;
  return <>
    <PreferenceGroup title={tr('notifications.cardsTitle')} note={problem || undefined}>
      <div className="preference-row notice-position-row"><div className="preference-label"><strong>{tr('notifications.whereCardsAppear')}</strong><small>{rtl() ? tr('notifications.mirroredHint') : tr('notifications.whereHint')}</small></div>
        <span className="notice-position-pick">
          <span className="notice-screen" aria-hidden="true"><span className={`notice-sample at-${shownPlace}`}><UiIcon name="bell" size={9}/><i/></span></span>
          <span className="notice-position-grid" role="radiogroup" aria-label={tr('notifications.whereCardsAppear')}>
            {CARD_POSITIONS.map(p => <button key={p} type="button" role="radio" aria-checked={s.cardPosition === p} aria-label={tr(POSITION_LABEL[p])} title={tr(POSITION_LABEL[p])} onMouseEnter={() => setPreview(p)} onMouseLeave={() => setPreview(null)} onFocus={() => setPreview(p)} onBlur={() => setPreview(null)} onClick={() => save({ cardPosition: p })}><span className={`notice-dot at-${p}`}/></button>)}
          </span>
        </span>
      </div>
      <PreferenceRow title={tr('notifications.dnd')} description={tr('notifications.dndHint')} icon="moon">
        <span className="notice-dnd-control">{s.dndEnabled && <span className="notice-dnd-times"><input type="time" aria-label={tr('notifications.dndFrom')} value={s.dndStart} onChange={e => e.target.value && save({ dndStart: e.target.value })}/><span aria-hidden="true">–</span><input type="time" aria-label={tr('notifications.dndTo')} value={s.dndEnd} onChange={e => e.target.value && save({ dndEnd: e.target.value })}/></span>}
          <input type="checkbox" role="switch" aria-label={tr('notifications.dnd')} checked={s.dndEnabled} onChange={e => save({ dndEnabled: e.target.checked })}/></span>
      </PreferenceRow>
      <PreferenceRow title={tr('notifications.sound')} description={tr('notifications.soundHint')} icon="speaker"><input type="checkbox" role="switch" aria-label={tr('notifications.sound')} checked={s.channelSound} onChange={e => save({ channelSound: e.target.checked })}/></PreferenceRow>
      {desktop && <PreferenceRow title={tr('notifications.touchIdJoin')} description={tr('notifications.touchIdJoinHint')} icon="lock"><input type="checkbox" role="switch" aria-label={tr('notifications.touchIdJoin')} checked={s.touchIdJoin} onChange={e => save({ touchIdJoin: e.target.checked })}/></PreferenceRow>}
    </PreferenceGroup>
    {senders.length > 0 && <PreferenceGroup title={tr('notifications.from')} note={tr('notifications.fromHint')}>
      {senders.map(src => <SenderRow key={src} source={src} on={!s.mutedSources.includes(src)} onChange={on => save({ mutedSources: on ? s.mutedSources.filter(x => x !== src) : [...s.mutedSources, src] })}/>)}
    </PreferenceGroup>}
  </>;
}

function SenderRow({ source, on, onChange }: { source: string; on: boolean; onChange: (on: boolean) => void }) {
  const name = useSourceName(source);
  return <div className="preference-row notice-sender"><div className="preference-label notice-sender-name"><SourceMark source={source} size={14}/><strong>{name}</strong></div><div className="preference-control"><input type="checkbox" role="switch" aria-label={name} checked={on} onChange={e => onChange(e.target.checked)}/></div></div>;
}
