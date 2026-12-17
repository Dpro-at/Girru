import test from 'node:test';import assert from 'node:assert/strict';import {callTool,TOOL_DEFINITIONS} from '../src/tools.ts';
test('R40 mind_reach is read only: a coding app never changes what Mind can reach',async()=>{
 const calls=[],backend={async request(method,path,body){calls.push({method,path,body});return {level:'read'};}};
 assert.notEqual((await callTool('mind_reach',{operation:'read'},{backend})).isError,true);
 assert.deepEqual(calls.at(-1),{method:'GET',path:'/api/me/mind-reach',body:undefined});
 const n=calls.length;
 for(const args of [{operation:'set',level:'projects',confirmed:true},{operation:'set',level:'change'},{operation:'read',level:'change'},{operation:'drop'}])assert.equal((await callTool('mind_reach',args,{backend})).isError,true);
 assert.equal(calls.length,n);
 const def=TOOL_DEFINITIONS.find(x=>x.name==='mind_reach');
 assert.deepEqual(def.inputSchema.properties.operation.enum,['read']);
 assert.ok(!('level' in def.inputSchema.properties));
});
