'use strict';
// VOICE-SETTINGS-02: computer check, engine fit, your languages, rename / forget with undo / duplicate.
require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {allowedVoiceLibrary,VOICE_LIBRARY_PATH,voiceLibraryResponse}=require('../src/voice-library-contract.js');
const {engineFit,recommend,checkComputer}=require('../scripts/voice-fit.cjs');
const {createVoiceLibrary}=require('../scripts/voice-library-host.cjs');
const ok=b=>allowedVoiceLibrary('POST',VOICE_LIBRARY_PATH,b);
const ENGINES=[
 {id:'chatterbox-multilingual-v3',languages:['ar','de','en'],downloadBytes:3.2e9,defaultable:true,compatible:true},
 {id:'chatterbox-torch',languages:['ar','de','en'],downloadBytes:3.2e9,defaultable:true,compatible:true},
 {id:'supertonic-3',languages:['ar','de','en','sl'],downloadBytes:4e8,defaultable:true,compatible:true},
 {id:'piper-voices',languages:['ar','en'],downloadBytes:1.2e8,defaultable:true,compatible:true},
 {id:'kitten-nano',languages:['en'],downloadBytes:2.4e7,defaultable:true,compatible:true},
 {id:'voice-design-4bit',languages:['en','de'],downloadBytes:2.3e9,defaultable:false,compatible:true},
];
const label=(r,id)=>r.models.find(m=>m.id===id).fit.label;
test('a big Apple chip computer gets the natural voice; an engine without one of your languages is never best',()=>{
 const mac={appleChip:'Apple M6',memoryGB:32,graphics:null,freeGB:100};
 const r=recommend(ENGINES,mac,['ar','en']);
 assert.equal(r.recommendedEngine,'chatterbox-multilingual-v3');assert.equal(label(r,'chatterbox-multilingual-v3'),'best');
 assert.equal(label(r,'chatterbox-torch'),'slow');assert.equal(label(r,'kitten-nano'),'no-language');
 assert.deepEqual(r.models.find(m=>m.id==='kitten-nano').fit.missing,['ar']);
 assert.equal(recommend(ENGINES,mac,['sl']).recommendedEngine,'supertonic-3');
});
test('the board rules: older laptop gets Fast voice, Windows without a card gets Compact, an 8 GB Apple chip gets Compact',()=>{
 const notMac=ENGINES.map(m=>m.id.startsWith('chatterbox-multilingual')||m.id==='voice-design-4bit'?{...m,compatible:false}:m);
 const old=recommend(notMac,{appleChip:'',memoryGB:8,graphics:null,freeGB:50},['ar','en']);
 assert.equal(old.recommendedEngine,'piper-voices');assert.equal(label(old,'chatterbox-torch'),'slow');assert.equal(label(old,'chatterbox-multilingual-v3'),'unfit');assert.equal(label(old,'supertonic-3'),'slow');
 assert.equal(recommend(notMac,{appleChip:'',memoryGB:32,graphics:null,freeGB:50},['ar','en']).recommendedEngine,'supertonic-3');
 const small=recommend(ENGINES,{appleChip:'Apple M1',memoryGB:8,graphics:null,freeGB:50},['ar','en']);
 assert.equal(small.recommendedEngine,'supertonic-3');assert.equal(label(small,'chatterbox-multilingual-v3'),'slow');assert.equal(label(small,'voice-design-4bit'),'unfit');
 assert.equal(recommend(ENGINES,{appleChip:'',memoryGB:16,graphics:{name:'GPU',memoryGB:8},freeGB:50},['ar']).recommendedEngine,'chatterbox-torch');
});
test('a download that does not fit on the disk is flagged; an installed engine never is',()=>{
 assert.equal(engineFit(ENGINES[0],{appleChip:'Apple M6',memoryGB:32,freeGB:4},['en']).needsSpace,true);
 assert.equal(engineFit(ENGINES[0],{appleChip:'Apple M6',memoryGB:32,freeGB:6},['en']).needsSpace,false);
 assert.equal(engineFit({...ENGINES[0],installed:true},{appleChip:'Apple M6',memoryGB:32,freeGB:2},['en']).needsSpace,false);
});
test('the computer check reads memory and free space without sending anything anywhere',async()=>{
 const c=await checkComputer({home:os.tmpdir()});assert.ok(c.memoryGB>0);assert.ok(c.freeGB>=0);assert.equal(c.platform,process.platform);
});
test('new actions are strictly shaped',()=>{
 assert.equal(ok({action:'languages',languages:['ar','en']}),true);
 assert.equal(ok({action:'languages',languages:[]}),false);assert.equal(ok({action:'languages',languages:['xx']}),false);
 assert.equal(ok({action:'rename',voiceId:'abc',name:'Luna'}),true);assert.equal(ok({action:'rename',voiceId:'abc',name:' '}),false);
 for(const action of ['forget','restore','duplicate']){assert.equal(ok({action,voiceId:'abc'}),true);assert.equal(ok({action,voiceId:'../x'}),false);assert.equal(ok({action,voiceId:'abc',path:'/tmp'}),false);}
 assert.equal(ok({action:'microphone',deviceId:'a1b2c3'}),true);assert.equal(ok({action:'microphone',deviceId:''}),true);assert.equal(ok({action:'microphone',deviceId:'../x y'}),false);
 const r=voiceLibraryResponse(200,{voices:[],models:[{id:'kitten-nano',fit:{label:'no-language',missing:['ar','zz'],needsSpace:true}}],computer:{platform:'darwin',memoryGB:32,freeGB:7,graphics:null,serial:'X'},yourLanguages:['ar','zz'],recommendedEngine:'supertonic-3'});
 assert.deepEqual(r.models[0].fit,{label:'no-language',missing:['ar'],needsSpace:true});assert.deepEqual(r.yourLanguages,['ar']);assert.equal(r.computer.serial,undefined);assert.equal(r.recommendedEngine,'supertonic-3');
});
test('rename, forget with undo and duplicate stay per owner and never touch the shared voice files',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'girru-voice-s2-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const id='00000000-0000-4000-8000-000000000001';
 await fs.writeFile(path.join(directory,'library.json'),JSON.stringify({voices:[{id,name:'Luna',language:'ar',model:'chatterbox-multilingual-v3',authorization:'synthetic-design'}],assignments:{}}));
 const before=await fs.readFile(path.join(directory,'library.json'),'utf8');
 const portableService={models:async()=>[{id:'supertonic-3',languages:['ar','en'],installed:true,runtimeAvailable:true,compatible:true,defaultable:true}],presets:id=>id==='supertonic-3'?[{id:'supertonic-f1',name:'Supertonic · F1',language:'ar',model:'supertonic-3',authorization:'built-in'}]:[],has:()=>false,owns:()=>false,isBusy:()=>false,close(){}};
 const host=createVoiceLibrary({packageRoot:path.resolve(__dirname,'..'),portableService,env:{DPRO_GENVR_VOICES:directory}});t.after(()=>host.close());
 let s=await host.call('a');assert.deepEqual(s.yourLanguages,['en']);assert.ok(s.computer.memoryGB>0);assert.ok(s.models.every(m=>m.fit));
 await host.call('a',{action:'languages',languages:['ar','en','ar']});assert.deepEqual((await host.call('a')).yourLanguages,['ar','en']);
 await host.call('a',{action:'microphone',deviceId:'mic-2'});assert.equal((await host.call('a')).microphone,'mic-2');assert.equal((await host.call('b')).microphone,'');
 await host.call('a',{action:'rename',voiceId:id,name:'Noor'});assert.equal((await host.call('a')).voices.find(v=>v.id===id).name,'Noor');assert.equal((await host.call('b')).voices.find(v=>v.id===id).name,'Luna');
 await host.call('a',{action:'default_engine',model:'supertonic-3'});await host.call('a',{action:'assign',voiceId:'supertonic-f1'});
 await host.call('a',{action:'forget',voiceId:'supertonic-f1'});s=await host.call('a');
 assert.equal(s.voices.some(v=>v.id==='supertonic-f1'),false);assert.equal(s.selectedVoiceId,'');assert.equal(s.forgottenVoices[0].id,'supertonic-f1');
 await host.call('a',{action:'restore',voiceId:'supertonic-f1'});s=await host.call('a');assert.equal(s.selectedVoiceId,'supertonic-f1');assert.equal(s.forgottenVoices.length,0);
 await assert.rejects(host.call('a',{action:'restore',voiceId:'supertonic-f1'}),/invalid_voice/);
 const {voiceId}=await host.call('a',{action:'duplicate',voiceId:id});s=await host.call('a');
 const copy=s.voices.find(v=>v.id===voiceId);assert.equal(copy.name,'Noor copy');assert.equal(copy.sourceId,id);assert.equal(copy.language,'ar');
 assert.equal((await host.call('b')).voices.some(v=>v.id===voiceId),false);
 assert.equal(await fs.readFile(path.join(directory,'library.json'),'utf8'),before,'the shared GenVR library is unchanged');
});
