import {getTranslator} from '../../i18n/index.js';
import {storeHostApp,storeHostStatus,retireStoreHostApp} from '../../services/store-host-apps.js';
import {q} from '../../repositories/sql-steps.js';
import type {FastifyInstance} from 'fastify';
import {authorizeActiveRole} from '../../auth/route-guards.js';
import {isLoopbackPeer} from './terminal.js';
import {extensionsAvailable} from '../../plugins/extension-runner.js';
import {readStore,localCatalogue,installFromStore,uninstallFromStore} from '../../services/store-catalogue.js';
import {addJob} from '../../services/store-install.js';
import {storeMedia} from '../../services/store-media.js';
import {setupStatus,startSetupAdd,parseSetupAdd,setupJob,removeSetup} from '../../services/store-setups.js';
import {codeRuntimeStatus} from '../../services/code-runtime.js';
import {cancelGenvrInstall,genvrRuntimeStatus} from '../../services/genvr-runtime.js';
import {addPrivateApp} from '../../services/private-apps.js';
import {requestRestart} from '../restart-request.js';
import {startRewrite,rewriteJob} from '../../services/planner-rewrite.js';
import {AskAgentError} from '../../memory/ask-agent.js';

import {
  AvatarSetError, avatarSetJob, listAvatarSets, previewAvatarSet, readAvatarSet, readAvatarSetPicture, startAvatarSetInstall,
} from '../../services/store-avatar-sets.js';

/** APPS-06: an added or removed app needs Girru to start again; the desktop app does it by itself. */
const restart=()=>!!process.env.AGENT_PLAYER_LAUNCH_TOKEN&&requestRestart();
const JOB=/^[0-9a-f-]{36}$/;

const ID=/^[a-z0-9][a-z0-9._@:-]{0,319}$/i,HASH=/^[a-f0-9]{64}$/;
const body=(x:unknown,keys:string[])=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k));

/**
 * The Store (STORE-UI-01): one read for the whole window, and Add / Remove for
 * apps from Girru's registry. Owner only, from this computer only (the index
 * includes the coding apps' local catalogue copies). An Add carries the hash
 * of exactly what the owner was shown; the MCP tool uses the same routes.
 */
export async function storeRoutes(app:FastifyInstance,options:{home?:string}={}){
 const guard=(request:Parameters<typeof authorizeActiveRole>[0],reply:Parameters<typeof authorizeActiveRole>[1])=>{
  if(!authorizeActiveRole(request,reply,['owner']))return false;
  if(!isLoopbackPeer(request)){reply.code(403).send({code:'not_loopback'});return false;}
  return true;
 };
 const sets = '/api/store/avatar-sets';
 const setAccess = {config:{access:'owner' as const}};
 const setRoute = <Params extends Record<string,string>>(handler: (params: Params, ownerId: string, input: unknown) => unknown | Promise<unknown>) =>
  async (request: import('fastify').FastifyRequest<{Params: Params}>, reply: import('fastify').FastifyReply) => {
   if(!guard(request,reply)) return;
   reply.header('Cache-Control','no-store');
   if(Object.keys(request.query as object).length) return reply.code(400).send({code:'not_found'});
   try { return await handler(request.params as Params,request.authUser!.id,request.body); }
   catch(error) {
    return reply.code(error instanceof AvatarSetError ? error.status : 503)
      .send({code:error instanceof AvatarSetError ? error.code : 'store_unavailable'});
   }
  };
 app.get(sets,setAccess,setRoute(() => listAvatarSets()));
 app.get(`${sets}/:set`,setAccess,setRoute(({set}:{set:string}) => readAvatarSet(set)));
 app.get(`${sets}/:set/pictures/:picture`,setAccess,setRoute(({set,picture}:{set:string;picture:string}) => readAvatarSetPicture(set,picture)));
 app.get(`${sets}/:set/options/:option/preview`,setAccess,setRoute(({set,option}:{set:string;option:string}) => previewAvatarSet(set,option)));
 app.post(`${sets}/:set/options/:option/install`,{...setAccess,bodyLimit:1024},setRoute(
  ({set,option}:{set:string;option:string},ownerId,input) => {
   if(!body(input,['agentId'])) throw new AvatarSetError(400,'not_allowed');
   return startAvatarSetInstall(ownerId,set,option,(input as {agentId?:unknown}).agentId);
  }));
 app.get(`${sets}/jobs/:job`,setAccess,setRoute(({job}:{job:string},ownerId) => avatarSetJob(ownerId,job)));
 app.post(`${sets}/jobs/:job`,{...setAccess,bodyLimit:1024},setRoute(
  ({job}:{job:string},ownerId,input) => {
   if(!body(input,['action']) || (input as {action?:unknown}).action !== 'cancel') throw new AvatarSetError(400,'not_allowed');
   return avatarSetJob(ownerId,job,true);
  }));
 app.get('/api/store/apps/:id/status',{config:{access:'owner'}},async(request,reply)=>{
  if(!guard(request,reply))return;
  const {id}=request.params as {id:string};if(!storeHostApp(id)||Object.keys(request.query as object).length)return reply.code(400).send({code:'invalid_app_status'});
  reply.header('Cache-Control','no-store');return storeHostStatus(id);
 });
 app.post('/api/store/apps/:id/activation',{config:{access:'owner'},bodyLimit:1024},async(request,reply)=>{
  if(!guard(request,reply))return;
  const {id}=request.params as {id:string},value=request.body as {enabled?:unknown}|null;
  if(!storeHostApp(id)||Object.keys(request.query as object).length||!value||Object.keys(value).length!==1||!Object.hasOwn(value,'enabled')||typeof value.enabled!=='boolean')return reply.code(400).send({code:'invalid_app_activation'});
  const state=await storeHostStatus(id);if(!state.installed||value.enabled&&!state.ready)return reply.code(409).send({code:'app_not_ready'});
  await q.run("INSERT INTO extension_configs(extension_id,enabled,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(extension_id) DO UPDATE SET enabled=excluded.enabled,updated_at=CURRENT_TIMESTAMP",id,value.enabled?1:0);
  if(!value.enabled){if(id==='call-center')await (await import('../../services/call-center-runtime.js')).stopCallCenterRuntime();retireStoreHostApp(id);if(id==='call-center')(await import('../../services/call-center-runtime.js')).retireCallCenterRuntime();}
  return {ok:true,enabled:value.enabled,restart:restart()?'auto':'manual'};
 });
 app.post('/api/store/apps/content-planner/rewrite',{config:{access:'owner'},bodyLimit:120_000},async(request,reply)=>{
  if(!guard(request,reply))return;reply.header('Cache-Control','no-store');
  if(!(await storeHostStatus('content-planner')).enabled)return reply.code(409).send({code:'app_not_ready'});
  try{return {jobId:await startRewrite(request.authUser!.id,request.body)};}
  catch(e){if(e instanceof AskAgentError)return reply.code(e.status).send({code:e.code,error:e.message});throw e;}
 });
 app.get('/api/store/apps/content-planner/rewrite/:job',{config:{access:'owner'}},async(request,reply)=>{
  if(!guard(request,reply))return;reply.header('Cache-Control','no-store');
  return rewriteJob(request.authUser!.id,(request.params as {job:string}).job)??reply.code(404).send({code:'not_found',error:getTranslator('en')('server.notFound')});
 });
 app.get('/api/store',{config:{access:'owner'}},async(request,reply)=>{
  if(!guard(request,reply))return;
  if(Object.keys(request.query as object).length)return reply.code(400).send({code:'invalid_input'});
  reply.header('Cache-Control','no-store');
  try{return await readStore(request.authUser!.id,localCatalogue({home:options.home}));}
  catch{return reply.code(503).send({code:'store_unavailable'});}
 });
 // STORE-LOOK-01: an item's picture by its checksum (only ones the reviewed index lists), as base64 for the window.
 app.get('/api/store/media/:sha',{config:{access:'owner'}},async(request,reply)=>{
  if(!guard(request,reply))return;
  const {sha}=request.params as {sha:string};
  if(!HASH.test(sha)||Object.keys(request.query as object).length)return reply.code(400).send({code:'invalid_input'});
  reply.header('Cache-Control','no-store');
  const media=await storeMedia(sha);
  return media??reply.code(404).send({code:'not_found'});
 });
 app.post('/api/store/install',{config:{access:'owner'}},async(request,reply)=>{
  if(!guard(request,reply))return;
  const b=request.body as {id?:unknown;hash?:unknown};
  if(!body(b,['id','hash'])||typeof b.id!=='string'||!ID.test(b.id)||typeof b.hash!=='string'||!HASH.test(b.hash))return reply.code(400).send({code:'invalid_input'});
  if(b.id.startsWith('registry:')&&!extensionsAvailable())return reply.code(409).send({code:'not_installable',message:'Adding apps from the registry works only with the local database.'});
  const r=await installFromStore(request.authUser!.id,b.id,b.hash,{restart});
  return r.ok?r:reply.code(r.code==='not_found'?404:409).send({code:r.code,message:r.message});
 });
 app.post('/api/store/uninstall',{config:{access:'owner'}},async(request,reply)=>{
  if(!guard(request,reply))return;
  const b=request.body as {id?:unknown;confirm?:unknown};
  if(!body(b,['id','confirm'])||typeof b.id!=='string'||!ID.test(b.id)||(b.confirm!==undefined&&b.confirm!==true))return reply.code(400).send({code:'invalid_input'});
  const r=await uninstallFromStore(request.authUser!.id,b.id,{confirm:b.confirm===true,restart});
  return r.ok?r:reply.code(409).send({code:r.code,message:r.message,...(r.data?{data:r.data}:{})});
 });
 // SETUPS-01 (boards SU2–SU5): a Setup's page, adding it (a job the window follows) and removing it.
 const SETUP=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
 app.get('/api/store/setups/:id',{config:{access:'owner'}},async(request,reply)=>{
  if(!guard(request,reply))return;
  const {id}=request.params as {id:string};
  if(!SETUP.test(id)||id.length>64||Object.keys(request.query as object).length)return reply.code(400).send({code:'invalid_input'});
  reply.header('Cache-Control','no-store');
  const s=await setupStatus(request.authUser!.id,id);
  return s??reply.code(404).send({code:'not_found'});
 });
 app.post('/api/store/setups/:id/add',{config:{access:'owner'},bodyLimit:4096},async(request,reply)=>{
  if(!guard(request,reply))return;
  const {id}=request.params as {id:string},input=parseSetupAdd(request.body);
  if(!SETUP.test(id)||id.length>64||!input||Object.keys(request.query as object).length)return reply.code(400).send({code:'invalid_input'});
  if(!extensionsAvailable())return reply.code(409).send({code:'not_installable',message:'Adding Setups works only with the local database.'});
  const r=await startSetupAdd(request.authUser!.id,id,input,{restart});
  return r.ok?r:reply.code(r.code==='not_found'?404:409).send({code:r.code,message:r.message});
 });
 app.get('/api/store/setups/jobs/:job',{config:{access:'owner'}},async(request,reply)=>{
  if(!guard(request,reply))return;
  const {job}=request.params as {job:string};
  const j=JOB.test(job)?setupJob(job):null;
  if(!j||j.owner!==request.authUser!.id)return reply.code(404).send({code:'not_found'});
  reply.header('Cache-Control','no-store');
  return {setup:j.setup,step:j.step,done:j.done,...(j.done?{ok:j.ok===true,message:j.message??'',restart:j.restart??null}:{})};
 });
 app.post('/api/store/setups/:id/remove',{config:{access:'owner'},bodyLimit:1024},async(request,reply)=>{
  if(!guard(request,reply))return;
  const {id}=request.params as {id:string},b=request.body as {confirm?:unknown}|null;
  if(!SETUP.test(id)||id.length>64||!body(b,['confirm'])||b!.confirm!==true)return reply.code(400).send({code:'invalid_input'});
  const r=await removeSetup(request.authUser!.id,id,{confirm:true});
  return r.ok?r:reply.code(r.code==='not_found'?404:409).send({code:r.code,message:r.message});
 });
 // SA6: add a private app from a folder in the owner's home folder (checked like a Store app, never listed).
 app.post('/api/store/private',{config:{access:'owner'}},async(request,reply)=>{
  if(!guard(request,reply))return;
  const b=request.body as {folder?:unknown};
  if(!body(b,['folder'])||typeof b.folder!=='string'||!b.folder.trim()||b.folder.length>1024||b.folder.includes('\0'))return reply.code(400).send({code:'invalid_input'});
  if(!extensionsAvailable())return reply.code(409).send({code:'not_installable',message:'Adding apps works only with the local database.'});
  const r=await addPrivateApp(b.folder.trim(),{home:options.home,restart});
  return r.ok?{ok:true,state:'installed',id:r.id,name:r.name,restart:r.restart}:reply.code(r.code==='invalid_folder'?400:409).send({code:r.code==='invalid_folder'?'invalid_folder':'refused',message:r.message});
 });
 // CODE-STORE-01: where the Code app stands on this computer (footer and My apps say "Install Code" when it is missing).
 app.get('/api/apps/code',{config:{access:'owner'}},async(request,reply)=>{
  if(!guard(request,reply))return;
  if(Object.keys(request.query as object).length)return reply.code(400).send({code:'invalid_input'});
  reply.header('Cache-Control','no-store');
  return codeRuntimeStatus();
 });
 app.get('/api/apps/genvr',{config:{access:'owner'}},async(request,reply)=>{
  if(!guard(request,reply))return;
  if(Object.keys(request.query as object).length)return reply.code(400).send({code:'invalid_input'});
  reply.header('Cache-Control','no-store');
  return genvrRuntimeStatus();
 });
 // GenVR is large: its download can be cancelled while the file still comes.
 app.delete('/api/store/install/:job',{config:{access:'owner'}},async(request,reply)=>{
  if(!guard(request,reply))return;
  const {job}=request.params as {job:string};
  return JOB.test(job)&&cancelGenvrInstall(job)?{ok:true}:reply.code(409).send({code:'refused'});
 });
 // APPS-06: how adding an app from the Girru Store goes (the window asks while it waits).
 app.get('/api/store/install/:job',{config:{access:'owner'}},async(request,reply)=>{
  if(!guard(request,reply))return;
  const {job}=request.params as {job:string};
  const j=JOB.test(job)?addJob(job):null;
  if(!j)return reply.code(404).send({code:'not_found'});
  reply.header('Cache-Control','no-store');
  return {step:j.step,done:j.done,...(j.total?{received:j.received??0,total:j.total}:{}),...(j.done?{ok:j.ok===true,message:j.message??'',restart:j.restart??'manual'}:{})};
 });
}
