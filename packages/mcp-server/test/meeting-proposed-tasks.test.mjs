// MEET-TASKS-01: an agent approves or dismisses one proposed meeting task on the owner's explicit instruction.
import test from 'node:test';import assert from 'node:assert/strict';import{callTool}from'../src/tools.ts';
const meeting=(decisions)=>({meeting:{id:'m1',conversationId:'c1',title:'Plan',state:'active',version:5,count:2,summary:'',decisions}});
test('approve_task and dismiss_task use the per-proposal meeting route and need confirmed=true',async()=>{
 const calls=[],backend={request:async(method,path,body)=>{calls.push({method,path,body});return path.endsWith('/approve')?meeting([{id:'d1',title:'Fix invoices',department:'finance',boardId:'b1',cardId:'card-1'}]):meeting([])}};
 let r=await callTool('meetings',{operation:'approve_task',id:'m1',body:{decisionId:'d1',confirmed:true}},{backend});
 assert.equal(r.isError,undefined);assert.deepEqual(calls[0],{method:'POST',path:'/api/meetings/m1/decisions/d1/approve',body:{}});assert.equal(r.structuredContent.decision.cardId,'card-1');
 r=await callTool('meetings',{operation:'approve_task',id:'m1',body:{decisionId:'d1',boardId:'b2',confirmed:true}},{backend});assert.deepEqual(calls[1].body,{boardId:'b2'});
 r=await callTool('meetings',{operation:'dismiss_task',id:'m1',body:{decisionId:'d2',confirmed:true}},{backend});assert.equal(r.isError,undefined);assert.equal(calls[2].path,'/api/meetings/m1/decisions/d2/dismiss');
 for(const [operation,body] of [['approve_task',{decisionId:'d1'}],['approve_task',{decisionId:'d1',confirmed:'yes'}],['approve_task',{decisionId:'../x',confirmed:true}],['approve_task',{decisionId:'d1',boardId:'../b',confirmed:true}],['dismiss_task',{decisionId:'d1',boardId:'b',confirmed:true}],['approve_task',{decisionId:'d1',agentId:'a',confirmed:true}]])assert.equal((await callTool('meetings',{operation,id:'m1',body},{backend})).isError,true,JSON.stringify(body));
 assert.equal(calls.length,3);
 // Approving the whole meeting stays in the app.
 assert.equal((await callTool('meetings',{operation:'approve',id:'m1',body:{}},{backend})).isError,true);
});
