// AVATAR-01 (boards AV8–AV9): Settings › Voice and avatar. The voice is first (it opens the
// Voice page), then every agent with its avatar. Select an agent: its avatar, its versions and
// "Add from a file" show on the right. A file can be one 2D picture, a folder of 2D layers or a
// 3D model (GLB, VRM). Every upload is a new version; changes have Undo.
import {useCallback,useEffect,useRef,useState} from 'react';
import type {DragEvent} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {Avatar,ContextMenu,IconButton,Notice,useMenu} from './desktop-ui';
import type {MenuItem} from './desktop-ui';
import {VoiceSettings} from './VoiceSettings';
import {AvatarFace,avatarChanged} from './AvatarFace';
import {avatarPath,AVATAR_LAYERS,AVATAR_LAYER_BYTES,AVATAR_LAYER_SET_BYTES,AVATAR_MODEL_BYTES,AVATAR_PICTURE_BYTES} from './agent-avatar-contract.js';

type Kind='picture'|'layers'|'model';
export type AvatarVersion={id:string;kind:Kind;label:string;createdAt:string|null;bytes:number;format:string;parts?:string[];missing?:string[]};
type Status={current:AvatarVersion|null;versions:AvatarVersion[];forgotten:{id:string;label:string}[]};
type Agent={id:string;name:string};
type Toast={id:number;text:string;undo:boolean;then?:()=>void}|null;

/** Files a person may drop or choose for an avatar. */
export const AVATAR_FILE_ACCEPT='.png,.jpg,.jpeg,.webp,.glb,.vrm,image/png,image/jpeg,image/webp';
const MB=(n:number)=>`${Math.round(n/1024/1024*10)/10} MB`;
const encode=async(blob:Blob)=>{const bytes=new Uint8Array(await blob.arrayBuffer());let data='';for(let i=0;i<bytes.length;i+=0x8000)data+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(data);};
/** Plain words for the kind of an avatar. */
export function avatarKindWords(v:Pick<AvatarVersion,'kind'|'format'>){return v.kind==='model'?`3D model · ${v.format||'GLB'}`:v.kind==='layers'?'2D layers':'2D picture';}
const partWords=(p:string)=>p.replace(/_/g,' ');
/** What a dropped or chosen file is, by its name; the backend checks the bytes again. */
export function fileKind(name:string):'picture'|'model'|null{return /\.(png|jpe?g|webp)$/i.test(name)?'picture':/\.(glb|vrm)$/i.test(name)?'model':null;}
const ERRORS:Record<string,string>={not_a_picture:'Only PNG, JPEG and WebP pictures can be used.',not_a_model:'Only GLB and VRM files can be used as a 3D model.',too_large:'This file is too large.',layer_not_transparent:'Layers must be PNG or WebP pictures.',no_known_layers:'None of the pictures in this folder is named like a part (face, body, eyes_open, mouth_open …).',duplicate_part:'Two pictures in this folder are the same part.',too_many_layers:`A layer set can have up to ${AVATAR_LAYERS} pictures.`,too_many_versions:'Forget some older versions first.'};
const when=(iso:string|null)=>{if(!iso)return '';const d=new Date(iso);if(Number.isNaN(d.getTime()))return '';const today=new Date();return d.toDateString()===today.toDateString()?d.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'}):d.toLocaleDateString(undefined,{day:'numeric',month:'short'});};

/** The face of an agent: its avatar picture when it has one, else its letter. */
function Face({client,agent,version,size}:{client:SessionClient;agent:Agent;version:AvatarVersion|null;size:number}){
 const src=usePicture(client,agent.id,version);
 if(version?.kind==='model')return <span className="av-face av-face-3d" style={{inlineSize:size,blockSize:size}} title="3D model"><UiIcon name="cube" size={Math.round(size*0.5)}/></span>;
 return src?<img className="av-face" src={src} alt="" style={{inlineSize:size,blockSize:size}}/>:<Avatar name={agent.name} size={size}/>;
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

export function VoiceAndAvatar({client}:{client:SessionClient}){
 const [view,setView]=useState<'home'|'voice'>('home');
 if(view==='voice')return <div className="av-voice"><button type="button" className="link-button av-back" onClick={()=>setView('home')}><UiIcon name="chevron-left" size={13}/>Voice and avatar</button><VoiceSettings client={client}/></div>;
 return <AvatarHome client={client} onVoice={()=>setView('voice')}/>;
}

function AvatarHome({client,onVoice}:{client:SessionClient;onVoice:()=>void}){
 const [agents,setAgents]=useState<Agent[]|null>(null),[status,setStatus]=useState<Record<string,Status>>({}),[selected,setSelected]=useState('');
 const [busy,setBusy]=useState(''),[trying,setTrying]=useState(false),[failure,setFailure]=useState(''),[toast,setToast]=useState<Toast>(null),[drag,setDrag]=useState(false),[picked,setPicked]=useState('');
 const alive=useRef(true),file=useRef<HTMLInputElement>(null),folder=useRef<HTMLInputElement>(null),list=useRef<HTMLDivElement>(null);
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
 async function upload(a:Agent,body:Record<string,unknown>,name:string){
  const r=await call(a.id,{action:'add',...body});const v=r.version as AvatarVersion|undefined;
  const missing=v?.missing?.length?` It can blink and talk once these are added: ${v.missing.map(partWords).join(', ')}.`:'';
  say(`${a.name} now uses ${name}.${missing}`,undoTo(a,(r.previous as string|null)??null));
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
  const pics=files.filter(f=>/\.(png|webp)$/i.test(f.name)&&!f.name.startsWith('.'));
  if(!pics.length){setFailure('This folder has no PNG or WebP layers.');return;}
  if(pics.length>AVATAR_LAYERS){setFailure(`A layer set can have up to ${AVATAR_LAYERS} pictures.`);return;}
  if(pics.some(f=>f.size>AVATAR_LAYER_BYTES)){setFailure(`Each layer can be up to ${MB(AVATAR_LAYER_BYTES)}.`);return;}
  if(pics.reduce((n,f)=>n+f.size,0)>AVATAR_LAYER_SET_BYTES){setFailure(`A layer set can be up to ${MB(AVATAR_LAYER_SET_BYTES)}.`);return;}
  const dir=((pics[0] as File&{webkitRelativePath?:string}).webkitRelativePath||'').split('/')[0]||'Layer set';
  void act('Adding…',async()=>{await upload(a,{kind:'layers',label:dir.slice(0,80),layers:await Promise.all(pics.map(async f=>({name:f.name.slice(0,200),data:await encode(f)})))},dir);});
 }
 const use=(a:Agent,v:AvatarVersion)=>void act('Changing…',async()=>{const r=await call(a.id,{action:'use',version:v.id});say(`${a.name} uses “${v.label}” again`,undoTo(a,(r.previous as string|null)??null));});
 const remove=(a:Agent)=>void act('Removing…',async()=>{const r=await call(a.id,{action:'remove'});say(`${a.name} shows its letter again`,undoTo(a,(r.previous as string|null)??null));});
 const forget=(a:Agent,v:AvatarVersion)=>void act('Forgetting…',async()=>{const r=await call(a.id,{action:'forget',version:v.id});const was=r.wasInUse===true;
  say(`“${v.label}” forgotten`,()=>void act('Undoing…',async()=>{await call(a.id,{action:'bring_back',version:v.id});if(was)await call(a.id,{action:'use',version:v.id});}));setPicked('');});
 const agentItems=(a:Agent):MenuItem[]=>[{label:'Add from a file…',icon:'upload',run:()=>{setSelected(a.id);file.current?.click();}},{label:'Add a layer folder…',icon:'layers',run:()=>{setSelected(a.id);folder.current?.click();}},'sep',{label:'Remove the avatar',icon:'close',disabled:!status[a.id]?.current,run:()=>remove(a)}];
 const versionItems=(a:Agent,v:AvatarVersion):MenuItem[]=>[{label:'Use this version',icon:'check',disabled:st?.current?.id===v.id,run:()=>use(a,v)},'sep',{label:'Forget',icon:'trash',danger:true,run:()=>forget(a,v)}];
 function listKeys(e:React.KeyboardEvent){if(!agents?.length||!['ArrowDown','ArrowUp'].includes(e.key))return;e.preventDefault();const i=agents.findIndex(a=>a.id===selected),n=agents[Math.max(0,Math.min(agents.length-1,i+(e.key==='ArrowDown'?1:-1)))];setSelected(n.id);setPicked('');list.current?.querySelector<HTMLButtonElement>(`[data-id="${CSS.escape(n.id)}"]`)?.focus();}
 const onDrop=(e:DragEvent)=>{e.preventDefault();setDrag(false);if(agent)chooseFiles(agent,[...e.dataTransfer.files]);};
 const sub=(a:Agent)=>{const s=status[a.id];if(!s)return 'Checking…';if(!s.current)return 'No avatar yet';const n=s.versions.length-s.versions.findIndex(v=>v.id===s.current!.id);return `${avatarKindWords(s.current)} · version ${n}`;};
 const pickedV=st?.versions.find(v=>v.id===picked)??null;

 return <div className="voice-settings vs av" aria-label="Voice and avatar">
  <section className="av-group" aria-label="Voice"><h3 className="av-title">Voice</h3>
   <button type="button" className="av-voice-row" onClick={onVoice}><UiIcon name="speaker" size={16}/><span>Voices, engines and languages</span><UiIcon name="chevron" size={13}/></button></section>
  <div className="vs-split av-split">
   <main className="vs-main av-main"><h3 className="av-title">Avatars</h3>
    <div className="vs-list av-list" ref={list} role="listbox" aria-label="Agents and their avatars" onKeyDown={listKeys}>
     {agents===null?<p className="vs-muted vs-pad">Reading your agents…</p>:agents.length===0?<p className="vs-muted vs-pad">No agents yet.</p>:agents.map(a=><button type="button" role="option" key={a.id} data-id={a.id} className="vs-voice av-agent" aria-selected={selected===a.id} tabIndex={selected===a.id?0:-1} onClick={()=>{setSelected(a.id);setPicked('');setTrying(false);}} onContextMenu={e=>{setSelected(a.id);menu.at(e,agentItems(a));}}>
      <Face client={client} agent={a} version={status[a.id]?.current??null} size={34}/><span className="vs-voice-text"><span dir="auto">{a.name}</span><small>{sub(a)}</small></span></button>)}
    </div>
   </main>
   <aside className="vs-inspector av-inspector" aria-label="Selected agent's avatar" data-drag={drag||undefined} onDragOver={e=>{if(agent){e.preventDefault();setDrag(true);}}} onDragLeave={()=>setDrag(false)} onDrop={onDrop}>{agent?<>
    <div className="vs-insp-head"><Face client={client} agent={agent} version={st?.current??null} size={44}/><span className="vs-who"><b dir="auto">{agent.name}</b><small>{sub(agent)}</small></span><span className="vs-push"><IconButton icon="more" label="More" onClick={e=>menu.at(e,agentItems(agent))}/></span></div>
    {st?.current&&st.current.kind!=='model'&&<div className="av-preview" aria-label="Preview"><AvatarFace client={client} agentId={agent.id} name={agent.name} size={st.current.kind==='layers'?96:72} talking={trying?'preview':'quiet'} className="avatar-stage"/>
     <span className="vs-voice-text"><b>{st.current.kind==='layers'?'It blinks and talks':'Shown as it is'}</b><small>{st.current.kind==='layers'?'Its mouth follows its voice in chats and live talk.':'Add a layer set to make it blink and talk.'}</small>
      {st.current.kind==='layers'&&<button type="button" className="link-button" aria-pressed={trying} onClick={()=>setTrying(v=>!v)}>{trying?'Stop':'Try talking'}</button>}</span></div>}
    {st?.current?.missing?.length?<p className="vs-warn"><UiIcon name="alert" size={15}/><span>It can blink and talk once these layers are added: {st.current.missing.map(partWords).join(', ')}.</span></p>:null}
    <div className="av-drop" data-on={drag||undefined}><UiIcon name="upload" size={22}/><span>Drop a picture or a 3D file here</span>
     <span className="av-drop-actions"><button type="button" className="primary" disabled={!!busy} onClick={()=>file.current?.click()}>{busy||'Add from a file…'}</button><button type="button" disabled={!!busy} onClick={()=>folder.current?.click()}>Add a layer folder…</button></span></div>
    <ul className="av-kinds">{([['image','One 2D picture','PNG, JPEG or WebP, up to 2.5 MB. Used as it is.'],['layers','A 2D layer set','A folder of PNG layers named like face, body, eyes_open, mouth_open. It can blink and talk.'],['cube','A 3D model','GLB or VRM, up to 20 MB. Shared with GenVR worlds and games.']] as [UiIconName,string,string][]).map(([i,t,d])=><li key={t}><UiIcon name={i} size={15}/><span><b>{t}</b><small>{d}</small></span></li>)}</ul>
    {st&&st.versions.length>0&&<><span className="vs-label av-vtitle"><UiIcon name="history" size={13}/>Versions</span>
     <div className="av-versions" role="listbox" aria-label="Versions">{st.versions.map(v=><button type="button" role="option" key={v.id} className="av-version" aria-selected={picked===v.id} onClick={()=>setPicked(v.id)} onDoubleClick={()=>st.current?.id!==v.id&&use(agent,v)} onContextMenu={e=>{setPicked(v.id);menu.at(e,versionItems(agent,v));}}>
      <Face client={client} agent={agent} version={v} size={30}/><span className="vs-voice-text"><span dir="auto">{v.label}</span><small>{avatarKindWords(v)} · {when(v.createdAt)}</small></span>{st.current?.id===v.id&&<span className="vs-pill">In use</span>}</button>)}</div>
     {pickedV&&st.current?.id!==pickedV.id&&<span className="av-version-actions"><button type="button" className="primary" disabled={!!busy} onClick={()=>use(agent,pickedV)}><UiIcon name="history" size={14}/>Use this version</button><IconButton icon="trash" label="Forget this version" danger onClick={()=>forget(agent,pickedV)}/></span>}</>}
    <small className="vs-muted">Files stay on this computer. Each one becomes a new version, and you can go back to any version.</small>
   </>:<p className="vs-muted">Choose an agent to give it an avatar.</p>}</aside>
  </div>
  <input ref={file} type="file" hidden aria-label="Choose an avatar file" accept={AVATAR_FILE_ACCEPT} onChange={e=>{const fs=[...(e.target.files??[])];e.target.value='';setFailure('');if(agent)chooseFiles(agent,fs);}}/>
  <input ref={folder} type="file" hidden aria-label="Choose a layer folder" multiple {...{webkitdirectory:''} as Record<string,string>} onChange={e=>{const fs=[...(e.target.files??[])];e.target.value='';setFailure('');if(agent)chooseLayers(agent,fs);}}/>
  {failure&&<p className="vs-failure" role="alert">{failure}</p>}
  <ContextMenu menu={menu.menu} onClose={menu.close}/>
  <Notice toast={toast} onUndo={()=>{const t=toast?.then;setToast(null);t?.();}} onDone={id=>setToast(t=>t?.id===id?null:t)}/>
 </div>;
}
