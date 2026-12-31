/**
 * LIVE-GIRRU-01: the Mac's screens, read from macOS. OBS itself must never be asked for them: its display
 * list starts with an entry without a value, and obs-websocket 5 ends the whole OBS program on it.
 */
import {execFile} from 'node:child_process';
export type Display={name:string;uuid:string};
const script=`ObjC.import('AppKit');ObjC.import('CoreGraphics');ObjC.import('ColorSync');
ObjC.bindFunction('CGDisplayCreateUUIDFromDisplayID',['id',['unsigned int']]);ObjC.bindFunction('CFUUIDCreateString',['id',['void *','id']]);
const out=[],all=$.NSScreen.screens;
for(let i=0;i<all.count;i++){const s=all.objectAtIndex(i),id=s.deviceDescription.objectForKey('NSScreenNumber').unsignedIntValue;
out.push({name:s.localizedName.js,uuid:$.CFUUIDCreateString(null,$.CGDisplayCreateUUIDFromDisplayID(id)).js})}
JSON.stringify(out)`;
/** Two screens of the same model get a number, so both can be told apart. */
export function named(list:Display[]):Display[]{
 const good=list.filter(d=>typeof d?.name==='string'&&/^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/i.test(d?.uuid)).slice(0,16);
 return good.map((d,i)=>{
  const same=good.filter(o=>o.name===d.name);
  return {uuid:d.uuid,name:(d.name.trim().slice(0,100)||'Screen')+(same.length>1?` (${same.indexOf(d)+1})`:'')};
 });
}
export function displays():Promise<Display[]>{
 if(process.platform!=='darwin')return Promise.resolve([]);
 return new Promise(resolve=>execFile('/usr/bin/osascript',['-l','JavaScript','-e',script],{timeout:4000,maxBuffer:65536},(error,out)=>{
  try{resolve(error?[]:named(JSON.parse(out)))}catch{resolve([])}
 }));
}
