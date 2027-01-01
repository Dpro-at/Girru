export const APPS_CATALOGUE_PATH='/api/marketplace/search?limit=100&offset=0';
export const appsCatalogueRoute=path=>path===APPS_CATALOGUE_PATH;
export const allowedAppsCatalogue=(method,path,body)=>appsCatalogueRoute(path)&&method==='GET'&&body===undefined;
const text=(x,max)=>typeof x==='string'?x.slice(0,max).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,''):'';
export function appsCatalogueResponse(status,body){
 if(status!==200)return {code:'catalogue_unavailable'};
 if(!body||!(body.success===true||Array.isArray(body.items))||!Array.isArray(body.extensions??body.items)||(body.extensions??body.items).length>100||!Number.isSafeInteger(body.total)||body.total<0)throw Error('protocol');
 return {total:body.total,items:(body.extensions??body.items).map(x=>{if(!x||typeof x.id!=='string'||!x.id.length||x.id.length>180||!['app','channel','tool','integration'].includes(x.type))throw Error('protocol');return {id:text(x.id,180),name:text(x.name,180),description:text(x.description,1500),author:text(x.author,180),version:text(x.version,80),type:x.type,permissions:Array.isArray(x.permissions)?x.permissions.filter(p=>typeof p==='string').slice(0,60).map(p=>text(p,120)):[],installed:x.installed===true,verified:x.verified===true};})};
}
export const SOURCE_CATALOGUE_PATH='/api/chat/addons/catalogue';
export const sourceCatalogueRoute=path=>path===SOURCE_CATALOGUE_PATH;
export const allowedSourceCatalogue=(method,path,body)=>sourceCatalogueRoute(path)&&method==='GET'&&body===undefined;
export function sourceCatalogueResponse(status,body){
 if(status!==200)return {code:'catalogue_unavailable'};
 if(!body||!Array.isArray(body.items)||body.items.length>800||!Array.isArray(body.sources)||body.sources.length>60)throw Error('protocol');
 const source=x=>['claude-code','codex'].includes(x);
 return {items:body.items.map(x=>{if(!x||typeof x.id!=='string'||x.id.length>320||!source(x.source)||typeof x.present!=='boolean')throw Error('protocol');return {id:text(x.id,320),name:text(x.name,150),description:text(x.description,1000),publisher:text(x.publisher,150),source:x.source,present:x.present};}),sources:body.sources.map(x=>{if(!x||!source(x.source)||!['limited','local_snapshot'].includes(x.status))throw Error('protocol');return {source:x.source,name:text(x.name,150),status:x.status};})};
}

/** Unified local app inventory; lifecycle changes use the existing reviewed services. */
export const WORKSPACE_APPS_PATH='/api/apps';
export const workspaceAppsRoute=path=>path===WORKSPACE_APPS_PATH;
export const allowedWorkspaceApps=(method,path,body)=>workspaceAppsRoute(path)&&method==='GET'&&body===undefined;
export function workspaceAppsResponse(status,body){
 if(status!==200)return {code:'apps_unavailable'};
 if(!body||!Array.isArray(body.items)||body.items.length>1000)throw Error('protocol');
 const seen=new Set();
 return {items:body.items.map(x=>{
  if(!x||typeof x.id!=='string'||!(/^(terminal|trading|code|genvr|mcp:[a-f0-9-]{36}|app:[a-z0-9]+(?:-[a-z0-9]+)*)$/).test(x.id)||seen.has(x.id)||!['builtin','mcp','api','added'].includes(x.kind)||!['included','disabled','connected','connecting','disconnected','attention','not_connected','expired'].includes(x.state)||!Number.isSafeInteger(x.tools)||x.tools<0||x.tools>10000||!Array.isArray(x.permissions)||x.permissions.length>60)throw Error('protocol');
  if(x.id==='genvr'&&x.runtime!==undefined&&!['bundled','installed','missing'].includes(x.runtime))throw Error('protocol');
  if(x.kind==='mcp'?(x.id!=='mcp:'+x.sourceId||x.removable!==true):x.kind==='added'?(x.id!=='app:'+x.sourceId||x.removable!==true||!['store','private'].includes(x.origin)):x.sourceId!==(x.id==='genvr'?'genvr':null)||x.removable!==(x.id==='genvr'&&x.runtime==='installed'))throw Error('protocol');
  if(x.kind!==(x.id==='genvr'?'api':x.id.startsWith('mcp:')?'mcp':x.id.startsWith('app:')?'added':'builtin'))throw Error('protocol');
  seen.add(x.id);
  return {id:x.id,name:text(x.name,180),kind:x.kind,version:x.version===null?null:text(x.version,80),summary:text(x.summary,1500),state:x.state,sourceId:x.sourceId,permissions:x.permissions.map(p=>{if(typeof p!=='string')throw Error('protocol');return text(p,180);}),tools:x.tools,removable:x.removable,...(x.kind==='added'?{origin:x.origin}:{}),...(x.id==='genvr'&&x.runtime!==undefined?{runtime:x.runtime}:{})};
 })};
}

/** The Store (STORE-UI-01): one read for the window, Add bound to the shown hash, Remove. */
export const STORE_PATH='/api/store',STORE_INSTALL_PATH='/api/store/install',STORE_UNINSTALL_PATH='/api/store/uninstall';
/** SA6: add a private app from a folder on this computer. */
export const STORE_PRIVATE_PATH='/api/store/private';
const STORE_JOB=/^\/api\/store\/install\/([0-9a-f-]{36})$/;
/** APPS-06: how adding an app from the Girru Store goes. */
export const storeJobPath=job=>`${STORE_INSTALL_PATH}/${job}`;
/** STORE-LOOK-01: an item's picture, by the checksum the Store read gave. */
const STORE_MEDIA=/^\/api\/store\/media\/([a-f0-9]{64})$/;
export const storeMediaPath=sha=>`/api/store/media/${sha}`;
/** SETUPS-01: a Setup's page, adding it (a job), how the add goes, removing it. */
const SETUP_PAGE=/^\/api\/store\/setups\/([a-z0-9]+(?:-[a-z0-9]+)*)$/,SETUP_ADD=/^\/api\/store\/setups\/([a-z0-9]+(?:-[a-z0-9]+)*)\/add$/,SETUP_REMOVE=/^\/api\/store\/setups\/([a-z0-9]+(?:-[a-z0-9]+)*)\/remove$/,SETUP_JOB=/^\/api\/store\/setups\/jobs\/([0-9a-f-]{36})$/;
const setupPath=path=>!path.startsWith('/api/store/setups/jobs/')&&(SETUP_PAGE.test(path)||SETUP_ADD.test(path)||SETUP_REMOVE.test(path))&&path.length<=120;
export const storeSetupPath=id=>`/api/store/setups/${id}`;
export const storeSetupAddPath=id=>`/api/store/setups/${id}/add`;
export const storeSetupRemovePath=id=>`/api/store/setups/${id}/remove`;
export const storeSetupJobPath=job=>`/api/store/setups/jobs/${job}`;
export const storeRoute=path=>SETUP_JOB.test(path)||setupPath(path)||STORE_MEDIA.test(path)||path===STORE_PATH||path===STORE_INSTALL_PATH||path===STORE_UNINSTALL_PATH||path===STORE_PRIVATE_PATH||STORE_JOB.test(path);
const STORE_ID=/^[a-z0-9][a-z0-9._@:-]{0,319}$/i,STORE_HASH=/^[a-f0-9]{64}$/;
const plain=(x,keys)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
export function allowedStore(method,path,body){
 if(path===STORE_PATH)return method==='GET'&&body===undefined;
 if(path===STORE_INSTALL_PATH)return method==='POST'&&plain(body,['id','hash'])&&typeof body.id==='string'&&STORE_ID.test(body.id)&&typeof body.hash==='string'&&STORE_HASH.test(body.hash);
 if(path===STORE_UNINSTALL_PATH)return method==='POST'&&(plain(body,['id'])||(plain(body,['id','confirm'])&&body.confirm===true))&&typeof body.id==='string'&&STORE_ID.test(body.id);
 if(path===STORE_PRIVATE_PATH)return method==='POST'&&plain(body,['folder'])&&typeof body.folder==='string'&&body.folder.trim().length>0&&body.folder.length<=1024&&!body.folder.includes('\0');
 if(STORE_JOB.test(path)&&method==='DELETE')return body===undefined;/* cancel the GenVR download */
 if(STORE_JOB.test(path)||STORE_MEDIA.test(path)||SETUP_JOB.test(path)||(setupPath(path)&&SETUP_PAGE.test(path)))return method==='GET'&&body===undefined;
 if(setupPath(path)&&SETUP_ADD.test(path))return method==='POST'&&plain(body,['hash','company','offer','startWork'])&&typeof body.hash==='string'&&STORE_HASH.test(body.hash)&&typeof body.company==='string'&&body.company.trim().length>0&&body.company.length<=80&&typeof body.offer==='string'&&body.offer.length<=200&&typeof body.startWork==='boolean';
 if(setupPath(path)&&SETUP_REMOVE.test(path))return method==='POST'&&plain(body,['confirm'])&&body.confirm===true;
 return false;
}
const SETUP_STEPS=['apps','team','skills','about','work'],PART_KINDS=['app','agent','note','task'],PART_STATES=['as-added','changed','gone','had'];
const DAYS=['sun','mon','tue','wed','thu','fri','sat'];
/** SETUPS-01: a setup block as the window shows it (pictures only by checksum). */
// The application server projects a Store answer before the window does, so a portrait arrives
// either as the index picture or as its checksum.
const portraitSha=p=>{const sha=typeof p==='string'?p:p&&typeof p.sha256==='string'?p.sha256:null;return sha&&STORE_HASH.test(sha)?sha:null;};
function setupBlock(x){
 if(!x||typeof x!=='object'||!Array.isArray(x.team)||x.team.length>8||!Array.isArray(x.apps)||x.apps.length>6||!Array.isArray(x.work)||x.work.length>10)throw Error('protocol');
 return {team:x.team.map(a=>{if(!a||typeof a.id!=='string'||!/^[a-z][a-z0-9-]{0,31}$/.test(a.id))throw Error('protocol');return {id:a.id,name:text(a.name,40),role:text(a.role,60),job:text(a.job,160),specialty:text(a.specialty,64),skills:texts(a.skills??[],8,64),portrait:portraitSha(a.portrait)};}),
  apps:texts(x.apps,6,64),
  work:x.work.map(w=>{if(!w||typeof w.id!=='string'||!w.when||!['daily','weekly'].includes(w.when.repeat)||typeof w.when.time!=='string'||!/^\d{2}:\d{2}$/.test(w.when.time))throw Error('protocol');return {id:text(w.id,32),title:text(w.title,80),by:text(w.by,32),when:{repeat:w.when.repeat,...(w.when.repeat==='weekly'&&DAYS.includes(w.when.day)?{day:w.when.day}:{}),time:w.when.time},ask:text(w.ask,1000)};}),
  needs:texts(x.needs??[],6,200)};
}
const STORE_STATES=['included','installed','available','elsewhere'],STORE_SOURCES=['girru','claude-code','codex'];
const texts=(x,max,each)=>{if(!Array.isArray(x)||x.length>max)throw Error('protocol');return x.map(v=>{if(typeof v!=='string')throw Error('protocol');return text(v,each);});};
export function storeResponse(path,status,body){
 if(STORE_MEDIA.test(path)){
  if(status!==200)return {code:'not_found'};
  if(!body||!['image/jpeg','image/png','image/webp'].includes(body.type)||typeof body.data!=='string'||body.data.length>2_900_000||!/^[A-Za-z0-9+/]+={0,2}$/.test(body.data))throw Error('protocol');
  return {type:body.type,data:body.data};
 }
 if(SETUP_JOB.test(path)){
  if(status!==200)return {code:'not_found'};
  if(!body||!SETUP_STEPS.includes(body.step)||typeof body.done!=='boolean')throw Error('protocol');
  return {setup:text(body.setup,64),step:body.step,done:body.done,...(body.done?{ok:body.ok===true,message:text(body.message??'',400),restart:body.restart==='auto'||body.restart==='manual'?body.restart:null}:{})};
 }
 if(setupPath(path)&&SETUP_PAGE.test(path)){
  if(status!==200)return {code:status===404?'not_found':'store_unavailable'};
  if(!body||!['available','adding','added'].includes(body.state)||!Array.isArray(body.parts)||body.parts.length>40)throw Error('protocol');
  return {state:body.state,company:body.company===null?null:text(body.company,80),addedAt:body.addedAt===null?null:text(body.addedAt,40),version:body.version===null?null:text(body.version,80),job:typeof body.job==='string'&&/^[0-9a-f-]{36}$/.test(body.job)?body.job:null,
   parts:body.parts.map(p=>{if(!p||!PART_KINDS.includes(p.kind)||!PART_STATES.includes(p.state))throw Error('protocol');return {kind:p.kind,key:text(p.key,64),ref:text(p.ref,120),name:text(p.name,120),sub:text(p.sub,160),state:p.state,...(typeof p.on==='boolean'?{on:p.on}:{}),...(p.kind==='task'&&typeof p.board==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(p.board)?{board:p.board}:{})};})};
 }
 if(setupPath(path)){
  if(status===200){
   if(!body||body.ok!==true)throw Error('protocol');
   return {ok:true,...(typeof body.job==='string'&&/^[0-9a-f-]{36}$/.test(body.job)?{job:body.job}:{}),removed:texts(body.removed??[],40,64),kept:texts(body.kept??[],40,64),backup:typeof body.backup==='string'?text(body.backup,120):null};
  }
  return {code:['not_found','changed','refused','invalid_input','busy','backup_failed','not_installable'].includes(body?.code)?body.code:'store_unavailable',message:text(body?.message,300)};
 }
 if(STORE_JOB.test(path)){
  if(status!==200)return {code:'not_found'};
  if(body?.ok===true&&!('step' in body))return {ok:true};
  if(!body||!['getting','checking','setting-up','adding'].includes(body.step)||typeof body.done!=='boolean')throw Error('protocol');
  const bytes=Number.isSafeInteger(body.total)&&body.total>0&&Number.isSafeInteger(body.received)&&body.received>=0&&body.received<=body.total?{received:body.received,total:body.total}:{};
  return {step:body.step,done:body.done,...bytes,...(body.done?{ok:body.ok===true,message:text(body.message??'',300),restart:body.restart==='auto'?'auto':'manual'}:{})};
 }
 if(path===STORE_PRIVATE_PATH){
  if(status===200){if(!body||body.ok!==true||typeof body.id!=='string'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.id))throw Error('protocol');return {ok:true,state:'installed',id:body.id,name:text(body.name,80),restart:body.restart==='auto'?'auto':'manual'};}
  return {code:['invalid_folder','refused','not_installable','invalid_input'].includes(body?.code)?body.code:'store_unavailable',message:text(body?.message,300)};
 }
 if(path!==STORE_PATH){
  if(status===200){
   if(!body||body.ok!==true||!(STORE_STATES.includes(body.state)||body.state==='adding'))throw Error('protocol');
   return {ok:true,state:body.state,...(typeof body.job==='string'&&/^[0-9a-f-]{36}$/.test(body.job)?{job:body.job}:{}),...(body.restart==='auto'||body.restart==='manual'?{restart:body.restart}:{}),...(typeof body.copy==='string'||body.copied===true?{copied:true}:{})};
  }
  const data=body?.code==='has_data'&&Array.isArray(body.data)?body.data.slice(0,30).map(t=>({table:text(t?.table,80),rows:Number.isSafeInteger(t?.rows)&&t.rows>=0?t.rows:0})):undefined;
  return {code:['not_found','not_installable','changed','refused','invalid_input','has_data'].includes(body?.code)?body.code:'store_unavailable',message:text(body?.message,300),...(data?{data}:{})};
 }
 if(status!==200)return {code:'store_unavailable'};
 if(!body||body.schema!==1||!Array.isArray(body.items)||body.items.length>2000||!Array.isArray(body.collections)||body.collections.length>20||!Array.isArray(body.categories)||body.categories.length>20)throw Error('protocol');
 const seen=new Set();
 const items=body.items.map(x=>{
  if(!x||typeof x.id!=='string'||!STORE_ID.test(x.id)||seen.has(x.id)||!STORE_STATES.includes(x.state)||!STORE_SOURCES.includes(x.source)||typeof x.hash!=='string'||!STORE_HASH.test(x.hash)||(x.icon!==null&&(typeof x.icon!=='string'||!/^[a-z][a-z-]{0,39}$/.test(x.icon))))throw Error('protocol');
  seen.add(x.id);
  return {id:x.id,kind:text(x.kind,20),source:x.source,name:text(x.name,150),summary:text(x.summary,200),description:text(x.description,3000),icon:x.icon,maker:text(x.maker,150),verified:x.verified===true,version:x.version===null?null:text(x.version,80),updated:x.updated===null?null:text(x.updated,40),category:text(x.category,40),permissions:texts(x.permissions,60,200),worksWith:texts(x.worksWith,20,120),languages:texts(x.languages,20,60),pricing:['free_plan','usage','paid','other'].includes(x.pricing)?x.pricing:'free',...(['provider','girru'].includes(x.billedBy)&&x.pricing!=='free'?{billedBy:x.billedBy}:{}),plans:texts(x.plans??[],4,200),images:Array.isArray(x.images)?x.images.slice(0,8).filter(m=>m&&typeof m.sha256==='string'&&STORE_HASH.test(m.sha256)).map(m=>({sha256:m.sha256,alt:text(m.alt??'',200),role:m.role==='cover'?'cover':'screenshot'})):[],stage:x.stage==='preview'?'preview':'ready',...(x.kind==='setup'&&x.setup?{setup:setupBlock(x.setup)}:{}),state:x.state,present:x.present===true,update:x.update===null?null:text(x.update,80),hash:x.hash};
 });
 // Projected twice (application server, then the window): the result passes its own check.
 return {schema:1,featured:typeof body.featured==='string'&&seen.has(body.featured)?body.featured:null,
  collections:body.collections.map(c=>({id:text(c?.id,80),title:text(c?.title,80),items:texts(c?.items,60,320).filter(id=>seen.has(id))})),
  categories:body.categories.map(c=>{if(!c||typeof c.icon!=='string'||!/^[a-z][a-z-]{0,39}$/.test(c.icon))throw Error('protocol');return {id:text(c.id,40),title:text(c.title,80),icon:c.icon};}),
  items,limited:texts(body.limited??[],10,40),
  // APPS-06: when the Girru Store repository was last read (the copy shown without internet).
  storeAsOf:typeof body.storeAsOf==='string'&&!Number.isNaN(Date.parse(body.storeAsOf))?body.storeAsOf.slice(0,40):null};
}
