/**
 * Store pictures (STORE-LOOK-01, boards ST1–ST4): an item's cover and screenshots
 * from the Girru Store repository. The window asks by checksum only; Girru serves a
 * picture only when the reviewed index lists that checksum, keeps a checked copy in
 * the data folder (so pictures show without internet), and never trusts a download
 * that does not match the listed size and sha256.
 */
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {dataPath} from '../config/data-root.js';
import {readStoreRepo,storeBase,type RepoRead} from './store-repo.js';
import {STORE_IMAGE_MAX,type StoreImage} from './store-index.js';

type MediaFetch=(url:string,init:{signal:AbortSignal;redirect:'error'})=>Promise<{ok:boolean;headers:{get(name:string):string|null};arrayBuffer():Promise<ArrayBuffer>}>;
export type StoreMedia={type:StoreImage['type'];data:string};
const SHA=/^[a-f0-9]{64}$/;

export async function storeMedia(sha:string,options:{repo?:()=>Promise<RepoRead>;fetch?:MediaFetch;dir?:string;timeoutMs?:number}={}):Promise<StoreMedia|null>{
 if(!SHA.test(sha))return null;
 const repo=await (options.repo??readStoreRepo)().catch(():RepoRead=>({index:null,asOf:null,fresh:false}));
 const image=repo.index?.items.flatMap(x=>x.images??[]).find(x=>x.sha256===sha);
 if(!image)return null;
 const dir=options.dir??dataPath('store-media'),file=path.join(dir,sha);
 const checked=(b:Buffer)=>b.length===image.size&&createHash('sha256').update(b).digest('hex')===sha;
 const answer=(b:Buffer):StoreMedia=>({type:image.type,data:b.toString('base64')});
 try{const b=await fs.readFile(file);if(checked(b))return answer(b);}catch{/* Not kept yet: read it from the store. */}
 const get=options.fetch??(globalThis.fetch as unknown as MediaFetch);
 const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),options.timeoutMs??15_000);
 try{
  const r=await get(`${storeBase()}/${image.path}`,{signal:stop.signal,redirect:'error'});
  const length=Number(r.headers.get('content-length')??'0');
  if(!r.ok||length>STORE_IMAGE_MAX)return null;
  const b=Buffer.from(await r.arrayBuffer());
  if(b.length>STORE_IMAGE_MAX||!checked(b))return null;
  await fs.mkdir(dir,{recursive:true,mode:0o700});
  const part=`${file}.${process.pid}.${Date.now()}.part`;
  await fs.writeFile(part,b,{mode:0o600});await fs.rename(part,file);
  return answer(b);
 }catch{return null;}
 finally{clearTimeout(timer);}
}
