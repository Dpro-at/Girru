import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {randomBytes} from 'node:crypto';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'dpro-genvr-'));process.env.AGENT_PLAYER_DATA_DIR=root;process.env.DATABASE_PATH=path.join(root,'agent-player.db');process.env.JWT_SECRET=randomBytes(64).toString('hex');process.env.ENCRYPTION_KEY=randomBytes(32).toString('hex');
const {getDatabase,closeDatabase}=await import('../src/db/database.ts');const db=getDatabase();await db.initialize();
for(const id of ['studio-owner','studio-other'])db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES(?,?,?,'fixture','owner','active')").run(id,id+'@example.invalid',id);
const {default:Fastify}=await import('fastify');const {registerAuthGate}=await import('../src/auth/auth-gate.ts');const {generateToken}=await import('../src/auth/jwt.ts');const {genvrRoutes}=await import('../src/api/routes/genvr.ts');
const app=Fastify();registerAuthGate(app);await app.register(genvrRoutes);await app.ready();const headers=id=>({authorization:'Bearer '+generateToken(id,1)});const owner=headers('studio-owner'),other=headers('studio-other'),project={format:'genvr-studio',version:1,id:'fictional-world',title:'Fictional garden',world:{items:[]},play:{devices:['computer']}};
test.after(async()=>{await app.close();closeDatabase()})
test('Live storage is private, revision checked and included in a database snapshot',async()=>{
 const id=crypto.randomUUID(),base='/api/genvr/live',url=base+'/'+id;
 const record={id,name:'First',kit:'voxel',design:{mode:'wide',lang:'en',scene:'Live',alignment:'center',typeSize:0,ink:'',hideCamera:false,hideTicker:false,shape:'Auto',hidden:[],camera:'',backdrop:'',program:'',guest:'',sources:{},texts:{en:{},ar:{}},platforms:{youtube:'test'}}};
 const put=(revision,headers=owner)=>app.inject({method:'PUT',headers,url,payload:{record,revision}});
 const act=(action,revision,headers=owner)=>app.inject({method:'POST',headers,url,payload:{action,revision,name:'Mine'}});
 assert.equal((await put(0)).statusCode,200);assert.equal((await put(0)).statusCode,409);
 assert.equal((await put(0,other)).statusCode,404);
 assert.equal((await app.inject({headers:other,url})).statusCode,404);
 assert.equal((await act('remove',1,other)).statusCode,404);
 assert.deepEqual((await app.inject({headers:owner,url})).json().design,record.design);
 const list=(await app.inject({headers:owner,url:base})).json().items;
 assert.deepEqual(list[0].platforms,['youtube']);assert.ok(!('design' in list[0]));
 assert.equal((await act('rename',1)).json().name,'Mine');
 assert.equal((await act('duplicate',2)).json().name,'Mine copy');
 assert.equal((await act('remove',2)).statusCode,200);assert.equal((await app.inject({headers:owner,url})).statusCode,404);
 assert.equal((await act('restore',3)).json().revision,4);
 record.design.camera='outside';assert.equal((await put(4)).statusCode,400);
 const big='data:image/png;base64,'+'A'.repeat(6000000);Object.assign(record.design,{camera:big,guest:big,program:big});assert.equal((await put(4)).statusCode,413);
 const file=path.join(root,'snapshot.db');await db.backup(file);
 const {default:Sqlite}=await import('better-sqlite3');const copy=new Sqlite(file);
 assert.equal(copy.prepare('SELECT count(*) n FROM genvr_live').get().n,2);
 copy.prepare('DELETE FROM users WHERE id=?').run('studio-owner');assert.equal(copy.prepare('SELECT count(*) n FROM genvr_live').get().n,0);copy.close()
});
