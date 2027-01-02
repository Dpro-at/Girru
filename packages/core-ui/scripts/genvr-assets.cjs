'use strict';
/** Serve reviewed SDK bytes; never turn its asset paths into a general file server. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {PIN}=require('./genvr-runtime-path.cjs');
const VERSION=PIN.version,SHA256=PIN.archiveSha256;
const CSP="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; media-src 'self' blob:; connect-src 'self' blob:; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm','.json':'application/json','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.ogg':'audio/ogg','.wav':'audio/wav','.mp3':'audio/mpeg','.glb':'model/gltf-binary'};
function readAsset(file,limit=128*1024*1024){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0)|(fs.constants.O_NONBLOCK??0));
 try{const stat=fs.fstatSync(fd);if(!stat.isFile()||stat.size>limit)throw Error();const data=Buffer.alloc(stat.size+1);let used=0;while(used<data.length){const n=fs.readSync(fd,data,used,data.length-used,null);if(!n)break;used+=n;}if(used>stat.size)throw Error();return data.subarray(0,used);}finally{fs.closeSync(fd);}
}
/** One world without the Studio: Live Wallpapers (the desktop, choosing the view) and Walk. The cover shows until the first picture is drawn. */
const worldPage=cover=>`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GenVR</title><style>html,body,#world{margin:0;position:fixed;inset:0;overflow:hidden;background:#120c1d}body{touch-action:none;user-select:none}#cover{position:fixed;inset:0;inline-size:100%;block-size:100%;object-fit:cover;transition:opacity .8s}body[data-ready] #cover{opacity:0}#world canvas{display:block}</style><body><div id="world"></div>${cover?`<img id="cover" src="${cover}" alt="">`:''}<script type="module" src="/genvr/wallpaper-host.js"></script></body></html>`;
function createGenVRAssets(root,studioToken=()=>null,options={}){
 let manifest;try{manifest=JSON.parse(fs.readFileSync(path.join(root,'vendor/genvr/manifest.json')));if(manifest.version!==VERSION||manifest.archiveSha256!==SHA256)manifest=null;}catch{manifest=null;}
 let packageDir=path.resolve(root,'vendor/genvr/package');
 if(Object.hasOwn(options,'runtime')){manifest=options.runtime?.manifest??null;packageDir=options.runtime?.packageDir??null;}
 return function serve(req,res,pathname){
  // Only serve the 59 pinned images. Never expose the Downloads directory.
  const cover = /^\/create\/looks\/([a-z0-9-]{1,60})\.webp$/.exec(pathname);
  if (cover && manifest && options.dataDir) {
   const expected = require('./genvr-look-covers.cjs')[cover[1]];
   if (typeof expected !== 'string') return false;
   if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405);res.end();return true;}
   try {
    const file = path.join(fs.realpathSync(options.dataDir),'downloads','genvr-look-covers','files','create','looks',cover[1]+'.webp');
    if (fs.realpathSync(file)!==file) throw Error();
    const data = readAsset(file,128*1024);
    if (crypto.createHash('sha256').update(data).digest('hex')!==expected) throw Error();
    res.writeHead(200,{'Content-Type':'image/webp','Content-Length':data.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(req.method==='HEAD'?undefined:data);
   } catch {res.writeHead(404,{'Cache-Control':'no-store'});res.end();}
   return true;
  }
  const shell=pathname==='/genvr/studio.html'||pathname==='/genvr/avatar.html'||pathname==='/genvr/market.html',host=pathname==='/genvr/host.js'||pathname==='/genvr/avatar-host.js'||pathname==='/genvr/market-host.js'||pathname==='/genvr/wallpaper-host.js'||pathname==='/genvr/painted-room.js';
  const name=pathname.startsWith('/genvr/dist/')?pathname.slice('/genvr/'.length):'dist/studio-assets'+pathname;
  if(!shell&&!host&&!manifest?.files?.[name])return false;
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return true;}
  try{
   if(!manifest)throw Error();let data;
   if(shell){const token=studioToken();data=Buffer.from('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GenVR Studio</title>'+(token&&/^[a-f0-9]{64}$/.test(token)?'<meta name="genvr-studio-token" content="'+token+'">':'')+'<link rel="stylesheet" href="/genvr/dist/studio.css"><body>'+(pathname==='/genvr/avatar.html'?'<div id="avatar" style="position:fixed;inset:0"></div><script type="module" src="/genvr/avatar-host.js"></script>':pathname==='/genvr/market.html'?'<div id="market"></div><script type="module" src="/genvr/market-host.js"></script>':'<div id="studio"></div><script type="module" src="/genvr/host.js"></script>')+'</body></html>');res.setHeader('Content-Security-Policy',CSP);res.setHeader('X-Frame-Options','SAMEORIGIN');}
   else if(host)data=fs.readFileSync(path.join(__dirname,pathname==='/genvr/avatar-host.js'?'genvr-avatar-host.js':pathname==='/genvr/market-host.js'?'genvr-market-host.js':pathname==='/genvr/wallpaper-host.js'?'genvr-wallpaper-host.js':pathname==='/genvr/painted-room.js'?'genvr-painted-room.js':'genvr-host.js'));
   else{if(!packageDir||name.split('/').some(part=>!part||part==='..'||part==='.')||name.includes('\\'))throw Error();const base=packageDir;const file=path.resolve(base,name);if(!file.startsWith(base+path.sep)||fs.realpathSync(file)!==file)throw Error();data=readAsset(file);if(crypto.createHash('sha256').update(data).digest('hex')!==manifest.files[name])throw Error();}
   // The sandbox has an opaque origin. Serve its verified script inline under a single digest
   // so that no cross-site subresource has to pass the application's same-origin gate.
   if(pathname==='/live/frame.html'){
    const scriptName='dist/studio-assets/live/frame.js',file=path.resolve(packageDir,scriptName);
    if(fs.realpathSync(file)!==file)throw Error();
    const bytes=readAsset(file);
    if(crypto.createHash('sha256').update(bytes).digest('hex')!==manifest.files[scriptName])throw Error();
    const source=bytes.toString('utf8').replace(/\r\n?/g,'\n');
    if(/<\/script/i.test(source))throw Error();
    const digest=crypto.createHash('sha256').update(source).digest('base64');
    const policy="default-src 'none'; script-src 'sha256-"+digest+"'; style-src 'unsafe-inline'; img-src data: blob:; media-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'";
    data=Buffer.from(data.toString('utf8').replace("script-src 'self'","script-src 'sha256-"+digest+"'").replace('<script src="frame.js"></script>',()=>'<script>'+source+'</script>'));
    res.setHeader('Content-Security-Policy',policy+"; frame-ancestors 'self'");
   }
   res.writeHead(200,{'Content-Type':shell?'text/html; charset=utf-8':host?'text/javascript; charset=utf-8':types[path.extname(name)]??'application/octet-stream','Content-Length':data.length});res.end(req.method==='HEAD'?undefined:data);
  }catch{res.writeHead(503,{'Content-Type':'text/plain'});res.end('GenVR is not available. Open its page in the Girru Store.');}return true;
 };
}
module.exports={worldPage,WORLD_CSP:CSP,createGenVRAssets};
