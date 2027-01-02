import {useEffect,useState,useSyncExternalStore} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import {PreferenceGroup,PreferenceRow} from './Preferences';
import {footerFor,footerSections} from './footer-prefs';
import {useNabuRuntime} from './WorkspaceModes';
import {useInstalledApps} from './installed-apps';
import {useBrowserApp} from './browser-app';
import type {FooterSection} from './footer-prefs';
import { tr } from './i18n';

const ownerOnly:ReadonlyArray<FooterSection>=['library','reports','vault','security','marketing','trading','content-planner','browser','inbox','orbit','computers','terminal','code','skills','personalities','specialties'];

/** SH3b: Settings › General › Footer. Tick to show, drag to reorder; saves at once. */
export function FooterSettings({client}:{client:SessionClient}){
 const controller=footerFor(client),{prefs}=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot),[dragging,setDragging]=useState<FooterSection|null>(null);
 useEffect(()=>{void controller.load();},[controller]);
 const owner=client.getSnapshot().user?.role==='owner',guest=client.getSnapshot().user?.role==='guest';
 const nabu=useNabuRuntime(),editor=nabu.available||nabu.missing; // CODE-STORE-01: a missing Code is still offered (it opens the Store)
 const apps=useInstalledApps(client,owner),browser=useBrowserApp(client,owner);
 // An app is offered here only while it is added to Girru.
 const has=(id:FooterSection)=>id==='marketing'?apps.has('app:seo'):id==='trading'?apps.has('app:trading'):id==='content-planner'?apps.has('app:content-planner'):id!=='browser'||browser.available;
 const rows=prefs.order.filter(id=>has(id)&&(owner||!ownerOnly.includes(id))&&!(guest&&id==='approvals')&&(id!=='code'||editor));
 return <PreferenceGroup title={tr('footer.footer')} note={tr('footer.hiddenSectionsStayInK')}>
  <div className="footer-settings">
   <ol aria-label={tr('footer.footerSections')}>{rows.map(id=>{const on=!prefs.hidden.includes(id),s=footerSections[id];return <li key={id} data-off={!on||undefined} data-dragging={dragging===id||undefined} draggable
     onDragStart={e=>{setDragging(id);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',id);}} onDragEnd={()=>setDragging(null)}
     onDragOver={e=>{if(dragging&&dragging!==id)e.preventDefault();}} onDrop={e=>{e.preventDefault();if(dragging)controller.move(dragging,id);setDragging(null);}}>
     <span className="grip" title={tr('footer.dragToReorder')} aria-hidden="true"><UiIcon name="grip" size={14}/></span>
     <input type="checkbox" id={`footer-${id}`} checked={on} onChange={()=>controller.toggle(id)}/>
     <UiIcon name={s.icon} size={15}/><label className="footer-name" htmlFor={`footer-${id}`}>{s.label}</label>
     {id==='approvals'&&on&&prefs.approvalsWhenWaiting&&<small>{tr('footer.comesBackWhenSomethingWaits')}</small>}{!on&&<small>{id==='genvr'||id==='terminal'||id==='code'?tr('footer.hiddenStillInKCan'):tr('footer.hiddenStillInK')}</small>}
    </li>;})}</ol>
  </div>
  <PreferenceRow title={tr('footer.show')} icon="sliders"><span role="radiogroup" aria-label={tr('footer.footerShows')} className="perm-seg"><button type="button" role="radio" aria-checked={!prefs.iconsOnly} onClick={()=>prefs.iconsOnly&&void controller.change({iconsOnly:false},tr('footer.namesShown'))}>{tr('footer.iconsAndNames')}</button><button type="button" role="radio" aria-checked={prefs.iconsOnly} onClick={()=>!prefs.iconsOnly&&void controller.change({iconsOnly:true},tr('footer.iconsOnly'))}>{tr('footer.iconsOnly')}</button></span></PreferenceRow>
  {!guest&&<PreferenceRow title={tr('footer.bringApprovalsBackWhenSomething')} description={tr('footer.onlyWhenApprovalsIsHidden')} icon="shield"><input type="checkbox" role="switch" aria-label={tr('footer.bringApprovalsBackWhenSomething')} checked={prefs.approvalsWhenWaiting} onChange={e=>void controller.change({approvalsWhenWaiting:e.target.checked},e.target.checked?tr('footer.approvalsComesBackWhenSomethingWaits'):tr('footer.approvalsStaysHidden'))}/></PreferenceRow>}
  <div className="footer-row"><span/><button type="button" onClick={()=>controller.restore()}>{tr('footer.restoreTheUsualFooter')}</button></div>
 </PreferenceGroup>;
}
