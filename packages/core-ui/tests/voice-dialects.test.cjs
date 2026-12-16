// VOICE-DIALECTS-01: Arabic dialects (Voice Lab adapters) on the Multilingual voice.
require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const dialects=require('../scripts/voice-dialects.cjs');
const {createChatVoice}=require('../scripts/chat-voice-host.cjs');
const {allowedVoiceLibrary,voiceLibraryResponse,VOICE_DIALECTS,VOICE_LIBRARY_PATH}=require('../src/voice-library-contract.js');
const voiceLibraryRequest=b=>allowedVoiceLibrary('POST',VOICE_LIBRARY_PATH,b);
const {turnVoiceSetup}=require('../src/turns.ts');
const id='22222222-2222-4222-8222-222222222222';
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'girru-dialect-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const directory=path.join(root,'voices');await fs.mkdir(path.join(directory,'dialects'),{recursive:true});await fs.mkdir(path.join(root,'scripts'));
 await fs.writeFile(path.join(root,'scripts/chat-voice-worker.py'),'fixture');await fs.writeFile(path.join(directory,'chatterbox-multilingual-v3.installed.json'),'{}');
 await fs.writeFile(path.join(directory,'library.json'),JSON.stringify({voices:[{id,name:'Synthetic',language:'ar',model:'chatterbox-multilingual-v3',authorization:'synthetic-design'}]}));
 await fs.writeFile(path.join(directory,id+'.wav'),'reference');
 await fs.writeFile(path.join(directory,'dialects','ar-iq.safetensors'),'adapter');
 await fs.writeFile(path.join(root,'outside.safetensors'),'x');await fs.symlink(path.join(root,'outside.safetensors'),path.join(directory,'dialects','ar-sa.safetensors'));
 return {root,directory};
}
test('only known, installed dialect files inside the folder are used',async t=>{
 const {directory}=await fixture(t);
 assert.deepEqual((await dialects.installedDialects(directory)).map(d=>d.id),['ar-iq']);
 assert.equal(await dialects.dialectFile(directory,'../outside'),null);
 assert.equal(await dialects.dialectFile(directory,'ar-sa'),null,'a link out of the folder is refused');
 assert.match(await dialects.dialectFile(directory,'ar-iq'),/ar-iq\.safetensors$/);
 assert.deepEqual([...VOICE_DIALECTS],dialects.DIALECTS.map(d=>d.id));
});
test('an Arabic reply speaks the owner dialect; another language or an unknown dialect does not',async t=>{
 const {directory}=await fixture(t);
 await fs.writeFile(path.join(directory,'girru-settings.json'),JSON.stringify({a:{dialect:'ar-iq'}}));
 const sent=[];const {EventEmitter}=require('node:events');
 const service=createChatVoice({packageRoot:path.dirname(directory),env:{DPRO_GENVR_VOICES:directory,GENVR_VOICE_PYTHON:process.execPath},spawnWorker:()=>{const c=new EventEmitter();c.stdin=new EventEmitter();c.stdin.end=s=>{sent.push(JSON.parse(s));setImmediate(()=>c.emit('close',1));};c.kill=()=>{};return c;}});
 t.after(()=>service.close());
 const once=async body=>{await service.call('a',body);await new Promise(r=>setTimeout(r,20));return sent.at(-1);};
 assert.match((await once({action:'speak',text:'هلو',language:'ar',voiceId:id})).adapter,/ar-iq\.safetensors$/);
 assert.equal((await once({action:'speak',text:'hi',language:'en',voiceId:id})).adapter,undefined);
 assert.equal((await once({action:'speak',text:'هلو',language:'ar',voiceId:id,dialect:''})).adapter,undefined);
 await assert.rejects(service.call('a',{action:'speak',text:'هلو',language:'ar',voiceId:id,dialect:'xx'}),e=>e.code==='invalid_input');
});
test('the voice page and the agent card carry the dialect choice',()=>{
 assert.equal(voiceLibraryRequest({action:'dialect',dialect:'ar-iq'}),true);
 assert.equal(voiceLibraryRequest({action:'dialect',dialect:''}),true);
 assert.equal(voiceLibraryRequest({action:'dialect',dialect:'ar-xx'}),false);
 const r=voiceLibraryResponse(200,{voices:[],models:[],dialects:[{id:'ar-iq',language:'ar',name:'Iraqi Arabic'},{id:'zz',language:'ar',name:'Bad'}],dialect:'ar-iq'});
 assert.deepEqual(r.dialects,[{id:'ar-iq',language:'ar',name:'Iraqi Arabic'}]);assert.equal(r.dialect,'ar-iq');
 const parts=[{kind:'tools',calls:[{name:'voice_setup',output:'Card shown.\n- [dialect:ar-iq] use'}]}];
 assert.deepEqual({...turnVoiceSetup(parts)},{kind:'dialect',id:'ar-iq',change:'use'});
 assert.equal(turnVoiceSetup([{kind:'tools',calls:[{name:'voice_setup',output:'- [dialect:ar-iq] download'}]}]),null);
 const page=require('node:fs').readFileSync(path.join(__dirname,'../src/VoiceSettings.tsx'),'utf8');
 assert.match(page,/request\(\{action:'dialect',dialect:d\.id\}\)/);
 assert.match(page,/action:'speak',voiceId:v\.id,language:'ar',text:DIALECT_SAMPLES\[dialect\]/);
 const {allowedChatVoice,CHAT_VOICE_PATH}=require('../src/chat-voice-contract.js');
 const vid='22222222-2222-4222-8222-222222222222',ok=b=>allowedChatVoice('POST',CHAT_VOICE_PATH,b);
 assert.equal(ok({action:'speak',voiceId:vid,language:'ar',text:'هلو',dialect:'ar-iq'}),true);
 assert.equal(ok({action:'speak',voiceId:vid,language:'ar',text:'هلو',dialect:''}),true);
 assert.equal(ok({action:'speak',voiceId:vid,language:'ar',text:'هلو',dialect:'../x'}),false);
 const {DIALECT_SAMPLES}=require('../src/voice-library-contract.js');
 for(const d of dialects.DIALECTS)assert.ok(DIALECT_SAMPLES[d.id],'a sentence for '+d.id);
});
