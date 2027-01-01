import {inflateSync} from 'node:zlib';
import type {Obs} from './obs.js';

type Peer=Pick<Obs,'call'>;
const width=32,height=18;
const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));

// OBS encodes its scaled texture as 8-bit RGB or RGBA PNG. Inspect only a
// bounded thumbnail of the newly created artwork input, never a scene or feed.
function hasArt(data:unknown){
 const prefix='data:image/png;base64,';
 if(typeof data!=='string'||!data.startsWith(prefix)||data.length>32768)return false;
 const png=Buffer.from(data.slice(prefix.length),'base64');
 if(png.length<33||png.toString('hex',0,8)!=='89504e470d0a1a0a'||png.toString('ascii',12,16)!=='IHDR'||
    png.readUInt32BE(16)!==width||png.readUInt32BE(20)!==height||png[24]!==8||png[28]!==0)return false;
 const channels=png[25]===6?4:png[25]===2?3:0;
 if(!channels)return false;
 const chunks:Buffer[]=[];
 for(let pos=8;pos+12<=png.length;){
  const n=png.readUInt32BE(pos);
  if(pos+n+12>png.length)return false;
  if(png.toString('ascii',pos+4,pos+8)==='IDAT')chunks.push(png.subarray(pos+8,pos+8+n));
  pos+=n+12;
 }
 const stride=width*channels+1;
 const bytes=inflateSync(Buffer.concat(chunks),{maxOutputLength:height*stride});
 if(bytes.length!==height*stride)return false;
 let painted=0;
 for(let row=0;row<bytes.length;row+=stride){
  const filter=bytes[row];
  if(filter>4)return false;
  for(let i=row+1;i<row+stride;i++){
   const a=i>row+channels?bytes[i-channels]:0;
   const b=row?bytes[i-stride]:0;
   const c=row&&i>row+channels?bytes[i-stride-channels]:0;
   const pa=Math.abs(b-c),pb=Math.abs(a-c),pc=Math.abs(a+b-2*c);
   const paeth=pa<=pb&&pa<=pc?a:pb<=pc?b:c;
   bytes[i]+=filter===4?paeth:filter===3?(a+b)>>>1:filter===2?b:filter===1?a:0;
  }
  for(let i=row+1;i<row+stride;i+=channels){
   if((channels===3||bytes[i+3]>16)&&Math.max(bytes[i],bytes[i+1],bytes[i+2])>4)painted++;
  }
 }
 return painted>=8;
}

// Keep the extra item alive until the fade finishes. Create disabled so the
// default origin can never expose it at the top left of the current program.
export async function warmBrowser(peer:Peer,sceneUuid:string,sourceUuid:string,canvasWidth:number,switchProgram:()=>Promise<void>){
 const {sceneItemId}=await peer.call('CreateSceneItem',{sceneUuid,sourceUuid,sceneItemEnabled:false});
 if(!Number.isInteger(sceneItemId))throw Error('missing item');
 const item={sceneUuid,sceneItemId};
 try{
  await peer.call('SetSceneItemTransform',{...item,sceneItemTransform:{alignment:5,positionX:canvasWidth+128,positionY:0}});
  await peer.call('SetSceneItemEnabled',{...item,sceneItemEnabled:true});
  const until=Date.now()+3000;
  let consecutive=0;
  do{
   await delay(50);
   const {videoShowing}=await peer.call('GetSourceActive',{sourceUuid});
   if(!videoShowing){consecutive=0;continue}
   // An input may be marked showing one render tick before OBS has a texture.
   const sample=await peer.call('GetSourceScreenshot',{sourceUuid,imageFormat:'png',imageWidth:width,imageHeight:height}).catch((error:Error)=>{
    if(error.message!=='obs-request-failed')throw error;
    return {};
   });
   consecutive=hasArt(sample.imageData)?consecutive+1:0;
   if(consecutive===2){await switchProgram();return}
  }while(Date.now()<until);
  throw Error('look_not_loading');
 }finally{
  await peer.call('RemoveSceneItem',item);
 }
}
