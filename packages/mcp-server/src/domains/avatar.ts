import {open,readdir} from 'node:fs/promises';
import {constants} from 'node:fs';
import {basename,isAbsolute,join} from 'node:path';
import {BackendError,type BackendClient} from '../backend.js';

/**
 * AVATAR-01: everything on Settings › Voice and avatar › Avatars, for the owner's own agents.
 * Requests go to the local backend's owner-only avatar routes, which check every file again by its bytes.
 */
const PICTURE_BYTES=2_500_000,LAYER_BYTES=2_500_000,LAYERS=24,LAYER_SET_BYTES=15_000_000,MODEL_BYTES=20_000_000;
const VERSION=/^\d{13}-[a-f0-9]{8}$/;
const AGENT=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

const READS:Record<string,string[]>={list:[],status:['agentId']};
const CHANGES:Record<string,string[]>={
 use_version:['agentId','version'],remove:['agentId'],forget_version:['agentId','version'],bring_back:['agentId','version'],
 import_file:['agentId','path','label'],
};
const OPTIONAL:Record<string,string[]>={import_file:['label']};

export const workspaceAvatarDefinition={
 name:'workspace_avatar',title:'Agent avatars',
 description:'Owner-session only. Everything on Settings › Voice and avatar › Avatars: list (the owner’s agents and the avatar each one uses), status (one agent: the avatar in use, every kept version, forgotten versions). On the owner’s explicit instruction (confirmed: true) change it: import_file (path: an absolute path on this computer — a PNG, JPEG or WebP picture up to 2.5 MB, a GLB or VRM 3D model up to 20 MB, or a folder of transparent PNG/WebP layers named by the layer kit such as face.png, eyes_open.png, mouth_open.png; the new avatar is put in use and the previous one stays as a version), use_version (put a kept version back in use — this is also how to undo), remove (the agent shows its letter again; every version is kept), forget_version (hides a version; bring_back returns it within 30 days). Every change answers with the version that was in use before, so it can be undone.',
 inputSchema:{type:'object',additionalProperties:false,required:['operation'],properties:{
  operation:{type:'string',enum:[...Object.keys(READS),...Object.keys(CHANGES)]},
  agentId:{type:'string',maxLength:128},version:{type:'string',pattern:VERSION.source},
  path:{type:'string',maxLength:4096,description:'Absolute path of a picture, a GLB/VRM model or a folder of layer pictures on this computer.'},
  label:{type:'string',maxLength:80},confirmed:{type:'boolean'},
 }},
};

const bad=(why:string)=>new BackendError(why,400);
type Any=Record<string,any>;

// One handle per file: checked and read without being reopened, links never followed.
async function readFileSafe(file:string,max:number):Promise<Buffer>{
 const handle=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)).catch(()=>null);
 if(!handle)throw new BackendError('File not found',404);
 try{
  const info=await handle.stat();
  if(!info.isFile())throw new BackendError('File not found',404);
  if(info.size>max)throw new BackendError(`${basename(file)} is too large`,413);
  const buf=Buffer.alloc(info.size);let read=0;
  while(read<info.size){const {bytesRead}=await handle.read(buf,read,info.size-read,read);if(!bytesRead)break;read+=bytesRead;}
  if(read!==info.size)throw bad('The file changed while it was read');
  return buf;
 }finally{await handle.close();}
}
const isPicture=(b:Buffer)=>b.length>=12&&(b.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))||(b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)||(b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'));
const isModel=(b:Buffer)=>b.length>=12&&b.toString('latin1',0,4)==='glTF';

async function importBody(path:string,label:unknown):Promise<Any>{
 if(!isAbsolute(path))throw bad('path must be an absolute path');
 const extra=label===undefined?{}:{label:String(label).trim().slice(0,80)};
 // A folder (not a link to one) is a layer set.
 const dir=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_DIRECTORY??0)).catch(()=>null);
 if(dir){
  let isDir=false;try{isDir=(await dir.stat()).isDirectory();}finally{await dir.close();}
  if(isDir){
   const names=(await readdir(path,{withFileTypes:true})).filter(e=>e.isFile()&&/\.(png|webp)$/i.test(e.name)).map(e=>e.name).sort();
   if(!names.length)throw bad('The folder has no PNG or WebP layer pictures');
   if(names.length>LAYERS)throw bad(`A layer set has at most ${LAYERS} pictures`);
   let total=0;const layers=[];
   for(const name of names){const b=await readFileSafe(join(path,name),LAYER_BYTES);total+=b.length;if(total>LAYER_SET_BYTES)throw new BackendError('The layer set is too large (15 MB at most)',413);layers.push({name,data:b.toString('base64')});}
   return {action:'add',kind:'layers',label:String(extra.label??basename(path)).slice(0,80),layers};
  }
 }
 const b=await readFileSafe(path,MODEL_BYTES);
 const name=basename(path).slice(0,120);
 if(isModel(b))return {action:'add',kind:'model',name,...extra,data:b.toString('base64')};
 if(isPicture(b)){if(b.length>PICTURE_BYTES)throw new BackendError('A picture can be 2.5 MB at most',413);return {action:'add',kind:'picture',name,...extra,data:b.toString('base64')};}
 throw new BackendError('Only PNG, JPEG and WebP pictures, GLB or VRM models, or a folder of layer pictures can be used',415);
}

const summary=(v:Any|null|undefined)=>v?{id:v.id,kind:v.kind,label:v.label,createdAt:v.createdAt,format:v.format,...(v.parts?{parts:v.parts}:{}),...(v.missing?.length?{missing:v.missing}:{})}:null;
const statusOut=(s:Any)=>({current:summary(s.current),versions:((s.versions??[]) as Any[]).map(summary),forgotten:((s.forgotten??[]) as Any[]).map(f=>({id:f.id,kind:f.kind,label:f.label,forgottenAt:f.forgottenAt}))});

export async function workspaceAvatarTool(args:Record<string,unknown>,backend:BackendClient){
 const op=String(args.operation??'');
 const keys=READS[op]??CHANGES[op];
 if(!keys)throw bad('Unknown avatar operation');
 const allowed=new Set(['operation',...keys,...(CHANGES[op]?['confirmed']:[])]);
 for(const k of Object.keys(args))if(!allowed.has(k))throw bad(`${k} is not used by ${op}`);
 for(const k of keys)if(args[k]===undefined&&!(OPTIONAL[op]??[]).includes(k))throw bad(`${k} is required for ${op}`);
 if(args.agentId!==undefined&&(typeof args.agentId!=='string'||!AGENT.test(args.agentId)))throw bad('Unknown agent');
 if(args.version!==undefined&&(typeof args.version!=='string'||!VERSION.test(args.version)))throw bad('Unknown version');
 if(args.label!==undefined&&(typeof args.label!=='string'||args.label.length>80))throw bad('label is text of at most 80 characters');
 if(CHANGES[op]&&args.confirmed!==true)throw new BackendError('Changing an avatar needs the owner’s explicit instruction (confirmed: true)',400);
 const me=await backend.request('GET','/api/auth/me') as any;
 if(me?.user?.role!=='owner'||me.user.status!=='active')throw new BackendError('Active owner required',403);
 const path=`/api/agents/${encodeURIComponent(String(args.agentId??''))}/avatar`;
 const post=(body:Any)=>backend.request('POST',path,body) as Promise<Any>;

 if(op==='list'){
  const r=await backend.request('GET','/api/agents') as Any;
  const agents=((Array.isArray(r)?r:r?.agents??[]) as Any[]).filter(a=>a&&typeof a.id==='string'&&AGENT.test(a.id)&&!a.subAgentOf&&a.id!=='small-local-agent').slice(0,200);
  const out=[];
  for(const a of agents){
   const s=await backend.request('GET',`/api/agents/${encodeURIComponent(a.id)}/avatar`).catch(()=>null) as Any|null;
   out.push({agentId:a.id,name:a.name??a.id,avatar:s?summary(s.current):null,versions:s?.versions?.length??0});
  }
  return {message:'Your agents and the avatar each one uses (null = the agent shows its letter).',data:{agents:out}};
 }
 if(op==='status')return {message:'The avatar in use, every kept version (newest first) and forgotten versions.',data:statusOut(await backend.request('GET',path) as Any)};

 switch(op){
 case 'import_file':{
  const r=await post(await importBody(String(args.path),args.label));
  const missing=r.version?.missing?.length?` These layers are still missing for the face to move: ${r.version.missing.join(', ')}.`:'';
  return {message:`Added and in use.${missing} use_version with previous undoes it.`,data:{version:summary(r.version),previous:r.previous??null,status:statusOut(r.status??{})}};}
 case 'use_version':{const r=await post({action:'use',version:args.version});return {message:'This version is in use now.',data:{previous:r.previous??null,status:statusOut(r.status??{})}};}
 case 'remove':{const r=await post({action:'remove'});return {message:'The agent shows its letter now; every version is kept (use_version brings one back).',data:{previous:r.previous??null,status:statusOut(r.status??{})}};}
 case 'forget_version':{const r=await post({action:'forget',version:args.version});return {message:'Forgotten. bring_back returns it within 30 days.',data:{wasInUse:!!r.wasInUse,status:statusOut(r.status??{})}};}
 case 'bring_back':{const r=await post({action:'bring_back',version:args.version});return {message:'Back in the versions (not put in use).',data:{status:statusOut(r.status??{})}};}
 }
 throw bad('Unknown avatar operation');
}
