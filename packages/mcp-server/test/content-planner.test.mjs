import test from 'node:test';import assert from 'node:assert/strict';import {callTool,TOOL_DEFINITIONS} from '../src/tools.ts';import {BackendError} from '../src/backend.ts';
const tool=TOOL_DEFINITIONS.find(t=>t.name==='content_planner'),run=async(args,answer={ok:true,result:{done:true}})=>{const calls=[],backend={async request(method,path,body){calls.push({method,path,body});if(answer instanceof Error)throw answer;return answer;}};return {r:await callTool('content_planner',args,{backend}),calls};};
test('every operation goes to its own planner tool on one route',async()=>{
 const needs={free_times:{account:'a'},check_double:{account:'a'},ask_review:{id:'p'},progress:{done:6,total:14},handoff:{id:'p'},record_result:{id:'p',revision:2,result:'unsure'},history:{id:'p'},save_note:{body:'n'},remove:{kind:'post',id:'p'}},ops=tool.inputSchema.properties.operation.enum;assert.equal(ops.length,14);
 for(const operation of ops){const {r,calls}=await run({operation,...needs[operation]});assert.notEqual(r.isError,true,operation);assert.deepEqual(calls,[{method:'POST',path:'/api/ext/content-planner/tool',body:{tool:'planner_'+operation,args:needs[operation]??{}}}]);}
});
test('lists and format facts reach the app under its own names',async()=>{
 assert.deepEqual((await run({operation:'calendar',accounts:['a'],platforms:['x'],statuses:['draft'],formats:['text'],limit:5})).calls[0].body.args,{account:['a'],platform:['x'],status:['draft'],format:['text'],limit:5});
 assert.deepEqual((await run({operation:'save_platform',id:'m',platformFormats:{text:{works:'unknown'}}})).calls[0].body.args,{id:'m',formats:{text:{works:'unknown'}}});
});
test('nothing approves or sends, and wrong input never leaves the server',async()=>{
 assert.ok(!tool.inputSchema.properties.operation.enum.some(o=>/approve|send|publish/.test(o)));
 for(const a of [{operation:'approve',id:'p'},{operation:'toString'},{},{operation:'save_post',status:'approved'},{operation:'save_account',signedInAs:'me'},{operation:'handoff'},{operation:'calendar',statuses:['sent']},{operation:'calendar',limit:0},{operation:'save_post',files:[1]},{operation:'record_result',id:'p',revision:1.5,result:'unsure'},{operation:'remove',kind:'user',id:'p'}]){const {r,calls}=await run(a);assert.equal(r.isError,true,JSON.stringify(a));assert.equal(calls.length,0,JSON.stringify(a));}
});
test('a refusal keeps its plain reason; a missing or old app says what to do',async()=>{
 const no=(await run({operation:'handoff',id:'p'},{ok:false,code:'not_approved',message:'The owner has not approved it.'})).r;assert.equal(no.isError,true);assert.match(no.content[0].text,/^Content Planner refused: The owner has not approved it\. \(not_approved\)$/);
 assert.match((await run({operation:'overview'},new BackendError('x',404))).r.content[0].text,/App Store/);
});
