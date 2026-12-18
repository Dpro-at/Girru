// DOWNLOADS-01: agents list Downloads and suggest an item; they never add, accept, pause or forget.
import test from 'node:test';
import assert from 'node:assert/strict';
import {downloadsListDefinition,downloadSuggestDefinition,downloadsListTool,downloadSuggestTool} from '../src/domains/downloads.ts';
const row=(over={})=>({id:'android-phone',name:'Android phone for agents',publisher:'Google',group:'phones',state:'checking',size:null,required:false,licence:{id:'android-sdk',words:'Google terms.',terms:'https://example.org/terms',accept:true},usedBy:['Computers'],...over});
test('list goes through the owner route and sends no addresses',async()=>{
 const calls=[];const backend={request:async(method,path,body)=>{calls.push({method,path,body});return {items:[row(),row({id:'team-pictures',group:'pictures',state:'added'})]};}};
 const all=await downloadsListTool({},backend);
 assert.deepEqual(calls.at(-1),{method:'GET',path:'/api/downloads',body:undefined});
 assert.equal(all.data.items.length,2);
 assert.equal(all.data.items[0].licence,'Google terms.');
 assert.doesNotMatch(JSON.stringify(all.data),/https:/);
 const phones=await downloadsListTool({group:'phones'},backend);
 assert.deepEqual(phones.data.items.map(i=>i.id),['android-phone']);
});
test('suggest sends who and why; the owner decides',async()=>{
 const calls=[];const backend={request:async(method,path,body)=>{calls.push({method,path,body});return {id:'android-phone',asked:true};}};
 const r=await downloadSuggestTool({id:'android-phone',why:' To test the app on Android ',agent_name:'Tester'},backend);
 assert.deepEqual(calls.at(-1),{method:'POST',path:'/api/downloads/android-phone/suggest',body:{why:'To test the app on Android',by:'Tester'}});
 assert.match(r.message,/owner/);
});
test('no add, accept or forget; bad input is refused before any call',async()=>{
 let n=0;const backend={request:async()=>{n++;return {};}};
 await assert.rejects(()=>downloadSuggestTool({id:'android-phone',why:'x',accept:true},backend));
 await assert.rejects(()=>downloadSuggestTool({id:'../x',why:'x'},backend));
 await assert.rejects(()=>downloadSuggestTool({id:'android-phone'},backend));
 await assert.rejects(()=>downloadsListTool({group:'secrets'},backend));
 assert.equal(n,0);
 for(const d of [downloadsListDefinition,downloadSuggestDefinition])assert.doesNotMatch(JSON.stringify(d.inputSchema),/accept|forget|pause/);
});
