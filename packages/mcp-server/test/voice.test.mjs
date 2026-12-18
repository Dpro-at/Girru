import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {workspaceVoiceDefinition,workspaceVoiceTool} from '../src/domains/voice.ts';

const CATALOG={engineId:'chatterbox-multilingual-v3',selectedVoiceId:'atlas',readAloud:false,language:'auto',microphone:'',busy:false,
 voices:[{id:'atlas',name:'Atlas',language:'ar',model:'chatterbox-multilingual-v3',authorization:'synthetic-design'},{id:'me',name:'Me',language:'en',model:'chatterbox-multilingual-v3',authorization:'consented-sample',speaker:{kind:'self'}}],
 forgottenVoices:[],demos:[{id:'d1'}],recordings:[{id:'r1',voiceId:'atlas',text:'hello',duration:2}],
 computer:{platform:'darwin',appleChip:'Apple M6',memoryGB:32,freeGB:6,graphics:null},yourLanguages:['ar','en'],recommendedEngine:'chatterbox-multilingual-v3',
 models:[{id:'supertonic-3',installed:false,runtimeAvailable:false,defaultable:true,fit:{label:'good',missing:[],needsSpace:false},languages:['en'],downloadBytes:1},
  {id:'piper-voices',installed:false,runtimeAvailable:true,defaultable:true,fit:{label:'good',missing:[],needsSpace:false},languages:['en'],downloadBytes:1},
  {id:'voice-design-4bit',installed:false,runtimeAvailable:true,defaultable:false,fit:{label:'good',missing:[],needsSpace:true},languages:['en'],downloadBytes:9}]};
const fixture=(role='owner')=>{const calls=[];return {calls,backend:{request:async(method,path,body)=>{calls.push({method,path,body});
 if(path==='/api/auth/me')return {user:{role,status:'active'}};if(method==='GET')return CATALOG;return {ok:true};}}};};
const posts=calls=>calls.filter(c=>c.method==='POST').map(c=>c.body);

test('agents read voices and engines without changing anything',async()=>{
 const {calls,backend}=fixture();
 const s=await workspaceVoiceTool({operation:'status'},backend);
 assert.equal(s.data.mainAgent.voiceId,'atlas');assert.deepEqual(s.data.voices.map(v=>v.made),['description','recording']);
 const e=await workspaceVoiceTool({operation:'engines'},backend);
 assert.equal(e.data.recommendedEngine,'chatterbox-multilingual-v3');assert.equal(e.data.computer.appleChip,'Apple M6');
 assert.equal(posts(calls).length,0);assert.ok(calls.every(c=>c.path==='/api/auth/me'||c.path==='/api/settings/voice'));
 assert.equal(workspaceVoiceDefinition.inputSchema.additionalProperties,false);
});

test('changes need confirmed:true and the active owner',async()=>{
 const {calls,backend}=fixture();
 await assert.rejects(()=>workspaceVoiceTool({operation:'assign',voiceId:'atlas'},backend),/confirmed/);
 await assert.rejects(()=>workspaceVoiceTool({operation:'assign',voiceId:'atlas',confirmed:true,extra:1},backend),/not used/);
 assert.equal(calls.length,0,'refused before any request');
 const member=fixture('member');
 await assert.rejects(()=>workspaceVoiceTool({operation:'status'},member.backend),/owner/);
 assert.equal(member.calls.length,1);
});

test('every page action maps to the voice library',async()=>{
 const {calls,backend}=fixture();
 const run=a=>workspaceVoiceTool({confirmed:true,...a},backend);
 await run({operation:'assign',voiceId:'atlas'});
 await run({operation:'rename',voiceId:'atlas',name:' Atlas 2 '});
 await run({operation:'forget',voiceId:'atlas'});await run({operation:'restore',voiceId:'atlas'});await run({operation:'duplicate',voiceId:'atlas'});
 await run({operation:'set_languages',languages:['ar','en','ar']});
 await run({operation:'preferences',readAloud:true});
 await run({operation:'microphone',deviceId:'abc'});
 await run({operation:'use_engine',engine:'piper-voices'});
 await run({operation:'remove',engine:'piper-voices'});
 await run({operation:'design',language:'ar',voiceType:'male',text:'مرحبا'});
 await run({operation:'save_design',audioId:'a1',name:'New'});
 await workspaceVoiceTool({operation:'try_sentence',voiceId:'atlas',language:'ar',text:'مرحبا'},backend);
 assert.deepEqual(posts(calls),[
  {action:'assign',voiceId:'atlas'},{action:'rename',voiceId:'atlas',name:'Atlas 2'},{action:'forget',voiceId:'atlas'},{action:'restore',voiceId:'atlas'},{action:'duplicate',voiceId:'atlas'},
  {action:'languages',languages:['ar','en']},{action:'preferences',readAloud:true,language:'auto'},{action:'microphone',deviceId:'abc'},
  {action:'default_engine',model:'piper-voices'},{action:'remove',model:'piper-voices',confirm:true},
  {action:'design',language:'ar',voiceType:'male',description:'',text:'مرحبا'},{action:'save_design',audioId:'a1',name:'New'},
  {action:'speak',voiceId:'atlas',language:'ar',text:'مرحبا'}]);
 await assert.rejects(()=>run({operation:'use_engine',engine:'voice-design-4bit'}));
 await assert.rejects(()=>run({operation:'set_languages',languages:['xx']}));
});

test('download sets up the engine first and respects free space',async()=>{
 const {calls,backend}=fixture();
 await workspaceVoiceTool({operation:'download',engine:'supertonic-3',confirmed:true},backend);
 await workspaceVoiceTool({operation:'download',engine:'piper-voices',confirmed:true},backend);
 await assert.rejects(()=>workspaceVoiceTool({operation:'download',engine:'voice-design-4bit',confirmed:true},backend),/space/);
 assert.deepEqual(posts(calls),[{action:'install_runtime',model:'supertonic-3',confirm:true},{action:'install',model:'piper-voices',confirm:true}]);
});

test('engines listed in Downloads get their files there; terms stay with the owner',async()=>{
 const rows=[{id:'voice-piper-voices',state:'available',licence:{accept:true},accepted:null},{id:'voice-supertonic-3',state:'added',licence:{accept:false}}];
 const calls=[];const backend={request:async(method,path,body)=>{calls.push({method,path,body});if(path==='/api/auth/me')return {user:{role:'owner',status:'active'}};
  if(path==='/api/downloads')return {items:rows};if(method==='GET')return {...CATALOG,models:CATALOG.models.map(m=>({...m,runtimeAvailable:true}))};return {ok:true,state:'downloading',kept:'voice-supertonic-3-1'};}};
 const asked=await workspaceVoiceTool({operation:'download',engine:'piper-voices',confirmed:true},backend);
 assert.equal(asked.data.needsOwner,true);
 rows[0].accepted={at:'x'};
 const added=await workspaceVoiceTool({operation:'download',engine:'piper-voices',confirmed:true},backend);
 assert.equal(added.data.state,'downloading');
 const gone=await workspaceVoiceTool({operation:'remove',engine:'supertonic-3',confirmed:true},backend);
 assert.equal(gone.data.kept,'voice-supertonic-3-1');
 assert.deepEqual(calls.filter(c=>c.method==='POST').map(c=>c.path),['/api/downloads/voice-piper-voices/suggest','/api/downloads/voice-piper-voices/add','/api/downloads/voice-supertonic-3/forget']);
});

test('cloning needs consent, whose voice it is and a real WAV file',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'voice-mcp-'));const wav=join(dir,'me.wav');
 const head=Buffer.alloc(2000);head.write('RIFF',0,'ascii');head.write('WAVE',8,'ascii');await writeFile(wav,head);
 const notWav=join(dir,'x.wav');await writeFile(notWav,Buffer.alloc(2000));
 const {calls,backend}=fixture();
 const base={operation:'clone',audioPath:wav,name:'Me',language:'en',speaker:{kind:'self'},consent:true,confirmed:true};
 await assert.rejects(()=>workspaceVoiceTool({...base,consent:false},backend),/said yes/);
 await assert.rejects(()=>workspaceVoiceTool({...base,speaker:{kind:'other'}},backend),/speaker/);
 await assert.rejects(()=>workspaceVoiceTool({...base,audioPath:'me.wav'},backend),/absolute/);
 await assert.rejects(()=>workspaceVoiceTool({...base,audioPath:notWav},backend),/not a WAV/);
 assert.equal(posts(calls).length,0);
 await workspaceVoiceTool({...base,speaker:{kind:'other',name:' Sara '}},backend);
 const sent=posts(calls)[0];
 assert.equal(sent.action,'clone');assert.equal(sent.consent,true);assert.deepEqual(sent.speaker,{kind:'other',name:'Sara'});
 assert.equal(Buffer.from(sent.audio,'base64').length,2000);
});

test('reply_as_voice speaks an answer only when the owner asks',async()=>{
 const {callTool}=await import('../src/tools.ts');
 const calls=[];const backend={request:async(method,path,body)=>{calls.push({method,path,body});if(path==='/api/auth/me')return {user:{role:'owner',status:'active'}};return {messageId:'m-12345678',voice:{id:'a'.repeat(32),seconds:4.2,from:'agent'}};}};
 const id='11111111-2222-4333-8444-555555555555';
 const refused=await callTool('chats',{operation:'reply_as_voice',id},{backend});assert.equal(refused.isError,true);assert.equal(calls.length,0);
 const out=await callTool('chats',{operation:'reply_as_voice',id,messageId:'m-12345678',confirmed:true},{backend});
 assert.notEqual(out.isError,true);
 assert.deepEqual(calls.at(-1),{method:'POST',path:`/api/chat/conversations/${id}/voice/speak`,body:{messageId:'m-12345678'}});
});
