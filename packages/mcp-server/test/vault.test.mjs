import test from 'node:test';import assert from 'node:assert/strict';import {callTool,TOOL_DEFINITIONS} from '../src/tools.ts';
test('vault MCP tool (VAULT-01): acts as "Coding apps (MCP)", sends only through the gate, never asks for a value',async()=>{
 const calls=[];let answer={};const backend={async request(method,path,body){calls.push({method,path,body});return answer;}};
 answer={exists:true,unlocked:false};let r=await callTool('workspace_vault',{operation:'status'},{backend});
 assert.notEqual(r.isError,true);assert.match(r.content[0].text,/locked/);assert.deepEqual(calls.at(-1),{method:'POST',path:'/api/vault/mcp',body:{operation:'status'}});
 answer={items:[{id:'a'.repeat(22),name:'OpenAI API key',kind:'aikey',host:'api.openai.com',mode:'ask'}]};
 r=await callTool('workspace_vault',{operation:'list'},{backend});assert.match(r.content[0].text,/OpenAI API key .*asks the owner/);
 answer={ok:false,waiting:true,message:'Waiting for the owner'};
 r=await callTool('workspace_vault',{operation:'use_http',itemId:'a'.repeat(22),url:'https://api.openai.com/v1/models',purpose:'list models'},{backend});
 assert.match(r.content[0].text,/Waiting/);assert.match(JSON.stringify(r),/"waiting":true/);
 const before=calls.length;
 for(const input of [{operation:'add',name:'x'},{operation:'delete',itemId:'a'.repeat(22)},{operation:'use_http',itemId:'../x',url:'https://x'},{operation:'list',secret:'x'},{operation:'share'}])assert.equal((await callTool('workspace_vault',input,{backend})).isError,true,JSON.stringify(input));
 assert.equal(calls.length,before,'nothing invalid is sent');
 assert.deepEqual(TOOL_DEFINITIONS.find(t=>t.name==='workspace_vault').inputSchema.properties.operation.enum,['status','ask_unlock','list','use_http','request_reveal']);
});
