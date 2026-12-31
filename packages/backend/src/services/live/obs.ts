import WebSocket from 'ws';
import {createHash,randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';

const digest=(s:string)=>createHash('sha256').update(s).digest('base64');
const allowed=['GetInputKindList','GetSpecialInputs','GetInputPropertiesListPropertyItems','RemoveInput','GetSourceActive','GetSourceScreenshot','GetSceneList','GetCurrentSceneTransition','StartStream','StopStream','GetVideoSettings','GetStreamStatus','GetRecordStatus','GetInputList','CreateScene','RemoveScene','CreateInput','SetInputSettings','CreateSceneItem','RemoveSceneItem','SetSceneItemIndex','SetSceneItemEnabled','SetSceneItemTransform','SetCurrentProgramScene','SetInputMute','GetInputMute','StartRecord','StopRecord'] as const;
// Internal transport only. No raw request endpoint or access to service or input settings.
export class Obs extends EventEmitter {
 private socket?:WebSocket;
 private pending=new Map<string,(result?:any)=>void>();
 private ready=false;
 connect(password:string,port=4455){
   if(!password||!Number.isInteger(port)||port<1||port>65535||this.socket)throw Error('invalid');
   const ws=this.socket=new WebSocket('ws://127.0.0.1:'+port,{followRedirects:false,maxPayload:1024*1024,perMessageDeflate:false});
   return new Promise<void>((resolve,reject)=>{
    let challenged=false;
    const fail=(reason:string)=>{clearTimeout(timer);reject(Error(reason));ws.terminate()};
    const timer=setTimeout(()=>fail('timeout'),5000);
    ws.on('error',()=>fail('offline'));
    ws.once('close',code=>{
     clearTimeout(timer);reject(Error(code===4009?'authentication':'offline'));
     this.ready=false;this.socket=undefined;
     for(const finish of this.pending.values())finish();
     this.emit('lost');
    });
    ws.on('message',raw=>{
     try{
      const {op,d}=JSON.parse(raw.toString());
      if(op===0&&!challenged){
       const a=d.authentication;
       if(!a?.challenge||!a?.salt)return fail('password-required');
       challenged=true;
       const authentication=digest(digest(password+a.salt)+a.challenge);
       password='';
       ws.send(JSON.stringify({op:1,d:{rpcVersion:1,authentication,eventSubscriptions:4|8|64|128}}));
      }else if(op===2&&challenged&&!this.ready){
       clearTimeout(timer);this.ready=true;resolve();
      }else if(this.ready&&op===7)this.pending.get(d.requestId)?.(d);
      else if(this.ready&&op===5&&['StreamStateChanged','RecordStateChanged','CurrentProgramSceneChanged','InputMuteStateChanged'].includes(d.eventType))this.emit('status',d.eventType,d.eventData);
     }catch{fail('protocol')}
    });
   });
 }
 call(requestType:typeof allowed[number],requestData:Record<string,unknown>={}):Promise<any>{
  const ws=this.socket;
  if(!this.ready||!ws||!allowed.includes(requestType))return Promise.reject(Error('unavailable'));
  const requestId=randomUUID();
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>this.pending.get(requestId)?.(),5000);
   this.pending.set(requestId,d=>{
    clearTimeout(timer);this.pending.delete(requestId);
    if(d?.requestType===requestType&&d.requestStatus?.result)resolve(d.responseData??{});
    else reject(Error('obs-request-failed'));
   });
   ws.send(JSON.stringify({op:6,d:{requestType,requestId,requestData}}));
  });
 }
 close(){this.socket?.close()}
}
