import type {SessionClient} from './session';
import type {UiIconName} from './ui-icons';
import {DEFAULT_FOOTER,FOOTER_PATH,footerPrefs} from './footer-contract.js';
import type {FooterSectionId,FooterValue} from './footer-contract.js';
import { tr } from './i18n';

export type FooterSection=FooterSectionId;
export type FooterPrefs=FooterValue;
type State=Readonly<{prefs:FooterPrefs;undo:FooterPrefs|null;notice:string}>;

/** One name and icon per section, the same in the footer, its menu and Settings. */
export const footerSections:Record<FooterSection,{label:string;icon:UiIconName}>={chat:{get label() { return tr('footer.chat'); },icon:'message'},agents:{get label() { return tr('footer.agents'); },icon:'users'},library:{get label() { return tr('footer.library'); },icon:'book'},board:{get label() { return tr('footer.board'); },icon:'board'},runs:{get label() { return tr('footer.runs'); },icon:'play'},reports:{get label() { return tr('footer.reports'); },icon:'chart'},memory:{get label() { return tr('footer.memory'); },icon:'database'},vault:{get label() { return tr('footer.vault'); },icon:'key'},approvals:{get label() { return tr('footer.approvals'); },icon:'shield'},store:{get label() { return tr('footer.appStore'); },icon:'store'},inbox:{get label() { return tr('inbox.inbox'); },icon:'inbox'},orbit:{get label() { return tr('orbit.orbit'); },icon:'orbit'},computers:{get label() { return tr('footer.computers'); },icon:'screen'},trading:{get label() { return tr('footer.trading'); },icon:'chart'},'content-planner':{get label() { return tr('footer.contentPlanner'); },icon:'calendar'},marketing:{get label() { return tr('footer.marketing'); },icon:'send'},security:{get label() { return tr('footer.security'); },icon:'lock'},genvr:{label:'GenVR',icon:'box'},terminal:{get label() { return tr('footer.terminal'); },icon:'terminal'},code:{get label() { return tr('footer.code'); },icon:'code'},browser:{get label() { return tr('footer.browser'); },icon:'globe'},skills:{get label() { return tr('footer.skills'); },icon:'star'},personalities:{get label() { return tr('footer.personalities'); },icon:'smile'},specialties:{get label() { return tr('footer.specialties'); },icon:'layers'}};
export const usualFooter=():FooterPrefs=>footerPrefs(DEFAULT_FOOTER) as FooterPrefs;

/**
 * The footer choices (SH3). Changes show at once and save in the background;
 * the last one can be undone. Read again when the window comes back, so a
 * change an agent made through MCP shows up.
 */
export class FooterController{
 #state:State={prefs:usualFooter(),undo:null,notice:''};
 #listeners=new Set<()=>void>();
 #seq=0;
 constructor(private client:SessionClient){}
 subscribe=(l:()=>void)=>{this.#listeners.add(l);return()=>{this.#listeners.delete(l);};};
 getSnapshot=()=>this.#state;
 #publish(next:Partial<State>){this.#state={...this.#state,...next};for(const l of this.#listeners)l();}
 async load(){const seq=++this.#seq;try{const r=await this.client.request({method:'GET',path:FOOTER_PATH} as never);if(seq===this.#seq&&r.status===200)this.#publish({prefs:(r.body as {footer:FooterPrefs}).footer});}catch{/* the usual footer stays */}}
 /** Shows the change now; on failure goes back and says so. */
 async change(change:Partial<FooterPrefs>,notice:string){
  const before=this.#state.prefs,seq=++this.#seq;
  this.#publish({prefs:footerPrefs({...before,...change}) as FooterPrefs,undo:before,notice});
  try{const r=await this.client.request({method:'PUT',path:FOOTER_PATH,body:change} as never);if(r.status!==200)throw Error();if(seq===this.#seq)this.#publish({prefs:(r.body as {footer:FooterPrefs}).footer});}
  catch{if(seq===this.#seq)this.#publish({prefs:before,undo:null,notice:tr('footer.theFooterChangeWasNotSaved')});}
 }
 toggle(id:FooterSection){const {hidden}=this.#state.prefs,on=hidden.includes(id);void this.change({hidden:on?hidden.filter(x=>x!==id):[...hidden,id]},on?tr('footer.sectionShown',{label:footerSections[id].label}):tr('footer.sectionHidden',{label:footerSections[id].label}));}
 move(id:FooterSection,before:FooterSection|null){if(id===before)return;const order=this.#state.prefs.order.filter(x=>x!==id),at=before?order.indexOf(before):order.length;order.splice(at<0?order.length:at,0,id);void this.change({order},tr('footer.sectionMoved',{label:footerSections[id].label}));}
 restore(){const u=usualFooter();void this.change({order:u.order,hidden:u.hidden,iconsOnly:u.iconsOnly,approvalsWhenWaiting:u.approvalsWhenWaiting},tr('footer.theUsualFooterIsBack'));}
 undo(){const u=this.#state.undo;if(!u)return;void this.change({order:u.order,hidden:u.hidden,iconsOnly:u.iconsOnly,approvalsWhenWaiting:u.approvalsWhenWaiting},tr('footer.undone')).then(()=>this.#publish({undo:null}));}
 clearNotice(){if(this.#state.notice)this.#publish({notice:''});}
}

const shared=new WeakMap<SessionClient,FooterController>();
/** One controller per signed-in client, shared by the footer and Settings. */
export function footerFor(client:SessionClient){let c=shared.get(client);if(!c){c=new FooterController(client);shared.set(client,c);}return c;}
