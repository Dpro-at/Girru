// Content Planner: small rules of the page that need no window.
require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {topicList,clock,sendFile,takeFiles,wholeBackup}=require('../src/content-planner-data.ts');
test('topics are one per line, older ones were separated by commas',()=>{
 assert.deepEqual(topicList('Books, Music\nBooks\n film '),['Books','Music','film']);assert.deepEqual(topicList(''),[]);assert.equal(clock(65.4),'1:05');
});
test('a dropped file is linked where its place is known and copied otherwise',async()=>{
 const asked=[];const api={do:async(op,v)=>{asked.push(op);return op==='upload-start'?{id:'u1',chunk:4}:op==='upload-film'?{path:'/own/'+v.id}:{};}};
 global.FileReader??=class{readAsDataURL(b){b.arrayBuffer().then(a=>{this.result='data:x;base64,'+Buffer.from(a).toString('base64');this.onload();});}};
 global.window={dproApp:{mediaPath:f=>f.name==='known.mp4'?'/films/known.mp4':''}};
 const file=(n)=>Object.assign(new Blob(['123456789']),{name:n});
 assert.deepEqual(await takeFiles(api,[file('known.mp4')]),['/films/known.mp4']);assert.deepEqual(asked,[]);
 assert.deepEqual(await takeFiles(api,[file('web.mp4')]),['/own/u1']);assert.deepEqual(asked,['upload-start','upload-part','upload-part','upload-part','upload-film']);
 delete global.window;
});
test('a failed upload is dropped, and a backup comes in parts',async()=>{
 const asked=[];const api={do:async op=>{asked.push(op);if(op==='upload-start')return {id:'u',chunk:4};if(op==='upload-part')throw Error('full');return {};}};
 await assert.rejects(()=>sendFile(api,'backup',new Blob(['12345678']),'b'));assert.equal(asked.at(-1),'upload-drop');
 const parts={do:async(_o,v)=>({id:'b',part:v.part??0,parts:2,name:'plan.json',data:Buffer.from(v.part?'}':'{').toString('base64')})};
 const r=await wholeBackup(parts);assert.equal(await r.blob.text(),'{}');assert.equal(r.name,'plan.json');
});
