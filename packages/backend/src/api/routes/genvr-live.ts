import {randomUUID} from 'node:crypto';
import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {actorOf} from '../../auth/auth-gate.js';
import {requireAccount,ScopeError} from '../../repositories/scope.js';
import {q,sql,one,run,type Step} from '../../repositories/sql-steps.js';
import {record} from '../../services/live/validation.js';
import {looks} from '../../services/live/looks.js';

const path='/api/genvr/live',limit=16*1024*1024;
const revision=z.number().int().nonnegative();
const update=z.strictObject({revision,record});
const manage=z.strictObject({revision,action:z.enum(['rename','duplicate','remove','restore']),name:z.string().trim().min(1).max(80).optional()});
type Row={id:string;name:string;kit:string;design:string;revision:number;renamed:number;removed:number|null};
function missing():never{throw new ScopeError(404,'Not found')}
function error(reply:any,e:unknown){
 const status=e instanceof ScopeError?e.status:e instanceof z.ZodError?400:e instanceof Error&&e.message==='conflict'?409:e instanceof Error&&['limit','capacity'].includes(e.message)?413:500;
 return reply.code(status).send({code:status===413?(e instanceof Error&&e.message==='capacity'?'live_capacity':'live_size'):'live_'+status});
}
export async function registerLive(app:FastifyInstance){
 if(q.dialect!=='sqlite')return;
 await q.run('CREATE TABLE IF NOT EXISTS genvr_live (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,id TEXT PRIMARY KEY,name TEXT NOT NULL,kit TEXT NOT NULL,design TEXT NOT NULL,revision INTEGER NOT NULL,renamed INTEGER NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,removed INTEGER)');
 await q.run('CREATE INDEX IF NOT EXISTS genvr_live_owner ON genvr_live(user_id,removed,updated)');
 function owner(request:any){
  const actor=requireAccount(actorOf(request));if(actor.kind!=='user'||!actor.userId)throw new ScopeError(403,'Forbidden');return actor.userId
 }
 app.get(path,async(req,reply)=>{try{
 const rows=await q.all<Row>('SELECT id,name,kit,revision,updated,created,json_extract(design,\'$.mode\') AS mode,json_extract(design,\'$.template\') AS template,json_extract(design,\'$.platforms\') AS platforms FROM genvr_live WHERE user_id=? AND removed IS NULL ORDER BY updated DESC',owner(req));
 return {items:rows.map((r:any)=>({...r,template:!!r.template,platforms:Object.keys(JSON.parse(r.platforms||'{}'))}))}
 }catch(e){return error(reply,e)}});
 app.get<{Params:{id:string}}>(path+'/:id',async(req,reply)=>{try{
 const row=await q.one<Row>('SELECT id,name,kit,revision,renamed,design FROM genvr_live WHERE user_id=? AND id=? AND removed IS NULL',owner(req),req.params.id);
 if(!row)missing();return {...row,design:JSON.parse(row.design)}
 }catch(e){return error(reply,e)}});
 app.route<{Params:{id:string}}>({method:['PUT','POST'],url:path+'/:id',bodyLimit:limit+1024,errorHandler:(err,req,reply)=>{if((err as Error & {statusCode?:number}).statusCode===413)return reply.code(413).send({code:'live_size'});return reply.send(err)},handler:async(req,reply)=>{try{
 const uid=owner(req),id=z.string().uuid().parse(req.params.id),now=Date.now();
 const input=req.method==='PUT'?update.parse(req.body):manage.parse(req.body);
 if('action'in input&&input.action==='rename'&&!input.name)return reply.code(400).send({code:'live_400'});
 if('record'in input&&(input.record.id!==id||!looks.includes(input.record.kit)))return reply.code(400).send({code:'live_400'});
 return await sql().tx(function*():Step<{id:string;revision:number;name:string}>{
 const old=yield*one<Row>('SELECT * FROM genvr_live WHERE user_id=? AND id=?',uid,id);
 const action='action'in input?input.action:'write';
 if(!old&&(input.revision!==0||action!=='write'||(yield*one('SELECT id FROM genvr_live WHERE id=?',id))))missing();
 if(old&&Boolean(old.removed)!==(action==='restore'))missing();
 if((old?.revision??0)!==input.revision)throw Error('conflict');
 const kit='record'in input?input.record.kit:old!.kit;

 const d='record'in input?input.record.design:JSON.parse(old!.design);
 const design=JSON.stringify(d);
 let name=old?.name||('record'in input?input.record.name:'');
 if(action==='rename'){if(!('name'in input&&input.name))throw Error('conflict');name=input.name}
 if(action==='duplicate')name=name.slice(0,75)+' copy';
 if(!d.template&&!old?.renamed&&action==='write')name=d.texts[d.lang].title?.trim()||name;
 if(Buffer.byteLength(JSON.stringify({id,kit,name,design:d}))>limit)throw Error('limit');
 if(!old||action==='duplicate'||action==='restore'){
 const count=yield*one<{n:number}>('SELECT COUNT(*) AS n FROM genvr_live WHERE user_id=? AND removed IS NULL',uid);
 if((count?.n||0)>=200)throw Error('capacity');
 }
 if(!old||action==='duplicate'){
 const key=old?randomUUID():id;
 yield*run('INSERT INTO genvr_live(user_id,id,name,kit,design,revision,renamed,created,updated) VALUES(?,?,?,?,?,1,?,?,?)',uid,key,name,kit,design,old?1:0,now,now);
 return {id:key,name,revision:1}
 }
 yield*run('UPDATE genvr_live SET name=?,kit=?,design=?,revision=revision+1,renamed=?,updated=?,removed=? WHERE id=? AND user_id=?',name,kit,design,action==='rename'?1:old.renamed,now,action==='remove'?now:null,id,uid);
 return {id,name,revision:old.revision+1}
 });
 }catch(e){return error(reply,e)}}});
}
