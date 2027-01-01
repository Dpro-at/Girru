require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {bringVoiceProgram,voiceEngineOf}=require('../src/voice-programs.ts');
test('Downloads brings the program of a voice too, one after the other, and never twice',async()=>{
 assert.equal(voiceEngineOf('voice-kitten-nano'),'kitten-nano');assert.equal(voiceEngineOf('memory-helper'),'');
 const ready=new Set(),asked=[];let running='';
 const client={request:async({body})=>{
  if(!body)return {status:200,body:{models:['a','b','c'].map(id=>({id,runtimeAvailable:ready.has(id),runtimeInstallAvailable:id!=='c'}))}};
  if(body.action==='install_runtime'){assert.equal(running,'','one at a time');running=body.model;asked.push(body.model);return {status:200,body:{id:'job-'+body.model,status:'running'}};}
  ready.add(running);running='';return {status:200,body:{id:body.jobId,status:'done'}};}};
 await Promise.all([bringVoiceProgram(client,'a',1),bringVoiceProgram(client,'b',1),bringVoiceProgram(client,'a',1)]);
 assert.deepEqual(asked,['a','b']);await bringVoiceProgram(client,'a',1);assert.deepEqual(asked,['a','b'],'already there');
 await bringVoiceProgram(client,'c',1);assert.deepEqual(asked,['a','b'],'not possible on this computer');
});
