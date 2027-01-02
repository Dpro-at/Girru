// VOICE-SETTINGS-02: Settings › Voice. One list of voices, the selected voice's details on the right,
// Main Agent's voice and listening on top, a New voice sheet and the Voice engines page (VoiceEngines.tsx).
import {Fragment,useEffect,useRef,useState} from 'react';
import type {KeyboardEvent as ReactKeyboardEvent} from 'react';
import type {SessionClient} from './session';
import {VOICE_LIBRARY_PATH,VOICE_LANGUAGES,DIALECT_SAMPLES} from './voice-library-contract.js';
import {CHAT_VOICE_PATH} from './chat-voice-contract.js';
import {TRANSCRIBE_PATH} from './conversation-contract.js';
import {sampleSentence,speechParts} from './speech-language.js';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {ContextMenu,IconButton,Notice,Sheet,useMenu} from './desktop-ui';
import type {MenuItem} from './desktop-ui';
import {browserMic,chooseMicrophone} from './mic';
import {VoiceEngines} from './VoiceEngines';
import {avatarPath} from './agent-avatar-contract.js';
import type {EngineActions,EngineDownload} from './VoiceEngines';
import {DOWNLOADS_PATH,DOWNLOADS_RESTORE_PATH,downloadActionPath,downloadRow} from './downloads-contract.js';
import type {DownloadRow} from './downloads-contract.js';
import {ENGINE_WORDS,Face,LanguageFilter,LanguagePicker,baseLanguage,emptyCatalog,engineName,languageName,origin,size,voiceEngine} from './voice-ui';
import type {Catalog,Clip,Voice} from './voice-ui';
import { tr, trn } from './i18n';

const encode=async(blob:Blob)=>{const bytes=new Uint8Array(await blob.arrayBuffer());let data='';for(let i=0;i<bytes.length;i+=0x8000)data+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(data);};
/** Audio files a phone or computer makes: MP3, M4A/AAC (iPhone voice memos, Android recorders), WAV, OGG/Opus, WebM, FLAC, CAF. */
export const VOICE_SAMPLE_ACCEPT='.wav,.mp3,.m4a,.aac,.mp4,.ogg,.oga,.opus,.webm,.flac,.caf,audio/*';
/** Largest file chosen as a sample; only the first 30 seconds are kept after conversion. */
export const VOICE_SAMPLE_MAX_FILE=50*1024*1024;
const SAMPLE_RATE=24000,MAX_SECONDS=30,MIN_SECONDS=3;
/** Convert any recording locally (microphone clip or audio file) to the mono 16-bit PCM WAV the voice library accepts. Nothing leaves this computer. */
async function pcm(blob:Blob):Promise<{wav:Blob;seconds:number}>{const context=new AudioContext({sampleRate:SAMPLE_RATE});try{const audio=await context.decodeAudioData(await blob.arrayBuffer());const seconds=audio.length/audio.sampleRate,length=Math.min(audio.length,Math.floor(audio.sampleRate*MAX_SECONDS)),buffer=new ArrayBuffer(44+length*2),view=new DataView(buffer);const word=(offset:number,s:string)=>{for(let i=0;i<s.length;i++)view.setUint8(offset+i,s.charCodeAt(i));};word(0,'RIFF');view.setUint32(4,36+length*2,true);word(8,'WAVE');word(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,audio.sampleRate,true);view.setUint32(28,audio.sampleRate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);word(36,'data');view.setUint32(40,length*2,true);const channels=Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i));for(let i=0;i<length;i++){let v=0;for(const c of channels)v+=c[i]/channels.length;v=Math.max(-1,Math.min(1,v));view.setInt16(44+i*2,v<0?v*32768:v*32767,true);}return {wav:new Blob([buffer],{type:'audio/wav'}),seconds};}finally{await context.close();}}
/** Plain words for a converted sample: too short, cut to 30 seconds, or ready. */
export function sampleNotice(seconds:number){return seconds<MIN_SECONDS?tr('voice.sampleTooShort'):seconds>MAX_SECONDS?tr('voice.sampleReadyLong'):tr('voice.sampleReady');}
const seconds=(s:number)=>`${Math.floor(s/60)}:${String(Math.round(s%60)).padStart(2,'0')}`;
type Toast={id:number;text:string;undo:boolean;then?:()=>void}|null;
type Job={model:string;stage:'download'|'try';progress?:number}|null;
type Confirm={title:string;words:string;button:string;danger?:boolean;terms?:{words:string;link:string|null};go:()=>void}|null;

// A16: another page (the GenVR Voice tab's Make or copy a voice link) asks Settings › Voice to open New voice.
let newVoiceWanted=false;const newVoiceListeners=new Set<()=>void>();
export function requestNewVoice(){newVoiceWanted=true;newVoiceListeners.forEach(l=>l());}
// A16d: the voices sit in three tabs, the same words as the GenVR Voice tab.
const VOICE_TABS=['mine','ready','examples'] as const;type VoiceTab=typeof VOICE_TABS[number];let lastTab:VoiceTab='mine';// remembered while the app is open (no browser storage)
const TAB_ICON:Record<VoiceTab,UiIconName>={mine:'person',ready:'book',examples:'globe'};
export function VoiceSettings({client}:{client:SessionClient}){
 const [data,setData]=useState<Catalog>(emptyCatalog),[loaded,setLoaded]=useState(false),[view,setView]=useState<'voices'|'engines'>('voices'),[engineFocus,setEngineFocus]=useState('');
 const [selected,setSelected]=useState(''),[filter,setFilter]=useState(''),[lang,setLang]=useState('all'),[tab,setTabState]=useState<VoiceTab>(lastTab);
 const setTab=(t:VoiceTab)=>{lastTab=t;setTabState(t);};
 const [busy,setBusy]=useState(false),[saying,setSaying]=useState<{id:string;phase:'making'|'playing'}|null>(null),[job,setJob]=useState<Job>(null);
 const [toast,setToast]=useState<Toast>(null),[failure,setFailure]=useState(''),[confirm,setConfirm]=useState<Confirm>(null),[sheet,setSheet]=useState<'describe'|'copy'|null>(null);
 useEffect(()=>{const take=()=>{if(newVoiceWanted){newVoiceWanted=false;setSheet('describe');}};take();newVoiceListeners.add(take);return()=>{newVoiceListeners.delete(take);};},[]);
 const [testText,setTestText]=useState(''),[renaming,setRenaming]=useState(false),[stt,setStt]=useState<boolean|null>(null),[mics,setMics]=useState<{id:string;label:string}[]>([]),[mic,setMic]=useState('');
 const alive=useRef(true),audio=useRef<HTMLAudioElement|null>(null),audioUrl=useRef<string|null>(null),listRef=useRef<HTMLDivElement>(null),search=useRef<HTMLInputElement>(null);
 const menu=useMenu();
 // AV17 (D4): each agent can speak with its own voice, saved on its avatar record; without one it uses the Main Agent's.
 const [agentVoices,setAgentVoices]=useState<{id:string;name:string;voice:string|null}[]>([]);
 const stopAudio=()=>{audio.current?.pause();audio.current=null;if(audioUrl.current){URL.revokeObjectURL(audioUrl.current);audioUrl.current=null;}setSaying(s=>s?.phase==='playing'?null:s);};
 useEffect(()=>{void readAgentVoices();},[client]);
 useEffect(()=>{alive.current=true;void refresh();void listening();return()=>{alive.current=false;stopAudio();};},[client]);
 async function request(body?:unknown):Promise<Record<string,unknown>>{const r=await client.request(body?{method:'POST',path:VOICE_LIBRARY_PATH,body}:{method:'GET',path:VOICE_LIBRARY_PATH});if(r.status!==200||!r.body||typeof r.body!=='object')throw Error('The voice action did not complete. Check the voice engines and try again.');return r.body as Record<string,unknown>;}
 async function refresh(){try{const r=await request() as unknown as Catalog;if(alive.current){setData({...emptyCatalog,...r});setMic(r.microphone??'');chooseMicrophone(r.microphone??'');setLoaded(true);setSelected(v=>v&&(r.voices.some(x=>x.id===v))?v:r.selectedVoiceId||r.voices[0]?.id||'');}}catch{if(alive.current){setLoaded(true);setFailure(tr('voice.voicesCouldNotBeRead'));}}}
 async function listening(){
  try{const r=await client.request({method:'GET',path:TRANSCRIBE_PATH} as never);if(alive.current)setStt(r.status===200&&(r.body as {available?:boolean})?.available===true);}catch{if(alive.current)setStt(false);}
  try{const list=(await navigator.mediaDevices?.enumerateDevices?.()??[]).filter(d=>d.kind==='audioinput'&&d.deviceId&&d.deviceId!=='default');if(alive.current)setMics(list.map((d,i)=>({id:d.deviceId,label:d.label||tr('voice.microphone', { value: String(i+1) })})));}catch{/* no microphones to list */}
 }
 const changed=()=>window.dispatchEvent(new Event('girru-voice-changed'));
 async function readAgentVoices(){try{const r=await client.request({method:'GET',path:'/api/agents'} as never);if(r.status!==200)return;const rows=((r.body as {agents?:{id:string;name?:string;subAgentOf?:string|null}[]}).agents??[]).filter(a=>!a.subAgentOf&&a.id!=='small-local-agent');const out=await Promise.all(rows.map(async a=>{const x=await client.request({method:'GET',path:avatarPath(a.id)} as never).catch(()=>null);const v=x&&x.status===200?(x.body as {voice?:unknown}).voice:null;return{id:a.id,name:a.name||'Agent',voice:typeof v==='string'?v:null};}));if(alive.current)setAgentVoices(out);}catch{/* the agents row stays empty */}}
 async function setAgentVoice(agentId:string,voiceId:string){const r=await client.request({method:'POST',path:avatarPath(agentId),body:{action:'voice',voice:voiceId}} as never);if(r.status!==200)throw Error('The agent’s voice could not be saved.');setAgentVoices(list=>list.map(a=>a.id===agentId?{...a,voice:voiceId||null}:a));}
 const useForAgent=(v:Voice,agent:{id:string;name:string;voice:string|null})=>void run(async()=>{const before=agent.voice??'';await setAgentVoice(agent.id,v.id);say(`${agent.name} now speaks with ${v.name}`,()=>void run(async()=>{await setAgentVoice(agent.id,before);}));});
 const agentItems=(v:Voice):MenuItem[]=>agentVoices.length?agentVoices.map(a=>({label:a.name,checked:a.voice===v.id,run:()=>a.voice===v.id?void run(async()=>{await setAgentVoice(a.id,'');say(`${a.name} speaks with the Main Agent’s voice again`,()=>void run(async()=>{await setAgentVoice(a.id,v.id);}));}):useForAgent(v,a)})):[{label:tr('voice.noAgentsYet'),disabled:true,run:()=>{}}];
 const usedBy=(v:Voice)=>[...(v.id===data.selectedVoiceId?['Main Agent']:[]),...agentVoices.filter(a=>a.voice===v.id).map(a=>a.name)];
 const say=(text:string,undo?:()=>void)=>setToast({id:Date.now(),text,undo:!!undo,then:undo});
 async function play(result:Record<string,unknown>,id=''){if(typeof result.data!=='string')return;stopAudio();const bytes=Uint8Array.from(atob(result.data),c=>c.charCodeAt(0));const url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));audioUrl.current=url;audio.current=new Audio(url);audio.current.onended=stopAudio;audio.current.onerror=()=>{stopAudio();setFailure(tr('voice.recordingCouldNotBePlayed'));};setSaying({id,phase:'playing'});await audio.current.play();}
 async function wait(result:Record<string,unknown>,progress?:(p:number)=>void){let r=result;const start=Date.now();while(r.status==='running'){if(!alive.current)return null;if(Date.now()-start>1805000)throw Error('This took too long. Try again.');await new Promise(resolve=>setTimeout(resolve,1200));r=await request({action:'job',jobId:r.id});const p=r.progress as {completed?:number;total?:number}|undefined;if(progress&&p?.total)progress(Math.min(1,Number(p.completed)/Number(p.total)));}
  if(r.status==='failed')throw Error(r.errorCode==='disk_space'?'There is not enough free space on this computer.':r.errorCode==='language_unsupported'?'This engine does not speak that language.':'The voice engine could not finish. Check Voice engines.');return (r.result??r) as Record<string,unknown>;}
 // DOWNLOADS-01 (DL5): portable engines are App Store › Downloads items (voice-<engine>). Their files come through
 // Downloads, so the progress shows here, in Downloads and in the footer. Not listed there (or not the owner): as before.
 const [dl,setDl]=useState<Record<string,DownloadRow>>({});
 async function readDownloads():Promise<Record<string,DownloadRow>>{try{const r=await client.request({method:'GET',path:DOWNLOADS_PATH});const items=r.status===200&&r.body&&typeof r.body==='object'&&Array.isArray((r.body as {items?:unknown}).items)?(r.body as {items:unknown[]}).items:null;if(!items)return {};const next:Record<string,DownloadRow>={};for(const x of items){try{const row=downloadRow(x);if(row.id.startsWith('voice-'))next[row.id.slice(6)]=row;}catch{/* skip */}}if(alive.current)setDl(next);return next;}catch{return {};}}
 async function downloadAction(path:string,body?:unknown){const r=await client.request({method:'POST',path,...(body?{body}:{})});if(r.status!==200||!r.body||typeof r.body!=='object')throw Error(tr('voice.downloadsDidNotTakeIt'));return r.body as {kept?:string};}
 async function follow(id:string,progress:(p:number)=>void){const start=Date.now();for(;;){if(!alive.current)return false;if(Date.now()-start>6*3600000)throw Error(tr('voice.downloadsDidNotTakeIt'));const row=(await readDownloads())[id];
  if(row?.state==='added')return true;if(!row||row.state==='failed')throw Error(tr('voice.downloadFailedInDownloads'));if(row.state==='paused'||row.state==='available')throw Error(tr('voice.downloadStoppedInDownloads'));
  if(row.size)progress(Math.max(.02,Math.min(1,row.received/row.size)));await new Promise(r=>setTimeout(r,1000));}}
 useEffect(()=>{if(view!=='engines')return;let stop=false,was='';const tick=async()=>{const rows=await readDownloads();const now=Object.entries(rows).map(([k,r])=>k+r.state).join();if(was&&now!==was)void refresh();was=now;if(!stop)setTimeout(()=>void tick(),Object.values(rows).some(r=>r.state==='downloading'||r.state==='waiting')?1500:6000);};void tick();return()=>{stop=true;};},[view,client]);
 const engineDownloads:Record<string,EngineDownload>=Object.fromEntries(Object.entries(dl).map(([k,r])=>[k,{state:r.state,progress:r.size?r.received/r.size:null}]));
 async function run(work:()=>Promise<void>){if(busy)return;setBusy(true);setFailure('');try{await work();if(alive.current){await refresh();changed();}}catch(e){if(alive.current)setFailure(e instanceof Error?e.message:tr('voice.voiceActionFailed'));}finally{if(alive.current){setBusy(false);setSaying(s=>s?.phase==='making'?null:s);}}}

 const usable=(v:Voice)=>{const m=data.models.find(m=>m.id===voiceEngine(v,data.engineId));return !!m&&m.installed&&m.runtimeAvailable&&m.compatible&&v.authorization!=='unknown';};
 const inUseEngine=data.models.find(m=>m.id===data.engineId);
 const readyEngine=data.models.some(m=>m.installed&&m.runtimeAvailable&&m.defaultable);
 const main=data.voices.find(v=>v.id===data.selectedVoiceId),chosen=data.voices.find(v=>v.id===selected);
 const q=filter.trim().toLowerCase(),match=(v:Voice)=>(lang==='all'||baseLanguage(v.language)===lang)&&(!q||`${v.name} ${languageName(v.language)}`.toLowerCase().includes(q));
 const forEngine=(v:Voice)=>v.model===data.engineId||(data.engineId==='chatterbox-torch'&&v.model==='chatterbox-multilingual-v3');
 const lists:Record<VoiceTab,Voice[]>={
  mine:data.voices.filter(v=>v.authorization!=='built-in'&&v.authorization!=='publisher-demo'&&match(v)),
  ready:[...data.voices.filter(v=>v.authorization==='built-in'&&forEngine(v)&&match(v)),...data.voices.filter(v=>v.authorization==='built-in'&&!forEngine(v)&&match(v))],
  examples:data.voices.filter(v=>v.authorization==='publisher-demo'&&match(v)),
 };
 const tabTitle:Record<VoiceTab,string>={mine:tr('voice.tabMine'),ready:tr('voice.tabReady'),examples:tr('voice.tabExamples')};
 const tabHint:Record<VoiceTab,string>={mine:tr('voice.groupYourVoices'),ready:tr('voice.tabReadyHint'),examples:tr('voice.groupLanguageExamples')};
 const visible=lists[tab],otherTab=VOICE_TABS.find(t=>t!==tab&&lists[t].length);
 const firstOther=visible.findIndex(v=>!forEngine(v));
 // A16c: a language choice shows at once: the list starts at the top and the first voice of that language is selected.
 useEffect(()=>{listRef.current?.scrollTo?.({top:0});const first=visible[0];setSelected(v=>first&&!visible.some(x=>x.id===v)?first.id:v);},[lang,tab]);
 // VOICE-LANG-01: the test sentence is in the voice's own language and never names a person.
 useEffect(()=>{if(chosen)setTestText(sampleSentence(chosen.language));setRenaming(false);},[chosen?.id]);

 // ---- voice actions (same verbs everywhere: Listen, Use for Main Agent, Rename, Save as file, Duplicate, Forget) ----
 const listen=(v:Voice,text?:string)=>void run(async()=>{stopAudio();setSaying({id:v.id,phase:'making'});const r=await request(text?{action:'speak',voiceId:v.id,language:v.language,text}:{action:'preview',voiceId:v.id});if(r.data){await play(r,v.id);return;}const clip=await wait(r);if(clip?.audioId)await play(await request({action:'audio',audioId:clip.audioId}),v.id);});
 // VOICE-DIALECTS-01: the Main Agent's voice says the dialect's sentence (through the chat voice, which loads the dialect).
 const listenDialect=(dialect:string)=>{const v=main;if(!v)return;void run(async()=>{stopAudio();const key='dialect:'+dialect;setSaying({id:key,phase:'making'});
  const chat=async(body:unknown)=>{const r=await client.request({method:'POST',path:CHAT_VOICE_PATH,body});if(r.status!==200||!r.body||typeof r.body!=='object')throw Error(r.status===409?tr('voice.busyTryAgain'):tr('voice.voiceActionFailed'));return r.body as Record<string,unknown>;};
  let b=await chat({action:'speak',voiceId:v.id,language:'ar',text:DIALECT_SAMPLES[dialect]??DIALECT_SAMPLES[''],dialect});const id=b.id;const start=Date.now();
  while(b.status==='working'){if(!alive.current||Date.now()-start>180000)return;await new Promise(r=>setTimeout(r,700));b=await chat({action:'job',id});}
  if(b.status!=='done'||typeof b.audio!=='string')throw Error(tr('voice.voiceActionFailed'));await play({data:b.audio},key);});};
 const useFor=(v:Voice)=>void run(async()=>{const before=data.selectedVoiceId;await request({action:'assign',voiceId:v.id});say(tr('voice.toastMainAgentSpeaksWith',{name:v.name}),before?()=>void run(async()=>{await request({action:'assign',voiceId:before});}):undefined);});
 const rename=(v:Voice,name:string)=>{const n=name.trim();setRenaming(false);if(!n||n===v.name)return;void run(async()=>{await request({action:'rename',voiceId:v.id,name:n.slice(0,80)});say(tr('voice.toastRenamedTo',{name:n}),()=>void run(async()=>{await request({action:'rename',voiceId:v.id,name:v.name});}));});};
 const forget=(v:Voice)=>{const next=visible[visible.indexOf(v)+1]??visible[visible.indexOf(v)-1];void run(async()=>{await request({action:'forget',voiceId:v.id});setSelected(next?.id??'');say(tr('voice.toastForgotten',{name:v.name}),()=>void run(async()=>{await request({action:'restore',voiceId:v.id});setSelected(v.id);}));});};
 const duplicate=(v:Voice)=>void run(async()=>{const r=await request({action:'duplicate',voiceId:v.id});if(typeof r.voiceId==='string'){setSelected(r.voiceId);setTab('mine');const id=r.voiceId;say(tr('voice.toastCopyMade',{name:v.name}),()=>void run(async()=>{await request({action:'forget',voiceId:id});setSelected(v.id);}));}});
 const saveFile=(v:Voice)=>void run(async()=>{const r=await request({action:'export_voice',voiceId:v.sourceId??v.id});if(typeof r.data!=='string')throw Error('The voice could not be saved as a file.');const bytes=Uint8Array.from(atob(r.data),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'})),a=document.createElement('a');a.href=url;a.download=typeof r.filename==='string'?r.filename:`${v.name}.wav`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
 const voiceItems=(v:Voice):MenuItem[]=>[{label:tr('voice.listen'),icon:'play',shortcut:'Space',disabled:!usable(v),run:()=>listen(v)},{label:tr('voice.useForMainAgent'),icon:'check',shortcut:'⌘↩',disabled:!usable(v)||v.id===data.selectedVoiceId,run:()=>useFor(v)},{label:tr('voice.useForAnAgent'),icon:'person',disabled:!usable(v)||!agentVoices.length,run:()=>{const el=listRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(v.id)}"]`)??document.body;setTimeout(()=>menu.at({type:'click',currentTarget:el,preventDefault(){},stopPropagation(){}} as never,agentItems(v)));}},'sep',{label:tr('voice.rename'),icon:'pencil',shortcut:'↩',run:()=>{setSelected(v.id);setTimeout(()=>setRenaming(true));}},{label:tr('voice.saveAsFile'),icon:'file',shortcut:'⇧⌘S',disabled:v.authorization==='built-in',run:()=>saveFile(v)},{label:tr('voice.duplicate'),icon:'copy',shortcut:'⌘D',run:()=>duplicate(v)},'sep',{label:tr('voice.forget'),icon:'trash',shortcut:'⌫',danger:true,run:()=>forget(v)}];
 function listKeys(e:ReactKeyboardEvent){
  if(!chosen||(e.target as HTMLElement).closest('input,textarea'))return;const mod=e.metaKey||e.ctrlKey,i=visible.indexOf(chosen);
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const n=visible[i+(e.key==='ArrowDown'?1:-1)];if(n){setSelected(n.id);listRef.current?.querySelector<HTMLElement>(`[data-id="${n.id}"]`)?.focus();}}
  else if(e.key===' '){e.preventDefault();if(saying)stopAudio();else if(usable(chosen))listen(chosen);}
  else if(e.key==='Enter'&&mod){e.preventDefault();if(usable(chosen)&&chosen.id!==data.selectedVoiceId)useFor(chosen);}
  else if(e.key==='Enter'){e.preventDefault();setRenaming(true);}
  else if((e.key==='Backspace'||e.key==='Delete')&&!busy){e.preventDefault();forget(chosen);}
  else if(mod&&e.key.toLowerCase()==='d'){e.preventDefault();duplicate(chosen);}
  else if(mod&&e.shiftKey&&e.key.toLowerCase()==='s'){e.preventDefault();if(chosen.authorization!=='built-in')saveFile(chosen);}
  else if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))menu.at(e,voiceItems(chosen));
 }
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(sheet||confirm)return;const mod=e.metaKey||e.ctrlKey;
  if(mod&&e.key.toLowerCase()==='n'&&view==='voices'){e.preventDefault();setSheet('describe');}
  else if(mod&&e.key.toLowerCase()==='f'&&view==='voices'){e.preventDefault();search.current?.focus();}
  else if(mod&&e.key==='['&&view==='engines'){e.preventDefault();setView('voices');}
  else if(mod&&e.key.toLowerCase()==='z'&&toast?.then&&!(e.target as HTMLElement).closest?.('input,textarea')){e.preventDefault();const t=toast.then;setToast(null);t();}
  else if(e.key==='Escape'&&saying){stopAudio();}};
  window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[sheet,confirm,view,toast,saying]);

 // ---- engines: one Download = runtime + model, used at once (D1) with Undo ----
 const engineActions:EngineActions={
  refresh:()=>void refresh(),
  languages:list=>void run(async()=>{await request({action:'languages',languages:list});}),
  use:id=>void run(async()=>{const before=data.engineId;await request({action:'default_engine',model:id});say(tr('voice.toastEngineInUse',{name:engineName(id)}),before?()=>void run(async()=>{await request({action:'default_engine',model:before});}):undefined);}),
  remove:m=>{const row=dl[m.id];if(row?.state==='added'){void run(async()=>{const r=await downloadAction(downloadActionPath(row.id,'forget'));await readDownloads();const kept=r.kept;say(tr('voice.toastEngineForgotten',{name:engineName(m.id)}),kept?()=>void run(async()=>{await downloadAction(DOWNLOADS_RESTORE_PATH,{kept});await readDownloads();}):undefined);});return;}
   setConfirm({title:tr('voice.remove', { engineName: String(engineName(m.id)) }),words:tr('voice.removeEngineWords',{size:String(size(m.downloadBytes))}),button:tr('voice.removeDownloadButton'),danger:true,go:()=>void run(async()=>{await wait(await request({action:'remove',model:m.id,confirm:true}));say(tr('voice.toastEngineRemoved',{name:engineName(m.id)}));})});},
  install:m=>{const row=dl[m.id],terms=row?.licence.accept&&!row.accepted?{words:row.licence.words,link:row.licence.terms}:undefined;
   setConfirm({title:tr('voice.download2', { engineName: String(engineName(m.id)) }),words:m.installed?tr('voice.finishSetupWords'):tr(m.runtimeAvailable?'voice.installEngineWords':'voice.installEngineWordsWithRuntime',{size:String(size(m.downloadBytes))}),terms,button:m.installed?tr('voice.finishSetup'):terms?tr('voice.acceptAndDownload',{size:String(size(m.downloadBytes))}):tr('voice.download',{size:String(size(m.downloadBytes))}),go:()=>void run(async()=>{
   const before=data.engineId;setJob({model:m.id,stage:'download',progress:.05});
   try{if(!m.runtimeAvailable)await wait(await request({action:'install_runtime',model:m.id,confirm:true}));
    if(row){await downloadAction(downloadActionPath(row.id,'add'),{accept:!!terms});if(!await follow(m.id,p=>setJob({model:m.id,stage:'download',progress:p})))return;await refresh();}
    else await wait(await request({action:'install',model:m.id,confirm:true}),p=>setJob({model:m.id,stage:'download',progress:p}));
    if(m.defaultable){setJob({model:m.id,stage:'try',progress:.9});await request({action:'default_engine',model:m.id});say(tr('voice.toastEngineReadyInUse',{name:engineName(m.id)}),before&&before!==m.id?()=>void run(async()=>{await request({action:'default_engine',model:before});}):undefined);}
    else say(tr('voice.toastEngineReady',{name:engineName(m.id)}));}finally{if(alive.current)setJob(null);}
  })});},
  show:()=>window.dispatchEvent(new CustomEvent('girru:open-place',{detail:{place:'downloads'}})),
 };
 const openEngines=(focus='')=>{setEngineFocus(focus);setView('engines');};

 const recent=chosen?data.recordings.filter(c=>c.voiceId===(chosen.sourceId??chosen.id)).slice(-3).reverse():[];
 const parts=chosen&&testText.trim()?speechParts(testText,{fixed:data.language,appLanguage:chosen.language}):[];
 const visibleCount=data.voices.length;

 if(view==='engines')return <div className="voice-settings vs" aria-label={tr('voice.voiceSettings')}><VoiceEngines data={data} busy={busy} job={job} downloads={engineDownloads} stt={stt} actions={engineActions} focus={engineFocus} onBack={()=>setView('voices')}/>{failure&&<p className="vs-failure" role="alert">{failure}</p>}{confirmSheet()}<Notice toast={toast} onUndo={()=>{const t=toast?.then;setToast(null);t?.();}} onDone={id=>setToast(t=>t?.id===id?null:t)}/></div>;

 function confirmSheet(){return confirm&&<Sheet title={confirm.title} onClose={()=>setConfirm(null)} actions={<><button type="button" onClick={()=>setConfirm(null)}>{tr('voice.cancel')}</button><button type="button" className="primary" data-danger={confirm.danger||undefined} onClick={()=>{const go=confirm.go;setConfirm(null);go();}}>{confirm.button}</button></>}><p>{confirm.words}</p>{confirm.terms&&<p>{tr('voice.termsAsk',{words:confirm.terms.words})}{confirm.terms.link&&<> <a href={confirm.terms.link} target="_blank" rel="noreferrer">{tr('voice.readTerms')}</a></>}</p>}</Sheet>;}

 const recommended=data.models.find(m=>m.id===data.recommendedEngine);
 return <div className="voice-settings vs" aria-label={tr('voice.voiceSettings')}>
  <div className="vs-toolbar">
   <span className="vs-push vs-search"><UiIcon name="search" size={12}/><input ref={search} type="search" aria-label={tr('voice.searchVoices')} placeholder={tr('voice.searchVoices')} value={filter} onChange={e=>setFilter(e.target.value)}/></span>
   <LanguageFilter voices={data.voices} value={lang} onChange={setLang}/>
   <IconButton icon="plus" label={tr('voice.newVoice')} shortcut="⌘N" onClick={()=>setSheet('describe')}/>
   <IconButton icon="more" label={tr('voice.more')} onClick={e=>menu.at(e,[{label:tr('voice.voiceEngines2'),icon:'cpu',run:()=>openEngines()},{label:tr('voice.addAVoiceFile'),icon:'file',run:()=>setSheet('copy')},'sep',{label:tr('voice.stopPlayback'),icon:'stop',shortcut:'Esc',disabled:!saying,run:stopAudio}])}/>
  </div>
  {loaded&&!readyEngine?<div className="vs-empty">
   <span className="vs-empty-icon"><UiIcon name="speaker" size={28}/></span><b>{tr('voice.giveYourAgentsAVoice')}</b>
   <small>{tr('voice.girruDownloadsOneVoiceEngine')}</small>
   <span className="vs-label">{tr('voice.yourAgentsSpeak')}</span>
   <span className="vs-chips">{data.yourLanguages.map(l=><span key={l} className="vs-chip"><UiIcon name="check" size={11}/>{languageName(l)}</span>)}<LanguagePicker label={tr('voice.addALanguage')} value={data.yourLanguages[0]??'en'} top={data.yourLanguages} onChange={l=>{if(!data.yourLanguages.includes(l))engineActions.languages([...data.yourLanguages,l]);}}/></span>
   {recommended?<><button type="button" className="primary" disabled={busy||!!job||recommended.fit.needsSpace} onClick={()=>engineActions.install(recommended)}><UiIcon name="download" size={14}/>{job?tr('voice.downloading'):tr('voice.downloadRecommended', { size: String(size(recommended.downloadBytes)) })}</button>
    <small>{tr('voice.recommendedForThis')} {data.computer?.platform==='darwin'?tr('voice.mac'):'computer'} and {data.yourLanguages.map(languageName).join(' + ')}: {ENGINE_WORDS[recommended.id]?.says.toLowerCase()}.</small></>:<small>{tr('voice.noEngineSpeaksAllYour')}</small>}
   <button type="button" className="link-button" onClick={()=>openEngines()}>{tr('voice.chooseAnotherEngine')}</button>
  </div>:<div className="vs-split">
   <main className="vs-main">
    <section className="vs-card" aria-label={tr('voice.mainAgent')}>
     <div className="vs-card-row">{main?<Face voice={main} size={38}/>:<span className="vs-face" data-kind="engine" style={{inlineSize:38,blockSize:38}}><UiIcon name="speaker" size={19}/></span>}
      <span className="vs-who"><small>{tr('voice.mainAgentSpeaksWith')}</small><b dir="auto">{main?.name??tr('voice.noVoiceYet')}</b><small>{main?`${languageName(main.language)} · ${origin(main)}`:tr('voice.pickAVoiceBelowAnd')}</small></span>
      <span className="vs-push vs-row-actions">{main&&<IconButton icon={saying?.id===main.id?'stop':'play'} label={saying?.id===main.id?tr('voice.stop'):tr('voice.listen')} shortcut={saying?.id===main.id?'Esc':undefined} disabled={!usable(main)} onClick={()=>saying?.id===main.id?stopAudio():listen(main)}/>}
       <button type="button" onClick={e=>menu.at(e,data.voices.filter(usable).slice(0,30).map(v=>({label:v.name,checked:v.id===data.selectedVoiceId,run:()=>useFor(v)})))}>{tr('voice.change')}</button></span></div>
     <hr/>
     <div className="vs-card-row vs-small"><label className="vs-toggle"><input type="checkbox" role="switch" aria-label={tr('voice.readRepliesAloud')} checked={data.readAloud} disabled={busy} onChange={e=>{const on=e.target.checked;void run(async()=>{await request({action:'preferences',readAloud:on,language:data.language});});}}/>{tr('voice.readRepliesAloud')}</label>
      <span className="vs-inline">{tr('voice.language')} <LanguagePicker label={tr('voice.speechLanguage')} automatic value={data.language} top={data.yourLanguages} disabled={busy} onChange={l=>{setLang(l==='auto'?'all':baseLanguage(l));void run(async()=>{await request({action:'preferences',readAloud:data.readAloud,language:l});});}}/></span>
      <span className="vs-push vs-muted vs-inline"><UiIcon name="cpu" size={13}/>{inUseEngine?engineName(inUseEngine.id):tr('voice.noEngineInUse')}<button type="button" className="link-button" onClick={()=>openEngines(data.engineId)}>{tr('voice.change')}</button></span></div>
     {/* VOICE-DIALECTS-01: Arabic shows its dialects underneath; each says a sentence in it before you choose. */}
     {(()=>{const spoken=data.language==='auto'?baseLanguage(main?.language??''):baseLanguage(data.language);const list=(data.dialects??[]).filter(d=>d.language===spoken);if(!main||list.length===0)return null;
      const rows=[{id:'',name:tr('voice.dialectModel')},...list];
      return <div className="vs-dialects" role="radiogroup" aria-label={tr('voice.dialect')}><small className="vs-muted">{tr('voice.dialectHint',{name:main.name})}</small>
       {rows.map(d=>{const on=(data.dialect??'')===d.id,key='dialect:'+d.id,playing=saying?.id===key;return <div key={key} className="vs-dialect" data-on={on||undefined}>
        <button type="button" role="radio" aria-checked={on} disabled={busy} className="vs-dialect-pick" onClick={()=>{if(!on)void run(async()=>{await request({action:'dialect',dialect:d.id});});}}>
         <UiIcon name={on?'check':'globe'} size={14}/><b>{d.name}</b><span dir="rtl" className="vs-muted">{DIALECT_SAMPLES[d.id]??''}</span></button>
        <IconButton icon={playing?'stop':'play'} label={playing?tr('voice.stop'):tr('voice.listen')} disabled={!usable(main)||busy&&!playing} onClick={()=>playing?stopAudio():listenDialect(d.id)}/></div>;})}</div>;})()}
     <hr/>
     <div className="vs-card-row vs-small"><b className="vs-inline"><UiIcon name="mic" size={14}/>{tr('voice.listening2')}</b>
      {mics.length>0&&<select aria-label={tr('voice.microphone2')} value={mic} onChange={e=>{const id=e.target.value;setMic(id);chooseMicrophone(id);void run(async()=>{await request({action:'microphone',deviceId:id});});}}><option value="">{tr('voice.systemMicrophone')}</option>{mics.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select>}
      <span className="vs-inline vs-muted" title={tr('voice.holdSpaceInAChat')}>{tr('voice.holdToTalk')} <kbd>⌥Space</kbd></span>
      <span className="vs-push vs-muted vs-inline"><UiIcon name="cpu" size={13}/>{stt===null?tr('voice.checking'):stt?tr('voice.whisperOnThisComputer'):tr('voice.whisperIsNotSetUp')}<button type="button" className="link-button" onClick={()=>openEngines()}>{tr('voice.change')}</button></span></div>
    </section>
    <div className="vs-list" ref={listRef} role="listbox" aria-label={tr('voice.voices')} onKeyDown={listKeys}>
     {visibleCount>0&&<div className="dk-segmented vs-tabs" role="radiogroup" aria-label={tr('voice.voiceKinds')} onKeyDown={e=>{if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft')return;e.preventDefault();e.stopPropagation();const next=VOICE_TABS[(VOICE_TABS.indexOf(tab)+(e.key==='ArrowRight'?1:2))%3];setTab(next);(e.currentTarget.querySelector(`[data-tab="${next}"]`) as HTMLElement|null)?.focus();}}>{VOICE_TABS.map(t=><button type="button" role="radio" key={t} aria-checked={tab===t} data-tab={t} tabIndex={tab===t?0:-1} title={`${tabHint[t]} · ${lists[t].length}`} onClick={()=>setTab(t)}><UiIcon name={TAB_ICON[t]} size={13}/>{tabTitle[t]}</button>)}</div>}
     {visible.map((v,i)=><Fragment key={v.id}>{tab==='ready'&&i===firstOther&&i>0&&<h4 className="vs-sub">{tr('voice.otherEngines')}</h4>}<button type="button" role="option" data-id={v.id} className="vs-voice" aria-selected={selected===v.id} tabIndex={selected===v.id?0:-1} data-dim={!usable(v)||undefined} onClick={()=>setSelected(v.id)} onDoubleClick={()=>usable(v)&&listen(v)} onContextMenu={e=>{setSelected(v.id);menu.at(e,voiceItems(v));}}>
       <Face voice={v}/><span className="vs-voice-text"><span dir="auto">{v.name}</span><small>{languageName(v.language)} · {origin(v)}</small></span>
       {v.id===data.selectedVoiceId?<span className="vs-pill">{tr('voice.mainAgent')}</span>:saying?.id===v.id?<UiIcon name="speaker" size={14}/>:tab==='ready'&&!forEngine(v)?<span className="vs-engine-mark" title={tr('voice.needsEngine',{engine:engineName(v.model)})}><UiIcon name="cpu" size={13}/></span>:null}</button></Fragment>)}
     {visibleCount>0&&!visible.length&&otherTab&&<p className="vs-muted vs-pad">{tr('voice.noneInTab',{tab:tabTitle[tab]})} <button type="button" className="link-button" onClick={()=>setTab(otherTab)}>{tr('voice.someInTab',{count:lists[otherTab].length,tab:tabTitle[otherTab]})}</button></p>}
     {visibleCount===0&&<p className="vs-muted vs-pad">{tr('voice.noVoicesYetPressNew')}</p>}
     {visibleCount>0&&q&&!visible.length&&!otherTab&&<p className="vs-muted vs-pad">{trn('voice.noVoiceMatches', { filter: filter })}</p>}
     {visibleCount>0&&!q&&lang!=='all'&&!visible.length&&!otherTab&&<p className="vs-muted vs-pad">{tr('voice.noVoiceInLanguage',{language:languageName(lang)})} <button type="button" className="link-button" onClick={()=>setLang('all')}>{tr('voice.showAllLanguages')}</button></p>}
    </div>
   </main>
   <aside className="vs-inspector" aria-label={tr('voice.selectedVoice')}>{chosen?<>
    <div className="vs-insp-head"><Face voice={chosen} size={44}/>
     <span className="vs-who">{renaming?<input autoFocus aria-label={tr('voice.voiceName')} maxLength={80} defaultValue={chosen.name} onBlur={e=>rename(chosen,e.currentTarget.value)} onKeyDown={e=>{if(e.key==='Enter')rename(chosen,e.currentTarget.value);if(e.key==='Escape'){e.stopPropagation();setRenaming(false);}}}/>:<b dir="auto">{chosen.name}</b>}<small>{languageName(chosen.language)} · {origin(chosen)}</small></span>
     <span className="vs-push"><IconButton icon="more" label={tr('voice.more')} onClick={e=>menu.at(e,voiceItems(chosen).filter(i=>i==='sep'||![tr('voice.listen'),tr('voice.useForMainAgent')].includes(i.label)))}/></span></div>
    {chosen.description&&<p>{chosen.description}</p>}
    {usable(chosen)?<>
     <div className="vs-listen">{saying?.id===chosen.id?<IconButton icon="stop" label={tr('voice.stop')} shortcut="Esc" onClick={stopAudio}/>:<IconButton icon="play" label={tr('voice.listen')} shortcut="Space" disabled={busy} onClick={()=>listen(chosen)}/>}<span className="vs-wave" data-on={saying?.id===chosen.id&&saying.phase==='playing'||undefined} aria-hidden="true">{Array.from({length:22},(_,i)=><i key={i} style={{blockSize:`${30+Math.abs(Math.sin(i*1.7))*70}%`}}/>)}</span></div>
     <label className="vs-label" htmlFor="vs-try">{tr('voice.tryASentence')}</label>
     <span className="vs-try"><textarea id="vs-try" aria-label={tr('voice.tryASentence')} dir="auto" maxLength={1200} value={testText} onChange={e=>setTestText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&testText.trim()){e.preventDefault();listen(chosen,testText);}}}/><IconButton icon="speaker" label={tr('voice.sayIt')} shortcut="⌘↩" disabled={busy||!testText.trim()} onClick={()=>listen(chosen,testText)}/></span>
     {parts.length>1&&<span className="vs-parts">{parts.map((p,i)=><span key={i} className="vs-part" data-n={i%2}><small>{languageName(p.language)}</small><span dir="auto">{p.text}</span></span>)}</span>}
     {saying?.id===chosen.id&&saying.phase==='making'&&<div className="vs-progress"><span><UiIcon name="clock" size={13}/>{tr('voice.makingSpeech')}</span><span className="vs-bar vs-moving"><i/></span></div>}
    </>:<p className="vs-warn"><UiIcon name="alert" size={15}/><span>{trn('voice.thisVoiceNeedsWhichIs', { engineName: engineName(voiceEngine(chosen,data.engineId)) })} <button type="button" className="link-button" onClick={()=>openEngines(voiceEngine(chosen,data.engineId))}>{tr('voice.voiceEngines2')}</button></span></p>}
    <span className="vs-used"><small className="vs-muted">{tr('voice.usedBy')} {usedBy(chosen).join(', ')||tr('voice.noAgentYet')}</small><button type="button" className="link-button" disabled={busy||!usable(chosen)} onClick={e=>menu.at(e,agentItems(chosen))}>{tr('voice.useForAnAgent')}</button></span>
    {chosen.id===data.selectedVoiceId?<span className="vs-ok"><UiIcon name="check" size={13}/>{tr('voice.mainAgentUsesThisVoice')}</span>:<button type="button" className="primary" disabled={busy||!usable(chosen)} onClick={()=>useFor(chosen)}>{tr('voice.useForMainAgent')}</button>}
    {recent.length>0&&<><hr/><span className="vs-label">{tr('voice.recent')}</span>{recent.map(c=><button type="button" key={c.id} className="vs-recent" disabled={busy} onClick={()=>void run(async()=>{await play(await request({action:'audio',audioId:c.id}),chosen.id);})}><UiIcon name="play" size={12}/><span dir="auto">“{c.text.slice(0,40)}{c.text.length>40?'…':''}”</span><small>{seconds(c.duration)}</small></button>)}</>}
   </>:<p className="vs-muted">{tr('voice.chooseAVoiceToListen')}</p>}</aside>
  </div>}
  {failure&&<p className="vs-failure" role="alert">{failure}</p>}
  <ContextMenu menu={menu.menu} onClose={menu.close}/>
  {sheet&&<NewVoice mode={sheet} setMode={setSheet} data={data} busy={busy} request={request} wait={wait} play={play} onEngines={()=>{setSheet(null);openEngines(sheet==='describe'?'voice-design-4bit':'chatterbox-multilingual-v3');}} onClose={()=>setSheet(null)} onSaved={(id,name)=>{setSheet(null);void refresh().then(()=>{setSelected(id);setTab('mine');changed();say(tr('voice.toastSaved',{name}));});}}/>}
  {confirmSheet()}
  <Notice toast={toast} onUndo={()=>{const t=toast?.then;setToast(null);t?.();}} onDone={id=>setToast(t=>t?.id===id?null:t)}/>
 </div>;
}

/** New voice: describe it (three tries, pick one) or copy a voice (read a sentence, say whose voice it is). */
function NewVoice({mode,setMode,data,busy,request,wait,play,onEngines,onClose,onSaved}:{mode:'describe'|'copy';setMode:(m:'describe'|'copy')=>void;data:Catalog;busy:boolean;request:(b?:unknown)=>Promise<Record<string,unknown>>;wait:(r:Record<string,unknown>)=>Promise<Record<string,unknown>|null>;play:(r:Record<string,unknown>,id?:string)=>Promise<void>;onEngines:()=>void;onClose:()=>void;onSaved:(id:string,name:string)=>void}){
 const ready=(id:string)=>data.models.some(m=>m.id===id&&m.installed&&m.runtimeAvailable);
 const canDescribe=ready('voice-design-4bit')&&ready('chatterbox-multilingual-v3'),canCopy=data.models.some(m=>ENGINE_WORDS[m.id]?.copies&&m.installed&&m.runtimeAvailable);
 const designer=data.models.find(m=>m.id==='voice-design-4bit');
 const [who,setWho]=useState<'male'|'female'|'child'>('female'),[age,setAge]=useState('Adult'),[how,setHow]=useState(''),[language,setLanguage]=useState(data.yourLanguages[0]??'en'),[name,setName]=useState('');
 const [tries,setTries]=useState<Clip[]>([]),[pick,setPick]=useState(''),[working,setWorking]=useState(''),[error,setError]=useState('');
 const [sample,setSample]=useState<Blob|null>(null),[sampleName,setSampleName]=useState(''),[recording,setRecording]=useState(0),[speaker,setSpeaker]=useState<'self'|'other'|''>(''),[other,setOther]=useState('');
 const rec=useRef<{stop():Promise<Blob>}|null>(null),tick=useRef<ReturnType<typeof setInterval>|undefined>(undefined),file=useRef<HTMLInputElement>(null);
 useEffect(()=>()=>{clearInterval(tick.current);void rec.current?.stop();},[]);
 useEffect(()=>{setTries([]);setPick('');},[who,age,how,language]);
 async function makeTries(){setError('');setTries([]);setPick('');const text=sampleSentence(language),description=`${age} ${who==='male'?'man':who==='female'?'woman':'child-style character'}. ${how}`.slice(0,400);
  try{for(let n=1;n<=3;n++){setWorking(tr('voice.makingTry',{n:String(n)}));const r=await wait(await request({action:'design',language,voiceType:who,description,text}));if(!r)return;const clip={...(r as unknown as Clip),id:String(r.id??r.audioId)};setTries(t=>[...t,clip]);if(n===1)setPick(clip.id);}}catch(e){setError(e instanceof Error?e.message:tr('voice.theVoiceCouldNotBe'));}finally{setWorking('');}}
 async function stopRec(){clearInterval(tick.current);const d=rec.current;rec.current=null;setRecording(0);if(!d)return;try{const {wav,seconds}=await pcm(await d.stop());if(seconds<MIN_SECONDS){setSample(null);setError(sampleNotice(seconds));}else{setSample(wav);setSampleName(seconds>MAX_SECONDS?tr('voice.yourRecordingFirst30'):tr('voice.yourRecording'));}}catch{setError(tr('voice.theRecordingCouldNotBe'));}}
 async function startRec(){setError('');try{const d=await browserMic.open();rec.current=d;setSample(null);const t0=Date.now();setRecording(1);tick.current=setInterval(()=>{const s=(Date.now()-t0)/1000;setRecording(Math.max(1,s));if(s>=30)void stopRec();},250);}catch(e){setError(e instanceof Error&&e.name==='NotFoundError'?tr('voice.noMicrophoneIsConnectedConnect'):tr('voice.girruMayNotUseThe'));}}
 const save=async()=>{setError('');setWorking(tr('voice.savingWorking'));try{
  if(mode==='describe'){const v=await request({action:'save_design',audioId:pick,name:name.trim()});onSaved(String(v.id),name.trim());}
  else if(sample){const v=await request({action:'clone',name:name.trim(),language,consent:true,audio:await encode(sample),speaker:speaker==='other'?{kind:'other',name:other.trim()}:{kind:'self'}});onSaved(String(v.id),name.trim());}
 }catch(e){setError(e instanceof Error?e.message:tr('voice.theVoiceCouldNotBe2'));}finally{setWorking('');}};
 const ok=mode==='describe'?!!pick&&!!name.trim():!!sample&&!!name.trim()&&(speaker==='self'||speaker==='other'&&!!other.trim())&&!recording;
 const describeLangs=designer?.languages.length?designer.languages:VOICE_LANGUAGES;
 return <Sheet title={tr('voice.newVoice2')} wide onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('voice.cancel')}</button><button type="button" className="primary" disabled={!ok||busy||!!working} onClick={()=>void save()}>{tr('voice.saveVoice')}</button></>}>
  <div className="vs vs-sheet">
  <div className="seg" role="radiogroup" aria-label={tr('voice.howToMakeTheVoice')}>{(['describe','copy'] as const).map(m=><button type="button" role="radio" key={m} aria-checked={mode===m} onClick={()=>{setMode(m);setError('');}}>{m==='describe'?tr('voice.describeIt'):tr('voice.copyAVoice')}</button>)}</div>
  {mode==='describe'?(!canDescribe?<p className="vs-warn"><UiIcon name="alert" size={15}/><span>{tr('voice.makingAVoiceFromA')}{designer&&!designer.compatible?tr('voice.whichNeedAnAppleChip'):''}. <button type="button" className="link-button" onClick={onEngines}>{tr('voice.voiceEngines2')}</button></span></p>:<div className="vs-form">
   <span className="vs-label">{tr('voice.whoSpeaks')}</span>
   <div className="vs-who-row"><div className="vs-tiles" role="radiogroup" aria-label={tr('voice.whoSpeaks2')}>{([['male','voice.whoMan'],['female','voice.whoWoman'],['child','voice.whoChild']] as const).map(([k,key])=>{const t=tr(key);return <button type="button" role="radio" key={k} aria-checked={who===k} onClick={()=>setWho(k)}><Face voice={{id:k,name:t,language:'en',model:'',voiceType:k}} size={34}/>{t}</button>;})}</div>
    <span className="vs-col"><span className="vs-label">{tr('voice.age')}</span><span className="seg small" role="radiogroup" aria-label={tr('voice.age')}>{([['Young','voice.ageYoung'],['Adult','voice.ageAdult'],['Older','voice.ageOlder']] as const).map(([a,key])=><button type="button" role="radio" key={a} aria-checked={age===a} onClick={()=>setAge(a)}>{tr(key)}</button>)}</span></span></div>
   <div className="vs-two"><label className="vs-col vs-grow"><span className="vs-label">{tr('voice.howShouldItSound')}</span><textarea aria-label={tr('voice.howShouldItSound2')} maxLength={360} placeholder={tr('voice.softAndCalmSpeaksSlowly')} value={how} onChange={e=>setHow(e.target.value)}/></label>
    <span className="vs-col"><span className="vs-label">{tr('voice.speaks')}</span><LanguagePicker label={tr('voice.speaks')} value={describeLangs.includes(language)?language:describeLangs[0]} only={describeLangs} top={data.yourLanguages} onChange={setLanguage}/></span></div>
   {tries.length===0?<button type="button" disabled={!!working||busy} onClick={()=>void makeTries()}><UiIcon name="sparkle" size={14}/>{working||tr('voice.makeThreeTries')}</button>:<>
    <div className="vs-tries" role="radiogroup" aria-label={tr('voice.tries')}>{tries.map((t,i)=><span key={t.id} className="vs-tryone" role="radio" tabIndex={0} aria-checked={pick===t.id} onClick={()=>setPick(t.id)} onKeyDown={e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();setPick(t.id);}}}><IconButton icon="play" label={tr('voice.listenToTry', { value: String(i+1) })} onClick={e=>{e.stopPropagation();setPick(t.id);void request({action:'audio',audioId:t.id}).then(r=>play(r));}}/>{trn('voice.try', { value: i+1 })}</span>)}{working&&<span className="vs-tryone vs-muted">{working}</span>}</div>
    <small className="vs-muted">{tr('voice.pickOneChangeTheWords')}</small></>}
   <label className="vs-col"><span className="vs-label">{tr('voice.name')}</span><input aria-label={tr('voice.voiceName')} maxLength={80} placeholder={tr('voice.luna')} value={name} onChange={e=>setName(e.target.value)}/></label>
  </div>):(!canCopy?<p className="vs-warn"><UiIcon name="alert" size={15}/><span>{tr('voice.copyingAVoiceNeedsNatural')} <button type="button" className="link-button" onClick={onEngines}>{tr('voice.voiceEngines2')}</button></span></p>:<div className="vs-form">
   <small className="vs-muted">{tr('voice.readThisSentenceAloudA')}</small>
   <p className="vs-read" dir="auto">{sampleSentence(language)}</p>
   <div className="vs-record" data-on={recording>0||undefined}><button type="button" className="vs-rec" aria-label={recording?tr('voice.stopRecording'):tr('voice.record')} onClick={()=>recording?void stopRec():void startRec()}><UiIcon name={recording?'stop':'mic'} size={15}/></button><span className="vs-wave" data-on={recording>0||undefined} aria-hidden="true">{Array.from({length:26},(_,i)=><i key={i} style={{blockSize:`${30+Math.abs(Math.sin(i*1.3))*70}%`}}/>)}</span><small>{recording?seconds(recording):sample?sampleName:tr('voice.pressToRecord')}</small>{sample&&!recording&&<IconButton icon="play" label={tr('voice.listenToTheRecording')} onClick={()=>void encode(sample).then(data=>play({data}))}/>}</div>
   <button type="button" className="link-button" onClick={()=>file.current?.click()}>{tr('voice.orChooseARecordingFile')}</button><input ref={file} type="file" hidden aria-label={tr('voice.chooseARecordingFile')} accept={VOICE_SAMPLE_ACCEPT} onChange={e=>{const f=e.target.files?.[0];e.target.value='';setError('');if(!f)return;if(f.size>VOICE_SAMPLE_MAX_FILE){setError(tr('voice.chooseARecordingOf50'));return;}void pcm(f).then(({wav,seconds})=>{if(seconds<MIN_SECONDS){setSample(null);setError(sampleNotice(seconds));}else{setSample(wav);setSampleName(seconds>MAX_SECONDS?tr('voice.fileFirst30',{name:f.name}):f.name);}}).catch(()=>setError(tr('voice.thisFileCouldNotBe')));}}/>
   <span className="vs-label">{tr('voice.whoseVoiceIsThis')}</span>
   <div className="vs-radios" role="radiogroup" aria-label={tr('voice.whoseVoiceIsThis2')}><label><input type="radio" name="vs-speaker" checked={speaker==='self'} onChange={()=>setSpeaker('self')}/>{tr('voice.myOwnVoice')}</label><label><input type="radio" name="vs-speaker" checked={speaker==='other'} onChange={()=>setSpeaker('other')}/>{tr('voice.someoneElseWhoSaidYes')}<input aria-label={tr('voice.theirName')} maxLength={80} placeholder={tr('voice.theirName2')} value={other} onFocus={()=>setSpeaker('other')} onChange={e=>setOther(e.target.value)}/></label></div>
   <small className="vs-muted">{tr('voice.girruKeepsThisAnswerWith')}</small>
   <div className="vs-two"><label className="vs-col vs-grow"><span className="vs-label">{tr('voice.name')}</span><input aria-label={tr('voice.voiceName')} maxLength={80} placeholder={tr('voice.myVoice')} value={name} onChange={e=>setName(e.target.value)}/></label><span className="vs-col"><span className="vs-label">{tr('voice.speaks')}</span><LanguagePicker label={tr('voice.speaks')} value={language} only={data.models.find(m=>m.id==='chatterbox-multilingual-v3')?.languages??VOICE_LANGUAGES} top={data.yourLanguages} onChange={setLanguage}/></span></div>
  </div>)}
  {(error||working)&&<p className={error?'vs-failure':'vs-muted'} role={error?'alert':'status'}>{error||working}</p>}
  </div>
 </Sheet>;
}
