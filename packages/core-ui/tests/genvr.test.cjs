require('./load.cjs');const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const {allowedGenVR,genvrResponse}=require('../src/genvr-contract.js'),{allowed}=require('../scripts/application-server.cjs'),{allowedRequest}=require('../src/session.ts'),{createGenVRAssets}=require('../scripts/genvr-assets.cjs');
const project={format:'genvr-studio',version:1,id:'fictional-world',title:'Fictional garden',world:{},play:{}};
test('Studio bridge only accepts bounded private project operations and drops envelope fields',()=>{
 const route='/api/genvr/projects/'+project.id,b={project,revision:0};assert.ok(allowedGenVR('PUT',route,b));assert.ok(allowed('PUT',route,b));assert.ok(allowedRequest('PUT',route,b));
 for(const extra of [{...b,ownerId:'other'},{...b,revision:-1},{...b,project:{...project,id:'other'}}])assert.equal(allowed('PUT',route,extra),false);
 assert.equal(allowed('POST','/api/genvr/publish',{}),false);assert.equal(allowed('GET','/api/genvr/projects/../keys'),false);
 assert.deepEqual(genvrResponse(route,200,{project,revision:1,token:'hidden'}),{project,revision:1,agents:[]});assert.deepEqual(genvrResponse(route,200,{saved:true,revision:2,token:'hidden'}),{saved:true,revision:2});
 assert.throws(()=>genvrResponse(route,200,{project:{...project,id:'other'},revision:1}));
});
test('unprepared SDK returns unavailable without broadening arbitrary static files',()=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'genvr-assets-'));try{const serve=createGenVRAssets(folder),responses=[];const res={writeHead:status=>responses.push(status),end:()=>{}};assert.equal(serve({method:'GET'},res,'/genvr/studio.html'),true);assert.equal(responses[0],503);assert.equal(serve({method:'GET'},res,'/private/secrets.env'),false);}finally{fs.rmSync(folder,{recursive:true,force:true});}
});
test('GV1: GenVR opens on its places and never opens the Studio by itself',()=>{
 const React=require('../node_modules/react'),{renderToStaticMarkup}=require('../node_modules/react-dom/server'),{GenVRPage}=require('../src/GenVRPage.tsx');
 const html=renderToStaticMarkup(React.createElement(GenVRPage,{client:{},active:false}));assert.match(html,/Loading your work/);assert.doesNotMatch(html,/<iframe/);assert.doesNotMatch(html,/Save &amp; close Studio|Local MCP ready/);
 const H=require('../src/GenVRHome.tsx');
 const side=renderToStaticMarkup(React.createElement(H.GenVRSidebar,{place:'spaces',onPlace(){},counts:{spaces:1,published:0}}));for(const t of ['My work','On GenVR','Market','Motion lab'])assert.match(side,new RegExp(t));
 const kinds=['film','series','game','live','wallpaper'],rows=renderToStaticMarkup(React.createElement(H.GenVRSidebar,{place:'spaces',onPlace(){},counts:{spaces:1,published:0},filter:'film',kinds,onKind(){}}));for(const t of ['Films','Series','Games','Live','Live Wallpapers'])assert.match(rows,new RegExp(t));assert.equal(rows.match(/aria-current="page"/g).length,1);assert.doesNotMatch(rows,/disabled=""|Coming soon/);assert.match(rows,/genvr-kind-row" aria-current="page"[^]*?Films/);
 const inner=renderToStaticMarkup(React.createElement(H.GenVRSidebar,{place:'spaces',onPlace(){},counts:{spaces:1,published:0},inside:{id:'a',title:'Lake garden',style:'voxel'},section:'basic'}));for(const t of ['Basic info','Pictures','How it is played','Game','Blocks','Avatars','Collaborators','Access and publishing','Where it is available'])assert.match(inner,new RegExp(t));
 const place=renderToStaticMarkup(React.createElement(H.SpaceInside,{space:{id:'a',title:'Lake garden',style:'voxel',sizeTier:'medium'},section:'basic',onOpen(){},onRename:async()=>{}}));assert.match(place,/Open in Studio/);assert.match(place,/Medium · 1 km × 1 km · up to 50 players/);assert.match(place,/Voxel/);
});

test('space agent contracts reject duplicates, forged grants and invalid avatars',()=>{
 const route='/api/genvr/projects/'+project.id,b={project,revision:0,agents:[{id:'main-agent',avatar:3}]};
 assert.equal(allowed('GET','/api/genvr/agents'),true);assert.equal(allowedRequest('GET','/api/genvr/agents'),true);assert.equal(allowed('PUT',route,b),true);
 for(const agents of [[...b.agents,...b.agents],[{id:'main-agent',avatar:8}],[{id:'main-agent',avatar:0,permissions:['all']}],[{id:'../keys',avatar:0}]])assert.equal(allowed('PUT',route,{...b,agents}),false);
 assert.deepEqual(genvrResponse('/api/genvr/agents',200,{agents:[{id:'main-agent',name:'Fictional agent',avatar:2,systemPrompt:'private'}]}),{agents:[{id:'main-agent',name:'Fictional agent',avatar:2}]});
});

test('the team of a place: only its own fields pass, and only a read is allowed',()=>{
 const route='/api/genvr/projects/'+project.id+'/team',row={id:'main-agent',name:'Fictional agent',avatar:2,department:'sales',lead:true,working:false,chosen:false};
 assert.equal(allowed('GET',route),true);assert.equal(allowedRequest('GET',route),true);assert.equal(allowed('PUT',route,{}),false);assert.equal(allowed('GET','/api/genvr/projects/../keys/team'),false);
 assert.deepEqual(genvrResponse(route,200,{agents:[{...row,systemPrompt:'private'}]}),{agents:[row]});
 for(const bad of [{...row,avatar:9},{...row,working:'yes'},{...row,department:''}])assert.throws(()=>genvrResponse(route,200,{agents:[bad]}));
});

test('the company building: only its own choices pass, and the card and the setup step show it',()=>{
 const route='/api/genvr/company',picture={shape:'round',rooms:'cute',floors:2,roomCount:9,agents:40,boxes:[[0,3,0,0,0,0,1,2,1,2,255,0]],seats:[[0,3,0,0,0,0,1]]};
 for(const [method,path,body,ok] of [['GET',route,undefined,true],['POST',route,{},true],['POST',route,{rooms:'cute',shape:'round'},true],['POST',route,{rooms:'gold'},false],['POST',route,{title:'x'},false],['PUT',route,{},false],['GET',route+'/picture',undefined,true],['GET',route+'/picture?rooms=cute&shape=round',undefined,true],['GET',route+'/picture?rooms=gold',undefined,false],['POST',route+'/picture',{},false]])assert.equal(allowed(method,path,body),ok,method+path+JSON.stringify(body));
 assert.deepEqual(genvrResponse(route+'/picture',200,{...picture,extra:1}),picture);assert.throws(()=>genvrResponse(route+'/picture',200,{...picture,boxes:[[1]]}));
 assert.deepEqual(genvrResponse(route,200,{place:null,agents:40,departments:4}),{place:null,agents:40,departments:4});assert.deepEqual(genvrResponse(route,409,{code:'genvr_unavailable'}),{code:'genvr_unavailable'});
 assert.deepEqual(genvrResponse('/api/genvr/projects',200,{projects:[{id:'a',title:'My company',company:{floors:2}}]}).projects[0].company,{floors:2});
 const React=require('../node_modules/react'),{renderToStaticMarkup}=require('../node_modules/react-dom/server'),{MyWork}=require('../src/GenVRWork.tsx'),noop=()=>{};
 const html=renderToStaticMarkup(React.createElement(MyWork,{works:[{id:'g',title:'Garden',kind:'game',style:'voxel'},{id:'c',title:'My company',kind:'game',style:'voxel',company:{floors:2}}],company:picture,active:false,onInside:noop,onOpen:noop,onNew:noop,onFile:noop,onRename:async()=>{}}));
 assert.ok(html.indexOf('My company')<html.indexOf('Garden'),'the company is first');assert.match(html,/40 agents · 2 floors/);assert.match(html,/>Company</);
 const {framing,people}=require('../src/building-picture.ts'),near=framing([[0,0,0],[10,5,10]],1.6),wide=framing([[0,0,0],[100,5,100]],1.6);assert.ok(wide.distance>near.distance*5);assert.ok(near.eye[2]<0,'seen from the entrance');assert.equal(people(picture.seats).length,3);
});
test('asset replaced by a symlink between path validation and open is never served',()=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'genvr-assets-race-'));
 const open=fs.openSync;
 try{
  const {VERSION,SHA256}=require('../scripts/prepare-genvr.cjs');
  const file=path.join(folder,'vendor/genvr/package/dist/test.js');fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,'reviewed asset');
  fs.writeFileSync(path.join(folder,'private'),'private fixture');
  fs.writeFileSync(path.join(folder,'vendor/genvr/manifest.json'),JSON.stringify({version:VERSION,archiveSha256:SHA256,files:{'dist/test.js':crypto.createHash('sha256').update('reviewed asset').digest('hex')}}));
  const serve=createGenVRAssets(folder);let status,body;
  fs.openSync=function(target,...args){if(target===file){fs.renameSync(file,file+'.old');fs.symlinkSync(path.join(folder,'private'),file);}return open.call(fs,target,...args);};
  const res={writeHead:x=>status=x,end:x=>body=x,setHeader:()=>{}};
  assert.equal(serve({method:'GET'},res,'/genvr/dist/test.js'),true);
  assert.equal(status,503);assert.ok(!String(body).includes('private fixture'));
 }finally{fs.openSync=open;fs.rmSync(folder,{recursive:true,force:true});}
});

test('local runtime availability has a minimal program-only contract',()=>{
 const {GENVR_RUNTIME}=require('../src/genvr-contract.js');
 assert.equal(GENVR_RUNTIME,'/api/genvr/runtime');
 assert.equal(allowedRequest('GET',GENVR_RUNTIME),true);
 assert.equal(allowedGenVR('POST',GENVR_RUNTIME,{}),false);
 assert.equal(allowedGenVR('GET',GENVR_RUNTIME+'?owner=other'),false);
 assert.deepEqual(genvrResponse(GENVR_RUNTIME,200,{state:'installed',version:'0.3.0-preview.29',job:'private',account:'private'}),{state:'installed',version:'0.3.0-preview.29'});
 assert.deepEqual(genvrResponse(GENVR_RUNTIME,200,{state:'missing',version:null}),{state:'missing',version:null});
 assert.throws(()=>genvrResponse(GENVR_RUNTIME,200,{state:'installed',version:'invalid'}));
});

test('GV1b/GV1c: section pages save a local space and the market shows items with Add to a place',async()=>{
 const React=require('../node_modules/react'),{renderToStaticMarkup}=require('../node_modules/react-dom/server');
 const S=require('../src/GenVRSections.tsx'),H=require('../src/GenVRHome.tsx');
 assert.deepEqual(S.newGame().match,{minPlayers:2,durationSec:300,countdownSec:5,resultsSec:10});assert.equal(S.newGame().win.by,'highest_score');
 // Blocks shows only for Voxel places, as in the package.
 const voxel=renderToStaticMarkup(React.createElement(H.GenVRSidebar,{place:'spaces',onPlace(){},counts:{spaces:1,published:0},inside:{id:'a',title:'Cube island',style:'voxel'},section:'basic'}));assert.match(voxel,/Blocks/);
 const real=renderToStaticMarkup(React.createElement(H.GenVRSidebar,{place:'spaces',onPlace(){},counts:{spaces:1,published:0},inside:{id:'a',title:'Lake garden',style:'realistic'},section:'basic'}));assert.doesNotMatch(real,/>Blocks</);
 const store={load:async()=>({project:{},revision:1,agents:[]}),save:async()=>2,roster:async()=>[]};
 assert.match(renderToStaticMarkup(React.createElement(S.PlaceSection,{section:'play',store,published:false,onChanged(){}})),/Loading/);
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/GenVRSections.tsx'),'utf8');
 for(const t of ['Players see it','Extra moves','Friendly fire','Match length','Players to start','Health','Back in','Score to win','Agents in this place','Allow remixing','Web browser','Replace thumbnail','Who may build','Body type'])assert.ok(src.includes(t),t);
 assert.doesNotMatch(src,/mixamo/i);
});
test('GV1: the shell shows the GenVR places sidebar (the page owns its sidebar)',()=>{
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/SignedInShell.tsx'),'utf8');
 const own=/const OWN_SIDEBAR[^=]*=\s*\[([^\]]*)\]/.exec(src);assert.ok(own);assert.match(own[1],/'genvr'/);
});
test('GV1 PC fixes: a space opens empty, the Studio never waits on an unanswered request, and it can always be left',()=>{
 const read=f=>require('node:fs').readFileSync(require('node:path').join(__dirname,f),'utf8');
 const host=read('../scripts/genvr-host.js'),page=read('../src/GenVRPage.tsx');
 assert.ok(host.includes("filmExample:typeof projectId==='string'||data.lab===true?false:"));
 assert.match(page,/operation==='agents'&&!genvrId\(data\.value\)\)\{send\(\{id:data\.id,response:true,ok:true,value:\[\]\}\)/);
 assert.match(page,/if\(!request\)\{send\(\{id:data\.id,response:true,ok:false\}\);return;\}/);
 assert.doesNotMatch(host,/openExisting|STUDIO_HOST_VERSION/);assert.doesNotMatch(page,/open-failed/);
 assert.match(page,/<iframe key=\{channel\}/);assert.match(page,/if\(phase!=='ready'\)\{drop\(\);return;\}/);
 assert.match(page,/Close without saving/);assert.match(page,/current==='loading'\?'slow'/);assert.doesNotMatch(page,/current==='loading'\?'unavailable'/);
 assert.match(page,/if\(channel&&p!=='lab'\)\{leaveTo\.current=p;close\(\);return;\}/);
});
test('GV1: renaming saves once when Enter and leaving the field both fire',()=>{
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/GenVRHome.tsx'),'utf8');
 assert.match(src,/next === sending\.current\) return; sending\.current = next;/);
});
test('GV1: the Studio hands My projects back to Girru and Motion lab opens the lab itself',()=>{
 const read=f=>require('node:fs').readFileSync(require('node:path').join(__dirname,f),'utf8');
 const host=read('../scripts/genvr-host.js'),page=read('../src/GenVRPage.tsx');
 assert.match(host,/onHome:\(\)=>send\(\{operation:'home'\}\)/);assert.ok(host.includes('desktopLayout:true'),'the full editor also in a narrow Girru window');assert.match(host,/data\.lab===true&&typeof projectId!=='string'\?\{openLab:true\}/);
 assert.match(page,/if\(data\.operation==='home'\)\{/);assert.match(page,/if\(p==='lab'\)open\(lab\?\.id,undefined,true\);/);
});
test('Store: the "add it in the coding app" line is only for coding-app items, not for GenVR waiting on a version',()=>{
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/StoreView.tsx'),'utf8');
 assert.match(src,/item\.state==='elsewhere'&&\(item\.source==='codex'\|\|item\.source==='claude-code'\?/);
 assert.match(src,/The Store has no version of it for this Girru yet\./);
});
test('GV1d/GV1e/GV1c v2: the open place in the sidebar, one Girru chat, the market from the Studio Items',()=>{
 const read=f=>require('node:fs').readFileSync(require('node:path').join(__dirname,f),'utf8');
 const page=read('../src/GenVRPage.tsx'),host=read('../scripts/genvr-host.js'),market=read('../scripts/genvr-market-host.js'),assets=read('../scripts/genvr-assets.cjs'),view=read('../src/ChatView.tsx'),shell=read('../src/SignedInShell.tsx'),css=read('../src/styles.css');
 // GV1d (Mohamed): no bar under the Studio and no extra left sidebar; the Studio chat header holds
 // who answers (picker shown over the Studio), the agents in this place, Open in Chat and the folder button.
 assert.doesNotMatch(page,/genvr-chatbar|studioNav|genvr-side-group/);assert.doesNotMatch(css,/\.genvr-chatbar|\.genvr-side-group/);
 assert.match(page,/inside=\{channel\?null:inside\}/);assert.match(page,/\{picking&&who\?<div className="genvr-who"/);
 assert.match(page,/\.\.\.\(next\.team\?\.length\?\{team:next\.team\}:\{\}\)/);
 assert.match(page,/if\(data\.operation==='open-folder'\)\{if\(folderPathRef\.current&&canRevealFolder\(\)\)revealFolder\(folderPathRef\.current\);return;\}/);
 assert.match(host,/openFolder:\(\)=>send\(\{operation:'open-folder'\}\)/);
 // GV1e: the Studio chat gets the place's earlier lines and Open in Chat; Chat shows the place with Open in Studio.
 assert.match(page,/\/api\/genvr\/worlds\/\$\{world\.projectId\}\/history/);assert.match(host,/openChat:\(\)=>send\(\{operation:'open-chat'\}\)/);
 assert.match(view,/<GenVRChatPlace key=\{project\.id\} client=\{client\} chatProjectId=\{project\.id\} projectName=\{project\.name\}\/>/);
 assert.match(shell,/window\.addEventListener\(OPEN_GENVR_EVENT,on\)/);assert.match(shell,/onOpenChat=\{id=>\{void \(async\(\)=>\{await chat\?\.loadProjects\(\);await chat\?\.refreshList\(\);await chat\?\.open\(id\);\}\)\(\);setPage\('chat'\);\}\}/);
 // GV1c v2: the market is the SDK's mountMarket in its own frame; Add opens the place with the item ready.
 assert.match(market,/sdk\.mountMarket\(/);assert.match(assets,/\/genvr\/market\.html/);assert.match(page,/open\(sp\.id,undefined,false,item\)/);
 assert.match(host,/placeItem:data\.placeItem/);assert.ok(!require('node:fs').existsSync(require('node:path').join(__dirname,'../src/GenVRMarket.tsx')));
});
test('GV1e contract: history and the place behind a chat pass the app server with exact fields',()=>{
 const {allowedGenVR,genvrResponse}=require('../src/genvr-contract.js');
 assert.ok(allowedGenVR('GET','/api/genvr/worlds/lake-1/history',undefined));assert.ok(!allowedGenVR('POST','/api/genvr/worlds/lake-1/history',{}));
 assert.ok(allowedGenVR('GET','/api/genvr/worlds/of-chat-project/proj_1',undefined));assert.ok(!allowedGenVR('GET','/api/genvr/worlds/of-chat-project/../x',undefined));
 assert.deepEqual(genvrResponse('/api/genvr/worlds/lake-1/history',200,{conversationId:'c1',messages:[{role:'user',text:'hi',extra:1}]}),{conversationId:'c1',messages:[{role:'user',text:'hi'}]});
 assert.throws(()=>genvrResponse('/api/genvr/worlds/lake-1/history',200,{conversationId:'c1',messages:[{role:'system',text:'x'}]}));
 const opened=genvrResponse('/api/genvr/worlds/lake-1/open',200,{folder:'~/Girru/genvr_Worlds/Lake',path:'/Users/x/Girru/genvr_Worlds/Lake',chatProjectId:'p1',conversationId:'c1',answerer:null,secret:'no'});
 assert.deepEqual(opened,{folder:'~/Girru/genvr_Worlds/Lake',chatProjectId:'p1',answerer:null,path:'/Users/x/Girru/genvr_Worlds/Lake',conversationId:'c1'});
 assert.deepEqual(genvrResponse('/api/genvr/worlds/of-chat-project/p1',200,{projectId:'lake-1',title:'Lake',folder:'~/L',path:'/L',answerer:null,x:1}),{projectId:'lake-1',title:'Lake',folder:'~/L',path:'/L',answerer:null});
});
test('menus near the top open downward (the who-answers picker over the Studio)',()=>{
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/ChatComposerControls.tsx'),'utf8');
 assert.match(src,/above < 240 && below > above\s*\? \{ position: 'absolute', left, top: r\.bottom - h\.top \+ 6/);
});
test('GV1e real chat: the Studio chat sends to the place chat run and streams back; Details shows the place as one row',()=>{
 const read=f=>require('node:fs').readFileSync(require('node:path').join(__dirname,f),'utf8');
 const page=read('../src/GenVRPage.tsx'),host=read('../scripts/genvr-host.js'),place=read('../src/GenVRChatPlace.tsx');
 assert.match(host,/send:sendToGirru,/);assert.doesNotMatch(host,/  model:\(messages,onDelta,signal/);
 assert.match(page,/path:`\/api\/chat\/conversations\/\$\{conversation\}\/runs`/);assert.match(page,/client\.runEvents\(runId,after,/);
 assert.match(page,/chatInfo\.current=\{\.\.\.chatInfo\.current,/);assert.match(page,/const syncing=setInterval\(/);
 assert.match(place,/className="details-row"/);assert.doesNotMatch(place,/No agents in this place yet/);
});

test('film covers only serve pinned local WebP files from the active workspace', t => {
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'film-covers-'));
 t.after(()=>fs.rmSync(dataDir,{recursive:true,force:true}));
 const serve=createGenVRAssets(dataDir,()=>null,{dataDir,runtime:{manifest:{files:{}}}});
 const url='/create/looks/paper-cut.webp', replies=[];
 const res={writeHead:code=>replies.push(code),end:body=>assert.equal(body,undefined)};
 assert.equal(Object.keys(require('../scripts/genvr-look-covers.cjs')).length,59);
 for(const other of ['/create/looks/unknown.webp','/create/looks/../item.json','/create/looks/paper-cut.svg'])
   assert.equal(serve({method:'GET'},res,other),false);
 serve({method:'GET'},res,url);
 const file=path.join(dataDir,'downloads/genvr-look-covers/files',url);
 fs.mkdirSync(path.dirname(file),{recursive:true});
 fs.writeFileSync(file,'modified');
 serve({method:'GET'},res,url);
 serve({method:'POST'},res,url);
 assert.deepEqual(replies,[404,404,405]);
});

test('GENVR-START-PAGE-01: one page for all work, one New menu, and every choice has its icon',()=>{
 const React=require('../node_modules/react'),{renderToStaticMarkup}=require('../node_modules/react-dom/server'),W=require('../src/GenVRWork.tsx'),{FILM_LOOKS}=require('../src/genvr-looks.ts');
 const show=(C,props)=>renderToStaticMarkup(React.createElement(C,props)),none={active:true,onInside(){},onOpen(){},onNew(){},onFile(){},onRename:async()=>{}};
 const now=new Date().toISOString(),works=[{id:'a',title:'Lake garden',kind:'game',style:'realistic',updatedAt:now},{id:'b',title:'Rima',kind:'film',film:{look:'clay',seconds:54,episodes:0}},{id:'c',title:'Nora',kind:'series',film:{look:null,seconds:null,episodes:3}},{id:'d',title:'Old place',style:'voxel'}];
 const page=show(W.MyWork,{...none,works});assert.doesNotMatch(page,/Coming soon/);
 for(const t of ['Lake garden','edited today','Rima','54 s','3 episodes','Films','Series','Games','Search my work','/create/looks/clay.webp','No look yet','Voxel'])assert.ok(page.includes(t),t);
 assert.equal((page.match(/class="genvr-kind"/g)??[]).length,4);
 const first=show(W.MyWork,{...none,works:[]});for(const t of ['What do you want to make?','Game','Film','Series','Open a saved file'])assert.ok(first.includes(t),t);assert.doesNotMatch(first,/type="search"/);
 // Live offers some looks and all of them, before and after the first design, and not while searching elsewhere.
 for(const list of [[],works]){const live=show(W.MyWork,{...none,works:list,filter:'live'});for(const t of ['Start with a look','See all looks','Block Valley','/live/lofi/wide.webp'])assert.ok(live.includes(t),t);assert.ok(!live.includes('What do you want to make?'));}
 assert.ok(!page.includes('Start with a look'));
 // Live wallpapers are a tab here: a world that is one shows once, as a wallpaper.
 const wall={enabled:true,ready:[],store:false,entries:[{id:'a',name:'Lake garden',by:'Me',paper:null,world:{id:'a',title:'Lake garden',what:'world',style:'realistic',updatedAt:now,ready:false}}],pick:null,running:null,problem:'',failed:false,value:{},menu:{menu:null,at(){},close(){}},items:()=>[]};
 assert.ok(!page.includes('Wallpapers'));const all=show(W.MyWork,{...none,works,wall}),tab=show(W.MyWork,{...none,works,wall,filter:'wallpaper'});
 assert.ok(all.includes('Wallpapers')&&all.includes('Rima'));assert.equal(all.split('<b>Lake garden</b>').length,2);assert.ok(tab.includes('Not finished')&&tab.includes('New live wallpaper')&&!tab.includes('Rima'));
 const paper=show(W.NewWallpaper,{works,busy:false,problem:'',onBack(){},onCreate(){}});for(const t of ['A room','A whole world','World look','Size of the room','6 × 6 m','16 × 16 m','An empty white room','Who lives here','They walk and rest','You in the world','Follows your city','As I built it','Only you see it until you publish it.','Create and open'])assert.ok(paper.includes(t),t);for(const t of ['Small garden','Empty land','Customize the world','Comes in a later version','8 km'])assert.ok(!paper.includes(t),t);
 const game=show(W.NewGame,{onBack(){},onCreate(){}});for(const t of ['New game','My game','Small garden','Mountains','Empty land','Customize the world','Small, 500 m · 3D · all devices · Landscape','Create and open'])assert.ok(game.includes(t),t);
 const film=show(W.NewFilm,{kind:'film',onBack(){},onCreate(){}});for(const t of ['What is it for?','Stories','Length','Not sure yet','2 hours','Wide 16:9','Cinema 21:9','Main','Full HD','How do you make it?','In a 3D world','From pictures','New world','From my worlds','World look','Simple','Voxel','Starts empty','Size of the world','Tiny','Compact','150 m'])assert.ok(film.includes(t),t);
 const series=show(W.NewFilm,{kind:'series',onBack(){},onCreate(){}});for(const t of ['Series name','Seasons','Episodes in each season','Length of an episode','8 episodes','3 h 12 min in all'])assert.ok(series.includes(t),t);assert.doesNotMatch(series,/What is it for/);assert.doesNotMatch(film,/E-Learning/,'film looks belong to From pictures');assert.ok(film.indexOf('How do you make it?')<film.indexOf('Wide 16:9'));
 for(const html of [film,series]){for(const t of ['Languages','English','Voice and captions','Captions only','Add a language','Spoken in 1 language, captions in 1'])assert.ok(html.includes(t),t);assert.ok(html.indexOf('Languages')>html.indexOf('Full HD'),'languages come last');}
 assert.equal(W.LANGUAGES.length,15);assert.equal(W.firstLanguage('de-AT').lang,'de');assert.equal(W.firstLanguage('ko').lang,'en');assert.deepEqual(W.findLanguages('fran',[]).map(l=>l[0]),['fr']);assert.equal(W.findLanguages('',['en','ar']).length,13);
 // Every choice (chips, purposes, look groups, filters) carries an icon; quality is letters by nature (HD, Full HD, 4K).
 for(const html of [page,first,game,film,series])for(const [button] of html.matchAll(/<button.*?<\/button>/g))assert.ok(/<svg|<img|genvr-shape/.test(button)||/>(HD|Full HD|4K)</.test(button),button);
 assert.deepEqual(W.exampleParts(15),[15,15,15,9]);assert.deepEqual(W.exampleParts(60),[54]);
 assert.equal(W.editedLine(null),null);assert.equal(W.editedLine(new Date(Date.now()-86400000).toISOString()),'edited yesterday');
});
test('film looks are the shipped covers, and the list keeps only known facts of a work',()=>{
 const {FILM_LOOKS}=require('../src/genvr-looks.ts'),covers=require('../scripts/genvr-look-covers.cjs');
 const names=JSON.stringify(covers);for(const [id] of FILM_LOOKS)assert.ok(names.includes(id),id);assert.equal(new Set(FILM_LOOKS.map(l=>l[0])).size,59);
 const row=genvrResponse('/api/genvr/projects',200,{projects:[{id:'a',title:'A',kind:'film',updatedAt:'2026-12-25T10:00:00.000Z',film:{look:'<b>',seconds:-1,episodes:2,secret:'x'},document:'private'},{id:'b',title:'B',kind:'nonsense',updatedAt:'soon'}]}).projects;
 assert.equal(row[0].kind,'film');assert.deepEqual(row[0].film,{look:null,seconds:null,episodes:2});assert.equal('document' in row[0],false);assert.equal(row[1].kind,'game');assert.equal(row[1].updatedAt,null);
});
test('GENVR-AGENT-VIEW-01: an agent clicked in a place opens their chat, and a place may fill the screen',()=>{
 const fs=require('node:fs'),read=f=>fs.readFileSync(require('node:path').join(__dirname,f),'utf8');
 assert.match(read('../scripts/genvr-host.js'),/onAgentChat:agentId=>send\(\{operation:'open-agent-chat',agentId\}\)/);
 const page=read('../src/GenVRPage.tsx');
 assert.match(page,/open-agent-chat'\)\{if\(owner&&typeof data\.agentId==='string'&&/);
 assert.match(page,/allow-pointer-lock" allow="fullscreen"/);
 assert.match(read('../../desktop/src/main.cjs'),/requestingOrigin === appOrigin && \([^)]*'fullscreen'\)/);
});
test('Live request contract restricts paths, methods, revisions and list fields',()=>{
 const id='aa87ae00-791a-45b7-9542-5217e57979ee',base='/api/genvr/live',path=base+'/'+id;
 assert.ok(allowedGenVR('GET',base));assert.ok(allowedGenVR('GET',path));
 assert.ok(allowedGenVR('PUT',path,{record:{id,design:{}},revision:0}));
 assert.ok(allowedGenVR('POST',path,{revision:1,action:'restore'}));
 assert.ok(!allowedGenVR('POST',path,{revision:0,action:'start'}));
 assert.ok(!allowedGenVR('GET',base+'/../other'));
 assert.ok(!allowedGenVR('DELETE',path));assert.ok(!allowedGenVR('POST',path,{revision:-1,action:'remove'}));
 const item={id,revision:1,name:'Test',kit:'voxel',mode:'wide',platforms:['youtube'],updated:1};
 assert.deepEqual(genvrResponse(base,200,{items:[{...item,design:{}}]}),{items:[item]});
 assert.throws(()=>genvrResponse(base,200,{items:[{...item,kit:'../escape'}]}));
});
test('OBS controls only accept named actions and return bounded display fields',()=>{
 const route='/api/genvr/obs',id=crypto.randomUUID();
 for(const gate of [allowedGenVR,allowed,allowedRequest]){
  assert.equal(gate('POST',route,{action:'apply',id,revision:1,mic:id}),true);
  assert.equal(gate('POST',route,{action:'update',id,revision:2}),true);assert.equal(gate('POST',route,{action:'update',id,revision:2,mic:id}),false);
  for(const payload of [{action:'StartStream'},{action:'execute',intent:'start'},{action:'status',raw:true},{action:'connect',port:1234},{action:'apply',id,revision:0}])assert.equal(gate('POST',route,payload),false);
 }
 const result=genvrResponse(route,200,{state:'connected',sources:[{id,name:'Camera',slot:'camera',extra:true}],selected:{camera:id,extra:true},newer:4,extra:true});assert.equal(result.newer,4);
 assert.deepEqual(result.selected,{camera:id,screens:[],shown:[]});assert.equal(result.extra,undefined);
 assert.deepEqual(result.sources,[{id,name:'Camera',slot:'camera'}]);
});
