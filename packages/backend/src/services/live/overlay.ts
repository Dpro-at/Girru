import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
type Box=[number,number,number,number];
export type Overlay={width:number;height:number;screen?:Box;camera?:Box;title:string;privacy:boolean;art:Buffer};
// A topmost browser source. The two existing sources below it show only through these holes.
export function transform([x,y,w,h]:Box,scale:number){
 return {positionX:x*scale,positionY:y*scale,alignment:5,boundsType:'OBS_BOUNDS_SCALE_OUTER',boundsWidth:w*scale,boundsHeight:h*scale,cropToBounds:true};
}
export async function overlay(read:()=>Overlay){
 const base='/'+randomUUID();
 const server=createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options','nosniff');
  const deny=()=>{res.writeHead(404);res.end()};
  if(req.method!=='GET'||req.headers.host!=='127.0.0.1:'+req.socket.localPort||!req.url?.startsWith(base+'/'))return deny();
  const send=(type:string,data:string|Buffer)=>{res.setHeader('Content-Type',type);res.end(data)};
  const route=req.url.slice(base.length);
  if(route==='/')return send('text/html','<!doctype html><style>*{margin:0}canvas{display:block;width:100vw;height:100vh}</style><canvas></canvas><script src="draw.js"></script>');
  if(route==='/draw.js')return send('text/javascript',`
const c=document.querySelector('canvas'),ctx=c.getContext('2d'),img=new Image();img.src='art';
async function draw(){
 try{
 const r=await fetch('state',{signal:AbortSignal.timeout(1300)});if(!r.ok)throw Error();
 const d=await r.json();c.width=d.width;c.height=d.height;ctx.fillStyle='#111827';ctx.fillRect(0,0,c.width,c.height);
 if(!d.privacy&&img.naturalWidth){
 ctx.drawImage(img,0,0,c.width,c.height);
 for(const box of [d.screen,d.camera])if(box){ctx.save();ctx.beginPath();ctx.roundRect(...box,18);ctx.clip();ctx.clearRect(...box);ctx.restore()}
 ctx.fillStyle='white';ctx.font='bold 30px sans-serif';ctx.fillText(d.title,80,54,c.width-160);
 }
 }catch{ctx.fillStyle='#111827';ctx.fillRect(0,0,c.width,c.height)}
 setTimeout(draw,350)
}draw()`);
  const {art,...state}=read();
  if(route==='/state')return send('application/json',JSON.stringify(state));
  if(route==='/art')return send('image/webp',art);
  deny();
 });
 await new Promise<void>((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});
 return {url:'http://127.0.0.1:'+(server.address() as {port:number}).port+base+'/',close(){server.close();server.closeAllConnections()}};
}
