import test from 'node:test';import assert from 'node:assert/strict';import {callTool,TOOL_DEFINITIONS} from '../src/tools.ts';
const id='11111111-2222-3333-4444-555555555555';
const view={on:true,placeId:id,place:{id,label:'My server',type:'sftp',where:'h:/srv'},since:'2026-12-05T10:00:00.000Z',busy:false,waiting:2,lastSentAt:1,lastReceivedAt:2,problem:null,needsUpdate:false,computers:[{id:'c1',me:true,lastAt:1}]};
function fake(){const calls=[];return{calls,backend:{async request(method,path,body){calls.push({method,path,body});
 if(path==='/api/backups/destinations')return{destinations:[{id,type:'sftp',label:'My server',config:{host:'h',path:'/srv',privateKey:'SECRET-KEY',password:'SECRET-PW'}},{id:'22222222-3333-4444-5555-666666666666',type:'s3',label:'Bucket',config:{}}]};
 if(path==='/api/backups/online/check')return{label:'My server',where:'h:/srv',power:'root'};
 if(path==='/api/backups/online/own-user')return{placeId:'33333333-4444-5555-6666-777777777777'};
 if(path==='/api/backups/online/recovery-key')return{key:'NEVER-RETURNED'};
 return view;}}};}
test('database MCP tool (REMOTE-DB-01): reads, checks, sends on instruction',async()=>{
 const {calls,backend}=fake();
 let r=await callTool('workspace_database',{operation:'status'},{backend});
 assert.notEqual(r.isError,true);assert.match(r.content[0].text,/Kept online on My server\. .*2 changes waiting/);
 assert.deepEqual(calls.at(-1),{method:'GET',path:'/api/backups/online',body:undefined});
 const enc=await callTool('workspace_database',{operation:'status'},{backend:{async request(){return {...view,problem:'online_memory_encrypted'};}}});
 assert.match(enc.content[0].text,/Paused: memory encryption is on/);
 r=await callTool('workspace_database',{operation:'servers'},{backend});
 assert.ok(!JSON.stringify(r).includes('SECRET'),'no sign-in is returned');assert.ok(!JSON.stringify(r).includes('Bucket'),'only SFTP and folder places');
 r=await callTool('workspace_database',{operation:'check',placeId:id},{backend});
 assert.match(r.content[0].text,/Girru-only user/);assert.deepEqual(calls.at(-1),{method:'POST',path:'/api/backups/online/check',body:{placeId:id}});
 await callTool('workspace_database',{operation:'send_now'},{backend});assert.deepEqual(calls.at(-1),{method:'POST',path:'/api/backups/online/send',body:undefined});
 await callTool('workspace_database',{operation:'full_copy'},{backend});assert.deepEqual(calls.at(-1),{method:'POST',path:'/api/backups/online/full-copy',body:undefined});
});
test('database MCP tool: turn on, own user and stop need confirmed; the recovery key is never given',async()=>{
 const {calls,backend}=fake();
 const before=calls.length;
 for(const input of [{operation:'turn_on',placeId:id},{operation:'own_user',placeId:id},{operation:'stop'},{operation:'run_schedules_here'},{operation:'turn_on',placeId:'../x',confirmed:true},{operation:'recovery_key'},{operation:'status',placeId:id},{operation:'stop',confirmed:true,key:'x'},{operation:'restore'}])
  assert.equal((await callTool('workspace_database',input,{backend})).isError,true,JSON.stringify(input));
 assert.equal(calls.length,before,'nothing is sent');
 let r=await callTool('workspace_database',{operation:'turn_on',placeId:id,confirmed:true},{backend});
 assert.notEqual(r.isError,true);assert.deepEqual(calls.at(-1),{method:'POST',path:'/api/backups/online',body:{placeId:id}});
 r=await callTool('workspace_database',{operation:'own_user',placeId:id,confirmed:true},{backend});
 assert.match(JSON.stringify(r),/33333333/);
 r=await callTool('workspace_database',{operation:'stop',confirmed:true},{backend});
 assert.deepEqual(calls.at(-1),{method:'DELETE',path:'/api/backups/online',body:undefined});
 r=await callTool('workspace_database',{operation:'run_schedules_here',confirmed:true},{backend});
 assert.notEqual(r.isError,true);assert.deepEqual(calls.at(-1),{method:'POST',path:'/api/backups/online/schedules-here',body:undefined});
 r=await callTool('workspace_database',{operation:'status'},{backend:{async request(){return {...view,schedules:{here:false,computer:'c2'}};}}});
 assert.match(r.content[0].text,/runs on another computer/);
 assert.ok(!calls.some(c=>c.path.includes('recovery-key')));
 const def=TOOL_DEFINITIONS.find(t=>t.name==='workspace_database');
 assert.deepEqual(def.inputSchema.properties.operation.enum,['status','servers','check','send_now','full_copy','turn_on','own_user','stop','run_schedules_here']);
});
