import test from 'node:test';import assert from 'node:assert/strict';import {callTool,TOOL_DEFINITIONS} from '../src/tools.ts';
test('security_status MCP tool (QSL-01 Q11): read only, plain words, details on request',async()=>{
 const calls=[];const answer={summary:'needs_you',checkedAt:'2026-12-10T09:12:00.000Z',items:[{id:'keys',state:'protected',words:'Locked with this computer’s keychain'},{id:'backups',state:'needs_you',words:'Encrypted · no recovery code yet',open:'backups'}]};
 const backend={async request(method,path,body){calls.push({method,path,body});return answer;}};
 let r=await callTool('security_status',{operation:'status'},{backend});
 assert.notEqual(r.isError,true);assert.match(r.content[0].text,/needs the owner/);assert.match(r.content[0].text,/Backups: Needs you/);
 assert.deepEqual(calls.at(-1),{method:'GET',path:'/api/security/status',body:undefined});
 await callTool('security_status',{operation:'check',details:true},{backend});
 assert.deepEqual(calls.at(-1),{method:'POST',path:'/api/security/status/check?details=1',body:undefined});
 const before=calls.length;
 for(const input of [{operation:'fix'},{operation:'status',details:'yes'},{operation:'status',path:'/x'},{}])assert.equal((await callTool('security_status',input,{backend})).isError,true);
 assert.equal(calls.length,before,'nothing invalid is sent');
 const def=TOOL_DEFINITIONS.find(t=>t.name==='security_status');
 assert.equal(def.annotations.readOnlyHint,true);assert.doesNotMatch(def.description,/quantum/i);
});
