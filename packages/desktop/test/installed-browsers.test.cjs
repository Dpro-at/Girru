// The browsers on this computer: only what is really there, and only web addresses, without a shell.
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
const {createInstalledBrowsers,parseRegistry}=require('../src/installed-browsers.cjs');
const image={isEmpty:()=>false,toDataURL:()=>'data:image/png;base64,AA=='};
const world=(there,usual,extra={})=>{const ran=[];return {ran,b:createInstalledBrowsers({platform:'darwin',home:'/Users/me',app:{getApplicationInfoForProtocol:async()=>{if(!usual)throw Error('none');return {path:usual};},getFileIcon:async()=>image},
 files:{statSync:f=>{if(!there.includes(f))throw Error('no');},realpathSync:f=>f},run:{execFile:(f,a,_o,done)=>{ran.push([f,...a]);done(null,'');}},...extra})};};
test('macOS: what is installed, the usual one marked, no paths for the page',async()=>{
 const {b}=world(['/Applications/Safari.app','/Applications/Google Chrome.app','/Users/me/Applications/Firefox.app'],'/Applications/Google Chrome.app');
 const list=await b.list();assert.deepEqual(list.map(x=>[x.id,x.usual]),[['Safari',false],['Google Chrome',true],['Firefox',false]]);assert.ok(!JSON.stringify(list).includes('/Applications'));assert.match(list[0].icon,/^data:image\/png/);
});
test('macOS: the icon is the thumbnail of the real bundle, also when the app is a link',async()=>{
 const asked=[],{b}=world(['/Applications/Safari.app'],'',{nativeImage:{createThumbnailFromPath:async f=>{asked.push(f);return image;}},files:{statSync:f=>{if(f!=='/Applications/Safari.app')throw Error('no');},realpathSync:f=>f==='/Applications/Safari.app'?'/System/Safari.app':f}});
 assert.match((await b.list())[0].icon,/^data:image/);assert.deepEqual(asked,['/System/Safari.app']);
});
test('a usual browser nobody heard of is in the list too; without one the list still works',async()=>{
 assert.deepEqual((await world(['/Applications/Safari.app'],'/Applications/Kiosk.app').b.list()).map(x=>[x.name,x.usual]),[['Safari',false],['Kiosk',true]]);
 assert.deepEqual((await world(['/Applications/Safari.app'],'').b.list()).map(x=>x.usual),[false]);
});
test('opens only a listed browser and only a web address',async()=>{
 const {b,ran}=world(['/Applications/Safari.app'],'');
 assert.equal(await b.open('Safari','https://x.com/a b'),true);assert.deepEqual(ran,[['/usr/bin/open','-a','/Applications/Safari.app','https://x.com/a%20b']]);
 for(const [id,url] of [['Google Chrome','https://x.com'],['/Applications/Safari.app','https://x.com'],['../Safari','https://x.com'],['Safari','file:///etc/passwd'],['Safari','javascript:alert(1)'],['Safari','-g'],['Safari','https://me:pw@x.com'],['Safari',null],[undefined,'https://x.com']])assert.equal(await b.open(id,url),false,String(id)+String(url));
 assert.equal(ran.length,1);
});
const REG=String.raw`
HKEY_LOCAL_MACHINE\SOFTWARE\Clients\StartMenuInternet\Google Chrome
    (Standard)    REG_SZ    Google Chrome

HKEY_LOCAL_MACHINE\SOFTWARE\Clients\StartMenuInternet\Google Chrome\Capabilities
    ApplicationName    REG_SZ    Google Chrome
    (Standard)    REG_SZ    Something else

HKEY_LOCAL_MACHINE\SOFTWARE\Clients\StartMenuInternet\Google Chrome\shell\open\command
    (Standard)    REG_SZ    "C:\Program Files\Google\Chrome\Application\chrome.exe"

HKEY_LOCAL_MACHINE\SOFTWARE\Clients\StartMenuInternet\IEXPLORE.EXE\shell\open\command
    (Default)    REG_SZ    C:\Program Files\Internet Explorer\iexplore.exe
`;
test('Windows: read from what the browsers registered, in any language of Windows',async()=>{
 const root='HKLM\\SOFTWARE\\Clients\\StartMenuInternet',file='C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
 assert.deepEqual(parseRegistry(REG,root),[{id:'Google Chrome',name:'Google Chrome',file}]);
 const started=[],b=createInstalledBrowsers({platform:'win32',app:{getApplicationInfoForProtocol:async()=>({path:file.toUpperCase()}),getFileIcon:async()=>image},files:{statSync(){},realpathSync:f=>f},
  run:{execFile:(_f,a,_o,done)=>a[1]===root?done(null,REG):done(Error('no key')),spawn:(f,a,o)=>{started.push([f,a,o.shell]);return {once(n,fn){if(n==='spawn')fn();},unref(){}};}}});
 assert.deepEqual((await b.list()).map(x=>[x.name,x.usual]),[['Google Chrome',true]]);
 assert.equal(await b.open('Google Chrome','https://x.com/?a="&calc'),true);assert.deepEqual(started,[[file,['https://x.com/?a=%22&calc'],undefined]]);
});
test('only this computer’s own Girru page may ask',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../src/main.cjs'),'utf8'),start=source.indexOf('// CONTENT-PLANNER-BROWSER-01'),end=source.indexOf('// END CONTENT-PLANNER-BROWSER-01');assert.ok(start>0&&end>start);
 const on={};let own=false;vm.runInNewContext(source.slice(start,end),{fromLocalAppPage:()=>own,require:()=>({createInstalledBrowsers:()=>({list:()=>'list',open:(...a)=>a.join()})}),app:{},ipcMain:{handle:(n,f)=>{on[n]=f;}}});
 assert.equal(on['dpro:browsers']({}).length,0);assert.equal(on['dpro:browser-open']({},'Safari','https://x.com'),false);own=true;assert.equal(on['dpro:browsers']({}),'list');assert.equal(on['dpro:browser-open']({},'Safari','https://x.com'),'Safari,https://x.com');
});
