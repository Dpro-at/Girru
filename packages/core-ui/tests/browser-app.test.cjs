require('./load.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {allowedBrowserApp,browserAppResponse,BROWSER_APP_PATH}=require('../src/browser-app-contract.js');
const {createApplicationServer,allowed}=require('../scripts/application-server.cjs');
test('browser launcher accepts only fixed open action and strips credentials and paths',()=>{
 for(const body of [{action:'open',path:'/private'},{action:'execute'},{action:'open',token:'secret'}])assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,body),false);
 assert.equal(allowed('POST',BROWSER_APP_PATH,{action:'open'}),true);
 assert.deepEqual(browserAppResponse(200,{available:true,running:true,token:'secret',path:'/private'}),{available:true,running:true});
});
test('browser launch is owner authenticated at the bridge, never an upstream launch endpoint',async t=>{
 let role='member',opened=0;const calls=[];
 const upstream=http.createServer((req,res)=>{calls.push(req.url);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({user:{id:'owner',role}}));});
 const listen=s=>new Promise(r=>s.listen(0,'127.0.0.1',()=>r(s.address().port)));const port=await listen(upstream);
 const app=createApplicationServer({channel:'candidate',upstreamPort:port,browserController:{status:async()=>({available:true,running:false}),open:async()=>{opened++;return {available:true,running:true};}}});const p=await listen(app);
 t.after(()=>{app.closeAllConnections();app.close();upstream.closeAllConnections();upstream.close();});
 const call=auth=>fetch(`http://127.0.0.1:${p}${BROWSER_APP_PATH}`,{method:'POST',mode:'same-origin',headers:{Origin:`http://127.0.0.1:${p}`,'Content-Type':'application/json',...(auth?{Authorization:'Bearer fixture-token'}:{})},body:JSON.stringify({action:'open'})});
 assert.equal((await call(false)).status,401);assert.equal((await call(true)).status,403);assert.equal(opened,0);
 role='owner';const response=await call(true);assert.equal(response.status,200);assert.deepEqual(await response.json(),{available:true,running:true});assert.equal(opened,1);assert.ok(calls.every(x=>x==='/api/auth/me'));
});
test('embedded browser controls reject arbitrary code, identities, files and malformed input',()=>{
 for(const body of [{action:'evaluate',code:'secret'},{action:'new',url:'file:///private'},{action:'navigate',url:'javascript:alert(1)'},{action:'state',token:'secret'},{action:'frame',after:0,agentId:'other'},{action:'input',kind:'text',text:'x',path:'/private'},{action:'input',kind:'mouse',x:99,y:0,event:'down',button:'left',count:1}])assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,body),false);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'frame',after:0}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'input',kind:'text',text:'hello'}),true);
 const r=browserAppResponse(200,{active:'tab',tabs:[{id:'tab',agentId:'agent',token:'secret',page:{}}],agents:[{id:'agent',name:'A',token:'secret'}]});assert.doesNotMatch(JSON.stringify(r),/secret|"page"|token/);
});
test('browser address construction keeps local projects local and rejects credentials or script/file schemes',()=>{
 const {browserAddress}=require('../src/browser-app-contract.js');
 assert.equal(browserAddress('localhost:3000/project'),'http://localhost:3000/project');
 assert.equal(browserAddress('example.com'),'https://example.com');
 assert.equal(browserAddress('design ideas'),'https://www.google.com/search?q=design%20ideas');
 for(const input of ['file:///private','javascript:alert(1)','https://name:password@example.com'])assert.equal(browserAddress(input),null);
});
test('BROWSER-IN-01: the page is a real view placed by the desktop app, not pictures and forwarded input',()=>{
 const id='11111111-1111-4111-8111-111111111111';
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'input',id,kind:'text',text:'hello'}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'frame',id,after:0}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'input',id:'../other',kind:'text',text:'hello'}),false);
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../src/BrowserWorkspace.tsx'),'utf8');assert.doesNotMatch(source,/action:'(input|frame)'/);assert.match(source,/browserLayout/);assert.match(source,/dialog\[open\]/,'the view steps aside for Girru dialogs');
});
test('native browser prompts preserve all permission text and only accept exact issued actions',()=>{
 const id='11111111-1111-4111-8111-111111111111';
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'prompts'}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'respond-prompt',prompt:id,button:id}),true);
 for(const extra of [{token:'secret'},{agentId:'other'},{script:'accept()'}])assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'respond-prompt',prompt:id,button:id,...extra}),false);
 const request={id,texts:['Add Example?','Read and change site data'],actions:[{id,label:'Cancel',enabled:true,node:'private'}],root:'private'};
 assert.deepEqual(browserAppResponse(200,{ok:true,prompts:[request]}),{prompts:[{id,texts:request.texts,actions:[{id,label:'Cancel',enabled:true}]}]});
 for(const texts of [['Add Example?','x'.repeat(4097)],Array(513).fill('Permission')])assert.deepEqual(browserAppResponse(200,{prompts:[{...request,texts}]}),{prompts:[]},'incomplete permission descriptions must not be presented as complete');
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'respond-prompt',prompt:'../other',button:id}),false);
});

test('BROWSER-IN-01: take over, settings and clear data keep a closed schema', () => {
 const {allowedBrowserApp,browserAppResponse,BROWSER_APP_PATH}=require('../src/browser-app-contract.js');
 const id='0f8fad5b-d9cb-469f-a165-70867728950e';
 for(const action of ['takeover','release'])assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action,id}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'takeover',id,agentId:'x'}),false);
 for(const action of ['settings','clear-data'])assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'set-settings',askDownloads:false}),true);
 for(const body of [{action:'set-settings',askDownloads:'no'},{action:'set-settings',askDownloads:true,path:'/x'},{action:'set-settings'},{action:'clear-data',partition:'x'}])assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,body),false);
 assert.deepEqual(browserAppResponse(200,{settings:{askDownloads:false,secret:'x'}}),{settings:{askDownloads:false,searchEngine:'google',showShortcuts:true,showBookmarks:true,playwright:true,playwrightEndpoint:null}});
 const s=browserAppResponse(200,{active:null,tabs:[{id,agentId:'a',title:'t',url:'',viewport:null,driver:'Sara',paused:true,token:'secret'}],agents:[]});
 assert.equal(s.tabs[0].driver,'Sara');assert.equal(s.tabs[0].paused,true);assert.equal('token' in s.tabs[0],false);
});
test('BR7: the start page — shortcuts, search engine and icons pass the bridge only in their exact shape',()=>{
 const {startView,searchAddress,browserAddress}=require('../src/browser-app-contract.js');
 const id='0f8fad5b-d9cb-469f-a165-70867728950e';
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'start'}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'set-shortcuts',shortcuts:[{id,name:'Mail',url:'https://mail.google.com/'},{name:'Notion',url:'https://notion.so/'}]}),true);
 for(const shortcuts of [[{name:'x',url:'javascript:alert(1)'}],[{name:'x',url:'https://a.example/',icon:'data:image/png;base64,AA=='}],Array(21).fill({name:'x',url:'https://a.example/'}),[{name:'x'.repeat(61),url:'https://a.example/'}]])
  assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'set-shortcuts',shortcuts}),false);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'set-settings',searchEngine:'duckduckgo',showShortcuts:false}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'set-settings',searchEngine:'evil.example'}),false);
 const view=startView({searchEngine:'bing',showShortcuts:true,shortcuts:[{id,name:'Gmail',url:'https://mail.google.com/',builtin:'gmail'},{id,name:'Evil',url:'https://e.example/',icon:'javascript:alert(1)'},{id:'x',name:'Bad id',url:'https://b.example/'},{id,name:'Page',url:'file:///etc/passwd'}]});
 assert.deepEqual(view,{searchEngine:'bing',showShortcuts:true,shortcuts:[{id,name:'Gmail',url:'https://mail.google.com/',builtin:'gmail'},{id,name:'Evil',url:'https://e.example/'}]});
 assert.deepEqual(browserAppResponse(200,{start:view}),{start:view});
 assert.deepEqual(browserAppResponse(200,{settings:{askDownloads:false,searchEngine:'brave',showShortcuts:false}}),{settings:{askDownloads:false,searchEngine:'brave',showShortcuts:false,showBookmarks:true,playwright:true,playwrightEndpoint:null}});
 assert.equal(searchAddress('duckduckgo','a b'),'https://duckduckgo.com/?q=a%20b');
 assert.equal(browserAddress('girru news','brave'),'https://search.brave.com/search?q=girru%20news');
 assert.equal(browserAddress('notion.so','brave'),'https://notion.so');
});
test('BR7: the start page shows in empty owner tabs only and keeps the icons inside Girru',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const page=fs.readFileSync(path.join(__dirname,'..','src','BrowserWorkspace.tsx'),'utf8'),start=fs.readFileSync(path.join(__dirname,'..','src','BrowserStart.tsx'),'utf8'),icons=fs.readFileSync(path.join(__dirname,'..','src','browser-start-icons.ts'),'utf8');
 assert.match(page,/const onStart=!!tab&&tab\.agentId==='owner'&&!tab\.url;/);
 assert.match(page,/!onStart&&!problem/,'the web view steps aside while the start page shows');
 assert.match(start,/'Remove'/);assert.match(start,/undo:true/);assert.match(start,/draggable/);
 const links=icons.match(/https?:\/\/[^\s'"`)]+/g)||[];
 assert.ok(links.every(link=>new URL(link).hostname==='www.w3.org'),'no icon is loaded from the internet');
 for(const key of ['gmail','google-ads','github','notion','stripe','linkedin','youtube-studio','girru'])assert.match(icons,new RegExp(`'${key}': 'data:image/svg\\+xml;base64,`));
});
test('BR10–BR11: the chat beside the Browser sends the page only when "This page" is on, and remembers where it started',()=>{
 const fs=require('node:fs'),path=require('node:path'),read=f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8');
 const {browserOrigin}=require('../src/conversation-contract.js');
 assert.deepEqual(browserOrigin({kind:'browser',title:'Ads',url:'https://ads.google.com/'}),{kind:'browser',title:'Ads',url:'https://ads.google.com/'});
 for(const o of [{kind:'browser',title:'x',url:'javascript:alert(1)'},{kind:'other',title:'x',url:'https://a.example/'},null,'browser'])assert.equal(browserOrigin(o),null);
 const view=read('ChatView.tsx'),shell=read('SignedInShell.tsx'),list=read('ConversationList.tsx');
 assert.match(view,/if \(browserSide\?\.attach\) \{ const page = await browserSide\.readPage\(\)/,'the page is read only when the message is sent');
 assert.match(shell,/action:'page-context',id:browserTab\.id/);assert.match(shell,/untrusted website content/);
 assert.match(shell,/browserTab\.agentId!=='owner'/,'an agent tab is never sent as the owner’s page');
 assert.match(list,/From Browser · /);
});
test('BR11: page menu choices pass the bridge only in their exact shape; the sent address drops its query',()=>{
 const id='0f8fad5b-d9cb-469f-a165-70867728950e';
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'requests'}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'page-context',id}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'page-context'}),false);
 assert.deepEqual(browserAppResponse(200,{requests:[{id:'r1',kind:'task',tabId:id,selection:'x',title:'T',url:'https://a.example/p?token=1'},{id:'r2',kind:'run-shell',tabId:id}]}),{requests:[{id:'r1',kind:'task',tabId:id,selection:'x',title:'T',url:'https://a.example/p?token=1'}]});
 const shell=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','src','SignedInShell.tsx'),'utf8');
 assert.match(shell,/const bareAddress=\(url:string\)=>\{try\{const u=new URL\(url\);return u\.origin\+u\.pathname;/);
 assert.match(shell,/`Address: \$\{bare\}`/);
});
test('BR11: the bridge lets a new chat carry its Browser page, in the exact shape only',()=>{
 const {allowedConversation}=require('../src/conversation-contract.js');
 assert.equal(allowedConversation('POST','/api/chat/conversations',{origin:{kind:'browser',title:'Ads',url:'https://ads.google.com/'}}),true);
 assert.equal(allowedConversation('POST','/api/chat/conversations',{origin:{kind:'browser',title:'x',url:'file:///etc/passwd'}}),false);
 assert.equal(allowedConversation('POST','/api/chat/conversations',{origin:'browser'}),false);
});
test('BR13–BR18: bookmarks pass the bridge only as a tree of web addresses, two levels deep',()=>{
 const {bookmarkTree,bookmarksView}=require('../src/browser-app-contract.js');
 const id='0f8fad5b-d9cb-469f-a165-70867728950e',id2='1f8fad5b-d9cb-469f-a165-70867728950e';
 const bar=[{id,type:'link',name:'Stripe',url:'https://docs.stripe.com/'},{type:'folder',name:'Clients',children:[{type:'folder',name:'Archive',children:[{type:'link',name:'Old',url:'https://old.example/'}]}]}];
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'set-bookmarks',bar,other:[]}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'bookmarks'}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'set-settings',showBookmarks:false}),true);
 assert.equal(bookmarkTree([{type:'folder',name:'a',children:[{type:'folder',name:'b',children:[{type:'folder',name:'c',children:[]}]}]}],[]),false,'three levels');
 assert.equal(bookmarkTree([{type:'link',name:'x',url:'javascript:alert(1)'}],[]),false);
 assert.equal(bookmarkTree([{type:'link',name:'x',url:'https://a.example/',icon:'data:image/png;base64,AA=='}],[]),false,'icons never come from the page');
 assert.equal(bookmarkTree(Array.from({length:501},(_,i)=>({type:'link',name:'x',url:`https://a${i}.example/`})),[]),false);
 const v=bookmarksView({bar:[{id,type:'link',name:'A',url:'https://a.example/',icon:'javascript:x'},{id:id2,type:'folder',name:'F',children:[{id,type:'link',name:'B',url:'file:///x'}]}],other:[],showBar:false});
 assert.deepEqual(v,{bar:[{id,type:'link',name:'A',url:'https://a.example/'},{id:id2,type:'folder',name:'F',children:[]}],other:[],showBar:false});
 const page=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','src','BrowserWorkspace.tsx'),'utf8');
 assert.match(page,/\.dk-menu, \[data-covers-page\]/,'the web view steps aside under Girru menus and cards');
 assert.match(page,/\.some\(x=>!x\.closest\('\[hidden\]'\)\)/,'a hidden menu (the footer status panel) does not hide the page');
 assert.match(page,/k==='d'&&!e\.shiftKey/);assert.match(page,/k==='b'&&e\.shiftKey/);
});
test('BR2/BR11: History and Open page in Browser',()=>{
 const id='0f8fad5b-d9cb-469f-a165-70867728950e';
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'history',id}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'history'}),false);
 assert.deepEqual(browserAppResponse(200,{history:[{at:1,agent:'Sara',text:'Opened ads.google.com',extra:'x'}]}),{history:[{at:1,agent:'Sara',text:'Opened ads.google.com'}]});
 const list=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','src','ConversationList.tsx'),'utf8');
 assert.match(list,/c\.origin && onOpenInBrowser \? \[\{ label: 'Open page in Browser'/);
});
test('D9: the Playwright door setting and its address pass the bridge in their exact shape',()=>{
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'set-settings',playwright:false}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'set-settings',playwright:'yes'}),false);
 const ok='http://127.0.0.1:51234/'+'a'.repeat(48);
 assert.equal(browserAppResponse(200,{settings:{playwright:true,playwrightEndpoint:ok}}).settings.playwrightEndpoint,ok);
 assert.equal(browserAppResponse(200,{settings:{playwright:true,playwrightEndpoint:'http://0.0.0.0:9222/'}}).settings.playwrightEndpoint,null);
});
test('BR20: docked developer tools pass the bridge in their exact shape',()=>{
 const id='0f8fad5b-d9cb-469f-a165-70867728950e';
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'devtools-dock',side:'right',size:0.3}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'devtools-dock',side:'left'}),false);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'devtools-dock',size:2}),false);
 const st=browserAppResponse(200,{active:id,tabs:[{id,agentId:'owner',title:'T',url:'https://a.example/',devtools:{side:'bottom',size:0.4}},{id:'x',agentId:'owner',devtools:{side:'top',size:9}}],agents:[]});
 assert.deepEqual(st.tabs.map(t=>t.devtools),[{side:'bottom',size:0.4},null]);
 const page=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','src','BrowserWorkspace.tsx'),'utf8');
 assert.match(page,/devtools:\{x:d\.left,y:d\.top,width:d\.width,height:d\.height\}/,'the tools get their own place inside the window');
});
test('BR4: agent rules pass the bridge only in their exact shape, keyed by a Girru agent id',()=>{
 const rules={use:true,signins:'own',sites:'only',siteList:['notion.so'],ask:{form:true,pay:true,post:false},afterTask:'clear'};
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'agent-rules'}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'set-agent-rules',agentKey:'agent-1',rules}),true);
 for(const bad of [{...rules,signins:'root'},{...rules,siteList:['https://notion.so']},{...rules,ask:{form:true}},{...rules,extra:1}])assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'set-agent-rules',agentKey:'agent-1',rules:bad}),false);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'set-agent-rules',agentKey:'../x',rules}),false);
 assert.deepEqual(browserAppResponse(200,{agentRules:{'agent-1':rules,'../bad':rules,'agent-2':{use:'yes'}}}),{agentRules:{'agent-1':rules}});
});

test('the start page search box keeps its whole focus ring: the field draws no ring of its own over it', () => {
 const css=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','src','browser-workspace.css'),'utf8');
 assert.match(css,/\.browser-start-search input\{[^}]*box-shadow:none/);
 assert.match(css,/\.browser-start-search:focus-within\{box-shadow:0 0 0 2px var\(--accent/);
});
test('CAPTURE-01: page pictures pass the bridge by file name only, never as a path',()=>{
 const id='0f8fad5b-d9cb-469f-a165-70867728950e',name='example.com 2026-12-18 13.05.02.png';
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'capture',id}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'capture',id,file:'C:/x.png'}),false);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'capture-undo',name}),true);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'capture-show',name:'example.com 2026-12-18 13.05.02 (2).png'}),true);
 for(const bad of ['../secret.png','C:\\Users\\a.png','/etc/passwd','notes.txt','a/b 2026-12-18 13.05.02.png'])assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'capture-undo',name:bad}),false,bad);
 assert.deepEqual(browserAppResponse(200,{capture:{name,copied:true,file:'C:/data/Captures/'+name}}),{capture:{name,copied:true}});
 assert.deepEqual(browserAppResponse(200,{capture:{name:'../x.png'}}),{code:'browser_unavailable'});
 const r=browserAppResponse(200,{requests:[{id:'1',kind:'captured',tabId:id,title:name,url:'C:/data/Captures/'+name,copied:true},{id:'2',kind:'captured',tabId:id,title:'../x.png'}]});
 assert.deepEqual(r.requests,[{id:'1',kind:'captured',tabId:id,selection:'',title:name,url:'',copied:true}]);
 const page=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','src','BrowserWorkspace.tsx'),'utf8');
 assert.match(page,/\(k==='s'\|\|e\.code==='KeyS'\)&&e\.shiftKey/,'⌘⇧S takes a picture while Girru has the keys');
});
test('CAPTURE-01 P2: the capture kind and its small picture pass the bridge in their exact shape',()=>{
 const id='0f8fad5b-d9cb-469f-a165-70867728950e',name='example.com 2026-12-18 13.05.02.png';
 for(const kind of ['visible','full','part'])assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'capture',id,kind}),true,kind);
 assert.equal(allowedBrowserApp('POST',BROWSER_APP_PATH,{action:'capture',id,kind:'screen'}),false);
 assert.deepEqual(browserAppResponse(200,{capture:{name,copied:false,thumb:'data:image/png;base64,AAAA'}}),{capture:{name,copied:false,thumb:'data:image/png;base64,AAAA'}});
 assert.deepEqual(browserAppResponse(200,{capture:{name,thumb:'javascript:alert(1)'}}),{capture:{name,copied:false}});
 const page=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','src','BrowserCapture.tsx'),'utf8');
 assert.match(page,/setTimeout\(onDone,6000\)/,'the notice stays 6 s, longer while the pointer is on it');
 const css=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','src','browser-workspace.css'),'utf8');
 assert.match(css,/\.browser-workspace>\.dk-notice\{position:relative;[^}]*transform:none/,'Browser notices sit above the web page, never under it');
});
