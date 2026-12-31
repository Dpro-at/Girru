import {randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';
// Test-only peer. Never opens a socket to a native process.
export class PretendPeer extends EventEmitter{
 scenes=[];inputs=['window_capture','av_capture_input','coreaudio_input_capture'].map((inputKind,i)=>({inputKind,inputName:['Test window','Test camera','Test microphone'][i],inputUuid:randomUUID()}));
 requests=[];index=0;width=1920;height=1080;
 async connect(){}
 close(){this.emit('lost')}
 async call(method,d={}){
  this.requests.push(method);
  if(method==='GetInputList')return {inputs:this.inputs};
  if(method==='GetVideoSettings')return {baseWidth:this.width,baseHeight:this.height};
  if(method==='GetSceneList')return {scenes:this.scenes,currentProgramSceneUuid:this.current};
  if(method==='CreateScene'){const s={sceneUuid:randomUUID(),sceneName:d.sceneName};this.scenes.push(s);return s}
  if(method==='CreateSceneItem')return {sceneItemId:++this.index};
  if(method==='RemoveScene')this.scenes=this.scenes.filter(e=>e.sceneUuid!==d.sceneUuid);
  if(method==='GetCurrentSceneTransition')return {transitionDuration:1};
  if(method==='SetCurrentProgramScene')this.current=d.sceneUuid;
  if(method==='SetCurrentProgramScene')this.emit('status','CurrentProgramSceneChanged',d);
  if(method==='SetInputMute')this.emit('status','InputMuteStateChanged',d);
  if(method==='StartRecord'||method==='StopRecord')this.emit('status','RecordStateChanged',{outputActive:method==='StartRecord'});
  if(method==='CreateInput'||method==='SetInputSettings'){
   if(this.load)await this.load(d.inputSettings.url);
   return {inputUuid:randomUUID()};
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
