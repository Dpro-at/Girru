require('./load.cjs');
// AVATAR-01 (AV8–AV12): Settings › Avatar — the wire contract in both gates, the page
// without render-time requests, file kinds and plain words.
const {test}=require('node:test'),assert=require('node:assert/strict'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const c=require('../src/agent-avatar-contract.js');
const {allowed,project}=require('../scripts/application-server.cjs');
const {allowedRequest}=require('../src/session.ts');
const {AppSettings}=require('../src/AppSettings.tsx');
const {AVATAR_FILE_ACCEPT,avatarKindWords,fileKind}=require('../src/AvatarSettings.tsx');

const V='1764950000000-0a1b2c3d';
const both=(m,p,b)=>{const r=[c.allowedAvatar(m,p,b),allowed(m,p,b),allowedRequest(m,p,b)];assert.equal(new Set(r).size,1,`gates agree for ${m} ${p} ${JSON.stringify(b)?.slice(0,80)}`);return r[0];};

test('the avatar routes pass both gates only with exact bodies',()=>{
 const p=c.avatarPath('mira');
 assert.equal(p,'/api/agents/mira/avatar');
 assert.equal(both('GET',p),true);
 assert.equal(both('POST',p,{action:'add',kind:'picture',name:'mira.png',data:'iVBORw0KGgo='}),true);
 assert.equal(both('POST',p,{action:'add',kind:'model',name:'mira.vrm',data:'Z2xURg=='}),true);
 assert.equal(both('POST',p,{action:'add',kind:'layers',label:'Mira',layers:[{name:'face.png',data:'iVBORw0KGgo='}]}),true);
 assert.equal(both('POST',p,{action:'use',version:V}),true);
 assert.equal(both('POST',p,{action:'forget',version:V}),true);
 assert.equal(both('POST',p,{action:'bring_back',version:V}),true);
 assert.equal(both('POST',p,{action:'remove'}),true);
 assert.equal(both('GET',c.avatarPath('mira','/picture',{version:V,part:'mouth_open'})),true);
 // refused
 for(const b of [{action:'add',kind:'picture',data:'not base64!'},{action:'add',kind:'picture',data:'AAAA',path:'/etc/passwd'},{action:'add',kind:'video',data:'AAAA'},{action:'add',kind:'picture',data:'AAAA',layers:[]},{action:'add',kind:'layers',layers:[]},{action:'add',kind:'layers',layers:[{name:'face.png',data:'AAAA',path:'x'}]},{action:'use',version:'../x'},{action:'remove',version:V},{action:'wipe'},{action:'add',kind:'picture',data:'A'.repeat(Math.ceil(c.AVATAR_PICTURE_BYTES/3)*4+4)}])assert.equal(both('POST',p,b),false,JSON.stringify(b).slice(0,80));
 assert.equal(both('POST',p,{action:'add',kind:'layers',layers:Array.from({length:c.AVATAR_LAYERS+1},(_,i)=>({name:`l${i}.png`,data:'AAAA'}))}),false,'too many layers');
 assert.equal(both('GET','/api/agents/..%2F..%2Fx/avatar'),false);
 assert.equal(both('GET',c.avatarPath('mira','/picture',{part:'../face'})),false);
 assert.equal(both('GET',c.avatarPath('mira','/picture',{file:'/etc/passwd'})),false);
 assert.equal(both('DELETE',p),false);
 assert.equal(both('GET',p+'?x=1'),false);
});

test('only what the page shows comes back; errors keep a plain reason, never paths',()=>{
 const p=c.avatarPath('mira');
 const v={id:V,kind:'layers',label:'Mira',createdAt:'2026-12-05T10:00:00.000Z',bytes:10,file:'face.png',format:'Layers',parts:['face','body','../x'],missing:['mouth_open'],secret:'/Users/x'};
 const s=c.avatarResponse(p,200,{current:v,versions:[v],forgotten:[{id:V,kind:'picture',label:'Old',forgottenAt:'2026-12-05T10:00:00.000Z',version:{path:'/x'}}]});
 assert.deepEqual(s.current,{id:V,kind:'layers',label:'Mira',createdAt:'2026-12-05T10:00:00.000Z',bytes:10,format:'Layers',parts:['face','body'],missing:['mouth_open']});
 assert.deepEqual(s.forgotten,[{id:V,kind:'picture',label:'Old',forgottenAt:'2026-12-05T10:00:00.000Z'}]);
 const add=c.avatarResponse(p,201,{version:v,previous:null,status:{current:v,versions:[v],forgotten:[]}});
 assert.equal(add.previous,null);assert.equal(add.version.id,V);assert.equal(add.status.current.id,V);
 assert.deepEqual(c.avatarResponse(p,415,{code:'not_a_picture',message:'Only PNG, JPEG and WebP pictures can be used.',stack:'/Users/x'}),{code:'not_a_picture',message:'Only PNG, JPEG and WebP pictures can be used.'});
 assert.deepEqual(c.avatarResponse(p,500,{code:'EACCES /Users/x'}),{code:'unavailable'});
 assert.deepEqual(project(p,201,{version:v,previous:V,status:{current:null,versions:[],forgotten:[]}}).previous,V);
 const pic=c.avatarResponse(c.avatarPath('mira','/picture'),200,{version:V,type:'image/png',data:'iVBORw0KGgo=',file:'/x'});
 assert.deepEqual(pic,{version:V,type:'image/png',data:'iVBORw0KGgo='});
 assert.throws(()=>c.avatarResponse(c.avatarPath('mira','/picture'),200,{version:V,type:'text/html',data:'PGh0bWw+'}),/protocol/);
});

test('Settings shows “Avatar” and a separate “Voice” to the owner, without requests while drawing (AV12)',()=>{
 const state={calls:0};
 const client={getSnapshot:()=>({phase:'authenticated',mode:'live',user:{role:'owner',email:'f@example.invalid',username:'Fiction'}}),subscribe:()=>()=>{},request:async()=>{state.calls++;throw Error('Unexpected render-time request');}};
 const page=t=>renderToStaticMarkup(React.createElement(AppSettings,{signedIn:true,preference:'system',onTheme(){},onAccount(){},client,initialTab:t,onOpenApps(){},onOpenTool(){}}));
 const html=page('avatar');
 assert.match(html,/>Avatar</);assert.match(html,/>Voice</);
 assert.match(html,/How your agents look/);
 assert.doesNotMatch(html,/Voice and avatar/);
 assert.doesNotMatch(html,/Voices, engines and languages/,'voice is its own page now');
 assert.match(page('voice'),/How your agents sound/);
 assert.equal(state.calls,0);
 const admin=renderToStaticMarkup(React.createElement(AppSettings,{signedIn:true,preference:'system',onTheme(){},onAccount(){},client:{...client,getSnapshot:()=>({phase:'authenticated',mode:'live',user:{role:'admin',email:'a@example.invalid',username:'A'}})},initialTab:'avatar'}));
 assert.doesNotMatch(admin,/How your agents look/,'owner only');
});

test('the gallery routes and the expression signal pass both gates only with exact bodies',()=>{
 const p=c.avatarPath('mira');
 assert.equal(both('POST',p,{action:'use_library',avatar:'mira-2'}),true);
 assert.equal(both('POST',p,{action:'use_library',avatar:'../x'}),false);
 assert.equal(both('POST',p,{action:'random'}),true);
 assert.equal(both('POST',p,{action:'expression',expression:'smile',seconds:5}),true);
 assert.equal(both('POST',p,{action:'expression',expression:'smile',extra:1}),false);
 assert.equal(both('GET',p+'/expression'),true);
 assert.equal(both('POST',p,{action:'view',view:'full'}),true);
 assert.equal(both('POST',p,{action:'view',view:'legs'}),false);
 assert.equal(both('POST',p,{action:'gesture',gesture:'wave',seconds:4}),true);
 assert.equal(both('POST',p,{action:'gesture',gesture:'salute'}),false);
 assert.ok(c.AVATAR_PARTS.includes('wave_arm_right'));
 assert.ok(c.AVATAR_PARTS.includes('think_arm_right_17')&&!c.AVATAR_PARTS.includes('think_arm_right_25')&&c.AVATAR_PARTS.includes('ready_arm_right')&&['mouth_mbp','mouth_fv','mouth_l'].every(m=>c.AVATAR_PARTS.includes(m)));
 assert.ok(c.AVATAR_PARTS.includes('legs')&&c.AVATAR_PARTS.includes('arm_left')&&c.AVATAR_PARTS.includes('smile_mouth'));
 assert.equal(both('POST',p,{action:'view',view:'head',extra:1}),false);
 assert.equal(both('GET','/api/avatar-library'),true);
 assert.equal(both('GET','/api/avatar-library/mira/cover'),true);
 assert.equal(both('GET','/api/avatar-library/..%2Fx/cover'),false);
 assert.ok(c.AVATAR_PARTS.includes('glasses')&&c.AVATAR_PARTS.includes('smile_talk'));
});

test('the stage lists Normal first, then only the expressions the avatar has, with its own labels',()=>{
 const {stageExpressions}=require('../src/AvatarStage.tsx');
 assert.deepEqual(stageExpressions(['face','smile','smile_talk','sad']).map(e=>e.id),['normal','smile','sad']);
 assert.equal(stageExpressions(['smile'],{expressions:[{id:'smile',label:'Big smile'}]})[1].label,'Big smile');
 assert.deepEqual(stageExpressions([]).map(e=>e.id),['normal']);
});

test('files are sorted by name for the first check; words are plain',()=>{
 assert.equal(fileKind('Mira.PNG'),'picture');assert.equal(fileKind('m.jpeg'),'picture');assert.equal(fileKind('m.webp'),'picture');
 assert.equal(fileKind('m.glb'),'model');assert.equal(fileKind('m.VRM'),'model');
 assert.equal(fileKind('m.svg'),null);assert.equal(fileKind('m.fbx'),null);
 for(const ext of ['.png','.jpg','.webp','.glb','.vrm'])assert.ok(AVATAR_FILE_ACCEPT.split(',').includes(ext),ext);
 assert.equal(avatarKindWords({kind:'model',format:'VRM'}),'3D model · VRM');
 assert.equal(avatarKindWords({kind:'layers',format:'Layers'}),'2D layers');
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/AvatarSettings.tsx'),'utf8');
 for(const word of ['glTF','sha256','MIME','upload failed'])assert.ok(!source.includes(word),`no “${word}” on the page`);
});

test('a 3D model can be up to 250 MB, and both size gates leave room for it as base64',()=>{
 assert.equal(c.AVATAR_MODEL_BYTES,250*1024*1024);
 const encoded=Math.ceil(c.AVATAR_MODEL_BYTES/3)*4;
 assert.ok(c.AVATAR_BODY_LIMIT>encoded);
 assert.ok(c.AVATAR_MODEL_RESPONSE>encoded);
});
