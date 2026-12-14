import {BROWSER_ITEM,browserWorkspaceStoreActive,installedBrowserWorkspace,browserWorkspaceReviewHash,installBrowserWorkspace,removeBrowserWorkspace} from './browser-workspace-runtime.js';
import {withGenvrStopped} from '../mcp-client/genvr-local.js';
import {createHash} from 'node:crypto';
import {addonCatalogue} from './addon-catalogue.js';
import {searchMarketplace,checkForUpdates,installExtension,uninstallExtension,getExtensionDetails} from './extension-marketplace.js';
import {readStoreRepo,type RepoRead,type StoreRuntime} from './store-repo.js';
import {CODE_ITEM,codeStoreActive,codeBundled,installedCodeRuntime,runtimePlatform,startCodeInstall,removeCodeRuntime,type RuntimeFetch} from './code-runtime.js';
import {GENVR_ITEM,genvrBundled,genvrInstalled,genvrStoreActive,startGenvrInstall,removeGenvrRuntime} from './genvr-runtime.js';
import {PIN as GENVR_PIN} from '../config/genvr-runtime-path.cjs';
import {existsSync} from 'node:fs';
import {backendPath} from '../config/backend-root.js';
import {COMPANY_SPECIALTIES} from './company-specialties.js';
import {installedApps,startAdd,removeApp,type AddJob} from './store-install.js';
import {setupHash,setupsFor} from './store-setups.js';
import {parseStoreIndex,STORE_CATEGORIES,type CatalogueSource,type StoreIndex,type StoreManifest,type StoreCategoryId} from './store-index.js';

/**
 * Store config (STORE-UI-01). The featured app is a config value, not a
 * guess: Girru picks it here (or GIRRU_STORE_FEATURED) until the store
 * repository's index.json carries it. Ratings, reviews and install counts
 * have no real source yet, so the index has no fields for them. Prices are a
 * word only (STORE-PRICING-01), never an amount, until STORE-PAID-01.
 */
export const STORE_CONFIG={featured:process.env.GIRRU_STORE_FEATURED||'girru:genvr'};

/** The apps that come with Girru, as store manifests (the same apps as My apps). */
const INCLUDED:ReadonlyArray<StoreManifest>=([
 {id:'girru:genvr',name:'GenVR',icon:'globe',category:'worlds',summary:'3D worlds for your agents.',description:'Give your agents a place to live and work: build 3D spaces, walk through them with your team and publish them when you are ready. Uses your GenVR account connection.',permissions:['Uses your GenVR account once you connect it','Publishing a world always waits for your OK']},
 {id:'girru:terminal',name:'Terminal',icon:'terminal',category:'developer',summary:'Your shell next to your agents.',description:'Command sessions on this computer, beside your chats. Agents only run commands you allow.',permissions:['Uses your computer account when you start a shell']},
 {id:'girru:code',name:'Code',icon:'code',category:'developer',summary:'The project editor beside your chats.',description:'Open a project folder and edit it next to your chats, in the Girru desktop app.',permissions:['Opens only in the Girru desktop app that has the editor','Edits files in the project folder you open']},
] as const).map(x=>({...x,kind:'app' as const,source:'girru' as const,maker:'Girru',verified:true,version:null,updated:null,permissions:[...x.permissions],worksWith:[],languages:[]}));
/**
 * STORE-LABELS-01: price and stage for apps whose store entry does not say it yet. The store
 * repository's own pricing/plans/stage win when present. No amounts until a real price exists.
 */
const LABELS:Record<string,Pick<StoreManifest,'pricing'|'plans'|'stage'>>={
 seo:{pricing:'free_plan',plans:['Free: one website, without social media.','Pro (yearly subscription): unlimited websites, social media and the SEO Agent connection.']},
 'waf-security':{stage:'preview',plans:['Still in development: some parts may change or not work yet.']},
};
const labelKey=(id:string)=>id.replace(/^(?:store|registry|girru):/,'');
const withLabels=(x:StoreManifest):StoreManifest=>{const l=LABELS[labelKey(x.id)];if(!l)return x;return {...x,pricing:x.pricing&&x.pricing!=='free'?x.pricing:l.pricing??x.pricing,plans:x.plans?.length?x.plans:l.plans??x.plans,stage:x.stage==='preview'?'preview':l.stage??x.stage};};
const INCLUDED_APP:Record<string,string>={'girru:genvr':'genvr','girru:terminal':'terminal','girru:code':'code'};
/** The id of the app a Girru item opens (for the window's Open button). */
export const includedApp=(id:string)=>INCLUDED_APP[id]??null;

/**
 * STORE-LOOK-01 (board ST5): a coding app's add-on source in words people know, for the maker line and
 * the group titles of "On this computer". An unknown source keeps its own name.
 */
const MAKERS:Record<string,string>={'claude-cowork':'Anthropic · Cowork','claude-plugins-official':'Anthropic · Plugins','anthropic-agent-skills':'Anthropic · Skills','openai-bundled':'OpenAI','openai-primary-runtime':'OpenAI','openai-curated-remote':'OpenAI','openai-curated':'OpenAI'};
export const makerName=(source:string)=>MAKERS[source]??source;
const slugOf=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,64);
const SPECIALTY_SLUGS=new Set((COMPANY_SPECIALTIES as ReadonlyArray<{name:string;department:string}>).flatMap(s=>[slugOf(s.name),slugOf(`${s.name}-${s.department}`)]));
/** A store skill or specialty that ships inside this Girru (its folder, or its name in the company list). */
function comesWithGirru(x:StoreManifest):boolean{
 const id=x.id.slice(6);
 return x.kind==='skill'?/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)&&existsSync(backendPath('skills',id,'SKILL.md')):x.kind==='specialty'?SPECIALTY_SLUGS.has(id):false;
}
const category=(x:unknown):StoreCategoryId=>{const v=typeof x==='string'?x.trim().toLowerCase():'';return STORE_CATEGORIES.find(c=>c.id===v||c.title.toLowerCase()===v)?.id??'more';};

/** Today's source: the local catalogues on this computer. Reading never downloads or installs. */
/**
 * STORE-HANG-01: one Store step that does not answer in time is left out instead of keeping the whole Store
 * from opening (a first opening right after launch once never answered). The step is named in the log.
 */
const storeStepMs=()=>Number(process.env.GIRRU_STORE_STEP_MS)||10_000;
export async function inTime<T>(step:string,work:Promise<T>,fallback:T,onLate?:()=>void):Promise<T>{
 work.catch(()=>{});// a late failure is not an unhandled rejection
 let timer:ReturnType<typeof setTimeout>|undefined;
 const ms=storeStepMs();
 const late=new Promise<T>(resolve=>{timer=setTimeout(()=>{console.warn(`[Store] ${step} did not answer in ${ms/1000}s; the Store opens without it`);onLate?.();resolve(fallback);},ms);});
 try{return await Promise.race([work,late]);}finally{clearTimeout(timer);}
}
export function localCatalogue(options:{home?:string;repo?:()=>Promise<RepoRead>}={}):LocalCatalogue{
 let limited:string[]=[],have:Have={installed:new Set(),present:new Set()},asOf:string|null=null,addable=new Set<string>(),code:StoreRuntime|null=null,genvr:StoreRuntime|null=null,browser:StoreRuntime|null=null;
 return {
  addable:()=>addable,
  codeRuntime:()=>code,
  genvrRuntime:()=>genvr,
  browserRuntime:()=>browser,
  limited:()=>limited,
  have:()=>have,
  asOf:()=>asOf,
  async read(ownerId){
   limited=[];have={installed:new Set(),present:new Set()};asOf=null;
   const items:StoreManifest[]=[...INCLUDED];
   // APPS-06: the Girru Store repository. Its words win for the apps that come with Girru;
   // anything else it lists is shown as "store:<id>" (adding those comes with real installs).
   const noRepo=():RepoRead=>({index:null,asOf:null,fresh:false});
   const repo=await inTime('the Store index',(options.repo??readStoreRepo)().catch(noRepo),noRepo());
   asOf=repo.asOf;if(!repo.fresh)limited.push('store');
   code=repo.runtimes?.[CODE_ITEM]??null;browser=repo.runtimes?.[BROWSER_ITEM]??null;
   genvr=repo.runtimes?.[GENVR_ITEM]??null;
   const added=await inTime('the added apps',installedApps(),{});
   for(const [id,x] of Object.entries(added))if(x.source==='store')have.installed.add('store:'+id);
   addable=new Set(Object.keys(repo.packages??{}).map(k=>'store:'+k.slice(6)));
   for(const r of repo.index?.items??[]){
    const at=items.findIndex(x=>x.id===r.id);
    if(at>=0)items[at]={...items[at],summary:r.summary||items[at].summary,description:r.description||items[at].description,icon:r.icon??items[at].icon,version:r.id===CODE_ITEM&&code?code.version:r.version,updated:r.updated,category:r.category,permissions:r.permissions.length?r.permissions:items[at].permissions,worksWith:r.worksWith,languages:r.languages,...(r.images?{images:r.images}:{})};
    // Skills and specialties that come with Girru are already here; anything else waits for its package.
    else items.push(comesWithGirru(r)?r:{...r,id:'store:'+r.id.slice(6)});
   }
   try{
    const {extensions}=await inTime('the registry',searchMarketplace({userId:ownerId,limit:200,offset:0}),{extensions:[]} as unknown as Awaited<ReturnType<typeof searchMarketplace>>,()=>limited.push('registry'));
    for(const x of extensions){if(x.installed)have.installed.add('registry:'+x.id);items.push({id:'registry:'+x.id,kind:'app',source:'girru',name:x.name||'Unnamed app',summary:(x.description??'').split(/(?<=\.)\s/)[0]??'',description:x.description??'',icon:null,maker:x.author||'',verified:x.verified===true,version:x.version||null,updated:x.updated_at?String(x.updated_at).slice(0,10):null,category:category(x.category),permissions:x.permissions??[],worksWith:[],languages:[]});}
   }catch{limited.push('registry');}
   const addons=await inTime('the coding apps\' add-ons',addonCatalogue(options.home),{items:[],sources:[]});
   for(const x of addons.items){if(x.present)have.present.add(x.source+':'+x.id);items.push({id:x.source+':'+x.id,kind:'app',source:x.source,name:x.name,summary:x.description.split(/(?<=\.)\s/)[0]??'',description:x.description,icon:null,maker:makerName(x.publisher),verified:false,version:null,updated:null,category:'developer',permissions:[],worksWith:[],languages:[]});}
   const of=(source:string)=>items.filter(x=>x.source===source).slice(0,8).map(x=>x.id);
   return parseStoreIndex({schema:1,featured:STORE_CONFIG.featured,collections:[
    {id:'made-by-girru',title:'Made by Girru',items:[...INCLUDED.map(x=>x.id),...items.filter(x=>x.id.startsWith('store:')&&x.maker==='Girru').map(x=>x.id)]},
    {id:'new',title:'New in the store',items:items.filter(x=>x.id.startsWith('store:')).sort((a,b)=>(b.updated??'').localeCompare(a.updated??'')).slice(0,12).map(x=>x.id)},
    {id:'registry',title:'From Girru’s registry',items:items.filter(x=>x.id.startsWith('registry:')).slice(0,8).map(x=>x.id)},
    {id:'claude-code',title:'Claude Code add-ons',items:of('claude-code')},
    {id:'codex',title:'Codex add-ons',items:of('codex')},
   ].filter(c=>c.items.length),items:items.map(withLabels)});
  },
 };
}

type Have={installed:Set<string>;present:Set<string>};
/** A source that also knows what this owner already has (installed registry apps, add-ons present on this computer). */
export type LocalCatalogue=CatalogueSource&{limited:()=>string[];have:()=>Have;asOf?:()=>string|null;addable?:()=>Set<string>;codeRuntime?:()=>StoreRuntime|null;genvrRuntime?:()=>StoreRuntime|null;browserRuntime?:()=>StoreRuntime|null};

/**
 * CODE-STORE-01: in the desktop app Code is a Store app. It reads as included when the app
 * has it inside or it is installed (with the Store's newer version as its update), as
 * available when the Store has it for this computer, and as elsewhere when it has none.
 */
function codeState(runtime:StoreRuntime|null):{state:StoreState;update:string|null;version?:string}{
 if(!codeStoreActive()||codeBundled())return {state:'included',update:null};
 const platform=runtimePlatform(),archive=runtime&&platform?runtime.archives[platform]:undefined,installed=installedCodeRuntime();
 // Added from the Store: "installed" (it opens like an app that comes with Girru, and it can be removed).
 if(installed)return {state:'installed',version:installed.version,update:archive&&runtime!.version!==installed.version?runtime!.version:null};
 return {state:archive?'available':'elsewhere',update:null};
}
function genvrState(runtime:StoreRuntime|null):{state:StoreState;update:string|null;version?:string}{
 const installed=genvrInstalled();
 if(installed)return {state:'installed',version:installed.version,update:null};
 if(genvrBundled())return {state:'included',version:GENVR_PIN.version,update:null};
 if(!genvrStoreActive())return {state:'elsewhere',update:null};
 const platform=runtimePlatform(),archive=runtime&&platform?runtime.archives[platform]:undefined;
 return {state:archive&&runtime!.version===GENVR_PIN.version&&archive.sha256===GENVR_PIN.archiveSha256&&archive.size===GENVR_PIN.size?'available':'elsewhere',update:null};
}

export type StoreState='included'|'installed'|'available'|'elsewhere';
export type StoreEntry=StoreManifest&{state:StoreState;present:boolean;update:string|null;hash:string};
/**
 * The hash an Add is bound to: the item and exactly what it asks for. If the
 * listing changes between showing it and adding it, the Add is refused.
 */
export const consentHash=(x:Pick<StoreManifest,'id'|'version'|'permissions'>)=>createHash('sha256').update(JSON.stringify([x.id,x.version,x.permissions])).digest('hex');

/** The index joined with what this owner has: one call for the whole Store window. */
export async function readStore(ownerId:string,source:LocalCatalogue=localCatalogue()){
 const index:StoreIndex=await source.read(ownerId);
 let updates:Awaited<ReturnType<typeof checkForUpdates>>=[];
 try{updates=await inTime('the registry updates',checkForUpdates(ownerId),[]);}catch{/* No registry here: no registry updates. */}
 const {installed:registry,present}=source.have();
 const installedStore=await inTime('the added apps',installedApps(),{});
 const setups=await inTime('the setups',setupsFor(ownerId),{});
 const items:StoreEntry[]=index.items.map(x=>{
  // SETUPS-01: a setup is added (or available); its hash covers the setup and its apps' asks.
  if(x.kind==='setup'&&x.setup){const apps=x.setup.apps.map(a=>index.items.find(i=>i.kind==='app'&&i.id.replace(/^[a-z-]+:/,'')===a)).filter((i):i is StoreManifest=>!!i);const s=setups[x.id.slice(x.id.indexOf(':')+1)];return {...x,state:s?'installed':'available',present:!!s,update:null,hash:setupHash(x as StoreManifest&{setup:NonNullable<StoreManifest['setup']>},apps)};}
  const state:StoreState=x.id.startsWith('girru:')?'included':x.id.startsWith('registry:')?(registry.has(x.id)?'installed':'available'):x.id.startsWith('store:')?(registry.has(x.id)?'installed':source.addable?.().has(x.id)?'available':'elsewhere'):'elsewhere';
  // Browser 2.0 is a plain package that uses the Chromium inside Girru; only an older Store that
  // still offers the separate Browser download keeps the runtime rules below.
  if(x.id==='store:browser'&&source.browserRuntime?.()){
   const runtime=source.browserRuntime?.()??null,platform=runtimePlatform(),archive=platform&&runtime?.archives[platform],installed=installedBrowserWorkspace(),complete=registry.has(x.id)&&!!installed;
   const state:StoreState=!browserWorkspaceStoreActive()?'elsewhere':complete?'installed':archive&&source.addable?.().has(x.id)?'available':'elsewhere';
   return {...x,version:runtime?.version??x.version,state,present:complete,update:complete&&archive&&installed!.version!==runtime!.version?runtime!.version:null,hash:browserWorkspaceReviewHash({...x,version:runtime?.version??x.version},runtime)};
  }
  if(x.id===CODE_ITEM){const c=codeState(source.codeRuntime?.()??null);return {...x,...(c.version?{version:c.version}:{}),state:c.state,present:c.state==='included'||c.state==='installed',update:c.update,hash:consentHash(x)};}
  if(x.id===GENVR_ITEM){const c=genvrState(source.genvrRuntime?.()??null);return {...x,...(c.version?{version:c.version}:{}),state:c.state,present:c.state==='included'||c.state==='installed',update:c.update,hash:consentHash(x)};}
  const local=x.id.startsWith('store:')?installedStore[x.id.slice(6)]:undefined;
  const update=local?.source==='store'&&local.version!==x.version?x.version:updates.find(u=>'registry:'+u.extension_id===x.id)?.latest_version??null;
  return {...x,state,present:state==='included'||state==='installed'||present.has(x.id),update:state==='installed'?update:null,hash:consentHash(x)};
 });
 return {schema:index.schema,featured:index.featured,collections:index.collections,// The category row is fixed (SA1 v2); More shows only when something is in it.
 categories:STORE_CATEGORIES.filter(c=>c.id!=='more'||items.some(x=>x.category===c.id)).map(c=>({...c})),items,limited:source.limited(),storeAsOf:source.asOf?.()??null};
}

export type StoreChange={ok:true;state:StoreState|'adding';job?:string;copy?:string|null;restart?:'auto'|'manual'}|{ok:false;code:'not_found'|'not_installable'|'changed'|'refused'|'has_data';message:string;data?:Array<{table:string;rows:number}>};
const registryId=(id:string)=>id.startsWith('registry:')?id.slice(9):null;
const refuseOther=(id:string):StoreChange=>({ok:false,code:'not_installable',message:id.startsWith('girru:')?'It comes with Girru. It is already in My apps.':id.startsWith('store:')?'This app has nothing to add yet.':'Add it in that coding app itself. Girru does not copy its keys.'});

/** Add one registry app, only with the hash of exactly what the owner was shown. */
export async function installFromStore(ownerId:string,id:string,hash:string,options:{restart?:()=>boolean;repo?:()=>Promise<RepoRead>;fetch?:RuntimeFetch}={}):Promise<StoreChange>{
 if(id===GENVR_ITEM&&!genvrBundled()){
  const read=options.repo??readStoreRepo,repo=await read(),runtime=repo.runtimes?.[GENVR_ITEM];
  if(!runtime)return {ok:false,code:'not_found',message:'The Girru Store has no GenVR for this computer yet.'};
  const item=repo.index?.items.find(i=>i.id===GENVR_ITEM),shown=INCLUDED.find(i=>i.id===GENVR_ITEM)!;
  if(consentHash({id,version:runtime.version,permissions:item?.permissions.length?item.permissions:shown.permissions})!==hash)return {ok:false,code:'changed',message:'GenVR changed since you saw it. Read what it asks for again.'};
  const r=await startGenvrInstall({repo:async()=>repo,fetch:options.fetch,restart:options.restart});
  return r.ok?{ok:true,state:'adding',job:r.job.id}:{ok:false,code:r.code,message:r.message};
 }
 // CODE-STORE-01: Code (add or update) is a job that downloads its runtime for this computer.
 if(id===CODE_ITEM&&codeStoreActive()&&!codeBundled()){
  const read=options.repo??readStoreRepo,repo=await read();
  const runtime=repo.runtimes?.[CODE_ITEM];
  if(!runtime)return {ok:false,code:'not_found',message:'The Girru Store has no Code for this computer yet.'};
  const item=repo.index?.items.find(i=>i.id===CODE_ITEM),shown=INCLUDED.find(i=>i.id===CODE_ITEM)!;
  if(consentHash({id,version:runtime.version,permissions:item?.permissions.length?item.permissions:shown.permissions})!==hash)return {ok:false,code:'changed',message:'Code changed since you saw it. Read what it asks for again.'};
  const r=await startCodeInstall({repo:async()=>repo,fetch:options.fetch});
  return r.ok?{ok:true,state:'adding',job:r.job.id}:{ok:false,code:r.code,message:r.message};
 }
 // An older Store's Browser needs its separate native download; Browser 2.0 (no runtime) is a plain package below.
 const browserRepo=id==='store:browser'?await (options.repo??readStoreRepo)():null;
 if(browserRepo?.runtimes?.[BROWSER_ITEM]){
  const repo=browserRepo,runtime=repo.runtimes?.[BROWSER_ITEM],item=repo.index?.items.find(x=>x.id===BROWSER_ITEM),platform=runtimePlatform();
  if(!browserWorkspaceStoreActive()||!runtime||!platform||!runtime.archives[platform]||!item||!repo.packages?.[BROWSER_ITEM])return{ok:false,code:'not_installable',message:'The Store has no full Browser workspace for this desktop yet.'};
  if(browserWorkspaceReviewHash({...item,id,version:runtime.version},runtime)!==hash)return{ok:false,code:'changed',message:'Browser changed; review its permissions and download again.'};
  const job=startAdd('browser',{repo:async()=>repo,runtimeFetch:options.fetch,restart:options.restart,finishRuntime:async job=>installBrowserWorkspace(job,runtime,options.fetch)});
  return{ok:true,state:'adding',job:job.id};
 }
 // APPS-06: an app from the Girru Store is added by a job the window follows.
 if(id.startsWith('store:')){
  const app=id.slice(6),repo=browserRepo??await (options.repo??readStoreRepo)();
  const x=repo.index?.items.find(i=>i.id==='girru:'+app);
  if(!x||!repo.packages?.['girru:'+app])return {ok:false,code:'not_found',message:'This app is not in the Girru Store any more.'};
  if(consentHash({id,version:x.version,permissions:x.permissions})!==hash)return {ok:false,code:'changed',message:'This app changed since you saw it. Read what it asks for again.'};
  // SA6: never replace a private app that has the same id.
  if((await installedApps())[app]?.source==='private')return {ok:false,code:'refused',message:'You have a private app with the same name. Remove it in My apps first.'};
  const job:AddJob=startAdd(app,{repo:async()=>repo,restart:options.restart});
  return {ok:true,state:'adding',job:job.id};
 }
 const ext=registryId(id);if(!ext)return refuseOther(id);
 const x=await getExtensionDetails(ext,ownerId);if(!x||x.status!=='active')return {ok:false,code:'not_found',message:'This app is not in the store any more.'};
 if(consentHash({id,version:x.version||null,permissions:x.permissions??[]})!==hash)return {ok:false,code:'changed',message:'This app changed since you saw it. Read what it asks for again.'};
 const r=await installExtension(ext,ownerId);
 return r.success?{ok:true,state:'installed'}:{ok:false,code:'refused',message:r.error||'It could not be added.'};
}
export async function uninstallFromStore(ownerId:string,id:string,options:{confirm?:boolean;restart?:()=>boolean}={}):Promise<StoreChange>{
 if(id===GENVR_ITEM&&!genvrBundled()){const r=await withGenvrStopped(()=>removeGenvrRuntime({restart:options.restart}));return r.ok?{ok:true,state:'available',restart:r.restart}:{ok:false,code:r.code,message:r.message};}
 // CODE-STORE-01: removing Code deletes only Girru's own code folder; your projects are never touched.
 if(id===CODE_ITEM&&codeStoreActive()&&!codeBundled()){const r=removeCodeRuntime();return r.ok?{ok:true,state:'available'}:{ok:false,code:r.code==='not_found'?'not_found':'refused',message:r.message};}
 // SA6: a private app (added from a folder) is removed the same way as a Store app.
 if(id.startsWith('store:')||id.startsWith('private:')){
  const r=await removeApp(id.slice(id.indexOf(':')+1),options);
  if(r.ok&&id==='store:browser')removeBrowserWorkspace();
  return r.ok?{ok:true,state:'available',copy:r.copy,restart:r.restart}:r;
 }
 const ext=registryId(id);if(!ext)return refuseOther(id);
 const r=await uninstallExtension(ext,ownerId);
 return r.success?{ok:true,state:'available'}:{ok:false,code:'refused',message:r.error||'It could not be removed.'};
}
