import {registerObs} from './genvr-obs.js';import {registerLive} from './genvr-live.js';
import { ensureGenvrMcp } from '../../mcp-client/genvr-local.js';
/** Private local Studio snapshots. Platform publication and account linking are separate. */
import type { FastifyInstance } from 'fastify';
import { actorOf } from '../../auth/auth-gate.js';
import { requireAccount, ScopeError } from '../../repositories/scope.js';
import { genvrMarketRoutes } from './genvr-market.js';
import { genvrWorldRoutes } from './genvr-world.js';
import { followWorldTitle } from '../../services/genvr-world.js';
import { listRuns } from '../../services/runs.js';
import { firstRunState } from '../../onboarding/first-run.js';
import { repositories } from '../../repositories/index.js';
import { q, sql, one, run, type Step } from '../../repositories/sql-steps.js';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { genvrRuntime } from '../../config/genvr-runtime.js';
const KINDS=['game','film','series'],ROOMS=['mixed','cool','cute','scary','nature','world'],SHAPES=['round','rectangle','hexagon','pentagon','twins','corner','tower','mix'];
const validTeam=(team:unknown):team is {id:string;avatar:number}[]=>Array.isArray(team)&&team.length<=200&&new Set(team.map(a=>a?.id)).size===team.length&&team.every(a=>object(a)&&Object.keys(a).sort().join(',')==='avatar,id'&&id(a.id)&&Number.isInteger(a.avatar)&&a.avatar>=0&&a.avatar<8);
const MAX=64*1024*1024,PEOPLE=200;
const lead=(a:{id:string;role?:string|null})=>a.id==='main-agent'||a.role==='main'||a.role==='manager';
const id=(value:unknown):value is string=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(value);
const object=(value:unknown):value is Record<string,any>=>!!value&&typeof value==='object'&&!Array.isArray(value);
export async function genvrRoutes(app:FastifyInstance,options:{marketFetch?:typeof fetch}={}){
 app.post('/api/genvr/mcp/bootstrap',{config:{access:'owner'}},async(request,reply)=>{if(!request.authUser||request.authUser.role!=='owner')return reply.code(403).send({code:'forbidden'});if(!request.body||typeof request.body!=='object'||Array.isArray(request.body)||Object.keys(request.body).length)return reply.code(400).send({code:'invalid_input'});return ensureGenvrMcp(request.authUser.id);});
 await genvrMarketRoutes(app,options.marketFetch);
 // GENVR-WORLD-01 P1: each world's folder and project, who answers, and the Studio chat's model turn.
 await genvrWorldRoutes(app);
 await registerLive(app);await registerObs(app);
 // No global SDK/account state: a project is always keyed by the active local user.
 if(q.dialect==='sqlite')await q.run('CREATE TABLE IF NOT EXISTS genvr_projects (user_id TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, document TEXT NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY(user_id,id))');
 // When a work was last saved (My work shows the newest first); rows from before have no time.
 if(q.dialect==='sqlite'&&!await q.one("SELECT 1 AS found FROM pragma_table_info('genvr_projects') WHERE name='updated_at'"))await q.run('ALTER TABLE genvr_projects ADD COLUMN updated_at TEXT');
 if(q.dialect==='sqlite'){await q.run('CREATE TABLE IF NOT EXISTS genvr_agent_looks (user_id TEXT NOT NULL, agent_id TEXT NOT NULL, avatar INTEGER NOT NULL, PRIMARY KEY(user_id,agent_id))');await q.run('CREATE TABLE IF NOT EXISTS genvr_members (user_id TEXT NOT NULL, project_id TEXT NOT NULL, agent_id TEXT NOT NULL, PRIMARY KEY(user_id,project_id,agent_id))');}
 const roster=async(request:any)=>{user(request);return (await repositories.agents.listConfigs(actorOf(request)!)).filter(a=>a.id!=='small-local-agent');};
 const team=async(owner:string,project:string)=>q.all('SELECT m.agent_id AS id,l.avatar FROM genvr_members m JOIN genvr_agent_looks l ON l.user_id=m.user_id AND l.agent_id=m.agent_id WHERE m.user_id=? AND m.project_id=? ORDER BY m.agent_id',owner,project);
 const user=(request:any)=>{const actor=requireAccount(actorOf(request));if(actor.kind!=='user'||!actor.userId)throw new ScopeError(403,'Forbidden');return actor.userId;};
 const error=(reply:any,e:unknown)=>reply.code(e instanceof ScopeError?e.status:e instanceof TypeError?400:e instanceof Error&&e.message==='conflict'?409:500).send({code:e instanceof ScopeError?e.code:e instanceof TypeError?'invalid_input':e instanceof Error&&e.message==='conflict'?'conflict':'unavailable'});
 app.get('/api/genvr/agents',async(request,reply)=>{try{const owner=user(request);if(q.dialect!=='sqlite')return reply.code(409).send({code:'unsupported_store'});const looks=await q.all<{agent_id:string;avatar:number}>('SELECT agent_id,avatar FROM genvr_agent_looks WHERE user_id=?',owner);return {agents:(await roster(request)).map(a=>({id:a.id,name:a.name,avatar:looks.find(l=>l.agent_id===a.id)?.avatar??null}))};}catch(e){return error(reply,e);}});
 app.get('/api/genvr/projects',async(request,reply)=>{try{const owner=user(request);if(q.dialect!=='sqlite')return reply.code(409).send({code:'unsupported_store'});/* GV1: the home cards and a place's settings show its look, size and how it is played; a motion lab is listed apart. */const rows=await q.all<any>("SELECT p.id,p.title,(SELECT COUNT(*) FROM genvr_members m WHERE m.user_id=p.user_id AND m.project_id=p.id) AS agentCount,json_extract(p.document,'$.world.style.base') AS style,json_extract(p.document,'$.world.sizeTier') AS sizeTier,json_extract(p.document,'$.play.view') AS view,json_extract(p.document,'$.play.orientation') AS orientation,json_extract(p.document,'$.play.devices') AS devices,json_type(p.document,'$.lab') IS NOT NULL AS lab,p.updated_at AS updatedAt,json_type(p.document,'$.company') IS NOT NULL AS company,json_extract(p.document,'$.company.floors') AS floors,json_extract(p.document,'$.kind') AS kind,json_extract(p.document,'$.filmInfo') AS filmInfo,json_extract(p.document,'$.film.look') AS startLook,(json_type(p.document,'$.world.game') IS NULL AND json_extract(p.document,'$.world.style.base')='blocky' AND COALESCE(json_array_length(p.document,'$.world.instances'),0)=0 AND p.title LIKE '% film') AS oldFilm FROM genvr_projects p WHERE p.user_id=? ORDER BY p.updated_at IS NULL,p.updated_at DESC,p.title,p.id LIMIT 1000",owner);return {projects:rows.map(r=>{let devices:string[]=[];try{const d=JSON.parse(r.devices??'[]');if(Array.isArray(d))devices=d.filter((x:unknown)=>typeof x==='string').slice(0,8);}catch{/* not set */}let info:any=null;try{info=JSON.parse(r.filmInfo??'null');}catch{/* not set */}/* Works saved before kinds: the Studio writes the kind when it opens one; until then a film is known by the name and empty place the old page gave it. */const kind=KINDS.includes(r.kind)?r.kind:r.oldFilm?'film':'game';return {id:r.id,title:r.title,kind,updatedAt:r.updatedAt??null,...(kind==='game'?{}:{film:{look:(info?.look??r.startLook)||null,seconds:Number.isSafeInteger(info?.seconds)?info.seconds:null,episodes:Number.isSafeInteger(info?.episodes)?info.episodes:null}}),agentCount:r.agentCount,...(r.company?{company:{floors:Number.isSafeInteger(r.floors)?r.floors:1}}:{}),style:r.style??null,sizeTier:r.sizeTier??null,view:r.view??null,orientation:r.orientation??null,devices,lab:!!r.lab};})};}catch(e){return error(reply,e);}});
 // Who stands in a place. A company building (it has desks) shows every agent: the department, who leads and who works right now.
 // The Studio asks every few seconds, so the place itself is never read here.
 app.get<{Params:{id:string}}>('/api/genvr/projects/:id/team',async(request,reply)=>{try{
  const owner=user(request);if(!id(request.params.id))throw new TypeError();if(q.dialect!=='sqlite')return reply.code(409).send({code:'unsupported_store'});
  const place=await q.one<{company:number}>(`SELECT instr(document,'"crew":"desk"')>0 AS company FROM genvr_projects WHERE user_id=? AND id=?`,owner,request.params.id);
  if(!place)return reply.code(404).send({code:'not_found'});
  const [agents,members,looks]=await Promise.all([roster(request),team(owner,request.params.id) as Promise<{id:string;avatar:number}[]>,q.all<{agent_id:string;avatar:number}>('SELECT agent_id,avatar FROM genvr_agent_looks WHERE user_id=?',owner)]);
  const chosen=new Map(looks.map(l=>[l.agent_id,l.avatar]));
  if(!place.company)return {agents:members.flatMap(m=>{const a=agents.find(row=>row.id===m.id);return a?[{id:a.id,name:a.name,avatar:m.avatar}]:[];})};
  const working=new Set<string>();let before:number|undefined;
  for(let page=0;page<3;page++){const part=await listRuns({userId:owner,place:'running',limit:100,...(before===undefined?{}:{before})});for(const r of part.runs)if(r.state==='working'&&r.agentId)working.add(r.agentId);if(part.next===null)break;before=part.next;}
  // At most 200 people fit in one place; whoever works or leads comes first.
  const rank=(a:{id:string;role?:string|null})=>working.has(a.id)?0:lead(a)?1:2;
  return {agents:[...agents].sort((a,b)=>rank(a)-rank(b)).slice(0,PEOPLE).sort((a,b)=>a.id<b.id?-1:1).map(a=>({id:a.id,name:a.name,avatar:chosen.get(a.id)??0,...(a.department?{department:a.department.slice(0,64)}:{}),lead:lead(a),working:working.has(a.id),chosen:chosen.has(a.id)}))};
 }catch(e){return error(reply,e);}});
 app.get<{Params:{id:string}}>('/api/genvr/projects/:id',async(request,reply)=>{try{const owner=user(request);if(!id(request.params.id))throw new TypeError();if(q.dialect!=='sqlite')return reply.code(409).send({code:'unsupported_store'});const row=await q.one<{document:string;revision:number}>('SELECT document,revision FROM genvr_projects WHERE user_id=? AND id=?',owner,request.params.id);return row?{project:JSON.parse(row.document),revision:row.revision,agents:await team(owner,request.params.id)}:reply.code(404).send({code:'not_found'});}catch(e){return error(reply,e);}});
 // The work maker and the film looks are read from the verified runtime and checked against its manifest.
 const workMaker=async():Promise<{createWork:(input:unknown,sources?:unknown[])=>any;FILM_LOOKS:{id:string;group:string;name:string}[]}|null>=>{
  const runtime=genvrRuntime();if(!runtime)return null;
  const file=path.join(runtime.packageDir,'dist','studio-project.js'),expected=(runtime.manifest.files as Record<string,string>)['dist/studio-project.js'];
  if(!expected||createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==expected)return null;
  const sdk=await import(pathToFileURL(file).href);return typeof sdk.createWork==='function'&&Array.isArray(sdk.FILM_LOOKS)?sdk:null;
 };
 function* insert(owner:string,project:Record<string,any>):Step<void>{
  const document=JSON.stringify(project);if(Buffer.byteLength(document)>MAX||!id(project.id))throw new TypeError();
  const count=yield* one<{total:number}>('SELECT COUNT(*) AS total FROM genvr_projects WHERE user_id=?',owner);if((count?.total??0)>=1000)throw new TypeError();
  yield* run('INSERT INTO genvr_projects(user_id,id,title,document,revision,updated_at) VALUES(?,?,?,?,1,?)',owner,project.id,project.title,document,new Date().toISOString());
 }
 // The building of the company (boards D1 to D5): made once with a desk for every agent; the Studio lets it grow with them.
 const companyMaker=async()=>{const sdk=await workMaker() as {createCompany?:(wish:unknown)=>Record<string,any>;companyPicture?:(project:unknown)=>Record<string,any>|null}|null;return sdk&&typeof sdk.createCompany==='function'&&typeof sdk.companyPicture==='function'?sdk as Required<typeof sdk>:null;};
 const companyPlace=(owner:string)=>q.one<{id:string;title:string;revision:number}>("SELECT id,title,revision FROM genvr_projects WHERE user_id=? AND json_type(document,'$.company') IS NOT NULL ORDER BY rowid LIMIT 1",owner);
 const crew=async(request:any)=>{
  const agents=(await roster(request)).sort((a,b)=>Number(lead(b))-Number(lead(a))).slice(0,PEOPLE),people:Record<string,number>={};
  for(const a of agents){const name=(a.department??'').slice(0,64).trim();people[name]=(people[name]??0)+1;}
  return {people,agents:agents.length,departments:Object.keys(people).filter(Boolean).length};
 };
 const choices=(value:unknown)=>{
  const body=value??{};if(!object(body)||Object.keys(body).some(k=>k!=='rooms'&&k!=='shape')||(body.rooms!==undefined&&!ROOMS.includes(body.rooms))||(body.shape!==undefined&&!SHAPES.includes(body.shape)))throw new TypeError();
  return {...(body.rooms===undefined?{}:{rooms:body.rooms as string}),...(body.shape===undefined?{}:{shape:body.shape as string})};
 };
 const companyTitle=async(owner:string)=>(await firstRunState(owner)).workspaceType==='individual'?'My office':'My company';
 app.get('/api/genvr/company',async(request,reply)=>{try{
  const owner=user(request);if(q.dialect!=='sqlite')return reply.code(409).send({code:'unsupported_store'});
  if(!await companyMaker())return reply.code(409).send({code:'genvr_unavailable'});
  const place=await companyPlace(owner),{agents,departments}=await crew(request);return {place:place?{id:place.id,title:place.title}:null,agents,departments};
 }catch(e){return error(reply,e);}});
 // A picture is drawn from the building's own boxes: of the one that stands, or of one with these choices.
 app.get('/api/genvr/company/picture',async(request,reply)=>{try{
  const owner=user(request);if(q.dialect!=='sqlite')return reply.code(409).send({code:'unsupported_store'});
  const sdk=await companyMaker();if(!sdk)return reply.code(409).send({code:'genvr_unavailable'});
  const wish=choices(request.query);let project:Record<string,any>;const {people,agents}=await crew(request);
  if(Object.keys(wish).length)project=sdk.createCompany({title:'Preview',people,...wish});
  else{const place=await companyPlace(owner),row=place&&await q.one<{document:string}>('SELECT document FROM genvr_projects WHERE user_id=? AND id=?',owner,place.id);if(!row)return reply.code(404).send({code:'not_found'});project=JSON.parse(row.document);}
  const picture=sdk.companyPicture(project);return picture?{...picture,agents}:reply.code(404).send({code:'not_found'});
 }catch(e){return error(reply,e);}});
 // Makes the place once. The choices of the setup may still change it while nobody has opened it; after that it is the owner's.
 app.post('/api/genvr/company',async(request,reply)=>{try{
  const owner=user(request);if(q.dialect!=='sqlite')return reply.code(409).send({code:'unsupported_store'});
  const sdk=await companyMaker();if(!sdk)return reply.code(409).send({code:'genvr_unavailable'});
  const wish=choices(request.body),place=await companyPlace(owner);
  if(place&&(place.revision!==1||!Object.keys(wish).length))return {id:place.id,made:false};
  const {people}=await crew(request),project=sdk.createCompany({title:place?.title??await companyTitle(owner),people,...wish});
  return await sql().tx(function*():Step<{id:string;made:boolean}>{
   const now=yield* one<{id:string;revision:number}>("SELECT id,revision FROM genvr_projects WHERE user_id=? AND json_type(document,'$.company') IS NOT NULL ORDER BY rowid LIMIT 1",owner);
   if(now&&(now.id!==place?.id||now.revision!==1))return {id:now.id,made:false};
   if(now)yield* run('UPDATE genvr_projects SET document=?,updated_at=? WHERE user_id=? AND id=?',JSON.stringify({...project,id:now.id}),new Date().toISOString(),owner,now.id);else yield* insert(owner,project);
   return {id:now?.id??project.id,made:!now};
  });
 }catch(e){return error(reply,e);}});
 app.get('/api/genvr/looks',async(request,reply)=>{try{user(request);const sdk=await workMaker();return sdk?{looks:sdk.FILM_LOOKS.map(l=>({id:l.id,group:l.group,name:l.name}))}:reply.code(409).send({code:'genvr_unavailable'});}catch(e){return error(reply,e);}});
 // For agents: make a game, film or series with the choices of the GenVR page's New pages (genvr-host.js). The SDK checks every choice.
 app.post('/api/genvr/projects',{config:{rateLimit:{max:20,timeWindow:'1 minute'}}},async(request,reply)=>{try{
  const owner=user(request);if(q.dialect!=='sqlite')return reply.code(409).send({code:'unsupported_store'});
  if(!object(request.body)||!KINDS.includes(request.body.kind))throw new TypeError();
  const sdk=await workMaker();if(!sdk)return reply.code(409).send({code:'genvr_unavailable'});
  // A film can start with copies of the person's own games as its worlds.
  const named=request.body.worlds===undefined?[]:request.body.worlds;if(!Array.isArray(named)||named.length>12||!named.every(id))throw new TypeError();
  const sources=named.length?(await q.all<{document:string}>(`SELECT document FROM genvr_projects WHERE user_id=? AND id IN (${named.map(()=>'?').join(',')})`,owner,...named)).map(row=>JSON.parse(row.document)):[];
  let project:Record<string,any>;try{project=sdk.createWork(request.body,sources);}catch{throw new TypeError();}
  await sql().tx(()=>insert(owner,project));
  return {id:project.id,revision:1};
 }catch(e){return error(reply,e);}});
 app.put<{Params:{id:string}}>('/api/genvr/projects/:id',{bodyLimit:MAX+65536},async(request,reply)=>{try{
  const owner=user(request),body=request.body;if(q.dialect!=='sqlite')return reply.code(409).send({code:'unsupported_store'});
  if(!id(request.params.id)||!object(body)||!['project,revision','agents,project,revision'].includes(Object.keys(body).sort().join(','))||!Number.isSafeInteger(body.revision)||body.revision<0||body.revision>=Number.MAX_SAFE_INTEGER)throw new TypeError();
  const p=body.project;if(!object(p)||p.id!==request.params.id||p.format!=='genvr-studio'||p.version!==1||typeof p.title!=='string'||!p.title.trim()||p.title.length>200||!object(p.world)||!object(p.play))throw new TypeError();
  if(body.agents!==undefined){if(!validTeam(body.agents))throw new TypeError();const available=new Set((await roster(request)).map(a=>a.id));if(!body.agents.every((a:any)=>available.has(a.id)))throw new TypeError();}
  const document=JSON.stringify(p);if(Buffer.byteLength(document)>MAX)throw new TypeError();
  const revision=await sql().tx(function*():Step<number>{
   const existing=yield* one<{revision:number}>('SELECT revision FROM genvr_projects WHERE user_id=? AND id=?',owner,p.id);
   if(!existing){const count=yield* one<{total:number}>('SELECT COUNT(*) AS total FROM genvr_projects WHERE user_id=?',owner);if((count?.total??0)>=1000)throw new TypeError();}
   if((existing?.revision??0)!==body.revision)throw Error('conflict');
   const next=body.revision+1;yield* run('INSERT INTO genvr_projects(user_id,id,title,document,revision,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,id) DO UPDATE SET title=excluded.title,document=excluded.document,revision=excluded.revision,updated_at=excluded.updated_at',owner,p.id,p.title,document,next,new Date().toISOString());if(body.agents!==undefined){yield* run('DELETE FROM genvr_members WHERE user_id=? AND project_id=?',owner,p.id);for(const agent of body.agents){yield* run('INSERT INTO genvr_agent_looks(user_id,agent_id,avatar) VALUES(?,?,?) ON CONFLICT(user_id,agent_id) DO UPDATE SET avatar=excluded.avatar',owner,agent.id,agent.avatar);yield* run('INSERT INTO genvr_members(user_id,project_id,agent_id) VALUES(?,?,?)',owner,p.id,agent.id);}}return next;
  });
  // A renamed place: its Girru chat project and chat follow the new name now, not only when the place opens next.
  await followWorldTitle(owner,p.id,p.title).catch(()=>undefined);
  return {saved:true,revision};
 }catch(e){return error(reply,e);}});
}
