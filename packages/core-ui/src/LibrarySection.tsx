import {createPortal} from 'react-dom';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import { tr } from './i18n';

export type LibraryPlace='personalities'|'specialties'|'skills'|'rules';
/** Shared Library destinations; protected rules remain owner-only. */
export const LIBRARY_PLACES:ReadonlyArray<{id:LibraryPlace;label:string;icon:UiIconName;words:string}>=[
 {id:'personalities',get label() { return tr('skills.personalities'); },icon:'smile',get words() { return tr('skills.placeWordsPersonalities'); }},
 {id:'specialties',get label() { return tr('skills.specialties'); },icon:'layers',get words() { return tr('skills.placeWordsSpecialties'); }},
 {id:'skills',get label() { return tr('skills.skills'); },icon:'star',get words() { return tr('skills.placeWordsSkills'); }},
 {id:'rules',get label() { return tr('skills.rules'); },icon:'scale',get words() { return tr('skills.placeWordsRules'); }},
];

export const libraryPlaces=(canManageRules=false)=>LIBRARY_PLACES.filter(place=>canManageRules||place.id!=='rules');
export function LibraryPlaces({onOpen,selected,canManageRules=false,after}:{onOpen:(place:LibraryPlace)=>void;selected?:LibraryPlace;canManageRules?:boolean;/** R40: rows nested under a place (Rules › its places). */ after?:Partial<Record<LibraryPlace,import('react').ReactNode>>}){
 return <nav className="dk-sidebar library-places" aria-label={tr('skills.libraryPlaces')}>
  <p className="section-label dk-label"><span>{tr('skills.library')}</span></p>
  {libraryPlaces(canManageRules).map(p=><button key={p.id} type="button" className="nav-item dk-place" aria-current={selected===p.id?'page':undefined} title={tr('skills.open', { label: String(p.label) })} onClick={()=>onOpen(p.id)}><UiIcon name={p.icon} size={15}/><span className="dk-place-name">{p.label}</span><UiIcon name="chevron" size={11}/></button>).flatMap((b,i)=>{const id=libraryPlaces(canManageRules)[i].id;return selected===id&&after?.[id]?[b,<div key={id+'-places'} className="library-subplaces">{after[id]}</div>]:[b];})}
 </nav>;
}
/** Library destinations share their names, icons and navigation. */
export function LibrarySection({active,sidebarSlot,onOpen,canManageRules=false}:{active:boolean;sidebarSlot?:HTMLElement|null;onOpen:(place:LibraryPlace)=>void;canManageRules?:boolean}){
 const nav=<LibraryPlaces onOpen={onOpen} canManageRules={canManageRules}/>;
 return <section className="library-section" aria-label={tr('skills.library')} data-inline-sidebar={!sidebarSlot||undefined}>
  {sidebarSlot?(active?createPortal(nav,sidebarSlot):null):nav}
  <div className="library-main">
   <header className="library-head"><h2>{tr('skills.library')}</h2><p>{tr('skills.whatYourAgentsAreBuilt')}</p></header>
   <div className="library-tiles">{libraryPlaces(canManageRules).map(p=><button key={p.id} type="button" className="library-tile" onClick={()=>onOpen(p.id)}><span className="library-tile-icon" aria-hidden="true"><UiIcon name={p.icon} size={24}/></span><span className="library-tile-name">{p.label}</span><small>{p.words}</small></button>)}</div>
  </div>
 </section>;
}
