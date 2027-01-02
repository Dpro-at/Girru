import test from 'node:test';import assert from 'node:assert/strict';import {callTool,toolHere} from '../src/tools.ts';
process.env.GIRRU_LIVE_WALLPAPERS = 'on'; // a Mac only tool; the tests also run on Windows and Linux
test('live wallpaper tool reads, runs, stops and sets through the owner route only',async()=>{
 const calls=[],backend={async request(method,path,body){calls.push({method,path,body});return {wallpapers:[],state:{on:null}};}},run=async input=>(await callTool('live_wallpaper',input,{backend})).isError===true;
 for(const [input,method,body] of [[{operation:'read'},'GET',undefined],[{operation:'use',id:'a-room'},'PUT',{on:'a-room'}],[{operation:'stop'},'PUT',{on:null}],[{operation:'set',id:'a-room',settings:{real:false,time:'day'}},'PUT',{id:'a-room',settings:{real:false,time:'day'}}]]){assert.equal(await run(input),false,JSON.stringify(input));assert.deepEqual(calls.at(-1),{method,path:'/api/wallpapers',body});}
 const world='01234567-89ab-4cde-8f01-23456789abcd',at='/api/wallpapers/worlds/'+world,view={position:[0,2,8],target:[0,1,0]};
 for(const [input,method,path,body] of [[{operation:'create',title:'Hills',style:'realistic',size:'compact',settings:{me:true}},'POST','/api/wallpapers/worlds',{title:'Hills',style:'realistic',sizeTier:'compact',settings:{me:true}}],[{operation:'create',title:'Den',style:'voxel',room:6},'POST','/api/wallpapers/worlds',{title:'Den',style:'voxel',room:6}],[{operation:'create',title:'Hills',from:world},'POST','/api/wallpapers/worlds',{title:'Hills',from:world}],[{operation:'use_world',id:world,view:{...view,fov:40}},'PUT',at,{use:true,view:{...view,fov:40}}],[{operation:'use_world',id:world},'PUT',at,{use:true}],[{operation:'use_world',id:world,view,settings:{view:'turns',me:true}},'PUT',at,{use:true,view,settings:{view:'turns',me:true}}]]){assert.equal(await run(input),false,JSON.stringify(input));assert.deepEqual(calls.at(-1),{method,path,body});}
 const before=calls.length;
 for(const input of [{operation:'use'},{operation:'use',id:'../x'},{operation:'use',id:'a-room',place:'girru'},{operation:'set',id:'a-room'},{operation:'set',id:'a-room',settings:{}},{operation:'set',id:'a-room',settings:{sound:true}},{operation:'read',id:'a-room'},{operation:'delete',id:'a-room'},{operation:'create'},{operation:'create',title:'x',style:'realistic'},{operation:'create',title:'x',style:'realistic',starter:'valley'},{operation:'create',title:'x',style:'realistic',size:'compact',from:world},{operation:'create',title:'x',from:'../x'},{operation:'use_world',id:world,view:{...view,fov:200}},{operation:'use_world'},{operation:'use_world',id:'../x'},{operation:'use_world',id:world,view:{position:[0,1]}},{operation:'use_world',id:world,view:{...view,zoom:1}},{operation:'use_world',id:world,settings:{}},{operation:'draw_room',id:world}])assert.equal(await run(input),true,JSON.stringify(input));
 assert.equal(calls.length,before);
});
test('live wallpaper tool lists the ready rooms and only asks the owner to get one',async()=>{
 let on=true;const calls=[],backend={async request(...a){calls.push(a);return a[0]==='GET'?{state:{enabled:on},ready:[{id:'far-room',name:'Far room',by:'Ada',size:9,state:'available',cover:'x',features:[{name:'Tail',picture:'y'}]}]}:{asked:true};}};
 const seen=(await callTool('live_wallpaper',{operation:'read'},{backend})).content.map(c=>c.text).join('');assert.ok(seen.includes('Far room')&&seen.includes('Tail')&&!seen.includes('picture'));
 assert.ok(!(await callTool('live_wallpaper',{operation:'get',id:'far-room'},{backend})).isError);assert.deepEqual(calls.at(-1).slice(0,2),['POST','/api/downloads/wallpaper-far-room/suggest']);
 for(const bad of [{operation:'get'},{operation:'get',id:'../x'},{operation:'get',id:'far-room',enabled:false}])assert.equal((await callTool('live_wallpaper',bad,{backend})).isError,true);
 assert.equal((await callTool('live_wallpaper',{operation:'get',id:'gone-room'},{backend})).isError,true);on=false;assert.equal((await callTool('live_wallpaper',{operation:'get',id:'far-room'},{backend})).isError,true);assert.equal(calls.filter(c=>c[0]==='POST').length,1);
});
test('live wallpaper tool makes an own world a wallpaper',async()=>{
 const calls=[],backend={async request(...a){calls.push(a);return {};}},world='01234567-89ab-4cde-8f01-23456789abcd',run=async input=>(await callTool('live_wallpaper',input,{backend})).isError===true;
 assert.equal(await run({operation:'make',world}),false);assert.deepEqual(calls,[['POST','/api/wallpapers/worlds',{world}]]);
 for(const bad of [{operation:'make'},{operation:'make',world:'../x'},{operation:'make',world,title:'x'},{operation:'read',world}])assert.equal(await run(bad),true);
 assert.equal(calls.length,1);
});
test('live wallpaper tool opens a step of a world',async()=>{
 const calls=[],backend={async request(method,path,body){calls.push([method,path,body]);return {};}},world='01234567-89ab-4cde-8f01-23456789abcd',run=async input=>(await callTool('live_wallpaper',input,{backend})).isError===true;
 assert.equal(await run({operation:'step',id:world,step:'movement'}),false);assert.deepEqual(calls,[['PUT',`/api/wallpapers/worlds/${world}/step`,{step:'movement'}]]);
 for(const bad of [{operation:'step',id:world},{operation:'step',id:world,step:'paint'},{operation:'step',id:'../x',step:'plan'},{operation:'read',step:'plan'}])assert.equal(await run(bad),true);
 assert.equal(calls.length,1);
});
test('an agent can switch the preview off, never on, and only a Mac has the tool',async()=>{
 const calls=[],backend={async request(...a){calls.push(a);return {};}},run=async input=>(await callTool('live_wallpaper',input,{backend})).isError===true;
 assert.match((await callTool('live_wallpaper',{operation:'preview',enabled:true},{backend})).content[0].text,/Only the owner can switch/);assert.deepEqual(calls,[]);
 assert.equal(await run({operation:'preview',enabled:false}),false);assert.deepEqual(calls,[['PUT','/api/wallpapers',{enabled:false}]]);
 for(const bad of [{operation:'preview'},{operation:'preview',enabled:'yes'},{operation:'read',enabled:true}])assert.equal(await run(bad),true);
 delete process.env.GIRRU_LIVE_WALLPAPERS;assert.deepEqual(['darwin','win32','linux'].map(p=>toolHere('live_wallpaper',p)),[true,false,false]);assert.equal(toolHere('chats','linux'),true);
 process.env.GIRRU_LIVE_WALLPAPERS='off';assert.equal(await run({operation:'read'}),true);process.env.GIRRU_LIVE_WALLPAPERS='on';assert.equal(calls.length,1);
});
