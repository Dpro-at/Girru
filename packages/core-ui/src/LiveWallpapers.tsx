// Live wallpapers in GenVR › My work (boards Y1–Y6 and L6): the cards, what the chosen one can do, its settings and the full
// size picture. Making one, choosing its view and getting GenVR: WallpaperMake.tsx.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ContextMenu, IconButton, Popover, useMenu } from './desktop-ui';
import type { MenuItem } from './desktop-ui';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import type { UiIconName } from './ui-icons';
import { tr } from './i18n';
import { sizeWords } from './DownloadsPlace';
import { useWallpapers } from './wallpapers';
import { WALLPAPER_CITIES, WEATHER_CREDIT, wallpaperCity, wallpaperFile, wallpaperPage, wallpaperSettings } from './wallpapers-contract.js';
import type { ReadyWallpaper, Wallpaper, WallpaperSettings, WallpaperWorld } from './wallpapers-contract.js';

/** The running room itself. A changed setting only changes the part after #, so nothing loads again. */
export function LiveRoom({ id, settings, title, boxed, play = null }: { id: string; /** A painted room: a closed box, also after it leaves its page. */ boxed: boolean; settings: WallpaperSettings; title: string; play?: [string, number] | null }) {
  const frame = useRef<HTMLIFrameElement>(null), first = useRef(wallpaperPage(id, settings, play)), page = wallpaperPage(id, settings, play), shown = useRef('');
  useEffect(() => { if (shown.current && shown.current !== page) { shown.current = page; frame.current?.contentWindow?.location.replace(page); } }, [page]);
  // Depth: the room takes no mouse itself, so it is told where the pointer stands over it.
  const deep = settings.view === 'still' && settings.depth === 'pointer';
  useEffect(() => {
    if (!deep) return;
    const move = (e: PointerEvent) => {
      const f = frame.current, b = f?.getBoundingClientRect(); if (!f || !b?.width) return;
      const over = e.clientX >= b.left && e.clientX < b.right && e.clientY >= b.top && e.clientY < b.bottom;
      const at = over ? (e.clientX - b.left) / b.width * 2 - 1 : 0, w = f.contentWindow as (Window & { girruPointer?: (x: number) => void }) | null;
      // A world of GenVR is our own page. A painted room is a closed box: it only gets the number.
      try { w?.girruPointer?.(at); } catch { w?.postMessage({ girruPointer: at }, '*'); }
    };
    window.addEventListener('pointermove', move); return () => window.removeEventListener('pointermove', move);
  }, [deep]);
  return <iframe ref={frame} className="wp-room" sandbox={boxed ? 'allow-scripts' : undefined} src={first.current} title={title} tabIndex={-1} onLoad={() => { if (shown.current !== page) { shown.current = page; frame.current?.contentWindow?.location.replace(page); } }}/>;
}

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; name: string; icon: UiIconName }[]; onChange: (v: T) => void }) {
  return <div className="dk-segmented wp-choice" role="radiogroup" aria-label={label}>{options.map(o => <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)}><UiIcon name={o.icon} size={14}/>{o.name}</button>)}</div>;
}
function Row({ icon, name, note, children }: { icon: UiIconName; name: string; note?: string; children: ReactNode }) {
  return <div className="wp-row"><UiIcon name={icon} size={15}/><span>{name}{note && <small>{note}</small>}</span>{children}</div>;
}
function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return <label className="switch"><input type="checkbox" role="switch" aria-label={label} checked={on} onChange={e => onChange(e.target.checked)}/><span/></label>;
}

function City({ settings, onChange }: { settings: WallpaperSettings; onChange: (city: string) => void }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(''), now = wallpaperCity(settings), here = wallpaperCity({ ...settings, city: null });
  const all = Object.keys(WALLPAPER_CITIES), q = text.trim().toLowerCase(), shown = q ? all.filter(c => c.toLowerCase().includes(q)) : [...new Set([now, here, 'Baghdad', 'Vienna', 'Berlin'])];
  const pick = (c: string) => { onChange(c); setOpen(false); setText(''); };
  return <span className="wp-pick"><button type="button" className="wp-pick-button" data-popover-anchor aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(v => !v)}>{now}<UiIcon name="chevron-down" size={12}/></button>
    <Popover open={open} onClose={() => setOpen(false)} label={tr('wallpapers.city')}>
      <label className="dk-search"><UiIcon name="search" size={13}/><input autoFocus value={text} placeholder={tr('wallpapers.typeACity')} aria-label={tr('wallpapers.typeACity')} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && shown[0]) pick(shown[0]); }}/></label>
      <div className="wp-cities" role="listbox" aria-label={tr('wallpapers.city')}>{shown.map(c => <button key={c} type="button" role="option" aria-selected={c === now} onClick={() => pick(c)}><UiIcon name={c === now ? 'check' : 'pin'} size={14}/>{c}</button>)}{!shown.length && <p>{tr('wallpapers.noCity')}</p>}</div>
    </Popover></span>;
}

function ViewChoice({ value, onChange }: { value: WallpaperSettings['view']; onChange: (v: WallpaperSettings['view']) => void }) {
  return <Choice label={tr('wallpapers.picture')} value={value} onChange={onChange} options={[{ id: 'still', name: tr('wallpapers.still'), icon: 'image' }, { id: 'turns', name: tr('wallpapers.turns'), icon: 'rotate-right' }, { id: 'follows', name: tr('wallpapers.followsMe'), icon: 'person' }]}/>;
}

function Settings({ paper, settings, set }: { paper: Wallpaper; settings: WallpaperSettings; set: (change: Partial<WallpaperSettings>) => void }) {
  const has = (g: Wallpaper['settings'][number]) => paper.settings.includes(g), inRoom = (['cat', 'agents', 'me', 'papers'] as const).filter(has);
  const names = { cat: [tr('wallpapers.cat'), 'paw'], agents: [tr('wallpapers.myAgents'), 'users'], me: [tr('wallpapers.myFigure'), 'person'], papers: [tr('wallpapers.paperNotes'), 'note'] } as const;
  const inside = inRoom.length > 0 && <section><h4>{tr(paper.world ? 'wallpapers.inTheWorld' : 'wallpapers.inTheRoom')}</h4>{inRoom.map(g => <Row key={g} icon={names[g][1]} name={names[g][0]}><Switch label={names[g][0]} on={settings[g]} onChange={v => set({ [g]: v })}/></Row>)}</section>;
  return <>
    {paper.world && inside}
    {has('weather') && <section><h4>{tr(paper.world ? 'wallpapers.outside' : 'wallpapers.window')}</h4>
      <Row icon="cloud" name={tr('wallpapers.realTimeAndWeather')} note={settings.real ? undefined : tr('wallpapers.youChoose')}><Switch label={tr('wallpapers.realTimeAndWeather')} on={settings.real} onChange={real => set({ real })}/></Row>
      {settings.real ? <><Row icon="pin" name={tr('wallpapers.city')}><City settings={settings} onChange={city => set({ city })}/></Row>
        <p className="wp-credit"><a href={WEATHER_CREDIT} target="_blank" rel="noreferrer">{tr('wallpapers.weatherFrom')}</a></p></> : <>
        <Choice label={tr('wallpapers.time')} value={settings.time} onChange={time => set({ time })} options={[{ id: 'day', name: tr('wallpapers.day'), icon: 'sun' }, { id: 'sunset', name: tr('wallpapers.sunset'), icon: 'sunset' }, { id: 'night', name: tr('wallpapers.night'), icon: 'moon' }, ...(paper.world ? [{ id: 'built' as const, name: tr('wallpapers.asBuilt'), icon: 'pin' as const }] : [])]}/>
        {settings.time !== 'built' && <Choice label={tr('wallpapers.weather')} value={settings.weather} onChange={weather => set({ weather })} options={[{ id: 'clear', name: tr('wallpapers.clear'), icon: 'sparkle' }, { id: 'rain', name: tr('wallpapers.rain'), icon: 'rain' }, { id: 'snow', name: tr('wallpapers.snow'), icon: 'snow' }]}/>}</>}
    </section>}
    {!paper.world && inside}
    {(has('view') || has('depth')) && <section><h4>{tr('wallpapers.picture')}</h4>{has('view') && <ViewChoice value={settings.view} onChange={view => set({ view })}/>}
      {settings.view === 'still' && <>
        <Row icon="cube" name={tr('wallpapers.depth')} note={tr('wallpapers.depthNote')}>{null}</Row>
        <Choice label={tr('wallpapers.depth')} value={settings.depth} onChange={depth => set({ depth })} options={[{ id: 'off', name: tr('wallpapers.depthOff'), icon: 'stop' }, { id: 'pointer', name: tr('wallpapers.depthPointer'), icon: 'pointer' }]}/>
        {has('view') && <Row icon="frame" name={tr('wallpapers.frame')} note={tr('wallpapers.frameNote')}><Switch label={tr('wallpapers.frame')} on={settings.frame} onChange={frame => set({ frame })}/></Row>}</>}
    </section>}
    {has('feel') && <section><h4>{tr('wallpapers.feel')}</h4><Choice label={tr('wallpapers.feel')} value={settings.feel} onChange={feel => set({ feel })} options={[{ id: 'calm', name: tr('wallpapers.calm'), icon: 'leaf' }, { id: 'normal', name: tr('wallpapers.normal'), icon: 'pulse' }, { id: 'lively', name: tr('wallpapers.lively'), icon: 'bolt' }]}/></section>}
  </>;
}

/** What a wallpaper can do: real small pictures of the running room. A click plays one in the picture above. */
function Features({ paper, playing, onPlay, row }: { paper: Wallpaper; playing: string | null; onPlay: (id: string) => void; row?: boolean }) {
  return <div className={row ? 'wp-features wp-features-row' : 'wp-features'} role="group" aria-label={tr('wallpapers.whatItCanDo')}>{paper.features.map(f => <button key={f.id} type="button" aria-pressed={playing === f.id} title={f.text || f.name} onClick={() => onPlay(f.id)}>
    <span><img src={wallpaperFile(paper.id, f.shot)} alt={f.alt} loading="lazy"/>{playing === f.id && <em><UiIcon name="play" size={14}/></em>}</span><b>{f.name}</b></button>)}</div>;
}

/** L4, V4: one picture over the whole window; everything on it fades when the mouse rests, Esc goes back. */
function FullSize({ label, onClose, side, low, children }: { label: string; onClose: () => void; side?: ReactNode; low?: ReactNode; children: ReactNode }) {
  const [quiet, setQuiet] = useState(false), back = useRef<HTMLButtonElement>(null), close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    let timer = setTimeout(() => setQuiet(true), 3000); back.current?.focus();
    const wake = () => { setQuiet(false); clearTimeout(timer); timer = setTimeout(() => setQuiet(true), 3000); };
    const key = (e: KeyboardEvent) => { wake(); if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close.current(); } };
    window.addEventListener('pointermove', wake); window.addEventListener('keydown', key, true);
    return () => { clearTimeout(timer); window.removeEventListener('pointermove', wake); window.removeEventListener('keydown', key, true); };
  }, []);
  const host = document.querySelector<HTMLElement>('.app-shell') ?? document.body;
  return createPortal(<div className="wp-full" role="dialog" aria-modal="true" aria-label={label} data-quiet={quiet || undefined}>
    {children}
    {/* The room is only for watching: this layer keeps the mouse for the buttons. */}
    <div className="wp-full-bar"><div><button ref={back} type="button" onClick={onClose}><UiIcon name="arrow-left" size={14}/>{tr('wallpapers.back')}</button><i/>{side}</div>{low}</div>
  </div>, host);
}

/** One card: a finished wallpaper, a world of GenVR that is not used yet, or both. */
export interface WallEntry { id: string; name: string; by: string; paper: Wallpaper | null; world: WallpaperWorld | null }
export const wallCover = (w: Wallpaper) => `${wallpaperFile(w.id, 'cover.jpg')}${w.version ? `?v=${w.version}` : ''}`;

/** What My work, its cards and the panel share. `onEdit` opens the world in the Studio. */
export function useWall(client: SessionClient, active: boolean, onEdit: (id: string) => void) {
  const [{ value, failed, problem, desktop }, c] = useWallpapers(client), menu = useMenu();
  const [pick, setPick] = useState<string | null>(null), [full, setFull] = useState<string | null>(null), [play, setPlay] = useState<{ paper: string; what: [string, number] } | null>(null), presses = useRef(0);
  useEffect(() => { if (active) void c.load(); }, [active, c]);
  const papers = value?.wallpapers ?? [], worlds = value?.worlds ?? [], state = value?.state, me = worlds.length ? client.getSnapshot().user?.name ?? '' : '';
  const entries: WallEntry[] = [
    ...worlds.map(world => ({ id: world.id, name: world.title, by: me, paper: papers.find(w => w.id === world.id) ?? null, world })),
    ...papers.filter(w => !w.world).map(paper => ({ id: paper.id, name: paper.name, by: paper.by, paper, world: null }))];
  // A room that is here and usable stands under Mine; the others, and all of them while the preview is off, wait under Ready to use.
  const offered = value?.ready ?? [], ready = offered.filter(r => !entries.some(e => e.id === r.id)), moving = ready.some(r => ['downloading', 'waiting', 'checking'].includes(r.state));
  useEffect(() => { if (!active || !moving) return; const timer = setInterval(() => { if (!document.hidden) void c.load(); }, 1000); return () => clearInterval(timer); }, [active, moving, c]);
  const canDesktop = desktop?.supported === true;
  const toggle = (id: string) => { if (state?.on === id) c.use(null); else if (canDesktop) c.use(id); };
  const choose = (id: string | null) => { if (id !== pick) setPlay(null); setPick(id); };
  const openFull = (id: string | null) => { setPlay(null); setFull(id); };
  const items = (w: WallEntry): MenuItem[] => [
    ...(w.paper ? [state?.on === w.id ? { label: tr('wallpapers.stop'), icon: 'stop' as const, run: () => toggle(w.id) } : { label: tr('wallpapers.useIt'), icon: 'play' as const, disabled: !canDesktop, run: () => toggle(w.id) }, { label: tr('wallpapers.seeItFullSize'), icon: 'expand' as const, run: () => openFull(w.id) }] : []),
    ...(w.world ? [{ label: tr(w.paper ? 'wallpapers.edit' : 'wallpapers.goOn'), icon: 'pencil' as const, run: () => onEdit(w.id) }] : [])];
  const readyItems = (r: ReadyWallpaper): MenuItem[] => [{ label: tr('wallpapers.seeItFullSize'), icon: 'expand', run: () => openFull(r.id) }];
  return { enabled: state?.enabled === true, ready, /** The Store has rooms, or had one that is here. */ store: offered.length > 0 || papers.some(p => p.store), readyItems, c, value, failed, problem, desktop, state, entries, canDesktop, menu, items, pick, choose, full, openFull, toggle, onEdit, running: state?.on ?? null,
    settingsOf: (id: string) => wallpaperSettings(state?.settings[id]), playIt: (paper: string, id: string) => setPlay({ paper, what: [id, ++presses.current] }), playOf: (id: string) => play?.paper === id ? play.what : null, stopPlay: () => setPlay(null) };
}
export type Wall = ReturnType<typeof useWall>;

const UseButton = ({ wall, id }: { wall: Wall; id: string }) => { const on = wall.running === id; return <button type="button" disabled={!wall.canDesktop && !on} className={on ? undefined : 'primary'} onClick={() => wall.toggle(id)}><UiIcon name={on ? 'stop' : 'play'} size={14}/>{on ? tr('wallpapers.stop') : tr('wallpapers.useIt')}</button>; };

/** A picture of a room that is not here yet. */
function ReadyPicture({ wall, sha, alt = '' }: { wall: Wall; sha: string; alt?: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => { let live = true; setSrc(''); void wall.c.picture(sha).then(s => { if (live) setSrc(s); }); return () => { live = false; }; }, [sha, wall.c]);
  return src ? <img src={src} alt={alt}/> : <i className="wp-blank" aria-hidden="true"/>;
}
export function ReadyCard({ wall, room }: { wall: Wall; room: ReadyWallpaper }) {
  return <button type="button" className="genvr-card" aria-pressed={wall.pick === room.id} onClick={() => wall.choose(room.id)} onDoubleClick={() => wall.openFull(room.id)} onContextMenu={e => { wall.choose(room.id); wall.menu.at(e, wall.readyItems(room)); }}>
    <span className="genvr-pic"><ReadyPicture wall={wall} sha={room.cover}/></span><b>{room.name}</b>{room.by && <small>{tr('wallpapers.by', { name: room.by })}</small>}</button>;
}
const Line = ({ icon, children }: { icon: UiIconName; children: ReactNode }) => <p className="wp-note"><UiIcon name={icon} size={14}/>{children}</p>;
/** A room of the Store in the panel: what it can do, then one button at a time. */
function ReadyInspector({ wall, room }: { wall: Wall; room: ReadyWallpaper }) {
  const [shot, setShot] = useState<string | null>(null), shown = room.features.find(f => f.id === shot), { state } = room, moving = state === 'downloading' || state === 'waiting' || state === 'checking', here = state === 'added';
  useEffect(() => setShot(null), [room.id]);
  const part = { done: sizeWords(room.received).replace(/ MB$/, ''), all: sizeWords(room.size) }, get = () => void wall.c.room(room.id, 'add');
  return <aside className="wp-inspector" aria-label={room.name}>
    <div className="wp-preview"><ReadyPicture wall={wall} sha={shown?.picture ?? room.cover} alt={shown?.alt}/><IconButton icon="expand" label={tr('wallpapers.seeItFullSize')} onClick={() => wall.openFull(room.id)}/></div>
    <header><h3>{room.name}</h3><IconButton icon="more" label={tr('wallpapers.more')} onClick={e => wall.menu.at(e, wall.readyItems(room))}/></header>
    {room.by && <p className="wp-by">{tr('wallpapers.by', { name: room.by })}</p>}
    <div className="wp-settings">
      {room.features.length > 0 && <><h4>{tr('wallpapers.whatItCanDo')}</h4><div className="wp-features" role="group" aria-label={tr('wallpapers.whatItCanDo')}>{room.features.map(f => <button key={f.id} type="button" aria-pressed={shot === f.id} title={f.text || f.name} onClick={() => setShot(shot === f.id ? null : f.id)}><span><ReadyPicture wall={wall} sha={f.picture} alt={f.alt}/></span><b>{f.name}</b></button>)}</div></>}
    </div>
    <div className="wp-state" role="status">
      {state === 'available' && <><Line icon="drive">{part.all}</Line><Line icon="cpu">{tr('wallpapers.restsOnBattery')}</Line></>}
      {moving && <progress max={room.size} value={room.received} aria-label={room.name}/>}
      {state === 'not-here' ? <Line icon="info">{tr('wallpapers.onlyInTheMacApp')}</Line>
        : state === 'failed' ? <Line icon="info">{room.received ? tr('wallpapers.noConnection', { size: sizeWords(room.received) }) : tr('wallpapers.didNotArrive')}</Line>
        : state === 'paused' ? <Line icon="pause">{tr('wallpapers.partHere', { size: sizeWords(room.received) })}</Line>
        : here ? wall.enabled ? <Line icon="check">{tr('wallpapers.onThisComputer')}</Line> : <Row icon="image" name={tr('wallpapers.previewSwitch')}><Switch label={tr('wallpapers.previewSwitch')} on={false} onChange={() => void wall.c.enable(true)}/></Row> : null}
    </div>
    <footer>{moving ? <><span className="wp-part">{tr('wallpapers.partOf', part)}</span><button type="button" className="wp-small" onClick={() => void wall.c.room(room.id, 'stop')}><UiIcon name="close" size={14}/>{tr('wallpapers.cancel')}</button></>
      : state === 'not-here' ? <button type="button" onClick={() => wall.openFull(room.id)}><UiIcon name="expand" size={14}/>{tr('wallpapers.seeItFullSize')}</button>
      : state === 'failed' || state === 'paused' ? <button type="button" onClick={get}><UiIcon name="refresh" size={14}/>{tr('wallpapers.goOn')}</button>
      : here ? <button type="button" disabled><UiIcon name="play" size={14}/>{tr('wallpapers.useIt')}</button>
      : <button type="button" className="primary" onClick={get}><UiIcon name="download" size={14}/>{tr('wallpapers.get')}</button>}</footer>
  </aside>;
}

/** The panel on the right for the chosen wallpaper. */
export function WallInspector({ wall, active }: { wall: Wall; active: boolean }) {
  const [tab, setTab] = useState<{ id: string; at: 'features' | 'settings' } | null>(null), entry = wall.entries.find(w => w.id === wall.pick), paper = entry?.paper, { state, desktop } = wall;
  const room = wall.ready.find(r => r.id === wall.pick); if (!entry && room) return <ReadyInspector wall={wall} room={room}/>;
  if (!entry || !paper || !state) return null;
  const on = state.on === paper.id, at = !paper.features.length ? 'settings' : !on ? 'features' : tab?.id === paper.id ? tab.at : 'settings';
  // A wallpaper runs on the desktop only; it never shows on another page of Girru.
  const note = !wall.canDesktop ? tr('wallpapers.onlyInTheMacApp') : on ? desktop?.paused ? tr('wallpapers.paused') : desktop?.battery ? tr('wallpapers.restsOnBattery') : '' : '';
  return <aside className="wp-inspector" aria-label={entry.name}>
    {/* A whole world is heavy, so its small preview is a picture; the full size one is alive. */}
    <div className="wp-preview">{active && !wall.full && !paper.world ? <LiveRoom key={paper.id} id={paper.id} boxed={!paper.world} settings={wall.settingsOf(paper.id)} play={wall.playOf(paper.id)} title={entry.name}/> : <img src={wallCover(paper)} alt=""/>}<IconButton icon="expand" label={tr('wallpapers.seeItFullSize')} onClick={() => wall.openFull(paper.id)}/>{on && <span className="genvr-kind"><UiIcon name="play" size={11}/>{tr('wallpapers.running')}</span>}</div>
    <header><h3>{entry.name}</h3><IconButton icon="more" label={tr('wallpapers.more')} onClick={e => wall.menu.at(e, wall.items(entry))}/></header>
    {entry.by && <p className="wp-by">{tr('wallpapers.by', { name: entry.by })}</p>}
    {entry.world && <button type="button" className="wp-edit" onClick={() => wall.onEdit(entry.id)}><UiIcon name="pencil" size={14}/>{tr('wallpapers.edit')}</button>}
    {on && paper.features.length > 0 && <Choice label={tr('wallpapers.show')} value={at} onChange={v => { if (v === 'settings') wall.stopPlay(); setTab({ id: paper.id, at: v }); }} options={[{ id: 'features', name: tr('wallpapers.whatItCanDo'), icon: 'play' }, { id: 'settings', name: tr('wallpapers.settings'), icon: 'sliders' }]}/>}
    <div className="wp-settings">
      {note && <p className="wp-note"><UiIcon name="device-desktop" size={14}/>{note}</p>}
      {at === 'features' ? <>{!on && <h4>{tr('wallpapers.whatItCanDo')}</h4>}<Features paper={paper} playing={wall.playOf(paper.id)?.[0] ?? null} onPlay={id => wall.playIt(paper.id, id)}/></>
        : <Settings paper={paper} settings={wall.settingsOf(paper.id)} set={change => wall.c.set(paper.id, change)}/>}
    </div>
    {paper.takenBack ? <div className="wp-state"><Line icon="info">{tr('wallpapers.noLongerOffered')}</Line></div> : paper.store && !on && <div className="wp-state"><Line icon="check">{tr('wallpapers.onThisComputer')}</Line></div>}
    <footer><UseButton wall={wall} id={paper.id}/></footer>
  </aside>;
}
export function WallFull({ wall }: { wall: Wall }) {
  const entry = wall.entries.find(w => w.id === wall.full), paper = entry?.paper, room = wall.ready.find(r => r.id === wall.full);
  if (!entry && room) return <FullSize label={room.name} onClose={() => wall.openFull(null)}><ReadyPicture wall={wall} sha={room.cover} alt={room.name}/></FullSize>;
  if (!entry || !paper) return null;
  return <FullSize label={entry.name} onClose={() => wall.openFull(null)} side={<UseButton wall={wall} id={paper.id}/>} low={paper.features.length > 0 && <Features row paper={paper} playing={wall.playOf(paper.id)?.[0] ?? null} onPlay={id => wall.playIt(paper.id, id)}/>}><LiveRoom key={paper.id + paper.version} id={paper.id} boxed={!paper.world} settings={wall.settingsOf(paper.id)} play={wall.playOf(paper.id)} title={entry.name}/></FullSize>;
}
export const WallMenu = ({ wall }: { wall: Wall }) => <ContextMenu menu={wall.menu.menu} onClose={wall.menu.close}/>;
