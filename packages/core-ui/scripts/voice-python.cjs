'use strict';
// VOICE-PYTHON-01: the voice engines run on Python. Girru brings its own copy, so an engine never depends on
// the Python that happens to be on this computer (none on most Windows PCs, 3.9 with Apple's tools, too new elsewhere).
// One pinned version per system: exact address, size and SHA-256. Nothing is unpacked before the check.
const fs=require('node:fs/promises'),sync=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process'),{createHash,randomUUID}=require('node:crypto');
const VERSION='3.12.16',BUILD='20261215';
const BASE=`https://github.com/astral-sh/python-build-standalone/releases/download/${BUILD}/`;
const ARCHIVES={
 'darwin-arm64':{triple:'aarch64-apple-darwin',bytes:22754654,sha256:'608715a9847420a9928bdf8d2fb8138b85fdd688880a5f957c25513160597255'},
 'darwin-x64':{triple:'x86_64-apple-darwin',bytes:22298272,sha256:'c6383b7e07bfda82bde259e716b1a66b57e794601bc883c4a60a14d5685fa995'},
 'win32-x64':{triple:'x86_64-pc-windows-msvc',bytes:22404750,sha256:'51ce1061f62891598a63d3adefd55d4e6381ac82f2d2dbc7fe352511789831da'},
 'linux-x64':{triple:'x86_64-unknown-linux-gnu',bytes:31010528,sha256:'482ab7e324d42b0701f9ae88a8a86e9591b84a9a89d69e91d760796474609aad'},
};
const HOSTS=['github.com','release-assets.githubusercontent.com'];
const fail=code=>Object.assign(Error(code),{code});
const archiveFor=(platform=process.platform,arch=process.arch)=>ARCHIVES[`${platform}-${arch}`]??null;
const addressOf=a=>`${BASE}cpython-${VERSION}%2B${BUILD}-${a.triple}-install_only_stripped.tar.gz`;
const pythonRoot=env=>path.resolve(env.GIRRU_VOICE_PYTHON_DIR||path.join(os.homedir(),'.genvr/python'));
const inVenv=dir=>path.join(dir,process.platform==='win32'?'Scripts/python.exe':'bin/python');
const programOf=dir=>path.join(dir,'python',process.platform==='win32'?'python.exe':'bin/python3');

/** The environment for Python programs: no settings of another Python on this computer, and UTF-8 everywhere
 * (Windows would read the text to speak in its old local encoding, which breaks Arabic and folder names). */
function cleanEnv(env){const out={...env};for(const k of Object.keys(out))if(/^(PYTHON(HOME|PATH|STARTUP|USERBASE|IOENCODING|UTF8)|PIP_.*|VIRTUAL_ENV|__PYVENV_LAUNCHER__)$/i.test(k))delete out[k];out.PYTHONUTF8='1';return out;}

function runProgram(file,args,{env=process.env,timeout=1800000,track}={}){return new Promise((resolve,reject)=>{
 const child=spawn(file,args,{env:cleanEnv(env),stdio:['ignore','ignore','pipe'],windowsHide:true});track?.(child);let err='';
 const timer=setTimeout(()=>child.kill('SIGKILL'),timeout);
 child.stderr.on('data',v=>{err=(err+v).slice(-4000);});
 child.once('error',e=>{clearTimeout(timer);reject(e);});
 child.once('close',code=>{clearTimeout(timer);code===0?resolve():reject(fail(/No space left|not enough space|Errno 28/i.test(err)?'disk_space':'voice_failed'));});
});}

/** Gets the pinned file: https and the publisher's hosts only, stops when nothing comes for a minute. */
async function download(url,file,archive,get){
 const stalled=new AbortController();let timer;const alive=()=>{clearTimeout(timer);timer=setTimeout(()=>stalled.abort(),60000);};alive();
 const out=await fs.open(file,'wx',0o600);
 try{
  let at=url,response;
  for(let hop=0;;hop++){
   const u=new URL(at);if(hop>4||u.protocol!=='https:'||!HOSTS.includes(u.hostname))throw fail('voice_failed');
   response=await get(at,{redirect:'manual',signal:stalled.signal});
   if(response.status>=300&&response.status<400&&response.headers.get('location')){await response.body?.cancel();at=new URL(response.headers.get('location'),at).href;continue;}
   break;
  }
  if(!response.ok||!response.body)throw fail('voice_failed');
  const hash=createHash('sha256');let size=0;
  for await(const chunk of response.body){alive();size+=chunk.length;if(size>archive.bytes)throw fail('voice_failed');hash.update(chunk);await out.writeFile(chunk);}
  if(size!==archive.bytes||hash.digest('hex')!==archive.sha256)throw fail('voice_failed');
 }catch(e){throw e.code==='ENOSPC'?fail('disk_space'):e;}
 finally{clearTimeout(timer);await out.close();}
}

let getting=null;
/** Girru's own Python for voices; the first call downloads it (about 25 MB), later calls find it. */
function ensurePython(env=process.env,{get=fetch,archive=archiveFor(),track}={}){
 if(!archive)return Promise.reject(fail('runtime_missing'));
 const root=pythonRoot(env),dir=path.join(root,`${VERSION}-${BUILD}`),program=programOf(dir);
 if(sync.existsSync(path.join(dir,'ready.json'))&&sync.existsSync(program))return Promise.resolve(program);
 return getting??=(async()=>{
  await fs.mkdir(root,{recursive:true,mode:0o700});
  const work=path.join(root,'.incoming-'+randomUUID()),file=path.join(work,'python.tar.gz');
  await fs.mkdir(work,{mode:0o700});
  try{
   await download(addressOf(archive),file,archive,get);
   // tar comes with macOS, Linux and Windows 10 or later. By full path on Windows: another tar there may not read C:\ paths.
   await runProgram(process.platform==='win32'?path.join(env.SystemRoot||env.SYSTEMROOT||'C:\\Windows','System32/tar.exe'):'tar',['-xzf',file,'-C',work],{env,timeout:300000,track});
   await runProgram(programOf(work),['-c','import ssl, venv, ensurepip'],{env,timeout:120000,track});
   await fs.unlink(file);await fs.writeFile(path.join(work,'ready.json'),JSON.stringify({version:VERSION,build:BUILD,sha256:archive.sha256}));
   await fs.rm(dir,{recursive:true,force:true});await fs.rename(work,dir);
   return program;
  }finally{await fs.rm(work,{recursive:true,force:true});}
 })().finally(()=>{getting=null;});
}

// ---- Apple chip engines (Natural voice, Voice designer): one shared program folder ----
const appleRoot=env=>path.resolve(env.GIRRU_APPLE_VOICES||path.join(os.homedir(),'.genvr/apple-voices'));
const appleRequirements=packageRoot=>path.join(packageRoot,'scripts/voice-engine/voice-requirements.txt');
const appleSupported=(platform=process.platform,arch=process.arch)=>platform==='darwin'&&arch==='arm64';
/** The finished Apple-chip voice program, or undefined. Finished = ready.json was written last. */
function applePython(env=process.env){const dir=path.join(appleRoot(env),'runtime'),p=inVenv(dir);return sync.existsSync(path.join(dir,'ready.json'))&&sync.existsSync(p)?p:undefined;}
async function installApple(packageRoot,env=process.env,{python=ensurePython,run=runProgram,track}={}){
 const base=await python(env,{track}),dir=path.join(appleRoot(env),'runtime');
 await fs.mkdir(appleRoot(env),{recursive:true,mode:0o700});
 await run(base,['-m','venv','--clear',dir],{env,track});
 await run(inVenv(dir),['-m','pip','install','--disable-pip-version-check','--no-input','--no-cache-dir','-r',appleRequirements(packageRoot)],{env,track});
 await run(inVenv(dir),['-c','import mlx_audio'],{env,track});
 await fs.writeFile(path.join(dir,'ready.json'),JSON.stringify({requirements:createHash('sha256').update(await fs.readFile(appleRequirements(packageRoot))).digest('hex')}));
 return inVenv(dir);
}
module.exports={VERSION,ARCHIVES,archiveFor,addressOf,ensurePython,cleanEnv,appleSupported,applePython,installApple};
