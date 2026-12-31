require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),sync=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createHash}=require('node:crypto'),{execFileSync}=require('node:child_process');
const V=require('../scripts/voice-python.cjs'),{createPortableVoice}=require('../scripts/portable-voice-host.cjs'),{createVoiceLibrary}=require('../scripts/voice-library-host.cjs');
const {allowedVoiceLibrary,VOICE_LIBRARY_PATH}=require('../src/voice-library-contract.js');
const packageRoot=path.resolve(__dirname,'..');
const temp=async t=>{const d=await fs.mkdtemp(path.join(os.tmpdir(),'girru-voice-python-'));t.after(()=>fs.rm(d,{recursive:true,force:true}));return d;};
test('VOICE-PYTHON-01: every supported system has one pinned Python with an exact size and fingerprint',()=>{
 assert.deepEqual(Object.keys(V.ARCHIVES).sort(),['darwin-arm64','darwin-x64','linux-x64','win32-x64']);
 for(const a of Object.values(V.ARCHIVES)){assert.match(a.sha256,/^[a-f0-9]{64}$/);assert.ok(a.bytes>2e7&&a.bytes<4e7);assert.ok(V.addressOf(a).startsWith('https://github.com/astral-sh/python-build-standalone/releases/download/'));}
 assert.equal(V.archiveFor('win32','ia32'),null);
});
test('a computer without any Python can add every portable engine',async t=>{
 const d=await temp(t),voice=createPortableVoice({packageRoot,env:{PATH:'',AGENT_PLAYER_DATA_DIR:d,DPRO_PORTABLE_VOICES:d}});
 for(const m of await voice.models()){assert.equal(m.runtimeAvailable,false);assert.equal(m.runtimeInstallAvailable,!!V.archiveFor());}
 voice.close();
});
test('other Python settings on the computer never reach the voice programs, and text is UTF-8',()=>{
 assert.deepEqual(V.cleanEnv({PATH:'x',PYTHONHOME:'a',PythonPath:'b',PYTHONIOENCODING:'cp1252',PIP_INDEX_URL:'c',VIRTUAL_ENV:'d'}),{PATH:'x',PYTHONUTF8:'1'});
});
test('a wrong or redirected-away file is refused, nothing stays; the right one is unpacked once',{skip:process.platform==='win32'},async t=>{
 const d=await temp(t),src=path.join(d,'src');await fs.mkdir(path.join(src,'python/bin'),{recursive:true});
 await fs.writeFile(path.join(src,'python/bin/python3'),'#!/bin/sh\nexit 0\n',{mode:0o755});
 execFileSync('tar',['-czf',path.join(d,'p.tgz'),'-C',src,'python']);const body=await fs.readFile(path.join(d,'p.tgz'));
 const archive={triple:'test',bytes:body.length,sha256:createHash('sha256').update(body).digest('hex')},env={PATH:process.env.PATH,GIRRU_VOICE_PYTHON_DIR:path.join(d,'root')};
 let calls=0;const get=async()=>{calls++;return new Response(body);};
 await assert.rejects(V.ensurePython(env,{archive:{...archive,sha256:'0'.repeat(64)},get}));
 await assert.rejects(V.ensurePython(env,{archive,get:async()=>new Response(null,{status:302,headers:{location:'https://example.org/x'}})}));
 await assert.rejects(V.ensurePython(env,{archive,get:async()=>new Response(null,{status:302,headers:{location:'http://github.com/x'}})}));
 assert.deepEqual(await fs.readdir(env.GIRRU_VOICE_PYTHON_DIR),[]);
 calls=0;const [a,b]=await Promise.all([V.ensurePython(env,{archive,get}),V.ensurePython(env,{archive,get})]);
 assert.equal(a,b);assert.ok(sync.existsSync(a));assert.equal(await V.ensurePython(env,{archive,get}),a);assert.equal(calls,1);
});
test('the Apple-chip engines are set up from the page, one job at a time and only for its owner',async t=>{
 for(const model of ['chatterbox-multilingual-v3','voice-design-4bit'])assert.equal(allowedVoiceLibrary('POST',VOICE_LIBRARY_PATH,{action:'install_runtime',model,confirm:true}),true);
 if(!V.appleSupported())return;
 const d=await temp(t);let done;const installApple=()=>new Promise(r=>{done=r;});
 const env={PATH:'',AGENT_PLAYER_DATA_DIR:d,DPRO_GENVR_STATE:d,DPRO_GENVR_VOICES:path.join(d,'v'),DPRO_GENVR_VOICE_MODELS:path.join(d,'m'),DPRO_PORTABLE_VOICES:path.join(d,'p'),GIRRU_APPLE_VOICES:path.join(d,'a')};
 const host=createVoiceLibrary({packageRoot,env,installApple});t.after(()=>host.close());
 const row=async()=>(await host.call('owner')).models.find(m=>m.id==='chatterbox-multilingual-v3');
 assert.deepEqual([(await row()).runtimeAvailable,(await row()).runtimeInstallAvailable],[false,true]);
 const job=await host.call('owner',{action:'install_runtime',model:'chatterbox-multilingual-v3',confirm:true});assert.equal(job.status,'running');
 await assert.rejects(host.call('owner',{action:'install_runtime',model:'voice-design-4bit',confirm:true}),/voice_busy/);
 await assert.rejects(host.call('other',{action:'job',jobId:job.id}),/forbidden/);
 await fs.mkdir(path.join(d,'a/runtime/bin'),{recursive:true});await fs.writeFile(path.join(d,'a/runtime/bin/python'),'');await fs.writeFile(path.join(d,'a/runtime/ready.json'),'{}');done();
 let end;for(let i=0;i<100;i++){end=await host.call('owner',{action:'job',jobId:job.id});if(end.status!=='running')break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(end.status,'done');assert.equal((await row()).runtimeAvailable,true);
});
test('Chatterbox without the part its new Python no longer brings asks for its setup again; a working one stays',async t=>{
 const d=await temp(t),win=process.platform==='win32',dir=path.join(d,'chatterbox-torch'),site=path.join(dir,'runtime',win?'Lib':'lib/python3.12','site-packages');
 await fs.mkdir(path.join(dir,'runtime',win?'Scripts':'bin'),{recursive:true});await fs.mkdir(site,{recursive:true});
 await fs.writeFile(path.join(dir,'runtime',win?'Scripts/python.exe':'bin/python'),'');await fs.writeFile(path.join(dir,'runtime-ready.json'),JSON.stringify({packages:['chatterbox-tts==0.1.7']}));
 const voice=createPortableVoice({packageRoot,env:{PATH:'',AGENT_PLAYER_DATA_DIR:d,DPRO_PORTABLE_VOICES:d}}),ready=async()=>(await voice.models()).find(m=>m.id==='chatterbox-torch').runtimeAvailable;
 assert.equal(await ready(),false);await fs.mkdir(path.join(site,'pkg_resources'));assert.equal(await ready(),true);voice.close();
});
