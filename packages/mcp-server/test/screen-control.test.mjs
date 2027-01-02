import test from 'node:test';import assert from 'node:assert/strict';import {callTool,TOOL_DEFINITIONS} from '../src/tools.ts';
test('screen_control is read only and returns names without pictures',async()=>{
 const calls=[],backend={async request(method,path,body){calls.push({method,path,body});return {support:'ok',on:true,ends:'close',access:true,apps:[{id:'a.notes',name:'Notes',icon:'aWNvbg=='}]};}};
 const r=await callTool('screen_control',{operation:'read'},{backend});
 assert.notEqual(r.isError,true);assert.match(JSON.stringify(r),/Notes/);assert.doesNotMatch(JSON.stringify(r),/aWNvbg/);
 assert.deepEqual(calls,[{method:'GET',path:'/api/me/screen-control',body:undefined}]);
 for(const args of [{},{operation:'set',on:true},{operation:'read',on:true}])assert.equal((await callTool('screen_control',args,{backend})).isError,true);
 assert.equal(calls.length,1);
 assert.deepEqual(TOOL_DEFINITIONS.find(x=>x.name==='screen_control').inputSchema.properties.operation.enum,['read']);
});
