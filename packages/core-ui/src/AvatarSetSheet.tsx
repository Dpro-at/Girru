// AVATAR-SETS-01 (boards AS1–AS4): one Store card per avatar set, and the sheet that opens from it.
// The owner picks a character, then a skin where that character has skins, sees what it can do, and
// gets only that one choice (a ready 3D file with its skin and moves). The same sheet opens from the
// Store (main button Get) and from Settings › Avatar (main button Use for <agent>).
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import { IconButton, useMenu, ContextMenu } from './desktop-ui';
import { tr } from './i18n';
import { AVATAR_SETS_PATH, avatarSetInstallPath, avatarSetJobPath, avatarSetPicturePath, avatarSetPreviewPath } from './avatar-sets-contract.js';
import type { AvatarSet, AvatarSetCharacter, AvatarSetError, AvatarSetJob, AvatarSetLicence, AvatarSetOption } from './avatar-sets-contract.js';

const ERROR_KEY: Record<AvatarSetError, string> = {
  offline: 'avatar-sets.errOffline', store_unavailable: 'avatar-sets.errStore', file_mismatch: 'avatar-sets.errMismatch', too_large: 'avatar-sets.errTooLarge',
  no_space: 'avatar-sets.errNoSpace', too_old: 'avatar-sets.errTooOld', not_allowed: 'avatar-sets.errNotAllowed', genvr_missing: 'avatar-sets.errGenvr',
  not_found: 'avatar-sets.errNotFound', busy: 'avatar-sets.errBusy',
};
const LICENCE_KEY: Record<AvatarSetLicence, string> = {
  'CC0-1.0': 'avatar-sets.licenceText', 'CC-BY-4.0': 'avatar-sets.licenceCredit', 'own-art': 'avatar-sets.licenceOwn', 'private-preview': 'avatar-sets.licencePreview',
};
export const avatarSetError = (code: string | undefined) => tr(ERROR_KEY[code as AvatarSetError] ?? 'avatar-sets.errStore');
const megabytes = (bytes: number) => `${Math.max(0.1, Math.round(bytes / 104857.6) / 10)} MB`;
export const characterLabel = (c: Pick<AvatarSetCharacter, 'name' | 'gender'>) => c.gender ? `${c.name} (${c.gender})` : c.name;
/** "4 characters · 5 skins · 20 choices" (skins only when the set has them). */
export function setCounts(set: AvatarSet) {
  const styles = new Set(set.characters.flatMap(c => c.styles.map(s => s.id))).size;
  return styles ? tr('avatar-sets.countsStyles', { characters: String(set.characters.length), styles: String(styles), choices: String(set.options.length) })
    : tr('avatar-sets.counts', { characters: String(set.characters.length), choices: String(set.options.length) });
}
export const optionOf = (set: AvatarSet, character: string, style: string | null) => set.options.find(o => o.character === character && o.style === style) ?? null;
export const choiceName = (set: AvatarSet, o: AvatarSetOption) => {
  const c = set.characters.find(k => k.id === o.character), s = c?.styles.find(k => k.id === o.style);
  return [c ? characterLabel(c) : o.character, s?.name].filter(Boolean).join(' · ');
};

/** Every avatar set in the Store (Store › Avatars, Settings › Avatar › Sets). */
export function useAvatarSets(client: SessionClient, active: boolean, refresh = 0) {
  const [sets, setSets] = useState<AvatarSet[] | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    void client.request({ method: 'GET', path: AVATAR_SETS_PATH } as never).then(r => {
      if (!alive) return;
      // Older engines do not provide the optional 3D catalogue.
      if (r.status !== 200) { setFailed(r.status !== 404); setSets([]); return; }
      setFailed(false); setSets(((r.body as { items?: AvatarSet[] }).items) ?? []);
    }, () => { if (alive) { setFailed(true); setSets([]); } });
    return () => { alive = false; };
  }, [client, active, refresh]);
  return { sets, failed };
}

const pictures = new Map<string, string>();
/** A picture of a set (cover, a character, a skin), read once through the local bridge. */
export function useSetPicture(client: SessionClient, set: string, picture: string | undefined) {
  const key = picture ? `${set}/${picture}` : '';
  const [url, setUrl] = useState<string | null>(key ? pictures.get(key) ?? null : null);
  useEffect(() => {
    if (!key || !picture) { setUrl(null); return; }
    if (pictures.has(key)) { setUrl(pictures.get(key)!); return; }
    let alive = true;
    void client.request({ method: 'GET', path: avatarSetPicturePath(set, picture) } as never).then(r => {
      const b = r.body as { type?: string; data?: string };
      if (r.status === 200 && b?.type && b.data) { const u = `data:${b.type};base64,${b.data}`; pictures.set(key, u); if (alive) setUrl(u); }
    }, () => {});
    return () => { alive = false; };
  }, [client, key]);
  return url;
}
function Picture({ client, set, picture, className }: { client: SessionClient; set: string; picture: string | undefined; className: string }) {
  const url = useSetPicture(client, set, picture);
  return url ? <img className={className} src={url} alt="" draggable={false} /> : <span className={`${className} as-pic-empty`}><UiIcon name="cube" size={18} /></span>;
}

const MAIN_MOVES = ['Idle', 'Walk', 'Run'];
type PreviewState = { state: 'loading' } | { state: 'ready'; clips: string[] } | { state: 'off' } | { state: 'no-move' };

/**
 * AS2: the moving preview. The set window reads the chosen option's file from the Store and hands its bytes to
 * GenVR's avatar frame, which converts it as an import does and plays GenVR's own moves (the ones it uses in
 * worlds). Until GenVR is ready, or without GenVR, the still picture stays.
 */
function useFilePreview(client: SessionClient, set: AvatarSet, option: AvatarSetOption, name: string) {
  const frame = useRef<HTMLIFrameElement>(null);
  const channel = useRef(typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random()).slice(2));
  const [preview, setPreview] = useState<PreviewState>({ state: 'loading' });
  const post = (value: Record<string, unknown>, transfer?: Transferable[]) => frame.current?.contentWindow?.postMessage({ type: 'dpro-avatar', channel: channel.current, ...value }, window.location.origin, transfer ?? []);
  useEffect(() => {
    let alive = true, ready = false, bytes: ArrayBuffer | null = null;
    setPreview({ state: 'loading' });
    const hand = () => { if (ready && bytes) { post({ operation: 'file', data: bytes, name }, [bytes]); bytes = null; } };
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== window.location.origin || event.data?.type !== 'dpro-avatar' || event.data.channel !== channel.current) return;
      const op = event.data.operation;
      if (op === 'ready') { ready = true; hand(); }
      else if (op === 'mounted' && Array.isArray(event.data.clips)) setPreview({ state: 'ready', clips: event.data.clips.filter((c: unknown) => typeof c === 'string') });
      else if (op === 'unavailable') setPreview({ state: 'off' });
      // GenVR is there but could not turn this file into a moving body (e.g. its bones do not match).
      else if (op === 'failed') setPreview({ state: 'no-move' });
    };
    window.addEventListener('message', receive);
    const timer = setTimeout(() => setPreview(p => p.state === 'loading' ? { state: 'off' } : p), 30000);
    void client.request({ method: 'GET', path: avatarSetPreviewPath(set.id, option.id) } as never).then(r => {
      const b = r.body as { data?: string };
      if (!alive) return;
      if (r.status !== 200 || typeof b?.data !== 'string') { setPreview({ state: 'off' }); return; }
      const raw = atob(b.data), out = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
      bytes = out.buffer; hand();
    }, () => { if (alive) setPreview({ state: 'off' }); });
    return () => { alive = false; clearTimeout(timer); window.removeEventListener('message', receive); };
  }, [set.id, option.id]);
  const play = (clip: string) => post({ operation: 'play', clip });
  const turn = (degrees: number) => post({ operation: 'turn', degrees });
  return { frame, channel: channel.current, preview, play, turn };
}

/** AS1: the card of one set. */
export function AvatarSetCard({ client, set, onOpen, selected }: { client: SessionClient; set: AvatarSet; onOpen: () => void; selected?: boolean }) {
  return <button type="button" className="as-card" aria-pressed={selected || undefined} onClick={onOpen} title={set.summary}>
    <Picture client={client} set={set.id} picture={set.cover} className="as-card-cover" />
    <span className="as-card-text"><b>{set.name}</b><small>{tr('avatar-sets.byMaker', { maker: set.maker })}</small><small>{setCounts(set)}</small>
      {set.abilities.bodyMoves && <span className="as-tag">{tr('avatar-sets.movesItsBody')}</span>}</span>
  </button>;
}

type Busy = { state: 'working'; job: string; step: AvatarSetJob } | { state: 'failed'; code: string } | null;

/** AS2: the set sheet. `agent` set → "Use for <agent>"; none → "Get" (adds it to the owner's avatars). */
type AgentRef = { id: string; name: string };
export function AvatarSetSheet({ client, set, agent: fixed, useName, agents, inUse, onClose, onDone }: {
  client: SessionClient; set: AvatarSet;
  /** Settings › Avatar: the agent is fixed. */
  agent?: AgentRef | null;
  /** GenVR › Change: who the choice is for. It is added to the avatars and handed back; no agent changes in Settings. */
  useName?: string;
  /** Store: the owner picks which agent uses the choice (or none: only add it to the avatars). */
  agents?: readonly (AgentRef & { main?: boolean })[];
  inUse?: string | null;
  onClose: () => void;
  /** Called when a choice is in: the words for the notice, and for Use for… the agent and its previous avatar (Undo). */
  onDone: (result: { text: string; libraryId: string; usedBy?: { agentId: string; previous: string | null } }) => void;
}) {
  const first = set.options[0];
  const [character, setCharacter] = useState(first.character);
  const char = set.characters.find(c => c.id === character) ?? set.characters[0];
  const [style, setStyle] = useState<string | null>(first.style);
  const option = optionOf(set, char.id, style) ?? set.options.find(o => o.character === char.id) ?? first;
  const [busy, setBusy] = useState<Busy>(null);
  const [picked, setPicked] = useState<AgentRef | null | undefined>(undefined);
  const agent: AgentRef | null = fixed ?? (picked !== undefined ? picked : agents?.find(a => a.main) ?? agents?.[0] ?? null);
  const done = useRef(onClose); done.current = () => { if (busy?.state === 'working') void cancel(); onClose(); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.dk-menu')) { e.preventDefault(); e.stopPropagation(); done.current(); } };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  const cancelled = useRef(false), list = useRef<HTMLDivElement>(null);
  const { menu, at, close } = useMenu();
  const installed = set.installed?.find(i => i.option === option.id) ?? null;
  const name = choiceName(set, option);
  const pick = (c: AvatarSetCharacter) => {
    setCharacter(c.id);
    // A skin keeps its place when the next character has it too; otherwise the character's first.
    setStyle(c.styles.some(s => s.id === style) ? style : c.styles[0]?.id ?? null);
    if (busy?.state === 'failed') setBusy(null);
  };
  const onListKey = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const i = set.characters.findIndex(c => c.id === char.id), next = set.characters[(i + (e.key === 'ArrowDown' ? 1 : set.characters.length - 1)) % set.characters.length];
    pick(next);
    list.current?.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.focus();
  };
  const onSkinKey = (e: ReactKeyboardEvent) => {
    if ((e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') || !char.styles.length) return;
    e.preventDefault();
    const i = char.styles.findIndex(s => s.id === style), n = char.styles.length;
    setStyle(char.styles[(i + (e.key === 'ArrowRight' ? 1 : n - 1)) % n].id);
  };

  async function get() {
    // Already here: GenVR only needs to know which one.
    if (useName && installed) { onDone({ text: tr('avatar-sets.nowUses', { agent: useName, name }), libraryId: installed.libraryId }); return; }
    cancelled.current = false;
    let job: string;
    try {
      const r = await client.request({ method: 'POST', path: avatarSetInstallPath(set.id, option.id), body: agent ? { agentId: agent.id } : {} } as never);
      const b = r.body as { job?: string; code?: string };
      if ((r.status !== 200 && r.status !== 202) || !b.job) { setBusy({ state: 'failed', code: b.code ?? 'store_unavailable' }); return; }
      job = b.job;
    } catch { setBusy({ state: 'failed', code: 'offline' }); return; }
    setBusy({ state: 'working', job, step: { state: 'downloading', received: 0, total: option.size } });
    for (let n = 0; n < 600 && !cancelled.current; n++) {
      await new Promise(r => setTimeout(r, 600));
      let j: AvatarSetJob | { code?: string };
      try { j = (await client.request({ method: 'GET', path: avatarSetJobPath(job) } as never)).body as AvatarSetJob; } catch { continue; }
      if (!('state' in j)) { setBusy({ state: 'failed', code: j.code ?? 'store_unavailable' }); return; }
      if (j.state === 'done') {
        setBusy(null);
        onDone({ text: agent || useName ? tr('avatar-sets.nowUses', { agent: agent?.name ?? useName!, name }) : tr('avatar-sets.added', { name }), libraryId: j.libraryId, ...(j.usedBy ? { usedBy: j.usedBy } : {}) });
        return;
      }
      if (j.state === 'failed') { setBusy({ state: 'failed', code: j.code }); return; }
      if (j.state === 'cancelled') { setBusy(null); return; }
      setBusy({ state: 'working', job, step: j });
    }
    if (!cancelled.current) setBusy({ state: 'failed', code: 'store_unavailable' });
  }
  async function cancel() {
    if (busy?.state !== 'working') return;
    cancelled.current = true;
    try { await client.request({ method: 'POST', path: avatarSetJobPath(busy.job), body: { action: 'cancel' } } as never); } catch { /* the job ends by itself */ }
    setBusy(null);
  }

  const step = busy?.state === 'working' ? busy.step : null;
  const percent = step?.state === 'downloading' && step.total ? Math.round(step.received / step.total * 100) : null;
  const usedHere = !!(agent || useName) && !!installed && inUse === installed.libraryId;
  const mainLabel = step ? (step.state === 'checking' ? tr('avatar-sets.checking') : step.state === 'installing' ? tr('avatar-sets.installing') : tr('avatar-sets.downloading'))
    : usedHere ? tr('avatar-sets.inUse') : agent || useName ? tr('avatar-sets.useFor', { name: agent?.name ?? useName! }) : installed ? tr('avatar-sets.inYourAvatars') : tr('avatar-sets.get');
  const mainOff = !!step || usedHere || (!agent && !useName && !!installed);
  const defaults = option.moves ? [option.moves.idle, option.moves.walk, option.moves.run] : [];
  const moves = [...defaults, ...option.clips.filter(clip => !defaults.includes(clip))];
  const ability = set.abilities.expressions ? (set.abilities.bodyMoves ? 'Body moves · Expressions and speech' : 'Head only · Expressions and speech') : set.abilities.bodyMoves ? tr('avatar-sets.abilityBody') : tr('avatar-sets.abilityNone');
  const more = (e: Parameters<typeof at>[0]) => at(e, [
    { label: tr('avatar-sets.openSource'), icon: 'open', run: () => { window.open(set.source.url, '_blank', 'noopener'); } },
    { label: tr('avatar-sets.licence'), icon: 'info', run: () => setLicence(true) },
  ]);
  const [licence, setLicence] = useState(false);
  const live = useFilePreview(client, set, option, name);
  const [clip, setClip] = useState('Idle');
  useEffect(() => setClip('Idle'), [option.id]);
  const liveClips = live.preview.state === 'ready' ? live.preview.clips : [];
  const mainMoves = MAIN_MOVES.filter(m => liveClips.includes(m)), otherMoves = liveClips.filter(m => !MAIN_MOVES.includes(m));
  const playMove = (m: string) => { setClip(m); live.play(m); };
  const moreMoves = (e: Parameters<typeof at>[0]) => at(e, otherMoves.map(m => ({ label: m, checked: m === clip, run: () => playMove(m) })));
  const choose = (e: Parameters<typeof at>[0]) => at(e, [
    ...(agents ?? []).map(a => ({ label: a.name, icon: 'person' as const, checked: a.id === agent?.id, run: () => setPicked({ id: a.id, name: a.name }) })),
    'sep' as const,
    { label: tr('avatar-sets.noAgent'), checked: !agent, run: () => setPicked(null) },
  ]);

  const host = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('.app-shell');
  const win = <div className="avg-scrim as-scrim" data-window={host ? true : undefined} onMouseDown={e => { if (e.target === e.currentTarget) done.current(); }}>
    <section className="as-win" role="dialog" aria-modal="true" aria-label={set.name}>
      <header className="as-head"><b>{set.name}</b><small>{tr('avatar-sets.byMakerLong', { maker: set.maker })}</small><span className="as-spacer" />
        <IconButton icon="more" label={tr('avatar-sets.more')} onClick={more} /><IconButton icon="close" label={tr('avatar-sets.close')} onClick={() => done.current()} /></header>
    <div className="as-sheet" onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !mainOff) { e.preventDefault(); void get(); } }}>
      {licence && <p className="as-licence" role="note">{tr(LICENCE_KEY[set.license], { maker: set.source.designer })}</p>}
      <div className="as-body">
        <div className="as-chars" role="listbox" aria-label={tr('avatar-sets.characters')} ref={list} onKeyDown={onListKey}>
          {set.characters.map(c => <button key={c.id} type="button" role="option" data-id={c.id} aria-selected={c.id === char.id} tabIndex={c.id === char.id ? 0 : -1} className="as-char" title={characterLabel(c)} onClick={() => pick(c)}>
            <Picture client={client} set={set.id} picture={c.thumb} className="as-char-pic" />
            <span><b>{characterLabel(c)}</b><small>{c.styles.length ? tr('avatar-sets.nStyles', { count: String(c.styles.length) }) : tr('avatar-sets.oneStyle')}</small></span>
          </button>)}
        </div>
        <div className="as-stage">
          <div className="as-view" data-state={live.preview.state}>
            {live.preview.state !== 'ready' && <Picture client={client} set={set.id} picture={char.styles.find(s => s.id === style)?.thumb ?? char.thumb} className="as-view-pic" />}
            <iframe key={option.id} ref={live.frame} title={tr('avatar-sets.preview3d', { name })} className="as-view-frame" src={`/genvr/avatar.html#${live.channel}`} sandbox="allow-scripts allow-same-origin" tabIndex={-1} />
            {live.preview.state === 'ready' && <span className="as-view-turn">
              <IconButton icon="rotate-left" label={tr('avatar-sets.turnLeft')} onClick={() => live.turn(-30)} />
              <IconButton icon="rotate-right" label={tr('avatar-sets.turnRight')} onClick={() => live.turn(30)} /></span>}
            <small className="as-view-note">{live.preview.state === 'loading' ? tr('avatar-sets.previewLoading') : live.preview.state === 'off' ? tr('avatar-sets.previewOff') : live.preview.state === 'no-move' ? tr('avatar-sets.previewNoMove') : tr('avatar-sets.previewMoves')}</small></div>
          <div className="as-controls">
            {char.styles.length > 0 && <div className="as-row"><span className="as-label">{tr('avatar-sets.skin')}</span>
              <span className="as-skins" role="radiogroup" aria-label={tr('avatar-sets.skin')} onKeyDown={onSkinKey}>
                {char.styles.map(s => <button key={s.id} type="button" role="radio" aria-checked={s.id === style} tabIndex={s.id === style ? 0 : -1} className="as-skin" title={s.name} aria-label={s.name} onClick={() => setStyle(s.id)}>
                  <Picture client={client} set={set.id} picture={s.thumb} className="as-skin-pic" /></button>)}
              </span><small className="as-skin-name">{char.styles.find(s => s.id === style)?.name}</small></div>}
            <div className="as-row"><span className="as-label">{tr('avatar-sets.moves')}</span>
              {liveClips.length ? <span className="as-move-row">
                <span className="dk-segmented" role="radiogroup" aria-label={tr('avatar-sets.moves')}>{mainMoves.map(m => <button key={m} type="button" role="radio" aria-checked={m === clip} onClick={() => playMove(m)}>{m}</button>)}</span>
                {otherMoves.length > 0 && <button type="button" className="as-more-moves" aria-pressed={otherMoves.includes(clip) || undefined} onClick={moreMoves}>{otherMoves.includes(clip) ? clip : tr('avatar-sets.moreMoves')}<UiIcon name="chevron-down" size={12} /></button>}
                <small className="as-moves">{tr('avatar-sets.nMoves', { count: String(liveClips.length) })}</small></span>
              : <small className="as-moves">{moves.join(' · ')}</small>}</div>
            <p className="as-ability"><UiIcon name={set.abilities.bodyMoves ? 'person' : 'info'} size={14} />{ability}</p>
          </div>
        </div>
      </div>
    </div>
      <footer className="as-foot">

    {busy?.state === 'failed' ? <span className="as-error" role="alert"><UiIcon name="alert" size={14} />{avatarSetError(busy.code)}</span>
      : step ? <span className="as-progress" role="status">{tr('avatar-sets.gettingName', { name })}{percent !== null && <span className="as-bar" aria-hidden="true"><i style={{ inlineSize: `${percent}%` }} /></span>}</span>
      : <span className="as-note">{tr('avatar-sets.oneFile', { name, size: megabytes(option.size) })}</span>}
    <span className="as-spacer" />
    {agents && !step && <button type="button" className="as-for" title={tr('avatar-sets.chooseAgent')} onClick={choose}><UiIcon name="person" size={14} />{agent ? agent.name : tr('avatar-sets.noAgentShort')}<UiIcon name="chevron-down" size={12} /></button>}
    {step && <button type="button" onClick={() => void cancel()}>{tr('avatar-sets.cancel')}</button>}
    <button type="button" className="primary" disabled={mainOff} title="⌘↩" onClick={() => void get()}>{busy?.state === 'failed' ? tr('avatar-sets.tryAgain') : mainLabel}</button>
      </footer>
    </section>
    {menu && <ContextMenu menu={menu} onClose={close} />}
  </div>;
  return host ? createPortal(win, host) : win;
}
