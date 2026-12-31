import {CompanyRow,ModelProvidersPlace} from './CompanyPlaces';
import {useCompanies} from './companies';
import {Fragment,createContext,useCallback,useContext,useEffect,useRef,useState} from 'react';
import type {KeyboardEvent as ReactKeyboardEvent,MouseEvent as ReactMouseEvent} from 'react';
import {createPortal} from 'react-dom';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {ContextMenu,IconButton,Notice,Sheet,useMenu} from './desktop-ui';
import type {MenuItem} from './desktop-ui';
import {STORE_PATH,STORE_INSTALL_PATH,STORE_UNINSTALL_PATH,STORE_PRIVATE_PATH,storeJobPath,storeMediaPath} from './apps-contract.js';
import type {StoreData,StoreItem,StoreChange,StoreJob,PrivateAdd,WorkspaceApp,StoreMedia} from './apps-contract.js';
import {WorkspaceApplications} from './WorkspaceApplications';
import {SetupsPlace,SetupPage} from './StoreSetups';

/** APPS-06 (board Apps6): the four steps of adding an app from the Girru Store. */
/** A size in MB for the download line (one decimal under 10 MB). */
const mb=(n:number)=>{const v=n/1048576;return `${v<10?v.toFixed(1):Math.round(v)} MB`;};
// Second value: a key, read when shown so the chosen language is used.
const ADD_STEPS:[string,string][]=[['getting','store.addStepGetting'],['checking','store.addStepChecking'],['setting-up','store.addStepSettingUp'],['adding','store.addStepAdding']];
const plainTable=(t:string,app:string)=>t.replace(new RegExp('^'+app.replace(/-/g,'_')+'_'),'').replace(/_/g,' ');
import {initial} from './memory-desktop';
import {skillTitle} from './skill-display';
import { tr, trn, dateLocale } from './i18n';
import {AvatarSetsPlace} from './AvatarSetsPlace';
import {DownloadsPlace,needsYou,useDownloads} from './DownloadsPlace';
/** Coding-app add-ons keep their package names; show them as words ("code-review" → "Code review"). */
export const itemName=(x:Pick<StoreItem,'name'|'source'>)=>x.source==='girru'?x.name:skillTitle(x.name);

/** The Store sidebar lists only kinds (SA1 v2); categories are the row at the top of the page. */
export type StoreKind='all'|'app'|'mcp'|'skill'|'specialty';
/** A kind row whose label (index 1) is read when shown, in the chosen language. */
const kindRow=(kind:StoreKind,key:string,icon:UiIconName):[StoreKind,string,UiIconName]=>{const row:[StoreKind,string,UiIconName]=[kind,'',icon];Object.defineProperty(row,1,{get:()=>tr(key),enumerable:true});return row;};
export const STORE_KINDS:ReadonlyArray<[StoreKind,string,UiIconName]>=[kindRow('all','store.kindAll','store'),kindRow('app','store.kindApps','puzzle'),kindRow('mcp','store.kindMcpServers','server'),kindRow('skill','store.kindSkills','star'),kindRow('specialty','store.kindSpecialties','layers')];
/** What the page shows: a kind, a category of the row ('all' for every one), and a "See all" shelf. */
export type StoreView={kind:StoreKind;category:string;shelf:'girru'|'new'|null;local?:'claude-code'|'codex'|null;mine?:boolean;setups?:boolean;avatars?:boolean;downloads?:boolean;companies?:boolean};
/** SA6: long lists draw this many rows, then the next part as you near the end (or press Show more). */
export const STORE_PART=40;
/** How many rows of a long list are drawn: one part to start, one more each time the end comes near. */
export function useShown(reset:unknown){
 const [shown,setShown]=useState(STORE_PART),end=useRef<HTMLDivElement|null>(null);
 useEffect(()=>setShown(STORE_PART),[reset]);
 useEffect(()=>{const el=end.current;if(!el||typeof IntersectionObserver==='undefined')return;const o=new IntersectionObserver(e=>{if(e.some(x=>x.isIntersecting))setShown(n=>n+STORE_PART);},{rootMargin:'400px'});o.observe(el);return()=>o.disconnect();});
 return {shown,more:()=>setShown(n=>n+STORE_PART),end};
}
/** A private app or a Store app from My apps, as the Store's Remove expects it. */
export const addedItem=(app:Pick<WorkspaceApp,'name'|'sourceId'|'origin'>&Partial<Pick<WorkspaceApp,'id'>>):StoreItem=>({id:app.id==='genvr'?'girru:genvr':`${app.origin==='private'?'private':'store'}:${app.sourceId}`,kind:'app',source:'girru',name:app.name,summary:'',description:'',icon:'puzzle',maker:'',verified:false,version:null,updated:null,category:'more',permissions:[],worksWith:[],languages:[],pricing:'free',plans:[],stage:'ready',state:'installed',present:true,update:null,hash:'0'.repeat(64),images:[]});
/** SA5: the coding apps whose add-ons get a place of their own ("On this computer"). */
export const LOCAL_APPS:ReadonlyArray<['claude-code'|'codex',string]>=[['claude-code','Claude Code'],['codex','Codex']];
export type StoreSort='new'|'az';
export type IncludedApp='channels'|'genvr'|'trading'|'content-planner'|'terminal'|'code'|'browser'|'security'|'marketing';
/** Where an item comes from, in the words of its chip. */
export const sourceChip=(x:Pick<StoreItem,'id'|'source'>)=>x.source==='girru'?(x.id.startsWith('girru:')?tr('store.madeByGirru'):tr('store.girruSRegistry')):x.source==='codex'?tr('store.codexAddOn'):tr('store.claudeCodeAddOn');
const TINT:Record<string,string>={marketing:'#E07AB0',sales:'#5FB37A',developer:'#9AA4B2',worlds:'#6FD3C7',trading:'#F0C27A',productivity:'#7AA5FF',more:'#B49AF0'};
const ICONS=new Set<string>(['globe','chart','terminal','code','send','headset','calendar','puzzle','store','heart','briefcase','message','search','shield']);
// CODE-STORE-01: a Girru app added from the Store (Code) opens like one that comes with Girru.
// The Security app (store id 'waf-security') opens as a built-in page (its UI is served by its own
// backend and embedded by the shell), so it is treated as an included app whenever it is present.
const includedApp=(x:StoreItem)=>x.kind==='app'&&['store:seo','seo'].includes(x.id)&&x.state==='installed'?'marketing' as IncludedApp:x.kind==='app'&&x.id==='waf-security'?'security' as IncludedApp:x.id==='store:browser'&&x.state==='installed'?'browser':x.id==='store:trading'&&x.state==='installed'?'trading':x.id==='store:content-planner'&&x.state==='installed'?'content-planner':x.id==='store:agent-connect'&&x.state==='installed'?'channels':(x.state==='included'||(x.state==='installed'&&x.id.startsWith('girru:')))&&x.kind==='app'?x.id.slice(6) as IncludedApp:null;
/** Search: every kind and source; names that match first, then the rest of the words. */
export const matchStore=(items:StoreItem[],query:string)=>{const q=query.trim().toLowerCase();if(!q)return [];const named=(x:StoreItem)=>itemName(x).toLowerCase().includes(q)||x.name.toLowerCase().includes(q);return [...items.filter(named),...items.filter(x=>!named(x)&&`${x.summary} ${x.maker} ${x.description}`.toLowerCase().includes(q))];};
/** New first (the newest update date; items without one keep the store's order after them), or A–Z by name. */
export const sortStore=(items:StoreItem[],sort:StoreSort)=>sort==='az'?[...items].sort((a,b)=>itemName(a).localeCompare(itemName(b))):items.map((x,i)=>[x,i] as const).sort(([a,i],[b,j])=>(b.updated??'').localeCompare(a.updated??'')||i-j).map(([x])=>x);
/** The items of one view, sorted. */
export function viewItems(data:StoreData,view:StoreView,sort:StoreSort):StoreItem[]{
 // SA5: a coding app's place lists only its add-ons turned on on this computer.
 if(view.local)return sortStore(data.items.filter(x=>x.source===view.local&&x.present),'az');
 const shelf=view.shelf==='girru'?new Set(data.collections.find(c=>c.id==='made-by-girru')?.items??[]):null;
 return sortStore(data.items.filter(x=>(view.kind==='all'||x.kind===view.kind)&&(view.category==='all'||x.category===view.category)&&(!shelf||shelf.has(x.id))),sort);
}

/** One read for the whole Store; read again after Add or Remove. */
export function useStore(client:SessionClient,enabled:boolean,refresh:number){
 const [data,setData]=useState<StoreData|null>(null),[error,setError]=useState(false),[n,setN]=useState(0);
 useEffect(()=>{if(!enabled)return;let stopped=false;setError(false);void client.request({method:'GET',path:STORE_PATH} as never).then(r=>{if(stopped)return;if(r.status!==200){setError(true);return;}setData(r.body as StoreData);}).catch(()=>{if(!stopped)setError(true);});return()=>{stopped=true;};},[client,enabled,refresh,n]);
 return {data,error,reload:useCallback(()=>setN(x=>x+1),[])};
}

/** The item's real icon on its category's colour; its initial when it has none. */
export function StoreIcon({item,size=44}:{item:Pick<StoreItem,'icon'|'name'|'category'>;size?:number}){
 return <span className="st-icon" aria-hidden="true" style={{'--tint':TINT[item.category]??TINT.more,inlineSize:size,blockSize:size,borderRadius:Math.round(size*.26),fontSize:Math.round(size*.42)} as never}>{item.icon&&ICONS.has(item.icon)?<UiIcon name={item.icon as UiIconName} size={Math.round(size*.46)}/>:initial(item.name)}</span>;
}
/**
 * STORE-LOOK-01 (boards ST1–ST4): an item's pictures, asked for by checksum only. Girru serves a
 * picture only when the reviewed index lists it; the window keeps one copy per picture.
 */
const MediaClient=createContext<SessionClient|null>(null);
const media=new Map<string,Promise<string|null>>();
export function useStoreImage(client:SessionClient|null,sha:string|undefined){
 const [url,setUrl]=useState<string|null>(null);
 useEffect(()=>{setUrl(null);if(!client||!sha)return;let stopped=false;
  let read=media.get(sha);
  // A data: address (the window's policy allows data: pictures, not blob:); type and base64 are checked by the contract.
  if(!read){read=client.request({method:'GET',path:storeMediaPath(sha)} as never).then(r=>{
    if(r.status!==200)return null;const m=r.body as StoreMedia;return `data:${m.type};base64,${m.data}`;}).catch(()=>null);
   media.set(sha,read);void read.then(u=>{if(!u)media.delete(sha);});}
  void read.then(u=>{if(!stopped)setUrl(u);});return()=>{stopped=true;};},[client,sha]);
 return sha?url:null;
}
const coverOf=(x:StoreItem)=>x.images?.find(i=>i.role==='cover');
/** The cover picture; without one, the item's icon on its category's colour. */
function Cover({item,size=48}:{item:StoreItem;size?:number}){
 const cover=coverOf(item),url=useStoreImage(useContext(MediaClient),cover?.sha256);
 return <span className="st-cover" style={{'--tint':TINT[item.category]??TINT.more} as never}>{url?<img src={url} alt={cover?.alt||''}/>:<StoreIcon item={item} size={size}/>}</span>;
}
/** STORE-LABELS-01 / STORE-PRICING-01: the price word; never "Free" for an app that costs money somewhere. */
export const priceWord=(x:{pricing?:string})=>x.pricing==='free_plan'?tr('store.freePlan'):x.pricing==='usage'?tr('store.payAsYouGo'):x.pricing==='paid'?tr('store.paid'):x.pricing==='other'?tr('store.seeDetails'):tr('store.free');
/** STORE-PRICING-01: who takes the money, when the item's own maker bills the owner's account. */
export const billedLine=(x:{pricing?:string;billedBy?:string;maker?:string})=>x.billedBy==='provider'&&x.pricing&&x.pricing!=='free'&&x.pricing!=='other'&&x.maker?tr('store.billedByMaker',{name:x.maker}):null;
/** Where it comes from, then Free or Installed (no ratings or install counts until they are real). */
function Chips({item}:{item:StoreItem}){
 return <span className="st-chips"><span className="st-chip" data-tone={item.source}>{sourceChip(item)}</span>
  {item.state==='included'||item.state==='installed'?<span className="st-chip" data-tone="ok"><UiIcon name="check" size={11}/>{tr('store.installed')}</span>:item.state==='elsewhere'?(item.present&&<span className="st-chip" data-tone="ok">{tr('store.onThisComputer')}</span>):<span className="st-chip">{priceWord(item)}</span>}{item.stage==='preview'&&<span className="st-chip" data-tone="preview" title={tr('store.notCompleteYet')}>{tr('store.inDevelopment')}</span>}</span>;
}

/**
 * Store (STORE-UI-01, boards SA1–SA4 v2): its own footer section. The sidebar
 * lists only kinds; the category row sits at the top of the page; search is
 * the sidebar field (⌘F) across every kind and source. Opening an item shows
 * its page (SA2); Get opens a short sheet (SA3); updates that need the owner
 * are a toolbar icon with a badge.
 */
export function StoreWorkspace({client,active,sidebarSlot,onOpenApp,request,onPermissions,onAccounts,footerItem,canCode=true,canBrowser=false,codeMissing=false,onOpenAgent,onOpenAgents,onOpenCard}:{client:SessionClient;codeMissing?:boolean;active:boolean;sidebarSlot?:HTMLElement|null;onOpenApp:(id:IncludedApp)=>void;onOpenAgent?:(id:string)=>void;onOpenAgents?:()=>void;onOpenCard?:(boardId:string,cardId:string)=>void;request?:{updates:boolean;n:number;local?:'claude-code'|'codex';mine?:boolean;item?:string;search?:string;downloads?:boolean;company?:string|true};onPermissions:()=>void;onAccounts:()=>void;footerItem?:(id:string)=>MenuItem|null;canCode?:boolean;canBrowser?:boolean}){
 const owner=client.getSnapshot().user?.role==='owner',store=useStore(client,active&&owner,0),{data,error}=store,onReload=store.reload;
 // SA6 (Mohamed): the owner's Store opens on All, then My apps (what is on this computer), then the kinds; others have My apps only.
 const [view,setView]=useState<StoreView>({kind:'all',category:'all',shelf:null,mine:!owner}),[mineRefresh,setMineRefresh]=useState(0),[folderOpen,setFolderOpen]=useState(false),[folder,setFolder]=useState(''),[sort,setSort]=useState<StoreSort>('new'),[query,setQuery]=useState('');
 const [page,setPage]=useState<string|null>(null),[updatesOpen,setUpdatesOpen]=useState(false),[adding,setAdding]=useState<StoreItem|null>(null),[busy,setBusy]=useState(false),[problem,setProblem]=useState(''),[toast,setToast]=useState<{id:number;text:string;undo:boolean;show?:unknown}|null>(null);
 const [progress,setProgress]=useState<{item:StoreItem;step:string;received?:number;total?:number;result?:{ok:boolean;message:string}}|null>(null),[removing,setRemoving]=useState<{item:StoreItem;data:{table:string;rows:number}[]}|null>(null);
 const undoRef=useRef<(()=>void)|null>(null),search=useRef<HTMLInputElement>(null),scroll=useRef<HTMLDivElement>(null),{menu,at,close}=useMenu();
 useEffect(()=>{if(request?.updates)setUpdatesOpen(true);if(request?.local||request?.mine){setView({kind:'all',category:'all',shelf:null,local:request.local??null,mine:!!request.mine});setPage(null);setQuery('');}
  // CODE-STORE-01: "Code" while it is not installed opens its page here (Get, then the usual steps).
  if(request?.downloads&&owner){setView({kind:'all',category:'all',shelf:null,downloads:true});setPage(null);setQuery('');return;}
  if(request?.company&&owner){setView({kind:'all',category:'all',shelf:null,companies:true});setPage(null);setQuery('');setCompanyOpen(o=>({id:request.company===true?undefined:request.company,n:(o?.n??0)+1}));return;}
  if(request?.item&&!owner){setProblem(tr('store.askTheWorkspaceOwnerTo'));return;}
  if(request?.item){setView(v=>({...v,mine:false,local:null,shelf:null}));setQuery('');setPage(request.item);}
  // CHAT-STORE-01: "Show all in the Store" from a chat card opens the Store's search with the agent's words.
  if(request?.search&&owner){setView({kind:'all',category:'all',shelf:null,mine:false});setPage(null);setQuery(request.search);}},[request?.n]);
 const [picked,setPicked]=useState<string|null>(null),[companyOpen,setCompanyOpen]=useState<{id?:string;n:number}>({n:0}),[companiesFresh,setCompaniesFresh]=useState(0);
 const show=(next:Partial<StoreView>)=>{setView(v=>({...v,shelf:null,local:null,mine:false,setups:false,avatars:false,downloads:false,companies:false,...next}));setPage(null);setPicked(null);setQuery('');scroll.current?.scrollTo?.(0,0);};
 const item=page?data?.items.find(x=>x.id===page)??null:null;
 const say=(text:string,undo?:()=>void)=>{undoRef.current=undo??null;setToast({id:Date.now(),text,undo:!!undo});};
 const change=async(path:string,body:object)=>{const r=await client.request({method:'POST',path,body} as never);return r.body as StoreChange;};
 async function add(x:StoreItem){
  setBusy(true);setProblem('');
  try{const r=await change(STORE_INSTALL_PATH,{id:x.id,hash:x.hash});
   if('ok' in r&&r.job){setAdding(null);void follow(x,r.job);}
   else if('ok' in r){setAdding(null);onReload();say(tr('store.nameAdded', { name: String(itemName(x)) }),()=>void remove(x,true));}
   else{const m=r.message||tr('store.itCouldNotBeAdded');if(adding)setProblem(m);else setProgress({item:x,step:'getting',result:{ok:false,message:m}});if(r.code==='changed')onReload();}
  }catch{const m=tr('store.itCouldNotBeAddedTryAgain');if(adding)setProblem(m);else setProgress({item:x,step:'getting',result:{ok:false,message:m}});}finally{setBusy(false);}
 }
 /** An app from the Girru Store is added by a job: one line under it shows each step (no progress page). */
 async function follow(x:StoreItem,job:string){
  setProgress({item:x,step:'getting'});
  for(let n=0;n<600;n++){
   await new Promise(r=>setTimeout(r,600));
   let j:StoreJob;try{j=(await client.request({method:'GET',path:storeJobPath(job)} as never)).body as StoreJob;}catch{continue;}
   if('code' in j){setProgress(null);say(tr('store.girruLostTrackOfAdding'));return;}
   // The result stays on the line until the owner closes it: a fading notice was easy to miss (Mohamed, 2026-11-04).
   if(j.done){if(j.ok){setMineRefresh(n=>n+1);window.dispatchEvent(new Event('girru:apps-changed'));}setProgress({item:x,step:j.step,result:{ok:!!j.ok,message:j.message||(j.ok?tr('store.nameAdded', { name: String(itemName(x)) }):tr('store.itCouldNotBeAdded'))}});onReload();return;}
   setProgress({item:x,step:j.step,received:j.received,total:j.total});
  }
  setProgress({item:x,step:'getting',result:{ok:false,message:tr('store.girruStoppedWaitingForIt')}});
 }
 async function remove(x:StoreItem,quiet=false,confirm=false){
  try{const r=await change(STORE_UNINSTALL_PATH,confirm?{id:x.id,confirm:true}:{id:x.id});
   // APPS-06: an app that keeps data of its own asks once; Girru saves a copy first.
   if(!('ok' in r)&&r.code==='has_data'&&r.data){setRemoving({item:x,data:r.data});return;}
   setRemoving(null);onReload();
   if('ok' in r&&x.id==='store:agent-connect'){setMineRefresh(n=>n+1);window.dispatchEvent(new Event('girru:apps-changed')); say(`${tr('store.agentConnectRemoved')} ${r.restart==='auto'?tr('store.girruStartsAgainToFinish'):tr('store.restartGirruToFinish')}`);return;}
   if('ok' in r&&['store:call-center','store:trading','store:content-planner','store:browser'].includes(x.id)){setMineRefresh(n=>n+1);window.dispatchEvent(new Event('girru:apps-changed')); say(`${tr('store.appRemovedDataKept',{name:itemName(x)})} ${r.restart==='auto'?tr('store.girruStartsAgainToFinish'):tr('store.restartGirruToFinish')}`);return;}
   if('ok' in r&&x.id==='girru:genvr'){setMineRefresh(n=>n+1);window.dispatchEvent(new Event('girru:apps-changed')); say(`${tr('store.genvrRemoved')} ${r.restart==='auto'?tr('store.girruStartsAgainToFinish'):tr('store.restartGirruToFinish')}`);return;}
   if('ok' in r&&x.id==='girru:code'){say(tr('store.codeRemoved'));return;}
   if('ok' in r&&(x.id.startsWith('store:')||x.id.startsWith('private:'))){if(x.id.startsWith('private:'))setMineRefresh(n=>n+1);window.dispatchEvent(new Event('girru:apps-changed')); say(`${r.copied?tr('store.removedNameCopySaved',{name:itemName(x)}):tr('store.removedName',{name:itemName(x)})} ${r.restart==='auto'?tr('store.girruStartsAgainToFinish'):tr('store.itLeavesWhenGirruStarts')}`);return;}if(!quiet)say('ok' in r?tr('store.removedName',{name:itemName(x)}):r.message||tr('store.itCouldNotBeRemoved'),'ok' in r?()=>void change(STORE_INSTALL_PATH,{id:x.id,hash:x.hash}).then(onReload):undefined);}
  catch{say(tr('store.itCouldNotBeRemovedTryAgain'));}
 }
 /** SA6: a private app from a folder on this computer; checked like a Store app, never listed in the Store. */
 async function addFolder(){
  setBusy(true);setProblem('');
  try{const r=(await client.request({method:'POST',path:STORE_PRIVATE_PATH,body:{folder:folder.trim()}} as never)).body as PrivateAdd;
   if('ok' in r){setFolderOpen(false);setFolder('');setMineRefresh(n=>n+1);window.dispatchEvent(new Event('girru:apps-changed')); say(`${tr('store.addedFromAFolder',{name:String(r.name)})} ${r.restart==='auto'?tr('store.girruStartsAgainToFinish'):tr('store.startGirruAgainToFinishShort')}`);}
   else setProblem(r.message||tr('store.itCouldNotBeAdded'));
  }catch{setProblem(tr('store.itCouldNotBeAdded2'));}finally{setBusy(false);}
 }
 /** The one action of an item: Open what comes with Girru, Get what is free, read about the rest. */
 const act=(x:StoreItem)=>{if(x.kind==='setup'){setPage(x.id);return;}const app=includedApp(x);if(app)onOpenApp(app);else if(x.state==='available'){setProblem('');setAdding(x);}else setPage(x.id);};
 // Skills and specialties that come with Girru have no Open of their own: their page says where they are.
 const actionLabel=(x:StoreItem)=>includedApp(x)?tr('store.open'):x.state==='available'?tr('store.get'):null;
 const itemMenu=(x:StoreItem):MenuItem[]=>x.kind==='setup'?[{label:tr('store.open'),icon:'open',run:()=>setPage(x.id)}]:[{label:tr('store.showDetails'),icon:'info',run:()=>setPage(x.id)},...(actionLabel(x)?[{label:actionLabel(x)!,icon:x.state==='included'?'open':'download',run:()=>act(x)} as MenuItem]:[]),...(x.state==='installed'&&x.update&&x.id.startsWith('girru:')?[{label:tr('store.updateTo', { update: String(x.update) }),icon:'download',run:()=>void add(x)} as MenuItem]:[]),...(x.state==='installed'?['sep' as const,{label:tr('store.remove2'),icon:'trash',run:()=>void remove(x)} as MenuItem]:[])];
 const onKey=(e:ReactKeyboardEvent)=>{if(e.defaultPrevented||(e.currentTarget as HTMLElement).querySelector('.dk-sheet'))return;const mod=e.metaKey||e.ctrlKey,k=e.key.toLowerCase();if(mod&&k==='f'){e.preventDefault();search.current?.focus();}else if(mod&&e.key==='['&&page){e.preventDefault();setPage(null);}else if(mod&&k==='r'){e.preventDefault();onReload();}};
 const open=(x:StoreItem)=>setPage(x.id),ctx=(x:StoreItem)=>(e:ReactMouseEvent)=>at(e,itemMenu(x));
 const kindTitle=STORE_KINDS.find(([k])=>k===view.kind)![1],category=data?.categories.find(c=>c.id===view.category);
 const mine=!!view.mine||!owner,searching=!mine&&!!query.trim(),setups=!mine&&!searching&&!!view.setups,avatars=!mine&&!searching&&!setups&&!!view.avatars,downloads=!mine&&!searching&&!setups&&!avatars&&!!view.downloads,companies=!mine&&!searching&&!setups&&!avatars&&!downloads&&!!view.companies,home=!searching&&!mine&&!setups&&!avatars&&!downloads&&!companies&&view.kind==='all'&&view.category==='all'&&!view.shelf&&!view.local;
 const localTitle=LOCAL_APPS.find(([k])=>k===view.local)?.[1]??null;
 const title=item?itemName(item):mine?tr('store.myApps'):searching?tr('store.searchTitle'):setups?tr('store.setupsTitle'):avatars?tr('avatar-sets.avatars'):downloads?tr('downloads.title'):companies?tr('model-providers.title'):localTitle?localTitle:view.shelf==='girru'?tr('store.madeByGirru'):view.shelf==='new'?tr('store.newInTheStore'):category?category.title:kindTitle;
 // ST3/ST5: skills, specialties, MCP servers and a coding app's add-ons are a list; the selected one shows beside it.
 const inspecting=!item&&!searching&&!setups&&!avatars&&!downloads&&!companies&&!home&&(!!view.local||view.kind==='skill'||view.kind==='specialty'||view.kind==='mcp');
 const count=(k:StoreKind)=>data?(k==='all'?data.items.length:data.items.filter(x=>x.kind===k).length):null;
 const place=(on:boolean,label:string,icon:UiIconName,n:number|null|string,run:()=>void,key?:string,tip?:string)=><button type="button" key={key??label} className="nav-item dk-place" title={tip} aria-current={on?'page':undefined} onClick={run}><UiIcon name={icon} size={15}/><span className="dk-place-name">{label}</span>{n!==null&&n!==0&&<span className="dk-count">{n}</span>}</button>;
 const kindOn=(k:StoreKind)=>view.kind===k&&!view.local&&!view.setups&&!view.avatars&&!view.downloads&&!view.companies&&!mine&&!searching;
 const [characterDownloads,setCharacterDownloads]=useState(false);
 const dl=useDownloads(client,owner&&active,active&&downloads),dlAsks=dl.rows?needsYou(dl.rows).length:0;
 const items=!data?[]:searching?matchStore(data.items,query):viewItems(data,view,view.shelf==='new'?'new':sort);
 const updates=data?.items.filter(x=>x.update)??[];
 const {shown,more,end}=useShown(`${view.kind}|${view.category}|${view.shelf}|${view.local}|${mine}|${query}|${sort}`);
 const companyPlace=place(companies,tr('model-providers.title'),'cpu',null,()=>show({kind:'all',category:'all',companies:true}),'companies',tr('model-providers.placeTip'));
 const found=useCompanies(client,owner&&active&&searching).data?.companies.filter(c=>`${c.name} ${c.info?.summary??''} ${c.info?.maker??''}`.toLowerCase().includes(query.trim().toLowerCase()))??[];
 const nav=<nav className="dk-sidebar store-places" aria-label={tr('store.storePlaces')}>
  <div className="dk-side-top"><label className="dk-search"><UiIcon name="search" size={13}/><input ref={search} type="search" aria-label={mine?tr('store.searchMyApps'):tr('store.searchTheStore')} value={query} onChange={e=>{setQuery(e.target.value);setPage(null);}} placeholder={mine?tr('store.searchMyAppsF'):tr('store.searchTheStoreF')}/></label></div>
  {owner&&STORE_KINDS.filter(([k])=>k==='all').map(([k,label,icon])=>place(kindOn(k),label,icon,count(k),()=>show({kind:k,category:'all'}),k))}
  <button type="button" className="nav-item dk-place" aria-current={mine?'page':undefined} onClick={()=>show({mine:true})}><UiIcon name="layers" size={15}/><span className="dk-place-name">{tr('store.myApps')}</span></button>
  {owner&&STORE_KINDS.filter(([k])=>k!=='all').map(([k,label,icon])=><Fragment key={k}>{k==='specialty'&&companyPlace}{place(kindOn(k),label,icon,count(k),()=>show({kind:k,category:'all'}),k)}</Fragment>)}
  {owner&&place(setups,tr('store.setupsTitle'),'briefcase',data?data.items.filter(x=>x.kind==='setup').length:null,()=>show({kind:'all',category:'all',setups:true}),'setups',tr('store.readyCompaniesInOneStep'))}
  {owner&&place(avatars,tr('avatar-sets.avatars'),'person',null,()=>show({kind:'all',category:'all',avatars:true}),'avatars',tr('avatar-sets.avatarsTip'))}
  {owner&&place(downloads,tr('downloads.title'),'download',dlAsks||null,()=>{setCharacterDownloads(false);show({kind:'all',category:'all',downloads:true});},'downloads',dlAsks?tr('downloads.placeTipAsks',{count:String(dlAsks)}):tr('downloads.placeTip'))}
  {owner&&data&&LOCAL_APPS.some(([src])=>data.items.some(x=>x.source===src))&&<><p className="section-label dk-label st-local-label">{tr('store.onThisComputer')}</p>
   {LOCAL_APPS.filter(([src])=>data.items.some(x=>x.source===src)).map(([src,label])=>place(view.local===src&&!searching,label,'code',data.items.filter(x=>x.source===src&&x.present).length,()=>show({kind:'all',category:'all',local:src}),src,`Add-ons turned on in ${label} on this computer`))}</>}
 </nav>;
 return <MediaClient.Provider value={client}><section className="store-workspace" data-inline-sidebar={!sidebarSlot||undefined} aria-label={tr('store.appStore')} onKeyDown={onKey}>{active&&sidebarSlot?createPortal(nav,sidebarSlot):!sidebarSlot?nav:null}
 <div className="apps-main st-store">
  <header className="apps-toolbar">{item&&<IconButton icon="arrow-left" label={tr('store.back')} shortcut="⌘[" onClick={()=>setPage(null)}/>}<h2>{title}</h2>
   {mine?<span className="st-tools"><IconButton icon="refresh" label={tr('store.lookAgain')} onClick={()=>setMineRefresh(n=>n+1)}/>
    {owner&&<IconButton icon="more" label={tr('store.more')} onClick={e=>at(e,[{label:tr('store.addAnAppFromA'),icon:'folder',run:()=>{setProblem('');setFolderOpen(true);}}])}/>}</span>
   :<span className="st-tools">{!item&&!searching&&!setups&&!avatars&&!downloads&&!companies&&!view.local&&data&&data.categories.length>0&&<button type="button" className="st-cat-menu" aria-haspopup="menu" title={tr('store.showOneCategory')} onClick={e=>at(e,[{label:tr('store.allCategories'),icon:'store',checked:view.category==='all',run:()=>show({kind:view.kind,category:'all'})},'sep',...data.categories.map(c=>({label:c.title,icon:(ICONS.has(c.icon)?c.icon:'puzzle') as UiIconName,checked:view.category===c.id,run:()=>show({kind:view.kind,category:c.id})}))])}><UiIcon name="filter" size={13}/>{category?category.title:tr('store.allCategories')}<UiIcon name="chevron-down" size={12}/></button>}
   <IconButton icon="refresh" label={updates.length?tr('store.updatesThatNeedYourOk', { length: String(updates.length) }):tr('store.updates')} badge={updates.length||undefined} onClick={()=>setUpdatesOpen(true)}/>
   <IconButton icon="more" label={tr('store.more')} onClick={e=>at(e,[{label:tr('store.checkForNewApps'),icon:'refresh',shortcut:'⌘R',run:()=>{onReload();setCompaniesFresh(n=>n+1);}},{label:tr('store.updates'),icon:'download',run:()=>setUpdatesOpen(true)}])}/></span>}</header>
  {mine?<div className="apps-mine">
   <WorkspaceApplications client={client} active={active&&mine} query={query} refresh={mineRefresh} onOpen={id=>onOpenApp(id)} onCode={canCode?()=>onOpenApp('code'):codeMissing?()=>{setView(v=>({...v,mine:false,local:null,shelf:null}));setQuery('');setPage('girru:code');}:undefined} codeMissing={!canCode&&codeMissing} onBrowser={canBrowser?()=>onOpenApp('browser'):undefined} onPermissions={onPermissions} onAccountConnections={onAccounts} footerItem={footerItem} onRemove={owner?app=>void remove(addedItem(app)):undefined}/>
  </div>
  :<div className="st-scroll" ref={scroll}>
   {searching&&found.length>0&&<section className="st-list" aria-label={tr('model-providers.title')}><p className="st-group">{tr('model-providers.title')}</p>{found.map(c=><CompanyRow key={c.id} company={c} onOpen={()=>{show({kind:'all',category:'all',companies:true});setCompanyOpen(o=>({id:c.id,n:o.n+1}));}}/>)}</section>}
   {companies?<ModelProvidersPlace client={client} active={active&&companies} open={companyOpen} fresh={companiesFresh}/>
   :error&&!data?<div className="dk-empty st-empty"><p>{tr('store.theStoreCouldNotBe')}</p><button type="button" onClick={onReload}>{tr('store.tryAgain')}</button></div>
   :!data?<p className="st-empty" role="status">{tr('store.readingTheStore')}</p>
   :item&&item.kind==='setup'&&item.setup?<SetupPage key={item.id} client={client} data={data} useMedia={sha=>useStoreImage(client,sha)} item={item} onChanged={onReload} onOpenAgent={id=>onOpenAgent?.(id)} onOpenAgents={()=>onOpenAgents?.()} onOpenCard={(b,c)=>onOpenCard?.(b,c)} onMenu={(e,items)=>at(e,items)} say={say}/>
   :item?<AppPage item={item} data={data} onAct={act} onUpdate={()=>void add(item)} onRemove={()=>void remove(item)} onCategory={id=>show({category:id})}/>
   :avatars?<AvatarSetsPlace installed={dl.rows?.some(r=>r.id==='girru-characters-2d'&&r.state==='added')??false} onDownloads={()=>{setCharacterDownloads(true);show({kind:'all',category:'all',downloads:true});}} client={client} active={active&&avatars} say={say}/>
   :downloads?<DownloadsPlace device={dl.device} initialFilter={characterDownloads?'characters':'all'} onAvatars={()=>show({kind:'all',category:'all',avatars:true})} client={client} rows={dl.rows} failed={dl.failed} reload={dl.reload} say={say} onMenu={(e,items)=>at(e,items)}/>
   :setups?<SetupsPlace data={data} useMedia={sha=>useStoreImage(client,sha)} onOpen={open} onMenu={ctx}/>
   :home?<Home data={data} onOpen={open} onAct={act} onMenu={ctx} onShelf={shelf=>{show({});setView(v=>({...v,shelf}));}} onKind={k=>show({kind:k,category:'all'})}/>
   :view.local&&!items.length?<p className="st-empty">{trn('store.noAddOnsOnThis', { localTitle: localTitle, localTitle2: localTitle })}</p>
   :!items.length?<p className="st-empty">{searching?tr('store.nothingInTheStoreMatches'):view.kind==='all'||view.kind==='app'?tr('store.nothingInThisCategoryYet'):tr('store.noInTheStoreYet', { value: String(kindTitle==='MCP servers'?kindTitle:kindTitle.toLowerCase()) })}</p>
   :(()=>{const listed=items.slice(0,shown),sel=inspecting?(listed.find(x=>x.id===picked)??listed[0]):null;
    // ST5: a coding app's add-ons, grouped by who made them; the place says once where they are turned on.
    const grid=!searching&&!view.local&&view.kind==='app';
    const groups=view.local?[...new Set(listed.map(x=>x.maker||tr('store.otherMaker')))]:[null];
    const rowOf=(x:StoreItem,i:number)=><Row key={x.id} item={x} rank={searching||view.local?undefined:i+1} onOpen={inspecting?y=>setPicked(y.id):open} onDetails={open} onAct={act} label={actionLabel(x)} onMenu={ctx(x)} selected={sel?.id===x.id} bare={!!view.local}/>;
    const list=<section className="st-list" aria-label={title}>
     {!searching&&!view.shelf&&!view.local&&<header className="st-list-head"><strong>{title}</strong><span className="st-seg" role="radiogroup" aria-label={tr('store.order')}>{(['new','az'] as const).map(s=><button type="button" key={s} role="radio" aria-checked={sort===s} onClick={()=>setSort(s)}>{s==='new'?tr('store.new'):'A–Z'}</button>)}</span></header>}
     {view.local&&<header className="st-list-head"><strong>{localTitle}</strong><span className="st-chip" data-tone={view.local}>{trn('store.in2', { localTitle: localTitle })}</span></header>}
     {/* ST2: apps are a cover grid, like girru.dev/apps. */}
     {grid?<div className="st-cards" data-cover>{listed.map(x=><Card key={x.id} item={x} onOpen={open} onMenu={ctx(x)}/>)}</div>:groups.map(g=>g===null?listed.map(rowOf):<div key={g} role="group" aria-label={g}><p className="st-group">{g}</p>{listed.filter(x=>(x.maker||tr('store.otherMaker'))===g).map(rowOf)}</div>)}
     {items.length>shown&&<div ref={end} className="st-more"><button type="button" onClick={more}>{tr('store.showMore')}</button></div>}
     {searching&&<p className="st-help st-found">{trn('store.foundResultsFromGirruClaude', { length: items.length })}</p>}
     {view.local&&<p className="st-help">{trn('store.turnedOnInItselfGirru', { localTitle: localTitle, localTitle2: localTitle })}</p>}</section>;
    return sel?<div className="st-split">{list}<Inspector item={sel} label={actionLabel(sel)} onAct={act} onDetails={open}/></div>:list;})()}
   {data&&data.limited.includes('registry')&&!item&&<p className="st-help">{tr('store.girruSRegistryCouldNot')}</p>}
   {data&&data.limited.includes('store')&&!item&&<p className="st-offline" role="status"><UiIcon name="refresh" size={13}/>{data.storeAsOf?tr('store.noInternetShowingTheStore', { toLocaleDateString: String(new Date(data.storeAsOf).toLocaleDateString(dateLocale(),{day:'numeric',month:'short'})) }):tr('store.theAppStoreCouldNot')}<button type="button" className="link" onClick={onReload}>{tr('store.tryAgain')}</button></p>}
  </div>}
  {updatesOpen&&<Sheet title={tr('store.updates')} onClose={()=>setUpdatesOpen(false)} actions={<button type="button" className="primary" onClick={()=>setUpdatesOpen(false)}>{tr('store.done')}</button>}>
   {updates.length?<ul className="st-updates">{updates.map(x=><li key={x.id}><StoreIcon item={x} size={28}/><span><strong>{itemName(x)}</strong><small>{x.version} → {x.update}</small></span><button type="button" onClick={()=>{setUpdatesOpen(false);setPage(x.id);}}>{tr('store.details')}</button></li>)}</ul>
   :<div className="st-calm"><UiIcon name="refresh" size={20}/><strong>{tr('store.everythingIsUpToDate')}</strong><p>{tr('store.girruUpdatesAppsByItself')}</p></div>}
  </Sheet>}
  {adding&&<Sheet title={tr('store.add3', { itemName: String(itemName(adding)) })} onClose={()=>setAdding(null)} actions={<><button type="button" onClick={()=>setAdding(null)}>{tr('store.cancel')}</button><button type="button" className="primary" disabled={busy} onClick={()=>void add(adding)}>{tr('store.add4')}</button></>}>
   <div className="st-sheet-head"><StoreIcon item={adding} size={36}/><span>{adding.maker?tr('store.byMaker', { maker: String(adding.maker) }):sourceChip(adding)}</span></div>
   {adding.permissions.length?<><p>{tr('store.itWillBeAbleTo')}</p><ul className="st-asks">{adding.permissions.map(p=><li key={p}><UiIcon name="shield" size={13}/>{p}</li>)}</ul></>:<p>{tr('store.itDoesNotAskFor')}</p>}
   {problem&&<p className="st-problem" role="alert">{problem}</p>}
  </Sheet>}
  {progress&&<div className="st-progress" role={progress.result&&!progress.result.ok?'alert':'status'} aria-label={tr('store.adding3', { itemName: String(itemName(progress.item)) })} data-result={progress.result?(progress.result.ok?'ok':'failed'):undefined}><div className="st-progress-head"><StoreIcon item={progress.item} size={28}/><strong>{itemName(progress.item)}</strong><span>{progress.result?(progress.result.ok?tr('store.added'):tr('store.notAdded')):progress.step==='getting'&&progress.total?tr('store.receivedOf', { received: String(mb(progress.received??0)), total: String(mb(progress.total)) }):tr('store.adding')}</span></div>
   {progress.result?<><p className="st-progress-result"><UiIcon name={progress.result.ok?'check':'alert'} size={14}/>{progress.result.message}</p>
    <div className="st-progress-actions">{!progress.result.ok&&<button type="button" className="primary" onClick={()=>{const x=data?.items.find(i=>i.id===progress.item.id)??progress.item;setProgress(null);void add(x);}}><UiIcon name="refresh" size={14}/>{tr('store.tryAgain')}</button>}<button type="button" onClick={()=>setProgress(null)}>{progress.result.ok?tr('store.done'):tr('store.close')}</button></div></>
   :<>{progress.step==='getting'&&progress.total?<progress className="st-progress-bar" max={progress.total} value={progress.received??0}/>:null}
   <ul>{ADD_STEPS.map(([k,label],i)=>{const at=ADD_STEPS.findIndex(([s])=>s===progress.step);return <li key={k} data-state={i<at?'done':i===at?'now':'wait'}><UiIcon name={i<at?'check':i===at?'refresh':'clock'} size={13}/>{tr(label)}</li>;})}</ul></>}</div>}
  {removing&&<Sheet title={tr('store.remove3', { itemName: String(itemName(removing.item)) })} onClose={()=>setRemoving(null)} actions={<><button type="button" onClick={()=>setRemoving(null)}>{tr('store.cancel')}</button><button type="button" className="primary" onClick={()=>void remove(removing.item,false,true)}><UiIcon name="trash" size={14}/>{tr('store.saveACopyAndRemove')}</button></>}>
   <div className="st-sheet-head"><StoreIcon item={removing.item} size={36}/></div>
   <p>{tr('store.itsPageItsToolsAnd')} <strong>{removing.data.filter(t=>t.rows>0).map(t=>`${t.rows} ${plainTable(t.table,removing.item.id.slice(removing.item.id.indexOf(':')+1))}`).join(', ')}</strong>.</p>
   <ul className="st-asks"><li><UiIcon name="shield" size={13}/>{tr('store.girruSavesACopyOf')}</li><li><UiIcon name="undo" size={13}/>{trn('store.addAgainLaterAndThe', { itemName: itemName(removing.item) })}</li><li><UiIcon name="check" size={13}/>{tr('store.yourChatsAgentsAndMemory')}</li></ul>
  </Sheet>}
  {folderOpen&&<Sheet title={tr('store.addAnAppFromA2')} onClose={()=>setFolderOpen(false)} actions={<><button type="button" onClick={()=>setFolderOpen(false)}>{tr('store.cancel')}</button><button type="button" className="primary" disabled={busy||!folder.trim()} onClick={()=>void addFolder()}>{tr('store.addApp')}</button></>}>
   <p>{tr('store.forAnAppYouMade')}</p>
   <label className="st-folder"><span>{tr('store.folderInsideYourHomeFolder')}</span><input type="text" value={folder} onChange={e=>setFolder(e.target.value)} placeholder="~/Projects/my-app" spellCheck={false} autoFocus onKeyDown={e=>{if(e.key==='Enter'&&folder.trim()&&!busy){e.preventDefault();void addFolder();}}}/></label>
   <ul className="st-asks"><li><UiIcon name="check" size={13}/>{tr('store.girruChecksItsAppFile')}</li><li><UiIcon name="shield" size={13}/>{tr('store.itGetsOnlyThePermissions')}</li><li><UiIcon name="info" size={13}/>{tr('store.nobodyReviewedItAddIt')}</li></ul>
   {problem&&<p className="st-problem" role="alert">{problem}</p>}
  </Sheet>}
  <ContextMenu menu={menu} onClose={close}/>
  <Notice toast={toast} onUndo={()=>{const u=undoRef.current;setToast(null);u?.();}} onDone={id=>setToast(t=>t?.id===id?null:t)}/>
 </div></section></MediaClient.Provider>;
}

/** ST1/ST2: an app is a cover card (picture on top, name and one line under it); other kinds stay small. */
function Card({item,onOpen,onMenu,plain=false}:{item:StoreItem;onOpen:(x:StoreItem)=>void;onMenu:(e:ReactMouseEvent)=>void;plain?:boolean}){
 if(plain)return <button type="button" className="st-card" onClick={()=>onOpen(item)} onContextMenu={onMenu} title={itemName(item)}><StoreIcon item={item}/><span className="st-card-text"><strong>{itemName(item)}</strong><small>{item.summary||item.maker}</small><Chips item={item}/></span></button>;
 return <button type="button" className="st-card st-cover-card" onClick={()=>onOpen(item)} onContextMenu={onMenu} title={itemName(item)}><Cover item={item}/><span className="st-card-text"><strong>{itemName(item)}</strong><small>{item.summary||item.maker}</small><Chips item={item}/></span></button>;
}
function Row({item,rank,onOpen,onDetails,onAct,label,onMenu,selected=false,bare=false}:{item:StoreItem;rank?:number;onOpen:(x:StoreItem)=>void;onDetails?:(x:StoreItem)=>void;onAct:(x:StoreItem)=>void;label:string|null;onMenu:(e:ReactMouseEvent)=>void;selected?:boolean;bare?:boolean}){
 return <div className="st-row" data-selected={selected||undefined} onContextMenu={onMenu}>{rank!==undefined&&<span className="st-rank">{rank}</span>}<button type="button" className="st-row-main" aria-current={selected||undefined} onClick={()=>onOpen(item)} onDoubleClick={onDetails?()=>onDetails(item):undefined}><StoreIcon item={item} size={36}/><span><strong>{itemName(item)}</strong><small>{item.summary||item.maker}</small></span></button>{!bare&&<span className="st-chip" data-tone={item.source}>{sourceChip(item)}</span>}{label?<button type="button" className="st-get" onClick={()=>onAct(item)}>{label}</button>:bare?null:item.state==='elsewhere'?(item.present&&<span className="st-chip" data-tone="ok">{tr('store.onThisComputer')}</span>):<span className="st-chip" data-tone="ok"><UiIcon name="check" size={11}/>{tr('store.installed')}</span>}</div>;
}
/** ST3/ST5: the selected skill, specialty, MCP server or add-on; one main button, the rest on its page. */
function Inspector({item,label,onAct,onDetails}:{item:StoreItem;label:string|null;onAct:(x:StoreItem)=>void;onDetails:(x:StoreItem)=>void}){
 const where=item.source==='codex'?'Codex':item.source==='claude-code'?'Claude Code':null;
 return <aside className="st-inspector" aria-label={tr('store.nameDetails', { name: String(itemName(item)) })}>
  <StoreIcon item={item} size={52}/><h3>{itemName(item)}</h3><p className="st-maker">{item.verified&&<UiIcon name="shield" size={13}/>}{item.maker||sourceChip(item)}</p><Chips item={item}/>
  <p className="st-inspector-text">{item.description||item.summary||tr('store.noDescriptionGiven')}</p>
  {item.permissions.length>0&&<ul className="st-asks">{item.permissions.map(p=><li key={p}><UiIcon name="shield" size={13}/>{p}</li>)}</ul>}
  {where&&<p className="st-help">{trn('store.turnItOnOrOff', { where: where })}</p>}
  <div className="st-inspector-actions">{label&&<button type="button" className="primary" onClick={()=>onAct(item)}>{label}</button>}<button type="button" onClick={()=>onDetails(item)}>{tr('store.showDetails')}</button></div>
 </aside>;
}

function Home({data,onOpen,onAct,onMenu,onShelf,onKind}:{data:StoreData;onOpen:(x:StoreItem)=>void;onAct:(x:StoreItem)=>void;onMenu:(x:StoreItem)=>(e:ReactMouseEvent)=>void;onShelf:(s:'girru'|'new')=>void;onKind:(k:StoreKind)=>void}){
 const featured=data.items.find(x=>x.id===data.featured),find=(id:string)=>data.items.find(x=>x.id===id)!;
 const ours=data.collections.find(c=>c.id==='made-by-girru')?.items??[];
 // New in the store: what was added to the catalogues, not the apps that come with Girru (they have their own shelf).
 const shelves:{id:'girru'|'new';title:string;items:StoreItem[]}[]=[{id:'girru',title:tr('store.madeByGirru'),items:ours.map(find)},{id:'new',title:tr('store.newInTheStore'),items:sortStore(data.items.filter(x=>!ours.includes(x.id)&&x.kind==='app'),'new').slice(0,6)}];
 // ST1: skills have no pictures; they are a small shelf under the apps.
 const skills=sortStore(data.items.filter(x=>x.kind==='skill'&&x.source==='girru'),'new').slice(0,8);
 const heroCover=featured&&coverOf(featured);
 return <>
  {featured&&<section className="st-hero" data-cover={heroCover?true:undefined} style={{'--tint':TINT[featured.category]??TINT.more} as never} aria-label={tr('store.featuredApp')}>
   <div className="st-hero-text"><p className="st-eyebrow">{trn('store.featured', { sourceChip: sourceChip(featured) })}</p><div className="st-hero-name"><StoreIcon item={featured} size={52}/><h3>{itemName(featured)}</h3></div><p>{featured.description||featured.summary}</p>
    <div className="st-hero-actions">{(featured.state==='included'||featured.state==='available')&&<button type="button" className="primary" onClick={()=>onAct(featured)}>{featured.state==='included'?tr('store.open'):tr('store.get')}</button>}<Chips item={featured}/><button type="button" className="link-button" onClick={()=>onOpen(featured)}>{tr('store.details')}</button></div></div>
   {heroCover?<Cover item={featured} size={72}/>:<div className="st-hero-art" aria-hidden="true">{Array.from({length:7},(_,i)=><span key={i}><i/><i/>{i%3===0&&<i/>}</span>)}</div>}
  </section>}
  {shelves.filter(s=>s.items.length).map(s=><section key={s.id} className="st-shelf" aria-label={s.title}><header><h3>{s.title}</h3><button type="button" className="link-button" onClick={()=>onShelf(s.id)}>{tr('store.seeAll')}</button></header>
   <div className="st-cards" data-cover>{s.items.map(x=><Card key={x.id} item={x} onOpen={onOpen} onMenu={onMenu(x)} plain={x.kind!=='app'}/>)}</div></section>)}
  {skills.length>0&&<section className="st-shelf" aria-label={tr('store.skills')}><header><h3>{tr('store.skills')}</h3><button type="button" className="link-button" onClick={()=>onKind('skill')}>{tr('store.seeAll')}</button></header>
   <div className="st-cards">{skills.map(x=><Card key={x.id} item={x} onOpen={onOpen} onMenu={onMenu(x)} plain/>)}</div></section>}
 </>;
}

function Shot({sha,alt}:{sha:string;alt:string}){
 const url=useStoreImage(useContext(MediaClient),sha);
 return <span className="st-shot">{url?<img src={url} alt={alt}/>:null}</span>;
}
function AppPage({item,data,onAct,onUpdate,onRemove,onCategory}:{item:StoreItem;data:StoreData;onAct:(x:StoreItem)=>void;onUpdate:()=>void;onRemove:()=>void;onCategory:(id:string)=>void}){
 const category=data.categories.find(c=>c.id===item.category);
 const facts:[string,string][]=[[tr('store.factMaker'),item.maker||tr('store.factNotGiven')],[tr('store.factFrom'),sourceChip(item)],...(item.version?[[tr('store.factVersion'),item.version] as [string,string]]:[]),...(item.update?[[tr('store.factNewerVersion'),item.update] as [string,string]]:[]),...(item.updated?[[tr('store.factUpdated'),item.updated] as [string,string]]:[]),...(item.languages.length?[[tr('store.factLanguages'),item.languages.join(', ')] as [string,string]]:[]),[tr('store.factPrice'),tr('store.free')]];
 const label=includedApp(item)?tr('store.open'):item.state==='available'?tr('store.get'):null;
 const shots=(item.images??[]).filter(x=>x.role==='screenshot');
 return <article className="st-app" aria-label={itemName(item)}>
  {coverOf(item)&&<div className="st-app-cover"><Cover item={item} size={88}/></div>}
  <header className="st-app-head"><StoreIcon item={item} size={88}/><div><h3>{itemName(item)}</h3>
   <p className="st-maker">{item.verified&&<UiIcon name="shield" size={13}/>}{item.maker||sourceChip(item)}</p>
   <p className="st-meta">{category&&<button type="button" className="link-button" onClick={()=>onCategory(category.id)}>{category.title}</button>}<span className="st-chip" data-tone={item.source}>{sourceChip(item)}</span><span>{priceWord(item)}</span>{item.stage==='preview'&&<span className="st-chip" data-tone="preview" title={tr('store.notCompleteYet')}>{tr('store.inDevelopment')}</span>}</p>{billedLine(item)&&<p className="st-help" dir="auto">{billedLine(item)}</p>}{item.plans.length>0&&<ul className="st-plans">{item.plans.map(p=><li key={p} dir="auto">{p}</li>)}</ul>}</div>
   <div className="st-app-actions">{label&&item.state==='installed'?<><button type="button" className="primary" onClick={()=>onAct(item)}>{label}</button>{item.update&&<button type="button" onClick={onUpdate}><UiIcon name="download" size={13}/>{trn('store.updateTo', { update: item.update })}</button>}<button type="button" onClick={onRemove}>{tr('store.remove2')}</button></>:label?<button type="button" className="primary" onClick={()=>onAct(item)}>{label}</button>:item.state==='installed'?<><span className="st-chip" data-tone="ok"><UiIcon name="check" size={11}/>{tr('store.installed')}</span><button type="button" onClick={onRemove}>{tr('store.remove2')}</button></>:item.present?<span className="st-chip" data-tone="ok">{tr('store.onThisComputer')}</span>:null}</div></header>
  <div className="st-app-body"><div>
   <section><h4>{tr('store.whatItDoes')}</h4><p>{item.description||item.summary||tr('store.noDescriptionGiven')}</p>{item.state==='elsewhere'&&(item.source==='codex'||item.source==='claude-code'?<p className="st-help">{tr('store.addItIn')} {item.source==='codex'?'Codex':tr('store.claudeCode')} {tr('store.itselfGirruDoesNotCopy')}</p>:<p className="st-help">{tr('store.theStoreHasNoVersion')}</p>)}</section>
   {shots.length>0&&<section><h4>{tr('store.pictures')}</h4><div className="st-shots">{shots.map(s=><Shot key={s.sha256} sha={s.sha256} alt={s.alt}/>)}</div></section>}
   <section><h4>{tr('store.whatItAsksFor')}</h4>{item.permissions.length?<ul className="st-asks">{item.permissions.map(p=><li key={p}><UiIcon name="shield" size={13}/>{p}</li>)}</ul>:<p className="st-help">{tr('store.nothingListed')}</p>}</section>
  </div><aside>
   <section><h4>{tr('store.information')}</h4><dl className="st-facts">{facts.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>
   {item.worksWith.length>0&&<section><h4>{tr('store.worksWellWith')}</h4><p>{item.worksWith.join(', ')}</p></section>}
  </aside></div>
 </article>;
}
