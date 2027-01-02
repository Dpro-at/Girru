// INBOX-BUILD-01: where "Always allow" is kept. It works while the device store is locked or has a new key,
// holds no name, and never leaves this computer. Throwaway database, no network.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {randomBytes} from 'node:crypto';
import Database from 'better-sqlite3';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'person-task-rules-storage-'));
Object.assign(process.env,{HOME:dir,DATABASE_PATH:path.join(dir,'test.db'),AGENT_PLAYER_DATA_DIR:dir,AGENT_PLAYER_CONFIG_DIR:path.join(dir,'config'),AGENT_PLAYER_DB:'sqlite',AGENT_PLAYER_BACKGROUND:'off',JWT_SECRET:randomBytes(64).toString('hex'),ENCRYPTION_KEY:randomBytes(32).toString('hex')});console.log=()=>{};console.warn=()=>{};
const {getDatabase,closeDatabase}=await import('../src/db/database.ts');await getDatabase().initialize();test.after(()=>closeDatabase());
const {q,sql}=await import('../src/repositories/sql-steps.ts'),{keepPersonTaskRule,personTaskRule,personTaskRules,dropPersonTaskRule}=await import('../src/accounts/person-task-rules.ts');
const {createDeviceSqlCodec,installDeviceSqlCodec}=await import('../src/devices/storage.ts');
const {installCapture,syncedTables,collectBatch}=await import('../src/services/online/changes.ts'),{makeCopyFile}=await import('../src/services/online/full-copy.ts');
await q.run("INSERT INTO users(id,email,username,password_hash,role,status) VALUES('owner','owner@example.invalid','owner','x','owner','active')");

const db=()=>getDatabase().getDb(),stored=()=>db().prepare('SELECT * FROM person_task_rules ORDER BY link_id').all();
const rule=(link_id,more={})=>({link_id,person_id:'GR-sara',project_id:'project-1',project_print:'print-1',...more});
const keep=r=>sql().tx(()=>keepPersonTaskRule('owner','account-1',r)),read=link=>sql().read(personTaskRule('owner','account-1',link)),list=()=>sql().read(personTaskRules('owner','account-1')),drop=link=>sql().tx(()=>dropPersonTaskRule('owner','account-1',link));
const task=(id,link,name,at,account='account-1')=>q.run("INSERT INTO people_tasks(id,user_id,account_id,direction,link_id,person_id,person_name,device_id,text,state,created_at,updated_at) VALUES(?,'owner',?,'in',?,'GR-sara',?,'device-1','x','done',?,?)",id,account,link,name,at,at);

test('the name is read from the latest task of this link and account, and is not stored with the rule',async()=>{
 await keep(rule('link-1',{person_name:'Sara Private'}));
 assert.deepEqual(Object.keys(stored()[0]).sort(),['account_id','created_at','link_id','person_id','project_id','project_print','user_id']);assert.equal(JSON.stringify(stored()).includes('Private'),false);
 assert.equal((await read('link-1')).person_name,'GR-sara','no task left: the public id');
 await task('t1','link-1','Sara',1);await task('t2','link-1','Sara Renamed',2);await task('t3','link-2','Other link',3);await task('t4','link-1','Other account',4,'account-2');
 assert.equal((await read('link-1')).person_name,'Sara Renamed');assert.deepEqual((await list()).map(r=>r.person_name),['Sara Renamed']);
 assert.equal(await drop('link-1'),true);
});

test('kept, read, replaced and taken back with the device store unlocked, locked and under a new key',async()=>{
 const lock=installDeviceSqlCodec(createDeviceSqlCodec(randomBytes(32),'local'));
 await keep(rule('link-1'));assert.equal((await read('link-1')).project_id,'project-1');

 lock();await assert.rejects(()=>q.all('SELECT * FROM computer_peers'),/computer_storage_locked/,'the device store itself stays locked');
 assert.equal((await read('link-1')).project_id,'project-1');await keep(rule('link-1',{project_id:'project-2'}));await keep(rule('link-2'));
 assert.equal(await drop('link-2'),true);assert.equal(await drop('link-2'),false);assert.equal(await read('link-2'),undefined);

 const lockAgain=installDeviceSqlCodec(createDeviceSqlCodec(randomBytes(32),'local'));
 assert.deepEqual((await list()).map(r=>[r.link_id,r.project_id]),[['link-1','project-2']]);assert.equal(await drop('link-1'),true);assert.deepEqual(stored(),[]);lockAgain();
});

test('never in the changes sent online, nor in the full copy',async()=>{
 installCapture(db(),'computer-a');assert.equal(syncedTables(db()).some(t=>t.name==='person_task_rules'),false);
 assert.equal(syncedTables(db()).some(t=>t.name==='friend_task_chats'),true,'the limits of a friend\'s task go with its chats');
 await keep(rule('link-1'));await keep(rule('link-1',{project_id:'project-2'}));await drop('link-1');await keep(rule('link-2'));
 // A shared row changes too, so the batch is really being recorded.
 await task('t5','link-2','Sara',5);
 const tables=new Set(collectBatch(db()).changes.map(c=>c.t));assert.equal(tables.has('people_tasks'),true);assert.equal(tables.has('person_task_rules'),false);
 const file=path.join(dir,'copy.db');makeCopyFile(db(),file);const copy=new Database(file,{readonly:true});
 try{assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM person_task_rules').get().n,0);assert.ok(copy.prepare('SELECT COUNT(*) AS n FROM people_tasks').get().n>0);}finally{copy.close();}
 assert.equal(stored().length,1,'still on this computer');
});
