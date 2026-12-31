require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {allowedVoiceLibrary,VOICE_LIBRARY_PATH,voiceLibraryResponse}=require('../src/voice-library-contract.js');
const {allowed}=require('../scripts/application-server.cjs');
const {allowedRequest}=require('../src/session.ts');
const {createVoiceLibrary}=require('../scripts/voice-library-host.cjs');
const id='00000000-0000-4000-8000-000000000001';
test('voice management schema requires explicit consent and confirmed model operations; blocks URLs and executable paths',()=>{
 const cases=[{action:'clone',audio:'AAAA',name:'Mine',language:'ar',consent:false},{action:'install',model:'chatterbox-multilingual-v3',confirm:false},{action:'remove',model:'unknown',confirm:true},{action:'preview_demo',demoId:'ar',confirm:true,url:'https://example.invalid/key'},{action:'assign',voiceId:id,projectId:'other'},{action:'preferences',readAloud:true,language:'auto',python:'/tmp/evil'}];
 for(const b of cases){assert.equal(allowedVoiceLibrary('POST',VOICE_LIBRARY_PATH,b),false);assert.equal(allowed('POST',VOICE_LIBRARY_PATH,b),false);assert.equal(allowedRequest('POST',VOICE_LIBRARY_PATH,b),false);}
 assert.equal(allowedVoiceLibrary('POST',VOICE_LIBRARY_PATH,{action:'clone',audio:'AAAA',name:'Mine',language:'ar',consent:true}),true);
 assert.deepEqual(voiceLibraryResponse(503,{code:'voice_failed',error:'/private/path'}),{code:'voice_failed'});
});
test('transferred library persists named synthetic voices, per-owner Main Agent assignment and preferences without model downloads',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'girru-voice-library-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const library={voices:[{id,name:'Saved name',language:'ar',model:'chatterbox-multilingual-v3',authorization:'synthetic-design'}],assignments:{'original-avatar:self':id}};
 await fs.writeFile(path.join(directory,'library.json'),JSON.stringify(library));
 await fs.writeFile(path.join(directory,'chatterbox-multilingual-v3.installed.json'),'{}');
 const python=path.join(directory,'python');await fs.writeFile(python,'fixture');
 const portableService={models:async()=>[{id:'chatterbox-torch',installed:true,runtimeAvailable:true,compatible:true,defaultable:true}],presets:()=>[],has:()=>false,isBusy:()=>false,close(){}};
 const host=createVoiceLibrary({packageRoot:path.resolve(__dirname,'..'),portableService,env:{DPRO_GENVR_VOICES:directory,DPRO_VOICE_PYTHON:python,DPRO_GENVR_STATE:directory}});t.after(()=>host.close());
 let status=await host.call('owner-a');assert.equal(status.voices[0].name,'Saved name');assert.equal(status.selectedVoiceId,'');assert.equal(status.models.length,3);assert.ok(status.demos.length>20);
 if(process.platform!=='darwin'||process.arch!=='arm64')await assert.rejects(host.call('owner-a',{action:'assign',voiceId:id}),/model_missing/);
 await host.call('owner-a',{action:'default_engine',model:'chatterbox-torch'});
 await host.call('owner-a',{action:'assign',voiceId:id});await host.call('owner-a',{action:'preferences',readAloud:true,language:'ar'});
 assert.equal((await host.call('owner-a')).selectedVoiceId,id);assert.equal((await host.call('owner-b')).selectedVoiceId,'');
 const persisted=JSON.parse(await fs.readFile(path.join(directory,'library.json'),'utf8'));assert.equal(persisted.assignments['original-avatar:self'],id);
 const restarted=createVoiceLibrary({packageRoot:path.resolve(__dirname,'..'),portableService,env:{DPRO_GENVR_VOICES:directory}});t.after(()=>restarted.close());status=await restarted.call('owner-a');assert.equal(status.readAloud,true);assert.equal(status.language,'ar');assert.equal(status.selectedVoiceId,id);
 await assert.rejects(host.call('owner-b',{action:'job',jobId:id}),e=>e.code==='forbidden');
});
test('clone stores only valid PCM samples with consent metadata and a chosen name',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'girru-voice-clone-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const host=createVoiceLibrary({packageRoot:path.resolve(__dirname,'..'),env:{DPRO_GENVR_VOICES:directory}});t.after(()=>host.close());
 const wav=Buffer.alloc(44+16000*2*3);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVE',8);wav.write('fmt ',12);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
 const sample={action:'clone',name:'Authorized fixture',language:'ar',audio:wav.toString('base64'),consent:true};
 await assert.rejects(host.call('owner',{...sample,consent:false}));const voice=await host.call('owner',sample);assert.equal(voice.name,'Authorized fixture');assert.ok(voice.consentAt);assert.equal((await host.call('owner')).voices.filter(v=>v.id===voice.id).length,1);
 assert.equal(allowedVoiceLibrary('POST',VOICE_LIBRARY_PATH,{...sample,speaker:{kind:'other',name:'Sara'}}),true);assert.equal(allowedVoiceLibrary('POST',VOICE_LIBRARY_PATH,{...sample,speaker:{kind:'other'}}),false);assert.equal(allowedVoiceLibrary('POST',VOICE_LIBRARY_PATH,{...sample,speaker:{kind:'self',name:'x'}}),false);
 const other=await host.call('owner',{...sample,name:'Friend',speaker:{kind:'other',name:'Sara'}});assert.deepEqual((await host.call('owner')).voices.find(v=>v.id===other.id).speaker,{kind:'other',name:'Sara'});
 const playback=await host.call('owner',{action:'preview',voiceId:voice.id});assert.deepEqual(Buffer.from(playback.data,'base64'),wav);
});

test('explicit Windows Python runtime survives a later launch without environment overrides',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'girru-voice-runtime-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const python=path.join(directory,'python.exe');await fs.writeFile(python,'fixture');
 const {voicePython}=require('../scripts/voice-runtime.cjs');
 assert.equal(voicePython({DPRO_GENVR_STATE:directory,DPRO_VOICE_PYTHON:python}),python);
 assert.equal(voicePython({DPRO_GENVR_STATE:directory}),python);
 assert.equal(voicePython({DPRO_GENVR_STATE:directory,DPRO_VOICE_PYTHON:path.join(directory,'unknown.exe')}),undefined);
});

test('Clone a voice takes recordings from a phone or computer, converted here and kept to 30 seconds',()=>{
 const {VOICE_SAMPLE_ACCEPT,VOICE_SAMPLE_MAX_FILE,sampleNotice}=require('../src/VoiceSettings.tsx');
 for(const ext of ['.wav','.mp3','.m4a','.aac','.ogg','.opus','.flac'])assert.ok(VOICE_SAMPLE_ACCEPT.split(',').includes(ext),ext);
 assert.ok(VOICE_SAMPLE_ACCEPT.includes('audio/*'),'phone pickers offer their recordings');
 assert.equal(VOICE_SAMPLE_MAX_FILE,50*1024*1024);
 assert.match(sampleNotice(2),/shorter than 3 seconds/);
 assert.match(sampleNotice(12),/^Ready\./);
 assert.match(sampleNotice(95),/first 30 seconds/);
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/VoiceSettings.tsx'),'utf8');
 assert.ok(!source.includes('PCM WAV sample'),'no technical words on the page');
 assert.match(source,/new AudioContext\(\{sampleRate:SAMPLE_RATE\}\)/,'converted on this computer');
 // 30 s of mono 16-bit at 24 kHz stays inside the library's sample limit once base64-encoded.
 assert.ok(Math.ceil((44+24000*30*2)/3)*4<=4194304);
});
test('A16d: GenVR Studio also gets the installed engines\' own voices, speaks them through the engine and keeps their avatar choice',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'girru-genvr-voices-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 await fs.writeFile(path.join(directory,'library.json'),JSON.stringify({voices:[{id,name:'Mine',language:'ar',model:'chatterbox-multilingual-v3',authorization:'synthetic-design'}],assignments:{}}));
 const started=[];const preset={id:'supertonic-m1',name:'Supertonic · M1',language:'ar',model:'supertonic-3',authorization:'built-in'};
 const portableService={models:async()=>[{id:'supertonic-3',installed:true},{id:'kitten-nano',installed:false}],presets:m=>m==='supertonic-3'?[preset]:[{id:'kitten-x',model:'kitten-nano',authorization:'built-in'}],
  start:async(owner,input)=>{started.push({owner,...input});return {id:'job-1',status:'running'};},job:()=>({id:'job-1',status:'done',result:{duration:1.5}}),audio:()=>({mime:'audio/wav',data:'UklGRg=='}),has:()=>false,owns:()=>false,isBusy:()=>false,close(){}};
 const host=createVoiceLibrary({packageRoot:path.resolve(__dirname,'..'),portableService,env:{DPRO_GENVR_VOICES:directory,DPRO_VOICE_PYTHON:path.join(directory,'none')}});t.after(()=>host.close());
 const played=[];const studio=await host.shared(async(clip,session,project)=>{played.push({clip,session,project});return {played:true};});
 const list=await studio.call({action:'voices'});
 assert.deepEqual(list.voices.map(v=>v.id),[id,'supertonic-m1'],'installed engines only, saved voices first');
 assert.deepEqual(await studio.call({action:'assign',voiceId:'supertonic-m1',target:'hero',projectId:'space-1'}),{target:'hero',voiceId:'supertonic-m1'});
 assert.equal((await studio.call({action:'voices'})).assignments['space-1:hero'],'supertonic-m1','the choice survives a reload');
 const job=await studio.call({action:'speak',voiceId:'supertonic-m1',target:'hero',projectId:'space-1',text:'Hello',language:'en'});
 assert.deepEqual(job,{id:'job-1',status:'running'});assert.equal(started[0].model,'supertonic-3');assert.equal(started[0].voiceId,'supertonic-m1');assert.equal(started[0].text,'Hello');
 assert.equal((await studio.call({action:'job',jobId:'job-1'})).status,'done');await studio.call({action:'job',jobId:'job-1'});
 assert.equal(played.length,1,'the clip plays once');assert.equal(played[0].clip.target,'hero');assert.equal(played[0].project,'space-1');
 await studio.call({action:'assign',voiceId:id,target:'hero',projectId:'space-1'});
 assert.equal((await studio.call({action:'voices'})).assignments['space-1:hero'],id,'a saved voice replaces the engine voice');
});

test('GenVR shows the owner\'s voices as Settings › Voice does: names, copies, forgotten ones and the installed engines',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'girru-genvr-same-voices-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const gone='22222222-2222-4222-8222-222222222222',copy='copy-1',row=(id,name)=>({id,name,language:'ar',model:'chatterbox-multilingual-v3',authorization:'consented-sample'});
 await fs.writeFile(path.join(directory,'library.json'),JSON.stringify({voices:[row(id,'Voice 1'),row(gone,'Old')],assignments:{}}));
 await fs.writeFile(path.join(directory,id+'.wav'),'RIFF');
 await fs.writeFile(path.join(directory,'girru-settings.json'),JSON.stringify({owner:{names:{[id]:'Mohamed'},copies:[{id:copy,of:'supertonic-m1',name:'My M1'}],forgotten:{[gone]:{at:1}},engineId:'chatterbox-torch'}}));
 const started=[],preset={id:'supertonic-m1',name:'Supertonic · M1',language:'ar',model:'supertonic-3',authorization:'built-in'};
 const portableService={models:async()=>[{id:'supertonic-3',name:'Supertonic',languages:['ar','tr'],installed:true},{id:'chatterbox-torch',name:'Chatterbox',languages:['ar','de'],installed:true},{id:'kitten-nano',languages:['en'],installed:true,runtimeAvailable:false}],presets:m=>m==='supertonic-3'?[preset]:m==='kitten-nano'?[{id:'kitten-x',model:'kitten-nano',authorization:'built-in'}]:[],
  start:async(owner,input,reference)=>{started.push({...input,reference});return {id:'job-'+started.length,status:'running'};},job:(o,j)=>({id:j,status:'done',result:{duration:1}}),audio:()=>({mime:'audio/wav',data:'UklGRg=='}),has:()=>false,owns:m=>m==='chatterbox-torch'||m==='supertonic-3',isBusy:()=>false,close(){}};
 const host=createVoiceLibrary({packageRoot:path.resolve(__dirname,'..'),portableService,env:{DPRO_GENVR_VOICES:directory,DPRO_VOICE_PYTHON:path.join(directory,'none')}});t.after(()=>host.close());
 const played=[];const studio=await host.shared(async clip=>{played.push(clip);});host.setStudioOwner('owner');
 const list=(await studio.call({action:'voices'})).voices;
 assert.deepEqual(list.map(v=>[v.id,v.name]),[[id,'Mohamed'],['supertonic-m1','Supertonic · M1'],[copy,'My M1']]);
 const models=(await studio.call({action:'models'})).models;
 assert.ok(models.some(m=>m.id==='supertonic-3'&&m.languages.includes('tr')),'the engines and their languages');
 assert.ok(!models.some(m=>m.id==='kitten-nano'),'an engine that cannot run yet is not offered');
 await studio.call({action:'speak',voiceId:copy,text:'Merhaba',language:'tr',preview:false});
 assert.equal(started[0].voiceId,'supertonic-m1','a copy speaks with the voice it was made of');assert.equal(started[0].language,'tr');
 const job=await studio.call({action:'speak',voiceId:id,text:'Hallo',language:'de',preview:false});
 assert.equal(started[1].model,'chatterbox-torch','the owner\'s engine speaks a cloned voice');assert.ok(started[1].reference.endsWith(id+'.wav'));
 assert.equal((await studio.call({action:'job',jobId:job.id})).result.audioId,job.id);assert.equal(played.length,0,'a film line is made without playing it');
 assert.equal((await studio.call({action:'audio',audioId:job.id})).data,'UklGRg==');
});
