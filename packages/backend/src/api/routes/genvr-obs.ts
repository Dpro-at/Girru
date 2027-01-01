import type {FastifyInstance} from 'fastify';
import {authorizeActiveRole} from '../../auth/route-guards.js';
import {hasSealedExtra,isUnlocked,readSealedExtra,vaultExists,writeSealedExtra} from '../../vault/store.js';
import {q} from '../../repositories/sql-steps.js';
import {Obs} from '../../services/live/obs.js';
import {makePages} from '../../services/live/program.js';
import {command,LiveControl} from '../../services/live/control.js';
import {obsReader} from '../../services/live/chat.js';
import {record} from '../../services/live/validation.js';
import type {SceneBook} from '../../services/live/scene-plan.js';
const codes=new Set(['stream_not_started','stream_unsure','sound_not_covered','choose_scene','output_active','look_not_loading','obs_renew_failed','obs_create_failed','obs_browser_failed','obs_cleanup_failed','obs_place_failed','rollback_incomplete','canvas_size','source_missing','runtime_missing','runtime_invalid','version_changed','vault_locked','busy','confirm_again','apply_first','offline']);
function localControl(owner:string){
 const table=()=>q.run('CREATE TABLE IF NOT EXISTS genvr_obs_book(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,book TEXT NOT NULL)');
 return new LiveControl({
  peer:new Obs(),pages:makePages,
  read(){
   try{
    const value=JSON.parse(readSealedExtra('obs')||'null');
    return value?.owner===owner&&typeof value.password==='string'?value.password:'';
   }catch{throw Error('vault_locked')}
  },
  save(password){
   try{writeSealedExtra('obs',JSON.stringify({owner,password}))}catch{throw Error('vault_locked')}
  },
  vault:()=>({state:!vaultExists()?'none':isUnlocked()?'open':'locked',kept:hasSealedExtra('obs')}),
  async book(){
   await table();
   const row=await q.one<{book:string}>('SELECT book FROM genvr_obs_book WHERE user_id=?',owner);
   return row?JSON.parse(row.book) as SceneBook:[];
  },
  async keep(book){
   await table();
   await q.run('INSERT INTO genvr_obs_book(user_id,book) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET book=excluded.book',owner,JSON.stringify(book));
  },
  async latest(id){
   return (await q.one<{revision:number}>('SELECT revision FROM genvr_live WHERE user_id=? AND id=? AND removed IS NULL',owner,id))?.revision??0;
  },
  async work(id,revision){
   const row=await q.one<{name:string;kit:string;design:string}>('SELECT name,kit,design FROM genvr_live WHERE user_id=? AND id=? AND revision=? AND removed IS NULL',owner,id,revision);
   if(!row)throw Error('version_changed');
   const work=record.parse({id,...row,design:JSON.parse(row.design)});
   if(work.design.template)throw Error('version_changed');
   return work;
  }
 });
}
export async function registerObs(app:FastifyInstance,create=localControl){
 const sessions=new Map<string,LiveControl>();
 obsReader(owner=>sessions.get(owner)?.now()??null);
 app.addHook('onClose',async()=>{for(const session of sessions.values())session.close()});
 app.post('/api/genvr/obs',{config:{access:'owner'},bodyLimit:2048,logLevel:'silent'},async(req,reply)=>{
  reply.header('Cache-Control','no-store');
  const owner=authorizeActiveRole(req,reply,['owner']);
  if(!owner)return;
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.raw.socket.remoteAddress||'')||req.headers['x-forwarded-for']||req.headers.forwarded||req.headers['sec-fetch-site']==='cross-site')return reply.code(403).send({code:'local_only'});
  const input=command.safeParse(req.body);
  if(!input.success)return reply.code(400).send({code:'invalid_input'});
  try{
   let session=sessions.get(owner);
   if(!session){session=create(owner);sessions.set(owner,session)}
   return await session.run(input.data);
  }catch(error){
   const reason=error instanceof Error?error.message:'';
   return reply.code(409).send({code:codes.has(reason)?reason:'obs_unavailable'});
  }
 });
}
