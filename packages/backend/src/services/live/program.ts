import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {genvrRuntime} from '../../config/genvr-runtime.js';
import {overlay,type Overlay} from './overlay.js';
import {looks} from './looks.js';
import {record} from './validation.js';
import type {z} from 'zod';

export type Work=z.infer<typeof record>;
export const scenes=['Starting','Live','Guest','Break','Ending','Privacy'] as const;
export type Scene=typeof scenes[number];
export type Sources={camera?:string;/** The one shown first. */screen?:string;screens?:string[];shown?:string[];mic?:string;/** Computer sound, only when Girru had to make a source for it. */sound?:string};
export type Page=Awaited<ReturnType<typeof overlay>>&{view:Overlay};
export function kitFiles(){
 const runtime=genvrRuntime();
 if(!runtime)throw Error('runtime_missing');
 return (file:string)=>{
  const path='dist/studio-assets/live/'+file;
  const digest=runtime.manifest.files[path];
  if(!digest)throw Error('runtime_missing');
  const bytes=readFileSync(join(runtime.packageDir,path));
  if(createHash('sha256').update(bytes).digest('hex')!==digest)throw Error('runtime_invalid');
  return bytes;
 };
}
export async function makePages(work:Work,sources:Sources,read=kitFiles()){
 const {kit,design}=work;
 if(!looks.includes(kit))throw Error('invalid_look');
 const manifest=JSON.parse(read(kit+'/manifest.json').toString());
 if(manifest.id!==kit)throw Error('invalid_look');
 const mode=design.mode,wide=mode==='wide',width=wide?1920:1080,height=wide?1080:1920;
 const art=read(kit+'/'+mode+'.webp'),html=read('frame.html').toString(),script=read('frame.js').toString();
 if(!script.includes('format65.broadcast')||!script.includes("notify('painted'"))throw Error('runtime_missing');
 const pages=new Map<string,Page>();
 try{
  for(const scene of scenes){
   const layout=scene==='Live'?manifest.layouts[mode]:scene==='Guest'?manifest.layouts.guest?.[mode]:null;
   const view:Overlay={width,height,art,title:work.name,privacy:scene==='Privacy'};
   if(layout&&sources.camera&&!design.hideCamera&&layout.camera)view.camera=layout.camera;
   if(layout&&sources.screen&&(layout.screen||layout.game||layout.field))view.screen=layout.screen||layout.game||layout.field;
   const page=await overlay(()=>view,{manifest,html,script,mode,lang:design.lang,scene,design});
   pages.set(scene,{...page,view});
  }
  return pages;
 }catch(error){for(const p of pages.values())p.close();throw error}
}
