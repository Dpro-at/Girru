let mountStudio,liveCommand;
const channel=location.hash.slice(1),pending=new Map();let studio,sequence=0;
const send=value=>parent.postMessage({type:'dpro-genvr',channel,...value},location.origin);
// A question the owner answers in Girru (the avatar window): no time limit.
function ask(operation,value){const id=String(++sequence);return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject,timer:0});send({id,operation,value});});}
function request(operation,value){const id=String(++sequence);return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(Error('Studio storage did not respond. Keep this project open and retry saving.'));},30000);pending.set(id,{resolve,reject,timer});send({id,operation,value});});}
window.addEventListener('message',async event=>{
 if(event.source!==parent||event.origin!==location.origin||event.data?.type!=='dpro-genvr'||event.data.channel!==channel)return;
 const data=event.data;
 if(data.response){const work=pending.get(data.id);if(!work)return;pending.delete(data.id);clearTimeout(work.timer);data.ok?work.resolve(data.value):work.reject(Error(data.liveError|| (data.conflict?'This project changed elsewhere. Export your edits before reopening it.':'Studio storage is unavailable. Keep this project open and retry saving.')));return;}
 if(data.operation==='start'&&!studio){
  try{
   if(typeof data.storageNamespace!=='string'||!data.storageNamespace)throw Error();
   await isolateBrowserCache(data.storageNamespace);
   const sdk=await import('/genvr/dist/studio.js');mountStudio=sdk.mountStudio;
   if(data.live&&!sdk.liveHostVersion){send({operation:'live-old'});return;}
   if(data.live)document.documentElement.dataset.theme=data.theme==='dark'?'dark':'light';
   const live=data.live?{openLive:data.live!==true?{id:data.live}:typeof data.liveKit==='string'&&/^[a-z0-9-]{1,48}$/.test(data.liveKit)?{kit:data.liveKit}:true,liveHost:{obsControl:data.obsControl===true,locale:data.locale==='ar'?'ar':'en',askLook:value=>send({operation:'live-draft',value}),register:fn=>{liveCommand=fn},obs:action=>request('live-obs',action),change:value=>send({operation:'live-change',value})},liveStorage:{
    list:()=>request('live-list'),read:id=>request('live-read',id),write:record=>request('live-write',record),
    remove:id=>request('live-manage',{id,action:'remove'}),manage:(id,action,name)=>request('live-manage',{id,action,name})
   }}:{};
   // Girru's New pages made the choices; the package makes the work, Girru saves it, the Studio opens on it.
   let projectId=data.projectId;if(data.create)projectId=await createFromSpec(data.create);
   if(typeof data.importFile==='string'){try{projectId=await importFile(data.importFile);}catch{send({operation:'import-failed'});return;}}
   const host=await studioHost(typeof data.privateLibrary==='string'&&/^[a-f0-9]{64}$/.test(data.privateLibrary)?data.privateLibrary:null);
   // A space opens as it is: the example film is only for the Studio opened without a space (Mohamed, 2026-11-12).
   studio=mountStudio(document.getElementById('studio'),{...live,showCreateFlow:!data.live&&!projectId && !data.lab,filmLookExamples:false,filmExample:typeof projectId==='string'||data.lab===true?false:'/film-examples/island-languages.genvrfilm',forceWebGL:true,
    // Girru keeps the place list: My projects (after saving) goes back to it; Motion lab opens the lab itself.
    onHome:()=>send({operation:'home'}),desktopLayout:true,...(typeof data.placeItem==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(data.placeItem)&&typeof projectId==='string'?{placeItem:data.placeItem}:{}),...(data.lab===true&&typeof projectId!=='string'?{openLab:true}:{}),initialProjectId:projectId,...host,...(data.chat===true?hostChat():{}),...(wallpaperState(data.wallpaper)?{wallpaper:hostWallpaper(wallpaperState(data.wallpaper))}:{}),agents:id=>request('agents',id),onAgentChat:agentId=>send({operation:'open-agent-chat',agentId}),catalog:{list:()=>request('catalog-list'),asset:id=>request('catalog-asset',id)},storage:{list:()=>request('list'),read:id=>request('read',id),write:project=>request('write',project)}});
   send({operation:'mounted',...(data.chat===true&&studio?.chatBeside===true?{chatBeside:true}:{})});
  }catch{send({operation:'unavailable'});}
 }
 if(data.operation==='notify'&&studio&&data.notification&&typeof data.notification==='object'){
  // Through the authenticated loopback bridge, like a live MCP present_avatar call.
  const token=document.querySelector('meta[name="genvr-studio-token"]')?.content;const n=data.notification;
  if(token&&n.type==='approval'&&typeof n.title==='string'&&typeof n.body==='string')void fetch('/studio-bridge/call',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({tool:'present_avatar',arguments:{event:{kind:'notification',notification:{type:'approval',title:n.title.slice(0,200),body:n.body.slice(0,500),...(typeof n.sourceId==='string'?{sourceId:n.sourceId.slice(0,200)}:{}),needsApproval:true}}}})}).catch(()=>{});
 }
 if(data.operation==='demo-scene'&&liveCommand&&['Starting','Live','Guest','Break','Privacy','Ending'].includes(data.scene)){
  try{await liveCommand({kind:'live_scene',scene:data.scene})}catch{send({operation:'demo-error'})}
  return;
 }
 // Board W1: Girru's own chat. The parent streams the answer, sends what the chat shows, and asks to undo
 // (the Studio's own Ctrl/Cmd+Z on the Build and Items tabs, sent from an element so its key handler reads it).
 if(data.operation==='chat-delta'&&typeof data.id==='string'&&typeof data.delta==='string'&&data.delta.length<=65536){try{chats.get(data.id)?.events.onDelta(data.delta);}catch{}}
 if(data.operation==='chat-tool'&&typeof data.id==='string'&&typeof data.name==='string'){try{chats.get(data.id)?.events.onTool?.(data.name.slice(0,64),data.ok===true,String(data.result??'').slice(0,2000));}catch{}}
 if(data.operation==='chat-end'&&typeof data.id==='string'){const work=chats.get(data.id);if(work){if(data.ok)work.resolve();else work.reject(Error(typeof data.error==='string'?data.error.slice(0,300):'Girru could not answer.'));}}
 if(data.operation==='chat-info'&&studio?.setChat&&data.info&&typeof data.info==='object'&&JSON.stringify(data.info).length<=1000000){try{studio.setChat(data.info);}catch{/* an older Studio without the chat option */}}
 if(data.operation==='wallpaper-state'&&studio?.setWallpaper&&wallpaperState(data.wallpaper)){try{studio.setWallpaper(wallpaperState(data.wallpaper));}catch{/* a world that is not a wallpaper */}}
 if(data.operation==='undo'&&Number.isInteger(data.count)&&data.count>0&&data.count<=50){for(let i=0;i<data.count;i++)document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'z',code:'KeyZ',ctrlKey:!/Mac/.test(navigator.platform),metaKey:/Mac/.test(navigator.platform),bubbles:true,cancelable:true}));}
 if(data.operation==='close'){try{send({operation:'closed',ok:await studio?.dispose()===true});}catch{send({operation:'closed',ok:false});}}
});
send({operation:'ready'});

// Board W1: Girru answers the Studio chat. Tools still run in the Studio; Girru only gets the
// conversation and the tool list, and gives back text and tool calls.
const PLACE_TABS=['build','items','avatar','filming','lab','wallpaper'];
/** The folder button opens the folder only where Girru can show it (the desktop app). */
function canOpenFolder(){try{return typeof parent.dproApp?.revealFolder==='function';}catch{return false;}}
/** GV1e (Mohamed): the Studio chat is the place's real Girru chat. A message goes to Girru's chat run; the
 * reply streams back here; the agent builds with the place's tools over the live MCP connection. */
const chats=new Map();
function sendToGirru(text,events,signal){
 return new Promise((resolve,reject)=>{
  if(typeof text!=='string'||!text.trim()||text.length>100000){reject(Error('This message cannot be sent.'));return;}
  const id='c'+(++sequence);
  const finish=()=>{chats.delete(id);signal?.removeEventListener('abort',abort);};
  const abort=()=>{finish();send({operation:'chat-cancel',id});reject(Object.assign(Error('Stopped.'),{name:'AbortError'}));};
  if(signal?.aborted){abort();return;}signal?.addEventListener('abort',abort,{once:true});
  chats.set(id,{events,resolve:()=>{finish();resolve();},reject:error=>{finish();reject(error);}});
  send({operation:'chat-send',id,text});
 });
}
function hostChat(){
 return {
  onContext:context=>{if(!context||typeof context!=='object'||typeof context.projectId!=='string'||typeof context.name!=='string')return;send({operation:'context',context:{projectId:context.projectId.slice(0,100),name:context.name.slice(0,200),tab:PLACE_TABS.includes(context.tab)?context.tab:'build',look:String(context.look??'').slice(0,40),kind:String(context.kind??'').slice(0,40)}});},
  // GV1e: the Studio chat is the place's Girru chat: Open in Chat goes to Girru Chat; earlier lines come with chat-info.
  // Girru's own chat window sits beside the Studio (Mohamed, 2026-12-11); a Studio without it keeps its Assistant panel.
  chat:{beside:true,chooseAnswerer:()=>send({operation:'choose-answerer'}),openChat:()=>send({operation:'open-chat'}),send:sendToGirru,...(window.parent&&canOpenFolder()?{openFolder:()=>send({operation:'open-folder'})}:{})},
 };
}

/** Use it in the Studio's own bar: Girru saves the choice and runs the world on the desktop; its reason shows when that failed. */
const STEPS=['plan','build','movement','agents','ready'];
/** What the Live wallpaper tab shows; plain values only. */
function wallpaperTab(x){
 const s=x.settings,words=(v,max)=>Array.isArray(v)?v.filter(c=>typeof c==='string'&&c.length<=40).slice(0,max):[];
 if(!s||typeof s!=='object')return {};
 return {settings:{real:s.real!==false,city:typeof s.city==='string'?s.city.slice(0,40):null,time:['day','sunset','night','built'].includes(s.time)?s.time:'night',weather:['clear','rain','snow'].includes(s.weather)?s.weather:'clear',agents:s.agents!==false,me:s.me===true},cities:words(x.cities,200),...(typeof x.here==='string'?{here:x.here.slice(0,40)}:{}),places:words(x.places,12)};
}
function wallpaperState(x){return x&&typeof x==='object'&&x.made===false?{running:false,made:false}:x&&typeof x==='object'&&typeof x.running==='boolean'?{...wallpaperTab(x),running:x.running,movement:['still','turns','follows'].includes(x.movement)?x.movement:'still',depth:x.depth==='pointer'?'pointer':'off',frame:x.frame===true,...(typeof x.unavailable==='string'&&x.unavailable?{unavailable:x.unavailable.slice(0,200)}:{}),...(x.steps&&STEPS.includes(x.steps.now)&&Array.isArray(x.steps.done)?{steps:{now:x.steps.now,done:STEPS.filter(s=>x.steps.done.includes(s))}}:{})}:null;}
function hostWallpaper(state){
 const run=async(operation,value)=>{const problem=await ask(operation,value);if(problem)throw Error(String(problem).slice(0,300));};
 return {...state,use:({position,target,fov,movement,depth,frame,picture})=>run('wallpaper-use',{position,target,fov,movement,depth,frame,picture}),update:()=>run('wallpaper-update'),stop:()=>run('wallpaper-stop'),step:step=>run('wallpaper-step',{step}),set:change=>run('wallpaper-set',change),make:()=>run('wallpaper-make')};
}

// Adapt the SDK's platform exit link to this local host without navigating away.
document.addEventListener('click',event=>{
 const anchor=event.target instanceof Element?event.target.closest('a[href]'):null;
 if(!anchor)return;const target=new URL(anchor.href,location.origin);
 if(target.origin===location.origin&&/^\/places\/[a-zA-Z0-9_-]+$/.test(target.pathname)){
  event.preventDefault();event.stopPropagation();void (async()=>{try{send({operation:'closed',ok:await studio?.dispose()===true});}catch{send({operation:'closed',ok:false});}})();
 }
},true);

// Studio film/media caches stay in this frame's account namespace. Project
// snapshots use the authenticated host storage above, never this browser cache.
async function isolateBrowserCache(account){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(account));
 const prefix='dpro-genvr-'+Array.from(new Uint8Array(digest)).map(n=>n.toString(16).padStart(2,'0')).join('')+':';
 const factory=window.indexedDB;
 const scoped=new Proxy(factory,{get(target,key){
  if(key==='open')return(name,version)=>version===undefined?target.open(prefix+name):target.open(prefix+name,version);
  if(key==='deleteDatabase')return name=>target.deleteDatabase(prefix+name);
  if(key==='databases')return async()=> (await target.databases()).filter(row=>row.name?.startsWith(prefix)).map(row=>({...row,name:row.name.slice(prefix.length)}));
  const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
 }});
 Object.defineProperty(window,'indexedDB',{value:scoped});
 const store=window.localStorage;
 Object.defineProperty(window,'localStorage',{value:new Proxy(store,{get(target,key){
  if(key==='getItem')return name=>target.getItem(prefix+name);
  if(key==='setItem')return(name,value)=>target.setItem(prefix+name,value);
  if(key==='removeItem')return name=>target.removeItem(prefix+name);
  const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
 }})});
}

// Compatibility for the frozen SDK until the reviewed host API version is consumed.

// Live bridge (live MCP + local voice) and, for the owner, the private library.
// The token is injected into this frame's shell by the local application server.
async function studioHost(ticket){
 const token=document.querySelector('meta[name="genvr-studio-token"]')?.content;
 if(!token||!/^[a-f0-9]{64}$/.test(token))return {};
 const call=async(route,body,raw)=>{const r=await fetch('/studio-library/'+route,{method:'POST',headers:{Authorization:'Bearer '+token,'X-Studio-Library':ticket,'Content-Type':'application/json'},body:JSON.stringify(body??{})});if(!r.ok){let m='Library request failed.';try{m=(await r.json()).error||m;}catch{}throw Error(m);}return raw?r.arrayBuffer():r.json();};
 const options={liveBridge:{url:location.origin,token}};
 if(!ticket)return options;
 // A16: for the owner the Avatar Voice tab is a picker of Girru's voice library; making and copying voices stay in Settings › Voice.
 options.voiceSettings=()=>send({operation:'open-voice-settings'});
 // One finished film for the Content Planner; the owner picks the accounts there and nothing is sent.
 options.sendFilm=(blob,name)=>send({operation:'send-film',blob,name});
 options.recordings=filmRecordings(token,ticket);
 const listeners=new Set(),changed=()=>{for(const l of listeners)try{l();}catch{}};
 options.userLibrary={scope:'dpro-owner',storage:{
  // AV19: one avatar library with Girru Settings › Avatar: Forget with Undo, 2D face cards, Settings uploads converted once.
  source:'In your Girru avatar library',
  restore:async id=>{await call('restore',{id});changed();},
  faces:async()=>(await call('faces')).faces,
  people:async()=>(await call('people')).people,
  store:()=>send({operation:'open-downloads'}),
  waiting:async()=>(await call('waiting')).waiting,
  waitingFile:avatar=>call('waiting-file',{avatar},true),
  // My character › Change opens Girru's avatar window; a picked library avatar becomes its GenVR character id
  // (a 3D file GenVR has not converted yet comes back as the avatar id; the Studio converts it once).
  choose:async({target,name,current})=>{const using=current&&!current.startsWith('builtin:')?(await call('list')).assets.find(a=>a.id===current):null;
   const picked=await ask('choose-avatar',{target,name,...(using?.avatar?{current:using.avatar}:typeof current==='string'?{current:/^user\.(?:mixamo|file)\.([a-f0-9]{64})\.character$/.test(current)?'own-'+/\.([a-f0-9]{64})\./.exec(current)[1].slice(0,10):current}:{})});if(typeof picked!=='string')return null;if(/^builtin:[a-z][a-z-]{0,39}$/.test(picked))return picked;if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(picked))return null;
   const own=id=>{const m=/^user\.(?:mixamo|file)\.([a-f0-9]{64})\.character$/.exec(id);return m?'own-'+m[1].slice(0,10):null;};
   const hit=(await call('list')).assets.find(a=>a.kind==='character'&&(a.avatar===picked||own(a.id)===picked));return hit?hit.id:picked;},
  // AV19: Save in the avatar editor writes the library item; Undo brings the previous version back.
  recipes:async()=>(await call('recipes')).recipes,
  saveRecipe:async entry=>{const r=await call('save-recipe',entry);changed();return r;},
  undoRecipe:async avatar=>{const r=await call('undo-recipe',{avatar});changed();return r;},
  list:async()=>(await call('list')).assets,
  get:async id=>{const all=(await call('list')).assets;const metadata=all.find(a=>a.id===id);if(!metadata)return null;return {metadata,data:await call('get',{id},true)};},
  put:async asset=>{const meta=btoa(unescape(encodeURIComponent(JSON.stringify(asset.metadata)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');const r=await fetch('/studio-library/put',{method:'POST',headers:{Authorization:'Bearer '+token,'X-Studio-Library':ticket,'Content-Type':'application/octet-stream','X-Library-Metadata':meta},body:asset.data});if(!r.ok){let m='Saving the library item failed.';try{m=(await r.json()).error||m;}catch{}throw Error(m);}changed();},
  remove:async id=>{await call('remove',{id});changed();},
  assignment:async(projectId,target)=>(await call('assignment',{projectId,target})).assetId,
  assign:async(projectId,target,assetId)=>{await call('assign',{projectId,target,assetId});changed();},
  subscribe:listener=>{listeners.add(listener);return()=>listeners.delete(listener);},
  close(){listeners.clear();},
 }};
 try{const {motions}=await call('motions');if(motions.length)options.motionLibrary={entries:motions.map(m=>({id:m.id,name:m.name,category:m.category,loop:m.loop,load:()=>call('motion',{id:m.id},true)}))};}catch{/* no private motion library on this computer */}
 return options;
}

/** Recordings of a film are files in the folder of its work. The folder is known a moment after the work opened, so the first calls wait for it. */
function filmRecordings(token,ticket){
 const PIECE=16*1024*1024,headers={Authorization:'Bearer '+token,'X-Studio-Library':ticket};
 const post=async(route,init)=>{for(let tries=0;;tries++){const r=await fetch('/studio-library/film-'+route,{method:'POST',...init});if(r.ok||r.status===404)return r;let e={};try{e=await r.json();}catch{}if(e.code==='not_open'&&tries<40){await new Promise(done=>setTimeout(done,250));continue;}throw Error(e.error||'The folder of this work could not be used.');}};
 const call=(route,body)=>post(route,{headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});
 return {
  async put(project,id,blob){const upload=crypto.randomUUID();
   for(let offset=0;offset<blob.size;offset+=PIECE){const meta=btoa(JSON.stringify({project,id,type:String(blob.type||'').slice(0,100),upload,offset,size:blob.size})).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    const r=await post('put',{headers:{...headers,'Content-Type':'application/octet-stream','X-Library-Metadata':meta},body:blob.slice(offset,offset+PIECE)});if(!r.ok)throw Error('The recording could not be saved.');if((await r.json()).done)return;}},
  async get(project,id){const r=await call('get',{project,id});return r.ok?r.blob():null;},
  async list(project){const r=await call('list',{project});return r.ok?(await r.json()).ids:[];},
  async remove(project,id){await call('remove',{project,id});},
 };
}

/** The choices of New game, New film and New series: the package checks them and makes the work, Girru saves it. */
async function createFromSpec(spec){
 const {createWork}=await import('/genvr/dist/studio-project.js');
 // Copies of the person's own games as worlds of a film: read here, the games stay as they are.
 const sources=await Promise.all((Array.isArray(spec?.worlds)?spec.worlds:[]).map(id=>request('read',id)));
 const project=createWork(spec,sources);
 await request('write',project);
 return project.id;
}
/** Open a saved file: a copy with its own id, checked by the package. */
async function importFile(text){
 const {importStudioProject}=await import('/genvr/dist/studio-project.js');
 const project={...importStudioProject(text),id:crypto.randomUUID()};
 await request('write',project);
 return project.id;
}
