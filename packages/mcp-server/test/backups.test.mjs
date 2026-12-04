import test from 'node:test';import assert from 'node:assert/strict';import {callTool,TOOL_DEFINITIONS} from '../src/tools.ts';
test('backups MCP tool: reads, backs up now on instruction; never restores, deletes or moves',async()=>{
 const calls=[],backend={async request(method,path,body){calls.push({method,path,body});return path==='/api/backups'&&method==='POST'?{backup:{id:'x',checked:true}}:{backups:[]};}};
 for(const [input,call] of [[{operation:'status'},{method:'GET',path:'/api/backups',body:undefined}],[{operation:'back_up_now'},{method:'POST',path:'/api/backups',body:{kind:'manual'}}],[{operation:'back_up_now',kind:'before_update'},{method:'POST',path:'/api/backups',body:{kind:'before-update'}}]]){
  assert.notEqual((await callTool('workspace_backups',input,{backend})).isError,true,JSON.stringify(input));assert.deepEqual(calls.at(-1),call);
 }
 const before=calls.length;
 for(const input of [{operation:'restore',id:'20261029-030000-daily'},{operation:'delete'},{operation:'folder',folder:'/tmp'},{operation:'status',id:'x'},{operation:'back_up_now',kind:'daily'}])assert.equal((await callTool('workspace_backups',input,{backend})).isError,true,JSON.stringify(input));
 assert.equal(calls.length,before);
 const def=TOOL_DEFINITIONS.find(t=>t.name==='workspace_backups');
 assert.deepEqual(def.inputSchema.properties.operation.enum,['status','back_up_now','sync_status','sync_now']);
});
test('backups MCP tool, sync (SYNC-BACKUP-01): reads the sync, sends only, never brings another computer\'s data',async()=>{
 const calls=[];let answer={};
 const backend={async request(method,path,body){calls.push({method,path,body});return answer;}};
 answer={place:{id:'p',label:'SFTP server',type:'sftp'},lastSyncAt:'2026-12-03T14:05:00.000Z',lastSyncFrom:{computer:'Mac Studio'},newer:{id:'x',bothChanged:false},error:null};
 let r=await callTool('workspace_backups',{operation:'sync_status'},{backend});
 assert.notEqual(r.isError,true);assert.deepEqual(calls.at(-1),{method:'GET',path:'/api/backups/sync',body:undefined});
 assert.match(r.content[0].text,/Syncs through SFTP server\. Last sync .* from Mac Studio\. Newer data from another computer waits/);
 for(const [result,said] of [['sent',/Sent this computer/],['up-to-date',/Up to date/],['both-changed',/ask the owner which to keep/],['off',/Sync is off/]]){
  answer={result};r=await callTool('workspace_backups',{operation:'sync_now'},{backend});
  assert.notEqual(r.isError,true);assert.deepEqual(calls.at(-1),{method:'POST',path:'/api/backups/sync',body:{onlySend:true}});assert.match(r.content[0].text,said);
 }
 const before=calls.length;
 for(const input of [{operation:'sync_now',keep:'there'},{operation:'sync_status',id:'x'},{operation:'restore_from_place'},{operation:'sync_bring'}])assert.equal((await callTool('workspace_backups',input,{backend})).isError,true,JSON.stringify(input));
 assert.equal(calls.length,before);
});
