export const BROWSER_APP_PATH = '/api/browser/app';
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const number=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max;
export const SEARCH_ENGINES=['google','duckduckgo','bing','brave'];
/** CAPTURE-01: a picture's file name in Captures, as the desktop app makes it (never a path). */
export const CAPTURE_NAME=/^[A-Za-z0-9.-]{1,60} \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d( \(\d{1,3}\))?\.png$/;
const web=x=>{try{const u=new URL(x);return typeof x==='string'&&x.length<=4096&&['http:','https:'].includes(u.protocol)&&!u.username&&!u.password;}catch{return false;}};
export function allowedBrowserApp(method,path,body){
 if(path!==BROWSER_APP_PATH)return false;
 if(method==='GET')return body===undefined;
 if(method!=='POST'||!object(body))return false;
 const keys=Object.keys(body),id=body.id===undefined||typeof body.id==='string'&&/^[a-f0-9-]{36}$/.test(body.id),only=names=>id&&keys.every(k=>['action','id',...names].includes(k));
 if(body.action==='respond-prompt')return keys.length===3&&keys.every(k=>['action','prompt','button'].includes(k))&&[body.prompt,body.button].every(x=>typeof x==='string'&&/^[A-Fa-f0-9-]{36}$/.test(x));
 if(['open','state','onboard','prompts','devices','settings','clear-data','start','requests','bookmarks','agent-rules'].includes(body.action))return keys.join()==='action';
 if(body.action==='set-agent-rules')return keys.length===3&&typeof body.agentKey==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(body.agentKey)&&agentRulesShape(body.rules);
 if(body.action==='set-bookmarks')return keys.length===3&&keys.includes('bar')&&keys.includes('other')&&bookmarkTree(body.bar,body.other);
 if(body.action==='page-context')return only([])&&typeof body.id==='string';
 if(body.action==='history')return only([])&&typeof body.id==='string';
 if(body.action==='devtools')return only([])&&typeof body.id==='string';
 if(body.action==='capture')return only(['kind'])&&typeof body.id==='string'&&(body.kind===undefined||['visible','full','part'].includes(body.kind));
 if(['capture-undo','capture-show'].includes(body.action))return keys.length===2&&keys.includes('name')&&typeof body.name==='string'&&CAPTURE_NAME.test(body.name);
 if(body.action==='devtools-dock')return keys.length>=2&&keys.every(k=>['action','side','size'].includes(k))&&(body.side===undefined||['right','bottom'].includes(body.side))&&(body.size===undefined||number(body.size,0.15,0.85));
 if(body.action==='set-settings')return keys.length>=2&&keys.every(k=>['action','askDownloads','searchEngine','showShortcuts','showBookmarks','playwright'].includes(k))&&(body.playwright===undefined||typeof body.playwright==='boolean')&&(body.showBookmarks===undefined||typeof body.showBookmarks==='boolean')&&(body.askDownloads===undefined||typeof body.askDownloads==='boolean')&&(body.showShortcuts===undefined||typeof body.showShortcuts==='boolean')&&(body.searchEngine===undefined||SEARCH_ENGINES.includes(body.searchEngine));
 if(body.action==='set-shortcuts')return keys.length===2&&Array.isArray(body.shortcuts)&&body.shortcuts.length<=20&&body.shortcuts.every(x=>object(x)&&Object.keys(x).every(k=>['id','name','url'].includes(k))&&(x.id===undefined||typeof x.id==='string'&&/^[a-f0-9-]{36}$/.test(x.id))&&typeof x.name==='string'&&x.name.length<=60&&web(x.url)&&x.url.length<=2048);
 if(['back','forward','reload','takeover','release'].includes(body.action))return only([]);
 if(body.action==='new')return only(['url'])&&(body.url===undefined||web(body.url));
 if(['select','close'].includes(body.action))return only(['id'])&&typeof body.id==='string'&&/^[a-f0-9-]{36}$/.test(body.id);
 if(body.action==='navigate')return only(['url'])&&(web(body.url)||body.url==='chrome://extensions/');
 if(body.action==='frame')return only(['after'])&&Number.isSafeInteger(body.after)&&body.after>=0;
 if(body.action==='viewport')return only(['width','height','mobile','reset'])&&(body.reset===true||Number.isInteger(body.width)&&Number.isInteger(body.height)&&number(body.width,240,8192)&&number(body.height,240,8192))&&(body.mobile===undefined||typeof body.mobile==='boolean');
 if(body.action==='input'){
  if(body.kind==='text')return only(['kind','text'])&&typeof body.text==='string'&&body.text.length<=4096;
  if(body.kind==='key')return only(['kind','event','key','code','modifiers','keyCode','text'])&&['keyDown','keyUp'].includes(body.event)&&typeof body.key==='string'&&body.key.length<=60&&typeof body.code==='string'&&body.code.length<=60&&number(body.modifiers,0,15)&&Number.isInteger(body.modifiers)&&number(body.keyCode,0,255)&&Number.isInteger(body.keyCode)&&(body.text===undefined||typeof body.text==='string'&&body.text.length<=8);
  return ['mouse','wheel'].includes(body.kind)&&only(['kind','x','y','event','button','count','deltaX','deltaY'])&&number(body.x,0,1)&&number(body.y,0,1)&&['down','up','move'].includes(body.event)&&['left','middle','right'].includes(body.button)&&number(body.count,0,2)&&(body.kind!=='wheel'||number(body.deltaX,-5000,5000)&&number(body.deltaY,-5000,5000));
 }
 return false;
}
export function browserAppResponse(status,body){
 if(status!==200)return {code:body?.code==='forbidden'?'forbidden':'browser_unavailable'};
 if(Array.isArray(body?.tabs)&&Array.isArray(body?.agents))return {active:typeof body.active==='string'?body.active:null,tabs:body.tabs.slice(0,48).filter(x=>object(x)&&typeof x.id==='string').map(x=>({id:x.id,agentId:String(x.agentId),title:String(x.title||'New tab').slice(0,200),url:String(x.url||'').slice(0,4096),viewport:x.viewport?{width:x.viewport.width,height:x.viewport.height,mobile:x.viewport.mobile===true}:null,driver:typeof x.driver==='string'?x.driver.slice(0,80):null,paused:x.paused===true,devtools:object(x.devtools)&&['right','bottom'].includes(x.devtools.side)&&number(x.devtools.size,0.15,0.85)?{side:x.devtools.side,size:x.devtools.size}:null})),agents:body.agents.slice(0,5001).map(x=>({id:String(x.id),name:String(x.name).slice(0,80),department:String(x.department||'').slice(0,80)}))};
 if(Array.isArray(body?.presets))return {presets:body.presets.slice(0,96).filter(p=>object(p)&&typeof p.id==='string'&&/^[a-z0-9-]{1,80}$/.test(p.id)&&typeof p.name==='string'&&p.name.length>0&&p.name.length<=80&&typeof p.group==='string'&&p.group.length<=50&&['phone','foldable','tablet','laptop','desktop','tv'].includes(p.kind)&&Number.isInteger(p.width)&&Number.isInteger(p.height)&&number(p.width,240,8192)&&number(p.height,240,8192)&&typeof p.mobile==='boolean').map(p=>({id:p.id,name:p.name,group:p.group,kind:p.kind,width:p.width,height:p.height,mobile:p.mobile}))};
 if(Array.isArray(body?.prompts))return {prompts:body.prompts.slice(0,8).filter(p=>object(p)&&typeof p.id==='string'&&/^[A-Fa-f0-9-]{36}$/.test(p.id)&&Array.isArray(p.texts)&&p.texts.length>0&&p.texts.length<=512&&p.texts.every(t=>typeof t==='string'&&t.length<=4096)&&Array.isArray(p.actions)&&p.actions.length>0&&p.actions.length<=16&&p.actions.every(a=>object(a)&&typeof a.id==='string'&&/^[A-Fa-f0-9-]{36}$/.test(a.id)&&typeof a.label==='string'&&a.label.length>0&&a.label.length<=4096&&typeof a.enabled==='boolean')).map(p=>({id:p.id,texts:p.texts,actions:p.actions.map(a=>({id:a.id,label:a.label,enabled:a.enabled}))}))};
 if(Number.isSafeInteger(body?.seq))return {seq:body.seq,...(typeof body.image==='string'&&body.image.length<=6000000&&/^[A-Za-z0-9+/]*={0,2}$/.test(body.image)?{image:body.image}:{})};
 if(body?.settings&&typeof body.settings==='object')return {settings:{askDownloads:body.settings.askDownloads!==false,searchEngine:SEARCH_ENGINES.includes(body.settings.searchEngine)?body.settings.searchEngine:'google',showShortcuts:body.settings.showShortcuts!==false,showBookmarks:body.settings.showBookmarks!==false,playwright:body.settings.playwright!==false,playwrightEndpoint:typeof body.settings.playwrightEndpoint==='string'&&/^http:\/\/127\.0\.0\.1:\d{1,5}\/[a-f0-9]{48}$/.test(body.settings.playwrightEndpoint)?body.settings.playwrightEndpoint:null}};
 if(object(body?.agentRules))return {agentRules:Object.fromEntries(Object.entries(body.agentRules).slice(0,5000).filter(([k,v])=>/^[A-Za-z0-9_-]{1,80}$/.test(k)&&agentRulesShape(v)).map(([k,v])=>[k,{use:v.use,signins:v.signins,sites:v.sites,siteList:v.siteList,ask:{form:v.ask.form,pay:v.ask.pay,post:v.ask.post},afterTask:v.afterTask}]))};
 if(object(body?.bookmarks)&&Array.isArray(body.bookmarks.bar))return {bookmarks:bookmarksView(body.bookmarks)};
 if(object(body?.start)&&Array.isArray(body.start.shortcuts))return {start:startView(body.start)};
 if(object(body?.page))return {page:{title:String(body.page.title||'').slice(0,200),url:web(body.page.url)?body.page.url:'',selection:String(body.page.selection||'').slice(0,4000),text:String(body.page.text||'').slice(0,20000)}};
 if(Array.isArray(body?.history))return {history:body.history.slice(0,50).filter(x=>object(x)&&Number.isSafeInteger(x.at)).map(x=>({at:x.at,agent:String(x.agent||'Agent').slice(0,80),text:String(x.text||'').slice(0,120)}))};
 if(object(body?.capture))return typeof body.capture.name==='string'&&CAPTURE_NAME.test(body.capture.name)?{capture:{name:body.capture.name,copied:body.capture.copied===true,...(typeof body.capture.thumb==='string'&&body.capture.thumb.length<=300000&&/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(body.capture.thumb)?{thumb:body.capture.thumb}:{})}}:{code:'browser_unavailable'};
 if(Array.isArray(body?.requests))return {requests:body.requests.slice(0,8).filter(x=>object(x)&&['ask','task','memory','watch','shortcut','captured'].includes(x.kind)&&typeof x.tabId==='string'&&(x.kind!=='captured'||typeof x.title==='string'&&CAPTURE_NAME.test(x.title))).map(x=>({id:String(x.id).slice(0,40),kind:x.kind,tabId:x.tabId.slice(0,40),selection:String(x.selection||'').slice(0,4000),title:String(x.title||'').slice(0,200),url:web(x.url)?x.url:'',...(x.kind==='captured'?{copied:x.copied===true,...(typeof x.thumb==='string'&&x.thumb.length<=300000&&/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(x.thumb)?{thumb:x.thumb}:{})}:{})}))};
 if(body?.ok===true)return {ok:true};
 return {available:body?.available===true,running:body?.running===true};
}

const ICON=/^data:image\/(png|x-icon|vnd\.microsoft\.icon|svg\+xml|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
const BUILTIN=['gmail','google-ads','github','notion','stripe','linkedin','youtube-studio','girru'];
/** BR7: the owner's start page as the desktop app sends it. Icons are images only (data addresses). */
export function startView(v){
 return {searchEngine:SEARCH_ENGINES.includes(v.searchEngine)?v.searchEngine:'google',showShortcuts:v.showShortcuts!==false,shortcuts:v.shortcuts.slice(0,20).filter(x=>object(x)&&typeof x.id==='string'&&/^[a-f0-9-]{36}$/.test(x.id)&&web(x.url)).map(x=>({id:x.id,name:String(x.name||'').slice(0,60),url:x.url,...(BUILTIN.includes(x.builtin)?{builtin:x.builtin}:{}),...(typeof x.icon==='string'&&x.icon.length<=70000&&ICON.test(x.icon)?{icon:x.icon}:{})}))};
}
/** BR4: one agent's Browser rules in their exact shape. */
export function agentRulesShape(r){
 return object(r)&&Object.keys(r).every(k=>['use','signins','sites','siteList','ask','afterTask'].includes(k))&&typeof r.use==='boolean'&&['own','team','owner'].includes(r.signins)&&['all','only'].includes(r.sites)&&Array.isArray(r.siteList)&&r.siteList.length<=100&&r.siteList.every(x=>typeof x==='string'&&/^[a-z0-9.-]{1,253}$/.test(x))&&object(r.ask)&&Object.keys(r.ask).every(k=>['form','pay','post'].includes(k))&&['form','pay','post'].every(k=>typeof r.ask[k]==='boolean')&&['keep','clear'].includes(r.afterTask);
}
/** BR13–BR18: the bookmarks tree the owner sends: links and folders two levels deep, web addresses only, at most 500 links. */
export function bookmarkTree(bar,other){
 let links=0,folders=0;
 const ok=(list,depth)=>Array.isArray(list)&&list.length<=500&&list.every(x=>{
  if(!object(x)||(x.id!==undefined&&!(typeof x.id==='string'&&/^[a-f0-9-]{36}$/.test(x.id)))||typeof x.name!=='string'||x.name.length>80)return false;
  if(x.type==='folder')return Object.keys(x).every(k=>['id','type','name','children'].includes(k))&&depth<2&&++folders<=100&&ok(x.children,depth+1);
  return x.type==='link'&&Object.keys(x).every(k=>['id','type','name','url'].includes(k))&&web(x.url)&&x.url.length<=2048&&++links<=500;
 });
 return ok(bar,0)&&ok(other,0);
}
/** The bookmarks as the desktop app sends them back; icons are images only. */
export function bookmarksView(v){
 const clean=(list,depth)=>(Array.isArray(list)?list:[]).slice(0,500).filter(x=>object(x)&&typeof x.id==='string'&&/^[a-f0-9-]{36}$/.test(x.id)).flatMap(x=>x.type==='folder'&&depth<2?[{id:x.id,type:'folder',name:String(x.name||'Folder').slice(0,80),children:clean(x.children,depth+1)}]:x.type==='link'&&web(x.url)?[{id:x.id,type:'link',name:String(x.name||'').slice(0,80),url:x.url,...(typeof x.icon==='string'&&x.icon.length<=70000&&ICON.test(x.icon)?{icon:x.icon}:{})}]:[]);
 return {bar:clean(v.bar,0),other:clean(v.other,0),showBar:v.showBar!==false};
}
/** Words typed in the address field go to the owner's search engine. */
export function searchAddress(engine,words){
 const q=encodeURIComponent(String(words).slice(0,2048));
 return engine==='duckduckgo'?'https://duckduckgo.com/?q='+q:engine==='bing'?'https://www.bing.com/search?q='+q:engine==='brave'?'https://search.brave.com/search?q='+q:'https://www.google.com/search?q='+q;
}
export function browserAddress(value,engine='google'){
 if(typeof value!=='string'||!value.trim()||value.length>4096)return null;
 const text=value.trim();
 if(/^https?:\/\//i.test(text))return web(text)?text:null;
 if(/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(text))return web('http://'+text)?'http://'+text:null;
 if(/^[a-z][a-z0-9+.-]*:/i.test(text)&&!/^[-\w.]+:\d+(?:\/|$)/.test(text))return null;
 if(/^[-\w.]+\.[a-z]{2,}(?::\d+)?(?:\/|$)/i.test(text))return web('https://'+text)?'https://'+text:null;
 return searchAddress(engine,text);
}
