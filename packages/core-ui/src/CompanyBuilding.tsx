import { useEffect, useRef, useState } from 'react';
import type { SessionClient } from './session';
import { UiIcon, type UiIconName } from './ui-icons';
import { useI18n } from './i18n';
import { paintBuilding, type BuildingPicture, type BuildingShape, type RoomKind } from './building-picture';
import round from '../assets/genvr/building/round.webp';
import rectangle from '../assets/genvr/building/rectangle.webp';
import hexagon from '../assets/genvr/building/hexagon.webp';
import pentagon from '../assets/genvr/building/pentagon.webp';
import twins from '../assets/genvr/building/twins.webp';
import corner from '../assets/genvr/building/corner.webp';
import tower from '../assets/genvr/building/tower.webp';
import mix from '../assets/genvr/building/mix.webp';
import mixed from '../assets/genvr/building/rooms-mixed.webp';
import cool from '../assets/genvr/building/rooms-cool.webp';
import cute from '../assets/genvr/building/rooms-cute.webp';
import scary from '../assets/genvr/building/rooms-scary.webp';
import nature from '../assets/genvr/building/rooms-nature.webp';
import world from '../assets/genvr/building/rooms-world.webp';

/** The company's own building (boards D1 to D3): made by itself, with a desk for every agent. */
export const COMPANY_PATH = '/api/genvr/company';
export const SHAPE_PICTURES: Record<BuildingShape, string> = {round, rectangle, hexagon, pentagon, twins, corner, tower, mix};
const ROOMS: [RoomKind, string, UiIconName, string][] = [['mixed', 'setup.roomsMixed', 'mix', mixed], ['cool', 'setup.roomsCool', 'bolt', cool], ['cute', 'setup.roomsCute', 'heart', cute],
  ['scary', 'setup.roomsScary', 'ghost', scary], ['nature', 'setup.roomsNature', 'leaf', nature], ['world', 'setup.roomsWorld', 'globe', world]];
const SHAPES: [BuildingShape, string][] = [['round', 'setup.shapeRound'], ['rectangle', 'setup.shapeRectangle'], ['hexagon', 'setup.shapeHexagon'], ['pentagon', 'setup.shapePentagon'],
  ['twins', 'setup.shapeTwins'], ['corner', 'setup.shapeCorner'], ['tower', 'setup.shapeTower'], ['mix', 'setup.shapeMix']];
type Choice = {rooms?: RoomKind; shape?: BuildingShape};

/** The building that stands now, or how it would look with these choices; null when there is none. */
export async function companyPicture(client: SessionClient, choice: Choice = {}): Promise<BuildingPicture | null> {
  const query = Object.entries(choice).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('&');
  const r = await client.request({method: 'GET', path: `${COMPANY_PATH}/picture${query ? `?${query}` : ''}`} as never).catch(() => null);
  return r?.status === 200 ? r.body as unknown as BuildingPicture : null;
}
/** The real building, drawn from its boxes; the picture of its shape where this computer cannot draw. */
export function BuildingImage({picture, label}: {picture: BuildingPicture | null; label: string}) {
  const canvas = useRef<HTMLCanvasElement>(null), [flat, setFlat] = useState(false);
  useEffect(() => {
    const on = canvas.current; if (!on || !picture) return;
    const paint = () => { const box = on.getBoundingClientRect(), dense = Math.min(2, window.devicePixelRatio || 1); if (box.width) setFlat(!paintBuilding(on, picture, Math.round(box.width * dense), Math.round(box.height * dense))); };
    paint(); const watch = new ResizeObserver(paint); watch.observe(on); return () => watch.disconnect();
  }, [picture]);
  return <span className="building-image" role="img" aria-label={label}><canvas ref={canvas}/>{flat && picture && <img src={SHAPE_PICTURES[picture.shape]} alt=""/>}</span>;
}

export function BuildingStep({client, company, onBack, onDone}: {client: SessionClient; company: boolean; onBack: () => void; onDone: () => void}) {
  const {t} = useI18n();
  const [about, setAbout] = useState<{agents: number; departments: number} | null>(null), [picture, setPicture] = useState<BuildingPicture | null>(null);
  const [rooms, setRooms] = useState<RoomKind>('mixed'), [shape, setShape] = useState<BuildingShape>(), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const done = useRef(onDone); done.current = onDone;
  // Without GenVR on this computer there is nothing to build: the setup goes on by itself.
  useEffect(() => { let on = true; void client.request({method: 'GET', path: COMPANY_PATH} as never).catch(() => null).then(r => { if (!on) return; if (r?.status === 200) setAbout(r.body as never); else done.current(); }); return () => { on = false; }; }, [client]);
  useEffect(() => { if (!about) return; let on = true; void companyPicture(client, {rooms, shape}).then(p => { if (on && p) setPicture(p); }); return () => { on = false; }; }, [client, about, rooms, shape]);
  if (!about) return <p className="setup-note" role="status">{t('setup.preparingBuilding')}</p>;
  const next = async () => {
    if (failed) return onDone();
    setBusy(true); const r = await client.request({method: 'POST', path: COMPANY_PATH, body: {rooms, ...(shape ? {shape} : {})}} as never).catch(() => null); setBusy(false);
    if (r?.status === 200) onDone(); else setFailed(true);
  };
  const facts: [UiIconName, string][] = [['users', t('setup.agentCount', {count: about.agents})], ...(company ? [['door', t('setup.departmentCount', {count: about.departments})] as [UiIconName, string]] : picture ? [['door', t('setup.roomCount', {count: picture.roomCount})] as [UiIconName, string]] : []),
    ...(picture ? [['layers', t('setup.floorCount', {count: picture.floors})] as [UiIconName, string]] : [])];
  return <section className="setup-pane setup-building" aria-label={t(company ? 'setup.buildingTitle' : 'setup.officeTitle')}>
    <h2>{t(company ? 'setup.buildingTitle' : 'setup.officeTitle')}</h2>
    <p>{t(company ? 'setup.buildingBody' : 'setup.officeBody', {count: about.agents})}</p>
    <div className="setup-building-two">
      <div className="setup-building-view"><BuildingImage picture={picture} label={t('setup.buildingPicture')}/><div className="setup-building-facts">{facts.map(([icon, text]) => <span key={icon}><UiIcon name={icon} size={15}/>{text}</span>)}</div></div>
      <div>
        <h3>{t('setup.rooms')}</h3>
        <div className="setup-building-rooms" role="radiogroup" aria-label={t('setup.rooms')}>{ROOMS.map(([id, name, icon, src]) => <button key={id} type="button" role="radio" aria-checked={rooms === id} onClick={() => setRooms(id)}><img src={src} alt=""/><span><UiIcon name={icon} size={15}/><b>{t(name)}</b>{rooms === id && <UiIcon name="check" size={14}/>}</span></button>)}</div>
        {company && <><h3>{t('setup.shape')}</h3>
          <div className="setup-building-shapes" role="radiogroup" aria-label={t('setup.shape')}>{SHAPES.map(([id, name]) => <button key={id} type="button" role="radio" aria-checked={(shape ?? picture?.shape) === id} title={t(name)} onClick={() => setShape(id)}><img src={SHAPE_PICTURES[id]} alt=""/><span><b>{t(name)}</b></span></button>)}</div></>}
      </div>
    </div>
    {failed && <p className="setup-note" role="alert">{t('setup.buildingNotSaved')}</p>}
    <div className="setup-actions"><button type="button" onClick={onBack} disabled={busy}>{t('company-wizard.back')}</button><small>{t(company ? 'setup.changeBothLater' : 'setup.changeRoomsLater')}</small><button type="button" className="primary" disabled={busy} onClick={() => void next()}>{t('setup.continue')}</button></div>
  </section>;
}
