import {PersonalityLibrary} from '../../services/personality-library.js';
import {findConversation,listConversationMessages} from '../../repositories/chat-conversations.js';
import {redactImportText} from '../../memory/import/redact.js';
/** Authenticated owner surfaces; JSON can request reviews but never configure a custody provider. */
import type {FastifyInstance} from 'fastify';
import {actorOf} from '../../auth/auth-gate.js';
import {PRODUCTION_ENROLLMENT} from '../../devices/contracts.js';
import {computerApplication,type ComputerApplication} from '../../devices/application.js';
import type {ComputerCoordinator} from '../../devices/coordinator.js';
import {workspaceControlOptions} from '../../services/workspace-control.js';
import {listProjects,listConversations} from '../../repositories/chat-conversations.js';
import {listBoards,getBoard} from '../../services/task-board.js';
import {listReports} from '../../services/reports.js';
import {q} from '../../repositories/sql-steps.js';
const exact=(v:any,fields:string[])=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!fields.includes(k)))throw Error('computer_invalid_request');return v;};
export async function deviceCoopRoutes(app:FastifyInstance,options:{pilot?:ComputerCoordinator;application?:ComputerApplication}={}){
 if(options.pilot&&process.env.NODE_ENV!=='test')throw Error('synthetic_computer_test_only');
 const application=()=>options.application??computerApplication(),coordinator=()=>options.pilot??application()?.coordinator??null;
 const required=()=>{const c=coordinator();if(!c)throw Error('computer_configuration_required');return c;};
 const route=(method:'GET'|'POST',url:string,handler:(r:any)=>Promise<unknown>)=>app.route({method,url,bodyLimit:64000,config:{access:'owner'},async handler(req,reply){try{const a=actorOf(req);if(a?.kind!=='user'||a.role!=='owner'||!a.userId||a.channel)return reply.code(403).send({code:'computer_owner_required'});return await handler(req);}catch(error){const message=error instanceof Error?error.message:'computer_request_refused';return reply.code(409).send({code:/^computer_[a-z_]+$/.test(message)?message:'computer_request_refused'});}}});
 route('GET','/api/computers',async r=>{const c=coordinator();return c?{...await c.view(actorOf(r)!),productionEnrollment:(application()?.configuration() as any)?.enrollmentAccepted===true?{enabled:true,reason:'Owner-approved device enrollment with configured OS custody and witness.'}:PRODUCTION_ENROLLMENT,pairing:c.membership.pairingStatus(),configuration:application()?.configuration()??{configured:true,testOnly:true}}:{testOnly:false,configured:false,productionEnrollment:PRODUCTION_ENROLLMENT,self:null,connection:'off',devices:[],attempts:[],pairing:{requests:[],joins:[]}};});
 route('POST','/api/computers/start',async r=>{exact(r.body??{},[]);const a=application();if(!a)throw Error('computer_configuration_required');await a.start(actorOf(r)!);return {started:true};});
 route('GET','/api/computers/tools',async r=>{const {computerTools,computerTool}=await import('../../devices/ai-tool.js');const owner=actorOf(r)!.userId!;const [tools,current]=await Promise.all([computerTools(),computerTool(owner)]);return {tools:tools.slice(0,40),current:current?.id??null};});
 route('GET','/api/computers/task-rules',async r=>(await import('../../devices/task-rules.js')).readTaskRules(actorOf(r)!.userId!));
 route('POST','/api/computers/task-rules',async r=>(await import('../../devices/task-rules.js')).changeTaskRules(actorOf(r)!.userId!,r.body));
 // Agents (MCP) use this one: it only makes the rules stricter; loosening stays the owner's choice in Settings.
 route('POST','/api/computers/task-rules/tighten',async r=>(await import('../../devices/task-rules.js')).changeTaskRules(actorOf(r)!.userId!,r.body,true));
 route('GET','/api/computers/options',async r=>{const a=actorOf(r)!;const control=await workspaceControlOptions(a) as any;control.rules=control.rules.map((r:any)=>({...r,name:r.text.slice(0,80)}));const boards=await listBoards(a.userId!);return {personalities:(await new PersonalityLibrary().list()).filter(p=>!p.archived).map(p=>({id:p.id,name:p.profile.name,revision:p.revision})),specialties:await q.all('SELECT id,name,revision FROM specialty_templates ORDER BY name LIMIT 100'),tasks:coordinator()?(await required().repo.attempts()).map(t=>({id:t.task_id,title:JSON.parse(t.payload_json).text.slice(0,100)})):[],control,projects:(await listProjects(a.userId!)).map(p=>({id:p.id,name:p.name})),chats:(await listConversations(a.userId!)).map(c=>({id:c.id,title:c.title,projectId:c.projectId})),reports:(await listReports(a.userId!)).reports,agents:await q.all('SELECT id,name,version FROM agents_config ORDER BY name LIMIT 100'),boards:await Promise.all(boards.map(async b=>{const full=await getBoard(a.userId!,b.id);return {id:b.id,name:b.name,columns:full.columns,cards:full.cards.map(c=>({id:c.id,title:c.title,version:c.version}))};}))};});
 route('GET','/api/computers/chats/:id/selection',async r=>{const a=actorOf(r)!,c=await findConversation(a.userId!,r.params.id);if(!c)throw Error('computer_chat_unavailable');return {messages:(await listConversationMessages(c.id)).filter(m=>m.role==='user'||m.role==='assistant').slice(-20).map(m=>({id:m.id,role:m.role,preview:redactImportText(m.content).text.slice(0,120)}))};});
 route('POST','/api/computers/tasks',async r=>{const b=exact(r.body,['target','task']);return required().dispatch(actorOf(r)!,b.target,b.task);});
 route('POST','/api/computers/tasks/:id/timing',async r=>{const b=exact(r.body,['timing']);return required().reviewTiming(actorOf(r)!,r.params.id,b.timing);});
 route('GET','/api/computers/works-on/choices',async r=>{const u=actorOf(r)!.userId!;const {q}=await import('../../repositories/sql-steps.js');const projects=await q.all<any>("SELECT id,name,folder,repo_url FROM chat_projects WHERE user_id=? ORDER BY name",u);const agent=await q.one<any>('SELECT id FROM agents_config ORDER BY is_primary DESC, created_at ASC LIMIT 1');const firstBoard=()=>q.one<any>('SELECT b.id AS board_id,(SELECT c.id FROM board_columns c WHERE c.board_id=b.id ORDER BY c.position LIMIT 1) AS column_id FROM boards b WHERE b.owner_id=? ORDER BY b.created_at LIMIT 1',u).catch(()=>null);let board=await firstBoard();/* A new computer (e.g. after "Same as") has no Board yet: make a default one, so a project can be added right away. */if(!board){try{const {createBoard}=await import('../../services/task-board.js');await createBoard(u,{name:'Main board'});}catch{/* shown as "Create a Board first" */}board=await firstBoard();}return {projects:projects.slice(0,300).map((p:any)=>({id:p.id,name:p.name,hasFolder:!!p.folder,folder:typeof p.folder==='string'?p.folder:null,github:typeof p.repo_url==='string'&&p.repo_url.startsWith('https://github.com/')?p.repo_url:null})),agentId:agent?.id??null,boardId:board?.board_id??null,columnId:board?.column_id??null};});
 // CP12 C: the project is a folder the owner chose (Finder / File Explorer); the same folder twice is the same project.
 // Explicitly confirmed owner folder selection, not a relative path beneath the server.
 route('POST','/api/computers/works-on/folder',async r=>{
  const b=exact(r.body,['folder','confirmed']);
  if(b.confirmed!==true||typeof b.folder!=='string'||!b.folder.trim()||b.folder.length>1024)throw Error('computer_invalid_request');
  const {checkFolder,createProject}=await import('../../repositories/chat-conversations.js');
  const {homedir}=await import('node:os');const {basename}=await import('node:path');
  const home=homedir();let folder:string;
  // Use the same absolute-path validation and native canonical path as project persistence (also on Windows).
  try{folder=checkFolder(b.folder.trim().replace(/^~(?=[\/\\]|$)/,()=>home),home);}catch(error){throw Error(error instanceof Error&&/does not exist/.test(error.message)?'computer_project_folder_missing':'computer_project_folder_invalid');}
  const u=actorOf(r)!.userId!;
  const same=await q.one<any>('SELECT id,name FROM chat_projects WHERE user_id=? AND folder=?',u,folder);
  if(same)return {id:same.id,name:same.name};
  const project=await createProject(u,{name:basename(folder).slice(0,80)||'Project',folder});
  return {id:project.id,name:project.name};
 });
 route('POST','/api/computers/works-on/clone',async r=>{const b=exact(r.body,['url','parent','confirmed']);if(b.confirmed!==true||typeof b.url!=='string'||typeof b.parent!=='string'||b.parent.length>1024)throw Error('computer_invalid_request');const {cloneFromGithub}=await import('../../devices/work-result.js');const got=await cloneFromGithub(b.url,b.parent);const {createProject}=await import('../../repositories/chat-conversations.js');const project=await createProject(actorOf(r)!.userId!,{name:got.name,folder:got.folder,repoUrl:b.url});return {id:project.id,name:project.name};});
 route('POST','/api/computers/project-copy',async r=>{const b=exact(r.body,['target','name','parent','confirmed']);if(b.confirmed!==true||typeof b.target!=='string'||typeof b.parent!=='string'||b.parent.length>1024||b.name!==undefined&&typeof b.name!=='string')throw Error('computer_invalid_request');return required().requestProjectCopy(actorOf(r)!,b.target,b.name??'',b.parent);});
 route('POST','/api/computers/project-copy/:id/allow',async r=>{const b=exact(r.body,['projectId','confirmed']);if(b.confirmed!==true||typeof b.projectId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(b.projectId))throw Error('computer_invalid_request');return required().allowProjectCopy(actorOf(r)!,r.params.id,b.projectId);});
 route('POST','/api/computers/project-copy/:id/deny',async r=>{exact(r.body??{},[]);return required().denyProjectCopy(actorOf(r)!,r.params.id);});
 route('GET','/api/computers/tasks/:id/result',async r=>required().workResult(actorOf(r)!,r.params.id));
 route('POST','/api/computers/tasks/:id/bring',async r=>{const b=exact(r.body,['projectId','confirmed','confirmRisky']);if(b.confirmed!==true||typeof b.projectId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(b.projectId)||b.confirmRisky!==undefined&&b.confirmRisky!==true)throw Error('computer_invalid_request');return required().bringWork(actorOf(r)!,r.params.id,b.projectId,b.confirmRisky===true);});
 route('POST','/api/computers/tasks/:id/cancel',async r=>{exact(r.body??{},[]);return required().cancel(actorOf(r)!,r.params.id);});
 route('POST','/api/computers/pairing',async r=>{exact(r.body??{},[]);const c=required();return c.membership.invite(actorOf(r)!,c.transport.connector.url,c.name);});
 route('POST','/api/computers/join',async r=>{const b=exact(r.body,['qr','name']);return required().membership.join(actorOf(r)!,{qr:b.qr,name:b.name,workspace:required().membership.workspace});});
 route('POST','/api/computers/pairing/:id/approve',async r=>{const b=exact(r.body,['checkCode','join']);if(typeof b.checkCode!=='string'||typeof b.join!=='boolean')throw Error('computer_invalid_request');return b.join?required().membership.approveJoin(actorOf(r)!,r.params.id,b.checkCode):required().membership.approve(actorOf(r)!,r.params.id,b.checkCode).then(p=>({deviceId:p.peer_id}));});
 route('POST','/api/computers/pairing/:id/deny',async r=>{exact(r.body??{},[]);await required().membership.denyPairing(actorOf(r)!,r.params.id);return {denied:true};});
 route('POST','/api/computers/peers/:id/revoke',async r=>{exact(r.body??{},[]);await required().membership.revoke(actorOf(r)!,r.params.id);return {revoked:true};});
 route('POST','/api/computers/peers/:id/direct',async r=>{const b=exact(r.body,['url','epoch','publicKey','expiresAt']);await required().membership.approveDirect(actorOf(r)!,r.params.id,b);return {approved:true};});
 route('POST','/api/computers/listen',async r=>{const b=exact(r.body,['host','port']);return {address:await required().transport.enableDirect(actorOf(r)!,b)};});
 route('POST','/api/computers/listen/stop',async r=>{exact(r.body??{},[]);if(actorOf(r)!.userId!==required().membership.ownerId)throw Error('computer_owner_required');await required().transport.stopDirect();return {stopped:true};});
 route('GET','/api/computers/sync',async r=>{const a=application();if(!a)throw Error('computer_sync_unconfigured');return a.sync.list(actorOf(r)!);});
 route('GET','/api/computers/sync/:id',async r=>{const a=application();if(!a)throw Error('computer_sync_unconfigured');return a.sync.read(actorOf(r)!,r.params.id);});
 route('POST','/api/computers/sync/select',async r=>{const b=exact(r.body,['target','selection']),a=application();if(!a)throw Error('computer_sync_unconfigured');return a.sync.select(actorOf(r)!,b.target,b.selection);});
 route('POST','/api/computers/sync/:id/review',async r=>{const a=application();if(!a)throw Error('computer_sync_unconfigured');return a.sync.review(actorOf(r)!,r.params.id,r.body);});
 route('POST','/api/computers/sync/unfollow',async r=>{const b=exact(r.body,['target','category','logicalId']),a=application();if(!a)throw Error('computer_sync_unconfigured');return a.sync.disableFollow(actorOf(r)!,b.target,b.category,b.logicalId);});
 route('POST','/api/computers/sync/:id/reject',async r=>{exact(r.body??{},[]);const a=application();if(!a)throw Error('computer_sync_unconfigured');return a.sync.reject(actorOf(r)!,r.params.id);});
 route('POST','/api/computers/recovery/prepare',async r=>{const b=exact(r.body,['lostDeviceIds','expectedGeneration']),a=application();if(!a?.recovery)throw Error('computer_recovery_provider_required');return a.recovery.prepare({...b,owner:actorOf(r)!});});
 route('POST','/api/computers/recovery/complete',async r=>{const b=exact(r.body,['reviewId','fingerprint','ownerProof']),a=application();if(!a?.recovery)throw Error('computer_recovery_provider_required');await a.recovery.complete({...b,owner:actorOf(r)!});return {completed:true};});
}
