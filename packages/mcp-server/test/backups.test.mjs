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
 assert.deepEqual(def.inputSchema.properties.operation.enum,['status','back_up_now','sync_status','sync_now','places','set_place_folder','recovery_status','ask_recovery_code']);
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
test('backups MCP tool, places: lists without sign-ins; changes one folder on instruction',async()=>{
 const id='11111111-2222-3333-4444-555555555555',calls=[];
 const drive='22222222-3333-4444-5555-666666666666';
 const backend={async request(method,path,body){calls.push({method,path,body});return method==='GET'?{destinations:[{id,type:'sftp',label:'Server',config:{host:'h',path:'/srv/b',password:'never'},sync:false},{id:drive,type:'folder',label:'Drive',config:{folder:'/Volumes/B'}}]}:{destination:{id,label:'Server'}};}};
 const r=await callTool('workspace_backups',{operation:'places'},{backend});
 assert.notEqual(r.isError,true);assert.ok(!JSON.stringify(r).includes('never'));assert.match(JSON.stringify(r),/\/srv\/b/);
 assert.notEqual((await callTool('workspace_backups',{operation:'set_place_folder',id,folder:' /srv/new ',confirmed:true},{backend})).isError,true);
 assert.deepEqual(calls.at(-1),{method:'PUT',path:`/api/backups/destinations/${id}/folder`,body:{folder:'/srv/new'}});
 const puts=()=>calls.filter(c=>c.method==='PUT').length,before=puts();
 for(const input of [{operation:'set_place_folder',id:'../x',folder:'/a',confirmed:true},{operation:'set_place_folder',id,confirmed:true},{operation:'set_place_folder',id,folder:'/a'},{operation:'set_place_folder',id,folder:'/a',confirmed:true,password:'p'},{operation:'set_place_folder',id:drive,folder:'/tmp',confirmed:true},{operation:'places',id}])assert.equal((await callTool('workspace_backups',input,{backend})).isError,true,JSON.stringify(input));
 assert.equal(puts(),before,'no change is sent');
});
test('backups MCP tool, recovery code (QSL-01 Q5): reads whether one exists and asks the owner; never sees or sends a code',async()=>{
 const calls=[];let answer={};
 const backend={async request(method,path,body){calls.push({method,path,body});return answer;}};
 answer={hasCode:false,createdAt:null,current:false,waitUntil:null,asked:false};
 let r=await callTool('workspace_backups',{operation:'recovery_status'},{backend});
 assert.notEqual(r.isError,true);assert.deepEqual(calls.at(-1),{method:'GET',path:'/api/backups/recovery-code',body:undefined});assert.match(r.content[0].text,/No recovery code yet/);
 answer={hasCode:true,createdAt:'2026-12-10T09:00:00.000Z',current:true};
 r=await callTool('workspace_backups',{operation:'recovery_status'},{backend});assert.match(r.content[0].text,/made 2026-12-10/);
 answer={asked:true};
 r=await callTool('workspace_backups',{operation:'ask_recovery_code'},{backend});
 assert.notEqual(r.isError,true);assert.deepEqual(calls.at(-1),{method:'POST',path:'/api/backups/recovery-code/ask',body:undefined});assert.match(r.content[0].text,/never sent to you/);
 const before=calls.length;
 for(const input of [{operation:'ask_recovery_code',code:'AAAA'},{operation:'recovery_status',id:'x'},{operation:'make_recovery_code'},{operation:'restore_with_code',code:'AAAA'}])assert.equal((await callTool('workspace_backups',input,{backend})).isError,true,JSON.stringify(input));
 assert.equal(calls.length,before);
 assert.ok(!calls.some(c=>c.method==='POST'&&c.path==='/api/backups/recovery-code'),'the tool never makes (and so never sees) a code');
});
