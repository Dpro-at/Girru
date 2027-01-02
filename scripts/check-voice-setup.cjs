#!/usr/bin/env node
'use strict';
// Sets the voice engines up as on a new computer and speaks one sentence with each: own empty folder, no Python on
// the PATH. Uses the network (the pinned Python, the engines' packages and models). Run: node scripts/check-voice-setup.cjs [engine…]
// "engine:program" checks only its program, without the large model.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const packageRoot=path.join(__dirname,'..','packages','core-ui');
const {createVoiceLibrary}=require(path.join(packageRoot,'scripts','voice-library-host.cjs'));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'girru-voice-setup-')),at=name=>path.join(root,name);
const env={...process.env,AGENT_PLAYER_DATA_DIR:at('data'),DPRO_GENVR_STATE:at('state'),DPRO_GENVR_VOICES:at('voices'),DPRO_GENVR_VOICE_MODELS:at('models'),DPRO_PORTABLE_VOICES:at('portable'),GIRRU_VOICE_PYTHON_DIR:at('python'),GIRRU_APPLE_VOICES:at('apple')};
for(const k of Object.keys(env))if(/^(path|dpro_voice_python|genvr_voice_python)$/i.test(k))delete env[k];
env.PATH=process.platform==='win32'?path.join(process.env.SystemRoot||'C:\\Windows','System32'):'/usr/bin:/bin';
const lib=createVoiceLibrary({packageRoot,env}),SAY={en:'Hello, this is a test.',ar:'مرحبا، هذا اختبار.'};
async function finish(job){while(job.status==='running'){await new Promise(r=>setTimeout(r,500));job=await lib.call('check',{action:'job',jobId:job.id});}if(job.status!=='done')throw Error(job.errorCode||'failed');return job.result;}
(async()=>{
 let bad=0;const list=process.argv.slice(2);
 for(const item of list.length?list:['kitten-nano','piper-voices','supertonic-3']){
  const [model,only]=item.split(':'),started=Date.now();let step='program';
  try{
   await finish(await lib.call('check',{action:'install_runtime',model,confirm:true}));
   if(only!=='program'){
    step='model';await finish(await lib.call('check',{action:'install',model,confirm:true}));
    step='speak';const voices=(await lib.call('check')).voices.filter(v=>v.model===model);
    for(const language of ['en','ar']){const voice=voices.find(v=>v.language===language);if(voice)await finish(await lib.call('check',{action:'speak',voiceId:voice.id,language,text:SAY[language]}));}
    if(!voices.length)throw Error('no voice');
   }
   console.log(`ok   ${item} (${Math.round((Date.now()-started)/1000)} s)`);
  }catch(e){bad++;console.log(`FAIL ${item}: ${step}: ${e.message}`);}
 }
 lib.close();fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:500});process.exit(bad?1:0);
})();
