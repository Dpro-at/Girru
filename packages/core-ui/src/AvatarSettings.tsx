// AVATAR-01 (boards AV8–AV9, AV12 approved by the owner 2026-12-06): Settings › Avatar. Every agent
// shows its face. Select one: its avatar shows large with one main action, Change…, which opens our
// avatar gallery (from the Girru Store); picking one makes it the agent's avatar at once, with Undo.
// Your own file (a 2D picture, a folder of 2D layers or a 3D model) and the versions are in ⋯.
// AV15 (AVATAR-MAKE-01): “Make your own…” opens our normal chat with the Avatar designer skill and Codex chosen.
// The voice has its own page (Settings › Voice).
// AV17 (AVATAR-ONE-01): one library for 2D and 3D. The gallery has a 2D | 3D switch, a Filter menu and groups; Upload…
// puts a picture, layer folder or GLB/VRM model in the library (Yours) and the agent uses it; GenVR draws 3D.
import {useCallback,useEffect,useRef,useState} from 'react';
import type {DragEvent} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import {Avatar,ContextMenu,IconButton,Notice,useMenu} from './desktop-ui';
import type {MenuItem} from './desktop-ui';
import {AvatarFace,avatarChanged,boxStyle} from './AvatarFace';
import type {AvatarView,Box} from './AvatarFace';
import {GENVR_BODY_PICTURES} from './genvr-bodies';
import {AvatarStage} from './AvatarStage';
import {GenVRAvatar} from './GenVRAvatar';
import {AvatarSetCard,AvatarSetSheet,useAvatarSets} from './AvatarSetSheet';
import {avatarPath,GENVR_BODIES,AVATAR_EXPRESSIONS,AVATAR_LAYERS,AVATAR_LAYER_BYTES,AVATAR_LAYER_SET_BYTES,AVATAR_MODEL_BYTES,AVATAR_PICTURE_BYTES} from './agent-avatar-contract.js';
import { tr, trn, dateLocale } from './i18n';
import {MotionSetCard,MotionSetSheet,inCollection,motionCollections} from './avatar-motion/MotionSetSheet';
import type {MotionSpec} from './avatar-motion/catalog';
import {voiceOnly} from './avatar-motion/catalog';

type Kind='picture'|'layers'|'model';
export type AvatarInfo={source:string;name:string;type:string;gender:string;framing:string;style:string;expressions:{id:string;label:string;talk:boolean}[];views?:Partial<Record<'head'|'half'|'full',{x:number;y:number;w:number;h:number}>>;/** AVATAR-2D-MOTION-01 */motion?:MotionSpec;collection?:{id:string;name:string}};
export type AvatarVersion={id:string;kind:Kind;label:string;createdAt:string|null;bytes:number;format:string;parts?:string[];missing?:string[];body?:string;info?:AvatarInfo};
export type LibraryAvatar={id:string;name:string;summary:string;type:string;gender:string;framing:string;style:string;expressions:{id:string;label:string;talk:boolean}[];usable:boolean;store?:boolean;/** AV17: uploaded by the owner (Yours). */own?:boolean;/** AV17: a GenVR body GenVR draws. */body?:string;format?:string;/** AV19: a 3D model with a skeleton moves in worlds. */moves?:boolean;/** AV19: made in GenVR. */from?:'genvr';/** AVATAR-SETS-01: installed from this avatar set. */fromSet?:{id:string;name:string};/** AVATAR-2D-MOTION-01: played by the 2D motion engine; one choice of a collection card. */motion?:MotionSpec;collection?:{id:string;name:string}};
/** A layer kit that talks with frames of its own talking video (AVATAR-TALK-RUNTIME-01). */
export const talksFromTake=(v:{kind:string;parts?:string[]}|null|undefined)=>!!v&&v.kind==='layers'&&['talk_rest','talk_mouths','talk'].every(p=>v.parts?.includes(p));
export const TAKE_LINE='Talks with frames from its video';
type Status={current:AvatarVersion|null;view?:AvatarView;versions:AvatarVersion[];forgotten:{id:string;label:string}[]};
type Agent={id:string;name:string};
type Toast={id:number;text:string;undo:boolean;then?:()=>void;show?:true;/** AV20: Try again (a random pick). */again?:()=>void}|null;

/** Files a person may drop or choose for an avatar. */
export const AVATAR_FILE_ACCEPT='.png,.jpg,.jpeg,.webp,.glb,.vrm,image/png,image/jpeg,image/webp';
const PICTURE_ACCEPT='.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp',MODEL_ACCEPT='.glb,.vrm';
export const MB=(n:number)=>`${Math.round(n/1024/1024*10)/10} MB`;
export const encode=async(blob:Blob)=>{const bytes=new Uint8Array(await blob.arrayBuffer());let data='';for(let i=0;i<bytes.length;i+=0x8000)data+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(data);};
/** Plain words for the kind of an avatar. */
export function avatarKindWords(v:Pick<AvatarVersion,'kind'|'format'>){return v.kind==='model'?(v.format==='GenVR'?tr('avatar.n3dGenvrBody'):tr('avatar.kind3dModel',{format:v.format||'GLB'})):v.kind==='layers'?tr('avatar.n2dLayers'):tr('avatar.kind2dPicture');}
/** "Pixel 3D · GenVR body" or "3D model · GLB" (AV17). */
const model3dWords=(v:AvatarVersion)=>v.body&&v.info?`${(STYLE_WORDS[v.info.style]??v.info.style).replace(/ 3D$/,'')} 3D · GenVR body`:avatarKindWords(v);
const partWords=(p:string)=>p.replace(/_/g,' ');
/** What a dropped or chosen file is, by its name; the backend checks the bytes again. */
export function fileKind(name:string):'picture'|'model'|null{return /\.(png|jpe?g|webp)$/i.test(name)?'picture':/\.(glb|vrm)$/i.test(name)?'model':null;}
const ERRORS:Record<string,string>={get no_model(){return tr('avatar.errNoModel');},get too_many_avatars(){return tr('avatar.errTooManyAvatars');},get store_unavailable(){return tr('avatar.errStoreUnavailable');},get not_a_picture(){return tr('avatar.errNotAPicture');},get not_a_model(){return tr('avatar.errNotAModel');},get too_large(){return tr('avatar.errTooLarge');},get layer_not_transparent(){return tr('avatar.errLayerNotTransparent');},get no_known_layers(){return tr('avatar.errNoKnownLayers');},get duplicate_part(){return tr('avatar.errDuplicatePart');},get too_many_layers(){return tr('avatar.layerSetUpToPictures',{max:String(AVATAR_LAYERS)});},get too_many_versions(){return tr('avatar.errTooManyVersions');},get not_usable_yet(){return tr('avatar.errNotUsableYet');},get no_avatar(){return tr('avatar.errNoAvatar');},get nothing_to_pick(){return tr('avatar.errNothingToPick');}};
const when=(iso:string|null)=>{if(!iso)return '';const d=new Date(iso);if(Number.isNaN(d.getTime()))return '';const today=new Date();return d.toDateString()===today.toDateString()?d.toLocaleTimeString(dateLocale(),{hour:'2-digit',minute:'2-digit'}):d.toLocaleDateString(dateLocale(),{day:'numeric',month:'short'});};

/** The face of an agent: its avatar picture when it has one, else its letter. */
function Face({client,agent,version,size}:{client:SessionClient;agent:Agent;version:AvatarVersion|null;size:number}){
 const src=usePicture(client,agent.id,version),[noBody,setNoBody]=useState(false);
 // An older GenVR may not have this body's picture yet: the cube stands in instead of a broken image.
 const body=version?.kind==='model'&&version.body&&!noBody?GENVR_BODY_PICTURES[version.body]:undefined;
 // AV19b: a 3D model from the library shows its card picture (GenVR's portrait) once GenVR made one.
 const kit=version?.kind==='layers'&&size<120;
 const cover=useLibraryCover(client,(version?.kind==='model'&&!version.body)||kit?version?.info?.source:undefined);
 // A small round face shows only the head; a big one the whole picture.
 if(version?.kind==='model'&&!body&&cover?.head&&size<120)return <span className="av-face av-face-head" style={{inlineSize:size,blockSize:size}} title={tr('avatar.n3dModel')}><img src={cover.src} alt="" draggable={false} style={boxStyle(cover.head)}/></span>;
 if(version?.kind==='model'&&!body&&cover)return <img className="av-face av-face-body" src={cover.src} alt="" style={{inlineSize:size,blockSize:size}} title={tr('avatar.n3dModel')}/>;
 if(body&&size<120)return <span className="av-face av-face-head" style={{inlineSize:size,blockSize:size}} title={tr('avatar.n3dGenvrBody')}><img src={body.src} alt="" draggable={false} onError={()=>setNoBody(true)} style={boxStyle(body.head)}/></span>;
 if(version?.kind==='model')return body?<img className="av-face" src={body.src} alt="" onError={()=>setNoBody(true)} style={{inlineSize:size,blockSize:size}} title={tr('avatar.n3dGenvrBody')}/>:<span className="av-face av-face-3d" style={{inlineSize:size,blockSize:size}} title={tr('avatar.n3dModel')}><UiIcon name="cube" size={Math.round(size*0.5)}/></span>;
 // A layer kit from the library: its card picture is the head; its own picture is one layer of the whole body.
 if(kit&&cover)return <img className="av-face" src={cover.src} alt="" style={{inlineSize:size,blockSize:size}}/>;
 const head=kit?version?.info?.views?.head:undefined;
 if(src&&head)return <span className="av-face av-face-head" style={{inlineSize:size,blockSize:size}}><img src={src} alt="" draggable={false} style={boxStyle(head)}/></span>;
 return src?<img className="av-face" src={src} alt="" style={{inlineSize:size,blockSize:size}}/>:<Avatar agentId={agent.id} name={agent.name} size={size}/>;
}
const cache=new Map<string,string>();
type LibraryCover={src:string;head?:Box};
const libraryCovers=new Map<string,LibraryCover>();
/** The card picture of a library avatar (AV19b: the 3D model's portrait) and where its head is, null while there is none. */
function useLibraryCover(client:SessionClient,id:string|undefined){
 const [cover,setCover]=useState<LibraryCover|null>(id?libraryCovers.get(id)??null:null);
 useEffect(()=>{let alive=true;if(!id){setCover(null);return;}const hit=libraryCovers.get(id);if(hit){setCover(hit);return;}setCover(null);
  void client.request({method:'GET',path:`/api/avatar-library/${encodeURIComponent(id)}/cover`} as never).then(r=>{const b=r.body as {type?:string;data?:string;box?:Box};if(alive&&r.status===200&&b?.data&&b.type&&/^image\/(png|webp|jpeg)$/.test(b.type)){const read={src:`data:${b.type};base64,${b.data}`,...(b.box?{head:b.box}:{})};if(libraryCovers.size>200)libraryCovers.clear();libraryCovers.set(id,read);setCover(read);}},()=>{});
  return()=>{alive=false;};},[client,id]);
 return cover;
}
function usePicture(client:SessionClient,agentId:string,version:AvatarVersion|null){
 const key=version&&version.kind!=='model'?`${agentId}/${version.id}`:'';
 const [src,setSrc]=useState(key?cache.get(key)??'':'');
 useEffect(()=>{let alive=true;if(!key||!version){setSrc('');return;}const hit=cache.get(key);if(hit){setSrc(hit);return;}
  void client.request({method:'GET',path:avatarPath(agentId,'/picture',{version:version.id})} as never).then(r=>{const b=r.body as {type?:string;data?:string};if(alive&&r.status===200&&b?.data&&b.type){const url=`data:${b.type};base64,${b.data}`;if(cache.size>200)cache.clear();cache.set(key,url);setSrc(url);}}).catch(()=>{});
  return()=>{alive=false;};},[client,key]);
 return src;
}

/** Plain words for an avatar's kind, body and style (AV12 filters and rows). */
export const GENDER_WORDS:Record<string,string>={get girl(){return tr('avatar.genderGirl');},get boy(){return tr('avatar.genderBoy');},none:''};
export const FRAMING_WORDS:Record<string,string>={get 'full-body'(){return tr('avatar.framingFullBody');},get 'half-body'(){return tr('avatar.framingHalfBody');},get head(){return tr('avatar.framingHead');}};
export const STYLE_WORDS:Record<string,string>={get 'painted-3d'(){return tr('avatar.stylePainted3d');},get 'anime'(){return tr('avatar.styleAnime');},get 'flat-2d'(){return tr('avatar.styleFlat2d');},get 'realistic'(){return tr('avatar.styleRealistic');},get 'pixel'(){return tr('avatar.stylePixel');}};
const expressionCount=(n:number)=>tr('avatar.expressionCount',{count:n});
/** "girl · half body · 6 expressions" */
export function avatarLine(x:{gender:string;framing:string;expressions:unknown[]}){return [GENDER_WORDS[x.gender],FRAMING_WORDS[x.framing],x.expressions.length?expressionCount(x.expressions.length):''].filter(Boolean).join(' · ');}

/** Settings › Avatar (AV12). */
export function AvatarPage({client,onOpenChat,onOpenGenvr}:{client:SessionClient;/** AV15: open a chat in Chat (Make your own…). */onOpenChat?:(conversationId:string)=>void;/** AV17: Edit in GenVR… opens GenVR. */onOpenGenvr?:()=>void}){
 const [agents,setAgents]=useState<Agent[]|null>(null),[status,setStatus]=useState<Record<string,Status>>({}),[selected,setSelected]=useState('');
 const [busy,setBusy]=useState(''),[trying,setTrying]=useState(false),[failure,setFailure]=useState(''),[toast,setToast]=useState<Toast>(null),[drag,setDrag]=useState(false),[picked,setPicked]=useState('');
 // AV20: Pick at random — where to pick from (remembered while the app is open), the popover, and where the last pick came from.
 const [choice,setChoice]=useState<RandomChoice>(readChoice),[randomOpen,setRandomOpen]=useState(false),[pickedFrom,setPickedFrom]=useState<Record<string,string>>({});
 const [galleryAt3d,setGalleryAt3d]=useState(false),[gallery,setGallery]=useState(false),[uploading,setUploading]=useState(false),[versions,setVersions]=useState(false),[stage,setStage]=useState(false);
 const alive=useRef(true),file=useRef<HTMLInputElement>(null),picture=useRef<HTMLInputElement>(null),model=useRef<HTMLInputElement>(null),folder=useRef<HTMLInputElement>(null),list=useRef<HTMLDivElement>(null);
 const menu=useMenu();
 const say=(text:string,undo?:()=>void)=>setToast({id:Date.now(),text,undo:!!undo,then:undo});
 const call=useCallback(async(agentId:string,body?:unknown)=>{
  const r=await client.request((body?{method:'POST',path:avatarPath(agentId),body}:{method:'GET',path:avatarPath(agentId)}) as never);
  const b=(r.body??{}) as Record<string,unknown>;
  if(r.status!==200&&r.status!==201)throw Error(ERRORS[String(b.code)]??(typeof b.message==='string'?b.message:'The avatar could not be changed. Try again.'));
  const s=(('versions' in b)?b:b.status) as Status;if(alive.current)setStatus(m=>({...m,[agentId]:s}));if(body)avatarChanged(agentId);return b;
 },[client]);
 useEffect(()=>{alive.current=true;void (async()=>{try{const r=await client.request({method:'GET',path:'/api/agents'} as never);if(r.status!==200)throw Error();const rows=((r.body as {agents?:{id:string;name?:string;subAgentOf?:string|null}[]}).agents??[]).filter(a=>!a.subAgentOf&&a.id!=='small-local-agent').map(a=>({id:a.id,name:a.name||tr('avatar.agentFallback')}));if(!alive.current)return;setAgents(rows);setSelected(s=>s&&rows.some(a=>a.id===s)?s:rows[0]?.id??'');await Promise.all(rows.map(a=>call(a.id).catch(()=>null)));}catch{if(alive.current){setAgents([]);setFailure(tr('avatar.theAgentsCouldNotBeRead'));}}})();return()=>{alive.current=false;};},[client,call]);

 // AV19: after the update GenVR's characters were copied into the library once; say so once, with Show.
 useEffect(()=>{let on=true;void client.request({method:'GET',path:'/api/avatar-library'} as never).then(r=>{const n=(r.body as {notice?:{count?:number}}|null)?.notice?.count;if(on&&r.status===200&&n)setToast({id:Date.now(),text:tr('avatar.genvrCharactersCopied',{count:n}),undo:false,show:true});}).catch(()=>{});return()=>{on=false;};},[client]);
 const agent=agents?.find(a=>a.id===selected)??null,st=agent?status[agent.id]:undefined;
 async function act(text:string,work:()=>Promise<void>){if(busy)return;setBusy(text);setFailure('');try{await work();}catch(e){if(alive.current)setFailure(e instanceof Error?e.message:tr('avatar.theAvatarCouldNotBeChanged'));}finally{if(alive.current)setBusy('');}}
 const undoTo=(a:Agent,previous:string|null)=>()=>void act('Undoing…',async()=>{await call(a.id,previous?{action:'use',version:previous}:{action:'remove'});});
 // AV17: an upload goes into the library (Yours, on its side) and the agent uses it at once, with Undo.
 async function upload(a:Agent,body:Record<string,unknown>,_name:string){
  setUploading(false);
  const put=await client.request({method:'POST',path:'/api/avatar-library',body:{action:'import',...body}} as never);
  const pb=(put.body??{}) as Record<string,unknown>;
  if(put.status!==201)throw Error(ERRORS[String(pb.code)]??(typeof pb.message==='string'?pb.message:tr('avatar.theFileCouldNotBeAdded')));
  const x=pb.avatar as LibraryAvatar;
  const r=await call(a.id,{action:'use_library',avatar:x.id});const v=r.version as AvatarVersion|undefined;
  const missing=v?.missing?.length?' '+tr('avatar.itCanBlinkAndTalkOnce',{parts:v.missing.map(partWords).join(', ')}):'';
  say(tr('avatar.uploadedToYours',{file:x.name,side:x.type==='3d'?'3D':'2D',name:a.name})+(x.type==='3d'&&x.moves!==undefined?' '+(x.moves?tr('avatar.itMovesInWorlds'):tr('avatar.itStandsStill')):'')+missing,undoTo(a,(r.previous as string|null)??null));
 }
 function chooseFiles(a:Agent,files:File[]){
  if(!files.length)return;
  if(files.length>1)return void chooseLayers(a,files);
  const f=files[0],kind=fileKind(f.name);
  if(!kind){setFailure(tr('avatar.chooseAPngJpegOrWebp'));return;}
  const max=kind==='model'?AVATAR_MODEL_BYTES:AVATAR_PICTURE_BYTES;
  if(f.size>max){setFailure(kind==='model'?tr('avatar.modelCanBeUpTo',{size:MB(max)}):tr('avatar.pictureCanBeUpTo',{size:MB(max)}));return;}
  void act(tr('avatar.adding'),async()=>{await upload(a,{kind,name:f.name.slice(0,200),data:await encode(f)},f.name);});
 }
 function chooseLayers(a:Agent,files:File[]){
  const pics=files.filter(f=>(/\.(png|webp)$/i.test(f.name)||f.name==='talk.json')&&!f.name.startsWith('.'));
  if(!pics.length){setFailure(tr('avatar.thisFolderHasNoPngOr'));return;}
  if(pics.length>AVATAR_LAYERS){setFailure(tr('avatar.layerSetUpToPictures',{max:String(AVATAR_LAYERS)}));return;}
  if(pics.some(f=>f.size>AVATAR_LAYER_BYTES)){setFailure(tr('avatar.eachLayerCanBeUpTo',{size:MB(AVATAR_LAYER_BYTES)}));return;}
  if(pics.reduce((n,f)=>n+f.size,0)>AVATAR_LAYER_SET_BYTES){setFailure(tr('avatar.layerSetCanBeUpTo',{size:MB(AVATAR_LAYER_SET_BYTES)}));return;}
  const dir=((pics[0] as File&{webkitRelativePath?:string}).webkitRelativePath||'').split('/')[0]||tr('avatar.layerSet');
  void act(tr('avatar.adding'),async()=>{await upload(a,{kind:'layers',label:dir.slice(0,80),layers:await Promise.all(pics.map(async f=>({name:f.name.slice(0,200),data:await encode(f)})))},dir);});
 }
 const pickFromGallery=(a:Agent,x:LibraryAvatar)=>act(x.store?tr('avatar.downloadingName',{name:x.name}):tr('avatar.gettingName',{name:x.name}),async()=>{const r=await call(a.id,{action:'use_library',avatar:x.id});setGallery(false);say(tr('avatar.nowUsesName',{name:a.name,avatar:x.name}),undoTo(a,(r.previous as string|null)??null));});
 // AV20: from the gallery's usable avatars; one click uses the last place; Try again replaces the try; Undo goes back to before the first try.
 const tryPick=async(a:Agent,body:Record<string,unknown>)=>{const r=await client.request({method:'POST',path:avatarPath(a.id),body:{action:'use_random',...body}} as never);const b=(r.body??{}) as Record<string,unknown>;
  if(r.status===201){if(alive.current)setStatus(m=>({...m,[a.id]:b.status as Status}));avatarChanged(a.id);return b as {avatar?:{id:string;name:string};version?:AvatarVersion;previous?:string|null};}
  if(b.code==='nothing_to_pick')return null;throw Error(ERRORS[String(b.code)]??(typeof b.message==='string'?b.message:tr('avatar.theAvatarCouldNotBeChanged')));};
 const randomPick=(a:Agent,c:RandomChoice=choice,again?:{first:string|null;last:string})=>void act(tr('avatar.picking'),async()=>{
  const replace=again?{replace:again.last}:{};
  let r=await tryPick(a,{...choiceBody(c),...replace}),fell=false;
  // The chosen group or set has nothing usable now: pick from everything on that side, and say so.
  if(!r&&(c.group||c.set)){r=await tryPick(a,{side:c.side,...replace});fell=!!r;}
  if(!r?.avatar||!r.version){setSelected(a.id);setRandomOpen(true);return;}
  const first=again?again.first:(r.previous??null),last=r.version.id,name=r.avatar.name;
  setPickedFrom(m=>({...m,[a.id]:fell?tr('avatar.everything'):placeWords(c)}));setRandomOpen(false);
  setToast({id:Date.now(),text:fell?tr('avatar.nowUsesFallback',{name:a.name,avatar:name,place:placeWords(c)}):tr('avatar.nowUsesName',{name:a.name,avatar:name}),undo:true,
   then:()=>{setPickedFrom(m=>{const n={...m};delete n[a.id];return n;});undoTo(a,first)();},again:()=>randomPick(a,fell?{side:c.side}:c,{first,last})});});
 const chooseAndPick=(a:Agent,c:RandomChoice)=>{setChoice(c);saveChoice(c);randomPick(a,c);};
 const withoutAvatar=()=>(agents??[]).filter(x=>status[x.id]&&!status[x.id].current);
 // AV20 D5: every agent with no avatar gets one, different ones where the pool allows; one notice, one Undo for all.
 const pickForAll=()=>void act(tr('avatar.picking'),async()=>{const none=withoutAvatar();if(!none.length){say(tr('avatar.everyoneHasOne'));return;}
  const used:string[]=[],given:Agent[]=[];
  for(const x of none){const r=await tryPick(x,{...choiceBody(choice),exclude:used.slice(-100)});if(!r?.avatar)break;used.push(r.avatar.id);given.push(x);}
  if(!given.length){setRandomOpen(true);return;}
  say(tr('avatar.gaveAll',{count:given.length}),()=>void act(tr('avatar.undoing'),async()=>{for(const x of given)await call(x.id,{action:'remove'});}));});
 useEffect(()=>{if(!agent)return;const key=(e:KeyboardEvent)=>{if(e.shiftKey&&(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='r'){e.preventDefault();randomPick(agent);}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);});
 const VIEW_WORDS:Record<AvatarView,string>={head:tr('avatar.viewHead'),half:tr('avatar.viewHalf'),full:tr('avatar.viewFull')};
 const showAs=(a:Agent,v:AvatarView,before:AvatarView)=>void act(tr('avatar.changing'),async()=>{await call(a.id,{action:'view',view:v});say(v==='head'?tr('avatar.showsTheHead',{name:a.name}):v==='half'?tr('avatar.showsHalfTheBody',{name:a.name}):tr('avatar.showsTheWholeBody',{name:a.name}),()=>void act(tr('avatar.undoing'),async()=>{await call(a.id,{action:'view',view:before});}));});
 const use=(a:Agent,v:AvatarVersion)=>void act(tr('avatar.changing'),async()=>{const r=await call(a.id,{action:'use',version:v.id});say(tr('avatar.usesVersionAgain',{name:a.name,label:v.label}),undoTo(a,(r.previous as string|null)??null));});
 const remove=(a:Agent)=>void act(tr('avatar.removing'),async()=>{const r=await call(a.id,{action:'remove'});say(tr('avatar.showsItsLetterAgain',{name:a.name}),undoTo(a,(r.previous as string|null)??null));});
 const forget=(a:Agent,v:AvatarVersion)=>void act(tr('avatar.forgetting'),async()=>{const r=await call(a.id,{action:'forget',version:v.id});const was=r.wasInUse===true;
  say(tr('avatar.versionForgotten',{label:v.label}),()=>void act(tr('avatar.undoing'),async()=>{await call(a.id,{action:'bring_back',version:v.id});if(was)await call(a.id,{action:'use',version:v.id});}));setPicked('');});
 // AV15: a new normal chat "Avatar for <agent>" with the Avatar designer skill and Codex; the result is used at once, with Undo there.
 const makeOwn=(a:Agent)=>void act(tr('avatar.openingTheChat'),async()=>{const r=await client.request({method:'POST',path:avatarPath(a.id),body:{action:'design'}} as never);const id=(r.body as {conversation?:{id?:string}}|null)?.conversation?.id;
  if(r.status!==201||!id)throw Error(tr('avatar.theChatCouldNotBeOpened'));setGallery(false);onOpenChat?.(id);});
 const agentItems=(a:Agent):MenuItem[]=>[{label:tr('avatar.change'),icon:'person',run:()=>{setSelected(a.id);setGallery(true);}},...(onOpenChat?[{label:tr('avatar.makeYourOwn'),icon:'sparkle' as const,run:()=>{setSelected(a.id);makeOwn(a);}}]:[]),{label:tr('avatar.pickAtRandom'),icon:'dice',shortcut:'⇧⌘R',run:()=>{setSelected(a.id);randomPick(a);}},{label:tr('avatar.pickFrom'),icon:'filter',run:()=>{setSelected(a.id);setRandomOpen(true);}},{label:tr('avatar.pickForAll'),icon:'dice',disabled:!withoutAvatar().length,run:pickForAll},'sep',{label:tr('avatar.upload'),icon:'upload',run:()=>{setSelected(a.id);setUploading(true);}},{label:tr('avatar.versions'),icon:'history',disabled:!status[a.id]?.versions.length,run:()=>{setSelected(a.id);setVersions(true);}},'sep',{label:tr('avatar.removeTheAvatar'),icon:'close',disabled:!status[a.id]?.current,run:()=>remove(a)}];
 const versionItems=(a:Agent,v:AvatarVersion):MenuItem[]=>[{label:tr('avatar.useThisVersion'),icon:'check',disabled:st?.current?.id===v.id,run:()=>use(a,v)},'sep',{label:tr('avatar.forget'),icon:'trash',danger:true,run:()=>forget(a,v)}];
 function listKeys(e:React.KeyboardEvent){if(!agents?.length||!['ArrowDown','ArrowUp'].includes(e.key))return;e.preventDefault();const i=agents.findIndex(a=>a.id===selected),n=agents[Math.max(0,Math.min(agents.length-1,i+(e.key==='ArrowDown'?1:-1)))];setSelected(n.id);setPicked('');setVersions(false);list.current?.querySelector<HTMLButtonElement>(`[data-id="${CSS.escape(n.id)}"]`)?.focus();}
 const onDrop=(e:DragEvent)=>{e.preventDefault();setDrag(false);if(agent)chooseFiles(agent,[...e.dataTransfer.files]);};
 const sub=(a:Agent)=>{const s=status[a.id];if(!s)return tr('avatar.checking');const c=s.current;if(!c)return tr('avatar.noAvatarYet');if(c.kind==='model')return `${c.info?.name??c.label} · ${model3dWords(c)}`;if(c.info)return `${c.info.name} · ${avatarLine(c.info)}`;
  const n=c.kind==='layers'?(c.parts??[]).filter(p=>AVATAR_EXPRESSIONS.includes(p)).length:0;return c.kind==='layers'?`${tr('avatar.n2dLayers')} · ${expressionCount(n)}`:avatarKindWords(c);};
 const pickedV=st?.versions.find(v=>v.id===picked)??null;
 const cur=st?.current??null;

 return <div className="voice-settings vs av av12" aria-label={tr('avatar.avatar')}>
  <div className="vs-split av-split">
   <main className="vs-main av-main"><h3 className="av-title">{tr('avatar.agents')}</h3>
    <div className="vs-list av-list" ref={list} role="listbox" aria-label={tr('avatar.agentsAndTheirAvatars')} onKeyDown={listKeys}>
     {agents===null?<p className="vs-muted vs-pad">{tr('avatar.readingYourAgents')}</p>:agents.length===0?<p className="vs-muted vs-pad">{tr('avatar.noAgentsYet')}</p>:agents.map(a=><div key={a.id} className="av-agent-row" data-selected={selected===a.id||undefined}><button type="button" role="option" data-id={a.id} className="vs-voice av-agent" aria-selected={selected===a.id} tabIndex={selected===a.id?0:-1} onClick={()=>{setSelected(a.id);setPicked('');setTrying(false);setVersions(false);setRandomOpen(false);}} onDoubleClick={()=>{setSelected(a.id);setGallery(true);}} onContextMenu={e=>{setSelected(a.id);menu.at(e,agentItems(a));}}>
      <Face client={client} agent={a} version={status[a.id]?.current??null} size={36}/><span className="vs-voice-text"><span dir="auto">{a.name}</span><small>{sub(a)}</small></span></button>
      {selected===a.id&&<button type="button" className="av-change" onClick={()=>setGallery(true)}>{tr('avatar.change2')}</button>}</div>)}
    </div>
   </main>
   <aside className="vs-inspector av-inspector" aria-label={tr('avatar.selectedAgentSAvatar')} data-drag={drag||undefined} onDragOver={e=>{if(agent){e.preventDefault();setDrag(true);}}} onDragLeave={()=>setDrag(false)} onDrop={onDrop}>{agent?<>
    <div className="vs-insp-head"><span className="vs-who"><b dir="auto">{agent.name}</b></span><span className="vs-push"><IconButton icon="more" label={tr('avatar.more')} onClick={e=>menu.at(e,agentItems(agent))}/></span></div>
    <button type="button" className="av-big" aria-label={tr('avatar.sFaceAndExpressions', { name: String(agent.name) })} title={tr('avatar.clickToSeeItsFace')} onClick={()=>setStage(true)}>
     {cur?.kind==='model'&&cur.body?<GenVRAvatar body={cur.body} view={st?.view} name={agent.name} size={240} className="av-big-face"/>:cur?.kind==='model'?<GenVRAvatar key={`${agent.id}/${cur.id}`} file={{client,agentId:agent.id}} play={['Idle']} view={st?.view} name={agent.name} size={240} className="av-big-face"/>:cur?<AvatarFace client={client} agentId={agent.id} name={agent.name} size={240} talking={trying?'preview':'quiet'} className="avatar-stage av-big-face"/>:<Face client={client} agent={agent} version={cur} size={120}/>}</button>
    <span className="av-line">{cur?.kind==='model'?<>{trn('avatar.genvrDrawsIt', { model3dWords: model3dWords(cur), br: <br/> })}</>:cur?<>{cur.info?avatarLine(cur.info):sub(agent)}{cur.info&&<><br/>{cur.info.motion?<>{tr('avatar.motionAnimates')}{voiceOnly(cur.info.motion)?` · ${tr('avatar.motionSetVoiceOnly')}`:''}</>:<>{STYLE_WORDS[cur.info.style]??''}{cur.kind==='layers'&&!talksFromTake(cur)?tr('avatar.blinksAndTalks'):''}</>}</>}{talksFromTake(cur)&&<><br/>{tr('avatar.takeLine')}</>}</>:tr('avatar.noAvatarYetPick')}{cur&&pickedFrom[agent.id]&&<><br/>{tr('avatar.pickedFrom',{place:pickedFrom[agent.id]})}</>}</span>
    {cur?.missing?.length?<p className="vs-warn"><UiIcon name="alert" size={15}/><span>{tr('avatar.itCanBlinkAndTalk')} {cur.missing.map(partWords).join(', ')}.</span></p>:null}
    <span className="av-actions"><button type="button" className="primary" disabled={!!busy} onClick={()=>setGallery(true)}>{busy||(cur?tr('avatar.change'):tr('avatar.choose'))}</button>
     {!cur&&<span className="av-random-buttons"><button type="button" title={tr('avatar.pickAtRandomTip')} disabled={!!busy} onClick={()=>randomPick(agent)}><UiIcon name="dice" size={14}/>{tr('avatar.pickAtRandom')}</button><button type="button" className="av-split-more" aria-label={tr('avatar.pickFromTip')} title={tr('avatar.pickFromTip')} aria-haspopup="dialog" aria-expanded={randomOpen} disabled={!!busy} onClick={()=>setRandomOpen(v=>!v)}><UiIcon name="chevron-down" size={13}/></button></span>}
     {cur?.kind==='layers'&&<button type="button" aria-pressed={trying} onClick={()=>setTrying(v=>!v)}>{trying?tr('avatar.stop'):tr('avatar.tryTalking')}</button>}</span>
    {randomOpen&&<div className="av-random-anchor"><RandomPicker client={client} choice={choice} onPick={c=>chooseAndPick(agent,c)} onUpload={()=>{setRandomOpen(false);setUploading(true);}} onClose={()=>setRandomOpen(false)}/></div>}
    {(cur?.kind==='layers'||cur?.kind==='model')&&(()=>{const now=st?.view??(cur.kind==='model'?'full':'half'),views:AvatarView[]=cur.kind==='model'||cur.info?.framing==='full-body'||cur.info?.views?.full||now==='full'?['head','half','full']:['head','half'];
     return <span className="av-show"><span className="vs-label">{tr('avatar.show')}</span><span className="segmented" role="radiogroup" aria-label={tr('avatar.howMuchOfTheAvatar')}>{views.map(v=><button key={v} type="button" role="radio" aria-checked={now===v} disabled={!!busy} title={v==='full'?tr('avatar.theWholeBody'):v==='half'?tr('avatar.halfTheBody'):tr('avatar.theFace')} onClick={()=>now!==v&&showAs(agent,v,now)}>{VIEW_WORDS[v]}</button>)}</span></span>;})()}
    {drag&&<p className="av-drop-hint"><UiIcon name="upload" size={16}/>{tr('avatar.dropToUseThisFile')}</p>}
    {versions&&st&&st.versions.length>0&&<><span className="vs-label av-vtitle"><UiIcon name="history" size={13}/>{tr('avatar.versions2')}<span className="vs-push"><IconButton icon="close" label={tr('avatar.hideVersions')} onClick={()=>setVersions(false)}/></span></span>
     <div className="av-versions" role="listbox" aria-label={tr('avatar.versions2')}>{st.versions.map(v=><button type="button" role="option" key={v.id} className="av-version" aria-selected={picked===v.id} onClick={()=>setPicked(v.id)} onDoubleClick={()=>st.current?.id!==v.id&&use(agent,v)} onContextMenu={e=>{setPicked(v.id);menu.at(e,versionItems(agent,v));}}>
      <Face client={client} agent={agent} version={v} size={30}/><span className="vs-voice-text"><span dir="auto">{v.label}</span><small>{avatarKindWords(v)} · {when(v.createdAt)}</small></span>{st.current?.id===v.id&&<span className="vs-pill">{tr('avatar.inUse')}</span>}</button>)}</div>
     {pickedV&&st.current?.id!==pickedV.id&&<span className="av-version-actions"><button type="button" className="primary" disabled={!!busy} onClick={()=>use(agent,pickedV)}><UiIcon name="history" size={14}/>{tr('avatar.useThisVersion')}</button><IconButton icon="trash" label={tr('avatar.forgetThisVersion')} danger onClick={()=>forget(agent,pickedV)}/></span>}</>}
   </>:<p className="vs-muted">{tr('avatar.chooseAnAgentToGive')}</p>}</aside>
  </div>
  <input ref={file} type="file" hidden aria-label={tr('avatar.chooseAnAvatarFile')} accept={AVATAR_FILE_ACCEPT} onChange={e=>{const fs=[...(e.target.files??[])];e.target.value='';setFailure('');if(agent)chooseFiles(agent,fs);}}/>
  <input ref={picture} type="file" hidden aria-label={tr('avatar.chooseAPicture')} accept={PICTURE_ACCEPT} onChange={e=>{const fs=[...(e.target.files??[])];e.target.value='';setFailure('');if(agent)chooseFiles(agent,fs);}}/>
  <input ref={model} type="file" hidden aria-label={tr('avatar.chooseA3dModel')} accept={MODEL_ACCEPT} onChange={e=>{const fs=[...(e.target.files??[])];e.target.value='';setFailure('');if(agent)chooseFiles(agent,fs);}}/>
  <input ref={folder} type="file" hidden aria-label={tr('avatar.chooseALayerFolder')} multiple {...{webkitdirectory:''} as Record<string,string>} onChange={e=>{const fs=[...(e.target.files??[])];e.target.value='';setFailure('');if(agent)chooseLayers(agent,fs);}}/>
  {failure&&<p className="vs-failure" role="alert">{failure}</p>}
  {gallery&&agent&&<AvatarGallery client={client} agentName={agent.name} agentId={agent.id} onSetDone={r=>{setGallery(false);setGalleryAt3d(false);void call(agent.id).then(()=>avatarChanged(agent.id),()=>{});say(r.text,r.usedBy?undoTo(agent,r.usedBy.previous):undefined);}} current={cur?.info?.source??null} busy={busy} initialSide={galleryAt3d||cur?.kind==='model'?'3d':'2d'} onPick={x=>pickFromGallery(agent,x)} onNotice={say} onOwnFile={()=>{setGallery(false);setUploading(true);}} onMakeOwn={onOpenChat?()=>makeOwn(agent):undefined} onEditInGenVR={onOpenGenvr?()=>{setGallery(false);onOpenGenvr();}:undefined} onClose={()=>{setGallery(false);setGalleryAt3d(false);}}/>}
  {uploading&&agent&&<UploadSheet onFiles={fs=>{setFailure('');chooseFiles(agent,fs);}} onPicture={()=>picture.current?.click()} onFolder={()=>folder.current?.click()} onModel={()=>model.current?.click()} onMakeOwn={onOpenChat?()=>{setUploading(false);makeOwn(agent);}:undefined} onClose={()=>setUploading(false)}/>}
  {stage&&agent&&<AvatarStage client={client} agentId={agent.id} name={agent.name} onClose={()=>setStage(false)}/>}
  <ContextMenu menu={menu.menu} onClose={menu.close}/>
  <Notice toast={toast} onUndo={()=>{const t=toast?.then;setToast(null);t?.();}} onAgain={()=>{const t=toast?.again;setToast(null);t?.();}} onShow={()=>{setToast(null);setGalleryAt3d(true);setGallery(true);}} onDone={id=>setToast(t=>t?.id===id?null:t)}/>
 </div>;
}

const covers=new Map<string,string>();
/** GenVR's own body pictures, served with GenVR (AV17); bodies without one (or an older GenVR without the picture) show the cube. */
export function Cover({client,item}:{client:SessionClient;item:LibraryAvatar}){
 const id=item.id,builtIn=!!item.body,[src,setSrc]=useState(builtIn?GENVR_BODY_PICTURES[item.body!]?.src??'':covers.get(id)??''),[broken,setBroken]=useState(false);
 useEffect(()=>{let alive=true;if(builtIn)return;if(covers.has(id)){setSrc(covers.get(id)!);return;}
  void client.request({method:'GET',path:`/api/avatar-library/${encodeURIComponent(id)}/cover`} as never).then(r=>{const b=r.body as {type?:string;data?:string};if(alive&&r.status===200&&b?.data&&b.type){const url=`data:${b.type};base64,${b.data}`;if(covers.size>300)covers.clear();covers.set(id,url);setSrc(url);}}).catch(()=>{});
  return()=>{alive=false;};},[client,id,builtIn]);
 return src&&!broken?<img data-engine={item.motion?.engine} className={item.type==='3d'&&item.framing==='full-body'?'avg-cover avg-cover-body':'avg-cover'} src={src} alt="" draggable={false} onError={()=>setBroken(true)}/>:<span className="avg-cover avg-cover-empty"><UiIcon name={item.type==='3d'?'cube':'person'} size={28}/></span>;
}
/** AV17: the gallery's two sides. */
export type AvatarSide='2d'|'3d';
type Filter={who:string;style:string;body:string};
const NO_FILTER:Filter={who:'',style:'',body:''};
/** Which side and group a library item is in (AV17: 2D Yours / Ready-made, 3D Yours / Pixel 3D / Smooth 3D). */
export function avatarGroup(x:Pick<LibraryAvatar,'type'|'style'>&{own?:boolean}):{side:AvatarSide;group:string}{
 if(x.type!=='3d')return {side:'2d',group:x.own?'Yours':'Ready-made'};
 return {side:'3d',group:x.own?'Yours':x.style==='pixel'?'Pixel 3D':'Smooth 3D'};
}
const GROUPS:Record<AvatarSide,{name:string;note:string}[]>={'2d':[{name:'Yours',note:''},{name:'Ready-made',get note() { return tr('avatar.fromTheStore'); }}],'3d':[{name:'Yours',note:''},{name:'Pixel 3D',get note() { return tr('avatar.genvrSBlockBodies'); }},{name:'Smooth 3D',get note() { return tr('avatar.genvrBodies'); }}]};
/** The short card line (AV17): "Painted · full body", "GLB model · yours", "Pixel 3D · GenVR body". */
export function cardLine(x:LibraryAvatar&{own?:boolean;format?:string;body?:string}){
 if(x.body)return `${STYLE_WORDS[x.style]?.replace(/ 3D$/,'')??x.style} 3D · GenVR body`;
 if(x.fromSet)return tr('avatar-sets.fromSet',{choice:'3D',set:x.fromSet.name});
 if(x.own)return x.type==='3d'?(x.format==='GenVR'?'GenVR character · yours':`${x.format??'GLB'} model · yours`):[x.type==='2d-picture'?'Picture':'Layers',FRAMING_WORDS[x.framing],'yours'].filter(Boolean).join(' · ');
 return [(STYLE_WORDS[x.style]??x.style).replace(/ 3D$/,''),FRAMING_WORDS[x.framing]].filter(Boolean).join(' · ');
}
/** AV12 + AV17: our avatars and yours, 2D and 3D; one main button. */
export function AvatarGallery({client,agentName,agentId,onSetDone,current,busy,initialSide='2d',onPick,onOwnFile,onMakeOwn,onEditInGenVR,onNotice,onClose}:{client:SessionClient;agentName:string;/** AVATAR-SETS-01: the agent a set choice is used for; without it (GenVR) the choice is only handed back. */agentId?:string;/** AVATAR-SETS-01: a set choice is in use (notice + Undo). */onSetDone?:(r:{text:string;libraryId:string;usedBy?:{agentId:string;previous:string|null}})=>void;current:string|null;busy:string;initialSide?:AvatarSide;/** AV19: a short notice on the page, with Undo. */onNotice?:(text:string,undo?:()=>void)=>void;onPick:(x:LibraryAvatar)=>void;/** AV17: opens the Upload sheet. */onOwnFile:()=>void;/** AV15: opens our chat with the Avatar designer. */onMakeOwn?:()=>void;/** AV17: opens GenVR's Avatar tab. */onEditInGenVR?:(x:LibraryAvatar)=>void;onClose:()=>void}){
 const [items,setItems]=useState<LibraryAvatar[]|null>(null),[failed,setFailed]=useState(false),[chosen,setChosen]=useState(current??''),[search,setSearch]=useState('');
 const [side,setSide]=useState<AvatarSide>(initialSide),[filter,setFilter]=useState<Filter>(NO_FILTER);
 const menu=useMenu();
 const [openSet,setOpenSet]=useState<string|null>(null),{sets}=useAvatarSets(client,!!onSetDone);
 // AVATAR-2D-MOTION-01: Shapes, Stick Figures and ASCII Souls are one card each (300 choices), opened in their own sheet.
 const [openMotion,setOpenMotion]=useState<string|null>(null);
 const set=sets?.find(s=>s.id===openSet)??null;
 const [renaming,setRenaming]=useState(''),[reload,setReload]=useState(0);
 useEffect(()=>{let alive=true;void client.request({method:'GET',path:'/api/avatar-library'} as never).then(r=>{if(!alive)return;if(r.status!==200){setFailed(true);setItems([]);return;}setItems(((r.body as {avatars?:LibraryAvatar[]})?.avatars??[]));}).catch(()=>{if(alive){setFailed(true);setItems([]);}});return()=>{alive=false;};},[client,reload]);
 // AV19 item menu for your own avatars: Rename (inline), Forget with Undo (the file is kept, not deleted).
 const own=async(body:Record<string,unknown>)=>{const r=await client.request({method:'POST',path:'/api/avatar-library',body} as never);if(r.status!==200)throw Error(ERRORS[String((r.body as {code?:string}|null)?.code)]??tr('avatar.theAvatarCouldNotBeChanged'));setReload(n=>n+1);};
 const forgetOwn=(x:LibraryAvatar)=>void own({action:'forget',avatar:x.id}).then(()=>{setChosen('');onNotice?.(tr('avatar.avatarForgotten',{name:x.name}),()=>void own({action:'restore',avatar:x.id}).catch(e=>onNotice?.(e instanceof Error?e.message:'')));}).catch(e=>onNotice?.(e instanceof Error?e.message:''));
 const renameOwn=(x:LibraryAvatar,name:string)=>{setRenaming('');const n=name.trim();if(!n||n===x.name)return;void own({action:'rename',avatar:x.id,name:n}).then(()=>onNotice?.(tr('avatar.avatarRenamed',{name:n}),()=>void own({action:'rename',avatar:x.id,name:x.name}))).catch(e=>onNotice?.(e instanceof Error?e.message:''));};
 const itemMenu=(x:LibraryAvatar):MenuItem[]=>[{label:tr('avatar.useForName',{name:agentName}),icon:'check',disabled:!x.usable||!!busy,run:()=>onPick(x)},
  ...(x.type==='3d'&&onEditInGenVR?[{label:tr('avatar.editInGenvr'),icon:'pencil' as const,run:()=>onEditInGenVR(x)}]:[]),
  ...(x.own?['sep' as const,{label:tr('avatar.rename'),icon:'pencil' as const,shortcut:'F2',run:()=>setRenaming(x.id)},{label:tr('avatar.forget'),icon:'trash' as const,danger:true,shortcut:'⌫',run:()=>forgetOwn(x)}]:[])];
 const cardKeys=(e:React.KeyboardEvent,x:LibraryAvatar)=>{if(!x.own)return;if(e.key==='F2'){e.preventDefault();setRenaming(x.id);}else if(e.key==='Backspace'||e.key==='Delete'){e.preventDefault();forgetOwn(x);}};
 useEffect(()=>{const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!menu.menu&&!openSet&&!openMotion){e.preventDefault();onClose();}};window.addEventListener('keydown',esc);return()=>window.removeEventListener('keydown',esc);},[onClose,menu.menu,openSet,openMotion]);
 const q=search.trim().toLowerCase();
 const motionSets=side==='2d'?motionCollections(items??[]):[],motionSet=motionSets.find(m=>m.id===openMotion)??null;
 const shown=(items??[]).filter(x=>(!inCollection(x)||q||filter.who||filter.style||filter.body)&&avatarGroup(x).side===side&&(!filter.who||x.gender===filter.who)&&(!filter.style||x.style===filter.style)&&(!filter.body||x.framing===filter.body)&&(!q||x.name.toLowerCase().includes(q)));
 const pick=shown.find(x=>x.id===chosen)??null;
 // GenVR names its own bodies `builtin:<body>`.
 const inUse=(x:LibraryAvatar)=>!!current&&(current===x.id||(!!x.body&&current===`builtin:${x.body}`));
 const filtered=!!(filter.who||filter.style||filter.body);
 const opt=(key:keyof Filter,value:string,label:string):MenuItem=>({label,checked:filter[key]===value,run:()=>setFilter(f=>({...f,[key]:value}))});
 const filterItems:MenuItem[]=[opt('who','','Everyone'),opt('who','girl','Women'),opt('who','boy','Men'),'sep',opt('style','','All styles'),opt('style','painted-3d','Painted'),opt('style','anime','Anime'),opt('style','realistic','Realistic'),opt('style','pixel','Pixel'),'sep',opt('body','','Any body'),opt('body','head','Head only'),opt('body','half-body','Half body'),opt('body','full-body','Full body')];
 const order=(x:LibraryAvatar)=>x.body?GENVR_BODIES.indexOf(x.body):-1;
 const groups=GROUPS[side].map(g=>({...g,items:shown.filter(x=>avatarGroup(x).group===g.name).sort((x,y)=>order(x)-order(y))})).filter(g=>g.items.length);
 // AV20: the dice only selects a random card from what is shown (side, search and Filter apply); Use this avatar still decides.
 const dice=()=>{const pool=shown.filter(x=>x.usable&&x.id!==chosen);if(!pool.length)return;const x=pool[Math.floor(Math.random()*pool.length)];setChosen(x.id);
  requestAnimationFrame(()=>document.querySelector<HTMLElement>(`.avg-card[data-id="${CSS.escape(x.id)}"]`)?.scrollIntoView({block:'nearest'}));};
 const card=(x:LibraryAvatar)=><button type="button" role="option" key={x.id} data-id={x.id} className="avg-card" aria-selected={chosen===x.id} disabled={!x.usable&&!x.own} title={x.usable?x.summary||x.name:x.format==='GenVR'?tr('avatar.genvrCharacterWhy'):tr('avatar.canTBeUsedYet')} onClick={()=>setChosen(x.id)} onDoubleClick={()=>x.usable&&onPick(x)} onContextMenu={e=>{setChosen(x.id);menu.at(e,itemMenu(x));}} onKeyDown={e=>cardKeys(e,x)}>
  <Cover client={client} item={x}/>
  <span className="avg-name">{renaming===x.id?<input className="avg-rename" autoFocus defaultValue={x.name} maxLength={80} aria-label={tr('avatar.rename')} onClick={e=>e.stopPropagation()} onKeyDown={e=>{e.stopPropagation();if(e.key==='Enter')renameOwn(x,e.currentTarget.value);if(e.key==='Escape')setRenaming('');}} onBlur={e=>renameOwn(x,e.currentTarget.value)}/>:<b dir="auto" title={x.name}>{x.name}</b>}{x.type==='3d'&&<small className="avg-3d" title={tr('avatar.genvrDrawsIt2')}>3D</small>}</span>
  <small className="avg-meta">{cardLine(x)}</small>
  {x.type==='3d'&&x.moves!==undefined&&<small className={x.moves?'avg-moves':'avg-moves avg-still'} title={x.moves?tr('avatar.movesWhy'):tr('avatar.stillWhy')}>{x.moves?tr('avatar.movesInWorlds'):tr('avatar.standsStill')}</small>}
  {inUse(x)&&<small className="avg-in-use">{tr('avatar.inUse')}</small>}
  {x.store&&<span className="avg-store" title={tr('avatar.fromTheGirruStoreDownloaded')} aria-label={tr('avatar.fromTheGirruStoreDownloaded2')}><UiIcon name="download" size={13}/></span>}</button>;
 return <div className="avg-scrim" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <div className="avg" role="dialog" aria-modal="true" aria-label={tr('avatar.chooseAnAvatarFor', { agentName: String(agentName) })} onKeyDown={e=>{if((e.key==='r'||e.key==='R')&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!(e.target instanceof HTMLInputElement)){e.preventDefault();dice();}}}>
   <header className="avg-head"><b>{trn('avatar.chooseAnAvatarFor2', { bdi: <bdi>{agentName}</bdi> })}</b>
    <span className="dk-segmented avg-side" role="group" aria-label={tr('avatar.n2dOr3d')}>{(['2d','3d'] as const).map(v=><button key={v} type="button" aria-pressed={side===v} onClick={()=>{setSide(v);setChosen('');}}>{v.toUpperCase()}</button>)}</span>
    <label className="avg-search"><UiIcon name="search" size={14}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder={tr('avatar.searchAvatars')} aria-label={tr('avatar.searchAvatars')}/></label>
    <IconButton icon="dice" label={tr('avatar.diceTip')} onClick={dice}/>
    <IconButton icon="filter" label={filtered?'Filter (on)':tr('avatar.filter')} pressed={filtered} onClick={e=>menu.at(e,filterItems)}/>
    <IconButton icon="close" label={tr('avatar.closeEsc')} onClick={()=>onClose()}/></header>
   <div className="avg-grid" role="listbox" aria-label={tr('avatar.avatars')}>
    {side==='2d'&&!q&&!filtered&&motionSets.length>0&&<section className="avg-group" aria-label={tr('avatar.motionSets')}><h4 className="avg-group-title">{tr('avatar.motionSets')}<small>{tr('avatar.fromTheStore')}</small></h4><div className="as-grid as-grid-small">{motionSets.map(m=><MotionSetCard key={m.id} set={m} cover={x=><Cover client={client} item={x as LibraryAvatar}/>} onOpen={()=>setOpenMotion(m.id)}/>)}</div></section>}
    {items===null?<p className="vs-muted">{tr('avatar.readingTheAvatars')}</p>
     :!shown.length&&motionSets.length&&!q&&!filtered?null:!shown.length?(side==='3d'&&!filtered&&!q?<div className="avg-empty"><UiIcon name="cube" size={26}/><b>{tr('avatar.no3dAvatarsYet')}</b><span>{tr('avatar.uploadAGlbOrVrm')}</span><button type="button" onClick={onOwnFile}><UiIcon name="upload" size={14}/>{tr('avatar.upload')}</button></div>
      // This side has nothing at all (not a filter's doing): most often the Store could not be reached.
      :!items.some(x=>avatarGroup(x).side===side)?<div className="avg-empty"><UiIcon name="store" size={26}/><b>{failed?tr('avatar.theAvatarsCouldNotBe'):tr('avatar.noAvatarsHereYet')}</b><span>{tr('avatar.readyMadeComeFromTheStore')}</span><span className="avg-empty-actions"><button type="button" onClick={()=>{setFailed(false);setItems(null);setReload(n=>n+1);}}><UiIcon name="refresh" size={14}/>{tr('avatar.tryAgain')}</button><button type="button" onClick={onOwnFile}><UiIcon name="upload" size={14}/>{tr('avatar.upload')}</button></span></div>
      :<p className="vs-muted">{tr('avatar.noAvatarMatchesTheseFilters')}</p>)
     :groups.map(g=><section key={g.name} className="avg-group" aria-label={g.name}><h4 className="avg-group-title">{g.name}{g.note&&<small>{g.note}</small>}</h4><div className="avg-group-grid">{g.items.map(card)}</div></section>)}
    {side==='3d'&&!q&&!filtered&&!!sets?.length&&<section className="avg-group" aria-label={tr('avatar-sets.sets')}><h4 className="avg-group-title">{tr('avatar-sets.sets')}<small>{tr('avatar.fromTheStore')}</small></h4><div className="as-grid as-grid-small">{sets.map(s=><AvatarSetCard key={s.id} client={client} set={s} onOpen={()=>setOpenSet(s.id)}/>)}</div></section>}
   </div>
   <footer className="avg-foot"><span className="vs-muted">{side==='3d'?tr('avatar.genvrDraws3dAvatarsPicked'):tr('avatar.pickedAvatarsAreUsedAt')}</span>
    {side==='2d'&&onMakeOwn&&<button type="button" className="link-button avg-make" title={tr('avatar.makeYourOwnAvatarFrom')} disabled={!!busy} onClick={onMakeOwn}><UiIcon name="sparkle" size={13}/>{tr('avatar.makeYourOwn')}</button>}
    {side==='3d'&&onEditInGenVR&&<button type="button" className="avg-edit" title={tr('avatar.openGenvrSAvatarTab')} disabled={!pick||pick.type!=='3d'} onClick={()=>pick&&onEditInGenVR(pick)}><UiIcon name="pencil" size={13}/>{tr('avatar.editInGenvr')}</button>}
    <button type="button" className="avg-upload" title={tr('avatar.uploadAPictureALayer')} onClick={onOwnFile}><UiIcon name="upload" size={14}/>{tr('avatar.upload')}</button>
    <button type="button" className="primary" disabled={!pick||!pick.usable||!!busy} onClick={()=>pick&&onPick(pick)}>{busy||tr('avatar.useThisAvatar')}</button></footer>
  </div>
  <ContextMenu menu={menu.menu} onClose={menu.close}/>
  {motionSet&&<MotionSetSheet set={motionSet} agentName={agentName} inUse={current} busy={busy} cover={x=><Cover client={client} item={x}/>} onUse={x=>onPick(x)} onClose={()=>setOpenMotion(null)}/>}
  {set&&onSetDone&&<AvatarSetSheet client={client} set={set} agent={agentId?{id:agentId,name:agentName}:null} useName={agentId?undefined:agentName} inUse={current} onClose={()=>setOpenSet(null)} onDone={r=>{setOpenSet(null);onSetDone(r);}}/>}
 </div>;
}

/** Reads a dropped folder (Chromium file entries) into files with their folder path, up to a limit. */
async function droppedFiles(e:DragEvent):Promise<File[]>{
 const entries=[...e.dataTransfer.items].map(i=>(i as DataTransferItem&{webkitGetAsEntry?:()=>any}).webkitGetAsEntry?.()).filter(Boolean) as any[];
 if(!entries.some(x=>x.isDirectory))return [...e.dataTransfer.files];
 const out:File[]=[];
 const walk=async(entry:any,dir:string):Promise<void>=>{if(out.length>AVATAR_LAYERS+20)return;
  if(entry.isFile){const f:File=await new Promise((ok,no)=>entry.file(ok,no));Object.defineProperty(f,'webkitRelativePath',{value:`${dir}/${f.name}`});out.push(f);return;}
  if(!entry.isDirectory)return;const reader=entry.createReader();for(;;){const batch:any[]=await new Promise((ok,no)=>reader.readEntries(ok,no));if(!batch.length)break;for(const x of batch)await walk(x,dir?`${dir}/${entry.name}`:entry.name);}};
 for(const x of entries)await walk(x,'');
 return out;
}
/** AV17 "Upload an avatar": one drop zone that sorts the file itself, and four ways in. */
export function UploadSheet({onFiles,onPicture,onFolder,onModel,onMakeOwn,onClose}:{onFiles:(files:File[])=>void;onPicture:()=>void;onFolder:()=>void;onModel:()=>void;onMakeOwn?:()=>void;onClose:()=>void}){
 const [over,setOver]=useState(false);
 useEffect(()=>{const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();onClose();}};window.addEventListener('keydown',esc);return()=>window.removeEventListener('keydown',esc);},[onClose]);
 const tile=(icon:'image'|'layers'|'cube'|'sparkle',title:string,words:string,run:()=>void)=><button type="button" className="avu-tile" onClick={run}><span className="avu-tile-icon"><UiIcon name={icon} size={22}/></span><b>{title}</b><small>{words}</small></button>;
 return <div className="avg-scrim" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <div className="avu" role="dialog" aria-modal="true" aria-label={tr('avatar.uploadAnAvatar')}>
   <header className="avu-head"><b>{tr('avatar.uploadAnAvatar')}</b><IconButton icon="close" label={tr('avatar.closeEsc')} onClick={()=>onClose()}/></header>
   <div className="avu-drop" data-over={over||undefined} onDragOver={e=>{e.preventDefault();setOver(true);}} onDragLeave={()=>setOver(false)} onDrop={e=>{e.preventDefault();setOver(false);void droppedFiles(e).then(onFiles);}}>
    <span className="avu-drop-icon"><UiIcon name="upload" size={30}/></span><b>{tr('avatar.dropAFileOrA')}</b><small>{tr('avatar.girruPutsItIn2d')}</small>
    <button type="button" onClick={onPicture}><UiIcon name="upload" size={14}/>{tr('avatar.chooseAFile')}</button></div>
   <div className="avu-tiles">{tile('image','Picture','PNG, JPG, WebP',onPicture)}{tile('layers','Layer folder','our moving kit',onFolder)}{tile('cube','3D model','GLB, VRM',onModel)}{onMakeOwn&&tile('sparkle','Make your own','from a photo, in chat',onMakeOwn)}</div>
  </div>
 </div>;
}

/** AV20: where "Pick at random" picks from: 2D, 3D or both; everything, one gallery group, or one avatar set already got. */
type RandomGroup='yours'|'ready-made'|'pixel-3d'|'smooth-3d';
export type RandomChoice={side:'2d'|'3d'|'any';group?:RandomGroup;set?:string;setName?:string};
const RANDOM_GROUP_NAMES:Record<RandomGroup,string>={yours:'Yours','ready-made':'Ready-made','pixel-3d':'Pixel 3D','smooth-3d':'Smooth 3D'};
const RANDOM_GROUP_NOTES:Record<RandomGroup,()=>string>={yours:()=>tr('avatar.groupYoursNote'),'ready-made':()=>tr('avatar.groupReadyNote'),'pixel-3d':()=>tr('avatar.groupPixelNote'),'smooth-3d':()=>tr('avatar.groupSmoothNote')};
const SIDE_GROUPS:Record<RandomChoice['side'],RandomGroup[]>={'2d':['yours','ready-made'],'3d':['yours','pixel-3d','smooth-3d'],any:['yours','ready-made','pixel-3d','smooth-3d']};
/** The last place picked from, kept while the app is open (this UI keeps no browser storage). */
let lastChoice:RandomChoice={side:'any'};
/** The gallery group of an item (the same groups as the gallery, AV17). */
export function randomGroupOf(x:Pick<LibraryAvatar,'type'|'style'>&{own?:boolean}):RandomGroup{return x.own?'yours':x.type!=='3d'?'ready-made':x.style==='pixel'?'pixel-3d':'smooth-3d';}
export function readChoice():RandomChoice{return lastChoice;}
function saveChoice(c:RandomChoice){lastChoice=c;}
export const choiceBody=(c:RandomChoice)=>({side:c.side,...(c.group?{group:c.group}:c.set?{set:c.set}:{})});
const placeWords=(c:RandomChoice)=>c.set?(c.setName??c.set):c.group?RANDOM_GROUP_NAMES[c.group]:tr('avatar.everything');
/** AV20 popover: 2D | 3D | Both, then Everything I have, one group or one set, each with a few of its real faces; empty when nothing is usable. */
export function RandomPicker({client,choice,onPick,onUpload,onClose}:{client:SessionClient;choice:RandomChoice;onPick:(c:RandomChoice)=>void;onUpload:()=>void;onClose:()=>void}){
 const [items,setItems]=useState<LibraryAvatar[]|null>(null),[reload,setReload]=useState(0),[side,setSide]=useState(choice.side);
 const [sel,setSel]=useState(choice.group?`g:${choice.group}`:choice.set?`s:${choice.set}`:'all');
 const box=useRef<HTMLDivElement>(null);
 useEffect(()=>{let on=true;void client.request({method:'GET',path:'/api/avatar-library'} as never).then(r=>{if(on)setItems(r.status===200?((r.body as {avatars?:LibraryAvatar[]})?.avatars??[]):[]);}).catch(()=>{if(on)setItems([]);});return()=>{on=false;};},[client,reload]);
 useEffect(()=>{const out=(e:MouseEvent)=>{if(box.current&&!box.current.contains(e.target as Node)&&!(e.target as HTMLElement).closest?.('.av-split-more'))onClose();};const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();}};
  document.addEventListener('mousedown',out);window.addEventListener('keydown',esc,true);box.current?.focus();return()=>{document.removeEventListener('mousedown',out);window.removeEventListener('keydown',esc,true);};},[onClose]);
 const sided=(items??[]).filter(x=>x.usable&&(side==='any'||(side==='3d')===(x.type==='3d')));
 // AVATAR-2D-MOTION-01: a 2D motion collection is picked from only as its own set (as the backend does).
 const usable=sided.filter(x=>!x.collection);
 const sets=[...new Map([...(side==='2d'?[]:usable.filter(x=>x.fromSet).map(x=>[x.fromSet!.id,x.fromSet!] as const)),...sided.filter(x=>x.collection).map(x=>[x.collection!.id,x.collection!] as const)]).values()];
 const rows:{key:string;name:string;note:string;icon?:'layers';xs:LibraryAvatar[];choice:RandomChoice}[]=[
  {key:'all',name:tr('avatar.everythingIHave'),note:tr('avatar.everythingNote'),xs:usable,choice:{side}},
  ...SIDE_GROUPS[side].map(g=>({key:`g:${g}`,name:RANDOM_GROUP_NAMES[g],note:RANDOM_GROUP_NOTES[g](),xs:usable.filter(x=>randomGroupOf(x)===g),choice:{side,group:g}})),
  ...sets.map(t=>({key:`s:${t.id}`,name:t.name,note:tr('avatar.setNote'),icon:'layers' as const,xs:sided.filter(x=>x.fromSet?.id===t.id||x.collection?.id===t.id),choice:{side,set:t.id,setName:t.name}}))];
 const now=rows.find(r=>r.key===sel&&r.xs.length)??rows[0];
 const pick=()=>{if(now.xs.length)onPick(now.choice);};
 const row=(r:typeof rows[number])=><button key={r.key} type="button" role="radio" aria-checked={now.key===r.key} className="av-rp-row" disabled={!r.xs.length} onClick={()=>setSel(r.key)} onDoubleClick={()=>r.xs.length&&onPick(r.choice)}>
  <span className="av-rp-radio" aria-hidden="true"/><span className="av-rp-text"><span>{r.icon&&<UiIcon name={r.icon} size={12}/>}{r.name}</span><small>{r.xs.length?r.note:tr('avatar.nothingHereYet')}</small></span>
  <span className="av-rp-stack" aria-hidden="true">{r.xs.slice(0,3).map(x=><Cover key={x.id} client={client} item={x}/>)}</span></button>;
 return <div ref={box} className="av-random-pop" role="dialog" aria-label={tr('avatar.pickAtRandomFrom')} tabIndex={-1} onKeyDown={e=>{if(e.key==='Enter'&&!(e.target instanceof HTMLButtonElement&&e.target.closest('.dk-segmented'))){e.preventDefault();pick();}}}>
  {items!==null&&!usable.length?<div className="av-rp-empty">
    <span className="dk-segmented" role="group" aria-label={tr('avatar.n2dOr3d')}>{(['2d','3d','any'] as const).map(v=><button key={v} type="button" aria-pressed={side===v} onClick={()=>setSide(v)}>{v==='any'?tr('avatar.sideBoth'):v.toUpperCase()}</button>)}</span>
    <UiIcon name="store" size={24}/><b>{side==='any'?tr('avatar.nothingToPickAny'):tr('avatar.nothingToPickIn',{side:side.toUpperCase()})}</b><span>{tr('avatar.nothingToPickWhy')}</span>
    <span className="av-rp-actions"><button type="button" onClick={()=>{setItems(null);setReload(n=>n+1);}}><UiIcon name="refresh" size={14}/>{tr('avatar.tryAgain')}</button><button type="button" onClick={onUpload}><UiIcon name="upload" size={14}/>{tr('avatar.upload')}</button></span></div>
  :<><b className="av-rp-title">{tr('avatar.pickAtRandomFrom')}</b>
   <span className="dk-segmented" role="group" aria-label={tr('avatar.n2dOr3d')}>{(['2d','3d','any'] as const).map(v=><button key={v} type="button" aria-pressed={side===v} onClick={()=>setSide(v)}>{v==='any'?tr('avatar.sideBoth'):v.toUpperCase()}</button>)}</span>
   {items===null?<p className="vs-muted">{tr('avatar.readingTheAvatars')}</p>:<div className="av-rp-list" role="radiogroup" aria-label={tr('avatar.pickAtRandomFrom')}>
    {row(rows[0])}
    <span className="av-rp-group">{tr('avatar.aGroup')}</span>{rows.filter(r=>r.key.startsWith('g:')).map(row)}
    {sets.length>0&&<><span className="av-rp-group">{tr('avatar.aSet')}</span>{rows.filter(r=>r.key.startsWith('s:')).map(row)}</>}</div>}
   <span className="av-rp-actions"><button type="button" className="primary" disabled={!now.xs.length} onClick={pick}><UiIcon name="dice" size={14}/>{tr('avatar.pick')}</button></span></>}
 </div>;
}
