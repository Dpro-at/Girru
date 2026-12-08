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
import {AvatarFace,avatarChanged} from './AvatarFace';
import type {AvatarView} from './AvatarFace';
import {AvatarStage} from './AvatarStage';
import {GenVRAvatar} from './GenVRAvatar';
import {avatarPath,GENVR_BODIES,AVATAR_EXPRESSIONS,AVATAR_LAYERS,AVATAR_LAYER_BYTES,AVATAR_LAYER_SET_BYTES,AVATAR_MODEL_BYTES,AVATAR_PICTURE_BYTES} from './agent-avatar-contract.js';

type Kind='picture'|'layers'|'model';
export type AvatarInfo={source:string;name:string;type:string;gender:string;framing:string;style:string;expressions:{id:string;label:string;talk:boolean}[];views?:Partial<Record<'head'|'half'|'full',{x:number;y:number;w:number;h:number}>>};
export type AvatarVersion={id:string;kind:Kind;label:string;createdAt:string|null;bytes:number;format:string;parts?:string[];missing?:string[];body?:string;info?:AvatarInfo};
export type LibraryAvatar={id:string;name:string;summary:string;type:string;gender:string;framing:string;style:string;expressions:{id:string;label:string;talk:boolean}[];usable:boolean;store?:boolean;/** AV17: uploaded by the owner (Yours). */own?:boolean;/** AV17: a GenVR body GenVR draws. */body?:string;format?:string};
/** A layer kit that talks with frames of its own talking video (AVATAR-TALK-RUNTIME-01). */
export const talksFromTake=(v:{kind:string;parts?:string[]}|null|undefined)=>!!v&&v.kind==='layers'&&['talk_rest','talk_mouths','talk'].every(p=>v.parts?.includes(p));
export const TAKE_LINE='Talks with frames from its video';
type Status={current:AvatarVersion|null;view?:AvatarView;versions:AvatarVersion[];forgotten:{id:string;label:string}[]};
type Agent={id:string;name:string};
type Toast={id:number;text:string;undo:boolean;then?:()=>void}|null;

/** Files a person may drop or choose for an avatar. */
export const AVATAR_FILE_ACCEPT='.png,.jpg,.jpeg,.webp,.glb,.vrm,image/png,image/jpeg,image/webp';
const PICTURE_ACCEPT='.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp',MODEL_ACCEPT='.glb,.vrm';
const MB=(n:number)=>`${Math.round(n/1024/1024*10)/10} MB`;
const encode=async(blob:Blob)=>{const bytes=new Uint8Array(await blob.arrayBuffer());let data='';for(let i=0;i<bytes.length;i+=0x8000)data+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(data);};
/** Plain words for the kind of an avatar. */
export function avatarKindWords(v:Pick<AvatarVersion,'kind'|'format'>){return v.kind==='model'?(v.format==='GenVR'?'3D · GenVR body':`3D model · ${v.format||'GLB'}`):v.kind==='layers'?'2D layers':'2D picture';}
/** "Pixel 3D · GenVR body" or "3D model · GLB" (AV17). */
const model3dWords=(v:AvatarVersion)=>v.body&&v.info?`${(STYLE_WORDS[v.info.style]??v.info.style).replace(/ 3D$/,'')} 3D · GenVR body`:avatarKindWords(v);
const partWords=(p:string)=>p.replace(/_/g,' ');
/** What a dropped or chosen file is, by its name; the backend checks the bytes again. */
export function fileKind(name:string):'picture'|'model'|null{return /\.(png|jpe?g|webp)$/i.test(name)?'picture':/\.(glb|vrm)$/i.test(name)?'model':null;}
const ERRORS:Record<string,string>={no_model:'The 3D model of this avatar is missing.',too_many_avatars:'The library is full. Forget some of your own avatars first.',store_unavailable:'The Girru Store could not give this avatar now. Try again later.',not_a_picture:'Only PNG, JPEG and WebP pictures can be used.',not_a_model:'Only GLB and VRM files can be used as a 3D model.',too_large:'This file is too large.',layer_not_transparent:'Layers must be PNG or WebP pictures.',no_known_layers:'None of the pictures in this folder is named like a part (face, body, eyes_open, mouth_open …).',duplicate_part:'Two pictures in this folder are the same part.',too_many_layers:`A layer set can have up to ${AVATAR_LAYERS} pictures.`,too_many_versions:'Forget some older versions first.',not_usable_yet:'This avatar can’t be used yet.',no_avatar:'This avatar is no longer on this computer.'};
const when=(iso:string|null)=>{if(!iso)return '';const d=new Date(iso);if(Number.isNaN(d.getTime()))return '';const today=new Date();return d.toDateString()===today.toDateString()?d.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'}):d.toLocaleDateString(undefined,{day:'numeric',month:'short'});};

/** The face of an agent: its avatar picture when it has one, else its letter. */
function Face({client,agent,version,size}:{client:SessionClient;agent:Agent;version:AvatarVersion|null;size:number}){
 const src=usePicture(client,agent.id,version);
 if(version?.kind==='model')return version.body&&GENVR_COVERS[version.body]?<img className="av-face" src={GENVR_COVERS[version.body]} alt="" style={{inlineSize:size,blockSize:size}} title="3D · GenVR body"/>:<span className="av-face av-face-3d" style={{inlineSize:size,blockSize:size}} title="3D model"><UiIcon name="cube" size={Math.round(size*0.5)}/></span>;
 return src?<img className="av-face" src={src} alt="" style={{inlineSize:size,blockSize:size}}/>:<Avatar agentId={agent.id} name={agent.name} size={size}/>;
}
const cache=new Map<string,string>();
function usePicture(client:SessionClient,agentId:string,version:AvatarVersion|null){
 const key=version&&version.kind!=='model'?`${agentId}/${version.id}`:'';
 const [src,setSrc]=useState(key?cache.get(key)??'':'');
 useEffect(()=>{let alive=true;if(!key||!version){setSrc('');return;}const hit=cache.get(key);if(hit){setSrc(hit);return;}
  void client.request({method:'GET',path:avatarPath(agentId,'/picture',{version:version.id})} as never).then(r=>{const b=r.body as {type?:string;data?:string};if(alive&&r.status===200&&b?.data&&b.type){const url=`data:${b.type};base64,${b.data}`;if(cache.size>200)cache.clear();cache.set(key,url);setSrc(url);}}).catch(()=>{});
  return()=>{alive=false;};},[client,key]);
 return src;
}

/** Plain words for an avatar's kind, body and style (AV12 filters and rows). */
export const GENDER_WORDS:Record<string,string>={girl:'girl',boy:'boy',none:''};
export const FRAMING_WORDS:Record<string,string>={'full-body':'full body','half-body':'half body',head:'head'};
export const STYLE_WORDS:Record<string,string>={'painted-3d':'Painted 3D','anime':'Anime','flat-2d':'Flat 2D','realistic':'Realistic','pixel':'Pixel'};
const plural=(n:number,w:string)=>`${n} ${w}${n===1?'':'s'}`;
/** "girl · half body · 6 expressions" */
export function avatarLine(x:{gender:string;framing:string;expressions:unknown[]}){return [GENDER_WORDS[x.gender],FRAMING_WORDS[x.framing],plural(x.expressions.length,'expression')].filter(Boolean).join(' · ');}

/** Settings › Avatar (AV12). */
export function AvatarPage({client,onOpenChat,onOpenGenvr}:{client:SessionClient;/** AV15: open a chat in Chat (Make your own…). */onOpenChat?:(conversationId:string)=>void;/** AV17: Edit in GenVR… opens GenVR. */onOpenGenvr?:()=>void}){
 const [agents,setAgents]=useState<Agent[]|null>(null),[status,setStatus]=useState<Record<string,Status>>({}),[selected,setSelected]=useState('');
 const [busy,setBusy]=useState(''),[trying,setTrying]=useState(false),[failure,setFailure]=useState(''),[toast,setToast]=useState<Toast>(null),[drag,setDrag]=useState(false),[picked,setPicked]=useState('');
 const [gallery,setGallery]=useState(false),[uploading,setUploading]=useState(false),[versions,setVersions]=useState(false),[stage,setStage]=useState(false);
 const alive=useRef(true),file=useRef<HTMLInputElement>(null),picture=useRef<HTMLInputElement>(null),model=useRef<HTMLInputElement>(null),folder=useRef<HTMLInputElement>(null),list=useRef<HTMLDivElement>(null);
 const menu=useMenu();
 const say=(text:string,undo?:()=>void)=>setToast({id:Date.now(),text,undo:!!undo,then:undo});
 const call=useCallback(async(agentId:string,body?:unknown)=>{
  const r=await client.request((body?{method:'POST',path:avatarPath(agentId),body}:{method:'GET',path:avatarPath(agentId)}) as never);
  const b=(r.body??{}) as Record<string,unknown>;
  if(r.status!==200&&r.status!==201)throw Error(ERRORS[String(b.code)]??(typeof b.message==='string'?b.message:'The avatar could not be changed. Try again.'));
  const s=(('versions' in b)?b:b.status) as Status;if(alive.current)setStatus(m=>({...m,[agentId]:s}));if(body)avatarChanged(agentId);return b;
 },[client]);
 useEffect(()=>{alive.current=true;void (async()=>{try{const r=await client.request({method:'GET',path:'/api/agents'} as never);if(r.status!==200)throw Error();const rows=((r.body as {agents?:{id:string;name?:string;subAgentOf?:string|null}[]}).agents??[]).filter(a=>!a.subAgentOf&&a.id!=='small-local-agent').map(a=>({id:a.id,name:a.name||'Agent'}));if(!alive.current)return;setAgents(rows);setSelected(s=>s&&rows.some(a=>a.id===s)?s:rows[0]?.id??'');await Promise.all(rows.map(a=>call(a.id).catch(()=>null)));}catch{if(alive.current){setAgents([]);setFailure('The agents could not be read.');}}})();return()=>{alive.current=false;};},[client,call]);

 const agent=agents?.find(a=>a.id===selected)??null,st=agent?status[agent.id]:undefined;
 async function act(text:string,work:()=>Promise<void>){if(busy)return;setBusy(text);setFailure('');try{await work();}catch(e){if(alive.current)setFailure(e instanceof Error?e.message:'The avatar could not be changed.');}finally{if(alive.current)setBusy('');}}
 const undoTo=(a:Agent,previous:string|null)=>()=>void act('Undoing…',async()=>{await call(a.id,previous?{action:'use',version:previous}:{action:'remove'});});
 // AV17: an upload goes into the library (Yours, on its side) and the agent uses it at once, with Undo.
 async function upload(a:Agent,body:Record<string,unknown>,_name:string){
  setUploading(false);
  const put=await client.request({method:'POST',path:'/api/avatar-library',body:{action:'import',...body}} as never);
  const pb=(put.body??{}) as Record<string,unknown>;
  if(put.status!==201)throw Error(ERRORS[String(pb.code)]??(typeof pb.message==='string'?pb.message:'The file could not be added. Try again.'));
  const x=pb.avatar as LibraryAvatar;
  const r=await call(a.id,{action:'use_library',avatar:x.id});const v=r.version as AvatarVersion|undefined;
  const missing=v?.missing?.length?` It can blink and talk once these are added: ${v.missing.map(partWords).join(', ')}.`:'';
  say(`Uploaded “${x.name}” to ${x.type==='3d'?'3D':'2D'} · Yours, and ${a.name} uses it now.${missing}`,undoTo(a,(r.previous as string|null)??null));
 }
 function chooseFiles(a:Agent,files:File[]){
  if(!files.length)return;
  if(files.length>1)return void chooseLayers(a,files);
  const f=files[0],kind=fileKind(f.name);
  if(!kind){setFailure('Choose a PNG, JPEG or WebP picture, a GLB or VRM model, or a folder of layers.');return;}
  const max=kind==='model'?AVATAR_MODEL_BYTES:AVATAR_PICTURE_BYTES;
  if(f.size>max){setFailure(`${kind==='model'?'A 3D model':'A picture'} can be up to ${MB(max)}.`);return;}
  void act('Adding…',async()=>{await upload(a,{kind,name:f.name.slice(0,200),data:await encode(f)},f.name);});
 }
 function chooseLayers(a:Agent,files:File[]){
  const pics=files.filter(f=>(/\.(png|webp)$/i.test(f.name)||f.name==='talk.json')&&!f.name.startsWith('.'));
  if(!pics.length){setFailure('This folder has no PNG or WebP layers.');return;}
  if(pics.length>AVATAR_LAYERS){setFailure(`A layer set can have up to ${AVATAR_LAYERS} pictures.`);return;}
  if(pics.some(f=>f.size>AVATAR_LAYER_BYTES)){setFailure(`Each layer can be up to ${MB(AVATAR_LAYER_BYTES)}.`);return;}
  if(pics.reduce((n,f)=>n+f.size,0)>AVATAR_LAYER_SET_BYTES){setFailure(`A layer set can be up to ${MB(AVATAR_LAYER_SET_BYTES)}.`);return;}
  const dir=((pics[0] as File&{webkitRelativePath?:string}).webkitRelativePath||'').split('/')[0]||'Layer set';
  void act('Adding…',async()=>{await upload(a,{kind:'layers',label:dir.slice(0,80),layers:await Promise.all(pics.map(async f=>({name:f.name.slice(0,200),data:await encode(f)})))},dir);});
 }
 const pickFromGallery=(a:Agent,x:LibraryAvatar)=>act(x.store?`Downloading ${x.name}…`:`Getting ${x.name}…`,async()=>{const r=await call(a.id,{action:'use_library',avatar:x.id});setGallery(false);say(`${a.name} now uses ${x.name}`,undoTo(a,(r.previous as string|null)??null));});
 const VIEW_WORDS:Record<AvatarView,string>={head:'Head',half:'Half',full:'Full'};
 const showAs=(a:Agent,v:AvatarView,before:AvatarView)=>void act('Changing…',async()=>{await call(a.id,{action:'view',view:v});say(`${a.name} shows ${v==='head'?'the head':v==='half'?'half the body':'the whole body'}`,()=>void act('Undoing…',async()=>{await call(a.id,{action:'view',view:before});}));});
 const use=(a:Agent,v:AvatarVersion)=>void act('Changing…',async()=>{const r=await call(a.id,{action:'use',version:v.id});say(`${a.name} uses “${v.label}” again`,undoTo(a,(r.previous as string|null)??null));});
 const remove=(a:Agent)=>void act('Removing…',async()=>{const r=await call(a.id,{action:'remove'});say(`${a.name} shows its letter again`,undoTo(a,(r.previous as string|null)??null));});
 const forget=(a:Agent,v:AvatarVersion)=>void act('Forgetting…',async()=>{const r=await call(a.id,{action:'forget',version:v.id});const was=r.wasInUse===true;
  say(`“${v.label}” forgotten`,()=>void act('Undoing…',async()=>{await call(a.id,{action:'bring_back',version:v.id});if(was)await call(a.id,{action:'use',version:v.id});}));setPicked('');});
 // AV15: a new normal chat "Avatar for <agent>" with the Avatar designer skill and Codex; the result is used at once, with Undo there.
 const makeOwn=(a:Agent)=>void act('Opening the chat…',async()=>{const r=await client.request({method:'POST',path:avatarPath(a.id),body:{action:'design'}} as never);const id=(r.body as {conversation?:{id?:string}}|null)?.conversation?.id;
  if(r.status!==201||!id)throw Error('The chat could not be opened. Try again.');setGallery(false);onOpenChat?.(id);});
 const agentItems=(a:Agent):MenuItem[]=>[{label:'Change…',icon:'person',run:()=>{setSelected(a.id);setGallery(true);}},...(onOpenChat?[{label:'Make your own…',icon:'sparkle' as const,run:()=>{setSelected(a.id);makeOwn(a);}}]:[]),'sep',{label:'Upload…',icon:'upload',run:()=>{setSelected(a.id);setUploading(true);}},{label:'Versions…',icon:'history',disabled:!status[a.id]?.versions.length,run:()=>{setSelected(a.id);setVersions(true);}},'sep',{label:'Remove the avatar',icon:'close',disabled:!status[a.id]?.current,run:()=>remove(a)}];
 const versionItems=(a:Agent,v:AvatarVersion):MenuItem[]=>[{label:'Use this version',icon:'check',disabled:st?.current?.id===v.id,run:()=>use(a,v)},'sep',{label:'Forget',icon:'trash',danger:true,run:()=>forget(a,v)}];
 function listKeys(e:React.KeyboardEvent){if(!agents?.length||!['ArrowDown','ArrowUp'].includes(e.key))return;e.preventDefault();const i=agents.findIndex(a=>a.id===selected),n=agents[Math.max(0,Math.min(agents.length-1,i+(e.key==='ArrowDown'?1:-1)))];setSelected(n.id);setPicked('');setVersions(false);list.current?.querySelector<HTMLButtonElement>(`[data-id="${CSS.escape(n.id)}"]`)?.focus();}
 const onDrop=(e:DragEvent)=>{e.preventDefault();setDrag(false);if(agent)chooseFiles(agent,[...e.dataTransfer.files]);};
 const sub=(a:Agent)=>{const s=status[a.id];if(!s)return 'Checking…';const c=s.current;if(!c)return 'No avatar yet';if(c.kind==='model')return `${c.info?.name??c.label} · ${model3dWords(c)}`;if(c.info)return `${c.info.name} · ${avatarLine(c.info)}`;
  const n=c.kind==='layers'?(c.parts??[]).filter(p=>AVATAR_EXPRESSIONS.includes(p)).length:0;return c.kind==='layers'?`2D layers · ${plural(n,'expression')}`:avatarKindWords(c);};
 const pickedV=st?.versions.find(v=>v.id===picked)??null;
 const cur=st?.current??null;

 return <div className="voice-settings vs av av12" aria-label="Avatar">
  <div className="vs-split av-split">
   <main className="vs-main av-main"><h3 className="av-title">Agents</h3>
    <div className="vs-list av-list" ref={list} role="listbox" aria-label="Agents and their avatars" onKeyDown={listKeys}>
     {agents===null?<p className="vs-muted vs-pad">Reading your agents…</p>:agents.length===0?<p className="vs-muted vs-pad">No agents yet.</p>:agents.map(a=><div key={a.id} className="av-agent-row" data-selected={selected===a.id||undefined}><button type="button" role="option" data-id={a.id} className="vs-voice av-agent" aria-selected={selected===a.id} tabIndex={selected===a.id?0:-1} onClick={()=>{setSelected(a.id);setPicked('');setTrying(false);setVersions(false);}} onDoubleClick={()=>{setSelected(a.id);setGallery(true);}} onContextMenu={e=>{setSelected(a.id);menu.at(e,agentItems(a));}}>
      <Face client={client} agent={a} version={status[a.id]?.current??null} size={36}/><span className="vs-voice-text"><span dir="auto">{a.name}</span><small>{sub(a)}</small></span></button>
      {selected===a.id&&<button type="button" className="av-change" onClick={()=>setGallery(true)}>Change</button>}</div>)}
    </div>
   </main>
   <aside className="vs-inspector av-inspector" aria-label="Selected agent's avatar" data-drag={drag||undefined} onDragOver={e=>{if(agent){e.preventDefault();setDrag(true);}}} onDragLeave={()=>setDrag(false)} onDrop={onDrop}>{agent?<>
    <div className="vs-insp-head"><span className="vs-who"><b dir="auto">{agent.name}</b></span><span className="vs-push"><IconButton icon="more" label="More" onClick={e=>menu.at(e,agentItems(agent))}/></span></div>
    <button type="button" className="av-big" aria-label={`${agent.name}'s face and expressions`} title="Click to see its face and expressions" onClick={()=>setStage(true)}>
     {cur?.kind==='model'&&cur.body?<GenVRAvatar body={cur.body} name={agent.name} size={240} className="av-big-face"/>:cur&&cur.kind!=='model'?<AvatarFace client={client} agentId={agent.id} name={agent.name} size={240} talking={trying?'preview':'quiet'} className="avatar-stage av-big-face"/>:<Face client={client} agent={agent} version={cur} size={120}/>}</button>
    <span className="av-line">{cur?.kind==='model'?<>{model3dWords(cur)}<br/>GenVR draws it</>:cur?<>{cur.info?avatarLine(cur.info):sub(agent)}{cur.info&&<><br/>{STYLE_WORDS[cur.info.style]??''}{cur.kind==='layers'&&!talksFromTake(cur)?' · blinks and talks':''}</>}{talksFromTake(cur)&&<><br/>{TAKE_LINE}</>}</>:'No avatar yet. Choose one of ours or use your own.'}</span>
    {cur?.missing?.length?<p className="vs-warn"><UiIcon name="alert" size={15}/><span>It can blink and talk once these layers are added: {cur.missing.map(partWords).join(', ')}.</span></p>:null}
    <span className="av-actions"><button type="button" className="primary" disabled={!!busy} onClick={()=>setGallery(true)}>{busy||'Change…'}</button>
     {cur?.kind==='layers'&&<button type="button" aria-pressed={trying} onClick={()=>setTrying(v=>!v)}>{trying?'Stop':'Try talking'}</button>}</span>
    {cur?.kind==='layers'&&(()=>{const now=st?.view??'half',views:AvatarView[]=cur.info?.framing==='full-body'||cur.info?.views?.full||now==='full'?['head','half','full']:['head','half'];
     return <span className="av-show"><span className="vs-label">Show</span><span className="segmented" role="radiogroup" aria-label="How much of the avatar shows">{views.map(v=><button key={v} type="button" role="radio" aria-checked={now===v} disabled={!!busy} title={v==='full'?'The whole body':v==='half'?'Half the body':'The face'} onClick={()=>now!==v&&showAs(agent,v,now)}>{VIEW_WORDS[v]}</button>)}</span></span>;})()}
    {drag&&<p className="av-drop-hint"><UiIcon name="upload" size={16}/>Drop to use this file</p>}
    {versions&&st&&st.versions.length>0&&<><span className="vs-label av-vtitle"><UiIcon name="history" size={13}/>Versions<span className="vs-push"><IconButton icon="close" label="Hide versions" onClick={()=>setVersions(false)}/></span></span>
     <div className="av-versions" role="listbox" aria-label="Versions">{st.versions.map(v=><button type="button" role="option" key={v.id} className="av-version" aria-selected={picked===v.id} onClick={()=>setPicked(v.id)} onDoubleClick={()=>st.current?.id!==v.id&&use(agent,v)} onContextMenu={e=>{setPicked(v.id);menu.at(e,versionItems(agent,v));}}>
      <Face client={client} agent={agent} version={v} size={30}/><span className="vs-voice-text"><span dir="auto">{v.label}</span><small>{avatarKindWords(v)} · {when(v.createdAt)}</small></span>{st.current?.id===v.id&&<span className="vs-pill">In use</span>}</button>)}</div>
     {pickedV&&st.current?.id!==pickedV.id&&<span className="av-version-actions"><button type="button" className="primary" disabled={!!busy} onClick={()=>use(agent,pickedV)}><UiIcon name="history" size={14}/>Use this version</button><IconButton icon="trash" label="Forget this version" danger onClick={()=>forget(agent,pickedV)}/></span>}</>}
   </>:<p className="vs-muted">Choose an agent to give it an avatar.</p>}</aside>
  </div>
  <input ref={file} type="file" hidden aria-label="Choose an avatar file" accept={AVATAR_FILE_ACCEPT} onChange={e=>{const fs=[...(e.target.files??[])];e.target.value='';setFailure('');if(agent)chooseFiles(agent,fs);}}/>
  <input ref={picture} type="file" hidden aria-label="Choose a picture" accept={PICTURE_ACCEPT} onChange={e=>{const fs=[...(e.target.files??[])];e.target.value='';setFailure('');if(agent)chooseFiles(agent,fs);}}/>
  <input ref={model} type="file" hidden aria-label="Choose a 3D model" accept={MODEL_ACCEPT} onChange={e=>{const fs=[...(e.target.files??[])];e.target.value='';setFailure('');if(agent)chooseFiles(agent,fs);}}/>
  <input ref={folder} type="file" hidden aria-label="Choose a layer folder" multiple {...{webkitdirectory:''} as Record<string,string>} onChange={e=>{const fs=[...(e.target.files??[])];e.target.value='';setFailure('');if(agent)chooseLayers(agent,fs);}}/>
  {failure&&<p className="vs-failure" role="alert">{failure}</p>}
  {gallery&&agent&&<AvatarGallery client={client} agentName={agent.name} current={cur?.info?.source??null} busy={busy} initialSide={cur?.kind==='model'?'3d':'2d'} onPick={x=>pickFromGallery(agent,x)} onOwnFile={()=>{setGallery(false);setUploading(true);}} onMakeOwn={onOpenChat?()=>makeOwn(agent):undefined} onEditInGenVR={onOpenGenvr?()=>{setGallery(false);onOpenGenvr();}:undefined} onClose={()=>setGallery(false)}/>}
  {uploading&&agent&&<UploadSheet onFiles={fs=>{setFailure('');chooseFiles(agent,fs);}} onPicture={()=>picture.current?.click()} onFolder={()=>folder.current?.click()} onModel={()=>model.current?.click()} onMakeOwn={onOpenChat?()=>{setUploading(false);makeOwn(agent);}:undefined} onClose={()=>setUploading(false)}/>}
  {stage&&agent&&<AvatarStage client={client} agentId={agent.id} name={agent.name} onClose={()=>setStage(false)}/>}
  <ContextMenu menu={menu.menu} onClose={menu.close}/>
  <Notice toast={toast} onUndo={()=>{const t=toast?.then;setToast(null);t?.();}} onDone={id=>setToast(t=>t?.id===id?null:t)}/>
 </div>;
}

const covers=new Map<string,string>();
/** GenVR's own body pictures, served with GenVR (AV17); bodies without one show the cube. */
const GENVR_COVERS:Record<string,string>={'anime-boy':'/genvr/dist/studio-assets/bodies/anime-boy.webp',warrior:'/genvr/dist/studio-assets/bodies/warrior.webp'};
function Cover({client,item}:{client:SessionClient;item:LibraryAvatar}){
 const id=item.id,builtIn=!!item.body,[src,setSrc]=useState(builtIn?GENVR_COVERS[item.body!]??'':covers.get(id)??''),[broken,setBroken]=useState(false);
 useEffect(()=>{let alive=true;if(builtIn)return;if(covers.has(id)){setSrc(covers.get(id)!);return;}
  void client.request({method:'GET',path:`/api/avatar-library/${encodeURIComponent(id)}/cover`} as never).then(r=>{const b=r.body as {type?:string;data?:string};if(alive&&r.status===200&&b?.data&&b.type){const url=`data:${b.type};base64,${b.data}`;if(covers.size>300)covers.clear();covers.set(id,url);setSrc(url);}}).catch(()=>{});
  return()=>{alive=false;};},[client,id,builtIn]);
 return src&&!broken?<img className="avg-cover" src={src} alt="" draggable={false} onError={()=>setBroken(true)}/>:<span className="avg-cover avg-cover-empty"><UiIcon name={item.type==='3d'?'cube':'person'} size={28}/></span>;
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
const GROUPS:Record<AvatarSide,{name:string;note:string}[]>={'2d':[{name:'Yours',note:''},{name:'Ready-made',note:'from the Store'}],'3d':[{name:'Yours',note:''},{name:'Pixel 3D',note:'GenVR’s block bodies'},{name:'Smooth 3D',note:'GenVR bodies'}]};
/** The short card line (AV17): "Painted · full body", "GLB model · yours", "Pixel 3D · GenVR body". */
export function cardLine(x:LibraryAvatar&{own?:boolean;format?:string;body?:string}){
 if(x.body)return `${STYLE_WORDS[x.style]?.replace(/ 3D$/,'')??x.style} 3D · GenVR body`;
 if(x.own)return x.type==='3d'?`${x.format??'GLB'} model · yours`:[x.type==='2d-picture'?'Picture':'Layers',FRAMING_WORDS[x.framing],'yours'].filter(Boolean).join(' · ');
 return [(STYLE_WORDS[x.style]??x.style).replace(/ 3D$/,''),FRAMING_WORDS[x.framing]].filter(Boolean).join(' · ');
}
/** AV12 + AV17: our avatars and yours, 2D and 3D; one main button. */
export function AvatarGallery({client,agentName,current,busy,initialSide='2d',onPick,onOwnFile,onMakeOwn,onEditInGenVR,onClose}:{client:SessionClient;agentName:string;current:string|null;busy:string;initialSide?:AvatarSide;onPick:(x:LibraryAvatar)=>void;/** AV17: opens the Upload sheet. */onOwnFile:()=>void;/** AV15: opens our chat with the Avatar designer. */onMakeOwn?:()=>void;/** AV17: opens GenVR's Avatar tab. */onEditInGenVR?:(x:LibraryAvatar)=>void;onClose:()=>void}){
 const [items,setItems]=useState<LibraryAvatar[]|null>(null),[failed,setFailed]=useState(false),[chosen,setChosen]=useState(current??''),[search,setSearch]=useState('');
 const [side,setSide]=useState<AvatarSide>(initialSide),[filter,setFilter]=useState<Filter>(NO_FILTER);
 const menu=useMenu();
 useEffect(()=>{let alive=true;void client.request({method:'GET',path:'/api/avatar-library'} as never).then(r=>{if(!alive)return;if(r.status!==200){setFailed(true);setItems([]);return;}setItems(((r.body as {avatars?:LibraryAvatar[]})?.avatars??[]));}).catch(()=>{if(alive){setFailed(true);setItems([]);}});return()=>{alive=false;};},[client]);
 useEffect(()=>{const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!menu.menu){e.preventDefault();onClose();}};window.addEventListener('keydown',esc);return()=>window.removeEventListener('keydown',esc);},[onClose,menu.menu]);
 const q=search.trim().toLowerCase();
 const shown=(items??[]).filter(x=>avatarGroup(x).side===side&&(!filter.who||x.gender===filter.who)&&(!filter.style||x.style===filter.style)&&(!filter.body||x.framing===filter.body)&&(!q||x.name.toLowerCase().includes(q)));
 const pick=shown.find(x=>x.id===chosen)??null;
 const filtered=!!(filter.who||filter.style||filter.body);
 const opt=(key:keyof Filter,value:string,label:string):MenuItem=>({label,checked:filter[key]===value,run:()=>setFilter(f=>({...f,[key]:value}))});
 const filterItems:MenuItem[]=[opt('who','','Everyone'),opt('who','girl','Women'),opt('who','boy','Men'),'sep',opt('style','','All styles'),opt('style','painted-3d','Painted'),opt('style','anime','Anime'),opt('style','realistic','Realistic'),opt('style','pixel','Pixel'),'sep',opt('body','','Any body'),opt('body','head','Head only'),opt('body','half-body','Half body'),opt('body','full-body','Full body')];
 const order=(x:LibraryAvatar)=>x.body?GENVR_BODIES.indexOf(x.body):-1;
 const groups=GROUPS[side].map(g=>({...g,items:shown.filter(x=>avatarGroup(x).group===g.name).sort((x,y)=>order(x)-order(y))})).filter(g=>g.items.length);
 const card=(x:LibraryAvatar)=><button type="button" role="option" key={x.id} className="avg-card" aria-selected={chosen===x.id} disabled={!x.usable} title={x.usable?x.summary||x.name:'Can’t be used yet'} onClick={()=>setChosen(x.id)} onDoubleClick={()=>x.usable&&onPick(x)}>
  <Cover client={client} item={x}/>
  <span className="avg-name"><b dir="auto" title={x.name}>{x.name}</b>{x.type==='3d'&&<small className="avg-3d" title="GenVR draws it">3D</small>}</span>
  <small className="avg-meta">{cardLine(x)}</small>
  {current===x.id&&<small className="avg-in-use">In use</small>}
  {x.store&&<span className="avg-store" title="From the Girru Store: downloaded when you use it" aria-label="From the Girru Store, downloaded when you use it"><UiIcon name="download" size={13}/></span>}</button>;
 return <div className="avg-scrim" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <div className="avg" role="dialog" aria-modal="true" aria-label={`Choose an avatar for ${agentName}`}>
   <header className="avg-head"><b>Choose an avatar for <bdi>{agentName}</bdi></b>
    <span className="dk-segmented avg-side" role="group" aria-label="2D or 3D">{(['2d','3d'] as const).map(v=><button key={v} type="button" aria-pressed={side===v} onClick={()=>{setSide(v);setChosen('');}}>{v.toUpperCase()}</button>)}</span>
    <label className="avg-search"><UiIcon name="search" size={14}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search avatars" aria-label="Search avatars"/></label>
    <IconButton icon="filter" label={filtered?'Filter (on)':'Filter'} pressed={filtered} onClick={e=>menu.at(e,filterItems)}/>
    <IconButton icon="close" label="Close (Esc)" onClick={()=>onClose()}/></header>
   <div className="avg-grid" role="listbox" aria-label="Avatars">
    {items===null?<p className="vs-muted">Reading the avatars…</p>
     :!shown.length?(side==='3d'&&!filtered&&!q?<div className="avg-empty"><UiIcon name="cube" size={26}/><b>No 3D avatars yet.</b><span>Upload a GLB or VRM file, or use a GenVR body from the GenVR page.</span><button type="button" onClick={onOwnFile}><UiIcon name="upload" size={14}/>Upload…</button></div>
      :!items.length?<div className="avg-empty"><UiIcon name="store" size={26}/><b>{failed?'The avatars could not be read.':'No avatars here yet.'}</b><span>Our own avatars come from the Girru Store. You can upload your own now.</span><button type="button" onClick={onOwnFile}><UiIcon name="upload" size={14}/>Upload…</button></div>
      :<p className="vs-muted">No avatar matches these filters.</p>)
     :groups.map(g=><section key={g.name} className="avg-group" aria-label={g.name}><h4 className="avg-group-title">{g.name}{g.note&&<small>{g.note}</small>}</h4><div className="avg-group-grid">{g.items.map(card)}</div></section>)}
   </div>
   <footer className="avg-foot"><span className="vs-muted">{side==='3d'?'GenVR draws 3D avatars. Picked avatars are used at once; Undo brings the old one back.':'Picked avatars are used at once; Undo brings the old one back.'}</span>
    {side==='2d'&&onMakeOwn&&<button type="button" className="link-button avg-make" title="Make your own avatar from a photo, in chat" disabled={!!busy} onClick={onMakeOwn}><UiIcon name="sparkle" size={13}/>Make your own…</button>}
    {side==='3d'&&onEditInGenVR&&<button type="button" className="avg-edit" title="Open GenVR’s Avatar tab on this character" disabled={!pick||pick.type!=='3d'} onClick={()=>pick&&onEditInGenVR(pick)}><UiIcon name="pencil" size={13}/>Edit in GenVR…</button>}
    <button type="button" className="avg-upload" title="Upload a picture, a layer folder or a 3D model" onClick={onOwnFile}><UiIcon name="upload" size={14}/>Upload…</button>
    <button type="button" className="primary" disabled={!pick||!pick.usable||!!busy} onClick={()=>pick&&onPick(pick)}>{busy||'Use this avatar'}</button></footer>
  </div>
  <ContextMenu menu={menu.menu} onClose={menu.close}/>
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
  <div className="avu" role="dialog" aria-modal="true" aria-label="Upload an avatar">
   <header className="avu-head"><b>Upload an avatar</b><IconButton icon="close" label="Close (Esc)" onClick={()=>onClose()}/></header>
   <div className="avu-drop" data-over={over||undefined} onDragOver={e=>{e.preventDefault();setOver(true);}} onDragLeave={()=>setOver(false)} onDrop={e=>{e.preventDefault();setOver(false);void droppedFiles(e).then(onFiles);}}>
    <span className="avu-drop-icon"><UiIcon name="upload" size={30}/></span><b>Drop a file or a folder here</b><small>Girru puts it in 2D or 3D by itself</small>
    <button type="button" onClick={onPicture}><UiIcon name="upload" size={14}/>Choose a file…</button></div>
   <div className="avu-tiles">{tile('image','Picture','PNG, JPG, WebP',onPicture)}{tile('layers','Layer folder','our moving kit',onFolder)}{tile('cube','3D model','GLB, VRM',onModel)}{onMakeOwn&&tile('sparkle','Make your own','from a photo, in chat',onMakeOwn)}</div>
  </div>
 </div>;
}
