// CHAT-VOICE-01: voice messages in a chat — the narrow browser contract and the joined spoken answer.
require('./load.cjs');
const {test}=require('node:test'), assert=require('node:assert/strict');
const {allowedConversation,conversationResponse,conversationPath}=require('../src/conversation-contract.js');
const {allowed}=require('../scripts/application-server.cjs');
const {joinWav,readWav,waveBars}=require('../src/wav-join.js');
const chat='11111111-2222-4333-8444-555555555555', vid='a'.repeat(32);
const voices=`/api/chat/conversations/${chat}/voice`;

test('voice routes accept only a recording of this chat and no paths',()=>{
 assert.deepEqual(conversationPath(voices),{kind:'voices',id:chat});
 assert.deepEqual(conversationPath(`${voices}/${vid}`),{kind:'voice',id:chat,voice:vid});
 assert.equal(conversationPath(`${voices}/../../keys`),null);
 const ok={data:'GkXfo0AAAA==',seconds:3};
 for(const check of [allowedConversation,allowed]){
  assert.equal(check('POST',voices,ok),true);
  assert.equal(check('POST',voices,{...ok,runId:'run-12345678'}),true);
  assert.equal(check('POST',voices,{...ok,path:'/tmp/x'}),false);
  assert.equal(check('POST',voices,{...ok,seconds:181}),false);
  assert.equal(check('POST',voices,{...ok,data:'not base64!'}),false);
  assert.equal(check('POST',voices,{...ok,runId:'run-12345678',messageId:chat}),false);
  assert.equal(check('GET',`${voices}/${vid}`,undefined),true);
 }
 const runs=`/api/chat/conversations/${chat}/runs`;
 assert.equal(allowedConversation('POST',runs,{runId:'run-12345678',message:'hi',voice:vid}),true);
 assert.equal(allowedConversation('POST',runs,{runId:'run-12345678',message:'hi',voice:'../x'}),false);
});

test('voice responses keep only the expected fields',()=>{
 const r=conversationResponse(voices,201,{voice:{id:vid,type:'audio/webm',seconds:3,from:'owner',extra:'/secret'},text:'hello',sttError:'stt_missing',leak:1});
 assert.deepEqual(r,{voice:{id:vid,type:'audio/webm',seconds:3,from:'owner'},text:'hello',sttError:'stt_missing'});
 assert.throws(()=>conversationResponse(voices,201,{voice:{id:'x',type:'audio/webm'}}));
 const g=conversationResponse(`${voices}/${vid}`,200,{voice:{id:vid,type:'audio/wav',seconds:1,from:'agent',data:'UklGRg=='}});
 assert.equal(g.voice.from,'agent');
 assert.throws(()=>conversationResponse(`${voices}/${vid}`,200,{voice:{id:vid,type:'text/html',seconds:1,from:'agent',data:'PGgxPg=='}}));
});

const wav=(samples,rate=24000)=>{const b=new Uint8Array(44+samples*2),v=new DataView(b.buffer);const put=(at,s)=>{for(let i=0;i<s.length;i++)b[at+i]=s.charCodeAt(i);};
 put(0,'RIFF');v.setUint32(4,36+samples*2,true);put(8,'WAVE');put(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,rate,true);v.setUint32(28,rate*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);put(36,'data');v.setUint32(40,samples*2,true);
 for(let i=0;i<samples;i++)v.setInt16(44+i*2,i%100,true);return b;};

test('spoken pieces join into one WAV; different formats are refused',()=>{
 const out=joinWav([wav(24000),wav(12000)]);
 assert.ok(out);assert.equal(out.seconds,1.5);
 const info=readWav(out.bytes);assert.equal(info.rate,24000);assert.equal(info.data.length,36000*2);
 assert.equal(joinWav([wav(100),wav(100,16000)]),null);
 assert.equal(joinWav([]),null);
 assert.equal(readWav(new Uint8Array(10)),null);
 assert.deepEqual(waveBars('x'),waveBars('x'));assert.equal(waveBars('x').length,36);
});

test('an answer whose agent called reply_with_voice is spoken like an answer to a voice message, and the call is not shown as a step',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const voice=fs.readFileSync(path.join(__dirname,'../src/ChatVoice.tsx'),'utf8');
 assert.match(voice,/const askedByVoice=\(t:Turn,turns:readonly Turn\[\]\)=>askedByOwnerVoice\(t,turns\)\|\|\(!!t\.runId&&calledVoiceTool\(t\)\)/);
 assert.match(voice,/reply_with_voice\$\/\.test\(c\.name\)/);
 const turns=fs.readFileSync(path.join(__dirname,'../src/turns.ts'),'utf8');
 assert.match(turns,/c\.name !== PLAN_TOOL && c\.name !== VOICE_TOOL/);
});

test('the state of an answer\'s voice sits under that answer, never in the composer buttons',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const voice=fs.readFileSync(path.join(__dirname,'../src/ChatVoice.tsx'),'utf8');
 const view=fs.readFileSync(path.join(__dirname,'../src/ChatView.tsx'),'utf8');
 assert.match(voice,/setVoiceReplyStatus\(t\.runId,\{kind:'making'\}\)/);
 assert.match(voice,/setVoiceReplyStatus\(run,\{kind:'failed',message:/);
 assert.match(voice,/if\(r\.status===409\) throw Object\.assign\(Error\('voice_busy'\),\{busy:true\}\)/);
 assert.match(voice,/if\(\(e as \{busy\?:boolean\}\)\.busy\)\{setVoiceReplyStatus\(run,\{kind:'making'\}\)/);
 assert.doesNotMatch(voice,/chat-voice-state" role="status">\{problem \|\| tr\(phase\)\}/);
 assert.match(view,/!spoken && voiceState && <div className="voice-reply-state"/);
 const en=JSON.parse(fs.readFileSync(path.join(__dirname,'../../../locales/en/chat.json'),'utf8'));
 assert.equal(en.makingTheVoice,'Making the voice…');
});
