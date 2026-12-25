import {open,readdir} from 'node:fs/promises';
import {constants} from 'node:fs';
import {basename,isAbsolute,join} from 'node:path';
import {BackendError,type BackendClient} from '../backend.js';

/**
 * AVATAR-01: everything on Settings › Avatar, for the owner's own agents.
 * Requests go to the local backend's owner-only avatar routes, which check every file again by its bytes.
 */
const PICTURE_BYTES=2_500_000,LAYER_BYTES=2_500_000,LAYERS=128,LAYER_SET_BYTES=24*1024*1024,MODEL_BYTES=250*1024*1024;
const VERSION=/^\d{13}-[a-f0-9]{8}$/;
const AGENT=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

const READS:Record<string,string[]>={list:[],list_sets:[],read_set:['set'],set_job:['job'],status:['agentId'],gallery:['side','gender','style','framing'],show_expression:['agentId','expression','seconds'],show_gesture:['agentId','gesture','seconds'],show_motion:['agentId','motion','seconds']};
const GESTURES=['rest','think','point','wave','explain','clap','ok'];
/** Not a change of anything kept: shows a feeling on the face for a few seconds (AV11). */
const EXPRESSIONS=['smile','happy','laugh','thinking','surprised','shy','sad','worried','angry','wink','normal'];
/** AVATAR-2D-MOTION-01: a move of a 2D motion avatar's own list, or auto. */
const MOTION=/^(?=.{1,40}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LIBRARY_ID=/^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CHANGES:Record<string,string[]>={
 install_set_option:['set','option','agentId'],cancel_set_job:['job'],
 use_version:['agentId','version'],remove:['agentId'],forget_version:['agentId','version'],bring_back:['agentId','version'],
 import_file:['agentId','path','label'],add_to_library:['path','label'],use_avatar:['agentId','avatar'],set_view:['agentId','view'],set_voice:['agentId','voice','language'],start_avatar_design:['agentId'],
 // AV19: the owner's own library avatars (Yours, ids own-…): rename, forget (kept, not deleted) and restore (the Undo).
 rename_library_avatar:['avatar','label'],forget_library_avatar:['avatar'],restore_library_avatar:['avatar'],
 // AV20 "Pick at random": from the gallery's usable avatars, by side, gallery group or an avatar set already got.
 use_random:['agentId','side','group','set','version'],use_random_for_all:['side','group','set'],
};
const VIEWS=['head','half','full'];
// AV17 (board AV17, D6): the one library has a 2D and a 3D side and the same filters as the gallery's Filter menu.
const SIDES=['2d','3d'],GENDERS=['girl','boy','none'],STYLES=['painted-3d','anime','flat-2d','realistic','pixel'],FRAMINGS=['full-body','half-body','head'];
const VOICE=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
/** AV7 (D1): the language an agent speaks in; empty = automatic (follows the voice and the words). */
const VOICE_LANGUAGE=/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
const GROUPS=['yours','ready-made','pixel-3d','smooth-3d'];
const OPTIONAL:Record<string,string[]>={install_set_option:['agentId'],use_random:['side','group','set','version'],use_random_for_all:['side','group','set'],gallery:['side','gender','style','framing'],add_to_library:['label'],import_file:['label'],show_expression:['seconds'],show_gesture:['seconds'],show_motion:['seconds'],set_voice:['language']};

/** The pick choice sent to the backend (AV20). */
const pickArgs=(a:Any)=>({...(a.side!==undefined?{side:a.side}:{}),...(a.group!==undefined?{group:a.group}:{}),...(a.set!==undefined?{set:a.set}:{})});

export const workspaceAvatarDefinition={
 name:'workspace_avatar',title:'Agent avatars',
 description:'Avatar Sets: list_sets, read_set (set), set_job (job); with confirmed: true install_set_option (set, option, optional agentId) or cancel_set_job (job). Owner-session only. Everything on Settings › Avatar: list (the owner’s agents and the avatar each one uses), status (one agent: the avatar in use, every kept version, forgotten versions; talk says how the face talks: take = frames of its own talking video, painted = mouth layers), gallery (the one avatar library, 2D and 3D: ours on this computer, the owner’s own (own=true, group Yours), GenVR bodies (body=robot, anime-boy…, drawn by GenVR) and those in the Girru Store (fromStore=true, downloaded and checked when used; motion names the 2D motion engine of a moving avatar — shapes, stick-figures, ascii-souls, painted — and collection the card it is in: shapes, stick-figures or ascii-souls, each also usable as set for use_random); id, name, side 2d/3d, type 2d-layers/2d-picture/3d, gender, framing, style, expressions; usable=true can be used now; optional filters like the gallery’s Filter menu: side 2d or 3d, gender girl/boy/none, style painted-3d/anime/flat-2d/realistic/pixel, framing head/half-body/full-body), show_expression (agentId, expression: smile, happy, laugh, thinking, surprised, shy, sad, worried, angry, wink or normal; seconds 1–60, default 6 — shows that feeling on the agent’s face while it talks; nothing is saved, no confirmation needed), show_gesture (agentId, gesture: think (hand to chin), point, wave, explain (open palm), clap, ok (the OK hand sign) or rest; seconds 1–60, default 6 — moves the avatar’s hands while it talks, when its layer kit has that pose; a face that talks from its take plays the pose at the next pause in its voice; nothing is saved, no confirmation needed), show_motion (agentId, motion: a move of a 2D motion avatar’s own list — Shapes, Stick Figures and the painted Rin and Maple move by themselves from what the agent does; this plays one move, e.g. dance, rain-walk, guitar, wave, for seconds 1–60, default 8; auto goes back to automatic; ASCII Souls have one animation each and answer with the voice only; nothing is saved, no confirmation needed). On the owner’s explicit instruction (confirmed: true) change it: use_avatar (avatar: a gallery id, 2D or 3D; it becomes a new version in use, the previous one stays for undo; a GenVR body is drawn by GenVR), add_to_library (path: like import_file; the picture, layer folder or GLB/VRM model goes into the library under Yours without changing any agent — then use_avatar with the returned id; the same as Upload… in the gallery), set_voice (voice: a voice id from the owner’s voice library, or an empty string for the Main Agent’s voice — the voice this agent speaks with, saved for it; optional language: ar, en… or empty for automatic; the answer has previousVoice and previousLanguage for undo), On the owner’s explicit instruction (confirmed: true) change it: import_file (path: an absolute path on this computer — a PNG, JPEG or WebP picture up to 2.5 MB, a GLB or VRM 3D model up to 250 MB, or a folder of transparent PNG/WebP layers named by the layer kit such as face.png, eyes_open.png, mouth_open.png, and for a full-body kit legs.png, arm_left.png, arm_right.png, smile_mouth.png (an expression’s mouth at rest); a talking take adds talk_rest, talk_mouths, talk_eyes and talk.json made by the Avatar Designer skill; the new avatar is put in use and the previous one stays as a version), use_version (put a kept version back in use — this is also how to undo), remove (the agent shows its letter again; every version is kept), forget_version (hides a version; bring_back returns it within 30 days), set_view (view: head, half or full — how much of the avatar shows for this agent in the app; full only shows the whole body when the avatar has a full-body view, otherwise the app shows the nearest view it has), start_avatar_design (the same as “Make your own…” in the avatar gallery: opens a new normal chat “Avatar for <agent>” in the app, where that agent with the Avatar designer skill and Codex asks the owner for one full-body photo, draws the avatar and puts it in use with Undo; it only opens the chat — you never send a photo yourself: the owner sending the photo in that chat is the OK). Every change answers with the version that was in use before, so it can be undone. Your own library avatars (gallery own: true, ids own-…; GenVR characters are among them, fromGenvr: true; 3D ones say moves: true when they walk in worlds, false when they stand still; format: GenVR is a character saved in GenVR’s avatar editor — GenVR draws it in its worlds, it is not usable for an agent here yet, and saving it again in GenVR (avatar_studio save) makes a new version of the same item): rename_library_avatar (avatar, label), forget_library_avatar (avatar; kept on this computer, not deleted) and restore_library_avatar (avatar) to undo, each with confirmed: true. Pick at random (the same as “Pick at random” in Settings › Avatar; use it when the owner asks for any avatar, a random 3D one or one from a group or set — not for an agent that already has one unless asked), with confirmed: true: use_random (agentId; optional side 2d, 3d or any (default any), group yours/ready-made/pixel-3d/smooth-3d or set (an avatar set id already got from the Store; group or set, not both), version (the version a previous try made: it is forgotten, so “try again” leaves no pile of versions); picks only usable gallery avatars, never the one in use when another is left; answers the picked avatar, the new version and previous for undo with use_version, or remove when previous is null — keep the previous from the first try), use_random_for_all (the same choice for every agent that has no avatar yet, a different avatar each where possible; the answer lists each agent so remove undoes them).',
 inputSchema:{type:'object',additionalProperties:false,required:['operation'],properties:{
  operation:{type:'string',enum:[...Object.keys(READS),...Object.keys(CHANGES)]},
  option:{type:'string',pattern:LIBRARY_ID.source},
  job:{type:'string',pattern:'^[a-f0-9-]{36}$'},

  agentId:{type:'string',maxLength:128},version:{type:'string',pattern:VERSION.source},
  path:{type:'string',maxLength:4096,description:'Absolute path of a picture, a GLB/VRM model or a folder of layer pictures on this computer.'},
  label:{type:'string',maxLength:80},confirmed:{type:'boolean'},
  avatar:{type:'string',maxLength:64,description:'A gallery avatar id.'},
  side:{type:'string',enum:[...SIDES,'any'],description:'2d or 3d; any only for use_random and use_random_for_all.'},group:{type:'string',enum:GROUPS,description:'A gallery group for use_random.'},set:{type:'string',pattern:LIBRARY_ID.source,description:'An avatar set id: for read_set and install_set_option, or (already got from the Store) for use_random.'},gender:{type:'string',enum:GENDERS},style:{type:'string',enum:STYLES},framing:{type:'string',enum:FRAMINGS},
  voice:{type:'string',maxLength:80,description:'A voice id from the voice library, or empty for the Main Agent’s voice.'},
  language:{type:'string',maxLength:16,description:'set_voice: the language this agent speaks in (ar, en, de…), or empty for automatic (follows the voice and the words). Leave out to keep it.'},
  expression:{type:'string',enum:EXPRESSIONS},view:{type:'string',enum:VIEWS},gesture:{type:'string',enum:GESTURES},motion:{type:'string',maxLength:40,pattern:MOTION.source,description:'show_motion: a move id of the avatar’s own list (Shapes: idle, talking, happy, dance, split, rain-walk, guitar …; Stick Figures: walk, run, wave, juggle, yoga …; Rin and Maple: breathe, wave, talk, think, cheer, dance, rain …), or auto.'},seconds:{type:'number',minimum:1,maximum:60},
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

async function importBody(path:string,label:unknown,action:'add'|'import'='add'):Promise<Any>{
 if(!isAbsolute(path))throw bad('path must be an absolute path');
 const extra=label===undefined?{}:{label:String(label).trim().slice(0,80)};
 // A folder (not a link to one) is a layer set.
 const dir=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_DIRECTORY??0)).catch(()=>null);
 if(dir){
  let isDir=false;try{isDir=(await dir.stat()).isDirectory();}finally{await dir.close();}
  if(isDir){
   const names=(await readdir(path,{withFileTypes:true})).filter(e=>e.isFile()&&(/\.(png|webp)$/i.test(e.name)||e.name==='talk.json')).map(e=>e.name).sort();
   if(!names.length)throw bad('The folder has no PNG or WebP layer pictures');
   if(names.length>LAYERS)throw bad(`A layer set has at most ${LAYERS} pictures`);
   let total=0;const layers=[];
   for(const name of names){const b=await readFileSafe(join(path,name),LAYER_BYTES);total+=b.length;if(total>LAYER_SET_BYTES)throw new BackendError('The layer set is too large (24 MB at most)',413);layers.push({name,data:b.toString('base64')});}
   return {action,kind:'layers',label:String(extra.label??basename(path)).slice(0,80),layers};
  }
 }
 const b=await readFileSafe(path,MODEL_BYTES);
 const name=basename(path).slice(0,120);
 if(isModel(b))return {action,kind:'model',name,...extra,data:b.toString('base64')};
 if(isPicture(b)){if(b.length>PICTURE_BYTES)throw new BackendError('A picture can be 2.5 MB at most',413);return {action,kind:'picture',name,...extra,data:b.toString('base64')};}
 throw new BackendError('Only PNG, JPEG and WebP pictures, GLB or VRM models, or a folder of layer pictures can be used',415);
}

// How the face talks: 'take' = frames of its own talking video (talk_rest + talk_mouths + talk), 'painted' = mouth layers.
export const talkMode=(v:Any|null|undefined)=>v?.kind!=='layers'?null:['talk_rest','talk_mouths','talk'].every(p=>v.parts?.includes(p))?'take':v.parts?.some((p:string)=>p.startsWith('mouth_'))?'painted':null;
const summary=(v:Any|null|undefined)=>v?{id:v.id,kind:v.kind,label:v.label,createdAt:v.createdAt,format:v.format,talk:talkMode(v),...(v.parts?{parts:v.parts}:{}),...(v.missing?.length?{missing:v.missing}:{}),...(v.info?{from:v.info.source,expressions:(v.info.expressions??[]).map((e:Any)=>e.id)}:{})}:null;
const statusOut=(s:Any)=>({current:summary(s.current),view:VIEWS.includes(s.view)?s.view:'half',voice:typeof s.voice==='string'&&VOICE.test(s.voice)?s.voice:null,voiceLanguage:typeof s.voiceLanguage==='string'&&VOICE_LANGUAGE.test(s.voiceLanguage)?s.voiceLanguage:null,versions:((s.versions??[]) as Any[]).map(summary),forgotten:((s.forgotten??[]) as Any[]).map(f=>({id:f.id,kind:f.kind,label:f.label,forgottenAt:f.forgottenAt}))});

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
 if(args.avatar!==undefined&&(typeof args.avatar!=='string'||!LIBRARY_ID.test(args.avatar)))throw bad('Unknown gallery avatar');
 for(const key of ['set','option'] as const)if(args[key]!==undefined&&(typeof args[key]!=='string'||!LIBRARY_ID.test(args[key])))throw bad(`Unknown avatar ${key}`);
 if(args.job!==undefined&&(typeof args.job!=='string'||!/^[a-f0-9-]{36}$/.test(args.job)))throw bad('Unknown avatar set job');
 if(args.expression!==undefined&&(typeof args.expression!=='string'||!EXPRESSIONS.includes(args.expression)))throw bad('Unknown expression');
 if(args.gesture!==undefined&&(typeof args.gesture!=='string'||!GESTURES.includes(args.gesture)))throw bad('Unknown gesture');
 if(args.view!==undefined&&(typeof args.view!=='string'||!VIEWS.includes(args.view)))throw bad('view is head, half or full');
 if(args.group!==undefined&&(typeof args.group!=='string'||!GROUPS.includes(args.group)))throw bad(`group is ${GROUPS.join(', ')}`);
 if(args.set!==undefined&&(typeof args.set!=='string'||!LIBRARY_ID.test(args.set)))throw bad('Unknown avatar set');
 if(args.group!==undefined&&args.set!==undefined)throw bad('Give a group or a set, not both');
 const random=op==='use_random'||op==='use_random_for_all';
 for(const [k,list] of [['side',random?[...SIDES,'any']:SIDES],['gender',GENDERS],['style',STYLES],['framing',FRAMINGS]] as const)if(args[k]!==undefined&&(typeof args[k]!=='string'||!(list as readonly string[]).includes(args[k] as string)))throw bad(`${k} is ${list.join(', ')}`);
 if(args.voice!==undefined&&(typeof args.voice!=='string'||(args.voice!==''&&!VOICE.test(args.voice))))throw bad('Unknown voice');
 if(args.language!==undefined&&(typeof args.language!=='string'||(args.language!==''&&!VOICE_LANGUAGE.test(args.language))))throw bad('Unknown language');
 if(args.motion!==undefined&&(typeof args.motion!=='string'||!MOTION.test(args.motion)))throw bad('Unknown move');
 if(args.seconds!==undefined&&(typeof args.seconds!=='number'||!(args.seconds>=1&&args.seconds<=60)))throw bad('seconds is 1 to 60');
 if(CHANGES[op]&&args.confirmed!==true)throw new BackendError('Changing an avatar needs the owner’s explicit instruction (confirmed: true)',400);
 const me=await backend.request('GET','/api/auth/me') as any;
 if(me?.user?.role!=='owner'||me.user.status!=='active')throw new BackendError('Active owner required',403);
 const path=`/api/agents/${encodeURIComponent(String(args.agentId??''))}/avatar`;
 const post=(body:Any)=>backend.request('POST',path,body) as Promise<Any>;

 const setsPath='/api/store/avatar-sets';
 if(op==='list_sets')return {message:'Avatar sets available for this owner.',data:await backend.request('GET',setsPath)};
 if(op==='read_set')return {message:'The set’s characters, styles, and installable option IDs.',data:await backend.request('GET',`${setsPath}/${args.set}`)};
 if(op==='install_set_option')return {message:'Installation started. Use set_job with the returned ID.',data:await backend.request('POST',`${setsPath}/${args.set}/options/${args.option}/install`,args.agentId?{agentId:args.agentId}:{})};
 if(op==='set_job')return {message:'Avatar set installation status.',data:await backend.request('GET',`${setsPath}/jobs/${args.job}`)};
 if(op==='cancel_set_job')return {message:'Avatar set job status after requesting cancellation.',data:await backend.request('POST',`${setsPath}/jobs/${args.job}`,{action:'cancel'})};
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
 if(op==='gallery'){const r=await backend.request('GET','/api/avatar-library') as Any;
  const avatars=((r?.avatars??[]) as Any[]).map(a=>({id:a.id,name:a.name,side:a.type==='3d'?'3d':'2d',type:a.type,gender:a.gender,framing:a.framing,style:a.style,expressions:(a.expressions??[]).map((e:Any)=>e.id),usable:a.usable===true,fromStore:a.store===true,...(a.own===true?{own:true}:{}),...(typeof a.moves==='boolean'?{moves:a.moves}:{}),...(a.from==='genvr'?{fromGenvr:true}:{}),...(a.motion&&typeof a.motion.engine==='string'?{motion:a.motion.engine,...(a.motion.speech==='voice-only'?{voiceOnly:true}:{})}:{}),...(a.collection&&typeof a.collection.id==='string'?{collection:a.collection.id}:{}),...(a.own===true?{own:true}:{}),...(typeof a.body==='string'?{body:a.body}:{}),...(typeof a.format==='string'?{format:a.format}:{})}))
   .filter(a=>(args.side===undefined||a.side===args.side)&&(args.gender===undefined||a.gender===args.gender)&&(args.style===undefined||a.style===args.style)&&(args.framing===undefined||a.framing===args.framing)).slice(0,500);
  return {message:avatars.length?'Our avatars: on this computer, and in the Girru Store (fromStore: true, downloaded and checked when used). use_avatar puts one in use (usable ones only).':'No avatars on this computer or in the Girru Store yet.',data:{avatars}};}
 if(op==='show_gesture'){const r=await post({action:'gesture',gesture:args.gesture==='rest'?null:args.gesture,...(args.seconds!==undefined?{seconds:args.seconds}:{})});
  return {message:r.gesture?`Showing ${r.gesture} until ${r.gestureUntil}.`:'Hands back at rest.',data:{gesture:r.gesture??null,until:r.gestureUntil??null}};}
 if(op==='show_motion'){const r=await post({action:'motion',motion:args.motion==='auto'?null:args.motion,...(args.seconds!==undefined?{seconds:args.seconds}:{})});
  return {message:r.motion?`Playing ${r.motion} until ${r.motionUntil} (a move the avatar does not have plays its automatic move).`:'Back to automatic moves.',data:{motion:r.motion??null,until:r.motionUntil??null}};}
 if(op==='show_expression'){const r=await post({action:'expression',expression:args.expression==='normal'?null:args.expression,...(args.seconds!==undefined?{seconds:args.seconds}:{})});
  return {message:r.expression?`The face shows “${r.expression}” for a moment.`:'The face is back to normal.',data:{expression:r.expression??null,until:r.until??null}};}

 switch(op){
 case 'import_file':{
  const r=await post(await importBody(String(args.path),args.label));
  const missing=r.version?.missing?.length?` These layers are still missing for the face to move: ${r.version.missing.join(', ')}.`:'';
  return {message:`Added and in use.${missing} use_version with previous undoes it.`,data:{version:summary(r.version),previous:r.previous??null,status:statusOut(r.status??{})}};}
 case 'add_to_library':{const r=await backend.request('POST','/api/avatar-library',await importBody(String(args.path),args.label,'import')) as Any;const a=r.avatar??{};
  return {message:`Added to the library under Yours as “${a.name??'Avatar'}”. No agent changed; use_avatar with this id puts it in use.`,data:{avatar:{id:a.id??null,name:a.name??null,side:a.type==='3d'?'3d':'2d',type:a.type??null,format:a.format??null}}};}
 case 'set_voice':{const r=await post({action:'voice',voice:args.voice,...(args.language!==undefined?{language:args.language}:{})});return {message:(args.voice?'This agent speaks with that voice now.':'This agent speaks with the Main Agent’s voice again.')+' set_voice with previousVoice (and previousLanguage) undoes it. The owner can now talk live with it: the sound-waves button beside the microphone in its chat, or Talk live on its page.',data:{previousVoice:r.previousVoice??null,previousLanguage:r.previousLanguage??null,status:statusOut(r.status??{})}};}
 case 'use_avatar':{const r=await post({action:'use_library',avatar:args.avatar});return {message:'In use now. use_version with previous undoes it.',data:{version:summary(r.version),previous:r.previous??null,status:statusOut(r.status??{})}};}
 case 'use_version':{const r=await post({action:'use',version:args.version});return {message:'This version is in use now.',data:{previous:r.previous??null,status:statusOut(r.status??{})}};}
 case 'remove':{const r=await post({action:'remove'});return {message:'The agent shows its letter now; every version is kept (use_version brings one back).',data:{previous:r.previous??null,status:statusOut(r.status??{})}};}
 case 'forget_version':{const r=await post({action:'forget',version:args.version});return {message:'Forgotten. bring_back returns it within 30 days.',data:{wasInUse:!!r.wasInUse,status:statusOut(r.status??{})}};}
 case 'set_view':{const r=await post({action:'view',view:args.view});return {message:'Shown this way now. set_view with previousView undoes it.',data:{previousView:r.previousView??'half',status:statusOut(r.status??{})}};}
 case 'start_avatar_design':{const r=await post({action:'design'});const c=r.conversation??{};
  return {message:`Opened the chat “${c.title??'Avatar'}” in the app’s Chat. The owner sends the photo there; nothing has been sent.`,data:{conversationId:c.id??null,title:c.title??null}};}
 case 'rename_library_avatar':case 'forget_library_avatar':case 'restore_library_avatar':{
  if(!/^own-[a-f0-9]{10}$/.test(String(args.avatar)))throw bad('Only your own avatars (ids own-…) can be renamed or forgotten');
  const action=op==='rename_library_avatar'?'rename':op==='forget_library_avatar'?'forget':'restore';
  const r=await backend.request('POST','/api/avatar-library',{action,avatar:args.avatar,...(action==='rename'?{name:String(args.label).trim()}:{})}) as Any;
  return {message:action==='forget'?'Forgotten: it left the library and is kept on this computer. restore_library_avatar brings it back.':action==='rename'?`Renamed to “${r.avatar?.name??args.label}”.`:'Back in the library under Yours.',data:{avatar:action==='forget'?{id:args.avatar}:{id:r.avatar?.id??args.avatar,name:r.avatar?.name??null}}};}
 case 'use_random':{const r=await post({action:'use_random',...pickArgs(args),...(args.version!==undefined?{replace:args.version}:{})});
  return {message:`${r.avatar?.name??'An avatar'} is in use now (picked at random). ${r.previous!==undefined?(r.previous?'use_version with previous undoes it.':'remove undoes it (the agent had no avatar).'):'The earlier try is forgotten; undo with the previous from the first try.'} use_random again with version for another try.`,data:{avatar:r.avatar??null,version:summary(r.version),...(r.previous!==undefined?{previous:r.previous}:{}),status:statusOut(r.status??{})}};}
 case 'use_random_for_all':{
  const list=await backend.request('GET','/api/agents') as Any;
  const agents=((Array.isArray(list)?list:list?.agents??[]) as Any[]).filter(a=>a&&typeof a.id==='string'&&AGENT.test(a.id)&&!a.subAgentOf&&a.id!=='small-local-agent').slice(0,200);
  const given:Any[]=[],used:string[]=[];
  for(const a of agents){
   const s=await backend.request('GET',`/api/agents/${encodeURIComponent(a.id)}/avatar`).catch(()=>null) as Any|null;
   if(!s||s.current)continue;
   try{const r=await backend.request('POST',`/api/agents/${encodeURIComponent(a.id)}/avatar`,{action:'use_random',...pickArgs(args),exclude:used.slice(-100)}) as Any;if(r.avatar?.id)used.push(r.avatar.id);given.push({agentId:a.id,name:a.name??a.id,avatar:r.avatar??null});}
   catch(e){given.push({agentId:a.id,name:a.name??a.id,avatar:null,error:e instanceof Error?e.message:'not given'});if(given.every(g=>!g.avatar))break;}
  }
  return {message:given.length?`Gave ${given.filter(g=>g.avatar).length} agents an avatar at random. remove on an agent undoes it.`:'Every agent already has an avatar.',data:{agents:given}};}
 case 'bring_back':{const r=await post({action:'bring_back',version:args.version});return {message:'Back in the versions (not put in use).',data:{status:statusOut(r.status??{})}};}
 }
 throw bad('Unknown avatar operation');
}
