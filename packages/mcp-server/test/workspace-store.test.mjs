import test from 'node:test';import assert from 'node:assert/strict';import {callTool,TOOL_DEFINITIONS} from '../src/tools.ts';
const hash='b'.repeat(64);
const store={schema:1,featured:'girru:genvr',collections:[{id:'made-by-girru',title:'Made by Girru',items:['girru:genvr']}],categories:[{id:'worlds',title:'Worlds and 3D',icon:'globe'}],limited:[],items:[
 {id:'girru:genvr',kind:'app',name:'GenVR',summary:'3D worlds.',description:'',source:'girru',category:'worlds',state:'included',maker:'Girru',verified:true,version:null,updated:null,permissions:['Account'],worksWith:[],languages:[],update:null,hash:'a'.repeat(64)},
 {id:'registry:weather',kind:'app',name:'Weather',summary:'Forecasts.',description:'',source:'girru',category:'productivity',state:'available',maker:'Acme',verified:false,version:'1.0.0',updated:null,permissions:['Read the weather'],worksWith:[],languages:[],update:null,hash},
 {id:'claude-code:seo@acme',kind:'skill',name:'seo',summary:'SEO.',description:'',source:'claude-code',category:'developer',state:'elsewhere',maker:'acme',verified:false,version:null,updated:null,permissions:[],worksWith:[],languages:[],update:null,hash:'c'.repeat(64)}]};
const fake=()=>{const calls=[];return {calls,backend:{async request(method,path,body){calls.push({method,path,body});if(path==='/api/store')return store;if(path==='/api/store/install')return {ok:true,state:'installed'};if(path==='/api/store/uninstall')return {ok:true,state:'available'};throw Error('unexpected '+path);}}};};
test('store MCP: the same browse, details and Add / Remove as the window, behind the same hash',async()=>{
 const {calls,backend}=fake();
 const home=await callTool('workspace_store',{operation:'home'},{backend});assert.equal(home.structuredContent.featured.id,'girru:genvr');assert.equal(home.structuredContent.collections[0].items[0].name,'GenVR');
 const found=await callTool('workspace_store',{operation:'search',query:'fore'},{backend});assert.deepEqual(found.structuredContent.items.map(x=>x.id),['registry:weather']);
 assert.deepEqual((await callTool('workspace_store',{operation:'search',source:'claude-code'},{backend})).structuredContent.items.map(x=>x.state),['elsewhere']);
 assert.deepEqual((await callTool('workspace_store',{operation:'search',kind:'skill'},{backend})).structuredContent.items.map(x=>x.id),['claude-code:seo@acme']);assert.equal((await callTool('workspace_store',{operation:'search',kind:'binary'},{backend})).isError,true);
 const page=await callTool('workspace_store',{operation:'app',id:'registry:weather'},{backend});assert.equal(page.structuredContent.hash,undefined,'no Add token for agents');assert.match(page.content[0].text,/owner adds it in the app/);assert.deepEqual(page.structuredContent.permissions,['Read the weather']);
 
 assert.ok(calls.every(c=>c.method==='GET'&&c.path==='/api/store'),'reading only reads');
 const refused=await callTool('workspace_store',{operation:'install',id:'registry:weather',hash},{backend});assert.equal(refused.isError,true);assert.match(refused.content[0].text,/done by the owner in the app/);assert.ok(!calls.some(c=>c.path==='/api/store/install'),'agents never add an app');
 assert.notEqual((await callTool('workspace_store',{operation:'uninstall',id:'registry:weather'},{backend})).isError,true);assert.deepEqual(calls.at(-1),{method:'POST',path:'/api/store/uninstall',body:{id:'registry:weather'}});
 for(const input of [{operation:'install',id:'registry:weather'},{operation:'uninstall',id:'../x'},{operation:'app'},{operation:'app',id:'nobody'},{operation:'home',id:'x'},{operation:'rate',id:'registry:weather'},{operation:'search',query:5}]){const n=calls.filter(c=>c.method==='POST').length;assert.equal((await callTool('workspace_store',input,{backend})).isError,true,JSON.stringify(input));assert.equal(calls.filter(c=>c.method==='POST').length,n);}
 const d=TOOL_DEFINITIONS.find(t=>t.name==='workspace_store');assert.match(d.description,/install is refused here/);assert.ok(!('hash' in d.inputSchema.properties));assert.match(d.description,/no ratings/);
});
test('store MCP (STORE-LOOK-01): counts per kind, maker and cover like the window; Setups are counted',async()=>{
 const withCover={...store,items:store.items.map(x=>x.id==='girru:genvr'?{...x,images:[{sha256:'d'.repeat(64),alt:'Cover',role:'cover'}]}:x)};
 const backend={async request(method,path){if(path==='/api/store')return withCover;throw Error('unexpected '+path);}};
 const home=(await callTool('workspace_store',{operation:'home'},{backend})).structuredContent;
 assert.deepEqual(home.counts,{all:3,app:2,mcp:0,skill:1,specialty:0,setup:0});assert.equal(home.setups,undefined);
 assert.equal(home.featured.cover,true);assert.equal(home.featured.maker,'Girru');
 const found=(await callTool('workspace_store',{operation:'search',kind:'skill'},{backend})).structuredContent.items;
 assert.deepEqual(found.map(x=>[x.maker,x.cover]),[['acme',false]]);
});
test('store MCP (SETUPS-01): Setups are read like the window; adding and removing stay with the owner',async()=>{
 const clinic={id:'girru:clinic',kind:'setup',name:'Clinic',summary:'Front desk and reminders.',description:'',source:'girru',category:'health',state:'installed',maker:'Girru',verified:true,version:'1.0.0',updated:null,permissions:['Adds 1 agent'],worksWith:[],languages:[],update:null,hash:'e'.repeat(64),images:[{sha256:'f'.repeat(64),alt:'Cover',role:'cover'}],
  setup:{team:[{id:'fay',name:'Fay',role:'Front desk',specialty:'customer-support-specialist',skills:['ticket-triage'],job:'Answers patients.',portrait:'f'.repeat(64)}],apps:['agent-connect'],work:[{id:'remind',title:'Send tomorrow\u2019s reminders',by:'fay',when:{repeat:'daily',time:'17:00'},ask:'Remind patients of {company}.'}],needs:['Connect WhatsApp.']}};
 const calls=[];const backend={async request(method,path,body){calls.push({method,path,body});if(path==='/api/store')return {...store,items:[...store.items,clinic]};if(path==='/api/store/setups/clinic')return {state:'added',company:'Northwind Clinic',addedAt:'2026-12-05',version:'1.0.0',job:null,parts:[{kind:'agent',key:'fay',ref:'agent-1',name:'Fay',sub:'Front desk',state:'changed'},{kind:'task',key:'remind',ref:'c1',board:'b1',name:'Send tomorrow\u2019s reminders',sub:'',state:'as-added',on:true}]};throw Error('unexpected '+path);}};
 const list=(await callTool('workspace_store',{operation:'setups'},{backend})).structuredContent.items;
 assert.deepEqual(list.map(x=>[x.id,x.added,x.team]),[['girru:clinic',true,['Fay (Front desk)']]]);
 assert.equal((await callTool('workspace_store',{operation:'home'},{backend})).structuredContent.counts.setup,1);
 const one=await callTool('workspace_store',{operation:'setup',id:'girru:clinic'},{backend});
 assert.equal(one.structuredContent.company,'Northwind Clinic');assert.equal(one.structuredContent.hash,undefined);assert.equal(one.structuredContent.images,undefined);assert.equal(one.structuredContent.setup.team[0].portrait,undefined);
 assert.deepEqual(one.structuredContent.parts.map(p=>[p.name,p.state]),[['Fay','changed'],['Send tomorrow\u2019s reminders','as-added']]);assert.equal(one.structuredContent.parts[0].ref,undefined,'no internal ids');
 assert.equal((await callTool('workspace_store',{operation:'setup',id:'girru:genvr'},{backend})).isError,true,'an app is not a Setup');
 for(const op of ['add_setup','remove_setup']){const r=await callTool('workspace_store',{operation:op,id:'girru:clinic'},{backend});assert.equal(r.isError,true);assert.match(r.content[0].text,/done by the owner in the app/);}
 assert.ok(calls.every(c=>c.method==='GET'),'Setups are only read here');
 assert.match(TOOL_DEFINITIONS.find(t=>t.name==='workspace_store').description,/Adding \(add_setup\) and removing \(remove_setup\) a Setup are refused here/);
});
