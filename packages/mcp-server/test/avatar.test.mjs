// AVATAR-01: workspace_avatar — the owner's agents' avatars through MCP, same gates as the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,mkdir,symlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {workspaceAvatarDefinition,workspaceAvatarTool,talkMode} from '../src/domains/avatar.ts';

const V='1764950000000-0a1b2c3d';
const PNG=Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),Buffer.from('fake png body')]);
const glb=()=>{const b=Buffer.alloc(40);b.write('glTF',0,'latin1');b.writeUInt32LE(2,4);b.writeUInt32LE(40,8);return b;};
const cur={id:V,kind:'picture',label:'mira.png',createdAt:'2026-12-05T10:00:00.000Z',format:'PNG',file:'/secret'};
const fixture=(role='owner')=>{const calls=[];return {calls,backend:{request:async(method,path,body)=>{calls.push({method,path,body});
 if(path==='/api/auth/me')return {user:{role,status:'active'}};
 if(path==='/api/agents')return {agents:[{id:'mira',name:'Mira'},{id:'sub',name:'Sub',subAgentOf:'mira'},{id:'small-local-agent'}]};
 if(method==='GET')return {current:cur,versions:[cur],forgotten:[]};
 return {version:{...cur,missing:body.kind==='layers'?['mouth_open']:[]},previous:null,wasInUse:true,status:{current:cur,versions:[cur],forgotten:[]}};}}};};
const posts=calls=>calls.filter(c=>c.method==='POST').map(c=>({...c.body,...(c.body.data?{data:'<b64>'}:{}),...(c.body.layers?{layers:c.body.layers.map(l=>l.name)}:{})}));
const dir=await mkdtemp(join(tmpdir(),'mcp-avatar-'));
test.after(()=>rm(dir,{recursive:true,force:true}));

test('reads: list skips sub-agents, status shows safe fields only',async()=>{
 const {calls,backend}=fixture();
 const l=await workspaceAvatarTool({operation:'list'},backend);
 assert.deepEqual(l.data.agents.map(a=>a.agentId),['mira']);
 const s=await workspaceAvatarTool({operation:'status',agentId:'mira'},backend);
 assert.equal(s.data.current.id,V);assert.equal(s.data.current.file,undefined);
 assert.equal(posts(calls).length,0);
 assert.equal(workspaceAvatarDefinition.inputSchema.additionalProperties,false);
});

test('changes need confirmed:true and the active owner; bad ids are refused before any request',async()=>{
 const {calls,backend}=fixture();
 await assert.rejects(()=>workspaceAvatarTool({operation:'remove',agentId:'mira'},backend),/confirmed/);
 await assert.rejects(()=>workspaceAvatarTool({operation:'use_version',agentId:'mira',version:'../x',confirmed:true},backend),/version/);
 await assert.rejects(()=>workspaceAvatarTool({operation:'status',agentId:'../x'},backend),/agent/);
 await assert.rejects(()=>workspaceAvatarTool({operation:'remove',agentId:'mira',confirmed:true,extra:1},backend),/not used/);
 assert.equal(calls.length,0);
 const member=fixture('member');
 await assert.rejects(()=>workspaceAvatarTool({operation:'status',agentId:'mira'},member.backend),/owner/);
});

test('every page action maps to the avatar route; files are sorted by their bytes',async()=>{
 const {calls,backend}=fixture();
 await writeFile(join(dir,'face.png'),PNG);await writeFile(join(dir,'model.vrm'),glb());await writeFile(join(dir,'fake.png'),'<svg/>');
 const layers=join(dir,'kit');await mkdir(layers);
 for(const n of ['face.png','eyes_open.png','notes.txt','talk.json','other.json'])await writeFile(join(layers,n),PNG);
 const run=a=>workspaceAvatarTool({agentId:'mira',confirmed:true,...a},backend);
 await run({operation:'import_file',path:join(dir,'face.png'),label:'Mira'});
 await run({operation:'import_file',path:join(dir,'model.vrm')});
 const r=await run({operation:'import_file',path:layers});
 assert.match(r.message,/mouth_open/);
 await run({operation:'use_version',version:V});await run({operation:'remove'});
 await run({operation:'forget_version',version:V});await run({operation:'bring_back',version:V});
 assert.deepEqual(posts(calls),[
  {action:'add',kind:'picture',name:'face.png',label:'Mira',data:'<b64>'},{action:'add',kind:'model',name:'model.vrm',data:'<b64>'},
  {action:'add',kind:'layers',label:'kit',layers:['eyes_open.png','face.png','talk.json']},
  {action:'use',version:V},{action:'remove'},{action:'forget',version:V},{action:'bring_back',version:V}]);
 assert.ok(calls.filter(c=>c.method==='POST').every(c=>c.path==='/api/agents/mira/avatar'));
 await assert.rejects(()=>run({operation:'import_file',path:join(dir,'fake.png')}),e=>e.status===415);
 await assert.rejects(()=>run({operation:'import_file',path:'face.png'}),/absolute/);
 await symlink(join(dir,'face.png'),join(dir,'link.png'));
 await assert.rejects(()=>run({operation:'import_file',path:join(dir,'link.png')}),/not found/);
});

test('AV11/AV12: gallery reads, show_expression needs no confirmation, use_avatar does',async()=>{
 const calls=[];const backend={request:async(method,path,body)=>{calls.push({method,path,body});
  if(path==='/api/auth/me')return {user:{role:'owner',status:'active'}};
  if(path==='/api/avatar-library')return {avatars:[{id:'mira',name:'Mira',type:'2d-layers',gender:'girl',framing:'half-body',style:'painted-3d',expressions:[{id:'smile',label:'Smile',talk:true}],usable:true,secret:'x'}]};
  if(body?.action==='expression')return {expression:body.expression,until:body.expression?'2026-12-06T20:00:00.000Z':null};
  return {version:{...cur,info:{source:'mira',expressions:[{id:'smile'}]}},previous:V,status:{current:cur,versions:[cur],forgotten:[]}};}};
 const g=await workspaceAvatarTool({operation:'gallery'},backend);
 assert.deepEqual(g.data.avatars,[{id:'mira',name:'Mira',type:'2d-layers',gender:'girl',framing:'half-body',style:'painted-3d',side:'2d',expressions:['smile'],usable:true,fromStore:false}]);
 const e=await workspaceAvatarTool({operation:'show_expression',agentId:'mira',expression:'smile',seconds:4},backend);
 assert.equal(e.data.expression,'smile');
 const n=await workspaceAvatarTool({operation:'show_expression',agentId:'mira',expression:'normal'},backend);
 assert.equal(n.data.expression,null);
 await assert.rejects(()=>workspaceAvatarTool({operation:'show_expression',agentId:'mira',expression:'x_salute'},backend),/expression/);
 await assert.rejects(()=>workspaceAvatarTool({operation:'use_avatar',agentId:'mira',avatar:'mira'},backend),/confirmed/);
 await assert.rejects(()=>workspaceAvatarTool({operation:'use_avatar',agentId:'mira',avatar:'../x',confirmed:true},backend),/gallery/);
 const u=await workspaceAvatarTool({operation:'use_avatar',agentId:'mira',avatar:'mira',confirmed:true},backend);
 assert.equal(u.data.previous,V);assert.equal(u.data.version.from,'mira');
 assert.deepEqual(calls.filter(c=>c.method==='POST').map(c=>c.body),[{action:'expression',expression:'smile',seconds:4},{action:'expression',expression:null},{action:'use_library',avatar:'mira'}]);
});

test('AV14: set_view needs confirmation and a known view, answers with the previous view',async()=>{
 const calls=[];const backend={request:async(method,path,body)=>{calls.push({method,path,body});
  if(path==='/api/auth/me')return {user:{role:'owner',status:'active'}};
  return {previousView:'half',status:{current:null,view:body.view,versions:[],forgotten:[]}};}};
 await assert.rejects(()=>workspaceAvatarTool({operation:'set_view',agentId:'mira',view:'full'},backend),/confirmed/);
 await assert.rejects(()=>workspaceAvatarTool({operation:'set_view',agentId:'mira',view:'legs',confirmed:true},backend),/view/);
 const r=await workspaceAvatarTool({operation:'set_view',agentId:'mira',view:'full',confirmed:true},backend);
 assert.equal(r.data.previousView,'half');assert.equal(r.data.status.view,'full');
 assert.deepEqual(calls.filter(c=>c.method==='POST').map(c=>c.body),[{action:'view',view:'full'}]);
});

test('AV13: show_gesture needs no confirmation and a known pose',async()=>{
 const calls=[];const backend={request:async(method,path,body)=>{calls.push({method,path,body});
  if(path==='/api/auth/me')return {user:{role:'owner',status:'active'}};
  return {gesture:body.gesture,gestureUntil:body.gesture?'2026-12-06T20:00:00.000Z':null};}};
 const r=await workspaceAvatarTool({operation:'show_gesture',agentId:'mira',gesture:'wave',seconds:3},backend);
 assert.equal(r.data.gesture,'wave');
 const back=await workspaceAvatarTool({operation:'show_gesture',agentId:'mira',gesture:'rest'},backend);
 assert.equal(back.data.gesture,null);
 await assert.rejects(()=>workspaceAvatarTool({operation:'show_gesture',agentId:'mira',gesture:'salute'},backend),/gesture/);
 assert.deepEqual(calls.filter(c=>c.method==='POST').map(c=>c.body),[{action:'gesture',gesture:'wave',seconds:3},{action:'gesture',gesture:null}]);
});

test('show_gesture knows clap and ok',async()=>{
 const backend={request:async(method,path,body)=>path==='/api/auth/me'?{user:{role:'owner',status:'active'}}:{gesture:body.gesture,gestureUntil:'2026-12-07T20:00:00.000Z'}};
 for(const g of ['clap','ok']) assert.equal((await workspaceAvatarTool({operation:'show_gesture',agentId:'mira',gesture:g},backend)).data.gesture,g);
});

test('status says how the face talks: frames of its own talking video, or painted mouths',()=>{
 assert.equal(talkMode({kind:'layers',parts:['face','talk_rest','talk_mouths','talk_eyes','talk']}),'take');
 assert.equal(talkMode({kind:'layers',parts:['face','mouth_closed','talk_rest']}),'painted');
 assert.equal(talkMode({kind:'picture'}),null);
 assert.match(workspaceAvatarDefinition.description,/next pause in its voice/);
});

test('start_avatar_design opens the "Make your own…" chat (confirmed, owner only) and sends nothing else',async()=>{
 const {calls,backend}=fixture();
 await assert.rejects(()=>workspaceAvatarTool({operation:'start_avatar_design',agentId:'mira'},backend),/confirmed/);
 await assert.rejects(()=>workspaceAvatarTool({operation:'start_avatar_design',agentId:'mira',confirmed:true,path:'/Users/example/photo.png'},backend),/not used/);
 assert.equal(calls.length,0);
 const ok=fixture();ok.backend.request=(orig=>async(method,path,body)=>method==='POST'?(ok.calls.push({method,path,body}),{conversation:{id:'c-123456789',title:'Avatar for Mira'}}):orig(method,path,body))(ok.backend.request);
 const r=await workspaceAvatarTool({operation:'start_avatar_design',agentId:'mira',confirmed:true},ok.backend);
 assert.deepEqual(posts(ok.calls),[{action:'design'}]);
 assert.equal(ok.calls.find(c=>c.method==='POST').path,'/api/agents/mira/avatar');
 assert.deepEqual(r.data,{conversationId:'c-123456789',title:'Avatar for Mira'});
 assert.match(r.message,/nothing has been sent/);
 assert.ok(workspaceAvatarDefinition.inputSchema.properties.operation.enum.includes('start_avatar_design'));
 const member=fixture('member');
 await assert.rejects(()=>workspaceAvatarTool({operation:'start_avatar_design',agentId:'mira',confirmed:true},member.backend),/owner/);
});

test('AV17: one library — gallery side and filters, add_to_library, use a 3D item, voice per agent',async()=>{
 const calls=[];const backend={request:async(method,path,body)=>{calls.push({method,path,body});
  if(path==='/api/auth/me')return {user:{role:'owner',status:'active'}};
  if(path==='/api/avatar-library'&&method==='GET')return {avatars:[
   {id:'mira',name:'Mira',type:'2d-layers',gender:'girl',framing:'half-body',style:'painted-3d',expressions:[],usable:true},
   {id:'genvr-robot',name:'Standard robot',type:'3d',gender:'none',framing:'full-body',style:'pixel',expressions:[],usable:true,body:'robot',format:'GenVR'},
   {id:'own-0a1b2c3d4e',name:'Me',type:'3d',gender:'none',framing:'full-body',style:'',expressions:[],usable:true,own:true,format:'GLB'}]};
  if(path==='/api/avatar-library')return {avatar:{id:'own-0a1b2c3d4e',name:'model',type:'3d',format:'GLB'}};
  if(method==='GET')return {current:null,view:'half',voice:'voice-ar_1',versions:[],forgotten:[]};
  return {previousVoice:null,previous:null,version:cur,status:{current:null,view:'half',voice:body.voice||null,versions:[],forgotten:[]}};}};
 const g=await workspaceAvatarTool({operation:'gallery',side:'3d'},backend);
 assert.deepEqual(g.data.avatars.map(a=>[a.id,a.side,a.body??null,a.own??false]),[['genvr-robot','3d','robot',false],['own-0a1b2c3d4e','3d',null,true]]);
 assert.deepEqual((await workspaceAvatarTool({operation:'gallery',style:'pixel'},backend)).data.avatars.map(a=>a.id),['genvr-robot']);
 await assert.rejects(()=>workspaceAvatarTool({operation:'gallery',side:'4d'},backend),/side/);
 await writeFile(join(dir,'me.glb'),glb());
 await assert.rejects(()=>workspaceAvatarTool({operation:'add_to_library',path:join(dir,'me.glb')},backend),/confirmed/);
 const a=await workspaceAvatarTool({operation:'add_to_library',path:join(dir,'me.glb'),confirmed:true},backend);
 assert.equal(a.data.avatar.id,'own-0a1b2c3d4e');assert.equal(a.data.avatar.side,'3d');
 const imp=calls.find(c=>c.method==='POST'&&c.path==='/api/avatar-library');
 assert.equal(imp.body.action,'import');assert.equal(imp.body.kind,'model');
 await workspaceAvatarTool({operation:'use_avatar',agentId:'mira',avatar:'genvr-robot',confirmed:true},backend);
 assert.equal((await workspaceAvatarTool({operation:'status',agentId:'mira'},backend)).data.voice,'voice-ar_1');
 await assert.rejects(()=>workspaceAvatarTool({operation:'set_voice',agentId:'mira',voice:'v1'},backend),/confirmed/);
 await assert.rejects(()=>workspaceAvatarTool({operation:'set_voice',agentId:'mira',voice:'../x',confirmed:true},backend),/voice/);
 const v=await workspaceAvatarTool({operation:'set_voice',agentId:'mira',voice:'v1',confirmed:true},backend);
 assert.equal(v.data.status.voice,'v1');assert.equal(v.data.previousVoice,null);
 assert.deepEqual(calls.filter(c=>c.method==='POST'&&c.path==='/api/agents/mira/avatar').map(c=>c.body),[{action:'use_library',avatar:'genvr-robot'},{action:'voice',voice:'v1'}]);
 // AV7 (D1): the language it speaks in goes with the voice; empty = automatic; a bad tag is refused before any call.
 await assert.rejects(()=>workspaceAvatarTool({operation:'set_voice',agentId:'mira',voice:'v1',language:'Arabic',confirmed:true},backend),/language/);
 await workspaceAvatarTool({operation:'set_voice',agentId:'mira',voice:'v1',language:'ar',confirmed:true},backend);
 await workspaceAvatarTool({operation:'set_voice',agentId:'mira',voice:'v1',language:'',confirmed:true},backend);
 assert.deepEqual(calls.filter(c=>c.method==='POST'&&c.path==='/api/agents/mira/avatar').slice(-2).map(c=>c.body),[{action:'voice',voice:'v1',language:'ar'},{action:'voice',voice:'v1',language:''}]);
});

test('AV19: rename, forget and restore only your own library avatars, with confirmed',async()=>{
 const {calls,backend}=fixture();
 await assert.rejects(()=>workspaceAvatarTool({operation:'forget_library_avatar',avatar:'own-1234567890'},backend),/confirmed/);
 await assert.rejects(()=>workspaceAvatarTool({operation:'forget_library_avatar',avatar:'mira',confirmed:true},backend),/your own avatars/);
 const f=await workspaceAvatarTool({operation:'forget_library_avatar',avatar:'own-1234567890',confirmed:true},backend);
 assert.match(f.message,/restore_library_avatar/);
 await workspaceAvatarTool({operation:'rename_library_avatar',avatar:'own-1234567890',label:' Ninja ',confirmed:true},backend);
 await workspaceAvatarTool({operation:'restore_library_avatar',avatar:'own-1234567890',confirmed:true},backend);
 assert.deepEqual(calls.filter(c=>c.method==='POST').map(c=>[c.path,c.body]),[
  ['/api/avatar-library',{action:'forget',avatar:'own-1234567890'}],
  ['/api/avatar-library',{action:'rename',avatar:'own-1234567890',name:'Ninja'}],
  ['/api/avatar-library',{action:'restore',avatar:'own-1234567890'}]]);
});

test('AV20 use_random: owner gate, choice checked, sends side/group/set and the try to replace',async()=>{
 const {calls,backend}=fixture();
 await assert.rejects(()=>workspaceAvatarTool({operation:'use_random',agentId:'mira'},backend),/confirmed/);
 await assert.rejects(()=>workspaceAvatarTool({operation:'use_random',agentId:'mira',group:'all',confirmed:true},backend),/group/);
 await assert.rejects(()=>workspaceAvatarTool({operation:'use_random',agentId:'mira',group:'yours',set:'crew',confirmed:true},backend),/not both/);
 await assert.rejects(()=>workspaceAvatarTool({operation:'gallery',side:'any'},backend),/side/);
 assert.equal(calls.length,0);
 await assert.rejects(()=>workspaceAvatarTool({operation:'use_random',agentId:'mira',confirmed:true},fixture('member').backend),/owner/);
 const r=await workspaceAvatarTool({operation:'use_random',agentId:'mira',side:'3d',group:'pixel-3d',version:V,confirmed:true},backend);
 assert.deepEqual(posts(calls),[{action:'use_random',side:'3d',group:'pixel-3d',replace:V}]);
 assert.match(r.message,/picked at random/);
 assert.ok(workspaceAvatarDefinition.inputSchema.properties.operation.enum.includes('use_random_for_all'));
});

test('AV20 use_random_for_all gives only agents with no avatar, spreading picks',async()=>{
 const calls=[];let n=0;
 const backend={request:async(method,path,body)=>{calls.push({method,path,body});
  if(path==='/api/auth/me')return {user:{role:'owner',status:'active'}};
  if(path==='/api/agents')return {agents:[{id:'mira',name:'Mira'},{id:'kai',name:'Kai'},{id:'rio',name:'Rio'}]};
  if(method==='GET')return {current:path.includes('/mira/')?cur:null,versions:[],forgotten:[]};
  return {avatar:{id:`a${++n}`,name:`A${n}`},version:cur,previous:null,status:{}};}};
 const r=await workspaceAvatarTool({operation:'use_random_for_all',side:'2d',confirmed:true},backend);
 assert.deepEqual(r.data.agents.map(a=>a.agentId),['kai','rio']);
 const p=calls.filter(c=>c.method==='POST').map(c=>c.body);
 assert.deepEqual(p,[{action:'use_random',side:'2d',exclude:[]},{action:'use_random',side:'2d',exclude:['a1']}]);
});

test('AVATAR-2D-MOTION-01: show_motion needs no confirmation, plain move ids only, auto goes back',async()=>{
 const calls=[];const backend={request:async(method,path,body)=>{calls.push({method,path,body});
  if(path==='/api/auth/me')return {user:{role:'owner',status:'active'}};
  return {motion:body.motion,motionUntil:body.motion?'2026-12-16T20:00:00.000Z':null};}};
 const r=await workspaceAvatarTool({operation:'show_motion',agentId:'mira',motion:'rain-walk',seconds:5},backend);
 assert.equal(r.data.motion,'rain-walk');
 const back=await workspaceAvatarTool({operation:'show_motion',agentId:'mira',motion:'auto'},backend);
 assert.equal(back.data.motion,null);
 await assert.rejects(()=>workspaceAvatarTool({operation:'show_motion',agentId:'mira',motion:'Rain Walk'},backend),/move/);
 assert.deepEqual(calls.filter(c=>c.method==='POST').map(c=>c.body),[{action:'motion',motion:'rain-walk',seconds:5},{action:'motion',motion:null}]);
});
