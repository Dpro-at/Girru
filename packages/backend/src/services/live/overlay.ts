import {drawBarrier,kitDocument,program,type KitPage} from './kit-page.js';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
type Box=[number,number,number,number];
export type Overlay={startedAt?:number;width:number;height:number;screen?:Box;camera?:Box;title:string;privacy:boolean;art:Buffer};
/** Two pictures share the hole: beside each other in a wide one, above each other in a tall one. Nothing is cut off. */
export function halves([x,y,w,h]:Box):[Box,Box]{
 const gap=8;
 if(w>=h*1.2){const half=(w-gap)/2;return [[x,y,half,h],[x+half+gap,y,half,h]]}
 const half=(h-gap)/2;return [[x,y,w,half],[x,y+half+gap,w,half]];
}
// A topmost browser source. The two existing sources below it show only through these holes.
export function transform([x,y,w,h]:Box,scale:number,whole=false){
 return {positionX:x*scale,positionY:y*scale,alignment:5,boundsType:whole?'OBS_BOUNDS_SCALE_INNER':'OBS_BOUNDS_SCALE_OUTER',boundsWidth:w*scale,boundsHeight:h*scale,cropToBounds:true};
}
export async function overlay(read:()=>Overlay,kit?:KitPage){
 let loaded=false;
 const pending=new Set<()=>void>();
 function waitForLoad(ms=10000){
  if(loaded)return Promise.resolve();
  return new Promise<void>((resolve,reject)=>{
   const finish=()=>{clearTimeout(timer);pending.delete(finish);resolve()};
   const timer=setTimeout(()=>{pending.delete(finish);reject(Error('look_not_loading'))},ms);
   pending.add(finish);
  });
 }
 const base='/'+randomUUID();
 const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' data:; frame-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options','nosniff');
  const deny=()=>{res.writeHead(404);res.end()};
  if(req.method!=='GET'||req.headers.host!=='127.0.0.1:'+req.socket.localPort||!req.url?.startsWith(base+'/'))return deny();
  const send=(type:string,data:string|Buffer)=>{res.setHeader('Content-Type',type);res.end(data)};
  const route=req.url.slice(base.length);
  if(kit){
   if(route==='/')return send('text/html',kitDocument);
   if(route==='/program.js')return send('text/javascript',program);
   if(route==='/frame.html'){
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; img-src data:; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'");
    return send('text/html',kit.html);
   }
   if(route==='/frame.js')return send('text/javascript',kit.script);
   if(route==='/init')return send('application/json',JSON.stringify({type:'init',outputOnly:true,broadcast:true,mode:kit.mode,lang:kit.lang,manifest:kit.manifest,feeds:['camera','screen'].filter(k=>!!read()[k as 'screen'|'camera']),scene:kit.scene||'Live',design:kit.design,images:{[kit.mode]:'data:image/webp;base64,'+read().art.toString('base64')}}));
  }
  if(route==='/')return send('text/html','<!doctype html><style>*{margin:0}canvas{display:block;width:100vw;height:100vh}</style><canvas></canvas><script src="draw.js"></script>');
  if(route==='/draw.js')return send('text/javascript',`
${drawBarrier}
const c=document.querySelector('canvas'),ctx=c.getContext('2d'),img=new Image();img.src='art';
let reported=false;async function draw(){
 try{
 const r=await fetch('state',{signal:AbortSignal.timeout(1300)});if(!r.ok)throw Error();
 const d=await r.json();c.width=d.width;c.height=d.height;ctx.fillStyle='#111827';ctx.fillRect(0,0,c.width,c.height);
 if(!d.privacy&&img.naturalWidth){
 ctx.drawImage(img,0,0,c.width,c.height);
 for(const box of [d.screen,d.camera])if(box){ctx.save();ctx.beginPath();ctx.roundRect(...box,18);ctx.clip();ctx.clearRect(...box);ctx.restore()}
 ctx.fillStyle='white';ctx.font='bold 30px sans-serif';ctx.fillText(d.title,80,54,c.width-160);
 }
 if(!reported&&(d.privacy||img.naturalWidth)){
  await afterLayout();
  reported=(await fetch('painted',{headers:{'X-Live-Frame':'drawn'}})).ok;
 }
 }catch{/* Retain the last complete frame while the loopback link recovers. */}
 setTimeout(draw,350)
}draw()`);
  const {art,...state}=read();
  if(route==='/state')return send('application/json',JSON.stringify(state));
  if(route==='/painted'&&req.headers['x-live-frame']==='drawn'){
   loaded=true;
   for(const finish of pending)finish();
   return send('text/plain','ready');
  }
  if(route==='/art')return send('image/webp',art);
  deny();
 });
 await new Promise<void>((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});
 return {waitForLoad,url:'http://127.0.0.1:'+(server.address() as {port:number}).port+base+'/',close(){server.close();server.closeAllConnections()}};
}
