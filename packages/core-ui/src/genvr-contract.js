export const GENVR_BYTES=64*1024*1024;
export const GENVR_AGENTS='/api/genvr/agents';
export const validGenVRTeam=value=>Array.isArray(value)&&value.length<=200&&new Set(value.map(a=>a?.id)).size===value.length&&value.every(a=>record(a)&&Object.keys(a).sort().join(',')==='avatar,id'&&genvrId(a.id)&&Number.isInteger(a.avatar)&&a.avatar>=0&&a.avatar<8);
export const GENVR_PATH='/api/genvr/projects';
export const GENVR_RUNTIME='/api/genvr/runtime';
export const STUDIO_TICKET_PATH='/api/genvr/studio-library-ticket';
export const genvrId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(value);
/** The company's building (boards D1 to D5): whether it stands, its making, and its boxes for a picture. */
export const GENVR_COMPANY='/api/genvr/company';
const ROOM_KINDS=['mixed','cool','cute','scary','nature','world'],BUILDING_SHAPES=['round','rectangle','hexagon','pentagon','twins','corner','tower','mix'];
const COMPANY_PICTURE=new RegExp(`^/api/genvr/company/picture(?:\\?(?:rooms=(?:${ROOM_KINDS.join('|')})(?:&shape=(?:${BUILDING_SHAPES.join('|')}))?|shape=(?:${BUILDING_SHAPES.join('|')})))?$`);
const companyRoute=path=>path===GENVR_COMPANY||COMPANY_PICTURE.test(path);
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
export function validStudioProject(value){return record(value)&&value.format==='genvr-studio'&&value.version===1&&genvrId(value.id)&&typeof value.title==='string'&&value.title.length>0&&value.title.length<=200&&record(value.world)&&record(value.play);}

// GENVR-WORLD-01 P1 (board W1): the world's folder and project and who answers (owner only).
export const GENVR_WORLD=/^\/api\/genvr\/worlds\/([a-zA-Z0-9_-]{1,100})\/(open|agent|history)$/;
/** GV1e: the GenVR place behind a Girru chat project (Chat's Details shows it). */
export const GENVR_WORLD_OF_CHAT=/^\/api\/genvr\/worlds\/of-chat-project\/([A-Za-z0-9_-]{1,100})$/;
export const worldRoute=path=>GENVR_WORLD.test(path)||GENVR_WORLD_OF_CHAT.test(path);
/** Who stands in a place; in a company building every agent with its department and whether it works now. */
export const GENVR_TEAM=/^\/api\/genvr\/projects\/([a-zA-Z0-9_-]{1,100})\/team$/;
const teamRow=a=>record(a)&&genvrId(a.id)&&typeof a.name==='string'&&a.name.length>0&&a.name.length<=200&&Number.isInteger(a.avatar)&&a.avatar>=0&&a.avatar<8&&(a.department===undefined||typeof a.department==='string'&&a.department.length>0&&a.department.length<=64)&&['lead','working','chosen'].every(k=>a[k]===undefined||typeof a[k]==='boolean');
const teamRowOf=a=>({id:a.id,name:a.name,avatar:a.avatar,...(a.department===undefined?{}:{department:a.department}),...Object.fromEntries(['lead','working','chosen'].flatMap(k=>a[k]===undefined?[]:[[k,a[k]]]))});
const TOOL_NAME=/^[a-z_]{1,64}$/;
const agentKey=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(value);
function allowedWorld(method,path,body){
 if(GENVR_WORLD_OF_CHAT.test(path))return method==='GET'&&body===undefined;
 const kind=GENVR_WORLD.exec(path)?.[2];
 if(kind==='history')return method==='GET'&&body===undefined;
 if(kind==='open')return method==='POST'&&record(body)&&Object.keys(body).join()==='name'&&typeof body.name==='string'&&body.name.length<=200;
 if(kind==='agent')return method==='PUT'&&record(body)&&Object.keys(body).join()==='agentId'&&agentKey(body.agentId);
 return false;
}
const answererOk=a=>record(a)&&agentKey(a.id)&&typeof a.name==='string'&&a.name.length<=60&&typeof a.detail==='string'&&a.detail.length<=60&&typeof a.color==='string'&&/^#[0-9a-fA-F]{6}$/.test(a.color);
const answererOf=a=>({id:a.id,name:a.name,detail:a.detail,color:a.color});
function worldResponse(path,status,body){
 const kind=GENVR_WORLD_OF_CHAT.test(path)?'of-chat':GENVR_WORLD.exec(path)[2];
 if(status!==200)return record(body)&&['invalid_input','not_found','world_not_open','no_agent','model_unavailable','folder_unavailable','forbidden','unavailable'].includes(body.code)?{code:body.code,...(typeof body.message==='string'&&body.message.length<=300?{message:body.message}:{})}:null;
 if(!record(body))throw Error('protocol');
 if(kind==='open'){if(typeof body.folder!=='string'||body.folder.length>500||!(body.chatProjectId===null||agentKey(body.chatProjectId))||!(body.answerer===null||answererOk(body.answerer))||(body.path!==undefined&&(typeof body.path!=='string'||body.path.length>1000))||!(body.conversationId===undefined||body.conversationId===null||agentKey(body.conversationId)))throw Error('protocol');return {folder:body.folder,chatProjectId:body.chatProjectId,answerer:body.answerer&&answererOf(body.answerer),...(typeof body.path==='string'?{path:body.path}:{}),...(typeof body.conversationId==='string'?{conversationId:body.conversationId}:{})};}
 if(kind==='history'){if(!(body.conversationId===null||agentKey(body.conversationId))||!Array.isArray(body.messages)||body.messages.length>40||!body.messages.every(m=>record(m)&&(m.role==='user'||m.role==='assistant')&&typeof m.text==='string'&&m.text.length<=20000))throw Error('protocol');return {conversationId:body.conversationId,messages:body.messages.map(m=>({role:m.role,text:m.text}))};}
 if(kind==='of-chat'){if(!genvrId(body.projectId)||typeof body.title!=='string'||body.title.length>200||typeof body.folder!=='string'||body.folder.length>500||typeof body.path!=='string'||body.path.length>1000||!(body.answerer===null||answererOk(body.answerer)))throw Error('protocol');return {projectId:body.projectId,title:body.title,folder:body.folder,path:body.path,answerer:body.answerer&&answererOf(body.answerer)};}
 if(kind==='agent'){if(!answererOk(body.answerer))throw Error('protocol');return {answerer:answererOf(body.answerer)};}
 throw Error('protocol');
}
const marketId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)&&!value.includes('..');
export function genvrMarket(path){if(path==='/api/genvr/market')return true;const match=/^\/api\/genvr\/market(?:\?after=([A-Za-z0-9._-]+)|\/items\/([A-Za-z0-9._-]+))$/.exec(path);return !!match&&marketId(match[1]??match[2]);}
export function genvrRoute(path){return path===obsPath||livePath(path)||path===GENVR_RUNTIME||companyRoute(path)||worldRoute(path)||GENVR_TEAM.test(path)||path===STUDIO_TICKET_PATH||path==='/api/genvr/mcp/bootstrap'||genvrMarket(path)||path===GENVR_AGENTS||path===GENVR_PATH||path.startsWith(GENVR_PATH+'/')&&genvrId(path.slice(GENVR_PATH.length+1));}
export function allowedGenVR(method,path,body){if(path===obsPath)return obsAllowed(method,body);if(livePath(path))return liveAllowed(method,path,body);if(!genvrRoute(path))return false;if(path===GENVR_RUNTIME)return method==='GET'&&body===undefined;if(companyRoute(path))return method==='GET'?body===undefined:method==='POST'&&path===GENVR_COMPANY&&record(body)&&Object.entries(body).every(([k,v])=>k==='rooms'&&ROOM_KINDS.includes(v)||k==='shape'&&BUILDING_SHAPES.includes(v));if(worldRoute(path))return allowedWorld(method,path,body);if(GENVR_TEAM.test(path))return method==='GET'&&body===undefined;if(path===STUDIO_TICKET_PATH)return method==='POST'&&record(body)&&Object.keys(body).length===0;if(path==='/api/genvr/mcp/bootstrap')return method==='POST'&&record(body)&&Object.keys(body).length===0;if(method==='GET')return body===undefined;if(method!=='PUT'||genvrMarket(path)||(path===GENVR_PATH||path===GENVR_AGENTS)||!record(body)||!['project,revision','agents,project,revision'].includes(Object.keys(body).sort().join(','))||(body.agents!==undefined&&!validGenVRTeam(body.agents)))return false;return Number.isSafeInteger(body.revision)&&body.revision>=0&&body.revision<Number.MAX_SAFE_INTEGER&&validStudioProject(body.project)&&body.project.id===path.slice(GENVR_PATH.length+1)&&JSON.stringify(body.project).length<=GENVR_BYTES;}
export function genvrResponse(path,status,body){if(path===obsPath)return obsResponse(status,body);if(livePath(path))return liveResponse(path,status,body);
 if(!genvrRoute(path))throw Error('protocol');
 if(worldRoute(path))return worldResponse(path,status,body);
 if(status!==200)return record(body)&&['not_found','conflict','invalid_input','unsupported_store','unavailable','market_unavailable','genvr_unavailable','forbidden'].includes(body.code)?{code:body.code}:null;
 if(!record(body))throw Error('protocol');
 if(companyRoute(path)){
  const count=(v,max)=>Number.isSafeInteger(v)&&v>=0&&v<=max,rows=(list,size,max)=>Array.isArray(list)&&list.length<=max&&list.every(r=>Array.isArray(r)&&r.length===size&&r.every(Number.isFinite));
  if(path!==GENVR_COMPANY){if(!BUILDING_SHAPES.includes(body.shape)||!ROOM_KINDS.includes(body.rooms)||!count(body.floors,1000)||!count(body.roomCount,10000)||!count(body.agents,200)||!rows(body.boxes,12,20000)||!rows(body.seats,7,20000))throw Error('protocol');return {shape:body.shape,rooms:body.rooms,floors:body.floors,roomCount:body.roomCount,agents:body.agents,boxes:body.boxes,seats:body.seats};}
  if(typeof body.made==='boolean'&&genvrId(body.id))return {id:body.id,made:body.made};
  if(!count(body.agents,200)||!count(body.departments,200)||!(body.place===null||record(body.place)&&genvrId(body.place.id)&&typeof body.place.title==='string'&&body.place.title.length<=200))throw Error('protocol');
  return {place:body.place&&{id:body.place.id,title:body.place.title},agents:body.agents,departments:body.departments};
 }
 if(path===GENVR_RUNTIME){
  const version=v=>v===null||typeof v==='string'&&v.length<=60&&/^[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?$/.test(v);
  if(!['bundled','installed','missing'].includes(body.state)||!version(body.version))throw Error('protocol');
  return {state:body.state,version:body.version};
 }
 if(path===STUDIO_TICKET_PATH){if(typeof body.ticket!=='string'||!/^[a-f0-9]{64}$/.test(body.ticket)||typeof body.expiresAt!=='string'||body.expiresAt.length>40)throw Error('protocol');return {ticket:body.ticket,expiresAt:body.expiresAt};}
 if(path==='/api/genvr/mcp/bootstrap'){if(!['ready','blocked','disabled','unavailable','conflict'].includes(body.status)||!(body.id===null||typeof body.id==='string'&&/^[a-f0-9-]{36}$/.test(body.id)))throw Error('protocol');return {status:body.status,id:body.id};}
 if(genvrMarket(path)){if(path.startsWith('/api/genvr/market/items/')){if(!record(body.asset)||body.asset.id!==path.slice('/api/genvr/market/items/'.length)||!record(body.asset.manifest)||!Array.isArray(body.asset.files))throw Error('protocol');return {asset:body.asset};}if(!Array.isArray(body.items)||body.items.length>200||!(body.next===null||marketId(body.next)))throw Error('protocol');return {items:body.items.map(item=>({manifest:item.manifest,picture:null,caption:item.caption,tags:item.tags})),next:body.next};}
 if(path===GENVR_AGENTS){if(!Array.isArray(body.agents)||body.agents.length>10000||!body.agents.every(a=>record(a)&&genvrId(a.id)&&typeof a.name==='string'&&a.name.length<=200&&(a.avatar===null||Number.isInteger(a.avatar)&&a.avatar>=0&&a.avatar<8)))throw Error('protocol');return {agents:body.agents.map(a=>({id:a.id,name:a.name,avatar:a.avatar}))};}
 if(GENVR_TEAM.test(path)){if(!Array.isArray(body.agents)||body.agents.length>200||!body.agents.every(teamRow))throw Error('protocol');return {agents:body.agents.map(teamRowOf)};}
 if(path===GENVR_PATH){if(!Array.isArray(body.projects)||body.projects.length>1000||!body.projects.every(p=>record(p)&&genvrId(p.id)&&typeof p.title==='string'&&p.title.length<=200))throw Error('protocol');const word=v=>typeof v==='string'&&/^[a-z0-9-]{1,40}$/.test(v)?v:null,count=v=>Number.isSafeInteger(v)&&v>=0?v:null;return {projects:body.projects.map(p=>({id:p.id,title:p.title,kind:p.kind==='film'||p.kind==='series'?p.kind:'game',updatedAt:typeof p.updatedAt==='string'&&/^\d{4}-\d\d-\d\dT[\d:.]{5,15}Z$/.test(p.updatedAt)?p.updatedAt:null,...(record(p.film)?{film:{look:word(p.film.look),seconds:count(p.film.seconds),episodes:count(p.film.episodes)}}:{}),agentCount:Number.isSafeInteger(p.agentCount)&&p.agentCount>=0?p.agentCount:0,...(record(p.company)?{company:{floors:count(p.company.floors)??1}}:{}),style:word(p.style),sizeTier:word(p.sizeTier),view:word(p.view),orientation:word(p.orientation),devices:Array.isArray(p.devices)?p.devices.map(word).filter(Boolean).slice(0,8):[],lab:p.lab===true}))};}
 if(!Number.isSafeInteger(body.revision)||body.revision<1)throw Error('protocol');
 if(body.saved===true)return {saved:true,revision:body.revision};
 if(!validStudioProject(body.project)||body.project.id!==path.slice(GENVR_PATH.length+1)||JSON.stringify(body.project).length>GENVR_BYTES)throw Error('protocol');
 if(body.agents!==undefined&&!validGenVRTeam(body.agents))throw Error('protocol');
 return {project:body.project,revision:body.revision,agents:body.agents??[]};
}

/** GV1b Access and publishing: the GenVR page where the owner publishes a place (a user-opened link, never a transport target). */
export const GENVR_PUBLISH_PAGE='https://genvr.net';

const liveId=v=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
const liveBase='/api/genvr/live';
const livePath=p=>p===liveBase||p.startsWith(liveBase+'/')&&liveId(p.slice(liveBase.length+1));
const liveRevision=v=>Number.isSafeInteger(v)&&v>=0;
function liveAllowed(method,path,body){
 if(method==='GET')return body===undefined;
 if(path===liveBase||!record(body)||!liveRevision(body.revision))return false;
 if(method==='PUT')return record(body.record)&&body.record.id===path.slice(liveBase.length+1)&&record(body.record.design)&&Object.keys(body).length===2&&JSON.stringify(body).length<=16778240;
 return method==='POST'&&['remove','duplicate','restore','rename'].includes(body.action)&&Object.keys(body).every(k=>['revision','name','action'].includes(k))&&(body.action!=='rename'||typeof body.name==='string'&&body.name.trim()&&body.name.length<=80);
}
function liveResponse(path,status,body){
 if(!record(body))throw Error('protocol');
 if(status!==200)return {code:['live_400','live_404','live_409','live_capacity','live_size'].includes(body.code)?body.code:'live_error'};
 function summary(row){
  if(!record(row)||!liveId(row.id)||typeof row.name!=='string'||row.name.length>80||!liveRevision(row.revision))throw Error('protocol');
  return {id:row.id,name:row.name,revision:row.revision};
 }
 const look=row=>{if(typeof row.kit!=='string'||!/^[a-z0-9-]{1,48}$/.test(row.kit))throw Error('protocol');return row.kit};
 if(path===liveBase){
  if(!Array.isArray(body.items)||body.items.length>200)throw Error('protocol');
  return {items:body.items.map(row=>{
   if(!Array.isArray(row.platforms)||!row.platforms.every(p=>['youtube','twitch','instagram','facebook','kick','tiktok'].includes(p))||!['wide','tall'].includes(row.mode)||!Number.isFinite(row.updated))throw Error('protocol');
   return {...summary(row),kit:look(row),...(row.template===true?{template:true}:{}),updated:row.updated,mode:row.mode,platforms:row.platforms}
  })};
 }
 const result=summary(body);
 if(!('design' in body))return result;
 if(!record(body.design)||body.id!==path.slice(liveBase.length+1))throw Error('protocol');
 return {...result,kit:look(body),design:body.design,renamed:body.renamed===1?1:0};
}

const obsPath='/api/genvr/obs';
const screenIds=(v,min,max)=>Array.isArray(v)&&v.length>=min&&v.length<=max&&v.every(liveId);
function obsAllowed(method,b){
 if(method!=='POST'||!record(b))return false;
 const only=(...fields)=>Object.keys(b).every(k=>k==='action'||fields.includes(k));
 switch(b.action){
 case 'status':return only('choosing')&&(b.choosing===undefined||b.choosing===true);
 case 'connect':return only('password')&&(b.password===undefined||typeof b.password==='string'&&b.password.length>0&&b.password.length<=256);
 case 'apply':return only('id','revision','camera','screens','mic')&&liveId(b.id)&&liveRevision(b.revision)&&b.revision>0&&['camera','mic'].every(k=>b[k]===undefined||liveId(b[k]))&&(b.screens===undefined||screenIds(b.screens,0,6));
 case 'show':return only('screens')&&screenIds(b.screens,1,2);
 case 'update':return only('id','revision')&&liveId(b.id)&&liveRevision(b.revision)&&b.revision>0;
 case 'agent_show':return only('id','screens')&&liveId(b.id)&&screenIds(b.screens,1,2);
 case 'agent_scene':return only('id','scene')&&liveId(b.id)&&['Starting','Live','Guest','Break','Ending'].includes(b.scene);
 case 'scene':return only('scene')&&['Starting','Live','Guest','Break','Ending','Privacy'].includes(b.scene);
 case 'operator':return only('button')&&['mute','unmute','record','stop_record','cover','sound_on','sound_off'].includes(b.button);
 case 'other':return only('id','on')&&liveId(b.id)&&typeof b.on==='boolean';
 case 'confirm':return only('intent')&&['start','end','remove','record'].includes(b.intent);
 case 'execute':return only('intent','confirmation')&&liveId(b.confirmation)&&['start','end','remove','record'].includes(b.intent);
 default:return false;
 }
}
function obsResponse(status,b){
 if(status!==200)return {code:typeof b?.code==='string'&&/^[a-z_]{2,36}$/.test(b.code)?b.code:'obs_unavailable'};
 if(!record(b)||!['connected','closed','not_installed','server_off','needs_password','no_password','wrong_password','look_not_loading'].includes(b.state)||!Array.isArray(b.sources))throw Error('protocol');
 return {state:b.state,applied:String(b.applied||'').slice(0,55),scene:String(b.scene||'').slice(0,16),muted:b.muted===true,recording:b.recording===true,onAir:b.onAir===true,...(b.remembered===false?{remembered:false}:{}),...(['open','locked','none'].includes(b.vault)?{vault:b.vault,saved:b.saved===true}:{}),...(b.looking===true?{looking:true}:{}),...(b.preview===true?{preview:true}:{}),...(Number.isSafeInteger(b.newer)&&b.newer>0?{newer:b.newer}:{}),others:(Array.isArray(b.others)?b.others:[]).filter(i=>liveId(i?.id)&&typeof i.name==='string').slice(0,6).map(i=>({id:i.id,name:i.name.slice(0,120),mic:i.mic===true,on:i.on===true})),
 ...(liveId(b.confirmation)?{confirmation:b.confirmation}:{}),...(Number.isSafeInteger(b.since)&&b.since>0?{since:b.since}:{}),...(typeof b.sound==='boolean'?{sound:b.sound}:{}),selected:{...Object.fromEntries(['mic','camera'].filter(k=>liveId(b.selected?.[k])).map(k=>[k,b.selected[k]])),screens:screenIds(b.selected?.screens,0,6)?b.selected.screens:[],shown:screenIds(b.selected?.shown,0,2)?b.selected.shown:[]},sources:b.sources.filter(i=>liveId(i?.id)&&typeof i.name==='string'&&['camera','screen','mic'].includes(i.slot)).map(i=>({id:i.id,name:i.name.slice(0,120),slot:i.slot,...(i.gone===true?{gone:true}:{}),...(['display','window','system'].includes(i.type)?{type:i.type}:{})}))};
}
