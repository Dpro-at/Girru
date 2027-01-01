'use strict';
const path=require('node:path'),os=require('node:os'),fs=require('node:fs/promises');
const {pathToFileURL}=require('node:url');
const {randomUUID}=require('node:crypto');
const {checkComputer,recommend}=require('./voice-fit.cjs');
/** Owned GenVR voice library, reused without copying the owner's samples or model weights. */
function createVoiceLibrary({packageRoot,env=process.env,blocked=()=>false,portableService,installApple=require('./voice-python.cjs').installApple}={}){
 const directory=path.resolve(env.DPRO_GENVR_VOICES||path.join(os.homedir(),'.genvr/voices'));
 const portable=portableService||require('./portable-voice-host.cjs').createPortableVoice({packageRoot,env,blocked});
 const jobs=new Map();let service,pending,generatedSink,mutation=Promise.resolve();
 const prefsFile=path.join(directory,'girru-settings.json');
 const prefs=async()=>{try{return JSON.parse(await fs.readFile(prefsFile,'utf8'));}catch(e){if(e.code==='ENOENT')return {};throw e;}};
 const updatePrefs=(owner,value)=>{const work=mutation.then(async()=>{const data=await prefs();data[owner]={...data[owner],...value};await fs.mkdir(directory,{recursive:true,mode:0o700});const temp=prefsFile+'.'+randomUUID()+'.tmp';await fs.writeFile(temp,JSON.stringify(data),{mode:0o600,flag:'wx'});await fs.rename(temp,prefsFile);});mutation=work.catch(()=>{});return work;};
 let computerAt=0,computerCache;const computerNow=()=>{if(!computerCache||Date.now()-computerAt>60000){computerAt=Date.now();computerCache=checkComputer().catch(()=>({platform:process.platform,arch:process.arch,appleChip:'',memoryGB:0,graphics:null,freeGB:0}));}return computerCache;};
 const ensure=()=>pending??=(async()=>{const {createLocalVoice}=await import(pathToFileURL(path.join(packageRoot,'scripts/voice-engine/local-voice.mjs')).href);service=createLocalVoice({directory,python:require('./voice-runtime.cjs').voicePython(env),modelCache:path.resolve(env.DPRO_GENVR_VOICE_MODELS||path.join(os.homedir(),'.genvr/voice-models')),downloaded:id=>require('./apple-voice-models.cjs').downloadedModel(id,env),generated:async(a,sessionId,projectId)=>(sessionId||projectId)&&generatedSink?generatedSink(a,sessionId,projectId):({mime:'audio/wav',data:a.data})});return service;})();
 // VOICE-PYTHON-01: the Apple-chip engines share one program; the voice service starts again with it when it is there.
 const applePy=require('./voice-python.cjs'),APPLE=['chatterbox-multilingual-v3','voice-design-4bit'],setups=new Map();let settingUp=null;
 function setUpApple(owner){
  if(!applePy.appleSupported())throw Object.assign(Error('voice_unavailable'),{code:'voice_unavailable'});
  if(settingUp||portable.isBusy()||blocked())throw Object.assign(Error('voice_busy'),{code:'voice_busy'});
  while(setups.size>=30)setups.delete(setups.keys().next().value);
  const j={id:randomUUID(),owner,status:'running'};setups.set(j.id,j);settingUp=j;
  void installApple(packageRoot,env,{track:c=>{j.child=c;}}).then(async()=>{const old=service;pending=undefined;await ensure();old?.close();j.status='done';j.result={installed:true};},e=>{j.status='failed';j.errorCode=e?.code==='disk_space'?'disk_space':'voice_failed';}).catch(()=>{j.status='failed';j.errorCode='voice_failed';}).finally(()=>{j.child=null;settingUp=null;});
  return {id:j.id,status:j.status};
 }
 async function call(owner,input){
  if(!owner)throw Object.assign(Error('forbidden'),{code:'forbidden'});
  const voice=await ensure();
  if(!input){const [catalog,library,recordings,p,extra,computer,dialects]=await Promise.all([voice.call({action:'models'}),voice.call({action:'voices'}),voice.call({action:'recordings'}),prefs(),portable.models(),computerNow(),require('./voice-dialects.cjs').installedDialects(directory)]);const mine=p[owner]??{},engineId=mine.engineId??'',language=mine.language??'auto';
   const yourLanguages=Array.isArray(mine.languages)&&mine.languages.length?mine.languages:['en',...(language!=='auto'&&language!=='en'?[language]:[])];
   const fitted=recommend([...catalog.models.map(m=>({...m,compatible:m.platforms.includes(process.platform+'-'+process.arch),runtimeAvailable:catalog.runtimeConfigured,runtimeInstallAvailable:applePy.appleSupported(),defaultable:m.id==='chatterbox-multilingual-v3',features:m.voiceDesign?['Voice design from a description']:['Text to speech','Voice cloning'],note:'Apple Silicon MLX runtime.'})),...extra],computer,yourLanguages);
   const all=[...library.voices,...extra.flatMap(m=>portable.presets(m.id))],forgotten=mine.forgotten??{},names=mine.names??{};
   const copies=(mine.copies??[]).flatMap(c=>{const of=all.find(v=>v.id===c.of);return of?[{...of,id:c.id,name:c.name,sourceId:of.id}]:[];});
   const speakers=mine.speakers??{},voices=[...all,...copies].map(v=>({...v,...(names[v.id]?{name:names[v.id]}:{}),...(speakers[v.sourceId??v.id]?{speaker:speakers[v.sourceId??v.id]}:{})}));
   const selected=mine.voiceId??library.assignments['girru:'+owner+':main']??'';
   return {...catalog,models:fitted.models,recommendedEngine:fitted.recommendedEngine,computer,yourLanguages,voices:voices.filter(v=>!forgotten[v.id]),forgottenVoices:voices.filter(v=>forgotten[v.id]).map(v=>({id:v.id,name:v.name,forgottenAt:forgotten[v.id].at})),recordings:recordings.recordings,engineId,selectedVoiceId:forgotten[selected]?'':selected,readAloud:mine.readAloud??false,microphone:mine.microphone??'',language,dialects,dialect:mine.dialect??''};}
  if(input.action==='clone'&&input.speaker){const {speaker,...rest}=input,made=await call(owner,rest);if(made?.id)await updatePrefs(owner,{speakers:{...((await prefs())[owner]?.speakers),[made.id]:speaker}});return {...made,speaker};}
  // VOICE-DIALECTS-01: the dialect the owner's agents speak in (empty = the model's own Arabic).
  if(input.action==='dialect'){if(input.dialect&&!(await require('./voice-dialects.cjs').dialectFile(directory,input.dialect)))throw Object.assign(Error('That dialect is not installed.'),{code:'invalid_input'});await updatePrefs(owner,{dialect:input.dialect});return {ok:true};}
  if(input.action==='microphone'){await updatePrefs(owner,{microphone:input.deviceId});return {ok:true};}
  if(input.action==='languages'){await updatePrefs(owner,{languages:[...new Set(input.languages)]});return {ok:true};}
  if(['rename','forget','restore','duplicate'].includes(input.action)){
   const state=await call(owner),mine=(await prefs())[owner]??{};
   const v=input.action==='restore'?mine.forgotten?.[input.voiceId]&&{id:input.voiceId}:state.voices.find(v=>v.id===input.voiceId);if(!v)throw Error('invalid_voice');
   if(input.action==='rename'){await updatePrefs(owner,{names:{...mine.names,[v.id]:input.name.trim()}});return {ok:true};}
   if(input.action==='forget'){const wasSelected=state.selectedVoiceId===v.id;await updatePrefs(owner,{forgotten:{...mine.forgotten,[v.id]:{at:new Date().toISOString(),wasSelected}},...(wasSelected?{voiceId:''}:{})});return {ok:true};}
   if(input.action==='restore'){const {[v.id]:was,...rest}=mine.forgotten;await updatePrefs(owner,{forgotten:rest,...(was.wasSelected&&!mine.voiceId?{voiceId:v.id}:{})});return {ok:true};}
   const copies=mine.copies??[];if(copies.length>=100)throw Error('library_full');
   const copy={id:'copy-'+randomUUID(),of:v.sourceId??v.id,name:(v.name+' copy').slice(0,80)};await updatePrefs(owner,{copies:[...copies,copy]});return {voiceId:copy.id};
  }
  if(input.action==='default_engine'){
   const state=await call(owner);const m=state.models.find(m=>m.id===input.model);if(!m?.compatible||!m.installed||!m.runtimeAvailable||!m.defaultable)throw Error('model_missing');
   const current=state.voices.find(v=>v.id===state.selectedVoiceId),matches=v=>input.model==='chatterbox-torch'?v.model==='chatterbox-multilingual-v3'||v.model===input.model:v.model===input.model;
   const selected=current&&matches(current)?current:undefined;
   await updatePrefs(owner,{engineId:input.model,voiceId:selected?.id??''});return {ok:true};
  }
  if(input.action==='assign'){
   const state=await call(owner),v=state.voices.find(v=>v.id===input.voiceId);if(!v)throw Error('invalid_voice');
   const model=v.model==='chatterbox-multilingual-v3'&&state.engineId==='chatterbox-torch'?'chatterbox-torch':v.model;
   const m=state.models.find(m=>m.id===model);if(!m?.installed||!m.runtimeAvailable||!m.compatible)throw Error('model_missing');
   if(v.authorization==='built-in'){await updatePrefs(owner,{engineId:model,voiceId:v.id});return {voiceId:v.id};}
   await voice.call({...input,voiceId:v.sourceId??v.id,projectId:'girru:'+owner,target:'main'});await updatePrefs(owner,{engineId:model,voiceId:v.id});return {voiceId:v.id};
  }
  if(input.action==='job'&&setups.has(input.jobId)){const j=setups.get(input.jobId);if(j.owner!==owner)throw Object.assign(Error('forbidden'),{code:'forbidden'});return {id:j.id,status:j.status,result:j.result,errorCode:j.errorCode};}
  if(input.action==='install_runtime'&&APPLE.includes(input.model))return setUpApple(owner);
  if(settingUp&&['design','speak','preview','install','remove','install_runtime','prepare_previews','preview_demo'].includes(input.action))throw Object.assign(Error('voice_busy'),{code:'voice_busy'});
  if(input.action==='job'&&portable.has(input.jobId))return portable.job(owner,input.jobId);
  if(input.action==='audio'&&portable.has(input.audioId))return portable.audio(owner,input.audioId);
  if(['install','remove','install_runtime'].includes(input.action)&&portable.owns(input.model))return portable.start(owner,input);
  if(input.action==='speak'||input.action==='preview'){
   const state=await call(owner),v=state.voices.find(v=>v.id===input.voiceId);if(!v)throw Error('invalid_voice');
   const model=v.model==='chatterbox-multilingual-v3'&&state.engineId==='chatterbox-torch'?'chatterbox-torch':v.model;
   if(portable.owns(model)){
    let reference;if(v.authorization!=='built-in'){reference=await fs.realpath(path.join(directory,(v.sourceId??v.id)+'.wav'));const parent=await fs.realpath(directory);if(!reference.startsWith(parent+path.sep))throw Error('invalid_reference');}
    const request={...input,voiceId:v.sourceId??v.id,action:'speak',model,text:input.text??require('../src/speech-language.js').sampleSentence(v.language),language:input.language??v.language??'en'};
    if((await voice.call({action:'models'})).busy)throw Error('voice_busy');return portable.start(owner,request,reference);
   }
  }
  if(input.action==='preferences'){await updatePrefs(owner,{readAloud:input.readAloud,language:input.language});return {ok:true};}
  if(input.action==='job'&&jobs.get(input.jobId)!==owner)throw Object.assign(Error('forbidden'),{code:'forbidden'});
  if(['design','speak','install','remove','prepare_previews','preview_demo'].includes(input.action)&&blocked())throw Object.assign(Error('voice_busy'),{code:'voice_busy'});
  if(portable.isBusy()&&['design','speak','install','remove','prepare_previews','preview_demo'].includes(input.action))throw Error('voice_busy');
  if(typeof input.voiceId==='string'&&input.voiceId.startsWith('copy-')){const v=(await call(owner)).voices.find(v=>v.id===input.voiceId);if(!v)throw Error('invalid_voice');input={...input,voiceId:v.sourceId};}
  const args={...input,...(input.action==='assign'?{projectId:'girru:'+owner,target:'main'}:{}),...(input.action==='speak'?{preview:false}:{} )};
  if(input.action==='preview_demo')args.model='chatterbox-multilingual-v3';
  const result=await voice.call(args);
  if(result?.id&&result.status==='running'){if(jobs.size>=50)jobs.delete(jobs.keys().next().value);jobs.set(result.id,owner);}
  return result;
 }
 async function chatCall(owner,input,legacy){
  if(input&&['job','cancel'].includes(input.action)&&portable.has(input.id)){if(input.action==='cancel')return portable.cancel(owner,input.id);const j=portable.job(owner,input.id);return {id:j.id,status:j.status==='running'?'working':j.status,...(j.status==='done'?{audio:portable.audio(owner,input.id).data}:{}),...(j.errorCode==='audio_limit'?{code:'voice_too_long'}:{})};}
  const state=await call(owner),m=state.models.find(m=>m.id===state.engineId);
  const voices=state.voices.filter(v=>v.authorization==='built-in'||v.authorization==='synthetic-design'||v.authorization==='publisher-demo'||v.consentAt).filter(v=>v.model===state.engineId||(state.engineId==='chatterbox-torch'&&v.model==='chatterbox-multilingual-v3'));
  if(!input)return {available:!!m?.compatible&&m.installed&&m.runtimeAvailable,voices,selectedVoiceId:state.selectedVoiceId,readAloud:state.readAloud,microphone:state.microphone,language:state.language,languages:m?.languages??[]};
  if(input.action==='speak'&&!state.engineId)throw Error('voice_not_selected');
  if(input.action==='speak'&&portable.owns(state.engineId)){if(!voices.some(v=>v.id===input.voiceId))throw Error('invalid_voice');const j=await call(owner,{...input,action:'speak'});return {id:j.id,status:j.status==='running'?'working':j.status};}
  if(typeof input.voiceId==='string'&&input.voiceId.startsWith('copy-')){const v=voices.find(v=>v.id===input.voiceId);if(!v)throw Error('invalid_voice');input={...input,voiceId:v.sourceId};}
  return legacy.call(owner,input);
 }
 // A16d: GenVR gets the same voices as Settings › Voice: the owner's made and copied ones with their names there
 // (forgotten ones stay out), and the voices of every installed engine. The portable engines speak through `portable`,
 // the others through GenVR's voice service; both play through the same generated() path unless `preview` is false.
 const STUDIO='genvr-studio',delivered=new Set(),studioJobs=new Map();let studioOwner='';
 function studioVoice(svc,generated){
  const engines=async()=>(await portable.models()).filter(m=>m.installed&&m.runtimeAvailable!==false);
  const presets=async()=>(await engines()).flatMap(m=>portable.presets(m.id));
  const mine=async()=>(await prefs())[studioOwner]??{};
  /** The voice as listed, with what speaks it: a portable engine (and its reference sample) or the voice service. */
  const find=async id=>{if(typeof id!=='string')return undefined;const p=await mine(),source=(p.copies??[]).find(c=>c.id===id)?.of??id;
   const ready=(await presets()).find(v=>v.id===source);if(ready)return {voice:ready,source,engine:ready.model};
   const v=(await svc.call({action:'voices'})).voices.find(v=>v.id===source);if(!v)return undefined;
   const engine=v.model==='chatterbox-multilingual-v3'&&p.engineId==='chatterbox-torch'?'chatterbox-torch':v.model;return {voice:v,source,engine:portable.owns(engine)?engine:null};};
  return {...svc,async call(args){
   if(args?.action==='models'){const r=await svc.call(args),has=await engines();
    return {...r,models:[...r.models,...has.filter(m=>!r.models.some(x=>x.id===m.id)).map(m=>({id:m.id,name:m.name,languages:m.languages??[],installed:true}))]};}
   if(args?.action==='voices'){const r=await svc.call(args),p=await mine(),torch=p.engineId==='chatterbox-torch',own=(await prefs())[STUDIO]?.assignments??{};
    const all=[...r.voices.map(v=>torch&&v.model==='chatterbox-multilingual-v3'?{...v,model:'chatterbox-torch'}:v),...(await presets()).filter(v=>!r.voices.some(x=>x.id===v.id))];
    const copies=(p.copies??[]).flatMap(c=>{const of=all.find(v=>v.id===c.of);return of?[{...of,id:c.id,name:c.name}]:[];});
    return {...r,voices:[...all,...copies].filter(v=>!p.forgotten?.[v.id]).map(v=>p.names?.[v.id]?{...v,name:p.names[v.id]}:v),assignments:{...r.assignments,...own}};}
   if(args?.action==='assign'){const v=await find(args.voiceId),key=String(args.projectId??'')+':'+String(args.target??'self'),own={...((await prefs())[STUDIO]?.assignments)};
    if(v&&(v.voice.authorization==='built-in'||v.source!==args.voiceId)){own[key]=args.voiceId;await updatePrefs(STUDIO,{assignments:own});return {target:args.target??'self',voiceId:args.voiceId};}
    if(own[key]){delete own[key];await updatePrefs(STUDIO,{assignments:own});}return svc.call(args);}
   if(args?.action==='preview'||args?.action==='speak'){const v=await find(args.voiceId);
    if(v?.engine){
     if((await svc.call({action:'models'})).busy)throw Error('voice_busy');
     let reference;if(v.voice.authorization!=='built-in'){reference=await fs.realpath(path.join(directory,v.source+'.wav'));const parent=await fs.realpath(directory);if(!reference.startsWith(parent+path.sep))throw Error('invalid_reference');}
     const text=String(args.text??require('../src/speech-language.js').sampleSentence(v.voice.language)).slice(0,600);
     const j=await portable.start(STUDIO,{action:'speak',model:v.engine,voiceId:v.source,text,language:args.language??v.voice.language??'en'},reference);
     while(studioJobs.size>=100)studioJobs.delete(studioJobs.keys().next().value);
     studioJobs.set(j.id,{target:args.target??'self',text,quiet:args.preview===false,sessionId:args.sessionId,projectId:args.projectId});return {id:j.id,status:'running'};}
    if(v&&v.source!==args.voiceId)return svc.call({...args,voiceId:v.source});}
   if(args?.action==='job'&&studioJobs.has(args.jobId)){const j=portable.job(STUDIO,args.jobId),meta=studioJobs.get(args.jobId);
    if(j.status==='done'&&!meta.quiet&&!delivered.has(j.id)){delivered.add(j.id);const a=portable.audio(STUDIO,j.id);await generated({data:a.data,duration:j.result?.duration,target:meta.target,text:meta.text},meta.sessionId,meta.projectId);}
    return {id:j.id,status:j.status==='done'?'done':j.status==='failed'?'failed':'running',...(j.status==='done'?{result:{audioId:j.id,duration:j.result?.duration}}:{}),...(j.status==='failed'?{error:j.errorCode??'Voice operation failed.'}:{})};}
   if(args?.action==='audio'&&studioJobs.has(args.audioId))return portable.audio(STUDIO,args.audioId);
   return svc.call(args);}};
 }
 return {call,chatCall,/** The owner whose voice names and choices GenVR shows (set when the owner opens GenVR). */setStudioOwner(id){studioOwner=typeof id==='string'?id:'';},shared(generated){generatedSink=generated;return ensure().then(svc=>studioVoice({...svc,call:args=>service.call(args)},generated));},async isBusy(){if(!service)return false;return portable.isBusy()||(await service.call({action:'models'})).busy===true;},close(){settingUp?.child?.kill('SIGTERM');portable.close();service?.close();jobs.clear();}};
}
module.exports={createVoiceLibrary};
