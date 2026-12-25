import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {randomBytes} from 'node:crypto';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'dpro-genvr-'));process.env.AGENT_PLAYER_DATA_DIR=root;process.env.DATABASE_PATH=path.join(root,'agent-player.db');process.env.JWT_SECRET=randomBytes(64).toString('hex');process.env.ENCRYPTION_KEY=randomBytes(32).toString('hex');
const {getDatabase,closeDatabase}=await import('../src/db/database.ts');const db=getDatabase();await db.initialize();
for(const id of ['studio-owner','studio-other'])db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES(?,?,?,'fixture','owner','active')").run(id,id+'@example.invalid',id);
const {default:Fastify}=await import('fastify');const {registerAuthGate}=await import('../src/auth/auth-gate.ts');const {generateToken}=await import('../src/auth/jwt.ts');const {genvrRoutes}=await import('../src/api/routes/genvr.ts');
const app=Fastify();registerAuthGate(app);await app.register(genvrRoutes);await app.ready();const headers=id=>({authorization:'Bearer '+generateToken(id,1)});const owner=headers('studio-owner'),other=headers('studio-other'),project={format:'genvr-studio',version:1,id:'fictional-world',title:'Fictional garden',world:{items:[]},play:{devices:['computer']}};
test.after(async()=>{await app.close();closeDatabase();fs.rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:100})});
test('private Studio projects persist without account creation and fail closed on stale writes',async()=>{
 const put=async(revision,p=project)=>app.inject({method:'PUT',url:'/api/genvr/projects/'+p.id,headers:owner,payload:{project:p,revision}});
 assert.equal((await app.inject({url:'/api/genvr/projects'})).statusCode,401);
 assert.deepEqual((await app.inject({url:'/api/genvr/projects',headers:owner})).json(),{projects:[]});
 const saved=await put(0);assert.equal(saved.statusCode,200);assert.equal(saved.json().revision,1);
 assert.equal((await app.inject({url:'/api/genvr/projects/'+project.id,headers:other})).statusCode,404);
 assert.deepEqual((await app.inject({url:'/api/genvr/projects',headers:other})).json().projects,[]);
 assert.equal((await put(0,{...project,title:'Stale window'})).statusCode,409);
 assert.deepEqual((await app.inject({url:'/api/genvr/projects/'+project.id,headers:owner})).json(),{project,revision:1,agents:[]});
 assert.equal((await put(1,{...project,title:'Saved update'})).json().revision,2);
 const row=db.prepare('SELECT document,revision FROM genvr_projects WHERE user_id=? AND id=?').get('studio-owner',project.id);assert.equal(JSON.parse(row.document).title,'Saved update');assert.equal(row.revision,2);
 assert.equal((await app.inject({method:'PUT',url:'/api/genvr/projects/bad',headers:owner,payload:{project,revision:0}})).statusCode,400);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM genvr_projects').get().n,1);
});

test('space membership and looks stay private and survive ordinary saves',async()=>{
 const roster=(await app.inject({url:'/api/genvr/agents',headers:owner})).json().agents;assert.ok(roster.length>0);const aid=roster[0].id;
 const save=async(agents,revision=0,pid='team-space',headers=owner)=>app.inject({method:'PUT',url:'/api/genvr/projects/'+pid,headers,payload:{project:{...project,id:pid},revision,...(agents===undefined?{}:{agents})}});
 assert.equal((await save([{id:aid,avatar:3}])).statusCode,200);
 assert.deepEqual((await app.inject({url:'/api/genvr/projects/team-space',headers:owner})).json().agents,[{id:aid,avatar:3}]);
 assert.equal((await save([{id:aid,avatar:7}],0)).statusCode,409);assert.equal((await save(undefined,1)).statusCode,200);
 assert.equal((await app.inject({url:'/api/genvr/projects',headers:owner})).json().projects.find(p=>p.id==='team-space').agentCount,1);
 for(const agents of [[{id:aid,avatar:9}],[{id:aid,avatar:1},{id:aid,avatar:2}],[{id:'not-an-agent',avatar:1}],[{id:aid,avatar:1,permissions:['all']}]])assert.equal((await save(agents,2)).statusCode,400);
 assert.equal((await save([{id:aid,avatar:5}],2)).statusCode,200);
 assert.equal((await app.inject({url:'/api/genvr/agents',headers:owner})).json().agents.find(a=>a.id===aid).avatar,5);
 assert.equal((await app.inject({url:'/api/genvr/agents',headers:other})).json().agents.find(a=>a.id===aid).avatar,null);
 assert.equal((await save([],0,'team-space',other)).statusCode,200);assert.deepEqual((await app.inject({url:'/api/genvr/projects/team-space',headers:other})).json().agents,[]);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM genvr_members WHERE user_id=?').get('studio-owner').n,1);
});
test('the team of a place: its members, and in a building with desks every agent with department and work',async()=>{
 const team=async(pid,headers=owner)=>app.inject({url:`/api/genvr/projects/${pid}/team`,headers});
 const roster=(await app.inject({url:'/api/genvr/agents',headers:owner})).json().agents,aid=roster[0].id;
 const save=(pid,params,agents)=>app.inject({method:'PUT',url:'/api/genvr/projects/'+pid,headers:owner,payload:{project:{...project,id:pid,world:{...project.world,instances:[{instanceId:'a',params}]}},revision:0,agents}});
 assert.equal((await save('plain-place',{crew:'talk'},[{id:aid,avatar:4}])).statusCode,200);
 assert.deepEqual((await team('plain-place')).json().agents,[{id:aid,name:roster[0].name,avatar:4}]);
 assert.equal((await save('company-place',{crew:'desk',crewRoom:'sales'},[])).statusCode,200);
 const rows=(await team('company-place')).json().agents;
 assert.equal(rows.length,roster.length);const one=rows.find(a=>a.id===aid);
 assert.equal(one.chosen,true);assert.equal(one.avatar,4);assert.equal(one.working,false);assert.equal(typeof one.lead,'boolean');
 assert.ok(rows.every(a=>Object.keys(a).every(k=>['id','name','avatar','department','lead','working','chosen'].includes(k))));
 assert.equal((await team('company-place',other)).statusCode,404);assert.equal((await app.inject({url:'/api/genvr/projects/company-place/team'})).statusCode,401);
});

test('GV1 agents: a space is made like the create page, only with the create page choices and a verified SDK',async()=>{
 const post=payload=>app.inject({method:'POST',url:'/api/genvr/projects',headers:owner,payload});
 const good={kind:'game',title:' Agent shop ',style:'voxel',starter:'empty',sizeTier:'small',play:{view:'side',orientation:'portrait',moves:['dash'],devices:['phone','tv']}};
 assert.equal((await app.inject({method:'POST',url:'/api/genvr/projects',payload:good})).statusCode,401);
 for(const bad of [{...good,kind:'song'},{title:'No kind'},[]])assert.equal((await post(bad)).statusCode,400,JSON.stringify(bad));
 const made=await post(good);
 if(made.statusCode===409){assert.equal(made.json().code,'genvr_unavailable');return;}
 for(const bad of [{...good,title:''},{...good,title:'x'.repeat(121)},{...good,style:'anime'},{...good,sizeTier:'gigantic'},{...good,starter:'island'},{...good,play:{...good.play,view:'top'}},{...good,play:{...good.play,devices:[]}},{...good,extra:1},{kind:'film',title:'A',film:{look:'no-such-look'}},{kind:'film',title:'A',film:{sizes:[]}}])assert.equal((await post(bad)).statusCode,400,JSON.stringify(bad));
 assert.equal(made.statusCode,200);const {id,revision}=made.json();assert.equal(revision,1);
 const saved=(await app.inject({url:'/api/genvr/projects/'+id,headers:owner})).json();
 if(saved.project.world.voxels?.generator===2){// a runtime whose films have worlds
  const film=await post({kind:'film',title:'Two worlds',film:{},worlds:[id]});assert.equal(film.statusCode,200);
  const made=(await app.inject({url:'/api/genvr/projects/'+film.json().id,headers:owner})).json().project;assert.equal(made.worlds.list[0].title,'Agent shop');assert.equal(made.world.style.base,'voxel');
  for(const bad of [{worlds:['no-such-space']},{worlds:'x'},{worlds:[id],world:{style:'voxel'}}])assert.equal((await post({kind:'film',title:'A',film:{},...bad})).statusCode,400,JSON.stringify(bad));
  assert.equal((await app.inject({method:'POST',url:'/api/genvr/projects',headers:other,payload:{kind:'film',title:'A',film:{},worlds:[id]}})).statusCode,400,'another person cannot copy it');
 }
 assert.equal(saved.project.title,'Agent shop');assert.equal(saved.project.world.style.base,'voxel');assert.deepEqual(saved.project.play,{orientation:'portrait',view:'side',moves:['dash'],devices:['phone','tv']});
 assert.equal((await app.inject({url:'/api/genvr/projects/'+id,headers:other})).statusCode,404);
});

test('My work: every row has its kind, its film facts and when it was saved, newest first; older works get a kind',async()=>{
 const put=(id,extra={},revision=0)=>app.inject({method:'PUT',url:'/api/genvr/projects/'+id,headers:other,payload:{project:{...project,id,...extra},revision}});
 const list=async()=>(await app.inject({url:'/api/genvr/projects',headers:other})).json().projects;
 for(const [id,extra] of [['w-game',{kind:'game'}],['w-film',{kind:'film',title:'Rima',film:{look:'clay'}}],['w-old',{title:'Island film',world:{style:{base:'blocky'},instances:[]}}],['w-old-game',{title:'Island film',world:{style:{base:'blocky'},instances:[{}]}}]])assert.equal((await put(id,extra)).statusCode,200);
 db.prepare("UPDATE genvr_projects SET updated_at=NULL WHERE user_id='studio-other'").run();
 assert.equal((await put('w-film',{kind:'series',title:'Rima',film:{look:'clay'},filmInfo:{look:'puppet',seconds:54,episodes:2}},1)).statusCode,200);
 const rows=await list(),row=id=>rows.find(r=>r.id===id);
 assert.equal(rows[0].id,'w-film');assert.equal(rows[0].kind,'series');assert.deepEqual(rows[0].film,{look:'puppet',seconds:54,episodes:2});assert.match(rows[0].updatedAt,/^\d{4}-.*Z$/);
 assert.equal(row('w-game').kind,'game');assert.equal(row('w-game').updatedAt,null);assert.equal(row('w-old').kind,'film');assert.equal(row('w-old-game').kind,'game');
});

test('the company building: made once with a desk for everybody, changed by the setup only until it is opened, never replaced',async()=>{
 const who=headers('studio-owner'),url='/api/genvr/company',get=(path='')=>app.inject({url:url+path,headers:who}),post=payload=>app.inject({method:'POST',url,headers:who,payload});
 assert.equal((await app.inject({url})).statusCode,401);assert.equal((await app.inject({method:'POST',url,payload:{}})).statusCode,401);
 const first=await get();if(first.statusCode===409){assert.equal(first.json().code,'genvr_unavailable');assert.equal((await post({})).statusCode,409);return;}
 const {place,agents,departments}=first.json();assert.equal(place,null);assert.ok(agents>0);assert.ok(Number.isInteger(departments));
 assert.equal((await get('/picture')).statusCode,404,'nothing stands yet');
 for(const bad of ['?rooms=gold','?shape=cube','?people=9'])assert.equal((await get('/picture'+bad)).statusCode,400,bad);
 for(const bad of [{rooms:'gold'},{shape:1},{title:'x'},[]])assert.equal((await post(bad)).statusCode,400,JSON.stringify(bad));
 const preview=(await get('/picture?rooms=scary&shape=tower')).json();assert.equal(preview.shape,'tower');assert.equal(preview.rooms,'scary');assert.equal(preview.agents,agents);assert.ok(preview.seats.length>=agents);
 const made=(await post({rooms:'cute'})).json();assert.equal(made.made,true);
 const again=(await post({rooms:'cool',shape:'round'})).json();assert.deepEqual(again,{id:made.id,made:false});
 const stands=(await get('/picture')).json();assert.equal(stands.rooms,'cool');assert.equal(stands.shape,'round');
 const row=(await app.inject({url:'/api/genvr/projects',headers:who})).json().projects.filter(p=>p.company);assert.equal(row.length,1);assert.equal(row[0].id,made.id);assert.equal(row[0].company.floors,stands.floors);
 const saved=(await app.inject({url:'/api/genvr/projects/'+made.id,headers:who})).json();assert.equal(saved.project.title,'My company');assert.equal(saved.project.world.style.base,'voxel');
 assert.equal((await app.inject({method:'PUT',url:'/api/genvr/projects/'+made.id,headers:who,payload:{project:{...saved.project,title:'Our house'},revision:saved.revision}})).statusCode,200);
 assert.deepEqual((await post({rooms:'nature'})).json(),{id:made.id,made:false});assert.equal((await get('/picture')).json().rooms,'cool','the owner has it now');
 assert.equal((await get()).json().place.title,'Our house');
 assert.equal((await app.inject({url:url+'/picture',headers:other})).statusCode,404,'only its owner sees it');
});
