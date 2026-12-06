/**
 * Store pictures (STORE-LOOK-01, boards ST1–ST4): an item's cover and screenshots
 * from the Girru Store repository. The window asks by checksum only; Girru serves a
 * picture only when the reviewed index lists that checksum, never trusts a download
 * that does not match the listed size and sha256, and keeps checked pictures in
 * memory only (nothing from the network is written to disk; no request value
 * becomes a path).
 */
import {createHash} from 'node:crypto';
import {readStoreRepo,storeBase,type RepoRead} from './store-repo.js';
import {STORE_IMAGE_MAX,type StoreImage} from './store-index.js';

type MediaFetch=(url:string,init:{signal:AbortSignal;redirect:'error'})=>Promise<{ok:boolean;headers:{get(name:string):string|null};arrayBuffer():Promise<ArrayBuffer>}>;
export type StoreMedia={type:StoreImage['type'];data:string};
const SHA=/^[a-f0-9]{64}$/;
/** Checked pictures, newest last; bounded by count and bytes. */
const kept=new Map<string,StoreMedia>();
const KEEP_COUNT=48,KEEP_BYTES=24*1024*1024;
let keptBytes=0;
function keep(sha:string,media:StoreMedia){
 if(kept.has(sha))return;
 kept.set(sha,media);keptBytes+=media.data.length;
 for(const [k,v] of kept){if(kept.size<=KEEP_COUNT&&keptBytes<=KEEP_BYTES)break;kept.delete(k);keptBytes-=v.data.length;}
}
/** For tests: forget every kept picture. */
export function forgetStoreMedia(){kept.clear();keptBytes=0;}

export async function storeMedia(sha:string,options:{repo?:()=>Promise<RepoRead>;fetch?:MediaFetch;timeoutMs?:number}={}):Promise<StoreMedia|null>{
 if(!SHA.test(sha))return null;
 const repo=await (options.repo??readStoreRepo)().catch(():RepoRead=>({index:null,asOf:null,fresh:false}));
 // The picture comes from the reviewed index: its own checksum, path, size and type, never the request's.
 // A Setup's agent portraits are reviewed index pictures too.
 const image=repo.index?.items.flatMap(x=>[...(x.images??[]),...(x.setup?.team.flatMap(m=>m.portrait?[m.portrait]:[])??[])]).find(x=>x.sha256===sha);
 if(!image)return null;
 const hit=kept.get(image.sha256);
 if(hit){kept.delete(image.sha256);kept.set(image.sha256,hit);return hit;}
 const get=options.fetch??(globalThis.fetch as unknown as MediaFetch);
 const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),options.timeoutMs??15_000);
 try{
  const r=await get(`${storeBase()}/${image.path}`,{signal:stop.signal,redirect:'error'});
  const length=Number(r.headers.get('content-length')??'0');
  if(!r.ok||length>STORE_IMAGE_MAX)return null;
  const b=Buffer.from(await r.arrayBuffer());
  if(b.length>STORE_IMAGE_MAX||b.length!==image.size||createHash('sha256').update(b).digest('hex')!==image.sha256)return null;
  const media:StoreMedia={type:image.type,data:b.toString('base64')};
  keep(image.sha256,media);
  return media;
 }catch{return null;}
 finally{clearTimeout(timer);}
}
