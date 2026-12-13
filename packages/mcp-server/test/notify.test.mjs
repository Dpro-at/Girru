// NOTIFY-01: agents send, update and withdraw their own side cards and read the answer; they never answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceNotifyDefinition,workspaceNotifyTool} from '../src/domains/notify.ts';
const card=(over={})=>({id:'n1',kind:'question',title:'Which logo?',state:'open',isRead:false,answer:null,createdAt:'2026-12-12T10:00:00Z',...over});
test('send, update, withdraw, answer_of, list — always as agent:<id>',async()=>{
 const calls=[];let listed=[card()];
 const backend={request:async(method,path,body)=>{calls.push({method,path,body});if(method==='GET')return {notifications:listed};return {notice:card(body?.withdraw?{state:'withdrawn'}:{})};}};
 const sent=await workspaceNotifyTool({operation:'send',agent_id:'mira',kind:'question',title:'Which logo?',question:{choices:[{id:'teal',label:'Teal'}]}},backend);
 assert.deepEqual(calls.at(-1),{method:'POST',path:'/api/notifications/agent',body:{agentId:'mira',title:'Which logo?',kind:'question',payload:{question:{choices:[{id:'teal',label:'Teal'}]}}}});
 assert.match(sent.message,/answer_of/);
 await workspaceNotifyTool({operation:'update',agent_id:'mira',id:'n1',progress:{value:0.5}},backend);
 assert.deepEqual(calls.at(-1),{method:'PATCH',path:'/api/notifications/n1',body:{as:'agent:mira',progress:{value:0.5}}});
 const gone=await workspaceNotifyTool({operation:'withdraw',agent_id:'mira',id:'n1'},backend);
 assert.equal(gone.data.state,'withdrawn');
 let a=await workspaceNotifyTool({operation:'answer_of',agent_id:'mira',id:'n1'},backend);
 assert.match(a.message,/No answer yet/);
 assert.equal(calls.at(-1).path,'/api/notifications?source=agent%3Amira&limit=50');
 listed=[card({state:'answered',answer:{choiceId:'teal',by:'owner',at:'x'}})];
 a=await workspaceNotifyTool({operation:'answer_of',agent_id:'mira',id:'n1'},backend);
 assert.equal(a.data.answer.choiceId,'teal');
 assert.equal((await workspaceNotifyTool({operation:'list',agent_id:'mira'},backend)).data.cards.length,1);
});
test('no answering, no bad ids, no missing title',async()=>{
 const backend={request:async()=>({notifications:[]})};
 for(const op of ['answer','allow','security'])await assert.rejects(()=>workspaceNotifyTool({operation:op},backend));
 await assert.rejects(()=>workspaceNotifyTool({operation:'send',title:''},backend));
 await assert.rejects(()=>workspaceNotifyTool({operation:'send',agent_id:'../x',title:'t'},backend));
 await assert.rejects(()=>workspaceNotifyTool({operation:'update',id:'bad id!'},backend));
 await assert.rejects(()=>workspaceNotifyTool({operation:'answer_of',id:'n9'},backend));
 assert.deepEqual(workspaceNotifyDefinition.inputSchema.properties.kind.enum,['info','question','progress','rich']);
 assert.deepEqual(workspaceNotifyDefinition.inputSchema.properties.operation.enum,['send','update','withdraw','answer_of','list']);
});
