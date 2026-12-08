// AVATAR-01 (boards AV8–AV9, AV12 approved by the owner 2026-12-06): Settings › Avatar. Every agent
// shows its face. Select one: its avatar shows large with one main action, Change…, which opens our
// avatar gallery (from the Girru Store); picking one makes it the agent's avatar at once, with Undo.
// Your own file (a 2D picture, a folder of 2D layers or a 3D model) and the versions are in ⋯.
// AV15 (AVATAR-MAKE-01): “Make your own…” opens our normal chat with the Avatar designer skill and Codex chosen.
// The voice has its own page (Settings › Voice).
import {useCallback,useEffect,useRef,useState} from 'react';
import type {DragEvent} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import {Avatar,ContextMenu,IconButton,Notice,useMenu} from './desktop-ui';
import type {MenuItem} from './desktop-ui';
import {AvatarFace,avatarChanged} from './AvatarFace';
import type {AvatarView} from './AvatarFace';
import {AvatarStage} from './AvatarStage';
import {avatarPath,AVATAR_EXPRESSIONS,AVATAR_LAYERS,AVATAR_LAYER_BYTES,AVATAR_LAYER_SET_BYTES,AVATAR_MODEL_BYTES,AVATAR_PICTURE_BYTES} from './agent-avatar-contract.js';
import { tr, trn } from './i18n';

type Kind='picture'|'layers'|'model';
export type AvatarInfo={source:string;name:string;type:string;gender:string;framing:string;style:string;expressions:{id:string;label:string;talk:boolean}[];views?:Partial<Record<'head'|'half'|'full',{x:number;y:number;w:number;h:number}>>};
export type AvatarVersion={id:string;kind:Kind;label:string;createdAt:string|null;bytes:number;format:string;parts?:string[];missing?:string[];info?:AvatarInfo};
export type LibraryAvatar={id:string;name:string;summary:string;type:string;gender:string;framing:string;style:string;expressions:{id:string;label:string;talk:boolean}[];usable:boolean;store?:boolean};
/** A layer kit that talks with frames of its own talking video (AVATAR-TALK-RUNTIME-01). */
export const talksFromTake=(v:{kind:string;parts?:string[]}|null|undefined)=>!!v&&v.kind==='layers'&&['talk_rest','talk_mouths','talk'].every(p=>v.parts?.includes(p));
export const TAKE_LINE='Talks with frames from its video';
type Status={current:AvatarVersion|null;view?:AvatarView;versions:AvatarVersion[];forgotten:{id:string;label:string}[]};
type Agent={id:string;name:string};
type Toast={id:number;text:string;undo:boolean;then?:()=>void}|null;

/** Files a person may drop or choose for an avatar. */
export const AVATAR_FILE_ACCEPT='.png,.jpg,.jpeg,.webp,.glb,.vrm,image/png,image/jpeg,image/webp';
const MB=(n:number)=>`${Math.round(n/1024/1024*10)/10} MB`;
const encode=async(blob:Blob)=>{const bytes=new Uint8Array(await blob.arrayBuffer());let data='';for(let i=0;i<bytes.length;i+=0x8000)data+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(data);};
/** Plain words for the kind of an avatar. */
export function avatarKindWords(v:Pick<AvatarVersion,'kind'|'format'>){return v.kind==='model'?tr('avatar.kind3dModel',{format:v.format||'GLB'}):v.kind==='layers'?tr('avatar.n2dLayers'):tr('avatar.kind2dPicture');}
const partWords=(p:string)=>p.replace(/_/g,' ');
/** What a dropped or chosen file is, by its name; the backend checks the bytes again. */
export function fileKind(name:string):'picture'|'model'|null{return /\.(png|jpe?g|webp)$/i.test(name)?'picture':/\.(glb|vrm)$/i.test(name)?'model':null;}
// Getters: the words are read when shown, in the chosen language.
const ERRORS:Record<string,string>={get store_unavailable(){return tr('avatar.errStoreUnavailable');},get not_a_picture(){return tr('avatar.errNotAPicture');},get not_a_model(){return tr('avatar.errNotAModel');},get too_large(){return tr('avatar.errTooLarge');},get layer_not_transparent(){return tr('avatar.errLayerNotTransparent');},get no_known_layers(){return tr('avatar.errNoKnownLayers');},get duplicate_part(){return tr('avatar.errDuplicatePart');},get too_many_layers(){return tr('avatar.layerSetUpToPictures',{max:String(AVATAR_LAYERS)});},get too_many_versions(){return tr('avatar.errTooManyVersions');},get not_usable_yet(){return tr('avatar.errNotUsableYet');},get no_avatar(){return tr('avatar.errNoAvatar');}};
const when=(iso:string|null)=>{if(!iso)return '';const d=new Date(iso);if(Number.isNaN(d.getTime()))return '';const today=new Date();return d.toDateString()===today.toDateString()?d.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'}):d.toLocaleDateString(undefined,{day:'numeric',month:'short'});};

/** The face of an agent: its avatar picture when it has one, else its letter. */
function Face({client,agent,version,size}:{client:SessionClient;agent:Agent;version:AvatarVersion|null;size:number}){
 const src=usePicture(client,agent.id,version);
 if(version?.kind==='model')return <span className="av-face av-face-3d" style={{inlineSize:size,blockSize:size}} title={tr('avatar.n3dModel')}><UiIcon name="cube" size={Math.round(size*0.5)}/></span>;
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
export const GENDER_WORDS:Record<string,string>={get girl(){return tr('avatar.genderGirl');},get boy(){return tr('avatar.genderBoy');},none:''};
export const FRAMING_WORDS:Record<string,string>={get 'full-body'(){return tr('avatar.framingFullBody');},get 'half-body'(){return tr('avatar.framingHalfBody');},get head(){return tr('avatar.framingHead');}};
export const STYLE_WORDS:Record<string,string>={get 'painted-3d'(){return tr('avatar.stylePainted3d');},get 'anime'(){return tr('avatar.styleAnime');},get 'flat-2d'(){return tr('avatar.styleFlat2d');},get 'realistic'(){return tr('avatar.styleRealistic');},get 'pixel'(){return tr('avatar.stylePixel');}};
const expressionCount=(n:number)=>tr('avatar.expressionCount',{count:n});
/** "girl · half body · 6 expressions" */
export function avatarLine(x:{gender:string;framing:string;expressions:unknown[]}){return [GENDER_WORDS[x.gender],FRAMING_WORDS[x.framing],expressionCount(x.expressions.length)].filter(Boolean).join(' · ');}

/** Settings › Avatar (AV12). */
export function AvatarPage({client,onOpenChat}:{client:SessionClient;/** AV15: open a chat in Chat (Make your own…). */onOpenChat?:(conversationId:string)=>void}){
 const [agents,setAgents]=useState<Agent[]|null>(null),[status,setStatus]=useState<Record<string,Status>>({}),[selected,setSelected]=useState('');
 const [busy,setBusy]=useState(''),[trying,setTrying]=useState(false),[failure,setFailure]=useState(''),[toast,setToast]=useState<Toast>(null),[drag,setDrag]=useState(false),[picked,setPicked]=useState('');
 const [gallery,setGallery]=useState(false),[versions,setVersions]=useState(false),[stage,setStage]=useState(false);
 const alive=useRef(true),file=useRef<HTMLInputElement>(null),folder=useRef<HTMLInputElement>(null),list=useRef<HTMLDivElement>(null);
 const menu=useMenu();
 const say=(text:string,undo?:()=>void)=>setToast({id:Date.now(),text,undo:!!undo,then:undo});
 const call=useCallback(async(agentId:string,body?:unknown)=>{
  const r=await client.request((body?{method:'POST',path:avatarPath(agentId),body}:{method:'GET',path:avatarPath(agentId)}) as never);
  const b=(r.body??{}) as Record<string,unknown>;
  if(r.status!==200&&r.status!==201)throw Error(ERRORS[String(b.code)]??(typeof b.message==='string'?b.message:'The avatar could not be changed. Try again.'));
  const s=(('versions' in b)?b:b.status) as Status;if(alive.current)setStatus(m=>({...m,[agentId]:s}));if(body)avatarChanged(agentId);return b;
 },[client]);
 useEffect(()=>{alive.current=true;void (async()=>{try{const r=await client.request({method:'GET',path:'/api/agents'} as never);if(r.status!==200)throw Error();const rows=((r.body as {agents?:{id:string;name?:string;subAgentOf?:string|null}[]}).agents??[]).filter(a=>!a.subAgentOf&&a.id!=='small-local-agent').map(a=>({id:a.id,name:a.name||tr('avatar.agentFallback')}));if(!alive.current)return;setAgents(rows);setSelected(s=>s&&rows.some(a=>a.id===s)?s:rows[0]?.id??'');await Promise.all(rows.map(a=>call(a.id).catch(()=>null)));}catch{if(alive.current){setAgents([]);setFailure(tr('avatar.theAgentsCouldNotBeRead'));}}})();return()=>{alive.current=false;};},[client,call]);

 const agent=agents?.find(a=>a.id===selected)??null,st=agent?status[agent.id]:undefined;
 async function act(text:string,work:()=>Promise<void>){if(busy)return;setBusy(text);setFailure('');try{await work();}catch(e){if(alive.current)setFailure(e instanceof Error?e.message:tr('avatar.theAvatarCouldNotBeChanged'));}finally{if(alive.current)setBusy('');}}
 const undoTo=(a:Agent,previous:string|null)=>()=>void act(tr('avatar.undoing'),async()=>{await call(a.id,previous?{action:'use',version:previous}:{action:'remove'});});
 async function upload(a:Agent,body:Record<string,unknown>,name:string){
  const r=await call(a.id,{action:'add',...body});const v=r.version as AvatarVersion|undefined;
  const missing=v?.missing?.length?' '+tr('avatar.itCanBlinkAndTalkOnce',{parts:v.missing.map(partWords).join(', ')}):'';
  say(tr('avatar.nowUsesFile',{name:a.name,file:name})+missing,undoTo(a,(r.previous as string|null)??null));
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
 const VIEW_WORDS:Record<AvatarView,string>={head:tr('avatar.viewHead'),half:tr('avatar.viewHalf'),full:tr('avatar.viewFull')};
 const showAs=(a:Agent,v:AvatarView,before:AvatarView)=>void act(tr('avatar.changing'),async()=>{await call(a.id,{action:'view',view:v});say(v==='head'?tr('avatar.showsTheHead',{name:a.name}):v==='half'?tr('avatar.showsHalfTheBody',{name:a.name}):tr('avatar.showsTheWholeBody',{name:a.name}),()=>void act(tr('avatar.undoing'),async()=>{await call(a.id,{action:'view',view:before});}));});
 const use=(a:Agent,v:AvatarVersion)=>void act(tr('avatar.changing'),async()=>{const r=await call(a.id,{action:'use',version:v.id});say(tr('avatar.usesVersionAgain',{name:a.name,label:v.label}),undoTo(a,(r.previous as string|null)??null));});
 const remove=(a:Agent)=>void act(tr('avatar.removing'),async()=>{const r=await call(a.id,{action:'remove'});say(tr('avatar.showsItsLetterAgain',{name:a.name}),undoTo(a,(r.previous as string|null)??null));});
 const forget=(a:Agent,v:AvatarVersion)=>void act(tr('avatar.forgetting'),async()=>{const r=await call(a.id,{action:'forget',version:v.id});const was=r.wasInUse===true;
  say(tr('avatar.versionForgotten',{label:v.label}),()=>void act(tr('avatar.undoing'),async()=>{await call(a.id,{action:'bring_back',version:v.id});if(was)await call(a.id,{action:'use',version:v.id});}));setPicked('');});
 // AV15: a new normal chat "Avatar for <agent>" with the Avatar designer skill and Codex; the result is used at once, with Undo there.
 const makeOwn=(a:Agent)=>void act(tr('avatar.openingTheChat'),async()=>{const r=await client.request({method:'POST',path:avatarPath(a.id),body:{action:'design'}} as never);const id=(r.body as {conversation?:{id?:string}}|null)?.conversation?.id;
  if(r.status!==201||!id)throw Error(tr('avatar.theChatCouldNotBeOpened'));setGallery(false);onOpenChat?.(id);});
 const agentItems=(a:Agent):MenuItem[]=>[{label:tr('avatar.change'),icon:'person',run:()=>{setSelected(a.id);setGallery(true);}},...(onOpenChat?[{label:tr('avatar.makeYourOwn'),icon:'sparkle' as const,run:()=>{setSelected(a.id);makeOwn(a);}}]:[]),'sep',{label:tr('avatar.useMyOwnFile'),icon:'upload',run:()=>{setSelected(a.id);file.current?.click();}},{label:tr('avatar.useALayerFolder'),icon:'layers',run:()=>{setSelected(a.id);folder.current?.click();}},{label:tr('avatar.versions'),icon:'history',disabled:!status[a.id]?.versions.length,run:()=>{setSelected(a.id);setVersions(true);}},'sep',{label:tr('avatar.removeTheAvatar'),icon:'close',disabled:!status[a.id]?.current,run:()=>remove(a)}];
 const versionItems=(a:Agent,v:AvatarVersion):MenuItem[]=>[{label:tr('avatar.useThisVersion'),icon:'check',disabled:st?.current?.id===v.id,run:()=>use(a,v)},'sep',{label:tr('avatar.forget'),icon:'trash',danger:true,run:()=>forget(a,v)}];
 function listKeys(e:React.KeyboardEvent){if(!agents?.length||!['ArrowDown','ArrowUp'].includes(e.key))return;e.preventDefault();const i=agents.findIndex(a=>a.id===selected),n=agents[Math.max(0,Math.min(agents.length-1,i+(e.key==='ArrowDown'?1:-1)))];setSelected(n.id);setPicked('');setVersions(false);list.current?.querySelector<HTMLButtonElement>(`[data-id="${CSS.escape(n.id)}"]`)?.focus();}
 const onDrop=(e:DragEvent)=>{e.preventDefault();setDrag(false);if(agent)chooseFiles(agent,[...e.dataTransfer.files]);};
 const sub=(a:Agent)=>{const s=status[a.id];if(!s)return tr('avatar.checking');const c=s.current;if(!c)return tr('avatar.noAvatarYet');if(c.info)return `${c.info.name} · ${avatarLine(c.info)}`;
  const n=c.kind==='layers'?(c.parts??[]).filter(p=>AVATAR_EXPRESSIONS.includes(p)).length:0;return c.kind==='layers'?`${tr('avatar.n2dLayers')} · ${expressionCount(n)}`:avatarKindWords(c);};
 const pickedV=st?.versions.find(v=>v.id===picked)??null;
 const cur=st?.current??null;

 return <div className="voice-settings vs av av12" aria-label={tr('avatar.avatar')}>
  <div className="vs-split av-split">
   <main className="vs-main av-main"><h3 className="av-title">{tr('avatar.agents')}</h3>
    <div className="vs-list av-list" ref={list} role="listbox" aria-label={tr('avatar.agentsAndTheirAvatars')} onKeyDown={listKeys}>
     {agents===null?<p className="vs-muted vs-pad">{tr('avatar.readingYourAgents')}</p>:agents.length===0?<p className="vs-muted vs-pad">{tr('avatar.noAgentsYet')}</p>:agents.map(a=><div key={a.id} className="av-agent-row" data-selected={selected===a.id||undefined}><button type="button" role="option" data-id={a.id} className="vs-voice av-agent" aria-selected={selected===a.id} tabIndex={selected===a.id?0:-1} onClick={()=>{setSelected(a.id);setPicked('');setTrying(false);setVersions(false);}} onDoubleClick={()=>{setSelected(a.id);setGallery(true);}} onContextMenu={e=>{setSelected(a.id);menu.at(e,agentItems(a));}}>
      <Face client={client} agent={a} version={status[a.id]?.current??null} size={36}/><span className="vs-voice-text"><span dir="auto">{a.name}</span><small>{sub(a)}</small></span></button>
      {selected===a.id&&<button type="button" className="av-change" onClick={()=>setGallery(true)}>{tr('avatar.change2')}</button>}</div>)}
    </div>
   </main>
   <aside className="vs-inspector av-inspector" aria-label={tr('avatar.selectedAgentSAvatar')} data-drag={drag||undefined} onDragOver={e=>{if(agent){e.preventDefault();setDrag(true);}}} onDragLeave={()=>setDrag(false)} onDrop={onDrop}>{agent?<>
    <div className="vs-insp-head"><span className="vs-who"><b dir="auto">{agent.name}</b></span><span className="vs-push"><IconButton icon="more" label={tr('avatar.more')} onClick={e=>menu.at(e,agentItems(agent))}/></span></div>
    <button type="button" className="av-big" aria-label={tr('avatar.sFaceAndExpressions', { name: String(agent.name) })} title={tr('avatar.clickToSeeItsFace')} onClick={()=>setStage(true)}>
     {cur&&cur.kind!=='model'?<AvatarFace client={client} agentId={agent.id} name={agent.name} size={240} talking={trying?'preview':'quiet'} className="avatar-stage av-big-face"/>:<Face client={client} agent={agent} version={cur} size={120}/>}</button>
    <span className="av-line">{cur?<>{cur.info?avatarLine(cur.info):sub(agent)}{cur.info&&<><br/>{STYLE_WORDS[cur.info.style]??''}{cur.kind==='layers'&&!talksFromTake(cur)?tr('avatar.blinksAndTalks'):''}</>}{talksFromTake(cur)&&<><br/>{tr('avatar.takeLine')}</>}</>:tr('avatar.noAvatarYetChooseOne')}</span>
    {cur?.missing?.length?<p className="vs-warn"><UiIcon name="alert" size={15}/><span>{tr('avatar.itCanBlinkAndTalk')} {cur.missing.map(partWords).join(', ')}.</span></p>:null}
    <span className="av-actions"><button type="button" className="primary" disabled={!!busy} onClick={()=>setGallery(true)}>{busy||tr('avatar.change')}</button>
     {cur?.kind==='layers'&&<button type="button" aria-pressed={trying} onClick={()=>setTrying(v=>!v)}>{trying?tr('avatar.stop'):tr('avatar.tryTalking')}</button>}</span>
    {cur?.kind==='layers'&&(()=>{const now=st?.view??'half',views:AvatarView[]=cur.info?.framing==='full-body'||cur.info?.views?.full||now==='full'?['head','half','full']:['head','half'];
     return <span className="av-show"><span className="vs-label">{tr('avatar.show')}</span><span className="segmented" role="radiogroup" aria-label={tr('avatar.howMuchOfTheAvatar')}>{views.map(v=><button key={v} type="button" role="radio" aria-checked={now===v} disabled={!!busy} title={v==='full'?tr('avatar.theWholeBody'):v==='half'?tr('avatar.halfTheBody'):tr('avatar.theFace')} onClick={()=>now!==v&&showAs(agent,v,now)}>{VIEW_WORDS[v]}</button>)}</span></span>;})()}
    {drag&&<p className="av-drop-hint"><UiIcon name="upload" size={16}/>{tr('avatar.dropToUseThisFile')}</p>}
    {versions&&st&&st.versions.length>0&&<><span className="vs-label av-vtitle"><UiIcon name="history" size={13}/>{tr('avatar.versions2')}<span className="vs-push"><IconButton icon="close" label={tr('avatar.hideVersions')} onClick={()=>setVersions(false)}/></span></span>
     <div className="av-versions" role="listbox" aria-label={tr('avatar.versions2')}>{st.versions.map(v=><button type="button" role="option" key={v.id} className="av-version" aria-selected={picked===v.id} onClick={()=>setPicked(v.id)} onDoubleClick={()=>st.current?.id!==v.id&&use(agent,v)} onContextMenu={e=>{setPicked(v.id);menu.at(e,versionItems(agent,v));}}>
      <Face client={client} agent={agent} version={v} size={30}/><span className="vs-voice-text"><span dir="auto">{v.label}</span><small>{avatarKindWords(v)} · {when(v.createdAt)}</small></span>{st.current?.id===v.id&&<span className="vs-pill">{tr('avatar.inUse')}</span>}</button>)}</div>
     {pickedV&&st.current?.id!==pickedV.id&&<span className="av-version-actions"><button type="button" className="primary" disabled={!!busy} onClick={()=>use(agent,pickedV)}><UiIcon name="history" size={14}/>{tr('avatar.useThisVersion')}</button><IconButton icon="trash" label={tr('avatar.forgetThisVersion')} danger onClick={()=>forget(agent,pickedV)}/></span>}</>}
   </>:<p className="vs-muted">{tr('avatar.chooseAnAgentToGive')}</p>}</aside>
  </div>
  <input ref={file} type="file" hidden aria-label={tr('avatar.chooseAnAvatarFile')} accept={AVATAR_FILE_ACCEPT} onChange={e=>{const fs=[...(e.target.files??[])];e.target.value='';setFailure('');if(agent)chooseFiles(agent,fs);}}/>
  <input ref={folder} type="file" hidden aria-label={tr('avatar.chooseALayerFolder')} multiple {...{webkitdirectory:''} as Record<string,string>} onChange={e=>{const fs=[...(e.target.files??[])];e.target.value='';setFailure('');if(agent)chooseLayers(agent,fs);}}/>
  {failure&&<p className="vs-failure" role="alert">{failure}</p>}
  {gallery&&agent&&<AvatarGallery client={client} agentName={agent.name} current={cur?.info?.source??null} busy={busy} onPick={x=>pickFromGallery(agent,x)} onOwnFile={()=>{setGallery(false);file.current?.click();}} onMakeOwn={onOpenChat?()=>makeOwn(agent):undefined} onClose={()=>setGallery(false)}/>}
  {stage&&agent&&<AvatarStage client={client} agentId={agent.id} name={agent.name} onClose={()=>setStage(false)}/>}
  <ContextMenu menu={menu.menu} onClose={menu.close}/>
  <Notice toast={toast} onUndo={()=>{const t=toast?.then;setToast(null);t?.();}} onDone={id=>setToast(t=>t?.id===id?null:t)}/>
 </div>;
}

const covers=new Map<string,string>();
function Cover({client,id}:{client:SessionClient;id:string}){
 const [src,setSrc]=useState(covers.get(id)??'');
 useEffect(()=>{let alive=true;if(covers.has(id)){setSrc(covers.get(id)!);return;}
  void client.request({method:'GET',path:`/api/avatar-library/${encodeURIComponent(id)}/cover`} as never).then(r=>{const b=r.body as {type?:string;data?:string};if(alive&&r.status===200&&b?.data&&b.type){const url=`data:${b.type};base64,${b.data}`;if(covers.size>300)covers.clear();covers.set(id,url);setSrc(url);}}).catch(()=>{});
  return()=>{alive=false;};},[client,id]);
 return src?<img className="avg-cover" src={src} alt="" draggable={false}/>:<span className="avg-cover avg-cover-empty"><UiIcon name="person" size={28}/></span>;
}
type Filter={gender:string;framing:string;style:string};
/** AV12 a: our avatars from the Girru Store, with filters; one main button. */
export function AvatarGallery({client,agentName,current,busy,onPick,onOwnFile,onMakeOwn,onClose}:{client:SessionClient;agentName:string;current:string|null;busy:string;onPick:(x:LibraryAvatar)=>void;onOwnFile:()=>void;/** AV15: opens our chat with the Avatar designer. */onMakeOwn?:()=>void;onClose:()=>void}){
 const [items,setItems]=useState<LibraryAvatar[]|null>(null),[failed,setFailed]=useState(false),[chosen,setChosen]=useState(''),[search,setSearch]=useState('');
 const [filter,setFilter]=useState<Filter>({gender:'',framing:'',style:''});
 useEffect(()=>{let alive=true;void client.request({method:'GET',path:'/api/avatar-library'} as never).then(r=>{if(!alive)return;if(r.status!==200){setFailed(true);setItems([]);return;}setItems(((r.body as {avatars?:LibraryAvatar[]})?.avatars??[]));}).catch(()=>{if(alive){setFailed(true);setItems([]);}});return()=>{alive=false;};},[client]);
 useEffect(()=>{const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();onClose();}};window.addEventListener('keydown',esc);return()=>window.removeEventListener('keydown',esc);},[onClose]);
 const shown=(items??[]).filter(x=>(!filter.gender||x.gender===filter.gender)&&(!filter.framing||x.framing===filter.framing)&&(!filter.style||x.style===filter.style)&&(!search.trim()||x.name.toLowerCase().includes(search.trim().toLowerCase())));
 const styles=[...new Set((items??[]).map(x=>x.style))];
 const pick=shown.find(x=>x.id===chosen)??null;
 const chip=(key:keyof Filter,value:string,label:string)=><button type="button" key={key+value} className="avg-chip" aria-pressed={filter[key]===value} onClick={()=>setFilter(f=>({...f,[key]:f[key]===value?'':value}))}>{label}</button>;
 return <div className="avg-scrim" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <div className="avg" role="dialog" aria-modal="true" aria-label={tr('avatar.chooseAnAvatarFor', { agentName: String(agentName) })}>
   <header className="avg-head"><b>{trn('avatar.chooseAnAvatarFor2', { bdi: <bdi>{agentName}</bdi> })}</b>
    <label className="avg-search"><UiIcon name="search" size={14}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder={tr('avatar.searchAvatars')} aria-label={tr('avatar.searchAvatars')}/></label>
    <IconButton icon="close" label={tr('avatar.closeEsc')} onClick={()=>onClose()}/></header>
   {!!items?.length&&<div className="avg-filters" role="toolbar" aria-label={tr('avatar.filters')}>
    <button type="button" className="avg-chip" aria-pressed={!filter.gender&&!filter.framing&&!filter.style} onClick={()=>setFilter({gender:'',framing:'',style:''})}>{tr('avatar.all')}</button>
    {chip('gender','girl',tr('avatar.chipGirls'))}{chip('gender','boy',tr('avatar.chipBoys'))}<i className="avg-sep"/>
    {chip('framing','half-body',tr('avatar.chipHalfBody'))}{chip('framing','full-body',tr('avatar.chipFullBody'))}{chip('framing','head',tr('avatar.viewHead'))}{styles.length>1&&<i className="avg-sep"/>}
    {styles.length>1&&styles.map(s=>chip('style',s,STYLE_WORDS[s]??s))}</div>}
   <div className="avg-grid" role="listbox" aria-label={tr('avatar.avatars')}>
    {items===null?<p className="vs-muted">{tr('avatar.readingTheAvatars')}</p>
     :!items.length?<div className="avg-empty"><UiIcon name="store" size={26}/><b>{failed?tr('avatar.theAvatarsCouldNotBe'):tr('avatar.noAvatarsHereYet')}</b><span>{tr('avatar.ourOwnAvatarsComeFrom')}</span><button type="button" onClick={onOwnFile}>{tr('avatar.useMyOwnFile')}</button></div>
     :!shown.length?<p className="vs-muted">{tr('avatar.noAvatarMatchesTheseFilters')}</p>
     :shown.map(x=><button type="button" role="option" key={x.id} className="avg-card" aria-selected={chosen===x.id} disabled={!x.usable} title={x.usable?x.summary||x.name:tr('avatar.canTBeUsedYet')} onClick={()=>setChosen(x.id)} onDoubleClick={()=>x.usable&&onPick(x)}>
      <Cover client={client} id={x.id}/>
      <span className="avg-name"><b dir="auto" title={x.name}>{x.name}</b><small>{expressionCount(x.expressions.length)}</small></span>
      <small className="avg-meta">{[GENDER_WORDS[x.gender],FRAMING_WORDS[x.framing]].filter(Boolean).join(' · ')} · {x.type==='3d'?'3D':tr('avatar.n2dLayers')} · {STYLE_WORDS[x.style]??x.style}</small>
      {current===x.id&&<small className="avg-in-use">{tr('avatar.inUse')}</small>}
      {x.store&&<span className="avg-store" title={tr('avatar.fromTheGirruStoreDownloaded')} aria-label={tr('avatar.fromTheGirruStoreDownloaded2')}><UiIcon name="download" size={13}/></span>}</button>)}
   </div>
   <footer className="avg-foot"><span className="vs-muted">{tr('avatar.ourOwnAvatarsPickOne')}</span>
    {onMakeOwn&&<button type="button" className="link-button avg-make" title={tr('avatar.makeYourOwnAvatarFrom')} disabled={!!busy} onClick={onMakeOwn}><UiIcon name="sparkle" size={13}/>{tr('avatar.makeYourOwn')}</button>}
    {!!items?.length&&<button type="button" className="link-button" onClick={onOwnFile}>{tr('avatar.useMyOwnFile')}</button>}
    {!!items?.length&&<button type="button" className="primary" disabled={!pick||!pick.usable||!!busy} onClick={()=>pick&&onPick(pick)}>{busy||tr('avatar.useThisAvatar')}</button>}</footer>
  </div>
 </div>;
}
