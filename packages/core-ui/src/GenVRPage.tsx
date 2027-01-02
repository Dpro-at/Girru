import {LiveObs} from './LiveObs';
import {liveRequest,liveRow,liveSession,type Management} from './genvr-live';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GenVRSidebar, PublishedCards, SpaceInside, type GenVRPlace, type SpaceRow, type WorkFilter, type WorkKind } from './GenVRHome';
import { MyWork, NewFilm, NewGame, NewWallpaper, type CreateSpec, type WorkTab } from './GenVRWork';
import { WallFull, useWall } from './LiveWallpapers';
import { GetGenVR } from './WallpaperMake';
import { WALLPAPER_CITIES, WALLPAPER_STEPS, wallpaperChange, wallpaperCity, wallpaperDepth, wallpaperView } from './wallpapers-contract.js';
import type { NewWallpaperSpec, WallpaperSettings, WallpaperStep, WallpaperWorld } from './wallpapers-contract.js';
import { UiIcon } from './ui-icons';
import { PlaceSection, type SpaceStore } from './GenVRSections';
import { WhoButton, type Who } from './ChatComposerControls';
import { COMPANY_PATH, companyPicture } from './CompanyBuilding';
import type { BuildingPicture } from './building-picture';
import type { SpaceAgent } from './GenVRTeam';
import type { Publication } from './connections-contract.js';
import type { SessionClient } from './session';
import { canRevealFolder, revealFolder } from './chat-actions';
import { GENVR_PATH, GENVR_AGENTS, STUDIO_TICKET_PATH, genvrId, validStudioProject } from './genvr-contract.js';
import { VOICE_LIBRARY_PATH } from './voice-library-contract.js';
import { Notice } from './desktop-ui';
import { tr } from './i18n';
import { AvatarGallery, MB, encode } from './AvatarSettings';
import { AVATAR_MODEL_BYTES } from './agent-avatar-contract.js';
/** Languages of the voices that can speak now: their engine and its runtime are on this computer. */
export function spokenLanguages(body:unknown):ReadonlySet<string>{
 const b=(body??{}) as {models?:{id:string;installed?:boolean;runtimeAvailable?:boolean;languages?:string[]}[];voices?:{model?:string}[]};
 const used=new Set((b.voices??[]).map(v=>v.model));
 return new Set((b.models??[]).filter(m=>m.installed&&m.runtimeAvailable!==false&&used.has(m.id)).flatMap(m=>m.languages??[]));
}
type Project=SpaceRow;
/** GENVR-WORLD-01 (board W1): the open world as the Studio tells it, who answers there, and its folder. */
type Place={projectId:string;name:string;tab:string;look:string;kind:string};
type Answerer={id:string;name:string;detail:string;color:string};
const TABS=['build','items','avatar','filming','lab','wallpaper'];
/** What the Studio's Live wallpaper tab shows of the saved settings; the pictures' words are its own. */
const tabState=(s:WallpaperSettings,w?:WallpaperWorld)=>({settings:{real:s.real,city:s.city,time:s.time,weather:s.weather,agents:s.agents,me:s.me},cities:Object.keys(WALLPAPER_CITIES),here:wallpaperCity({...s,city:null}),places:w?.places??[]});
const placeOf=(value:unknown):Place|null=>{const c=value as Record<string,unknown>|null;return c&&typeof c==='object'&&genvrId(c.projectId)&&typeof c.name==='string'&&c.name.length<=200&&TABS.includes(c.tab as string)&&typeof c.look==='string'&&c.look.length<=40&&typeof c.kind==='string'&&c.kind.length<=40?{projectId:c.projectId as string,name:c.name,tab:c.tab as string,look:c.look,kind:c.kind}:null;};
type MarketItem={manifest:{id:string}};
export function GenVRPage({onLiveDraft,obsDemo=false,client,active,sidebarSlot,onOpenChat,onWorldChat,onVoiceSettings,onDownloads,onSendFilm,onAgentChat,request,installed=true,wallpapers,onWallpaperStep}:{/** The person opened a step under a wallpaper; its chat stands beside it. */onWallpaperStep?:(step:WallpaperStep)=>void;/** GenVR is on this computer. Without it My work still opens, and ready wallpapers run. */installed?:boolean;/** Live Wallpapers from the tray or ⌘K: My work on its tab; create = go on with a new one. */wallpapers?:{n:number;create?:boolean}|null;onLiveDraft?:(conversation:string,prompt:string)=>void;obsDemo?:false|(()=>Promise<unknown>);client:SessionClient;/** The Film Studio hands one finished film to the Content Planner. */onSendFilm?:(film:{blob:Blob;name:string})=>void;/** An agent clicked in a place: their own chat. */onAgentChat?:(agentId:string)=>void;active:boolean;sidebarSlot?:HTMLElement|null;/** A16: the Studio's Voice tab asks for Settings › Voice (make or copy a voice). */onVoiceSettings?:()=>void;/** The Studio's People and Animals ask for more characters: the Store's downloads. */onDownloads?:()=>void;/** The open place's Girru chat, shown beside the Studio (null when none). */onWorldChat?:(conversationId:string|null,wallpaper?:boolean)=>void;/** GV1e: open this place's Girru chat in Chat. */onOpenChat?:(conversationId:string)=>void;/** GV1e: Chat's Open in Studio. */request?:{placeId:string;n:number}|null}){
 /* GV1: the section's place in the sidebar, the space we are inside (its settings), and the create page. */
 const [genvrPlace,setGenvrPlace]=useState<GenVRPlace>('spaces'),[insideId,setInsideId]=useState(''),[section,setSection]=useState('basic'),[creating,setCreating]=useState<Exclude<WorkTab,'live'>|null>(null),[filter,setFilter]=useState<'all'|WorkTab>('all');
 // Get GenVR stands in front of what needs it.
 const [getting,setGetting]=useState<{wallpaper:boolean}|null>(null),[starting,setStarting]=useState(false);
 const createSpec=useRef<CreateSpec|undefined>(undefined),openingLab=useRef(false),placing=useRef<string|undefined>(undefined),savedFile=useRef<string|undefined>(undefined),workFile=useRef<HTMLInputElement>(null);
 const frame=useRef<HTMLIFrameElement>(null),revisions=useRef(new Map<string,number>()),opening=useRef<string | undefined>(undefined);
 const selection=useRef<SpaceAgent[]|undefined>(undefined);
 const [mcp,setMcp]=useState(tr('genvr.mcpPreparing'));
 useEffect(()=>{if(!active||!installed)return;if(client.getSnapshot().user?.role!=='owner'){setMcp(tr('genvr.mcpManagedByOwner'));return;}let disposed=false;void client.request({method:'POST',path:'/api/genvr/mcp/bootstrap',body:{}} as never).then(result=>{if(disposed)return;const state=(result.body as {status?:string})?.status;setMcp(result.status!==200?tr('genvr.mcpCouldNotBePrepared'):state==='ready'?tr('genvr.mcpReady'):state==='blocked'?tr('genvr.mcpBlocked'):state==='disabled'?tr('genvr.mcpDisabled'):state==='conflict'?tr('genvr.mcpNeedsReview'):tr('genvr.mcpUnavailable'));}).catch(()=>{if(!disposed)setMcp(tr('genvr.mcpCouldNotBePrepared'));});return()=>{disposed=true;};},[client,active,installed]);
 const [channel,setChannel]=useState(''),[phase,setPhase]=useState('idle'),[notice,setNotice]=useState(''),[stuck,setStuck]=useState(false);
 const leaveTo=useRef<GenVRPlace|null>(null);
 const openingLive=useRef<string|true|undefined>(undefined),openingKit=useRef<string|undefined>(undefined);
 const [lives,setLives]=useState<SpaceRow[]>([]);
 const draftLook=useRef<{id:string;prompt:string}|null>(null);
 const [obsId,setObsId]=useState('');
 const obsBridge=useRef<((action:string)=>unknown)|null>(null);
 const [liveEditing,setLiveEditing]=useState(false);
 const refreshLive=useCallback(async()=>{const {items}=await liveRequest(client,'GET');setLives(items.filter(row=>!row.template).map(liveRow))},[client]);
 const [projects,setProjects]=useState<Project[]>([]),[listing,setListing]=useState('loading'),[query,setQuery]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{if(active&&!channel)void refreshLive().catch(()=>setLives([]))},[active,channel,retry,refreshLive]);
 useEffect(()=>{
  if(!active||channel)return;let disposed=false;setListing('loading');
  void client.request({method:'GET',path:GENVR_PATH} as never).then(result=>{
   if(disposed)return;const body=result.body as {projects?:Project[]};if(result.status!==200||!Array.isArray(body?.projects)){setListing('error');return;}
   setProjects(body.projects);setListing('ready');
  }).catch(()=>{if(!disposed)setListing('error');});return()=>{disposed=true;};
 },[client,active,channel,retry]);
 const owner=client.getSnapshot?.().user?.role==='owner';
 // The company's building (D3): made once by itself, also for people who already use Girru; its card shows it as it stands.
 const [company,setCompany]=useState<BuildingPicture|null>(null),asked=useRef(false),built=projects.find(p=>p.company);
 useEffect(()=>{if(!owner||!installed||!active||channel||listing!=='ready')return;let on=true;
  if(built){void companyPicture(client).then(p=>{if(on&&p)setCompany(p);});return()=>{on=false;};}
  if(asked.current)return;asked.current=true;
  void client.request({method:'POST',path:COMPANY_PATH,body:{}} as never).then(r=>{if(r.status===200)setRetry(n=>n+1);},()=>{});
 },[client,owner,installed,active,channel,listing,built?.id,built?.updatedAt]);
 // GenVR Studio's My character › Change: the Settings avatar window, answered with the picked library avatar.
 const [choosing,setChoosing]=useState<{id:string;name:string;current:string|null}|null>(null);
 // Languages that the voice engines on this computer speak: a new film can have a voice in them.
 const [spoken,setSpoken]=useState<ReadonlySet<string>>(()=>new Set());
 useEffect(()=>{if(!owner||(creating!=='film'&&creating!=='series'))return;let on=true;void client.request({method:'GET',path:VOICE_LIBRARY_PATH}).then(r=>{if(on&&r.status===200)setSpoken(spokenLanguages(r.body));},()=>{});return()=>{on=false;};},[client,owner,creating]);
 const [toast,setToast]=useState<{id:number;text:string;undo:boolean;then?:()=>void}|null>(null);
 const say=(text:string,undo?:()=>void)=>setToast({id:Date.now(),text,undo:!!undo,then:undo});
 // AV19b: Upload… in that window picks a 3D file here; it goes into the library and GenVR uses it at once.
 const modelFile=useRef<HTMLInputElement>(null),[addingModel,setAddingModel]=useState(false);
 // Girru's chat beside the Studio: only when the Studio dropped its own Assistant panel for it.
 const [beside,setBeside]=useState(false);
 const place=useRef<Place|null>(null),opened=useRef(''),sendRef=useRef<(value:Record<string,unknown>)=>void>(()=>{});
 const shown=useRef<{folder:string;answerer:string}>({folder:'',answerer:''});
 const [world,setWorld]=useState<Place|null>(null),[answerer,setAnswerer]=useState<Answerer|null>(null),[folder,setFolder]=useState('');
 /* GV1d/GV1e: the open place's folder on disk, its Girru chat and the agents in it (shown in the sidebar). */
 const [folderPath,setFolderPath]=useState(''),[conversation,setConversation]=useState(''),[team,setTeam]=useState<{id:string;name:string}[]>([]);
 const [agents,setAgents]=useState<(Who&{primary?:boolean})[]>([]),[picking,setPicking]=useState(false),[chatNote,setChatNote]=useState('');
 // What the Studio chat shows is kept here: each update adds to it (a history refresh keeps who answers and the rest).
 const chatInfo=useRef<Record<string,unknown>>({});
 const showChat=useCallback((next:{folder?:string;answerer?:Answerer|null;history?:{role:'user'|'assistant';text:string}[];team?:string[]})=>{chatInfo.current={...chatInfo.current,...(next.folder?{folder:next.folder}:{}),...(next.team?.length?{team:next.team}:{}),...(next.answerer?{answerer:{name:next.answerer.name,detail:next.answerer.detail,color:next.answerer.color}}:{}),...(next.history?{history:next.history}:{})};sendRef.current({operation:'chat-info',info:chatInfo.current});},[]);
 const loadAgents=useCallback(async()=>{if(agents.length)return;try{const r=await client.request({method:'GET',path:'/api/agents'} as never);const rows=(r.body as {agents?:{id:string;name?:string;isPrimary?:boolean;description?:string}[]})?.agents;if(r.status===200&&Array.isArray(rows))setAgents(rows.filter(a=>genvrId(a.id)&&a.id!=='small-local-agent').map(a=>({id:a.id,name:a.name??a.id,primary:a.isPrimary===true,...(typeof a.description==='string'&&a.description.split(/[.\n]/)[0].trim().length<=64?{note:a.description.split(/[.\n]/)[0].trim()}:{})})));}catch{/* the picker stays closed */}},[client,agents.length]);
 async function chooseAgent(id:string){
  const world=place.current;const agentId=id||agents.find(a=>a.primary)?.id;if(!world||!agentId)return;
  try{const r=await client.request({method:'PUT',path:`/api/genvr/worlds/${world.projectId}/agent`,body:{agentId}} as never);const next=(r.body as {answerer?:Answerer})?.answerer;if(r.status!==200||!next)throw Error();shown.current.answerer=next.id;setAnswerer(next);showChat({folder,answerer:next});setChatNote('');}
  catch{setChatNote(tr('genvr.couldNotChangeWhoAnswers'));}
 }
 const shelf=useWall(client,active&&owner,id=>open(id)),wall=owner&&client.getSnapshot().mode==='live'&&shelf.value?.state.enabled?shelf:null;
 /** My work also shows the ready rooms of the Store while the preview is off or cannot run here. */
 const wallShelf=wall??(owner&&client.getSnapshot().mode==='live'&&shelf.ready.length?shelf:null);
 const besideChat=active&&!!channel&&beside&&conversation?conversation:null;
 useEffect(()=>{
  if(!besideChat||!draftLook.current||place.current?.projectId!=='live-'+draftLook.current.id)return;
  onLiveDraft?.(besideChat,draftLook.current.prompt);draftLook.current=null;
 },[besideChat,onLiveDraft]);
 const besideRef=useRef<string|null>(null);besideRef.current=besideChat;
 const wallId=wall?.value?.worlds.find(w=>w.id===(world?.projectId??opening.current))?.id,besideWall=!!channel&&!!wallId;
 // An ordinary world of the owner: the Studio's Live wallpaper tab offers to make it one.
 const openId=world?.projectId??opening.current,openRow=projects.find(p=>p.id===openId),plainWorld=!!wall&&!wallId&&!openingLab.current&&(openRow?(openRow.kind??'game')==='game'&&!openRow.company:createSpec.current?.kind==='game');
 // The Studio of a wallpaper has Use it in its own bar: it hears what runs, and its choices are saved here.
 const canRun=!!wall?.canDesktop,wallNow=useMemo(()=>wallId?{running:canRun&&wall?.running===wallId,movement:wall!.settingsOf(wallId).view,depth:wall!.settingsOf(wallId).depth,frame:wall!.settingsOf(wallId).frame,steps:wall!.value?.worlds.find(w=>w.id===wallId)?.steps,...tabState(wall!.settingsOf(wallId),wall!.value?.worlds.find(w=>w.id===wallId)),...(canRun?{}:{unavailable:tr('wallpapers.onlyInTheMacApp')})}:plainWorld?{running:false,made:false}:null,[wallId,plainWorld,canRun,wall?.running,wall?.state?.settings,wall?.value?.worlds]); // eslint-disable-line react-hooks/exhaustive-deps
 const wallRef=useRef({wall,id:wallId,now:wallNow});wallRef.current={wall,id:wallId,now:wallNow};
 useEffect(()=>{if(phase==='ready'&&wallNow)sendRef.current({operation:'wallpaper-state',wallpaper:wallNow});},[phase,wallNow]);
 useEffect(()=>{onWorldChat?.(besideChat,besideWall);},[besideChat,besideWall,onWorldChat]);
 useEffect(()=>()=>onWorldChat?.(null),[onWorldChat]);
 useEffect(()=>{if(!channel)setBeside(false);},[channel]);
 const conversationRef=useRef(''),onOpenChatRef=useRef(onOpenChat),onVoiceSettingsRef=useRef(onVoiceSettings),onDownloadsRef=useRef(onDownloads),onSendFilmRef=useRef(onSendFilm),onAgentChatRef=useRef(onAgentChat),onWallpaperStepRef=useRef(onWallpaperStep),folderPathRef=useRef(''),chatRuns=useRef(new Map<string,AbortController>());conversationRef.current=conversation;onOpenChatRef.current=onOpenChat;onVoiceSettingsRef.current=onVoiceSettings;onSendFilmRef.current=onSendFilm;onDownloadsRef.current=onDownloads;onAgentChatRef.current=onAgentChat;onWallpaperStepRef.current=onWallpaperStep;folderPathRef.current=folderPath;
 const [published,setPublished]=useState<Publication[]>([]);
 useEffect(()=>{if(!active||channel||client.getSnapshot().user?.role!=='owner')return;let disposed=false;void client.request({method:'GET',path:'/api/connections/genvr/publications'} as never).then(r=>{if(!disposed&&r.status===200)setPublished((r.body as {publications:Publication[]}).publications);}).catch(()=>{});return()=>{disposed=true;};},[client,active,channel,retry]);
 // GV1: with no space, the create page shows (the Studio no longer opens by itself).
 async function manageLive(w:SpaceRow,action:Management,name?:string){
  if(!w.live)return;
  try{
   const next=await liveRequest(client,'POST',w.id,{revision:w.live.revision,action,...(name?{name}:{})});
   if(action==='remove')say(tr('genvr.liveRemoved'),()=>void manageLive({...w,live:{...w.live!,revision:next.revision}},'restore'));
   await refreshLive();
  }catch(e){const code=e instanceof Error?e.message:'';
   say(tr(code==='live_capacity'?'genvr.liveCapacity':code==='live_size'?'genvr.liveSize':code==='live_409'?'genvr.liveConflict':'genvr.itCouldNotBeSaved'));
  }
 }
 function openLive(id?:string,kit?:string){if(!installed){setGetting({wallpaper:false});return;}setObsId(id||'');open();openingLive.current=id||true;openingKit.current=kit;setLiveEditing(!!id)}
 function open(id?:string,create?:CreateSpec,asLab=false,placeItem?:string){if(!installed){setGetting({wallpaper:false});return;}openingLive.current=undefined;setLiveEditing(false);chatInfo.current={};createSpec.current=create;savedFile.current=undefined;openingLab.current=asLab;placing.current=id?placeItem:undefined;setFolderPath('');setConversation('');setTeam([]);selection.current=undefined;opening.current=id;place.current=null;opened.current='';shown.current={folder:'',answerer:''};setWorld(null);setAnswerer(null);setFolder('');setChatNote('');setNotice('');setStuck(false);leaveTo.current=null;setPhase('loading');setChannel(crypto.randomUUID());}
 useEffect(()=>{
  if(!channel)return;let disposed=false;
  const send=(value:Record<string,unknown>)=>frame.current?.contentWindow?.postMessage({type:'dpro-genvr',channel,...value},window.location.origin);sendRef.current=send;
  // Board W1: the world that is open gets its folder and Girru project; the chat shows them and who answers.
  const storage=liveSession(client);
  const openWorld=async(world:Place)=>{
   const key=world.projectId+'\u0000'+world.name;if(opened.current===key)return;opened.current=key;
   try{const r=await client.request({method:'POST',path:`/api/genvr/worlds/${world.projectId}/open`,body:{name:world.name}} as never);if(disposed||opened.current!==key)return;const b=r.body as {folder?:string;path?:string;conversationId?:string|null;answerer?:Answerer|null};
    if(r.status!==200||typeof b?.folder!=='string')throw Error();shown.current={folder:b.folder,answerer:b.answerer?.id??''};setFolder(b.folder);setFolderPath(b.path??'');setConversation(b.conversationId??'');setAnswerer(b.answerer??null);
    // GV1e: the Studio chat is this place's Girru chat: its earlier lines come with what the chat shows.
    let history:{role:'user'|'assistant';text:string}[]=[];try{const h=await client.request({method:'GET',path:`/api/genvr/worlds/${world.projectId}/history`} as never);if(h.status===200)history=(h.body as {messages:{role:'user'|'assistant';text:string}[]}).messages;}catch{/* the chat starts empty */}
    if(disposed||opened.current!==key)return;showChat({folder:b.folder,answerer:b.answerer??null,history});
    if(world.kind==='live')return;
    try{const [saved,roster]=await Promise.all([client.request({method:'GET',path:`${GENVR_PATH}/${world.projectId}`} as never),client.request({method:'GET',path:GENVR_AGENTS} as never)]);if(!disposed&&saved.status===200&&roster.status===200){const names=new Map((roster.body as {agents:{id:string;name:string}[]}).agents.map(a=>[a.id,a.name]));const members=(saved.body as {agents:{id:string}[]}).agents.map(a=>({id:a.id,name:names.get(a.id)??a.id}));setTeam(members);if(members.length)showChat({folder:b.folder,answerer:b.answerer??null,team:members.map(a=>a.name)});}}catch{/* the list stays empty */}}
   catch{if(!disposed&&opened.current===key){opened.current='';setChatNote(tr('genvr.worldFolderNotPrepared'));}}
  };
  const refreshHistory=async()=>{const w=place.current;if(!w||disposed)return;try{const h=await client.request({method:'GET',path:`/api/genvr/worlds/${w.projectId}/history`} as never);if(!disposed&&h.status===200)showChat({folder:shown.current.folder,answerer:null,history:(h.body as {messages:{role:'user'|'assistant';text:string}[]}).messages});}catch{/* the panel keeps what it shows */}};
  const chatRun=async(id:string,text:string)=>{
   const conversation=conversationRef.current,stop=new AbortController();chatRuns.current.set(id,stop);
   const end=(ok:boolean,error?:string)=>{chatRuns.current.delete(id);send({operation:'chat-end',id,ok,...(error?{error}:{})});if(ok)void refreshHistory();};
   if(!conversation||!owner){end(false,tr('genvr.openThePlaceOnceMore'));return;}
   const runId=`run-genvr-${crypto.randomUUID()}`;
   try{
    const r=await client.request({method:'POST',path:`/api/chat/conversations/${conversation}/runs`,body:{runId,message:text,...(shown.current.answerer?{agentId:shown.current.answerer}:{})}} as never,stop.signal);
    if(r.status===409){end(false,tr('genvr.agentStillAnswering'));return;}
    if(r.status!==202&&r.status!==200){end(false,tr('genvr.couldNotStartTheReply'));return;}
    if((r.body as {completed?:boolean})?.completed===true){end(true);return;}
    let after=0,ended=false,failed='';
    for(let tries=0;!ended&&!stop.signal.aborted&&tries<200;tries++){
     const res=await client.runEvents(runId,after,e=>{
      if(e.type==='text')send({operation:'chat-delta',id,delta:e.content});
      else if(e.type==='tool_result')for(const t of e.results)send({operation:'chat-tool',id,name:t.name.replace(/^mcp__[^_]+__/,''),ok:!t.isError&&!t.approvalId,result:t.approvalId?tr('genvr.waitingForYourOk'):t.output.slice(0,600)});
      else if(e.type==='end'&&e.status!=='complete')failed=e.status==='stopped'?tr('genvr.stoppedDot'):tr('genvr.agentCouldNotAnswer');
     },stop.signal);
     after=res.last;ended=res.ended;
    }
    if(stop.signal.aborted)return;
    end(!failed,failed||undefined);
   }catch{if(!stop.signal.aborted)end(false,tr('genvr.couldNotReachTheAgent'));}
  };
  const receive=async(event:MessageEvent)=>{
   if(disposed||event.source!==frame.current?.contentWindow||event.origin!==window.location.origin||event.data?.type!=='dpro-genvr'||event.data.channel!==channel)return;
   const data=event.data;if(data.operation==='ready'){let privateLibrary:string|undefined;if(client.getSnapshot().user?.role==='owner'){try{const t=await client.request({method:'POST',path:STUDIO_TICKET_PATH,body:{}} as never);if(t.status===200)privateLibrary=(t.body as {ticket:string}).ticket;}catch{/* library stays off */}}if(disposed)return;send({operation:'start',locale:document.documentElement.lang,live:openingLive.current,...(openingLive.current===true&&openingKit.current?{liveKit:openingKit.current}:{}),obsControl:owner||!!obsDemo,theme:frame.current?.closest('.shell')?.getAttribute('data-theme'),projectId:opening.current,storageNamespace:client.getSnapshot().user?.id,privateLibrary,chat:owner,...(wallRef.current.now?{wallpaper:wallRef.current.now}:{}),...(createSpec.current?{create:createSpec.current}:{}),...(savedFile.current!==undefined?{importFile:savedFile.current}:{}),...(openingLab.current?{lab:true}:{}),...(placing.current?{placeItem:placing.current}:{})});return;}if(data.operation==='mounted'){setPhase('ready');setBeside(data.chatBeside===true);return;}
   if(openingLive.current&&data.operation==='live-old'){setPhase('live-old');return;}
   if(owner&&openingLive.current&&data.operation==='live-draft'){
    const v=data.value;
    if(v&&typeof v.name==='string'&&typeof v.id==='string'&&/^[a-f0-9-]{36}$/.test(v.id)&&typeof v.kit==='string'&&/^[a-z0-9-]{1,48}$/.test(v.kit)&&typeof v.ink==='string'&&/^#[a-f0-9]{6}$/i.test(v.ink)){
     draftLook.current={id:v.id,prompt:tr('genvr.livePrompt',{game:v.name.slice(0,80),look:v.kit,ink:v.ink})};
    }
    return;
   }
   if(openingLive.current&&data.operation==='live-obs'&&/^\d{1,10}$/.test(data.id)){
    try{
     if((!owner&&!obsDemo)||!obsBridge.current)throw Error();
     send({id:data.id,response:true,ok:true,value:await obsBridge.current(data.value)});
    }catch(e){send({id:data.id,response:true,ok:false,liveError:e instanceof Error&&e.message==='covered'?'The stream is covered. Only the owner can uncover it.':'OBS unavailable'})}
    return;
   }
   if(openingLive.current&&data.operation==='live-change'){
    const v=data.value;
    if(typeof v?.name!=='string')return;
    const name=v.name.slice(0,80);
    setLiveEditing(true);setObsId(v.saved===true?v.id:'');
    if(owner&&v.saved===true&&typeof v.id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v.id)){
     const world={projectId:'live-'+v.id,name,tab:'live',look:String(v.kit),kind:'live'};
     if(place.current?.projectId!==world.projectId)setConversation('');
     place.current=world;setWorld(world);void openWorld(world);
    }
    return;
   }
   if(openingLive.current&&['live-list','live-write','live-read','live-manage'].includes(data.operation)&&/^\d{1,10}$/.test(data.id)){
    try{const value=await storage(data.operation,data.value);if(!disposed)send({id:data.id,response:true,ok:true,value})}
    catch(e){const code=e instanceof Error?e.message:'';send({id:data.id,response:true,ok:false,liveError:code==='live_409'?'live_conflict':code==='live_capacity'?code:code==='live_size'?'Live kit exceeds 16 MB.':'live_error'})}
    return;
   }
   if(data.operation==='unavailable'){setPhase('unavailable');return;}
   if(data.operation==='import-failed'){savedFile.current=undefined;setChannel('');setPhase('idle');setStuck(false);setNotice(tr('genvr.fileNotOpened'));return;}
   if(data.operation==='home'){const to=leaveTo.current;leaveTo.current=null;setChannel('');setPhase('idle');setStuck(false);setNotice('');setGenvrPlace(p=>to??(p==='lab'?'spaces':p));return;}
   if(data.operation==='closed'){if(data.ok){const to=leaveTo.current;leaveTo.current=null;setChannel('');setPhase('idle');setStuck(false);setGenvrPlace(p=>to??(p==='lab'?'spaces':p));}else{leaveTo.current=null;setNotice(tr('genvr.theStudioCouldNotSave'));setStuck(true);}return;}
   if(data.operation==='context'){const world=owner?placeOf(data.context):null;if(!world)return;place.current=world;setWorld(world);void openWorld(world);return;}
   // GV1e (Mohamed): the Studio chat is the place's real Girru chat run; its reply streams back to the Studio.
   if(data.operation==='chat-send'&&typeof data.id==='string'&&/^c\d{1,10}$/.test(data.id)&&typeof data.text==='string'){void chatRun(data.id,data.text);return;}
   if(data.operation==='chat-cancel'&&typeof data.id==='string'){const run=chatRuns.current.get(data.id);run?.abort();chatRuns.current.delete(data.id);return;}
   if(data.operation==='open-folder'){if(folderPathRef.current&&canRevealFolder())revealFolder(folderPathRef.current);return;}
   if(data.operation==='open-voice-settings'){if(owner)onVoiceSettingsRef.current?.();return;}
   if(data.operation==='send-film'){if(owner&&data.blob instanceof Blob&&data.blob.size>0&&data.blob.type.startsWith('video/')&&typeof data.name==='string')onSendFilmRef.current?.({blob:data.blob,name:data.name.slice(0,200)});return;}
   if(data.operation==='open-downloads'){if(owner)onDownloadsRef.current?.();return;}
   if(data.operation==='open-agent-chat'){if(owner&&typeof data.agentId==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(data.agentId))onAgentChatRef.current?.(data.agentId);return;}
   if(data.operation==='open-chat'){const id=conversationRef.current;if(id)onOpenChatRef.current?.(id);return;}
   if(data.operation==='choose-avatar'&&typeof data.id==='string'&&/^\d{1,10}$/.test(data.id)){if(!owner){send({id:data.id,response:true,ok:true,value:null});return;}const v=data.value as {name?:unknown;current?:unknown}|undefined;setChoosing({id:data.id,current:typeof v?.current==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v.current)?v.current:null,name:typeof v?.name==='string'&&v.name!=='My avatar'?v.name.slice(0,80):(client.getSnapshot().user?.name??tr('genvr.you'))});return;}
   if(typeof data.id==='string'&&/^\d{1,10}$/.test(data.id)&&['wallpaper-use','wallpaper-update','wallpaper-stop','wallpaper-step','wallpaper-set','wallpaper-make'].includes(data.operation)){
    const {wall:w,id}=wallRef.current,v=data.value as {position?:unknown;target?:unknown;fov?:unknown;movement?:unknown;depth?:unknown;frame?:unknown;picture?:unknown;step?:unknown}|undefined,view={position:v?.position,target:v?.target,fov:v?.fov};let ok=false;
    if(data.operation==='wallpaper-make'){const it=place.current?.projectId;ok=!!w&&!id&&!!it&&await w.c.make(it);if(!disposed)send({id:data.id,response:true,ok:true,value:ok?null:tr('wallpapers.notSaved')});return;}
    if(data.operation==='wallpaper-set'){const change=wallpaperChange(data.value);ok=!!w&&!!id&&!!change&&await w.c.set(id,change);if(!disposed)send({id:data.id,response:true,ok:true,value:ok?null:tr('wallpapers.notSaved')});return;}
    if(data.operation==='wallpaper-step'){const step=WALLPAPER_STEPS.find(s=>s===v?.step);ok=!!w&&!!id&&!!step&&await w.c.step(id,step);if(ok&&step&&conversationRef.current)onWallpaperStepRef.current?.(step);if(!disposed)send({id:data.id,response:true,ok:true,value:ok?null:tr('wallpapers.notSaved')});return;}
    if(w&&id){if(data.operation==='wallpaper-stop')ok=await w.c.use(null);else if(!w.canDesktop)ok=false;else if(data.operation==='wallpaper-update')ok=await w.c.useWorld(id,{});
     else if(wallpaperView(view)&&(v?.movement==='still'||v?.movement==='turns'||v?.movement==='follows'))ok=await w.c.useWorld(id,{view,...(typeof v.picture==='string'?{picture:v.picture}:{}),settings:{view:v.movement,...(wallpaperDepth(v.depth)?{depth:v.depth}:{}),...(typeof v.frame==='boolean'?{frame:v.frame}:{})}});}
    if(!disposed)send({id:data.id,response:true,ok:true,value:ok?null:tr(w&&!w.canDesktop?'wallpapers.onlyInTheMacApp':'wallpapers.notSaved')});return;
   }
   if(data.operation==='choose-answerer'){if(owner&&place.current){void loadAgents();setPicking(true);}return;}
   if(typeof data.id!=='string'||!/^\d{1,10}$/.test(data.id))return;
   try{
    if(data.operation==='agents'&&!genvrId(data.value)){send({id:data.id,response:true,ok:true,value:[]});return;}
    if(data.operation==='agents'&&genvrId(data.value)){
     const team=await client.request({method:'GET',path:`${GENVR_PATH}/${data.value}/team`} as never);
     if(team.status!==200)throw Error();
     if(!disposed)send({id:data.id,response:true,ok:true,value:(team.body as {agents:unknown[]}).agents});return;
    }
    if(data.operation==='catalog-list'){
     const items:unknown[]=[],ids=new Set<string>();let after:string|null=null;
     for(let page=0;page<3;page++){const result=await client.request({method:'GET',path:'/api/genvr/market'+(after?'?after='+after:'')} as never);if(result.status!==200)throw Error();const body=result.body as {items:{manifest:{id:string}}[];next:string|null};for(const item of body.items)if(!ids.has(item.manifest.id)){ids.add(item.manifest.id);items.push(item);}if(!body.next||body.next===after)break;after=body.next;}
     if(!disposed)send({id:data.id,response:true,ok:true,value:items});return;
    }
    if(data.operation==='catalog-asset'&&typeof data.value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(data.value)&&!data.value.includes('..')){
     const result=await client.request({method:'GET',path:'/api/genvr/market/items/'+data.value} as never);if(result.status!==200)throw Error();if(!disposed)send({id:data.id,response:true,ok:true,value:(result.body as {asset:unknown}).asset});return;
    }
    const request=data.operation==='list'?{method:'GET',path:GENVR_PATH}:data.operation==='read'&&genvrId(data.value)?{method:'GET',path:`${GENVR_PATH}/${data.value}`}:
     data.operation==='write'&&validStudioProject(data.value)?{method:'PUT',path:`${GENVR_PATH}/${data.value.id}`,body:{project:data.value,revision:revisions.current.get(data.value.id)??0,...(selection.current?{agents:selection.current}:{})}}:null;
    if(!request){send({id:data.id,response:true,ok:false});return;}const result=await client.request(request as never);if(disposed)return;
    if(result.status!==200){send({id:data.id,response:true,ok:false,conflict:result.status===409});return;}
    const body=result.body as {projects?:unknown;project?:{id:string};revision?:number};
    if(data.operation==='read'&&body.project&&body.revision){revisions.current.set(body.project.id,body.revision);selection.current=undefined;}
    if(data.operation==='write'&&body.revision){revisions.current.set(data.value.id,body.revision);selection.current=undefined;}
    send({id:data.id,response:true,ok:true,value:data.operation==='list'?body.projects:data.operation==='read'?body.project:undefined});
   }catch{if(!disposed)send({id:data.id,response:true,ok:false});}
  };
  // Real application events: new pending approvals appear as Avatar Live notification cards.
  // Deciding stays in Girru (Approvals page, owner only); the card only points there.
  const seen=new Set<string>();let first=true;
  const approvals=client.getSnapshot().user?.role==='owner'?setInterval(()=>{void client.request({method:'GET',path:'/api/approvals?status=pending&limit=100'} as never).then(r=>{
   if(disposed||r.status!==200)return;const rows=(r.body as {approvals?:{id:string;toolName:string;agentId:string|null;sessionId?:string|null}[]}).approvals??[];
   for(const a of rows){if(seen.has(a.id))continue;seen.add(a.id);if(first||a.sessionId&&a.sessionId===besideRef.current)continue;/* the chat beside the Studio already shows it */send({operation:'notify',notification:{type:'approval',title:tr('genvr.approvalWaiting'),body:tr('genvr.isWaitingForYourApproval', { toolName: String(a.toolName) }),sourceId:a.id,needsApproval:true}});}
   first=false;
  }).catch(()=>{});},15000):undefined;
  window.addEventListener('message',receive);const timer=setTimeout(()=>{if(!disposed)setPhase(current=>current==='loading'?'slow':current);},20000);
  // GV1e: lines written in Girru Chat reach the Studio chat too (while nothing is being answered here).
  const syncing=setInterval(()=>{if(!chatRuns.current.size&&place.current)void refreshHistory();},6000);
  return()=>{disposed=true;clearTimeout(timer);clearInterval(syncing);if(approvals)clearInterval(approvals);window.removeEventListener('message',receive);for(const stop of chatRuns.current.values())stop.abort();chatRuns.current.clear();sendRef.current=()=>{};};
 },[client,channel]);
 const spaces=projects.filter(p=>!p.lab),lab=projects.find(p=>p.lab),inside=spaces.find(p=>p.id===insideId)??null;
 /** Open a saved file: the Studio's package checks it and Girru saves a copy with its own id. */
 async function openFile(file:File){let text='';try{if(file.size>64*1024*1024)throw Error();text=await file.text();}catch{setNotice(tr('genvr.fileNotOpened'));return;}open();savedFile.current=text;}
 async function rename(id:string,title:string){const r=await client.request({method:'GET',path:`${GENVR_PATH}/${id}`} as never);const b=r.body as {project?:Record<string,unknown>;revision?:number};if(r.status!==200||!b.project||typeof b.revision!=='number')throw Error();const w=await client.request({method:'PUT',path:`${GENVR_PATH}/${id}`,body:{project:{...b.project,title},revision:b.revision}} as never);if(w.status!==200)throw Error();setProjects(list=>list.map(p=>p.id===id?{...p,title}:p));}
 /* GV1b sections: one place's settings are read and saved here; GV1c: the market list. */
 const store=useMemo<SpaceStore|null>(()=>!insideId?null:{
  load:async()=>{const r=await client.request({method:'GET',path:`${GENVR_PATH}/${insideId}`} as never);const b=r.body as {project?:Record<string,any>;revision?:number;agents?:{id:string;avatar:number}[]};if(r.status!==200||!b.project||typeof b.revision!=='number')throw Error();return {project:b.project,revision:b.revision,agents:Array.isArray(b.agents)?b.agents:[]};},
  save:async(project,revision,agents)=>{const w=await client.request({method:'PUT',path:`${GENVR_PATH}/${insideId}`,body:{project,revision,...(agents?{agents}:{})}} as never);if(w.status===409)throw Error('conflict');const next=(w.body as {revision?:number})?.revision;if(w.status!==200||typeof next!=='number')throw Error();revisions.current.set(insideId,next);return next;},
  roster:async()=>{const r=await client.request({method:'GET',path:GENVR_AGENTS} as never);const rows=(r.body as {agents?:{id:string;name:string;avatar:number|null}[]})?.agents;if(r.status!==200||!Array.isArray(rows))throw Error();return rows;},
 },[client,insideId]);
 const loadMarket=useCallback(async()=>{const items:MarketItem[]=[],ids=new Set<string>();let after:string|null=null;for(let page=0;page<3;page++){const r=await client.request({method:'GET',path:'/api/genvr/market'+(after?'?after='+after:'')} as never);if(r.status!==200)throw Error();const b=r.body as {items:MarketItem[];next:string|null};for(const item of b.items)if(!ids.has(item.manifest.id)){ids.add(item.manifest.id);items.push(item);}if(!b.next||b.next===after)break;after=b.next;}return items;},[client]);
 /* GV1c v2: the Market is the Studio's Items catalog (SDK mountMarket) in its own frame; Add picks a place here. */
 const marketFrame=useRef<HTMLIFrameElement>(null),[marketChannel]=useState(()=>crypto.randomUUID()),[marketState,setMarketState]=useState('loading'),[adding,setAdding]=useState('');
 useEffect(()=>{
  if(!active||channel||genvrPlace!=='market')return;let disposed=false;
  const post=(value:Record<string,unknown>)=>marketFrame.current?.contentWindow?.postMessage({type:'dpro-genvr-market',channel:marketChannel,...value},window.location.origin);
  const receive=async(event:MessageEvent)=>{
   if(disposed||event.source!==marketFrame.current?.contentWindow||event.origin!==window.location.origin||event.data?.type!=='dpro-genvr-market'||event.data.channel!==marketChannel)return;
   const data=event.data;
   if(data.operation==='ready'){post({operation:'start'});return;}
   if(data.operation==='mounted'){setMarketState('ready');return;}
   if(data.operation==='unavailable'){setMarketState('unavailable');return;}
   if(data.operation==='add'&&typeof data.itemId==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(data.itemId)){setAdding(data.itemId);return;}
   if(data.operation==='catalog-list'&&typeof data.id==='string'&&/^\d{1,10}$/.test(data.id)){try{const items=await loadMarket();if(!disposed)post({id:data.id,response:true,ok:true,value:items});}catch{if(!disposed)post({id:data.id,response:true,ok:false});}}
  };
  window.addEventListener('message',receive);return()=>{disposed=true;window.removeEventListener('message',receive);};
 },[active,channel,genvrPlace,marketChannel,loadMarket]);
 // GV1e: Open in Studio from Girru Chat.
 useEffect(()=>{if(request&&genvrId(request.placeId)){setInsideId('');setCreating(null);open(request.placeId);}},[request?.n]);
 useEffect(()=>{if(!wallpapers)return;setInsideId('');setCreating(null);setGetting(null);setFilter('wallpaper');if(channel){leaveTo.current='spaces';close();}else{setGenvrPlace('spaces');if(wallpapers.create)startNew('wallpaper');}},[wallpapers?.n]);
 /** X and the sidebar always leave: a Studio that is not open yet has nothing to save. */
 /** A 3D file chosen in the avatar window opened from GenVR: into the library (Yours, 3D), then GenVR uses it. */
 const addModel=(f:File)=>{
  if(!/\.(glb|vrm)$/i.test(f.name)){setNotice(tr('genvr.chooseGlbOrVrm'));return;}
  if(f.size>AVATAR_MODEL_BYTES){setNotice(tr('genvr.modelCanBeUpTo',{size:MB(AVATAR_MODEL_BYTES)}));return;}
  setAddingModel(true);setNotice('');
  void (async()=>{try{
   const r=await client.request({method:'POST',path:'/api/avatar-library',body:{action:'import',kind:'model',name:f.name.slice(0,200),data:await encode(f)}} as never);
   const b=(r.body??{}) as {avatar?:{id?:unknown};message?:unknown};
   if(r.status!==201||typeof b.avatar?.id!=='string')throw Error(typeof b.message==='string'?b.message:tr('genvr.modelNotAdded'));
   answerAvatar(b.avatar.id);
  }catch(e){setNotice(e instanceof Error?e.message:tr('genvr.modelNotAdded'));}finally{setAddingModel(false);}})();
 };
 const answerAvatar=(value:string|null)=>{if(choosing)sendRef.current({id:choosing.id,response:true,ok:true,value});setChoosing(null);};
 const newWallpaper=async(spec:NewWallpaperSpec)=>{if(!wall||starting)return;setStarting(true);const made=await wall.c.create(spec);setStarting(false);if(made){setCreating(null);setFilter('wallpaper');setRetry(n=>n+1);open(made.id);}};
 const startNew=(kind:WorkTab)=>{setNotice('');if(!installed)setGetting({wallpaper:kind==='wallpaper'});else if(kind==='live')openLive();else setCreating(kind);};
 const drop=()=>{const to=leaveTo.current;leaveTo.current=null;setStuck(false);setNotice('');setChannel('');setPhase('idle');setGenvrPlace(p=>to??(p==='lab'?'spaces':p));};
 const close=()=>{if(phase!=='ready'){drop();return;}setNotice('');setStuck(false);frame.current?.contentWindow?.postMessage({type:'dpro-genvr',channel,operation:'close'},window.location.origin);};
 const create=(spec:CreateSpec)=>{setCreating(null);open(undefined,spec);};
 const goPlace=(p:GenVRPlace)=>{setInsideId('');setCreating(null);setGetting(null);if(!installed&&p!=='spaces'){setGenvrPlace('spaces');setGetting({wallpaper:false});return;}if(channel&&p!=='lab'){leaveTo.current=p;close();return;}setGenvrPlace(p);if(p==='lab')open(lab?.id,undefined,true);};
 const goKind=(kind:WorkFilter)=>{setFilter(kind);goPlace('spaces');};
 const studioTitle=world?.name??projects.find(p=>p.id===opening.current)?.title??createSpec.current?.title??tr('genvr.studio');
 const who=owner&&world?(answerer?<WhoButton team={{id:'',name:agents.find(a=>a.primary)?.name??tr('genvr.mainAgent')}} agents={agents} value={answerer.id} label={answerer.name} onChange={id=>void chooseAgent(id)} open={picking} setOpen={next=>{if(next)void loadAgents();setPicking(next);}}/>:<span className="fine-print">{tr('genvr.noAgentYet')}</span>):null;
 const nav=<GenVRSidebar place={genvrPlace} onPlace={goPlace} counts={{spaces:spaces.length+lives.length,published:published.length}} filter={filter} kinds={wallShelf?['film','series','game','live','wallpaper']:['film','series','game','live']} onKind={goKind} inside={channel?null:inside} section={section} onSection={setSection} onBack={()=>setInsideId('')}/>;
 const mcpProblem=/could not|managed by/i.test(mcp);
 return <div className="genvr-page">{sidebarSlot&&active?createPortal(nav,sidebarSlot):null}
 {choosing&&createPortal(<AvatarGallery client={client} agentName={choosing.name} current={choosing.current} busy={addingModel?tr('genvr.addingModel'):''} initialSide="3d" onNotice={say} onSetDone={r=>{say(r.text);answerAvatar(r.libraryId);}} onPick={x=>{if(x.type!=='3d'){say(tr('genvr.worldsNeed3d'));return;}answerAvatar(x.body?`builtin:${x.body}`:x.id);}} onOwnFile={()=>{if(!addingModel)modelFile.current?.click();}} onClose={()=>answerAvatar(null)}/>,document.querySelector('.shell')??document.body)}
 {toast&&createPortal(<Notice toast={toast} onUndo={()=>{toast.then?.();setToast(null);}} onDone={id=>setToast(t=>t?.id===id?null:t)}/>,document.querySelector('.shell')??document.body)}
 <input ref={modelFile} type="file" accept=".glb,.vrm,model/gltf-binary" hidden onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)addModel(f);}}/>
 <input ref={workFile} type="file" accept=".genvr-studio,.genvr-world,.json" hidden onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void openFile(f);}}/>
 {/* A wallpaper has no second bar: the Studio shows its name and Use it. */}{channel&&!openingLive.current&&!besideWall&&<header className="genvr-toolbar genvr-toolbar-slim"><b>{studioTitle}</b></header>}
 {channel&&(obsDemo||owner)&&openingLive.current&&liveEditing&&phase==='ready'&&<LiveObs client={client} demo={obsDemo} id={obsId} key={channel} bridge={obsBridge} onScene={scene=>sendRef.current({operation:"demo-scene",scene})}/>}
 {!openingLive.current&&mcpProblem&&<p className="fine-print" role="status">{mcp}</p>}
 {notice&&<p role="alert" className="genvr-row-line">{notice}{stuck&&channel?<button type="button" className="link-button" onClick={drop}>{tr('genvr.closeWithoutSaving')}</button>:null}</p>}
 {wallShelf&&active&&<WallFull wall={wallShelf}/>}
 {!channel?<section className="genvr-library" aria-label="GenVR">
 {listing==='loading'?<p role="status">{tr('genvr.loadingYourSpaces')}</p>:listing==='error'?<div role="alert"><p>{tr('genvr.yourSpacesCouldNotBe')}</p><button type="button" onClick={()=>setRetry(value=>value+1)}>{tr('genvr.tryAgain')}</button></div>
  :genvrPlace==='published'?<PublishedCards published={published}/>
  :genvrPlace==='market'?<div className="genvr-market-stage">{marketState==='unavailable'&&<p role="alert">{tr('genvr.theMarketCouldNotBe')}</p>}<iframe key={marketChannel} ref={marketFrame} title={tr('genvr.genvrMarket')} className="genvr-frame" src={`/genvr/market.html#${marketChannel}`} sandbox="allow-scripts allow-same-origin"/>
   {adding&&<div className="genvr-menu genvr-market-add" role="menu" aria-label={tr('genvr.addToAPlace')}>{spaces.length?spaces.map(sp=><button key={sp.id} type="button" role="menuitem" onClick={()=>{const item=adding;setAdding('');open(sp.id,undefined,false,item);}}>{sp.title}</button>):<p className="fine-print">{tr('genvr.makeASpaceFirstIn')}</p>}<button type="button" onClick={()=>setAdding('')}>{tr('genvr.cancel')}</button></div>}</div>
  :genvrPlace==='lab'?<p role="status">{tr('genvr.openingTheMotionLab')}</p>
  :getting?<GetGenVR client={client} forWallpaper={getting.wallpaper} onBack={()=>setGetting(null)}/>
  :inside?<SpaceInside key={inside.id} space={inside} section={section} onOpen={()=>open(inside.id)} onRename={title=>rename(inside.id,title)}>{store&&section!=='basic'?<PlaceSection key={section} section={section} store={store} published={published.some(p=>p.title===inside.title)} onChanged={patch=>setProjects(list=>list.map(p=>p.id===inside.id?{...p,...patch}:p))}/>:null}</SpaceInside>
  :creating==='wallpaper'?<NewWallpaper works={projects} papers={new Set(wall?.value?.worlds.map(w=>w.id))} busy={starting} problem={wall?.problem??''} onBack={()=>setCreating(null)} onCreate={spec=>void newWallpaper(spec)}/>
  :creating==='game'?<NewGame onBack={()=>setCreating(null)} onCreate={create}/>
  :creating?<NewFilm voices={spoken} works={projects} key={creating} kind={creating} onBack={()=>setCreating(null)} onCreate={create}/>
  :<MyWork works={[...spaces,...lives]} wall={wallShelf} filter={filter} onFilter={setFilter} onManage={manageLive} company={company} active={active} onInside={id=>{setSection('basic');setInsideId(id);}} onOpen={id=>lives.some(w=>w.id===id)?openLive(id):open(id)} onNew={startNew} onLook={kit=>{setNotice('');openLive(undefined,kit);}} onFile={()=>{if(installed)workFile.current?.click();else setGetting({wallpaper:false});}} onRename={(id,title)=>{const w=lives.find(x=>x.id===id);return w?manageLive(w,'rename',title):rename(id,title)}}/>}
 </section>:phase==='live-old'?<div className="dk-empty" role="alert"><UiIcon name="device-tv"/><h2>{tr('genvr.liveOld')}</h2><p>{tr('genvr.liveSafe')}</p><button onClick={drop}><UiIcon name="undo"/>{tr('genvr.liveBack')}</button><button className="primary" onClick={()=>onDownloadsRef.current?.()}><UiIcon name="folder"/>{tr('genvr.liveDownloads')}</button></div>:<>{phase==='loading'&&<p role="status">{tr('genvr.openingGenvrStudio')}</p>}{phase==='slow'&&<p role="status">{tr('genvr.theStudioIsTakingLong')}</p>}{phase==='unavailable'&&<p role="alert">{tr('genvr.genvrIsUnavailableInThis')}</p>}<div className="genvr-stage">{picking&&who?<div className="genvr-who" role="dialog" aria-label={tr('genvr.whoAnswersHere')}>{who}</div>:null}<iframe key={channel} ref={frame} title={tr('genvr.genvrStudio')} className="genvr-frame" src={`/genvr/studio.html#${channel}`} sandbox="allow-scripts allow-same-origin allow-downloads allow-pointer-lock" allow="fullscreen"/>
 </div>
</>}
 </div>;
}
