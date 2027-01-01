// Boards P11 and P18 to P20: which browser an account opens in, and what the person sees of it.
require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict');
const React=require('../node_modules/react'),{renderToStaticMarkup}=require('../node_modules/react-dom/server');
const {browserOf,browserItems}=require('../src/content-planner-browsers.tsx'),{installedBrowsers,openInInstalled}=require('../src/installed-browsers.ts');
const {ConfirmSheet,BrowserGoneSheet}=require('../src/ContentPlannerMore.tsx'),{AccountPage,PlannerSettings}=require('../src/ContentPlannerPlaces.tsx'),{ContextMenu}=require('../src/desktop-ui.tsx');
const b=(id,usual=false)=>({id,name:id,icon:'data:image/png;base64,AA==',usual}),girru={...b('girru'),name:'Girru Browser'},list=[girru,b('Google Chrome',true),b('Safari')];
const nothing=()=>{},html=(c,p)=>renderToStaticMarkup(React.createElement(c,p));
test('an account’s own browser first, then the one from the settings, then the usual one',()=>{
 const id=(l,o,a)=>browserOf(l,o,a).browser?.id;
 assert.equal(id(list,'girru',{browser:{id:'Safari',name:'Safari'}}),'Safari');assert.equal(id(list,'girru',{browser:null}),'girru');assert.equal(id(list,'Safari'),'Safari');assert.equal(id(list,'system'),'Google Chrome');
 assert.equal(id(list.slice(1),'girru'),'Google Chrome');assert.equal(id(list,'Arc'),'Google Chrome');assert.equal(id([b('Safari')],'system'),undefined);
 assert.deepEqual(browserOf(list,'system',{browser:{id:'Arc',name:'Arc'}}),{gone:'Arc'});
});
test('the Girru Browser is offered only when it is added and only where browsers can be found',async()=>{
 assert.deepEqual(await installedBrowsers(true),[]);assert.equal(await openInInstalled('Safari','https://x.com'),false);
 global.window={dproApp:{browsers:async()=>[b('Safari',true)],openInBrowser:async id=>id==='Safari'}};
 assert.deepEqual((await installedBrowsers(true)).map(x=>x.id),['girru','Safari']);assert.deepEqual((await installedBrowsers(false)).map(x=>x.id),['Safari']);assert.equal(await openInInstalled('Safari','https://x.com'),true);
 global.window={dproApp:{browsers:async()=>{throw Error('old app');}}};assert.deepEqual(await installedBrowsers(true),[]);delete global.window;
});
test('the menu has a heading, pictures, the usual one and a check on the chosen one',()=>{
 const out=html(ContextMenu,{menu:{x:0,y:0,title:'Sign in with',items:browserItems(list,'Safari',nothing)},onClose:nothing});
 assert.match(out,/dk-menu-title">Sign in with/);assert.equal(out.match(/<img/g).length,3);assert.equal(out.match(/Your usual one/g).length,1);assert.equal(out.match(/aria-checked="true"/g).length,1);assert.match(out,/aria-checked="true"[^>]*>(?:(?!<button).)*Safari/);
});
const account={id:'a',platform:'x',type:'profile',name:'Little Oven',handle:'@oven',url:'',checkedAt:null,signedInAs:'',signedOut:false,paused:false,browser:null,strategy:{}},sheet={account,platform:{name:'X',url:'https://x.com'},api:{},onPick:nothing,menu:nothing,open:nothing,onClose:nothing,onDone:nothing};
test('the sheet names the browser and lets the person change it; an older Girru keeps the old buttons',()=>{
 const now=html(ConfirmSheet,{...sheet,browsers:list,browser:list[1],opened:true});assert.match(now,/X is open in Google Chrome/);assert.match(now,/Change…/);assert.match(now,/Open X/);assert.ok(!now.includes('Look on X'));
 assert.ok(!html(ConfirmSheet,{...sheet,browsers:[b('Safari',true)],browser:b('Safari',true)}).includes('Change…'));
 const old=html(ConfirmSheet,{...sheet,browsers:[]});assert.match(old,/Look on X/);assert.ok(!old.includes('Change…'));
 const gone=html(BrowserGoneSheet,{was:'Arc',name:'Little Oven',browsers:list,onPick:nothing,onClose:nothing});assert.match(gone,/Arc is not on this computer any more/);assert.match(gone,/Safari/);
});
test('the account page shows where it opens, and the settings show the usual browser',()=>{
 const page={account,platform:{id:'x',name:'X',url:'https://x.com'},notes:[],zone:'UTC',open:nothing,onSave:nothing,onRemove:nothing,onSignIn:nothing,onCheck:nothing,menu:nothing};
 assert.match(html(AccountPage,{...page,browser:list[2]}),/Open the account in Safari/);assert.match(html(AccountPage,page),/aria-label="Open the account/);
 const state={settings:{zone:'UTC',view:'day',last:'day',tidy:0,openIn:'girru'},accounts:[],platforms:[]},set={state,inGirru:false,menu:nothing,onSave:nothing,onTidy:nothing,onBackup:nothing,onRestore:nothing,busy:false};
 assert.match(html(PlannerSettings,{...set,browsers:list}),/Open platforms in.*Girru Browser/);assert.match(html(PlannerSettings,{...set,browsers:list.slice(1)}),/Google Chrome/);assert.ok(!html(PlannerSettings,{...set,browsers:[]}).includes('Open platforms in'));
});
test('Esc in a sheet waits only for an open menu, not for the footer’s hidden panel that shares the menu’s look',()=>{
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/desktop-ui.tsx'),'utf8');assert.match(src,/e\.key === 'Escape' && !document\.querySelector\('\.dk-menu\[role=menu\]'\)/);
 assert.match(html(ContextMenu,{menu:{x:0,y:0,items:[]},onClose:nothing}),/class="dk-menu" role="menu"/);
});
test('opening a second menu with the keyboard moves into it, not back to the first item',()=>{
 assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/desktop-ui.tsx'),'utf8'),/querySelector<HTMLButtonElement>\(':scope \.dk-menu button'\)/);
});
