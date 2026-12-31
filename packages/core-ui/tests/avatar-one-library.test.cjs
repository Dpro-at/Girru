require('./load.cjs');
// AVATAR-ONE-01 (board AV17): one avatar library for 2D and 3D — the groups, card words, the Upload
// sheet, the import and model routes in both gates, and the gallery drawn without requests.
const {test}=require('node:test'),assert=require('node:assert/strict'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const c=require('../src/agent-avatar-contract.js');
const {allowed,project}=require('../scripts/application-server.cjs');
const {allowedRequest}=require('../src/session.ts');
const {AvatarGallery,UploadSheet,avatarGroup,cardLine,avatarKindWords}=require('../src/AvatarSettings.tsx');

const V='1764950000000-0a1b2c3d';
const both=(m,p,b)=>{const r=[c.allowedAvatar(m,p,b),allowed(m,p,b),allowedRequest(m,p,b)];assert.equal(new Set(r).size,1,`gates agree for ${m} ${p}`);return r[0];};

test('items fall into 2D Yours / Ready-made and 3D Yours / Pixel 3D / Smooth 3D',()=>{
 assert.deepEqual(avatarGroup({type:'2d-layers',style:'painted-3d'}),{side:'2d',group:'Ready-made'});
 assert.deepEqual(avatarGroup({type:'2d-picture',style:'',own:true}),{side:'2d',group:'Yours'});
 assert.deepEqual(avatarGroup({type:'3d',style:'pixel'}),{side:'3d',group:'Pixel 3D'});
 assert.deepEqual(avatarGroup({type:'3d',style:'anime'}),{side:'3d',group:'Smooth 3D'});
 assert.deepEqual(avatarGroup({type:'3d',style:'',own:true}),{side:'3d',group:'Yours'});
});

test('older galleries omit retired bodies and keep custom avatars with similar names',()=>{
 const avatars=['human','anime-boy','warrior'].map(body=>({id:'genvr-'+body,body,name:body,type:'3d'}));
 avatars.push({id:'custom-human',name:'Human',type:'3d',own:true});
 assert.deepEqual(c.avatarResponse('/api/avatar-library',200,{avatars}).avatars.map(a=>a.id),['genvr-warrior','custom-human']);
});

test('card lines are short and plain',()=>{
 assert.equal(cardLine({type:'2d-layers',style:'painted-3d',framing:'full-body'}),'Painted · full body');
 assert.equal(cardLine({type:'3d',style:'pixel',framing:'full-body',body:'robot'}),'Pixel 3D · GenVR body');
 assert.equal(cardLine({type:'3d',style:'',framing:'full-body',own:true,format:'VRM'}),'VRM model · yours');
 assert.equal(avatarKindWords({kind:'model',format:'GenVR'}),'3D · GenVR body');
});

test('the import and model routes pass both gates only with exact bodies',()=>{
 assert.equal(both('POST','/api/avatar-library',{action:'import',kind:'model',name:'me.glb',data:'Z2xURg=='}),true);
 assert.equal(both('POST','/api/avatar-library',{action:'import',kind:'layers',label:'Kit',layers:[{name:'face.png',data:'iVBORw0KGgo='}]}),true);
 for(const b of [{action:'add',kind:'model',data:'Z2xURg=='},{action:'import',kind:'video',data:'AAAA'},{action:'import',kind:'picture',data:'AAAA',path:'/x'},{action:'import',kind:'picture',data:'not base64!'}])assert.equal(both('POST','/api/avatar-library',b),false,JSON.stringify(b));
 assert.equal(both('GET',c.avatarPath('mira','/model')),true);
 assert.equal(both('POST',c.avatarPath('mira','/model'),{}),false);
 assert.equal(both('GET',c.avatarPath('mira','/model')+'?file=x'),false);
 const lib=project('/api/avatar-library',201,{avatar:{id:'own-0a1b2c3d4e',name:'Office me',type:'3d',style:'',own:true,format:'GLB',usable:true,path:'/Users/x'}});
 assert.deepEqual([lib.avatar.own,lib.avatar.format,lib.avatar.style,lib.avatar.path],[true,'GLB','',undefined]);
 const g=project('/api/avatar-library',200,{avatars:[{id:'genvr-robot',name:'Standard robot',type:'3d',style:'pixel',body:'robot',usable:true},{id:'genvr-x',name:'X',type:'3d',body:'dragon',usable:true}]});
 assert.equal(g.avatars[0].body,'robot');assert.equal(g.avatars[1].body,undefined);
 const m=project(c.avatarPath('mira','/model'),200,{version:V,format:'VRM',data:'Z2xURg==',file:'/x'});
 assert.deepEqual(m,{version:V,format:'VRM',data:'Z2xURg=='});
 assert.throws(()=>project(c.avatarPath('mira','/model'),200,{version:V,format:'FBX',data:'Z2xURg=='}),/protocol/);
 const s=project(c.avatarPath('mira'),200,{current:{id:V,kind:'model',label:'Robot',createdAt:'2026-12-08T10:00:00.000Z',bytes:5,format:'GenVR',body:'robot'},versions:[],forgotten:[]});
 assert.equal(s.current.body,'robot');
});

test('the gallery and the Upload sheet draw without requests: switch, Filter, Upload…, Use this avatar',()=>{
 let calls=0;const client={request:async()=>{calls++;return new Promise(()=>{});}};
 const g=renderToStaticMarkup(React.createElement(AvatarGallery,{client,agentName:'Robin',current:null,busy:'',initialSide:'3d',onPick(){},onOwnFile(){},onEditInGenVR(){},onClose(){}}));
 assert.match(g,/aria-label="2D or 3D"/);assert.match(g,/aria-pressed="true">3D</);
 assert.match(g,/aria-label="Filter"/);assert.match(g,/Edit in GenVR…/);assert.match(g,/Upload…/);assert.match(g,/Use this avatar/);
 assert.doesNotMatch(g,/Make your own…/,'Make your own… is on the 2D side');
 assert.doesNotMatch(g,/avg-chip/,'chip rows are gone (Filter menu)');
 const u=renderToStaticMarkup(React.createElement(UploadSheet,{onFiles(){},onPicture(){},onFolder(){},onModel(){},onMakeOwn(){},onClose(){}}));
 for(const w of ['Upload an avatar','Drop a file or a folder here','Choose a file…','Picture','Layer folder','3D model','Make your own'])assert.ok(u.includes(w),w);
 assert.equal(calls,0);
});

test('AV17 (D4): the voice action passes all three gates only with a plain voice id; the status keeps it',()=>{
 const p='/api/agents/kai/avatar';
 assert.equal(both('POST',p,{action:'voice',voice:'voice-ar_1'}),true);
 assert.equal(both('POST',p,{action:'voice',voice:''}),true);
 for(const voice of ['../x','a b',7,null])assert.equal(both('POST',p,{action:'voice',voice}),false);
 assert.equal(both('POST',p,{action:'voice',voice:'v',extra:1}),false);
 const r=c.avatarResponse(p,200,{current:null,view:'half',voice:'voice-ar_1',versions:[],forgotten:[]});
 assert.equal(r.voice,'voice-ar_1');
 assert.equal(c.avatarResponse(p,200,{current:null,view:'half',voice:'../bad',versions:[],forgotten:[]}).voice,null);
 assert.equal(c.avatarResponse(p,200,{previousVoice:'voice-ar_1',status:{current:null,view:'half',voice:null,versions:[],forgotten:[]}}).previousVoice,'voice-ar_1');
});

test('an agent with its own 3D file gets the GenVR view, its card picture on small faces and its own moves',async()=>{
 const {GenVRAvatar,firstClip}=require('../src/GenVRAvatar.tsx'),{loadAvatar}=require('../src/AvatarFace.tsx');
 assert.equal(firstClip(['Idle','Talk'],['Talk','Idle']),'Talk');assert.equal(firstClip(['Idle'],['Think','Type','Idle']),'Idle');assert.equal(firstClip([],['Idle']),'');
 const asked=[],client={request:async r=>{asked.push(r.path);return r.path.endsWith('/face')?{status:200,body:{version:V,type:'image/png',data:'iVBORw0KGgo=',crop:'body'}}:{status:200,body:{current:{id:V,kind:'model',format:'GLB'},view:'half'}};}};
 const a=await loadAvatar(client,'raven');
 assert.equal(a.images.picture,'data:image/png;base64,iVBORw0KGgo=');assert.deepEqual(asked,[c.avatarPath('raven'),c.avatarPath('raven','/face')]);
 const none=await loadAvatar({request:async r=>r.path.endsWith('/face')?{status:404,body:{code:'no_picture'}}:{status:200,body:{current:{id:V,kind:'model',format:'GLB'}}}},'no-picture');
 assert.deepEqual(none.images,{});
 const html=renderToStaticMarkup(React.createElement(GenVRAvatar,{file:{client,agentId:'raven'},picture:a.images.picture,name:'Raven',size:200}));
 assert.match(html,/src="\/genvr\/avatar\.html#/);assert.match(html,/genvr-avatar-still/);assert.doesNotMatch(html,/next update/);
});

test('the big view takes the focus once, not on every render (a 3D frame made the window lose and get it without end)',()=>{
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/AvatarStage.tsx'),'utf8');
 const effect=/back\.current = document\.activeElement[\s\S]*?\n  \}, (\[[^\]]*\])\);/.exec(src);
 assert.equal(effect?.[1],'[]');
});

test('a small face of a 3D character shows only its head, wherever the picture came from',async()=>{
 const {loadAvatar,boxStyle}=require('../src/AvatarFace.tsx'),{GENVR_BODY_PICTURES}=require('../src/genvr-bodies.ts'),{GENVR_BODIES}=require('../src/agent-avatar-contract.js');
 const box={x:.3,y:.1,w:.4,h:.4};
 const cover=c.avatarResponse('/api/avatar-library/own-0123456789/cover',200,{type:'image/png',data:'iVBORw0KGgo=',box:{...box,extra:1}});
 assert.deepEqual(cover.box,box);
 assert.equal('box' in c.avatarResponse('/api/avatar-library/own-0123456789/cover',200,{type:'image/png',data:'iVBORw0KGgo=',box:{x:2,y:0,w:1,h:1}}),false);
 const client={request:async r=>r.path.endsWith('/face')?{status:200,body:{version:V,type:'image/png',data:'iVBORw0KGgo=',crop:'body',box}}:{status:200,body:{current:{id:V,kind:'model',format:'GLB'},view:'full'}}};
 assert.deepEqual((await loadAvatar(client,'boxed')).head,box);
 const s=boxStyle(box);assert.equal(Math.round(parseFloat(s.inlineSize)),250);assert.equal(Math.round(parseFloat(s.insetInlineStart)),-75);
 for(const body of GENVR_BODIES)assert.ok(GENVR_BODY_PICTURES[body]?.head,body);
});

test('Show (Head, Half, Full) is there for 3D characters too',()=>{
 const read=f=>require('node:fs').readFileSync(require('node:path').join(__dirname,'..',f),'utf8');
 assert.match(read('src/AvatarSettings.tsx'),/cur\?\.kind==='layers'\|\|cur\?\.kind==='model'\)&&/);
 assert.match(read('src/AgentFaceCard.tsx'),/info\?\.kind === 'layers' \|\| info\?\.kind === 'model'/);
 assert.match(read('scripts/genvr-avatar-host.js'),/operation==='frame'/);
});
