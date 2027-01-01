import {deflateSync} from 'node:zlib';
import {randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';
// Small RGBA samples model the browser texture before and after the first frame.
function sample(drawn){
 const chunk=(type,data)=>{
  const size=Buffer.alloc(4);size.writeUInt32BE(data.length);
  const bytes=Buffer.concat([Buffer.from(type),data]);
  let value=-1;
  for(const byte of bytes){
   value^=byte;
   for(let i=0;i<8;i++)value=(value>>>1)^((value&1)?0xedb88320:0);
  }
  const check=Buffer.alloc(4);check.writeUInt32BE((~value)>>>0);
  return Buffer.concat([size,bytes,check]);
 };
 const head=Buffer.from('00000020000000120806000000','hex');
 const pixels=Buffer.alloc(129*18);
 for(let y=0;y<18;y++)for(let x=0;x<32;x++)pixels.writeUInt32BE(drawn?0x405070ff:0x000000ff,129*y+1+4*x);
 return 'data:image/png;base64,'+Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
// Test-only peer. Never opens a socket to a native process.
export class PretendPeer extends EventEmitter{
 scenes=[];inputs=['window_capture','av_capture_input','coreaudio_input_capture'].map((inputKind,i)=>({inputKind,inputName:['Test window','Test camera','Test microphone'][i],inputUuid:randomUUID()}));
 browsers=new Map();extras=new Map();draws=new Map();requireWarm=false;neverDraw=false;
 requests=[];index=0;live=false;/** true: the platform answers */width=1920;height=1080;
 async connect(){}
 close(){this.emit('lost')}
 async call(method,d={}){
  this.requests.push(method);
  if(method==='GetInputList')return {inputs:this.inputs};
  if(method==='GetVideoSettings')return {baseWidth:this.width,baseHeight:this.height};
  if(method==='GetSceneList')return {scenes:this.scenes,currentProgramSceneUuid:this.current};
  if(method==='CreateScene'){const s={sceneUuid:randomUUID(),sceneName:d.sceneName};this.scenes.push(s);return s}
  if(method==='CreateSceneItem'){
   const sceneItemId=++this.index;
   if(d.sceneUuid===this.current){
    if(d.sceneItemEnabled!==false||![...this.browsers.values()].includes(d.sourceUuid))throw Error('unsafe warmup');
    this.extras.set(sceneItemId,{...d});
   }
   return {sceneItemId};
  }
  const extra=this.extras.get(d.sceneItemId);
  if(extra&&method==='SetSceneItemTransform')extra.transform=d.sceneItemTransform;
  if(extra&&method==='SetSceneItemEnabled'){
   if(!(extra.transform?.positionX>this.width))throw Error('on canvas');
   extra.sceneItemEnabled=d.sceneItemEnabled;
  }
  if(extra&&method==='RemoveSceneItem')this.extras.delete(d.sceneItemId);
  const showing=[...this.extras.values()].some(e=>e.sceneUuid===this.current&&e.sceneItemEnabled&&e.sourceUuid===d.sourceUuid);
  if(method==='GetSourceActive')return {videoShowing:showing};
  if(method==='GetSourceScreenshot'){
   if(!showing)throw Error('not showing');
   const count=(this.draws.get(d.sourceUuid)||0)+1;
   this.draws.set(d.sourceUuid,count);
   return {imageData:sample(count>1&&!this.neverDraw)};
  }
  if(method==='SetCurrentProgramScene'&&this.requireWarm&&this.browsers.has(this.current)){
   const input=this.browsers.get(d.sceneUuid);
   if(![...this.extras.values()].some(e=>e.sceneUuid===this.current&&e.sceneItemEnabled&&e.sourceUuid===input)||(this.draws.get(input)||0)<3)throw Error('cold browser at fade');
  }
  if(method==='RemoveScene')this.scenes=this.scenes.filter(e=>e.sceneUuid!==d.sceneUuid);
  if(method==='GetCurrentSceneTransition')return {transitionDuration:1};
  if(method==='SetCurrentProgramScene')this.current=d.sceneUuid;
  if(method==='SetCurrentProgramScene')this.emit('status','CurrentProgramSceneChanged',d);
  if(method==='SetInputMute')this.emit('status','InputMuteStateChanged',d);
  if(method==='GetStreamStatus')return {outputActive:false};
  // OBS says it is starting before it reaches the platform; quiet: it never says so.
  if(method==='StartStream'&&!this.quiet)this.emit('status','StreamStateChanged',{outputActive:false,outputState:'OBS_WEBSOCKET_OUTPUT_STARTING'});
  if(method==='StartStream'&&this.live)this.emit('status','StreamStateChanged',{outputActive:true});
  if(method==='StartRecord'||method==='StopRecord')this.emit('status','RecordStateChanged',{outputActive:method==='StartRecord'});
  if(method==='CreateInput'||method==='SetInputSettings'){
   if(this.load)await this.load(d.inputSettings.url);
   const inputUuid=randomUUID();this.browsers.set(d.sceneUuid,inputUuid);return {inputUuid};
  }
  return {};
 }
}

// An off-air Chromium target is hidden even in headless mode. A background
// Playwright tab alone stays visible and would miss a suspended frame clock.
export async function hiddenBrowser(browser,url){
 const c=await browser.newBrowserCDPSession();
 const {targetId}=await c.send('Target.createTarget',{url:'about:blank',hidden:true,background:true});
 const {sessionId}=await c.send('Target.attachToTarget',{targetId,flatten:false});
 let serial=0;
 const pending=new Map();
 c.on('Target.receivedMessageFromTarget',event=>{
  if(event.sessionId!==sessionId)return;
  const msg=JSON.parse(event.message);
  pending.get(msg.id)?.(msg);
  pending.delete(msg.id);
 });
 async function send(method,params={}){
  const id=++serial;
  const response=new Promise(resolve=>pending.set(id,resolve));
  await c.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify({id,method,params})});
  const result=await response;
  if(result.error)throw Error(result.error.message);
  return result.result;
 }
 const evaluate=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true})).result.value;
 await send('Page.navigate',{url});
 return {evaluate,close:async()=>{await c.send('Target.closeTarget',{targetId});await c.detach()}};
}
