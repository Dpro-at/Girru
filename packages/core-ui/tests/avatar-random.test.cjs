require('./load.cjs');
// AVATAR-RANDOM-01 (board AV20): "Pick at random" — the request passes both gates only with an exact choice, the
// answer keeps the picked avatar, the popover follows the 2D | 3D | Both switch, and choices are remembered safely.
const {test}=require('node:test'),assert=require('node:assert/strict'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const c=require('../src/agent-avatar-contract.js');
const {allowed,project}=require('../scripts/application-server.cjs');
const {allowedRequest}=require('../src/session.ts');
const {RandomPicker,randomGroupOf,readChoice,choiceBody,AvatarGallery}=require('../src/AvatarSettings.tsx');

const V='1764950000000-0a1b2c3d';
const both=(m,p,b)=>{const r=[c.allowedAvatar(m,p,b),allowed(m,p,b),allowedRequest(m,p,b)];assert.equal(new Set(r).size,1,`gates agree for ${m} ${p}`);return r[0];};

test('use_random passes both gates only with side, one group or set, ids to avoid and a try to replace',()=>{
 const p=c.avatarPath('mira');
 for(const b of [{action:'use_random'},{action:'use_random',side:'any'},{action:'use_random',side:'3d',group:'pixel-3d'},{action:'use_random',set:'office-crew'},{action:'use_random',side:'2d',exclude:['noor','own-0a1b2c3d4e'],replace:V}])assert.equal(both('POST',p,b),true,JSON.stringify(b));
 for(const b of [{action:'use_random',side:'4d'},{action:'use_random',group:'all'},{action:'use_random',group:'yours',set:'crew'},{action:'use_random',set:'../x'},{action:'use_random',exclude:'noor'},{action:'use_random',replace:'x'},{action:'use_random',agent:'kai'}])assert.equal(both('POST',p,b),false,JSON.stringify(b));
});

test('the answer keeps the picked avatar (safe fields only) and nothing_to_pick passes as a code',()=>{
 const st={current:null,versions:[],forgotten:[]};
 const r=project(c.avatarPath('mira'),201,{avatar:{id:'noor',name:'Noor',side:'2d',group:'ready-made',path:'/x'},status:st,previous:null});
 assert.deepEqual(r.avatar,{id:'noor',name:'Noor',side:'2d',group:'ready-made'});
 assert.equal(r.previous,null);
 assert.equal(project(c.avatarPath('mira'),404,{code:'nothing_to_pick'}).code,'nothing_to_pick');
});

test('groups match the gallery; the remembered choice falls back to Everything · Both',()=>{
 assert.equal(randomGroupOf({type:'2d-layers',style:'painted-3d'}),'ready-made');
 assert.equal(randomGroupOf({type:'3d',style:'pixel'}),'pixel-3d');
 assert.equal(randomGroupOf({type:'3d',style:'anime'}),'smooth-3d');
 assert.equal(randomGroupOf({type:'3d',style:'',own:true}),'yours');
 assert.deepEqual(readChoice(),{side:'any'});
 assert.deepEqual(choiceBody({side:'3d',set:'crew',setName:'Crew'}),{side:'3d',set:'crew'});
 assert.deepEqual(choiceBody({side:'2d',group:'yours'}),{side:'2d',group:'yours'});
});

test('the popover and the gallery dice draw without requests',()=>{
 const client={request:()=>new Promise(()=>{})};
 const html=renderToStaticMarkup(React.createElement(RandomPicker,{client,choice:{side:'3d',group:'pixel-3d'},onPick(){},onUpload(){},onClose(){}}));
 assert.match(html,/Pick at random from/);
 assert.match(html,/aria-pressed="true"[^>]*>3D</);
 assert.match(html,/Both/);
 const g=renderToStaticMarkup(React.createElement(AvatarGallery,{client,agentName:'Indigo',current:null,busy:'',onPick(){},onOwnFile(){},onClose(){}}));
 assert.match(g,/Pick one at random from what is shown \(R\)/);
});
