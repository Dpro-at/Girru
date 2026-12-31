// The background loop and the app read the sync list at the same time. Reading also records changes that just finished.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import Module from 'node:module';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import ts from 'typescript';
import Database from 'better-sqlite3';
const source=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../src'),temporary=fs.mkdtempSync(path.join(tmpdir(),'sync-races-'));
process.env.HOME=temporary;process.env.AGENT_PLAYER_CONFIG_DIR=path.join(temporary,'config');process.env.DATABASE_PATH=path.join(temporary,'unused.db');process.env.JWT_SECRET=randomBytes(64).toString('hex');process.env.NODE_ENV='test';
const steps=await import('../src/repositories/sql-steps.ts'),{ComputerSyncRepository}=await import('../src/repositories/computer-sync.ts');
// Compile the actual module with explicit test dependencies. Any unlisted import fails closed.
function load(file,dependencies){const filename=path.join(source,file),module=new Module(filename);module.filename=filename;module.require=name=>{if(!(name in dependencies))throw Error('Unexpected dependency: '+name);return dependencies[name];};module._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,filename);return module.exports;}
let status;
const {ComputerSynchronization}=load('devices/sync.ts',{'node:crypto':{},'./effect-guard.js':{registerComputerEffectAuthority:()=>()=>{}},'../repositories/actor.js':{userActor:user=>user},'../repositories/sql-steps.js':steps,'../repositories/computer-sync.js':{ComputerSyncRepository},'../services/workspace-control.js':{workspaceControlStatus:()=>status()},'../tools/approvals.js':{},'../memory/import/redact.js':{},'./domain-sync.js':{exportDomain:async()=>({name:'Changed here'}),isConfiguration:()=>true},'./replication-contract.js':{},'../skills/central-store.js':{},'./contracts.js':{fingerprint:value=>JSON.stringify(value)},'./sync-tool.js':{registerComputerSyncReceiver:()=>()=>{}}});
const tables=fs.readFileSync(path.join(source,'db/migrations/196_computer_sync.sql'),'utf8').match(/CREATE TABLE computer_sync_[^;]+;/g);
/** One computer that holds one received change in the given state. */
function computer(state){
 const db=new Database(':memory:');db.exec("CREATE TABLE users(id TEXT PRIMARY KEY);INSERT INTO users VALUES('owner');");for(const table of tables)db.exec(table);
 db.prepare("INSERT INTO computer_sync_records VALUES('here','change','there','owner',1,'in','agent','helper',1,NULL,'hash','{}',?,'{\"mapping\":{}}',NULL,'operation',NULL)").run(state);
 const sync=new ComputerSynchronization({repo:{localId:'here',runner:steps.sqliteStepsOn(db)},membership:{ownerId:'owner',assertOwner:async()=>{},authority:{}},onSync(){},onSyncStatus(){}});
 return {sync,state:()=>db.prepare('SELECT state FROM computer_sync_records').get().state};
}
const owner={id:'owner',role:'owner'};

for(const [from,finished,to] of [['review','applied','applied'],['applying','applied','applied'],['review','uncertain','unknown'],['review','applying','applying']])test(`two readers at the same moment both get the list while a change goes from ${from} to ${to}`,async()=>{
 status=async()=>({state:finished,resourceId:'helper_here'});const {sync,state}=computer(from);
 for(const list of await Promise.all([sync.list(owner),sync.list(owner)]))assert.equal(list.records[0].state,to);
 assert.equal(state(),to);
});

test('starting up accepts that a reader has just recorded the same change',async()=>{
 const {sync,state}=computer('applying');let asked,answer;const waiting=new Promise(done=>{asked=done;}),held=new Promise(done=>{answer=done;});
 status=async()=>{asked();await held;return {state:'uncertain'};};const starting=sync.recover();await waiting;
 status=async()=>({state:'applied',resourceId:'helper_here'});await sync.list(owner);answer();await starting;assert.equal(state(),'applied');
});

test('any other failure still reaches the reader',async()=>{
 status=async()=>({state:'applied',resourceId:'helper_here'});const {sync,state}=computer('review');sync.repo.update=async()=>{throw Error('disk_full');};
 await assert.rejects(()=>sync.list(owner),/disk_full/);assert.equal(state(),'review');
});
