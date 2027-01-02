const liveNames:Record<string,string>={
  "voxel": "Block Valley",
  "esports": "Arena",
  "cyberpunk": "Night Circuit",
  "pixel": "Pixel World",
  "speedrun": "Split Time",
  "retro": "Retro Desktop",
  "shift": "Shift",
  "button-club": "Button Club",
  "pink-gaming": "Pearl Arcade",
  "horror": "Night Watch",
  "fantasy": "Fantasy Office",
  "stickers": "Stickers",
  "comic": "Comic Reaction",
  "volt": "Volt District",
  "breaking": "Breaking News",
  "markets": "Market Desk",
  "weather": "Weather Studio",
  "documentary": "Field Notes",
  "sports": "Sports TV",
  "elections": "Results Desk",
  "local-news": "City Bulletin",
  "paper-press": "Sunday Press",
  "news": "Field Report",
  "podcast": "Velvet Podcast",
  "coffee": "Coffee Talk",
  "debate": "Debate",
  "late": "Late Night",
  "shopping": "Shop Live",
  "fitness": "Training",
  "charity": "Giving Live",
  "chatting": "Open Mic",
  "cinema": "Cinema",
  "radio": "Radio FM",
  "game-dev": "Game Developer",
  "code": "Code Studio",
  "terminal": "Terminal",
  "lab": "AI Laboratory",
  "pearl": "Pearl Minimal",
  "modeling": "3D Workshop",
  "startup": "Launch Day",
  "art": "Atelier",
  "scraps": "Scrapbook Live",
  "brut": "Offset 02",
  "whiteboard": "Whiteboard",
  "anime": "Anime Studio",
  "cooking": "Recipe Live",
  "course": "Online Course",
  "kids": "Learning Garden",
  "christmas": "Snow Post",
  "ramadan": "Lantern Hours",
  "eid": "Eid Courtyard",
  "petal": "Petal Station",
  "arabic": "Arabic News",
  "nashra": "News Desk",
  "warsha": "Workshop",
  "sadu": "Sadu",
  "lofi": "Lo-Fi Room",
  "travel": "Travel IRL",
  "city": "City Live",
  "quiet": "Quiet Glass",
  "abbey": "Vesper Abbey",
  "berry": "Berry Desktop",
  "lunar": "Lunar Atlas",
  "tea": "Chai Window",
  "ridge": "Contour White"
};
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { ContextMenu, useMenu, type MenuItem } from './desktop-ui';
import { UiIcon, type UiIconName } from './ui-icons';
import { Cover, DEVICES, Glyph, KIND_ICON, SCREENS, SIZES, STYLES, lookCover, pictureOf, workCover, workLook, type SpaceRow, type WorkKind } from './GenVRHome';
import { FILM_LOOKS, LOOK_GROUPS, type LookGroup } from './genvr-looks';
import realistic from '../assets/genvr/style-realistic.webp';
import { dateLocale, tr } from './i18n';
import { liveLooks } from './genvr-live';
import { BuildingImage } from './CompanyBuilding';
import type { BuildingPicture } from './building-picture';
import type { NewWallpaperSpec } from './wallpapers-contract.js';
import { ReadyCard, WallInspector, WallMenu, wallCover, type Wall, type WallEntry } from './LiveWallpapers';

/**
 * GENVR-START-PAGE-01 (boards G1 to G10): one page for all work, filtered by films, series and games;
 * one New menu; New game, New film and New series with every choice; the first time, three pictures.
 */
type Shape = 'wide' | 'tall' | 'square' | 'portrait' | 'cinema';
type Purpose = 'film' | 'clip' | 'stories';
type Seconds = 15 | 30 | 60;
type FilmLang = {lang: string; level: 'text' | 'text_voice'};
type FilmStart = {purpose: Purpose; sizes: Shape[]; quality: 'hd' | 'fullhd' | '4k'; look: string; partSeconds?: Seconds; seconds?: number; seasons?: number; episodes?: number; languages?: FilmLang[]; /** How many main characters and extras it begins with. */ cast?: {main: number; extras: number}};
/** The package's NewWork: what New game, New film and New series give to its createWork. */
export type CreateSpec =
  | {kind: 'game'; title: string; style: string; starter: string; sizeTier: string; play: {view: 'free' | 'side'; moves: string[]; devices: string[]; orientation: 'landscape' | 'portrait' | 'any'}}
  | {kind: 'film' | 'series'; title: string; film: FilmStart; /** A new, empty world. */ world?: {style: string; sizeTier: string}; /** Copies of these games, the first one opens. */ worlds?: string[]};

/** What New can make and My work can show: the kinds of works and live wallpapers. */
export type WorkTab = WorkKind | 'wallpaper';
const TAB_ICON: Record<WorkTab, UiIconName> = {...KIND_ICON, wallpaper: 'image'};
const kindName = (kind: WorkKind) => kind==='live'?tr('genvr.kindLive'): kind === 'film' ? tr('genvr.kindFilm') : kind === 'series' ? tr('genvr.kindSeries') : tr('genvr.kindGame');
const newName = (kind: WorkTab) => kind==='live'?tr('genvr.newLive'): kind === 'wallpaper' ? tr('wallpapers.newLiveWallpaper') : kind === 'film' ? tr('genvr.newFilm') : kind === 'series' ? tr('genvr.newSeries') : tr('genvr.newGame');

/** "edited today", or the day; null for works saved before the time was kept. */
export function editedLine(updatedAt: string | null | undefined, now = new Date()): string | null {
  const at = updatedAt ? new Date(updatedAt) : null; if (!at || Number.isNaN(at.getTime())) return null;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), days = Math.round((day(now) - day(at)) / 86400000);
  return days <= 0 ? tr('genvr.editedToday') : days === 1 ? tr('genvr.editedYesterday') : tr('genvr.editedOn', {date: at.toLocaleDateString()});
}
/** "45 s", "24 min", "10 h 48 min". */
export function lengthText(seconds: number): string {
  if (seconds < 60) return tr('genvr.seconds', {n: seconds});
  const minutes = Math.round(seconds / 60), h = Math.floor(minutes / 60), m = minutes % 60;
  return !h ? tr('genvr.minutes', {n: minutes}) : m ? tr('genvr.hoursMinutes', {h, m}) : tr('genvr.hours', {n: h});
}
export function workLine(w: SpaceRow): string {
  if(w.live)return [(liveNames[w.live.kit]||w.live.kit),editedLine(w.updatedAt)].filter(Boolean).join(' · ');
  const film = w.film, long = film?.seconds ? lengthText(film.seconds) : null;
  const more = w.kind === 'series' && film?.episodes ? tr('genvr.episodes', {count: film.episodes}) : w.kind === 'film' && long ? long : editedLine(w.updatedAt);
  return [(w.kind ?? 'game') === 'game' && w.view === 'side' ? tr('genvr.view2dSide') : null, workLook(w), more].filter(Boolean).join(' · ');
}

type Option<T extends string | number> = {id: T; name: string; icon: UiIconName; /** Named only; it cannot be chosen yet. */ soon?: boolean};
function Segments<T extends string | number>({label, value, options, onChange}: {label: string; value: T; options: Option<T>[]; onChange: (id: T) => void}) {
  return <span className="dk-segmented genvr-segments" role="radiogroup" aria-label={label}>{options.map(o => <button key={o.id} type="button" role="radio" aria-checked={value === o.id} disabled={o.soon} onClick={() => onChange(o.id)}><UiIcon name={o.icon} size={13}/>{o.name}{o.soon && <small>{tr('specialty.comingSoon')}</small>}</button>)}</span>;
}

const NEW_MENU: {kind: WorkTab; name: () => string; hint: () => string}[] = [
  {kind: 'game', name: () => tr('genvr.kindGame'), hint: () => tr('genvr.gameHint')},
  {kind: 'film', name: () => tr('genvr.kindFilm'), hint: () => tr('genvr.filmHint')},
  {kind: 'series', name: () => tr('genvr.kindSeries'), hint: () => tr('genvr.seriesHint')},
  {kind:'live',name:()=>tr('genvr.kindLive'),hint:()=>tr('genvr.liveHint')},
  {kind: 'wallpaper', name: () => tr('wallpapers.liveWallpaper'), hint: () => tr('wallpapers.newHint')},
];

/** G1, G3 and G9: all work with its kind on every card. */
export function MyWork({works: everything, wall, filter = 'all', onFilter: setFilter = () => undefined, company, active, onInside, onOpen, onNew, onLook, onFile, onRename, onManage}: {/** A new Live from one look. */ onLook?: (kit: string) => void; onManage?:(w:SpaceRow,action:'duplicate'|'remove')=>void;works: SpaceRow[]; /** Live wallpapers (the owner, in the Girru program). */ wall?: Wall | null; filter?: 'all' | WorkTab; onFilter?: (f: 'all' | WorkTab) => void; /** The company's building as it stands now, for its card. */ company?: BuildingPicture | null; active: boolean; onInside: (id: string) => void; onOpen: (id: string) => void; onNew: (kind: WorkTab) => void; onFile: () => void; onRename: (id: string, title: string) => Promise<void>}) {
  const [find, setFind] = useState(''), [naming, setNaming] = useState(''), [notice, setNotice] = useState('');
  // A world that is a wallpaper shows once, as a wallpaper.
  const papers = wall?.entries ?? [], works = everything.filter(w => !papers.some(p => p.id === w.id)), kinds = NEW_MENU.filter(n => n.kind !== 'wallpaper' || wall?.enabled);
  const menu = useMenu(), search = useRef<HTMLInputElement>(null), sending = useRef(''), waiting = useRef(0);
  // One click shows the settings, two open the Studio: the first click waits a moment for the second. The keyboard (detail 0) does not wait.
  const pick = (id: string, detail: number) => { clearTimeout(waiting.current); if (detail === 0) onInside(id); else if (detail === 1) waiting.current = window.setTimeout(() => onInside(id), 230); };
  useEffect(() => () => clearTimeout(waiting.current), []);
  useEffect(() => {
    if (!active) return;
    const key = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.defaultPrevented) return;
      if (e.key.toLowerCase() === 'f' && search.current) { e.preventDefault(); search.current.focus(); }
      if (e.key.toLowerCase() === 'n') { e.preventDefault(); onNew(filter === 'all' ? 'game' : filter); }
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [active, filter, onNew]);
  const start = <div className="genvr-first">
    <h2>{tr('genvr.whatDoYouWant')}</h2>
    <div className="genvr-first-row">{kinds.map(n => <button key={n.kind} type="button" className="genvr-first-card" onClick={() => onNew(n.kind)}>
      <Cover src={n.kind==='live'?'/live/voxel/wide.webp':n.kind === 'wallpaper' ? pictureOf('blocky') : n.kind === 'game' ? realistic : lookCover(n.kind === 'film' ? 'cinematic-hero' : 'anime-adventure')} icon={TAB_ICON[n.kind]}/>
      <b><UiIcon name={TAB_ICON[n.kind]} size={17}/>{n.name()}</b><small>{n.hint()}</small></button>)}</div>
    <button type="button" className="link-button genvr-with-icon" onClick={onFile}><UiIcon name="folder" size={14}/>{tr('genvr.openASavedFile')}</button>
  </div>;
  const looks = <section className="genvr-looks" aria-labelledby="genvr-live-looks">
    <h2 id="genvr-live-looks">{tr('genvr.liveStart')}</h2>
    <div className="genvr-cards">{liveLooks.map(l => <button key={l.id} type="button" className="genvr-card" onClick={() => onLook ? onLook(l.id) : onNew('live')}>
      <span className="genvr-pic"><Cover src={`/live/${l.id}/wide.webp`} icon="device-tv"/></span><b dir="auto">{dateLocale()?.startsWith('ar') ? l.ar : l.en}</b></button>)}</div>
    <button type="button" className="link-button genvr-with-icon" onClick={() => onNew('live')}><UiIcon name="layers" size={14}/>{tr('genvr.liveSeeAll')}</button>
  </section>;
  if (!works.length && !papers.length && filter !== 'live' && !(wall && filter === 'wallpaper')) return start;
  const words = find.trim().toLowerCase();
  // The company comes first (D3).
  const shown = [...works].sort((a, b) => Number(!!b.company) - Number(!!a.company)).filter(w => filter !== 'wallpaper' && (filter === 'all' || (w.kind ?? 'game') === filter) && (!words || w.title.toLowerCase().includes(words)));
  const walls = filter === 'all' || filter === 'wallpaper' ? papers.filter(w => !words || w.name.toLowerCase().includes(words)) : [], rooms = filter === 'wallpaper' && wall ? wall.ready.filter(r => !words || r.name.toLowerCase().includes(words)) : [], chosen = wall && (walls.some(w => w.id === wall.pick && w.paper) || rooms.some(r => r.id === wall.pick)) ? wall : null;
  const newItems: MenuItem[] = [...kinds.map(n => ({label: n.name(), hint: n.hint(), icon: TAB_ICON[n.kind], run: () => onNew(n.kind)})), 'sep', {label: tr('genvr.openASavedFile'), icon: 'folder', run: onFile}];
  const items = (w: SpaceRow): MenuItem[] => w.live?[
   {label:tr('genvr.openInStudio'),icon:'play',run:()=>onOpen(w.id)},
   {label:tr('genvr.rename'),icon:'pencil',run:()=>{sending.current='';setNaming(w.id)}},
   {label:tr('genvr.liveDuplicate'),icon:'copy',run:()=>onManage?.(w,'duplicate')},'sep',
   {label:tr('genvr.liveRemove'),icon:'trash',danger:true,run:()=>onManage?.(w,'remove')}
  ]:[
    {label: tr('genvr.openInStudio'), icon: 'play', run: () => onOpen(w.id)},
    {label: tr('genvr.placeSettings'), icon: 'gear', run: () => onInside(w.id)},
    {label: tr('genvr.rename'), icon: 'pencil', run: () => { sending.current = ''; setNaming(w.id); }}];
  // Enter and leaving the field both save; a name is sent once.
  const rename = async (w: SpaceRow, value: string) => {
    if (sending.current === w.id) return; sending.current = w.id; const title = value.trim(); setNaming('');
    if (!title || title === w.title) return;
    try { await onRename(w.id, title); setNotice(''); } catch { setNotice(tr('genvr.itCouldNotBeSaved')); }
  };
  const cardKey = (e: ReactKeyboardEvent<HTMLElement>, w: SpaceRow) => {
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) menu.at(e, items(w));
    if (e.key === 'F2') { e.preventDefault(); sending.current = ''; setNaming(w.id); }
  };
  const wallCard = (w: WallEntry) => { const running = wall!.running === w.id, open = () => w.paper ? wall!.choose(w.id) : onOpen(w.id);
    return <div key={w.id} role="listitem"><button type="button" className="genvr-card" aria-pressed={w.paper ? wall!.pick === w.id : undefined} onClick={open} onDoubleClick={w.paper ? () => wall!.openFull(w.id) : undefined} onContextMenu={(e: ReactMouseEvent) => { if (w.paper) wall!.choose(w.id); wall!.menu.at(e, wall!.items(w)); }}>
      <span className="genvr-pic"><Cover src={w.paper?.cover ? wallCover(w.paper) : pictureOf(w.world?.style)} icon="image"/><span className="genvr-kind"><UiIcon name={running ? 'play' : w.paper ? 'image' : 'pencil'} size={running ? 11 : 13}/>{running ? tr('wallpapers.running') : w.paper ? tr('wallpapers.wallpaper') : tr('wallpapers.notFinished')}</span></span>
      <b>{w.name}</b><small>{w.by ? tr('wallpapers.by', {name: w.by}) : editedLine(w.world?.updatedAt)}</small></button></div>; };
  return <div className="genvr-work" data-inspector={chosen ? 'open' : undefined} onKeyDown={e => { if (e.key === 'Escape' && chosen && !wall!.full && !e.defaultPrevented) wall!.choose(null); }}><div className="genvr-work-main">
    <div className="genvr-bar">
      <Segments label={tr('genvr.show')} value={filter} onChange={setFilter} options={[{id: 'all', name: tr('genvr.all'), icon: 'layers'}, {id: 'film', name: tr('genvr.films'), icon: 'film'}, {id: 'series', name: tr('genvr.seriesMany'), icon: 'series'}, {id: 'game', name: tr('genvr.games'), icon: 'game'}, {id:'live',name:tr('genvr.kindLive'),icon:'device-tv'}, ...(wall ? [{id: 'wallpaper' as const, name: tr('wallpapers.wallpapers'), icon: 'image' as const}] : [])]}/>
      <label className="dk-search genvr-find"><UiIcon name="search" size={13}/><input ref={search} type="search" value={find} placeholder={tr('genvr.searchMyWork')} aria-label={tr('genvr.searchMyWork')} onChange={e => setFind(e.target.value)} onKeyDown={e => { if (e.key === 'Escape' && find) { e.stopPropagation(); setFind(''); } }}/></label>
      {filter === 'all' || (filter === 'wallpaper' && !wall?.enabled) ? <button type="button" className="primary genvr-with-icon" aria-haspopup="menu" onClick={e => menu.at(e, newItems)}><UiIcon name="plus" size={14}/>{tr('genvr.new')}<UiIcon name="chevron-down" size={12}/></button>
        : <button type="button" className="primary genvr-with-icon" onClick={() => onNew(filter)}><UiIcon name="plus" size={14}/>{newName(filter)}</button>}
    </div>
    {(notice || wall?.problem) && <p role="alert" className="fine-print">{notice || wall?.problem}</p>}
    {filter === 'wallpaper' && wall?.store ? <>
      <section className="wp-group"><h2><UiIcon name="person" size={14}/>{tr('wallpapers.mine')}</h2>{walls.length ? <div className="genvr-cards" role="list" aria-label={tr('wallpapers.mine')}>{walls.map(wallCard)}</div> : <p className="wp-line"><UiIcon name="image" size={16}/>{words ? tr('genvr.nothingFound') : tr(wall.enabled ? 'wallpapers.mineEmpty' : wall.state?.available ? 'wallpapers.mineOff' : 'wallpapers.onlyInTheMacApp')}</p>}</section>
      <section className="wp-group"><h2><UiIcon name="download" size={14}/>{tr('wallpapers.readyToUse')}</h2>{rooms.length ? <div className="genvr-cards" role="list" aria-label={tr('wallpapers.readyToUse')}>{rooms.map(r => <div key={r.id} role="listitem"><ReadyCard wall={wall} room={r}/></div>)}</div> : <p className="wp-line"><UiIcon name={words ? 'search' : 'check'} size={16}/>{tr(words ? 'genvr.nothingFound' : 'wallpapers.allHere')}</p>}</section></>
    : shown.length || walls.length ? <div className="genvr-cards" role="list" aria-label={tr('genvr.myWork')}>{shown.map(w => { const kind = w.kind ?? 'game';
      const inside = <><span className="genvr-pic">{w.company && company ? <BuildingImage picture={company} label=""/> : <Cover src={w.live?'/live/'+w.live.kit+'/'+w.live.mode+'.webp':workCover(w)} icon={KIND_ICON[kind]}/>}{w.live&&<span className="genvr-live-badges">{w.live.platforms.slice(0,3).map(key=><img key={key} alt={key} src={'/live/'+key+'.svg'}/>)}{w.live.platforms.length>3&&<b>+{w.live.platforms.length-3}</b>}</span>}<span className="genvr-kind"><UiIcon name={w.company ? 'building' : KIND_ICON[kind]} size={13}/>{w.company ? tr('genvr.company') : kindName(kind)}</span></span></>;
      return <div key={w.id} role="listitem">{naming === w.id
        ? <div className="genvr-card">{inside}<input className="genvr-rename" autoFocus defaultValue={w.title} maxLength={w.live?80:120} aria-label={tr('genvr.name')} onFocus={e => e.target.select()} onBlur={e => void rename(w, e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void rename(w, e.currentTarget.value); if (e.key === 'Escape') { e.stopPropagation(); sending.current = w.id; setNaming(''); } }}/><small>{workLine(w)}</small></div>
        : <button type="button" className="genvr-card" title={tr(w.live?'genvr.openInStudio':w.company ? 'genvr.clickToEnter' : 'genvr.clickToSeeItsSettings')} onClick={e => w.company||w.live ? onOpen(w.id) : pick(w.id, e.detail)} onDoubleClick={w.company||w.live ? undefined : () => { clearTimeout(waiting.current); onOpen(w.id); }} onContextMenu={(e: ReactMouseEvent) => menu.at(e, items(w))} onKeyDown={e => cardKey(e, w)}>{inside}<b>{w.title}</b><small>{w.company && company ? tr('genvr.companyLine', {agents: tr('genvr.agentCount', {count: company.agents}), floors: tr('genvr.floorCount', {count: company.floors})}) : workLine(w)}</small></button>}</div>; })}{walls.map(wallCard)}</div>
      : filter === 'live' && !words ? null : <div className="dk-empty"><p>{words ? tr('genvr.nothingFound') : filter === 'wallpaper' ? tr(wall?.failed ? 'wallpapers.notLoaded' : wall?.value ? 'wallpapers.emptyText' : 'wallpapers.loading') : filter === 'film' ? tr('genvr.noFilmsYet') : filter === 'series' ? tr('genvr.noSeriesYet') : tr('genvr.noGamesYet')}</p></div>}
    {filter === 'live' ? !words && looks : works.every(w => w.company) && filter !== 'wallpaper' && !papers.length && start}
    <ContextMenu menu={menu.menu} onClose={menu.close}/></div>
    {chosen && <WallInspector wall={chosen} active={active}/>}{wall && <WallMenu wall={wall}/>}
  </div>;
}

function Group({icon, label, children}: {icon: UiIconName; label: string; children: ReactNode}) {
  return <div className="genvr-group" role="group" aria-label={label}><small className="genvr-label"><UiIcon name={icon} size={13}/>{label}</small>{children}</div>;
}
function Chip({on, icon, glyph, name, sub, onClick, radio}: {on: boolean; icon?: UiIconName; glyph?: string; name: string; sub?: string; onClick: () => void; radio?: boolean}) {
  return <button type="button" className="genvr-chip" {...(radio ? {role: 'radio', 'aria-checked': on} : {'aria-pressed': on})} onClick={onClick}>{icon ? <UiIcon name={icon} size={sub ? 16 : 14}/> : <Glyph d={glyph!} size={sub ? 16 : 14}/>}{sub ? <span className="genvr-chip-two"><b>{name}</b><small>{sub}</small></span> : name}</button>;
}
function Page({title, onBack, onCreate, ready, wide, note, children}: {title: string; /** The line beside the button. */ note?: string; onBack: () => void; onCreate: () => void; ready: boolean; wide?: boolean; children: ReactNode}) {
  return <form className="genvr-new" onSubmit={e => { e.preventDefault(); if (ready) onCreate(); }} onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onBack(); } }}>
    <div className="genvr-bar"><button type="button" className="icon-button" title={tr('genvr.backToMyWork')} aria-label={tr('genvr.backToMyWork')} onClick={onBack}><UiIcon name="arrow-left" size={16}/></button><h2>{title}</h2></div>
    <div className={`genvr-create${wide ? ' wide' : ''}`}>{children}
      <div className="genvr-go"><small>{note ?? tr('genvr.privateUntilPublished')}</small><button type="submit" className="primary genvr-with-icon" disabled={!ready}><UiIcon name="play" size={13}/>{tr('genvr.createAndOpen')}</button></div></div>
  </form>;
}
const NameField = ({label, value, onChange, focus}: {label: string; value: string; onChange: (v: string) => void; focus?: boolean}) => <label className="genvr-field"><small className="genvr-label"><UiIcon name="pencil" size={13}/>{label}</small><input autoFocus={focus} value={value} maxLength={80} onFocus={e => e.target.select()} onChange={e => onChange(e.target.value)}/></label>;

/** Starter worlds each look has (the package's supportsWorldStarter). */
const STARTERS: {id: string; name: () => string; icon: UiIconName; all?: boolean}[] = [
  {id: 'small', name: () => tr('genvr.startGarden'), icon: 'sprout', all: true}, {id: 'valley', name: () => tr('genvr.startValley'), icon: 'valley'}, {id: 'island', name: () => tr('genvr.startIsland'), icon: 'island'},
  {id: 'plain', name: () => tr('genvr.startPlain'), icon: 'plain'}, {id: 'mountains', name: () => tr('genvr.startMountains'), icon: 'mountains'}, {id: 'empty', name: () => tr('genvr.startEmpty'), icon: 'square', all: true}];
const MOVES: {id: string; name: () => string; icon: UiIconName}[] = [{id: 'double-jump', name: () => tr('genvr.moveDoubleJump'), icon: 'jump-double'}, {id: 'wall-jump', name: () => tr('genvr.moveWallJump'), icon: 'jump-wall'}, {id: 'dash', name: () => tr('genvr.moveDash'), icon: 'dash'}];
const flip = (list: string[], id: string, order: readonly string[], least = 0) => { const next = order.filter(x => x === id ? !list.includes(x) : list.includes(x)); return next.length < least ? list : next; };

/** G4 and G5: name, look, starter world; everything else is one line that opens. */
export function NewGame({onBack, onCreate}: {onBack: () => void; onCreate: (spec: CreateSpec) => void}) {
  const [title, setTitle] = useState(tr('genvr.myGame')), [style, setStyle] = useState('realistic'), [starter, setStarter] = useState('small'), [custom, setCustom] = useState(false), [sizeTier, setSize] = useState('small');
  const [view, setView] = useState<'free' | 'side'>('free'), [moves, setMoves] = useState<string[]>([]), [devices, setDevices] = useState(['phone', 'tablet', 'computer', 'tv']), [orientation, setOrientation] = useState<'landscape' | 'portrait' | 'any'>('landscape');
  const starters = STARTERS.filter(s => s.all || style === 'realistic'), roomy = starter !== 'empty' && starter !== 'small', offered = SIZES.filter(s => !roomy || (s.id !== 'tiny' && s.id !== 'compact')), size = offered.find(s => s.id === sizeTier) ?? offered[0]!, madeFor = DEVICES.filter(d => !d.later);
  const line = [`${size.name}, ${size.side}`, view === 'side' ? tr('genvr.view2dSide') : '3D', devices.length === madeFor.length ? tr('genvr.allDevices') : madeFor.filter(d => devices.includes(d.id)).map(d => d.name).join(', '), SCREENS.find(s => s.id === orientation)!.name].join(' · ');
  return <Page title={tr('genvr.newGame')} onBack={onBack} ready={!!title.trim()} onCreate={() => onCreate({kind: 'game', title: title.trim(), style, starter, sizeTier: size.id, play: {view, moves: view === 'side' ? moves : [], devices, orientation}})}>
    <NameField label={tr('genvr.name')} value={title} onChange={setTitle} focus/>
    <Group icon="palette" label={tr('genvr.look')}><div className="genvr-tiles three" role="radiogroup" aria-label={tr('genvr.look')}>{STYLES.filter(s => !s.later).map(s => <button key={s.id} type="button" role="radio" aria-checked={style === s.id} className="genvr-tile" onClick={() => { setStyle(s.id); if (s.id !== 'realistic' && !STARTERS.find(x => x.id === starter)?.all) setStarter('small'); }}><img src={s.picture} alt=""/><b>{s.name}</b><small>{s.sub}</small></button>)}</div></Group>
    <Group icon="map" label={tr('genvr.startWith')}><div className="genvr-chips" role="radiogroup" aria-label={tr('genvr.startWith')}>{starters.map(s => <Chip key={s.id} radio on={starter === s.id} icon={s.icon} name={s.name()} onClick={() => setStarter(s.id)}/>)}</div></Group>
    <button type="button" className="genvr-customize" aria-expanded={custom} onClick={() => setCustom(!custom)}><UiIcon name="sliders" size={14}/><b>{tr('genvr.customizeTheWorld')}</b>{!custom && <small>{line}</small>}<span className="genvr-space"/><UiIcon name={custom ? 'chevron-down' : 'chevron'} size={14}/></button>
    {custom && <div className="genvr-custom">
      <Group icon="expand" label={tr('genvr.size')}><div className="genvr-chips" role="radiogroup" aria-label={tr('genvr.size')}>{offered.map(s => <Chip key={s.id} radio on={size.id === s.id} glyph={s.icon} name={s.name} sub={tr('genvr.sizeShort', {side: s.side, players: s.players})} onClick={() => setSize(s.id)}/>)}</div></Group>
      <div className="genvr-two">
        <Group icon="game" label={tr('genvr.howItIsPlayed')}><div className="genvr-chips" role="radiogroup" aria-label={tr('genvr.howItIsPlayed')}><Chip radio on={view === 'free'} icon="cube" name="3D" onClick={() => setView('free')}/><Chip radio on={view === 'side'} icon="device-landscape" name={tr('genvr.view2dSide')} onClick={() => setView('side')}/></div></Group>
        {view === 'side' && <Group icon="plus" label={tr('genvr.extraMovesInSideView')}><div className="genvr-chips">{MOVES.map(m => <Chip key={m.id} on={moves.includes(m.id)} icon={m.icon} name={m.name()} onClick={() => setMoves(flip(moves, m.id, MOVES.map(x => x.id)))}/>)}</div></Group>}
      </div>
      <div className="genvr-two">
        <Group icon="devices" label={tr('genvr.madeFor')}><div className="genvr-chips">{madeFor.map(d => <Chip key={d.id} on={devices.includes(d.id)} glyph={d.icon} name={d.id === 'tv' ? tr('genvr.deviceTvShort') : d.name} onClick={() => setDevices(flip(devices, d.id, madeFor.map(x => x.id), 1))}/>)}</div></Group>
        <Group icon="device-phone" label={tr('genvr.phoneScreen')}><div className="genvr-chips" role="radiogroup" aria-label={tr('genvr.phoneScreen')}>{SCREENS.map(s => <Chip key={s.id} radio on={orientation === s.id} glyph={s.icon} name={s.name} onClick={() => setOrientation(s.id)}/>)}</div></Group>
      </div>
    </div>}
  </Page>;
}

const SHAPES: {id: Shape; ratio: [number, number]; name: () => string; use: () => string}[] = [
  {id: 'wide', ratio: [16, 9], name: () => tr('genvr.sizeWide'), use: () => tr('genvr.sizeWideUse')}, {id: 'tall', ratio: [9, 16], name: () => tr('genvr.sizeTall'), use: () => tr('genvr.sizeTallUse')},
  {id: 'square', ratio: [1, 1], name: () => tr('genvr.sizeSquare'), use: () => tr('genvr.sizeSquareUse')}, {id: 'portrait', ratio: [4, 5], name: () => tr('genvr.sizePortrait'), use: () => tr('genvr.sizePortraitUse')},
  {id: 'cinema', ratio: [21, 9], name: () => tr('genvr.sizeCinema'), use: () => tr('genvr.sizeCinemaUse')}];
const PURPOSES: {id: Purpose; icon: UiIconName; name: () => string; sub: () => string}[] = [
  {id: 'film', icon: 'film', name: () => tr('genvr.fullFilm'), sub: () => tr('genvr.fullFilmSub')}, {id: 'clip', icon: 'clip', name: () => tr('genvr.shortClip'), sub: () => tr('genvr.shortClipSub')}, {id: 'stories', icon: 'stories', name: () => tr('genvr.stories'), sub: () => tr('genvr.storiesSub')}];
const GROUP_ICON: Record<LookGroup, UiIconName> = {film: 'film', motion: 'sparkle', cartoon: 'smile', anime: 'star', screen: 'screen', elearning: 'cap'};
const groupName = (g: LookGroup) => ({film: () => tr('genvr.lookFilm'), motion: () => tr('genvr.lookMotion'), cartoon: () => tr('genvr.lookCartoon'), anime: () => tr('genvr.lookAnime'), screen: () => tr('genvr.lookScreen'), elearning: () => 'E-Learning'})[g]();
/** The example under Stories: a film of 54 seconds cut into parts. */
export const exampleParts = (seconds: number, film = 54) => Array.from({length: Math.ceil(film / seconds)}, (_, i) => Math.min(seconds, film - i * seconds));

/** G13: a long film is made of chapters of at most 10 minutes (the package's chapterPlan). */
export const chapters = (seconds: number) => { const n = Math.ceil(seconds / 600); return n < 2 ? [] : Array.from({length: n}, (_, i) => i * Math.floor(seconds / n)); };
const clock = (seconds: number) => { const m = Math.floor(seconds / 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const LENGTHS = [60, 300, 600, 1800, 3600, 7200], MAX_MINUTES = 240;
/** A number with minus and plus; it can also be typed. */
function Stepper({icon, label, value, min, max, unit, onChange}: {icon: UiIconName; label: string; value: number; min: number; max: number; unit?: string; onChange: (n: number) => void}) {
  const [text, setText] = useState(String(value)); useEffect(() => setText(String(value)), [value]);
  const put = (n: number) => { const next = Math.min(max, Math.max(min, Math.round(n) || min)); setText(String(next)); onChange(next); };
  return <Group icon={icon} label={label}><span className="genvr-stepper">
    <button type="button" aria-label={tr('genvr.less')} title={tr('genvr.less')} disabled={value <= min} onClick={() => put(value - 1)}><UiIcon name="minus" size={14}/></button>
    <input inputMode="numeric" aria-label={label} value={text} style={{inlineSize: `${Math.max(2, text.length) + 1}ch`}} onFocus={e => e.target.select()} onChange={e => setText(e.target.value.replace(/\D/g, '').slice(0, 3))} onBlur={() => put(Number(text))}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); put(Number(text)); } if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); put(value + (e.key === 'ArrowUp' ? 1 : -1)); } }}/>{unit && <small>{unit}</small>}
    <button type="button" aria-label={tr('genvr.more')} title={tr('genvr.more')} disabled={value >= max} onClick={() => put(value + 1)}><UiIcon name="plus" size={14}/></button></span></Group>;
}
const Sum = ({icon, text, hint}: {icon: UiIconName; text: string; hint: string}) => <div className="genvr-sum" role="status"><UiIcon name={icon} size={17}/><span className="genvr-chip-two"><b>{text}</b><small>{hint}</small></span></div>;

/** The languages of the package's FILM_LANGUAGES: code, own name, and whether a free voice speaks it. */
export const LANGUAGES: readonly (readonly [code: string, own: string, voice: boolean])[] = [
  ['en', 'English', true], ['ar', 'العربية', true], ['de', 'Deutsch', true], ['fr', 'Français', true], ['es', 'Español', true], ['it', 'Italiano', false], ['ru', 'Русский', true], ['zh', '中文', false],
  ['nl', 'Nederlands', true], ['hi', 'हिन्दी', false], ['ja', '日本語', false], ['tr', 'Türkçe', false], ['pt', 'Português', true], ['fa', 'فارسی', true], ['ur', 'اردو', false]];
const languageName = (code: string) => { try { return new Intl.DisplayNames([dateLocale() ?? 'en'], {type: 'language'}).of(code) ?? code; } catch { return LANGUAGES.find(l => l[0] === code)?.[1] ?? code; } };
const freeVoice = (code: string) => !!LANGUAGES.find(l => l[0] === code)?.[2];
/** A film starts in the language of the window when films can have it, else in English. */
export const firstLanguage = (locale = dateLocale() ?? 'en'): FilmLang => { const base = locale.toLowerCase().split('-')[0]; return {lang: LANGUAGES.some(l => l[0] === base) ? base : 'en', level: 'text_voice'}; };
/** Languages that fit what was typed: by their name here, their own name or their code. */
export const findLanguages = (query: string, taken: readonly string[]) => { const q = query.trim().toLocaleLowerCase(); return LANGUAGES.filter(([code, own]) => !taken.includes(code) && (!q || code === q || own.toLocaleLowerCase().includes(q) || languageName(code).toLocaleLowerCase().includes(q))); };

/** G18 and G19: the languages of a film, the main one first; for each one a voice and captions, or captions only. */
function LanguagePicker({value, voices, onChange}: {value: FilmLang[]; /** Languages the voice engines on this computer speak (Settings › Voice). */voices: ReadonlySet<string>; onChange: (next: FilmLang[]) => void}) {
  const spokenHere = (code: string) => freeVoice(code) || voices.has(code);
  const [open, setOpen] = useState(false), [query, setQuery] = useState(''), [active, setActive] = useState(0), box = useRef<HTMLDivElement>(null), menu = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const found = findLanguages(query, value.map(l => l.lang)), at = Math.min(active, found.length - 1), spoken = value.filter(l => l.level === 'text_voice'), own = spoken.filter(l => !spokenHere(l.lang));
  useEffect(() => { if (!open) return; menu.current?.scrollIntoView({block: 'nearest'}); const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }; window.addEventListener('mousedown', close); return () => window.removeEventListener('mousedown', close); }, [open]);
  useEffect(() => { if (open) menu.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block: 'nearest'}); }, [open, at]);
  // The menu stays open, so several languages can be added one after another.
  const add = (code: string) => { onChange([...value, {lang: code, level: spokenHere(code) ? 'text_voice' : 'text'}]); setQuery(''); setActive(0); if (value.length + 1 === LANGUAGES.length) setOpen(false); };
  const key = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); button.current?.focus(); }
    if (e.key === 'Enter') { e.preventDefault(); if (found[at]) add(found[at][0]); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(0, Math.min(found.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))); }
  };
  return <Group icon="language" label={tr('genvr.languages')}>
    <div className="genvr-langs">{value.map((row, i) => { const name = languageName(row.lang), native = LANGUAGES.find(l => l[0] === row.lang)?.[1]; return <div key={row.lang} className="genvr-lang">
      <b>{name}</b><small lang={row.lang} dir="auto">{native}</small>{!i && <span className="genvr-main"><UiIcon name="star" size={10}/>{tr('genvr.main')}</span>}<span className="genvr-space"/>
      <Segments label={name} value={row.level} onChange={level => onChange(value.map(l => l.lang === row.lang ? {...l, level} : l))} options={[{id: 'text_voice', name: tr('genvr.voiceAndCaptions'), icon: 'speaker'}, {id: 'text', name: tr('genvr.captionsOnly'), icon: 'captions'}]}/>
      <span className="genvr-lang-tools">{i > 0 && <><button type="button" className="icon-button" title={tr('genvr.makeMainLanguage')} aria-label={`${tr('genvr.makeMainLanguage')}: ${name}`} onClick={() => onChange([row, ...value.filter(l => l !== row)])}><UiIcon name="star" size={14}/></button>
        <button type="button" className="icon-button" title={tr('genvr.removeLanguage')} aria-label={`${tr('genvr.removeLanguage')}: ${name}`} onClick={() => onChange(value.filter(l => l !== row))}><UiIcon name="close" size={14}/></button></>}</span>
    </div>; })}</div>
    {value.length < LANGUAGES.length && <div className="genvr-lang-add" ref={box}>
      <button type="button" ref={button} className="genvr-chip" aria-haspopup="listbox" aria-expanded={open} onClick={() => { setOpen(!open); setQuery(''); setActive(0); }}><UiIcon name="plus" size={14}/>{tr('genvr.addALanguage')}</button>
      {open && <div className="genvr-lang-menu" ref={menu} onKeyDown={key}>
        <label><UiIcon name="search" size={13}/><input autoFocus role="combobox" aria-expanded aria-controls="genvr-lang-list" aria-activedescendant={found[at] ? `genvr-lang-${found[at][0]}` : undefined} aria-label={tr('genvr.findALanguage')} placeholder={tr('genvr.findALanguage')} value={query} onChange={e => { setQuery(e.target.value); setActive(0); }}/></label>
        <div role="listbox" id="genvr-lang-list" aria-label={tr('genvr.languages')}>{found.map(([code, native, voice], i) => <button key={code} id={`genvr-lang-${code}`} type="button" role="option" tabIndex={-1} aria-selected={i === at} onMouseMove={() => { if (i !== at) setActive(i); }} onMouseDown={e => e.preventDefault()} onClick={() => add(code)}>
          <span className="genvr-chip-two"><b>{languageName(code)}</b><small lang={code} dir="auto">{native}</small></span><span className="genvr-space"/><small><UiIcon name={spokenHere(code) ? 'speaker' : 'captions'} size={13}/>{voice ? tr('genvr.freeVoice') : voices.has(code) ? tr('genvr.voiceOnThisComputer') : tr('genvr.captionsVoiceFromACharacter')}</small></button>)}
          {!found.length && <small className="genvr-lang-none">{tr('genvr.noLanguageFound')}</small>}</div>
      </div>}</div>}
    <Sum icon="language" text={spoken.length ? `${tr('genvr.spokenIn', {count: spoken.length})}, ${tr('genvr.captionsIn', {n: value.length})}` : tr('genvr.captionsOnlyIn', {count: value.length})} hint={own.length ? tr('genvr.needsAVoice', {names: own.map(l => languageName(l.lang)).join(', ')}) : tr('genvr.languagesHint')}/>
  </Group>;
}

/** The package's FILM_WORLD_LIMIT. */
const MAX_WORLDS = 12;
/** G20 and G21: how a film is made, and its worlds: a new empty one, or copies of games made before. */
type Making = {way: 'world' | 'pictures'; from: 'new' | 'mine'; style: string; sizeTier: string; picked: string[]};
type WorldPart = Pick<Making, 'from' | 'style' | 'sizeTier' | 'picked'>;
const LookTiles = ({value, onChange}: {value: string; onChange: (style: string) => void}) => <Group icon="palette" label={tr('genvr.worldLook')}><div className="genvr-tiles three" role="radiogroup" aria-label={tr('genvr.worldLook')}>{STYLES.filter(s => !s.later).map(s => <button key={s.id} type="button" role="radio" aria-checked={value === s.id} className="genvr-tile" onClick={() => onChange(s.id)}><img src={s.picture} alt=""/><b>{s.name}</b><small>{s.sub}</small></button>)}</div></Group>;
/** The world of a film, a series or a live wallpaper: a new empty one, or copies of games made before (`paper`: one). */
function WorldFields({value, games, paper, papers, onChange}: {value: WorldPart; games: SpaceRow[]; paper?: boolean; /** Which of them are wallpapers themselves. */ papers?: Set<string>; onChange: (next: Partial<WorldPart>) => void}) {
  const set = onChange;
  return <>
    <Group icon="map" label={tr('genvr.world')}><Segments label={tr('genvr.world')} value={value.from} onChange={from => set({from})} options={[{id: 'new', name: tr('genvr.newWorld'), icon: 'plus'}, {id: 'mine', name: tr('genvr.fromMyWorlds'), icon: 'folder'}]}/></Group>
    {value.from === 'new' ? <>
      <LookTiles value={value.style} onChange={style => set({style})}/>
      <Sum icon="square" text={tr('genvr.startsEmpty')} hint={tr('genvr.startsEmptyHint')}/>
      <Group icon="expand" label={tr('genvr.sizeOfTheWorld')}><div className="genvr-chips" role="radiogroup" aria-label={tr('genvr.sizeOfTheWorld')}>{SIZES.map(s => <Chip key={s.id} radio on={value.sizeTier === s.id} glyph={s.icon} name={s.name} sub={s.side} onClick={() => set({sizeTier: s.id})}/>)}</div></Group>
    </> : games.length ? <>
      <div className="genvr-cards genvr-pick" role="group" aria-label={tr('genvr.fromMyWorlds')}>{games.map(g => { const on = value.picked.includes(g.id), first = value.picked[0] === g.id;
        return <div key={g.id} className="genvr-pick-one" data-on={on || undefined}><button type="button" className="genvr-card" aria-pressed={on} disabled={!paper && !on && value.picked.length >= MAX_WORLDS} onClick={() => set({picked: paper ? [g.id] : on ? value.picked.filter(x => x !== g.id) : [...value.picked, g.id]})}>
          <span className="genvr-pic"><Cover src={workCover(g)} icon={papers?.has(g.id) ? 'image' : 'game'}/><span className="genvr-kind"><UiIcon name={papers?.has(g.id) ? 'image' : 'game'} size={13}/>{papers?.has(g.id) ? tr('wallpapers.wallpaper') : kindName('game')}</span>{on && <span className="genvr-tick"><UiIcon name="check" size={13}/></span>}</span><b dir="auto">{g.title}</b><small>{workLine(g)}</small></button>
          {on && value.picked.length > 1 && (first ? <span className="genvr-main"><UiIcon name="star" size={10}/>{tr('genvr.opensFirst')}</span> : <button type="button" className="link-button genvr-with-icon" onClick={() => set({picked: [g.id, ...value.picked.filter(x => x !== g.id)]})}><UiIcon name="star" size={12}/>{tr('genvr.openFirst')}</button>)}</div>; })}</div>
      <Sum icon="copy" text={!value.picked.length ? tr('genvr.chooseAWorld') : paper ? tr('wallpapers.madeFromACopy') : tr('genvr.worldsInThisFilm', {count: value.picked.length})} hint={tr(paper ? 'wallpapers.yourWorldStays' : 'genvr.worldsInThisFilmHint')}/>
    </> : <Sum icon="info" text={tr('genvr.noWorldsYet')} hint={tr(paper ? 'wallpapers.noWorldsYetHint' : 'genvr.noWorldsYetHint')}/>}
  </>;
}
function WorldChoice({value, games, onChange}: {value: Making; games: SpaceRow[]; onChange: (next: Making) => void}) {
  const set = (next: Partial<Making>) => onChange({...value, ...next});
  const ways = [{id: 'world' as const, icon: 'cube' as const, name: tr('genvr.inA3dWorld'), sub: tr('genvr.inA3dWorldSub')}, {id: 'pictures' as const, icon: 'image' as const, name: tr('genvr.fromPictures'), sub: tr('genvr.fromPicturesSub')}];
  return <><Group icon="film" label={tr('genvr.howDoYouMakeIt')}><div className="genvr-purposes two" role="radiogroup" aria-label={tr('genvr.howDoYouMakeIt')}>{ways.map(w => <button key={w.id} type="button" role="radio" aria-checked={value.way === w.id} className="genvr-purpose" onClick={() => set({way: w.id})}><UiIcon name={w.icon} size={20}/><span className="genvr-chip-two"><b>{w.name}</b><small>{w.sub}</small></span></button>)}</div></Group>
    {value.way === 'world' && <WorldFields value={value} games={games} onChange={set}/>}</>;
}

/** Z1 to Z3 › New live wallpaper: the World part of New film, who lives there and what is outside. A room is a new empty world with a white room in the middle. */
const ROOMS: {metres: number; name: () => string; like: string}[] = [{metres: 4, name: () => tr('genvr.sizeSmall'), like: 'small'}, {metres: 6, name: () => tr('genvr.sizeMedium'), like: 'medium'}, {metres: 10, name: () => tr('genvr.sizeLarge'), like: 'large'}, {metres: 16, name: () => tr('genvr.sizeHuge'), like: 'huge'}];
export function NewWallpaper({works, papers, busy, problem, onBack, onCreate}: {/** Everything on My work; its games are the worlds to copy. */ works: SpaceRow[]; papers?: Set<string>; busy: boolean; problem: string; onBack: () => void; onCreate: (spec: NewWallpaperSpec) => void}) {
  const [title, setTitle] = useState(tr('wallpapers.myWallpaper')), [world, setWorld] = useState<WorldPart>({from: 'new', style: 'blocky', sizeTier: 'compact', picked: []}), [room, setRoom] = useState<number | null>(6), [agents, setAgents] = useState(true), [me, setMe] = useState(false), [real, setReal] = useState(true);
  const games = works.filter(w => !w.lab && (w.kind ?? 'game') === 'game'), mine = room === null && world.from === 'mine', from = world.picked.find(id => games.some(g => g.id === id));
  const create = () => onCreate({title: title.trim(), ...(mine ? {from: from!} : room !== null ? {style: world.style, room} : {style: world.style, sizeTier: world.sizeTier}), settings: {agents, me, real, ...(real ? {} : {time: 'built' as const})}});
  return <Page wide title={tr('wallpapers.newLiveWallpaper')} note={tr('wallpapers.onlyYouSeeIt')} onBack={onBack} ready={!!title.trim() && !busy && (!mine || !!from)} onCreate={create}>
    <NameField label={tr('genvr.name')} value={title} onChange={setTitle} focus/>
    <Group icon="cube" label={tr('wallpapers.what')}><div className="genvr-chips" role="radiogroup" aria-label={tr('wallpapers.what')}>
      <Chip radio on={room !== null} icon="cube" name={tr('wallpapers.aRoom')} sub={tr('wallpapers.aRoomNote')} onClick={() => setRoom(room ?? 6)}/>
      <Chip radio on={room === null} icon="globe" name={tr('wallpapers.aWorld')} sub={tr('wallpapers.aWorldNote')} onClick={() => setRoom(null)}/></div></Group>
    {room === null ? <WorldFields paper papers={papers} value={world} games={games} onChange={next => setWorld({...world, ...next})}/> : <>
      <LookTiles value={world.style} onChange={style => setWorld({...world, style})}/>
      <Group icon="expand" label={tr('wallpapers.sizeOfTheRoom')}><div className="genvr-chips" role="radiogroup" aria-label={tr('wallpapers.sizeOfTheRoom')}>{ROOMS.map(r => <Chip key={r.metres} radio on={room === r.metres} glyph={SIZES.find(s => s.id === r.like)!.icon} name={r.name()} sub={`${r.metres} × ${r.metres} m`} onClick={() => setRoom(r.metres)}/>)}</div></Group>
      <Sum icon="square" text={tr('wallpapers.emptyRoom')} hint={tr('wallpapers.emptyRoomHint')}/></>}
    <Group icon="users" label={tr('wallpapers.whoLivesHere')}><div className="genvr-chips">
      <Chip on={agents} icon="users" name={tr('wallpapers.myAgents')} sub={tr('wallpapers.myAgentsSub')} onClick={() => setAgents(!agents)}/>
      <Chip on={me} icon="person" name={tr('wallpapers.myFigure')} sub={tr('wallpapers.myFigureSub')} onClick={() => setMe(!me)}/></div></Group>
    <Group icon="rain" label={tr('wallpapers.outside')}><div className="genvr-chips" role="radiogroup" aria-label={tr('wallpapers.outside')}>
      <Chip radio on={real} icon="rain" name={tr('wallpapers.realTimeAndWeather')} sub={tr('wallpapers.followsYourCity')} onClick={() => setReal(true)}/>
      <Chip radio on={!real} icon="pin" name={tr('wallpapers.asBuilt')} sub={tr('wallpapers.alwaysTheSame')} onClick={() => setReal(false)}/></div></Group>
    {problem && <p role="alert" className="fine-print">{problem}</p>}
  </Page>;
}

/** G6, G7, G13 and G14: a film or a series: what it is for, its name, how long it is, video sizes (one or more), look, languages (last, so the list can grow). */
const NO_VOICES: ReadonlySet<string> = new Set(), NO_GAMES: SpaceRow[] = [];
export function NewFilm({kind, voices = NO_VOICES, works = NO_GAMES, onBack, onCreate}: {kind: 'film' | 'series'; voices?: ReadonlySet<string>; /** Everything on My work; its games are the worlds to choose from. */ works?: SpaceRow[]; onBack: () => void; onCreate: (spec: CreateSpec) => void}) {
  const [title, setTitle] = useState(kind === 'film' ? tr('genvr.myFilm') : tr('genvr.mySeries')), [purpose, setPurpose] = useState<Purpose>('film');
  const [sizes, setSizes] = useState<Shape[]>(['wide']), [quality, setQuality] = useState<FilmStart['quality']>('fullhd'), [partSeconds, setPart] = useState<Seconds>(15), [group, setGroup] = useState<'all' | LookGroup>('all'), [look, setLook] = useState(FILM_LOOKS[0][0]);
  // The size follows what it is for, until the person chooses sizes.
  const chosen = useRef(false);
  const choose = (next: Purpose) => { setPurpose(next); if (!chosen.current) setSizes([next === 'film' ? 'wide' : 'tall']); };
  const change = (next: Shape[]) => { if (next.length) { chosen.current = true; setSizes(next); } };
  // How long: a plan only. 0 = not sure yet; "Other…" types the minutes.
  const [seconds, setSeconds] = useState(0), [other, setOther] = useState(false), [seasons, setSeasons] = useState(1), [episodes, setEpisodes] = useState(8), [minutes, setMinutes] = useState(24);
  const most = Math.min(50, Math.floor(200 / seasons)), perSeason = Math.min(episodes, most);
  const [main, setMain] = useState(3), [extras, setExtras] = useState(20);
  const [languages, setLanguages] = useState<FilmLang[]>(() => [firstLanguage()]);
  const [making, setMaking] = useState<Making>({way: 'world', from: 'new', style: 'realistic', sizeTier: 'compact', picked: []}), games = works.filter(w => !w.lab && (w.kind ?? 'game') === 'game');
  const in3d = making.way === 'world', mine = in3d && making.from === 'mine', worlds = making.picked.filter(id => games.some(g => g.id === id));
  const picture = !in3d ? lookCover(look) : mine ? workCover(games.find(g => g.id === worlds[0]) ?? {id: '', title: '', style: making.style}) : STYLES.find(s => s.id === making.style)!.picture;
  const stories = kind === 'film' && purpose === 'stories', full = kind === 'film' && purpose === 'film', cut = full ? chapters(seconds) : [];
  const create = () => onCreate({kind, title: title.trim(), film: {purpose: kind === 'series' ? 'film' : purpose, sizes, quality, look: in3d ? '' : look, languages, cast: {main, extras: in3d ? extras : 0}, ...(stories ? {partSeconds} : {}), ...(full && seconds ? {seconds} : {}), ...(kind === 'series' ? {seasons, episodes: perSeason, seconds: minutes * 60} : {})}, ...(mine ? {worlds} : in3d ? {world: {style: making.style, sizeTier: making.sizeTier}} : {})});
  return <Page wide title={newName(kind)} onBack={onBack} ready={!!title.trim() && (!mine || worlds.length > 0)} onCreate={create}>
    {kind === 'film' && <Group icon="flag" label={tr('genvr.whatIsItFor')}><div className="genvr-purposes" role="radiogroup" aria-label={tr('genvr.whatIsItFor')}>{PURPOSES.map(p => <button key={p.id} type="button" role="radio" aria-checked={purpose === p.id} className="genvr-purpose" onClick={() => choose(p.id)}><UiIcon name={p.icon} size={20}/><span className="genvr-chip-two"><b>{p.name()}</b><small>{p.sub()}</small></span></button>)}</div></Group>}
    <NameField label={kind === 'film' ? tr('genvr.name') : tr('genvr.seriesName')} value={title} onChange={setTitle} focus/>
    {full && <Group icon="clock" label={tr('genvr.length')}><div className="genvr-chips" role="radiogroup" aria-label={tr('genvr.length')}>
      <Chip radio on={!other && !seconds} icon="refresh" name={tr('genvr.notSureYet')} onClick={() => { setOther(false); setSeconds(0); }}/>
      {LENGTHS.map(n => <Chip key={n} radio on={!other && seconds === n} icon="clock" name={n < 3600 ? tr('genvr.minutes', {n: n / 60}) : n === 3600 ? tr('genvr.oneHour') : tr('genvr.hoursLong', {n: n / 3600})} onClick={() => { setOther(false); setSeconds(n); }}/>)}
      <Chip radio on={other} icon="pencil" name={tr('genvr.otherLength')} onClick={() => { setOther(true); if (!seconds) setSeconds(900); }}/></div></Group>}
    {full && other && <Stepper icon="clock" label={tr('genvr.lengthInMinutes')} unit={tr('genvr.min')} value={Math.round(seconds / 60)} min={1} max={MAX_MINUTES} onChange={n => setSeconds(n * 60)}/>}
    {cut.length > 0 && <Group icon="flag" label={tr('genvr.chapters')}>
      <div className="genvr-plan">{cut.map((at, i) => <span key={i} data-first={!i || undefined}><b>{i + 1}</b><small>{clock(at)}</small></span>)}</div>
      <Sum icon="film" text={tr('genvr.inChapters', {length: lengthText(seconds), count: cut.length, each: lengthText(Math.round(seconds / cut.length))})} hint={tr('genvr.chaptersHint')}/></Group>}
    {kind === 'series' && <><div className="genvr-steppers">
      <Stepper icon="layers" label={tr('genvr.seasons')} value={seasons} min={1} max={10} onChange={setSeasons}/>
      <Stepper icon="film" label={tr('genvr.episodesInEachSeason')} value={perSeason} min={1} max={most} onChange={setEpisodes}/>
      <Stepper icon="clock" label={tr('genvr.lengthOfAnEpisode')} unit={tr('genvr.min')} value={minutes} min={1} max={60} onChange={setMinutes}/></div>
      <div className="genvr-seasons">{Array.from({length: seasons}, (_, s) => <div key={s}><span className="genvr-label"><UiIcon name="layers" size={13}/>{tr('genvr.seasonN', {n: s + 1})}</span>
        <div className="genvr-plan">{Array.from({length: perSeason}, (_x, i) => <span key={i} data-first={(!s && !i) || undefined}><b>{i + 1}</b></span>)}</div></div>)}</div>
      <Sum icon="series" text={`${tr('genvr.episodes', {count: seasons * perSeason})} · ${tr('genvr.inAll', {length: lengthText(seasons * perSeason * minutes * 60)})}`} hint={tr('genvr.seasonsHint')}/></>}
    {/* G24: who is in it, as two numbers; names and looks come in the Studio. Extras stand in a 3D world. */}
    <div className="genvr-steppers"><Stepper icon="star" label={tr('genvr.mainCharacters')} value={main} min={0} max={40} onChange={setMain}/>
      {in3d && <Stepper icon="users" label={tr('genvr.extras')} value={extras} min={0} max={60} onChange={setExtras}/>}</div>
    <Sum icon="paw" text={tr('genvr.namesAndLooksNext')} hint={in3d ? tr('genvr.animalsWhileBuilding') : ''}/>
    <WorldChoice value={{...making, picked: worlds}} games={games} onChange={setMaking}/>
    <Group icon="fit" label={tr('genvr.videoSizes')}>
      <div className="genvr-sizes">{SHAPES.map(s => { const on = sizes.includes(s.id), main = sizes[0] === s.id, k = Math.min(44 / s.ratio[0], 30 / s.ratio[1]);
        return <div key={s.id} className="genvr-size" data-on={on || undefined}>
          <button type="button" aria-pressed={on} onClick={() => change(on ? sizes.filter(x => x !== s.id) : [...sizes, s.id])}><span className="genvr-shape"><i style={{inlineSize: s.ratio[0] * k, blockSize: s.ratio[1] * k}}/></span><b>{s.name()} {s.ratio.join(':')}</b><small>{s.use()}</small></button>
          {main ? <span className="genvr-main"><UiIcon name="star" size={10}/>{tr('genvr.main')}</span> : on ? <button type="button" className="genvr-make-main" title={tr('genvr.makeMain')} aria-label={tr('genvr.makeMain')} onClick={() => change([s.id, ...sizes.filter(x => x !== s.id)])}><UiIcon name="star" size={13}/></button> : null}
        </div>; })}</div>
      <div className="genvr-line"><span className="genvr-label"><UiIcon name="gauge" size={13}/>{tr('genvr.quality')}</span><span className="dk-segmented" role="radiogroup" aria-label={tr('genvr.quality')}>{([['hd', 'HD'], ['fullhd', 'Full HD'], ['4k', '4K']] as const).map(([id, name]) => <button key={id} type="button" role="radio" aria-checked={quality === id} onClick={() => setQuality(id)}>{name}</button>)}</span>{sizes.length > 1 && <small>{tr('genvr.youEditTheMainSize')}</small>}</div>
    </Group>
    {stories && <Group icon="clock" label={tr('genvr.lengthOfEachPart')}>
      <div className="genvr-line"><Segments label={tr('genvr.lengthOfEachPart')} value={partSeconds} onChange={setPart} options={([15, 30, 60] as const).map(n => ({id: n, name: tr('genvr.seconds', {n}), icon: 'clock' as const}))}/><small>{tr('genvr.cutIntoParts')}</small></div>
      <div className="genvr-parts" aria-label={tr('genvr.partsExample')}>{exampleParts(partSeconds).map((n, i) => <span key={i}><span className="genvr-part"><Cover src={picture} icon="stories"/><u/></span><small>{i + 1} · {tr('genvr.seconds', {n})}</small></span>)}</div>
      <small>{tr('genvr.partsExample')}</small>
    </Group>}
    {!in3d && <Group icon="palette" label={tr('genvr.look')}>
      <Segments label={tr('genvr.lookGroups')} value={group} onChange={setGroup} options={[{id: 'all', name: tr('genvr.all'), icon: 'layers'}, ...LOOK_GROUPS.map(g => ({id: g, name: groupName(g), icon: GROUP_ICON[g]}))]}/>
      <div className="genvr-tiles five" role="radiogroup" aria-label={tr('genvr.look')}>{FILM_LOOKS.filter(l => group === 'all' || l[1] === group).map(([id, g, name]) => <button key={id} type="button" role="radio" aria-checked={look === id} className="genvr-tile" onClick={() => setLook(id)}><Cover src={lookCover(id)} icon={GROUP_ICON[g]}/><b>{name}</b><small>{groupName(g)}</small></button>)}</div>
      {FILM_LOOKS.find(l => l[0] === look)?.[1] === 'elearning' && <small className="genvr-label"><UiIcon name="cap" size={13}/>{tr('genvr.lessonQuestionsNext')}</small>}
    </Group>}
    <LanguagePicker value={languages} voices={voices} onChange={setLanguages}/>
  </Page>;
}
