const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const c=require('../src/wallpapers-contract.js'),{createLiveWallpapers,createWeather,wallpaperAsset}=require('../scripts/live-wallpapers.cjs');
function room(){const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'wp-'))),w=path.join(dir,'wallpapers','a-room');fs.mkdirSync(path.join(w,'moves'),{recursive:true});fs.writeFileSync(path.join(dir,'wallpapers','.on'),'');fs.writeFileSync(path.join(w,'index.html'),'<p>own page of the room</p>');fs.writeFileSync(path.join(w,'player.js'),'1');fs.writeFileSync(path.join(w,'moves','one.png'),'png');fs.writeFileSync(path.join(w,'notes.txt'),'no');fs.writeFileSync(path.join(dir,'secret.json'),'{}');fs.symlinkSync(path.join(dir,'secret.json'),path.join(w,'link.json'));return dir;}
test('only the owner page may ask for the exact wallpaper requests',()=>{
 const p='/api/wallpapers',put=b=>c.allowedWallpapers('PUT',p,b);
 assert.ok(c.allowedWallpapers('GET',p));assert.ok(!c.allowedWallpapers('GET',p,{}));assert.ok(!c.allowedWallpapers('DELETE',p));
 for(const b of [{on:null},{on:'a-room'},{id:'a-room',settings:{real:false,time:'day'}},{id:'a-room',settings:{city:'Baghdad'}},{id:'a-room',settings:{city:null}}])assert.ok(put(b),JSON.stringify(b));
 for(const b of [undefined,{},{on:'../x'},{on:1},{place:'girru'},{id:'a-room'},{settings:{cat:true}},{id:'a-room',settings:{}},{id:'a-room',settings:{cat:'yes'}},{id:'a-room',settings:{city:'Atlantis'}},{id:'a-room',settings:{city:'toString'}},{on:null,extra:1}])assert.ok(!put(b),JSON.stringify(b));
});
const DRAFT='01234567-89ab-4cde-8f01-23456789abcd';
test('making a world, using it and going on after a restart are the only other requests',()=>{
 const p=c.WALLPAPER_WORLDS_PATH,one=c.wallpaperWorldPath(DRAFT),ask=c.allowedWallpapers,spec={title:'Hills',style:'realistic',sizeTier:'compact'},view={position:[0,2,8],target:[0,1,0]},picture='data:image/jpeg;base64,/9j/4AAQ';
 assert.ok(ask('POST',p,spec));assert.ok(ask('POST',p,{...spec,settings:{agents:true,real:false,time:'built'}}));assert.ok(ask('POST',p,{title:'Copy',from:DRAFT}));assert.ok(ask('POST',p,{title:'Den',style:'voxel',room:6}));assert.ok(ask('PUT',one,{use:true,view:{...view,fov:42}}));assert.ok(ask('PUT',one,{use:true}));assert.ok(ask('PUT',one,{use:true,view,picture,settings:{view:'turns'}}));assert.ok(ask('PUT','/api/wallpapers',{resume:true}));
 for(const [m,path,b] of [['GET',p],['POST',p,{}],['POST',p,{...spec,extra:1}],['POST',p,{title:'x',style:'realistic',starter:'valley'}],['POST',p,{...spec,from:DRAFT}],['POST',p,{...spec,room:6}],['POST',p,{title:'x',style:'voxel',room:40}],['POST',p,{title:'x',style:'voxel',room:'6'}],['POST',p,{title:'x',from:'../x'}],['POST',p,{...spec,settings:{me:1}}],['PUT',one,{use:true,view:{...view,fov:0}}],['PUT',one,{}],['PUT',one,{use:false}],['PUT',one,{use:true,view:{position:[0,1]}}],['PUT',one,{use:true,picture:'https://x'}],['DELETE',one],['PUT',p+'/../x',{use:true}],['PUT','/api/wallpapers',{resume:1}]])assert.ok(!ask(m,path,b),m+path+JSON.stringify(b));
});
test('Depth and Frame are off at first, are kept, and take only known values',()=>{
 const s=c.wallpaperSettings({}),put=settings=>c.allowedWallpapers('PUT','/api/wallpapers',{id:'a-room',settings});assert.equal(s.depth,'off');assert.equal(s.frame,false);
 assert.ok(put({depth:'pointer',frame:true}));for(const bad of [{depth:'head'},{depth:true},{frame:'yes'},{frame:null}]){assert.ok(!put(bad),JSON.stringify(bad));const k=Object.keys(bad)[0];assert.equal(c.wallpaperSettings(bad)[k],s[k]);}
 const o=c.wallpaperOptions(c.wallpaperSettings({depth:'pointer',frame:true}));assert.equal(o.depth,'pointer');assert.equal(o.frame,true);
});
test('a painted room can offer Depth alone, without movement and frame',()=>{
 const r=c.wallpapersResponse(200,{wallpapers:[{id:'a-room',name:'A room',settings:['cat','depth']}],worlds:[],state:{on:'a-room',settings:{'a-room':{depth:'pointer'}}}});
 assert.deepEqual(r.wallpapers[0].settings,['cat','depth']);assert.equal(c.wallpaperOptions(r.state.settings['a-room']).depth,'pointer');
});
test('a pressed feature goes to the room only when the page asks',()=>{
 const s=c.wallpaperSettings({}),read=u=>JSON.parse(decodeURIComponent(u.split('#')[1]));assert.deepEqual(read(c.wallpaperPage('a-room',s,['rain',2])).play,['rain',2]);assert.ok(!('play' in read(c.wallpaperPage('a-room',s))));assert.ok(!('play' in c.wallpaperOptions(s)));
});
test('the answer has only known fields and whole settings',()=>{
 const r=c.wallpapersResponse(200,{wallpapers:[{id:'a-room',name:'A room',by:'Me',folder:'/x',settings:['cat','hack'],features:[{id:'tail',group:'pet',name:'Tail',shot:'shots/tail.jpg',setting:'cat',file:'/x'},{id:'x',group:'pet',name:'X',shot:'/etc/x.jpg'}]},{id:'../b',name:'B'}],worlds:[{id:DRAFT,title:'Hills',what:'world',style:'realistic',updatedAt:null,ready:true,document:'x'},{id:'no'}],state:{on:'gone',settings:{'a-room':{cat:false,time:'noon'}}}});
 assert.deepEqual(r.wallpapers,[{id:'a-room',name:'A room',by:'Me',settings:['cat'],features:[{id:'tail',group:'pet',name:'Tail',text:'',shot:'shots/tail.jpg',alt:'',setting:'cat'}],world:false,version:'',cover:true,store:false,takenBack:false}]);
 assert.deepEqual(r.worlds,[{id:DRAFT,title:'Hills',what:'world',style:'realistic',updatedAt:null,ready:true,steps:{now:'plan',done:[]},places:[]}]);
 assert.deepEqual(c.wallpaperWorld({id:DRAFT,title:'Hills',places:['sit','sit','roof',{at:1}]}).places,['sit','sit']);
 assert.deepEqual(r.state.settings[DRAFT],c.DEFAULT_WALLPAPER_SETTINGS,'a world that was not used yet has settings too');
 assert.equal(c.allowedWallpapers('POST','/api/wallpapers/worlds',{world:DRAFT}),true);for(const bad of [{world:'x'},{world:DRAFT,title:'x'}])assert.equal(c.allowedWallpapers('POST','/api/wallpapers/worlds',bad),false);
 assert.deepEqual(c.wallpaperChange({view:'turns',me:true}),{view:'turns',me:true});for(const bad of [null,{},{view:'spins'},{on:'x'}])assert.equal(c.wallpaperChange(bad),null);
 assert.deepEqual(Object.keys(c.wallpapersResponse(201,{world:{id:DRAFT,title:'New',what:'world'},folder:'/secret'})),['world']);
 assert.deepEqual(c.wallpapersResponse(409,{code:'genvr_unavailable',error:'x'}),{code:'genvr_unavailable'});
 assert.equal(r.state.on,null);assert.ok(!('place' in r.state));assert.deepEqual(r.state.settings['a-room'],{...c.DEFAULT_WALLPAPER_SETTINGS,cat:false});
});
test('the city follows the computer until one is chosen, and goes to the room behind the #',()=>{
 const s=c.wallpaperSettings({});assert.equal(c.wallpaperCity(s,'Asia/Baghdad'),'Baghdad');assert.equal(c.wallpaperCity(s,'Europe/Vienna'),'Vienna');assert.equal(c.wallpaperCity(s,'America/New_York'),'New York');assert.equal(c.wallpaperCity(s,'Antarctica/Troll'),'Vienna');assert.equal(c.wallpaperCity({...s,city:'Basra'},'Europe/Vienna'),'Basra');
 const url=c.wallpaperPage('a-room',{...s,city:'Basra'});assert.match(url,/^\/live-wallpapers\/a-room\/index\.html\?in#/);assert.deepEqual(JSON.parse(decodeURIComponent(url.split('#')[1])).city,['Basra','Asia/Baghdad',30.51,47.78]);
});
test('files: only known kinds inside the wallpaper, no links, no way out',async t=>{
 const dir=room();t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 assert.equal(wallpaperAsset(dir,'a-room',['moves','one.png']).type,'image/png');
 for(const [id,parts] of [['a-room',['notes.txt']],['a-room',['link.json']],['a-room',['..','..','secret.json']],['..',['secret.json']],['a-room',['']],['a-room',['.hidden.png']]])assert.equal(wallpaperAsset(dir,id,parts),null,parts.join('/'));
 const asked=[],serve=createLiveWallpapers({dataDir:dir,weather:async city=>{asked.push(city);if(city==='Oslo')throw Error();return {symbol:'rain'};}});
 const server=http.createServer(async(q,s)=>{if(!await serve(q,s,q.url,(code,body)=>{s.statusCode=code;s.end(body?JSON.stringify(body):undefined);})){s.statusCode=418;s.end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());const at=p=>fetch(`http://127.0.0.1:${server.address().port}${p}`);
 const page=await at('/live-wallpapers/a-room/index.html?in');assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'self'/);assert.equal(page.headers.get('x-frame-options'),'SAMEORIGIN');assert.doesNotMatch(await page.text(),/own page/);
 assert.equal((await at('/live-wallpapers/a-room/%2e%2e%2f%2e%2e%2fsecret.json')).status,404);assert.equal((await at('/other')).status,418);
 assert.equal((await (await at('/live-wallpapers/a-room/weather?city=Vienna')).json()).symbol,'rain');assert.equal((await at('/live-wallpapers/a-room/weather?city=Oslo')).status,503);assert.equal((await at('/live-wallpapers/a-room/weather?city=Nowhere')).status,404);assert.deepEqual(asked,['Vienna','Oslo']);
});
test('weather is asked once until it is old, and an error waits',async()=>{
 let now=Date.parse('2026-12-28T12:10:00Z'),asked=0,ok=true;const step=(time,symbol)=>({time,data:{instant:{details:{cloud_area_fraction:9,wind_speed:2,air_temperature:4}},next_1_hours:{summary:{symbol_code:symbol}}}});
 const weather=createWeather({now:()=>now,fetcher:async(url,o)=>{asked++;assert.match(url,/lat=48\.21&lon=16\.37$/);assert.match(o.headers['User-Agent'],/girru\.dev/);if(!ok)throw Error('offline');return {status:200,ok:true,headers:new Headers({expires:'Mon, 28 Dec 2026 12:40:00 GMT'}),json:async()=>({properties:{timeseries:[step('2026-12-28T12:00:00Z','rain'),step('2026-12-28T13:00:00Z','snow')]}})};}});
 assert.equal((await weather('Vienna')).symbol,'rain');await weather('Vienna');assert.equal(asked,1);
 now+=60*60000;ok=false;assert.equal((await weather('Vienna')).symbol,'snow');await weather('Vienna');assert.equal(asked,2);
});

test('a GenVR world plays from its folder: our own page, with the picture until it is drawn',async t=>{
 const {worldPage,WORLD_CSP}=require('../scripts/genvr-assets.cjs');assert.match(worldPage('cover.jpg'),/cover\.jpg/);assert.match(worldPage(),/genvr\/wallpaper-host\.js/);assert.match(WORLD_CSP,/frame-ancestors 'self'/);
 const {dir}=worldRoom();t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const serve=createLiveWallpapers({dataDir:dir}),server=http.createServer(async(q,r)=>{if(!await serve(q,r,q.url,code=>{r.statusCode=code;r.end();})){r.statusCode=418;r.end();}});
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>server.close());const at=x=>fetch('http://127.0.0.1:'+server.address().port+x);
 const page=await at('/live-wallpapers/a-world/index.html?in=abc');assert.equal(page.status,200);assert.match(await page.text(),/wallpaper-host\.js/);assert.equal(page.headers.get('content-security-policy'),WORLD_CSP);
 assert.deepEqual(await (await at('/live-wallpapers/a-world/world.json')).json(),{world:{}});
});
function worldRoom(){const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'wp-'))),w=path.join(dir,'wallpapers','a-world');fs.mkdirSync(w,{recursive:true});fs.writeFileSync(path.join(dir,'wallpapers','.on'),'');fs.writeFileSync(path.join(w,'wallpaper.json'),JSON.stringify({format:1,id:'a-world',name:'W',world:true}));fs.writeFileSync(path.join(w,'world.json'),'{"world":{}}');fs.writeFileSync(path.join(w,'cover.jpg'),'x');return {dir};}
test('steps of a wallpaper: only the known ones, only through their own path', async()=>{
 const c=await import('../src/wallpapers-contract.js'),at=c.wallpaperStepPath('01234567-89ab-4cde-8f01-23456789abcd');
 assert.equal(c.wallpapersRoute(at),true);assert.equal(c.allowedWallpapers('PUT',at,{step:'build'}),true);
 for(const [m,b] of [['GET',undefined],['PUT',{}],['PUT',{step:'paint'}],['PUT',{step:'build',use:true}],['POST',{step:'build'}]])assert.equal(c.allowedWallpapers(m,at,b),false);
 assert.equal(c.wallpapersRoute('/api/wallpapers/worlds/x/step'),false);
 assert.deepEqual(c.wallpaperSteps({now:'agents',done:['build','x','plan']}),{now:'agents',done:['plan','build']});assert.deepEqual(c.wallpaperSteps({now:'x'}),{now:'plan',done:[]});
});
test('the small people come from the downloaded character sets, and no other file does',()=>{
 const {characterAsset}=require('../scripts/live-wallpapers.cjs'),dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'wp-'))),set=path.join(dir,'downloads/girru-characters-2d/files/sets/dark-wardrobe/options');
 fs.mkdirSync(set,{recursive:true});fs.writeFileSync(path.join(set,'c78.glb'),'glb');fs.writeFileSync(path.join(dir,'secret.glb'),'x');fs.symlinkSync(path.join(dir,'secret.glb'),path.join(set,'c79.glb'));
 assert.equal(characterAsset(dir,['people','dark-wardrobe','c78.glb'])?.size,3);
 for(const parts of [['people','dark-wardrobe','c79.glb'],['people','dark-wardrobe','c77.glb'],['people','other','c78.glb'],['people','dark-wardrobe','..'],['people','dark-wardrobe','c78.json'],['people','c78.glb']])assert.equal(characterAsset(dir,parts),null,parts.join('/'));
 assert.equal(characterAsset('',['people','dark-wardrobe','c78.glb']),null);fs.rmSync(dir,{recursive:true});
});
test('the preview: only its own switch may be sent, and an old or foreign answer counts as off',()=>{
 const put=b=>c.allowedWallpapers('PUT','/api/wallpapers',b);
 assert.ok(put({enabled:true}));assert.ok(put({enabled:false}));
 for(const b of [{enabled:1},{enabled:true,on:null},{enabled:null}])assert.ok(!put(b),JSON.stringify(b));
 const state=s=>{const {available,enabled}=c.wallpapersResponse(200,{wallpapers:[],worlds:[],state:{on:null,settings:{},...s}}).state;return [available,enabled];};
 assert.deepEqual([state({available:true,enabled:true}),state({available:true}),state({enabled:true}),state({})],[[true,true],[true,false],[false,false],[false,false]]);
});

test('preview off: no file, no player page, no small person and no weather question',async t=>{
 const dir=room();t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));let asked=0;const serve=createLiveWallpapers({dataDir:dir,weather:async()=>{asked++;return {};}}),server=http.createServer(async(q,r)=>{if(!await serve(q,r,q.url,(code,body)=>{r.statusCode=code;r.end(body?JSON.stringify(body):undefined);})){r.statusCode=418;r.end();}});
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>server.close());const all=['index.html','moves/one.png','weather?city=Vienna'],codes=async()=>{const out=[];for(const p of all){const r=await fetch('http://127.0.0.1:'+server.address().port+'/live-wallpapers/a-room/'+p);await r.arrayBuffer();out.push(r.status);}return out;};
 assert.deepEqual(await codes(),[200,200,200]);assert.equal(asked,1);fs.rmSync(path.join(dir,'wallpapers','.on'));
 assert.deepEqual(await codes(),[404,404,404]);assert.equal(asked,1);fs.writeFileSync(path.join(dir,'wallpapers','.on'),'');assert.deepEqual(await codes(),[200,200,200]);
});
test('sign-out takes the wallpaper from the desktop, a late answer cannot bring it back, and off asks nothing',async t=>{
 require('./load.cjs');const {wallpapersFor}=require('../src/wallpapers.ts');t.mock.timers.enable({apis:['setInterval']});
 const set=[],had=Object.getOwnPropertyDescriptor(globalThis,'window');Object.defineProperty(globalThis,'window',{configurable:true,value:{dproApp:{wallpaper:{set:async v=>{set.push(v&&v.id);return null;},state:async()=>null,onState:()=>()=>{}}}}});t.after(()=>{if(had)Object.defineProperty(globalThis,'window',had);else delete globalThis.window;});
 const value=enabled=>({wallpapers:enabled?[{id:'a-room',name:'R',by:'',settings:[],features:[],cover:false}]:[],worlds:[],state:{available:true,enabled,on:enabled?'a-room':null,settings:{}}}),tick=()=>new Promise(r=>setImmediate(r));
 let asked=0,answer=async()=>({status:200,body:value(true)});const c=wallpapersFor({request:()=>{asked++;return answer();}});
 let end=c.watch();await tick();assert.deepEqual(set,['a-room']);
 let late;answer=()=>new Promise(r=>{late=r;});t.mock.timers.tick(8000);assert.equal(asked,2);end();assert.deepEqual(set,['a-room',null]);assert.equal(c.getSnapshot().value,null);
 late({status:200,body:value(true)});await tick();await c.load();t.mock.timers.tick(80000);assert.deepEqual(set,['a-room',null]);assert.equal(asked,2);
 answer=async()=>({status:200,body:value(true)});end=c.watch();await tick();assert.deepEqual(set,['a-room',null,'a-room'],'the same owner signs in again');end();
 answer=async()=>({status:200,body:value(false)});end=c.watch();await tick();const before=asked;t.mock.timers.tick(80000);assert.equal(asked,before,'off asks nothing');
 answer=async()=>({status:200,body:value(true)});await c.enable(true);const on=asked;t.mock.timers.tick(8000);assert.equal(asked,on+1,'on asks again');end();
});
test('a painted room runs in a closed box: no app origin, only its own folder, only with the key of this start',async t=>{
 const dir=room();t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const serve=createLiveWallpapers({dataDir:dir,key:'k1',weather:async()=>({symbol:'rain'})}),server=http.createServer(async(q,r)=>{if(!await serve(q,r,q.url,(code,body)=>{r.statusCode=code;r.end(body?JSON.stringify(body):undefined);})){r.statusCode=418;r.end();}});
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>server.close());
 const host='http://127.0.0.1:'+server.address().port,ask=(p,headers={})=>new Promise((ok,no)=>http.get(host+p,{headers},r=>{let b='';r.on('data',d=>b+=d).on('end',()=>ok({code:r.statusCode,body:b,h:r.headers}));}).on('error',no)),null_={origin:'null','sec-fetch-site':'cross-site'};
 const page=await ask('/live-wallpapers/a-room/index.html?in'),csp=page.h['content-security-policy'],key=/\/a-room\/(~[0-9a-f]{32})\//.exec(csp)?.[1],base=host+`/live-wallpapers/a-room/${key}/`;assert.ok(key);
 assert.match(csp,/^sandbox allow-scripts;/);assert.doesNotMatch(csp,/allow-same-origin|'self' |connect-src[^;]*'self'/);assert.ok(csp.includes(`connect-src ${base} blob: data:;`));assert.ok(page.body.includes(`<base href="${base}">`));
 const inside=`/live-wallpapers/a-room/${key}/`;fs.cpSync(path.join(dir,'wallpapers/a-room'),path.join(dir,'wallpapers/b-room'),{recursive:true});
 for(const p of ['player.js','girru-room.js','moves/one.png','weather?city=Vienna']){const r=await ask(inside+p,null_);assert.equal(r.code,200,p);assert.equal(r.h['access-control-allow-origin'],'null');}
 for(const [p,h] of [[inside+'player.js',{origin:'https://example.com'}],[inside+'index.html',null_],[`/live-wallpapers/a-room/~${'0'.repeat(32)}/player.js`,null_],[`/live-wallpapers/b-room/${key}/player.js`,null_],['/live-wallpapers/a-room/moves/one.png',null_],['/live-wallpapers/a-room/index.html',{'sec-fetch-site':'cross-site'}],['/live-wallpapers/a-room/player.js',{}]])assert.ok([403,404].includes((await ask(p,h)).code),p);
});
test('a room from the Store runs from Downloads, never as a world, and an own one comes first',()=>{
 const dir=room(),files=path.join(dir,'downloads/wallpaper-far-room/files');fs.mkdirSync(files,{recursive:true});for(const f of ['player.js','world.json'])fs.writeFileSync(path.join(files,f),'far');
 assert.equal(wallpaperAsset(dir,'far-room',['player.js'])?.file,path.join(files,'player.js'));assert.equal(wallpaperAsset(dir,'far-room',['world.json']),null);
 const own=path.join(dir,'wallpapers/far-room');fs.mkdirSync(own);fs.writeFileSync(path.join(own,'player.js'),'own');assert.equal(wallpaperAsset(dir,'far-room',['player.js']).file,path.join(own,'player.js'));
 fs.rmSync(dir,{recursive:true});
});
test('ready rooms of the Store: only known fields and checked pictures pass',()=>{
 const sha='a'.repeat(64),f={id:'tail',group:'pet',name:'Tail',shot:'shots/tail.jpg',picture:sha},room={id:'far-room',name:'Far room',by:'Ada',settings:['cat','x'],size:9,received:4,state:'downloading',reason:'x',url:'https://x',cover:sha,features:[f,{...f,id:'bad',picture:'x'}]};
 const r=c.wallpapersResponse(200,{ready:[room,{...room,state:'odd'},{...room,cover:'x'}],wallpapers:[{id:'far-room',name:'Far room',store:true,takenBack:true}]});
 assert.equal(r.ready.length,1);assert.deepEqual(Object.keys(r.ready[0]).sort(),['by','cover','features','id','name','received','settings','size','state']);assert.deepEqual(r.ready[0].features.map(x=>x.id),['tail']);assert.ok(r.wallpapers[0].takenBack);
 assert.ok(c.allowedWallpapers('GET','/api/wallpapers/pictures/'+sha));assert.ok(!c.allowedWallpapers('PUT','/api/wallpapers/pictures/'+sha,{}));assert.ok(!c.allowedWallpapers('GET','/api/wallpapers/pictures/../x'));
 assert.deepEqual(c.wallpapersResponse(200,{type:'image/jpeg',data:'AAAA',x:1}),{type:'image/jpeg',data:'AAAA'});assert.equal(c.wallpapersResponse(200,{type:'text/html',data:'AAAA'}).code,'unavailable');
});
