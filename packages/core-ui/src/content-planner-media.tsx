import {useEffect,useRef,useState} from 'react';
import {UiIcon} from './ui-icons';
import {clock} from './content-planner-data';
import type {PlannerApi,Post} from './content-planner-data';
import {tr} from './i18n';

type Piece={type:string;size:number;chunks:number;data:string};
const PLAY_LIMIT=300*1024*1024;
/** Linked files come from the app in pieces; the page puts them together in memory and never writes them anywhere. */
export async function loadFile(api:PlannerApi,id:string,index=0,live:()=>boolean=()=>true):Promise<Blob>{
 const parts:Uint8Array[]=[];let total=1,type='';
 for(let i=0;i<total;i++){if(!live())throw Error('stopped');const r=await api.do<Piece>('media',{id,index,part:i});if(r.size>PLAY_LIMIT)throw Error('too_large');total=r.chunks;type=r.type;const raw=atob(r.data),bytes=new Uint8Array(raw.length);for(let k=0;k<raw.length;k++)bytes[k]=raw.charCodeAt(k);parts.push(bytes);}
 return new Blob(parts as BlobPart[],{type});
}
const dataUrl=(b:Blob)=>new Promise<string>((ok,no)=>{const r=new FileReader();r.onload=()=>ok(String(r.result));r.onerror=()=>no(Error('unreadable'));r.readAsDataURL(b);});
function shrink(source:CanvasImageSource,w:number,h:number){const k=Math.min(1,360/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(h*k));c.getContext('2d')!.drawImage(source,0,0,c.width,c.height);for(const q of [.8,.6,.4]){const d=c.toDataURL('image/jpeg',q);if(d.length<88000)return d;}throw Error('too_large');}
async function makePoster(api:PlannerApi,post:Post,live:()=>boolean):Promise<{data:string;seconds?:number}>{
 const blob=await loadFile(api,post.id,0,live);
 if(!blob.type.startsWith('video/')){const img=new Image();img.src=await dataUrl(blob);await img.decode();return {data:shrink(img,img.naturalWidth,img.naturalHeight)};}
 const url=URL.createObjectURL(blob),v=document.createElement('video');
 try{v.muted=true;v.preload='auto';v.src=url;const wait=(e:string)=>new Promise<void>((ok,no)=>{const t=setTimeout(()=>no(Error('slow')),15000);v.addEventListener(e,()=>{clearTimeout(t);ok();},{once:true});v.addEventListener('error',()=>{clearTimeout(t);no(Error('unreadable'));},{once:true});});
  await wait('loadeddata');const seek=wait('seeked');v.currentTime=Math.min(3,(v.duration||2)/3);await seek;return {data:shrink(v,v.videoWidth,v.videoHeight),...(Number.isFinite(v.duration)?{seconds:v.duration}:{})};}
 finally{v.removeAttribute('src');v.load();URL.revokeObjectURL(url);}
}
/** Small pictures: saved ones are read together, missing ones are made one at a time and kept by the app. */
export class Posters{
 #known=new Map<string,string|null>();#want=new Set<string>();#queue:Post[]=[];#busy=false;#timer:ReturnType<typeof setTimeout>|null=null;#listeners=new Set<()=>void>();#closed=false;
 constructor(private api:PlannerApi){}
 subscribe=(l:()=>void)=>{this.#listeners.add(l);return()=>{this.#listeners.delete(l);};};
 key=(p:Post)=>p.media[0]?p.media[0].path+':'+p.media[0].size:'';
 get=(p:Post)=>this.#known.get(this.key(p));
 open(){this.#closed=false;}
 close(){this.#closed=true;this.#queue=[];}
 #tell(){for(const l of this.#listeners)l();}
 #saved=new Map<string,Post>();#length=new Map<string,number>();
 seconds=(p:Post)=>p.media[0]?.seconds??this.#length.get(this.key(p))??null;
 want(p:Post){const k=this.key(p);if(!k||this.#known.has(k)||this.#want.has(k))return;this.#want.add(k);if(!p.hasPoster){if(p.media[0].tidied){this.#known.set(k,null);return;}this.#queue.push(p);void this.#make();return;}this.#saved.set(p.id,p);this.#timer??=setTimeout(()=>void this.#read(),30);}
 async #read(){this.#timer=null;const all=[...this.#saved.values()];this.#saved.clear();
  // A few at a time: together they must stay under the answer's size limit.
  for(let i=0;i<all.length&&!this.#closed;i+=24){const some=all.slice(i,i+24);try{const {posters}=await this.api.do<{posters:Record<string,string|null>}>('posters',{ids:some.map(p=>p.id)});for(const p of some)this.#known.set(this.key(p),posters[p.id]??null);}catch{for(const p of some)this.#want.delete(this.key(p));}this.#tell();}}
 async #make(){if(this.#busy)return;this.#busy=true;
  for(let p=this.#queue.shift();p&&!this.#closed;p=this.#queue.shift()){let made:string|null=null;try{const m=await makePoster(this.api,p,()=>!this.#closed);made=m.data;if(m.seconds)this.#length.set(this.key(p),m.seconds);await this.api.do('save-poster',{id:p.id,...m});}catch{/* the icon stays */}this.#known.set(this.key(p),made);this.#tell();}
  this.#busy=false;}
}
/** The film or picture of a post. `play` lets it play here; without it, it is only a picture. */
export function Film({post,posters,api,play=false,className=''}:{post:Post;posters:Posters;api:PlannerApi;play?:boolean;className?:string}){
 const [,redraw]=useState(0),[src,setSrc]=useState(''),[state,setState]=useState<'idle'|'loading'|'failed'>('idle'),box=useRef<HTMLDivElement>(null),alive=useRef(true),media=post.media[0],key=posters.key(post);
 useEffect(()=>posters.subscribe(()=>redraw(n=>n+1)),[posters]);
 useEffect(()=>{if(!media||!box.current)return;const o=new IntersectionObserver(e=>{if(e.some(x=>x.isIntersecting)){posters.want(post);o.disconnect();}},{rootMargin:'200px'});o.observe(box.current);return()=>o.disconnect();},[key]);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{setSrc('');setState('idle');},[key]);
 useEffect(()=>()=>{if(src)URL.revokeObjectURL(src);},[src]);
 if(!media)return null;
 const seconds=posters.seconds(post);
 if(media.tidied)return <div ref={box} className={`cplan-film ${className}`} data-empty title={tr('content-planner.filmCopyTidied')}><UiIcon name="archive" size={20}/></div>;
 const poster=posters.get(post),video=media.type.startsWith('video/');
 const start=async()=>{if(state==='loading')return;setState('loading');try{const b=await loadFile(api,post.id,0,()=>alive.current);if(alive.current){setSrc(URL.createObjectURL(b));setState('idle');}}catch{if(alive.current)setState('failed');}};
 return <div ref={box} className={`cplan-film ${className}`} data-empty={!poster||undefined}>
  {src?<video src={src} controls autoPlay playsInline/>:<>{poster?<img src={poster} alt="" draggable={false}/>:<UiIcon name={video?'film':'image'} size={20}/>}
  {video&&play&&<button type="button" className="cplan-play" disabled={state==='loading'} aria-label={tr('content-planner.playFilm')} title={state==='failed'?tr('content-planner.filmNotFound'):tr('content-planner.playFilm')} onClick={e=>{e.stopPropagation();void start();}}><UiIcon name={state==='loading'?'hourglass':state==='failed'?'alert':'play'} size={16}/></button>}
  {video&&seconds!==null&&<span className="cplan-length">{clock(seconds)}</span>}
  {post.media.length>1&&<span className="cplan-count">{post.media.length}</span>}</>}
 </div>;
}
