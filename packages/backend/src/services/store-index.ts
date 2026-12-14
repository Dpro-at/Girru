/**
 * The Store's catalogue contract (STORE-UI-01, D-STORE-REPO).
 *
 * A catalogue is one index shaped like the future public store repository's
 * index.json: folders specialties/, apps/, mcp/, skills/ with one manifest per
 * item. Every source (the local catalogues today, the repository later) is an
 * adapter that returns this index; parseStoreIndex is the only way in, so a
 * new source cannot widen what the Store shows or installs.
 */
export const STORE_SCHEMA=1;
export const STORE_KINDS=['app','mcp','skill','specialty','setup'] as const;
export const STORE_SOURCES=['girru','claude-code','codex'] as const;
export const STORE_CATEGORIES=[
 {id:'marketing',title:'Marketing',icon:'send'},
 {id:'sales',title:'Sales and support',icon:'headset'},
 {id:'developer',title:'Developer tools',icon:'code'},
 {id:'worlds',title:'Worlds and 3D',icon:'globe'},
 {id:'trading',title:'Trading',icon:'chart'},
 {id:'productivity',title:'Productivity',icon:'calendar'},
 {id:'more',title:'More',icon:'puzzle'},
] as const;
export type StoreKind=typeof STORE_KINDS[number];
export type StoreSource=typeof STORE_SOURCES[number];
export type StoreCategoryId=typeof STORE_CATEGORIES[number]['id'];

/** One item's manifest: what its folder in the store repository describes. */
export interface StoreManifest{
 id:string; kind:StoreKind; source:StoreSource;
 name:string; summary:string; description:string;
 /** A Girru icon name, or null for the item's initial on its colour. */
 icon:string|null;
 maker:string; verified:boolean; version:string|null; updated:string|null;
 category:StoreCategoryId;
 /** What it asks for, in plain words. */
 permissions:string[];
 /** Specialty names that work well with it. */
 worksWith:string[];
 languages:string[];
 /** STORE-LABELS-01 / STORE-PRICING-01: free, a free plan with a paid one, usage (pay as you go), paid, or other
  * (a kind this Girru does not know yet: "See details"). Missing means free. */
 pricing?:StorePricing;
 /** STORE-PRICING-01: who takes the money: the item's own maker (provider) or Girru. Missing when nothing is billed. */
 billedBy?:StoreBilledBy;
 /** One plain line per plan, e.g. "Free: one website, no social media." */
 plans?:string[];
 /** 'preview' = still in development (shown, can be added, labelled). Missing means ready. */
 stage?:StoreStage;
 /** STORE-LOOK-01: the item's pictures in the store repository (cover first, then screenshots), checked by sha256. */
 images?:StoreImage[];
 /** SETUPS-01: a ready company (kind 'setup' only). */
 setup?:StoreSetup;
}
/**
 * SETUPS-01: what a setup adds, in the store repository's words. It only points at items of the
 * store (specialties, skills, apps) and holds no code; Girru adds it with the owner's one approval.
 */
export interface StoreSetupMember{id:string;name:string;role:string;specialty:string;skills:string[];job:string;portrait?:StoreImage}
export interface StoreSetupWork{id:string;title:string;by:string;when:{repeat:'daily'|'weekly';day?:SetupDay;time:string};ask:string}
export const SETUP_DAYS=['sun','mon','tue','wed','thu','fri','sat'] as const;
export type SetupDay=typeof SETUP_DAYS[number];
export interface StoreSetup{team:StoreSetupMember[];apps:string[];work:StoreSetupWork[];needs:string[];about:string}
/** One picture of an item: a file in the store repository, served to the window only by its checksum. */
export interface StoreImage{path:string;sha256:string;size:number;type:'image/jpeg'|'image/png'|'image/webp';alt:string;role:'cover'|'screenshot'}
export const STORE_IMAGE_MAX=2*1024*1024;
const IMAGE_PATH=/^(?:apps|skills|mcp|specialties|setups)\/[a-z0-9][a-z0-9-]{0,63}\/media\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.(?:jpe?g|png|webp)$/;
const IMAGE_TYPES=['image/jpeg','image/png','image/webp'];
/** Pictures that fit the contract; anything else is left out (a bad picture never hides the item). */
function images(x:unknown):StoreImage[]{
 if(!Array.isArray(x))return [];
 const out:StoreImage[]=[];
 for(const v of x.slice(0,8)){
  if(!record(v)||typeof v.path!=='string'||!IMAGE_PATH.test(v.path)||v.path.includes('..')||typeof v.sha256!=='string'||!/^[a-f0-9]{64}$/.test(v.sha256)||!Number.isSafeInteger(v.size)||(v.size as number)<=0||(v.size as number)>STORE_IMAGE_MAX||!IMAGE_TYPES.includes(v.type as string))continue;
  const name=v.path.slice(v.path.lastIndexOf('/')+1);
  out.push({path:v.path,sha256:v.sha256,size:v.size as number,type:v.type as StoreImage['type'],alt:typeof v.alt==='string'?clean(v.alt,200):'',role:/^cover/i.test(name)?'cover':'screenshot'});
 }
 // The cover leads.
 return out.sort((a,b)=>(a.role==='cover'?0:1)-(b.role==='cover'?0:1));
}
const KEY=/^[a-z][a-z0-9-]{0,31}$/,SLUG=/^[a-z0-9]+(?:-[a-z0-9]+)*$/,TIME=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
/** A setup block that fits the contract, or null (the item is then left out; a bad setup never breaks the Store). */
export function parseSetup(x:unknown):StoreSetup|null{
 try{
  if(!record(x)||!Array.isArray(x.team)||x.team.length<1||x.team.length>8||!Array.isArray(x.apps)||x.apps.length>6||!Array.isArray(x.work)||x.work.length>10)return null;
  const ids=new Set<string>();
  const team=x.team.map((a):StoreSetupMember=>{
   if(!record(a)||typeof a.id!=='string'||!KEY.test(a.id)||ids.has(a.id)||typeof a.specialty!=='string'||!SLUG.test(a.specialty)||!Array.isArray(a.skills)||a.skills.length>8||!a.skills.every(k=>typeof k==='string'&&SLUG.test(k)))throw new TypeError('setup');
   ids.add(a.id);const portrait=images(a.portrait?[a.portrait]:[])[0];
   return {id:a.id,name:text(a.name,40,true),role:text(a.role,60,true),specialty:a.specialty,skills:[...new Set(a.skills as string[])],job:text(a.job,160,true),...(portrait?{portrait}:{})};
  });
  if(!x.apps.every(v=>typeof v==='string'&&SLUG.test(v)))return null;
  const keys=new Set<string>();
  const work=x.work.map((t):StoreSetupWork=>{
   if(!record(t)||typeof t.id!=='string'||!KEY.test(t.id)||keys.has(t.id)||typeof t.by!=='string'||!ids.has(t.by)||!record(t.when)||typeof t.when.time!=='string'||!TIME.test(t.when.time))throw new TypeError('setup');
   keys.add(t.id);const {repeat,day}=t.when;
   if(repeat==='daily'?day!==undefined:repeat==='weekly'?!SETUP_DAYS.includes(day as SetupDay):true)throw new TypeError('setup');
   return {id:t.id,title:text(t.title,80,true),by:t.by,when:{repeat:repeat as 'daily'|'weekly',...(repeat==='weekly'?{day:day as SetupDay}:{}),time:t.when.time},ask:text(t.ask,1000,true)};
  });
  return {team,apps:[...new Set(x.apps as string[])],work,needs:list(x.needs,6,200),about:text(x.about,1000,true)};
 }catch{return null;}
}
export const STORE_PRICING=['free','free_plan','usage','paid','other'] as const;
export type StorePricing=typeof STORE_PRICING[number];
export const STORE_BILLED_BY=['provider','girru'] as const;
export type StoreBilledBy=typeof STORE_BILLED_BY[number];
export const STORE_STAGES=['ready','preview'] as const;
export type StoreStage=typeof STORE_STAGES[number];
export interface StoreCollection{id:string;title:string;items:string[]}
export interface StoreIndex{schema:typeof STORE_SCHEMA;featured:string|null;collections:StoreCollection[];items:StoreManifest[]}

/** A catalogue source. The local catalogues and, later, the store repository each implement it. */
export interface CatalogueSource{read(ownerId:string):Promise<StoreIndex>}

const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const clean=(x:string,max:number)=>x.slice(0,max).replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g,'');
const text=(x:unknown,max:number,need=false)=>{if(typeof x!=='string'||(need&&!x.trim()))throw new TypeError('store index');return clean(x,max);};
const maybe=(x:unknown,max:number)=>x===null||x===undefined?null:text(x,max);
const list=(x:unknown,max:number,each:number)=>{if(x===undefined)return [];if(!Array.isArray(x)||x.length>max)throw new TypeError('store index');return x.map(v=>text(v,each,true));};
const ID=/^[a-z0-9][a-z0-9._@:-]{0,319}$/i;
const ICON=/^[a-z][a-z-]{0,39}$/;

/** Validates an index from any source; throws on anything outside the contract. */
export function parseStoreIndex(raw:unknown):StoreIndex{
 if(!record(raw)||raw.schema!==STORE_SCHEMA||!Array.isArray(raw.items)||raw.items.length>2000||!Array.isArray(raw.collections)||raw.collections.length>20)throw new TypeError('store index');
 const seen=new Set<string>();
 // A setup whose block does not pass is left out; any other item outside the contract refuses the index.
 const items=raw.items.filter(x=>!record(x)||x.kind!=='setup'||!!parseSetup(x.setup)).map((x):StoreManifest=>{
  if(!record(x)||typeof x.id!=='string'||!ID.test(x.id)||seen.has(x.id)||!STORE_KINDS.includes(x.kind as StoreKind)||!STORE_SOURCES.includes(x.source as StoreSource)||!STORE_CATEGORIES.some(c=>c.id===x.category))throw new TypeError('store index');
  if(x.icon!==null&&x.icon!==undefined&&(typeof x.icon!=='string'||!ICON.test(x.icon)))throw new TypeError('store index');
  seen.add(x.id);
  return {id:x.id,kind:x.kind as StoreKind,source:x.source as StoreSource,name:text(x.name,150,true),summary:text(x.summary??'',200),description:text(x.description??'',3000),icon:(x.icon as string|undefined)??null,maker:text(x.maker??'',150),verified:x.verified===true,version:maybe(x.version,80),updated:maybe(x.updated,40),category:x.category as StoreCategoryId,permissions:list(x.permissions,60,200),worksWith:list(x.worksWith,20,120),languages:list(x.languages,20,60),
   // Only set when not the default, so a plain item keeps its old shape (and a saved copy stays the same).
   ...(STORE_PRICING.includes(x.pricing as StorePricing)&&x.pricing!=='free'?{pricing:x.pricing as StorePricing,...(STORE_BILLED_BY.includes(x.billedBy as StoreBilledBy)?{billedBy:x.billedBy as StoreBilledBy}:{})}:{}),...(Array.isArray(x.plans)&&x.plans.length?{plans:list(x.plans,4,200)}:{}),...(x.stage==='preview'?{stage:'preview' as const}:{}),...(images(x.images).length?{images:images(x.images)}:{}),...(x.kind==='setup'?{setup:parseSetup(x.setup)!}:{})};
 });
 const collections=raw.collections.map((c):StoreCollection=>{if(!record(c)||typeof c.id!=='string'||!ID.test(c.id))throw new TypeError('store index');return {id:c.id,title:text(c.title,80,true),items:list(c.items,60,320).filter(id=>seen.has(id))};});
 const featured=typeof raw.featured==='string'&&seen.has(raw.featured)?raw.featured:null;
 return {schema:STORE_SCHEMA,featured,collections,items};
}
