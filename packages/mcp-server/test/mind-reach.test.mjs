import test from 'node:test';import assert from 'node:assert/strict';import {callTool,TOOL_DEFINITIONS} from '../src/tools.ts';
test('R40 mind_reach reads and sets the owner choice through the owner-gated route only',async()=>{
 const calls=[],backend={async request(method,path,body){calls.push({method,path,body});return method==='GET'?{level:'read'}:{level:body.level};}};
 assert.notEqual((await callTool('mind_reach',{operation:'read'},{backend})).isError,true);
 assert.deepEqual(calls.at(-1),{method:'GET',path:'/api/me/mind-reach',body:undefined});
 assert.notEqual((await callTool('mind_reach',{operation:'set',level:'projects',confirmed:true},{backend})).isError,true);
 assert.deepEqual(calls.at(-1),{method:'PUT',path:'/api/me/mind-reach',body:{level:'projects'}});
 const n=calls.length;
 for(const args of [{operation:'set',level:'projects'},{operation:'set',level:'everything',confirmed:true},{operation:'set',level:'read',confirmed:true,path:'/'},{operation:'drop'}])assert.equal((await callTool('mind_reach',args,{backend})).isError,true);
 assert.equal(calls.length,n);
 assert.ok(TOOL_DEFINITIONS.some(x=>x.name==='mind_reach'));
});
