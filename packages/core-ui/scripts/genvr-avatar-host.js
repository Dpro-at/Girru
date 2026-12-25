// Chat avatar frame: one live avatar (SDK mountAvatarLive) that speaks the agent's replies
// with a saved voice from the local voice service. Same origin as Girru; the parent page
// sends text and display choices, never paths or credentials; the Store set window may hand
// over the bytes of one 3D file it already read from the Store (AVATAR-SETS-01), shown here only.
const channel=location.hash.slice(1);
const send=value=>parent.postMessage({type:'dpro-avatar',channel,...value},location.origin);
const token=document.querySelector('meta[name="genvr-studio-token"]')?.content;
let live=null,speaking=Promise.resolve();
// AV17: GenVR's own bodies the parent may ask for (never a file or a path).
const BODIES=['robot','classic','simple','starter','human','anime-boy','warrior'];
// The pinned SDK keeps its recipe parser in a shared chunk; a newer SDK may export it from studio.js.
async function recipeFor(sdk,body){
 if(!BODIES.includes(body))return undefined;
 // readCharacterRecipe fills every other field with GenVR's defaults and always gives a whole recipe.
 const read=sdk.readCharacterRecipe??(await import('/genvr/dist/chunk-ESOPSR2M.js').catch(()=>({}))).readCharacterRecipe;
 try{return typeof read==='function'?read({body}):undefined;}catch{return undefined;}
}
// The pinned SDK keeps the character stage in this chunk (Avatar Live imports it the same way).
const STAGE_CHUNK='character-GDVRLYQL.js';
const framingOf=value=>['full','bust','face'].includes(value)?value:'full';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function voice(body){
 if(!token||!/^[a-f0-9]{64}$/.test(token))throw Error('The local voice service is not available.');
 const response=await fetch('/studio-bridge/voice',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
 let data={};try{data=await response.json();}catch{/* error below */}
 if(!response.ok)throw Error(typeof data.error==='string'?data.error:'The voice service refused the request.');
 return data.result;
}
async function speak(text,voiceId,language){
 const started=await voice({action:'speak',text,voiceId,language,target:'self',preview:false});
 let job=started;
 for(let i=0;i<300&&job?.status==='running';i++){await sleep(1000);job=await voice({action:'job',jobId:started.id});}
 if(job?.status!=='done')throw Error(job?.error||'Speech could not be generated.');
 const audio=await voice({action:'audio',audioId:job.result.audioId});
 send({operation:'state',state:'speaking'});
 await live.speak({data:audio.data,target:'self',duration:job.result.duration,text});
}
window.addEventListener('message',event=>{
 if(event.source!==parent||event.origin!==location.origin||event.data?.type!=='dpro-avatar'||event.data.channel!==channel)return;
 const data=event.data;
 // AVATAR-SETS-01: preview one Store 3D file before it is got. GenVR converts it as an import does and
 // plays its own moves on it (the moves it will use in worlds); nothing is saved.
 if(data.operation==='file'&&!live&&data.data instanceof ArrayBuffer&&data.data.byteLength>=24&&data.data.byteLength<=20*1024*1024){
  void import('/genvr/dist/studio.js').then(async sdk=>{
   if(typeof sdk.mountAvatarFilePreview!=='function'){send({operation:'unavailable',reason:'old'});return;}
   const box=document.getElementById('avatar');
   document.body.style.background=/^#[0-9a-f]{6}$/i.test(data.color??'')?data.color:'#101827';
   const preview=await sdk.mountAvatarFilePreview(box,{data:data.data,name:typeof data.name==='string'?data.name.slice(0,100):undefined,framing:framingOf(data.framing)});
   const clips=[...preview.clips].filter(c=>typeof c==='string').slice(0,200);
   live={file:preview,setRecipe(){},setHost(){},execute(){},speak:async()=>{}};
   if(clips.includes('Idle'))preview.play('Idle');
   send({operation:'mounted',clips});
  }).catch(error=>send({operation:'failed',error:String(error?.message||error).slice(0,300)}));
  return;
 }
 if(live?.file&&data.operation==='play'&&typeof data.clip==='string'){live.file.play(data.clip);return;}
 if(data.operation==='frame'&&live&&(live.file||live.frame)){(live.file??live).frame?.(framingOf(data.framing));return;}
 if(live?.file&&data.operation==='turn'&&Number.isFinite(data.degrees)){live.file.turnView(Math.max(-180,Math.min(180,data.degrees)));return;}
 if(live?.file&&data.operation==='zoom'&&Number.isFinite(data.factor)){live.file.zoomView(Math.max(.5,Math.min(2,data.factor)));return;}
 if(data.operation==='start'&&!live&&data.bare===true){
  // AV17 picture mode (Settings inspector, face card): no speech, no Settings window, no notices.
  // Avatar Live keeps its right side for notices and draws the body at 28 % of the width, which
  // looked crooked in a square; GenVR's own character stage draws it centred instead.
  void import('/genvr/dist/studio.js').then(async sdk=>{
   const recipe=await recipeFor(sdk,data.body);
   // The public export first: a chunk name changes with every GenVR build.
   const createCharacterStage=typeof sdk.createCharacterStage==='function'?sdk.createCharacterStage:(await import('/genvr/dist/'+STAGE_CHUNK)).createCharacterStage;
   const box=document.getElementById('avatar');
   document.body.style.background=/^#[0-9a-f]{6}$/i.test(data.color??'')?data.color:'#101827';
   const stage=await createCharacterStage({container:box,recipe:recipe??(await recipeFor(sdk,'robot')),viewCube:false,forceWebGL:true});
   let framing=framingOf(data.framing);
   const frame=()=>{stage.lookFrom('front');stage.frameAvatar(framing,0.5);};
   stage.setGrid(false);frame();
   let shape='';stage.onChange(info=>{const next=`${info.body}:${info.ready}:${info.height}`;if(next!==shape){shape=next;frame();}});
   live={frame:next=>{framing=next;frame();},setRecipe:next=>{stage.setRecipe(next);frame();},setHost(){},execute(){},speak:async()=>{}};
   send({operation:'mounted'});
  }).catch(error=>send({operation:'unavailable',error:String(error?.message||error).slice(0,300)}));
  return;
 }
 if(data.operation==='start'&&!live){
  const agent={name:typeof data.agentName==='string'?data.agentName.slice(0,80):'Agent'};
  let voiceId=typeof data.voiceId==='string'?data.voiceId:'';
  void import('/genvr/dist/studio.js').then(async sdk=>{
   const recipe=await recipeFor(sdk,data.body);
   // The package draws its own Avatar Live Settings window; this frame only passes voices in and choices out.
   const host={voices:[],voiceId,onVoice:id=>{voiceId=id;live.setHost({host:{voiceId:id}});send({operation:'voice',voiceId:id});},onPrefs:prefs=>send({operation:'prefs',prefs:{speak:prefs.speak===true,size:['s','m','l'].includes(prefs.size)?prefs.size:'m'}}),onSettings:open=>send({operation:'settings',open:open===true})};
   live=sdk.mountAvatarLive(document.getElementById('avatar'),{projectId:'dpro-chat',agent,...(data.bare===true?{}:{host}),...(recipe?{recipe}:{}),display:{open:true,layout:['compact','desktop','large','watch'].includes(data.layout)?data.layout:'compact',framing:['full','bust','face'].includes(data.framing)?data.framing:'bust',background:'color',color:/^#[0-9a-f]{6}$/i.test(data.color??'')?data.color:'#101827'}});
   send({operation:'mounted'});
   if(data.bare!==true)void voice({action:'voices'}).then(result=>{const voices=(result.voices??[]).map(v=>({id:v.id,name:v.name,language:v.language??null}));live.setHost({host:{voices}});send({operation:'voices',voices});}).catch(error=>send({operation:'voices',error:String(error.message||error)}));
  }).catch(()=>send({operation:'unavailable'}));
  return;
 }
 if(live&&data.operation==='agent'&&typeof data.agentName==='string'){live.setHost({agent:{name:data.agentName.slice(0,80)},host:{voiceId:typeof data.voiceId==='string'?data.voiceId:''}});return;}
 if(!live)return;
 if(data.operation==='body'){void import('/genvr/dist/studio.js').then(sdk=>recipeFor(sdk,data.body)).then(recipe=>{if(recipe)live.setRecipe(recipe);});return;}
 if(data.operation==='speak'&&typeof data.text==='string'&&typeof data.voiceId==='string'){
  const text=data.text.slice(0,1200),language=typeof data.language==='string'&&/^[a-z]{2,3}$/.test(data.language)?data.language:'ar';
  speaking=speaking.then(()=>{send({operation:'state',state:'preparing'});return speak(text,data.voiceId,language);}).then(()=>send({operation:'state',state:'ready'}),error=>send({operation:'state',state:'ready',error:String(error.message||error)}));
  return;
 }
 if(data.operation==='mood'&&['neutral','smile','thinking','surprised','sad'].includes(data.expression)){live.execute({kind:'expression',target:'self',expression:data.expression,duration:data.duration??4000});return;}
 if(data.operation==='display'&&data.patch&&typeof data.patch==='object'){const patch={};if(['compact','desktop','large','watch'].includes(data.patch.layout))patch.layout=data.patch.layout;if(['full','bust','face'].includes(data.patch.framing))patch.framing=data.patch.framing;if(Object.keys(patch).length)live.execute({kind:'display',...patch});}
});
send({operation:'ready'});
