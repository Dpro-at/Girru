import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {isAbsolute} from 'node:path';
import {BackendError,type BackendClient} from '../backend.js';

/**
 * VOICE-SETTINGS-02: everything on Settings › Voice, for the owner's own agents.
 * Requests go to the local backend, which hands them to the desktop app's voice library; that library
 * checks the owner and validates every action again (the same gates as the page).
 */
const PATH='/api/settings/voice';
export const VOICE_LANGUAGES=['ar','da','de','el','en','es','fi','fr','he','hi','it','ja','ko','ms','nl','no','pl','pt','ru','sv','sw','tr','zh','bg','hr','cs','et','hu','id','lv','lt','ro','sk','sl','uk','vi'];
const ENGINES=['chatterbox-multilingual-v3','chatterbox-torch','supertonic-3','kitten-nano','piper-voices','voice-design-4bit'];
const SPEAKING=ENGINES.filter(e=>e!=='voice-design-4bit');
const MAX_WAV=3_000_000;

const READS:Record<string,string[]>={status:[],engines:[],job:['jobId'],try_sentence:['voiceId','language','text']};
const CHANGES:Record<string,string[]>={
 set_languages:['languages'],assign:['voiceId'],rename:['voiceId','name'],forget:['voiceId'],restore:['voiceId'],duplicate:['voiceId'],
 preferences:['readAloud','language'],microphone:['deviceId'],use_engine:['engine'],download:['engine'],remove:['engine'],
 design:['language','voiceType','description','text'],save_design:['audioId','name'],clone:['audioPath','name','language','speaker','consent'],
};
const OPTIONAL:Record<string,string[]>={preferences:['readAloud','language'],design:['description']};

export const workspaceVoiceDefinition={
 name:'workspace_voice',title:'Voices and speech',
 description:'Owner-session only. Everything on Settings › Voice: read the voices, the Main Agent voice, read-aloud, language, the listening microphone, this computer and how well each voice engine fits it (status, engines, job). try_sentence speaks a sentence with a voice on this computer. On the owner’s explicit instruction (confirmed: true) change it: set_languages (the languages your agents speak; engines are sorted again), assign (the Main Agent speaks with this voice), rename, forget (restore brings it back), duplicate, preferences (read replies aloud, language), microphone, use_engine, download or remove an engine, design a new voice from a description then save_design, or clone a voice from a WAV recording on this computer. Cloning a person’s voice needs the owner to say whose voice it is (speaker: self, or other with their name) and that this person said yes (consent: true); never clone without that. Everything stays on this computer.',
 inputSchema:{type:'object',additionalProperties:false,required:['operation'],properties:{
  operation:{type:'string',enum:[...Object.keys(READS),...Object.keys(CHANGES)]},
  voiceId:{type:'string'},jobId:{type:'string'},audioId:{type:'string'},name:{type:'string',maxLength:80},
  language:{type:'string',description:'A language code such as ar, en, de; preferences also accepts auto.'},
  languages:{type:'array',items:{type:'string'},minItems:1,maxItems:36},text:{type:'string',maxLength:1200},
  readAloud:{type:'boolean'},deviceId:{type:'string',maxLength:256},engine:{type:'string',enum:ENGINES},
  voiceType:{type:'string',enum:['male','female','child']},description:{type:'string',maxLength:400},
  audioPath:{type:'string',description:'Absolute path of a WAV recording on this computer (3–30 seconds of one person speaking, best 24 kHz mono, at most 3 MB). Other formats: the owner adds them on the Voice page.'},
  speaker:{type:'object',additionalProperties:false,properties:{kind:{type:'string',enum:['self','other']},name:{type:'string',maxLength:80}},required:['kind']},
  consent:{type:'boolean'},confirmed:{type:'boolean'},
 }},
};

const id=(v:unknown)=>typeof v==='string'&&/^[a-z0-9-]{1,80}$/.test(v);
const words=(v:unknown,max:number)=>typeof v==='string'&&!!v.trim()&&v.length<=max;
const bad=(why:string)=>new BackendError(why,400);

type Any=Record<string,any>;
function voiceSummary(v:Any){return {id:v.id,name:v.name,language:v.language,engine:v.model,made:v.sourceId?'copy':v.authorization==='synthetic-design'?'description':v.authorization==='consented-sample'?'recording':v.authorization==='built-in'?'engine':v.authorization==='publisher-demo'?'language-example':'saved',...(v.speaker?{speaker:v.speaker}:{})};}

export async function workspaceVoiceTool(args:Record<string,unknown>,backend:BackendClient){
 const op=String(args.operation??'');
 const keys=READS[op]??CHANGES[op];
 if(!keys)throw bad('Unknown voice operation');
 const allowed=new Set(['operation',...keys,...(CHANGES[op]?['confirmed']:[])]);
 for(const k of Object.keys(args))if(!allowed.has(k))throw bad(`${k} is not used by ${op}`);
 for(const k of keys)if(args[k]===undefined&&!(OPTIONAL[op]??[]).includes(k))throw bad(`${k} is required for ${op}`);
 if(CHANGES[op]&&args.confirmed!==true)throw new BackendError('Changing voice settings needs the owner’s explicit instruction (confirmed: true)',400);
 const me=await backend.request('GET','/api/auth/me') as any;
 if(me?.user?.role!=='owner'||me.user.status!=='active')throw new BackendError('Active owner required',403);
 const post=(body:Any)=>backend.request('POST',PATH,body);
 const catalog=async()=>await backend.request('GET',PATH) as Any;
 // DOWNLOADS-01 (DL5): engines listed in App Store › Downloads (voice-<engine>) get their files there, like the page.
 const listed=async(engine:string):Promise<Any|null>=>{try{const r=await backend.request('GET','/api/downloads') as Any;return (Array.isArray(r?.items)?r.items:[]).find((x:Any)=>x?.id==='voice-'+engine)??null;}catch{return null;}};

 if(op==='status'){
  const c=await catalog(),voices=(c.voices??[]) as Any[];
  return {message:'Voices on this computer and what the Main Agent speaks with.',data:{
   mainAgent:{voiceId:c.selectedVoiceId||null,readAloud:!!c.readAloud,language:c.language,engine:c.engineId||null},microphone:c.microphone||'',
   voices:voices.map(voiceSummary),forgotten:c.forgottenVoices??[],languageExamples:(c.demos??[]).length,
   recent:((c.recordings??[]) as Any[]).slice(0,10).map(r=>({id:r.id,voiceId:r.voiceId,text:String(r.text??'').slice(0,120),seconds:r.duration})),busy:!!c.busy}};
 }
 if(op==='engines'){
  const c=await catalog();
  return {message:'This computer, the languages your agents speak and how well each voice engine fits.',data:{
   computer:c.computer,yourLanguages:c.yourLanguages,recommendedEngine:c.recommendedEngine||null,engineInUse:c.engineId||null,
   engines:((c.models??[]) as Any[]).map(m=>({id:m.id,installed:!!m.installed,fit:m.fit,downloadBytes:m.downloadBytes,languages:m.languages,canBeMain:!!m.defaultable,needsSetup:!m.runtimeAvailable}))}};
 }
 if(op==='job'){if(!id(args.jobId))throw bad('A job id is required');return {message:'Job progress.',data:await post({action:'job',jobId:args.jobId})};}
 if(op==='try_sentence'){
  if(!id(args.voiceId)||!VOICE_LANGUAGES.includes(String(args.language))||!words(args.text,1200))throw bad('voiceId, language and text (up to 1200 characters) are required');
  return {message:'Speaking on this computer; it is kept under Recent.',data:await post({action:'speak',voiceId:args.voiceId,language:args.language,text:args.text})};
 }

 switch(op){
 case 'set_languages':{const l=args.languages;if(!Array.isArray(l)||!l.length||l.length>36||!l.every(x=>VOICE_LANGUAGES.includes(String(x))))throw bad('languages must be 1–36 language codes');
  return {message:'Saved. Engines are sorted again for these languages.',data:await post({action:'languages',languages:[...new Set(l)]})};}
 case 'assign':case 'forget':case 'restore':case 'duplicate':{if(!id(args.voiceId))throw bad('A voice id is required');
  const data=await post({action:op,voiceId:args.voiceId});
  return {message:op==='assign'?'The Main Agent speaks with this voice now.':op==='forget'?'Forgotten. restore brings it back.':op==='restore'?'Back in your voices.':'Copied.',data};}
 case 'rename':if(!id(args.voiceId)||!words(args.name,80))throw bad('A voice id and a name are required');
  return {message:'Renamed.',data:await post({action:'rename',voiceId:args.voiceId,name:String(args.name).trim()})};
 case 'preferences':{
  if(args.readAloud===undefined&&args.language===undefined)throw bad('Give readAloud, language or both');
  if(args.readAloud!==undefined&&typeof args.readAloud!=='boolean')throw bad('readAloud is true or false');
  if(args.language!==undefined&&!['auto',...VOICE_LANGUAGES].includes(String(args.language)))throw bad('Unknown language');
  const c=await catalog();
  return {message:'Saved.',data:await post({action:'preferences',readAloud:args.readAloud??!!c.readAloud,language:args.language??c.language??'auto'})};}
 case 'microphone':if(typeof args.deviceId!=='string'||!/^[A-Za-z0-9+/=_-]{0,256}$/.test(args.deviceId))throw bad('Unknown microphone');
  return {message:args.deviceId?'This microphone is used for listening.':'Listening uses the computer’s usual microphone.',data:await post({action:'microphone',deviceId:args.deviceId})};
 case 'use_engine':if(!SPEAKING.includes(String(args.engine)))throw bad('This engine cannot be the Main Agent’s engine');
  return {message:'Agents speak with this engine now.',data:await post({action:'default_engine',model:args.engine})};
 case 'download':{const engine=String(args.engine);if(!ENGINES.includes(engine))throw bad('Unknown engine');
  const m=((await catalog()).models??[]).find((x:Any)=>x.id===engine);
  if(!m)throw new BackendError('This engine is not offered on this computer',404);
  if(m.installed)return {message:'Already downloaded.',data:{engine,installed:true}};
  if(m.fit?.needsSpace)throw new BackendError('Not enough free space on this computer for this engine',409);
  if(!m.runtimeAvailable){const data=await post({action:'install_runtime',model:engine,confirm:true});return {message:'Setting up the engine first. Follow the job; when it is done, call download again.',data};}
  const row=await listed(engine);
  if(row){const dl=`/api/downloads/${encodeURIComponent(row.id)}`;
   // Agents never accept a publisher's terms: the owner does, in App Store › Downloads (Needs you).
   if(row.licence?.accept&&!row.accepted){await backend.request('POST',`${dl}/suggest`,{why:'The owner asked for this voice engine.',by:'Voice'});
    return {message:'Its makers ask the owner to accept their terms. It waits under Needs you in App Store › Downloads; the owner adds it there. Then call use_engine.',data:{engine,download:row.id,needsOwner:true}};}
   const r=await backend.request('POST',`${dl}/add`,{}) as Any;
   return {message:'Downloading in App Store › Downloads. Read engines until it shows installed, then use_engine.',data:{engine,download:row.id,state:r?.state??null}};}
  return {message:'Downloading. Follow the job until it is done.',data:await post({action:'install',model:engine,confirm:true})};}
 case 'remove':{if(!ENGINES.includes(String(args.engine)))throw bad('Unknown engine');
  const row=await listed(String(args.engine));
  if(row?.state==='added'){const r=await backend.request('POST',`/api/downloads/${encodeURIComponent(row.id)}/forget`,{}) as Any;return {message:'Forgotten. The owner can bring it back with Undo in Settings › Voice.',data:{engine:args.engine,download:row.id,kept:r?.kept??null}};}
  return {message:'Forgotten.',data:await post({action:'remove',model:args.engine,confirm:true})};}
 case 'design':
  if(!VOICE_LANGUAGES.includes(String(args.language))||!['male','female','child'].includes(String(args.voiceType))||!words(args.text,600)||(args.description!==undefined&&(typeof args.description!=='string'||args.description.length>400)))throw bad('language, voiceType, a sample text (up to 600 characters) and an optional description are required');
  return {message:'Making a try of this voice. Follow the job; then save_design with its audio id to keep it.',data:await post({action:'design',language:args.language,voiceType:args.voiceType,description:args.description??'',text:args.text})};
 case 'save_design':if(!id(args.audioId)||!words(args.name,80))throw bad('An audio id and a name are required');
  return {message:'Saved to your voices.',data:await post({action:'save_design',audioId:args.audioId,name:String(args.name).trim()})};
 case 'clone':{
  const s=args.speaker as Any;
  if(args.consent!==true)throw new BackendError('A voice is copied only when the person whose voice it is said yes (consent: true)',400);
  if(!s||typeof s!=='object'||!(s.kind==='self'&&Object.keys(s).length===1||s.kind==='other'&&words(s.name,80)&&Object.keys(s).length===2))throw bad('speaker must be {kind:"self"} or {kind:"other",name}');
  if(!VOICE_LANGUAGES.includes(String(args.language))||!words(args.name,80))throw bad('A name and a language are required');
  const file=String(args.audioPath??'');
  if(!isAbsolute(file)||!/\.wav$/i.test(file))throw bad('audioPath must be the absolute path of a .wav file');
  // One handle: the file is checked and read without being reopened (no links followed).
  const handle=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)).catch(()=>null);
  if(!handle)throw new BackendError('Recording not found',404);
  let wav:Buffer;
  try{
   const info=await handle.stat();
   if(!info.isFile())throw new BackendError('Recording not found',404);
   if(info.size>MAX_WAV||info.size<1000)throw bad('The recording must be a WAV file of at most 3 MB');
   wav=Buffer.alloc(info.size);let read=0;
   while(read<info.size){const {bytesRead}=await handle.read(wav,read,info.size-read,read);if(!bytesRead)break;read+=bytesRead;}
   if(read!==info.size)throw bad('The recording changed while it was read');
  }finally{await handle.close();}
  if(wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,12)!=='WAVE')throw bad('The recording is not a WAV file');
  return {message:'Copied into your voices (if a job id comes back, follow it until it is done).',data:await post({action:'clone',audio:wav.toString('base64'),name:String(args.name).trim(),language:args.language,consent:true,speaker:s.kind==='self'?{kind:'self'}:{kind:'other',name:String(s.name).trim()}})};}
 }
 throw bad('Unknown voice operation');
}
