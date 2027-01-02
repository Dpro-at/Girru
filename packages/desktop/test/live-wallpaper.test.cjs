'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {createLiveWallpaper,wallpaperWish}=require('../src/live-wallpaper.cjs');
function fake(displays=[{id:1,bounds:{x:0,y:0,width:100,height:60}}]){
 const open=[],power=Object.assign(new EventEmitter(),{isOnBatteryPower:()=>false}),screen=Object.assign(new EventEmitter(),{getAllDisplays:()=>displays,reads:0,getCursorScreenPoint(){this.reads++;return this.at??{x:15,y:5};}});
 class BrowserWindow extends EventEmitter{constructor(o){super();this.options=o;this.urls=[];this.said=[];this.seen=true;this.webContents=Object.assign(new EventEmitter(),{session:{webRequest:{onBeforeRequest:f=>{this.ask=url=>{let out;f({url},v=>{out=v.cancel;});return out;};}},setPermissionRequestHandler(){}},setWebRTCIPHandlingPolicy:p=>{this.rtc=p;},setWindowOpenHandler(){},setAudioMuted(){},isLoading:()=>false,executeJavaScript:async code=>{this.said.push(code);return this.seen;}});open.push(this);}setIgnoreMouseEvents(v){this.ignores=v;}setVisibleOnAllWorkspaces(){}setBounds(b){this.moved=(this.moved??0)+1;this.options={...this.options,...b};}getBounds(){const {x,y,width,height}=this.options;return {x,y,width,height};}showInactive(){this.shown=true;}async loadURL(u){this.urls.push(u);}isDestroyed(){return !!this.gone;}destroy(){this.gone=true;this.emit('closed');}}
 return {open,power,screen,displays,electron:{screen,powerMonitor:power,BrowserWindow}};
}
const options=w=>JSON.parse(decodeURIComponent(w.urls.at(-1).split('#')[1])),wish={id:'a-room',options:{cat:true}};
test('one window per screen behind everything, without mouse, focus or bridge',()=>{
 const f=fake([{id:1,bounds:{x:0,y:0,width:10,height:10}},{id:2,bounds:{x:10,y:0,width:10,height:10}}]),w=createLiveWallpaper({electron:f.electron,platform:'darwin',getOrigin:()=>'http://127.0.0.1:1'});
 assert.equal(w.set(wish).showing,'a-room');assert.equal(f.open.length,2);const o=f.open[0].options;assert.equal(o.type,'desktop');assert.equal(o.focusable,false);assert.equal(f.open[0].ignores,true);assert.equal(o.webPreferences.preload,undefined);assert.equal(o.webPreferences.sandbox,true);assert.equal(o.webPreferences.partition,'girru-wallpaper','its own session, never kept');
 const at=f.open[0].ask;for(const u of ['http://127.0.0.1:1/live-wallpapers/a-room/player.js','http://127.0.0.1:1/genvr/world.js','data:image/png;base64,x','blob:http://127.0.0.1:1/x'])assert.equal(at(u),false,u);for(const u of ['https://example.com/?city=Vienna','http://127.0.0.1:1/api/chats','http://127.0.0.1:1/','http://127.0.0.1:2/live-wallpapers/a','ws://127.0.0.1:1/live-wallpapers/a','file:///etc/hosts'])assert.equal(at(u),true,u);assert.equal(f.open[0].rtc,'disable_non_proxied_udp');
assert.match(f.open[0].urls[0],/^http:\/\/127\.0\.0\.1:1\/live-wallpapers\/a-room\/index\.html\?in#/);
 w.set({id:'a-room',options:{cat:false}});assert.equal(f.open.length,2,'a setting opens nothing new');assert.equal(options(f.open[0]).cat,false);
 w.stop();assert.ok(f.open.every(x=>x.gone));assert.equal(w.state().showing,null);
});
test('the Dock or the menu bar never opens the window again; a new size and a gone screen do what they must',async()=>{
 const f=fake([{id:1,bounds:{x:0,y:0,width:10,height:10}},{id:2,bounds:{x:10,y:0,width:10,height:10}}]);createLiveWallpaper({electron:f.electron,platform:'darwin',getOrigin:()=>'http://127.0.0.1:1'}).set(wish);
 const later=()=>new Promise(r=>setTimeout(r,700));f.screen.emit('display-metrics-changed',{},f.displays[0],['workArea']);await later();assert.equal(f.open.length,2);assert.ok(f.open.every(w=>!w.gone&&!w.moved));
 f.displays[0].bounds={x:0,y:0,width:20,height:20};f.displays.splice(1,1);f.screen.emit('display-removed');await later();assert.equal(f.open.length,2);assert.equal(f.open[0].moved,1);assert.equal(f.open[1].gone,true);
});
test('it rests on battery and while paused',()=>{
 const f=fake(),seen=[],w=createLiveWallpaper({electron:f.electron,platform:'darwin',getOrigin:()=>'http://127.0.0.1:1',onChange:s=>seen.push(s)});w.set(wish);assert.equal(options(f.open[0]).rest,false);
 f.power.emit('on-battery');assert.equal(options(f.open[0]).rest,true);assert.equal(seen.at(-1).battery,true);f.power.emit('on-ac');assert.equal(options(f.open[0]).rest,false);w.pause(true);assert.equal(options(f.open[0]).rest,true);
});
test('nothing opens for a wrong wish, without Girru, or on another system',()=>{
 for(const bad of [null,{id:'../x',options:{}},{id:'a',options:[]},{id:'a'},{id:'a',options:{x:'y'.repeat(3000)}}])assert.equal(wallpaperWish(bad),null);
 const f=fake();createLiveWallpaper({electron:f.electron,platform:'darwin',getOrigin:()=>null}).set(wish);assert.equal(createLiveWallpaper({electron:f.electron,platform:'win32',getOrigin:()=>'http://127.0.0.1:1'}).set(wish).supported,false);assert.equal(f.open.length,0);
});
test('Depth: only one number per screen, only while a still picture with Depth runs on an open screen with power',async()=>{
 const two=[{id:1,bounds:{x:0,y:0,width:10,height:10}},{id:2,bounds:{x:10,y:0,width:20,height:10}}],f=fake(two),w=createLiveWallpaper({electron:f.electron,platform:'darwin',getOrigin:()=>'http://127.0.0.1:1'}),soon=(ms=150)=>new Promise(r=>setTimeout(r,ms)),deep={id:'a-room',options:{view:'still',depth:'pointer'}};
 const quiet=async why=>{await soon();const n=f.screen.reads;await soon();assert.equal(f.screen.reads,n,why);};
 w.set(wish);await soon();assert.equal(f.screen.reads,0,'off');w.set({id:'a-room',options:{view:'turns',depth:'pointer'}});await soon();assert.equal(f.screen.reads,0,'turning');
 w.set(deep);await soon();assert.ok(f.screen.reads>0);assert.deepEqual(f.open[0].said,['window.girruPointer?.(0)'],'the pointer is on the other screen');assert.deepEqual(f.open[1].said,['window.girruPointer?.(-0.5)'],'the same place is told once');
 f.screen.at={x:30,y:5};await soon();assert.equal(f.open[1].said.at(-1),'window.girruPointer?.(0)','past the edge');f.screen.at={x:25,y:5};await soon();assert.equal(f.open[1].said.at(-1),'window.girruPointer?.(0.5)');
 for(const [off,on] of [['lock-screen','unlock-screen'],['suspend','resume'],['on-battery','on-ac']]){f.power.emit(off);await quiet(off);const n=f.screen.reads;f.power.emit(on);await soon();assert.ok(f.screen.reads>n,on);}
 w.pause(true);await quiet('paused');w.pause(false);
 for(const x of f.open)x.seen=false;f.screen.at={x:12,y:5};await soon(1200);await quiet('hidden');
 for(const x of f.open)x.seen=true;await soon(1200);const n=f.screen.reads;await soon();assert.ok(f.screen.reads>n,'seen again');
 w.stop();await quiet('stopped');
});
