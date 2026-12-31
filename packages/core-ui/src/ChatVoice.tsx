import { chooseMicrophone } from './mic';
import {VOICE_LIBRARY_PATH} from './voice-library-contract.js';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Orb } from './orb-rendering/orb';
import { fitWav, joinWav } from './wav-join.js';
import { menuHost, playVoice } from './VoiceNote';
import type { Turn } from './turns';
import type { SessionClient } from './session';
import type { ConversationsController } from './conversations';
import { CHAT_VOICE_PATH, voiceTurnKey, takeVoiceReply } from './chat-voice-contract.js';
import { MeetingVoice, liveMicLevel } from './meeting-voice';
import { speakable } from './ChatAvatar';
import { speech } from './lip-sync';
import { AvatarFace, AVATAR_CHANGED, avatarChanged, loadAvatar, useShownLook } from './AvatarFace';
import { LIVE_TALK_EVENT, liveTalkRequest, panelAgentId } from './AgentFaceCard';
import { stageExpressions } from './AvatarStage';
import { motionsOf } from './avatar-motion/catalog';
import { avatarPath } from './agent-avatar-contract.js';
import { UiIcon } from './ui-icons';
import { useI18n, tr, trn } from './i18n';
import { speechParts, unsupportedParts } from './speech-language.js';
import { setVoiceReplyStatus, voiceReplyStatus } from './voice-reply-status';
/** One request carries at most 600 characters; longer parts are cut at sentence ends (or spaces). */
const pieces=(text:string,max=580):string[]=>{const out:string[]=[];let rest=text.trim();while(rest.length>max){const cut=Math.max(rest.lastIndexOf('. ',max),rest.lastIndexOf('؟ ',max),rest.lastIndexOf('? ',max),rest.lastIndexOf('! ',max),rest.lastIndexOf('، ',max));const at=cut>max/3?cut+1:(rest.lastIndexOf(' ',max)>0?rest.lastIndexOf(' ',max):max);out.push(rest.slice(0,at).trim());rest=rest.slice(at).trim();}if(rest)out.push(rest);return out;};
type Voice = {id:string;name:string;language:string};
/** AVATAR-01 (AV4 d): how Main Agent looks in the live talk, remembered per agent for this session. */
const looks=new Map<string,'light'|'avatar'>();
const object = (v:unknown):v is Record<string,unknown> => !!v && typeof v === 'object';
const clock=(s:number)=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
/** CHAT-VOICE-01: a reply to a voice message (the message of the same run carries the owner's recording). */
const askedByOwnerVoice=(t:Turn,turns:readonly Turn[])=>!!t.runId&&turns.some(u=>u.role==='user'&&u.runId===t.runId&&u.parts.some(p=>p.kind==='voice'&&p.from==='owner'&&!!p.id));
/** VOICE-REPLY-01: the agent called its voice tool because the owner asked for a spoken answer in words. */
export const calledVoiceTool=(t:Turn)=>t.parts.some(p=>p.kind==='tools'&&p.calls.some(c=>/(^|__)reply_with_voice$/.test(c.name)));
/** A voice message gets a voice message back; so does an answer the agent chose to speak. */
const askedByVoice=(t:Turn,turns:readonly Turn[])=>askedByOwnerVoice(t,turns)||(!!t.runId&&calledVoiceTool(t));
const base64=(b:Uint8Array)=>{let bin='';for(let i=0;i<b.length;i+=0x8000)bin+=String.fromCharCode(...b.subarray(i,i+0x8000));return btoa(bin);};
/** The longest spoken answer kept as a voice message (the backend keeps 6 MB / 3 minutes). */
const TOO_LONG='This part is too long to speak. The answer remains in the chat as text.';
const MAX_SPOKEN_CHARS=2400, MAX_VOICE_BYTES=6*1024*1024;
/** Explicit local talk mode. Historical replies are never read on opening a chat. */
export function ChatVoice({client,controller,active,onOpenVoiceSettings}:{client:SessionClient;controller:ConversationsController;active:boolean;onOpenVoiceSettings?:()=>void}) {
 const s = useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 const {lang:appLanguage}=useI18n();
 const [voices,setVoices] = useState<Voice[]>([]), [voiceId,setVoiceId] = useState(''), [available,setAvailable] = useState(false);
 const [supportedLanguages,setSupportedLanguages]=useState<string[]>(['ar','en']);
 const [speechLanguage,setSpeechLanguage]=useState('auto');
 const [enabled,setEnabled] = useState(false), [phase,setPhase] = useState(''), [error,setError] = useState('');
 const latest = useRef({active,enabled,s}); latest.current = {active,enabled,s};
 const pending = useRef(false), epoch = useRef(0), job = useRef<string|null>(null), player = useRef<HTMLAudioElement|null>(null), url = useRef<string|null>(null);
 const seen = useRef(new Set(s.turns.map(voiceTurnKey)));
 const liveReplies=useRef(new Set<string>());
 const previousChat = useRef(s.activeId);
 const defaultReadAloud=useRef(false);
 // CHAT-VOICE-01 (CV2): the live talk (headphones) — open, microphone off, made small, captions, look picker.
 const [liveOn,setLiveOn]=useState(false),[muted,setMuted]=useState(false),[small,setSmall]=useState(false),[captions,setCaptions]=useState(true),[picker,setPicker]=useState(false);
 // LIVE-TALK-02: Mood and Moves open as submenus of the look menu; the body view is the agent's own (Settings › Avatar › Show).
 const [sub,setSub]=useState<'mood'|'moves'|null>(null),[view,setView]=useState<'head'|'half'|'full'>('half'),[level,setLevel]=useState(0);
 const startKeys=useRef(new Set<string>());
 // LIVE-TALK-02: the character takes the room left above the words and controls, never behind them.
 const [faceSize,setFaceSize]=useState(260);const roomObserver=useRef<ResizeObserver|null>(null);
 const room=(el:HTMLElement|null)=>{roomObserver.current?.disconnect();roomObserver.current=null;if(!el||typeof ResizeObserver==='undefined')return;const fit=()=>{const r=el.getBoundingClientRect();setFaceSize(Math.max(96,Math.min(560,Math.floor(Math.min(r.width,r.height)))));};const o=new ResizeObserver(fit);o.observe(el);roomObserver.current=o;fit();};
 const [heard,setHeard]=useState(''),[said,setSaid]=useState(''),[startedAt,setStartedAt]=useState(0),[now,setNow]=useState(0);
 const [menu,setMenu]=useState<{x:number;y:number}|null>(null);
 // AV7: live talk is with the agent of this chat (the one answering, else the chat's lead, else Main Agent),
 // in that agent's own voice and language; an agent with no voice of its own speaks with Main Agent's voice.
 const conv=s.conversations?.find(c=>c.id===s.activeId);
 const talkerId=panelAgentId(s.agents,null,s.replyAgent||conv?.agentId||s.agentId);
 const primary=s.agents.find(a=>a.id===talkerId)??null;
 const talkerRef=useRef(primary);talkerRef.current=primary;
 const [own,setOwn]=useState<{voice:string|null;language:string|null}>({voice:null,language:null});
 useEffect(()=>{setOwn({voice:null,language:null});if(!primary)return;let alive=true;const read=()=>void client.request({method:'GET',path:avatarPath(primary.id)} as never).then(r=>{if(!alive||r.status!==200||!object(r.body))return;const b=r.body as {voice?:unknown;voiceLanguage?:unknown};setOwn({voice:typeof b.voice==='string'?b.voice:null,language:typeof b.voiceLanguage==='string'?b.voiceLanguage:null});}).catch(()=>{});read();
  const changed=(e:Event)=>{if((e as CustomEvent).detail===primary.id)read();};window.addEventListener(AVATAR_CHANGED,changed);return()=>{alive=false;window.removeEventListener(AVATAR_CHANGED,changed);};},[client,primary?.id]);
 const [faceKind,setFaceKind]=useState<'none'|'2d'|'3d'>('none'),[look,setLookState]=useState<'light'|'avatar'>('light');
 // AV7: Moves and Mood beside the avatar in the live talk (Auto: it moves by itself). A look, nothing saved.
 const [moods,setMoods]=useState<{id:string;label:string}[]>([]),[moves,setMoves]=useState<{id:string;label:string}[]>([]),[mood,setMood]=useState('auto'),[moveId,setMoveId]=useState('auto');
 useEffect(()=>{if(!primary){setFaceKind('none');return;}let alive=true;const read=(fresh:boolean)=>void loadAvatar(client,primary.id,fresh).then(a=>{if(!alive)return;const k=a.version?a.version.kind==='model'?'3d':'2d':'none';setFaceKind(k);const v=a.version as ({kind:string;parts?:string[];info?:{expressions?:{id:string;label:string}[];motion?:unknown}}|null);setView(a.view??'half');setMoods(v?.kind==='layers'?stageExpressions(v.parts,v.info).filter(x=>x.id!=='normal'):[]);setMoves(v?.kind==='layers'?motionsOf((v.info?.motion??null) as never).map(m=>({id:m.id,label:m.name})):[]);setMood('auto');setMoveId('auto');setLookState(k==='2d'?(looks.get(primary.id)??'avatar'):'light');}).catch(()=>{});read(false);
  const changed=(e:Event)=>{if((e as CustomEvent).detail===primary.id)read(true);};window.addEventListener(AVATAR_CHANGED,changed);return()=>{alive=false;window.removeEventListener(AVATAR_CHANGED,changed);};},[client,primary?.id]);
 const setLook=(v:'light'|'avatar')=>{if(primary)looks.set(primary.id,v);setLookState(v);setPicker(false);};
 const showFace=look==='avatar'&&faceKind==='2d'&&!!primary;
 const shownLook=useShownLook(client,primary?.id??'',showFace);
 const heardRef=useRef((t:string)=>{setHeard(t);});
 const voiceRuns=useRef(new Set<string>()),handledVoice=useRef(new Set<string>());
 const [mic] = useState(()=>new MeetingVoice(client, async (text,current) => {
  const snap = controller.getSnapshot();
  if (!current() || !latest.current.active || !latest.current.enabled || snap.draft.trim() || snap.attachments.length) return;
  const talker = talkerRef.current; if (!talker) return;
  heardRef.current(text);
  if(snap.activeId) controller.setReplyAgent(talker.id); else controller.selectAgent(talker.id); await controller.send(text);
 },()=>pending.current || !!controller.getSnapshot().runId || !!controller.getSnapshot().draft.trim() || !!controller.getSnapshot().attachments.length));
 const m = useSyncExternalStore(mic.subscribe,mic.getSnapshot,mic.getSnapshot);
 const request = async (body?:unknown) => { const r = await client.request(body ? {method:'POST',path:CHAT_VOICE_PATH,body} : {method:'GET',path:CHAT_VOICE_PATH}); if(r.status===409) throw Object.assign(Error('voice_busy'),{busy:true}); if(r.status!==200 || !object(r.body)) throw Error('Local voice is unavailable. Check the installed voice runtime.'); return r.body; };
 // The answer whose voice is being made: its status shows under that answer, not in the composer.
 const voicing = useRef<string|null>(null);
 const settle = (message?:string) => {const run=voicing.current;voicing.current=null;if(!run)return false;if(message)setVoiceReplyStatus(run,{kind:'failed',message});else if(voiceReplyStatus(run)?.kind==='making')setVoiceReplyStatus(run,null);return true;};
 const stop = () => {
  settle();epoch.current++; player.current?.pause(); player.current=null;
  if(url.current){URL.revokeObjectURL(url.current);url.current=null;}
  if(job.current) void request({action:'cancel',id:job.current}).catch(()=>{});
  job.current=null; pending.current=false;setPhase('');mic.sync();
 };
 useEffect(()=>{ let live=true;let first=true;mic.activate();void mic.check();const load=()=>{void request().then(b=>{if(!live)return;setAvailable(b.available===true);if(Array.isArray(b.languages))setSupportedLanguages(b.languages as string[]);chooseMicrophone(typeof b.microphone==='string'?b.microphone:'');setSpeechLanguage(typeof b.language==='string'?b.language:'auto');defaultReadAloud.current=b.readAloud===true;if(Array.isArray(b.voices)){const list=b.voices as Voice[];setVoices(list);setVoiceId(typeof b.selectedVoiceId==='string'&&list.some(v=>v.id===b.selectedVoiceId)?b.selectedVoiceId:'');}if(first){first=false;setEnabled(b.readAloud===true);}}).catch(()=>{});};load();window.addEventListener('girru-voice-changed',load);return()=>{live=false;window.removeEventListener('girru-voice-changed',load);stop();mic.dispose();};},[client]);
 useEffect(()=>{if(!active){setEnabled(false);mic.mute();stop();}else{seen.current=new Set(s.turns.map(voiceTurnKey));liveReplies.current.clear();setEnabled(defaultReadAloud.current);}},[active]);
 useEffect(()=>{const previous=previousChat.current;previousChat.current=s.activeId;if(previous===null&&s.activeId&&latest.current.enabled)return;setEnabled(defaultReadAloud.current);mic.mute();stop();seen.current=new Set(s.turns.map(voiceTurnKey));liveReplies.current.clear();},[s.activeId]);
 useEffect(()=>{mic.sync();},[s.runId,s.draft,s.attachments.length]);
 async function speak(text:string,runId?:string) {
  stop();const token=epoch.current;pending.current=true;setPhase('chat.preparingVoice');setError('');if(runId){voicing.current=runId;setVoiceReplyStatus(runId,{kind:'making'});}setSaid(text);mic.sync();
  try {
   // VOICE-LANG-01: each part in its own language (same voice); unclear → Girru's language; a fixed Settings language wins.
   const parts=speechParts(text,{fixed:own.language||speechLanguage,appLanguage});
   const missing=unsupportedParts(parts,supportedLanguages);
   if(missing.length){const names=missing.map(l=>new Intl.DisplayNames(['en'],{type:'language'}).of(l)??l).join(', ');throw Error(`The speech engine cannot speak ${names}. Choose an engine that speaks it in Voice settings.`);}
   for(const part of parts) for(const piece of pieces(part.text)) {
    let b=await request({action:'speak',text:piece,voiceId:speakWith,language:part.language});
    if(typeof b.id!=='string')throw Error('Voice could not start.');
    const id=b.id;
    if(token!==epoch.current){void request({action:'cancel',id}).catch(()=>{});return;} job.current=id;
    while(b.status==='working') {await new Promise(r=>setTimeout(r,700));if(token!==epoch.current)return;b=await request({action:'job',id});}
    if(token!==epoch.current)return;
    job.current=null;if(b.code==='voice_too_long')throw Error(TOO_LONG);if(b.status!=='done'||typeof b.audio!=='string')throw Error('Voice generation failed. Your reply remains in the chat.');
    const bytes=Uint8Array.from(atob(b.audio),c=>c.charCodeAt(0));const src=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));if(url.current)URL.revokeObjectURL(url.current);url.current=src;
    const audio=new Audio(src);player.current=audio;speech.attach(audio,talkerRef.current?.id??null,piece,bytes);setPhase('chat.speakingEllipsis');
    await new Promise<void>((resolve,reject)=>{audio.onended=()=>resolve();audio.onpause=()=>resolve();audio.onerror=()=>reject(Error('Audio playback failed.'));audio.play().catch(reject);});
    if(token!==epoch.current)return;
   }
   if(token===epoch.current)stop();
  } catch(e) {if(token===epoch.current){const message=e instanceof Error?e.message:tr('chat.voiceFailed');const run=voicing.current;voicing.current=null;stop();if(run)setVoiceReplyStatus(run,{kind:'failed',message});else setError(message);}}
 }
 /** CHAT-VOICE-01: the whole answer as one WAV (each part in its own language), or null. */
 async function synthAll(text:string,token:number):Promise<{bytes:Uint8Array;seconds:number}|null>{
  const parts=speechParts(text,{fixed:own.language||speechLanguage,appLanguage});
  const missing=unsupportedParts(parts,supportedLanguages);
  if(missing.length){const names=missing.map(l=>new Intl.DisplayNames(['en'],{type:'language'}).of(l)??l).join(', ');throw Error(`The speech engine cannot speak ${names}. Choose an engine that speaks it in Voice settings.`);}
  const wavs:Uint8Array[]=[];
  for(const part of parts) for(const piece of pieces(part.text)) {
   let b=await request({action:'speak',text:piece,voiceId:speakWith,language:part.language});
   if(typeof b.id!=='string')throw Error('Voice could not start.');
   const id=b.id;if(token!==epoch.current){void request({action:'cancel',id}).catch(()=>{});return null;}job.current=id;
   while(b.status==='working'){await new Promise(r=>setTimeout(r,700));if(token!==epoch.current)return null;b=await request({action:'job',id});}
   job.current=null;if(b.code==='voice_too_long')throw Error(TOO_LONG);if(b.status!=='done'||typeof b.audio!=='string')throw Error('Voice generation failed. The answer remains in the chat as text.');
   wavs.push(Uint8Array.from(atob(b.audio),c=>c.charCodeAt(0)));
  }
  return joinWav(wavs);
 }
 /** CHAT-VOICE-01 (CV1): a voice message gets a voice message back, kept with the answer and played. */
 async function replyInVoice(t:Turn){
  const text=speakable(t.content,MAX_SPOKEN_CHARS);if(!text||!t.runId)return;
  // No voice yet: the answer simply stays text (the owner asked for no notice about it).
  if(!available||!speakWith)return;
  stop();const token=epoch.current;pending.current=true;setPhase('chat.recordingTheAnswer');setError('');voicing.current=t.runId;setVoiceReplyStatus(t.runId,{kind:'making'});mic.sync();
  try{
   const wav=await synthAll(text,token);if(token!==epoch.current)return;
   stop();
   // VOICE-LONG-01: a long answer is made smaller (16 kHz) instead of being dropped to read-aloud only.
   const kept=wav&&wav.seconds<=180?fitWav(wav.bytes,MAX_VOICE_BYTES):null;
   if(!wav||!kept||kept.length>MAX_VOICE_BYTES){void speak(speakable(t.content),t.runId);return;}
   const id=await controller.attachVoiceReply(t.runId,base64(kept),wav.seconds);
   if(id)setTimeout(()=>playVoice(id),50);else void speak(speakable(t.content),t.runId);
  }catch(e){if(token===epoch.current){
   const run=t.runId;voicing.current=null;stop();
   // The same chat open on the phone and the computer: the other window is already making this voice; it arrives on both.
   if((e as {busy?:boolean}).busy){setVoiceReplyStatus(run,{kind:'making'});setTimeout(()=>{if(voiceReplyStatus(run)?.kind==='making')setVoiceReplyStatus(run,null);},180000);return;}
   setVoiceReplyStatus(run,{kind:'failed',message:e instanceof Error?e.message:tr('chat.voiceFailed')});}}
 }
 useEffect(()=>{
  for(const t of s.turns){
   if(t.role!=='assistant'||!t.runId)continue;
   if(t.status==='running'){voiceRuns.current.add(t.runId);continue;}
   if(!voiceRuns.current.has(t.runId)||handledVoice.current.has(t.runId))continue;
   handledVoice.current.add(t.runId);voiceRuns.current.delete(t.runId);
   if(t.status==='complete'&&!liveOn&&askedByVoice(t,s.turns)&&!t.parts.some(p=>p.kind==='voice')&&(!t.agentId||!primary||t.agentId===primary.id))void replyInVoice(t);
  }
 },[s.turns,liveOn]);
 useEffect(()=>{voiceRuns.current.clear();},[s.activeId]);
 useEffect(()=>{
  for(const t of s.turns){if(!takeVoiceReply(t,seen.current,liveReplies.current,active&&enabled))continue;
   if(askedByVoice(t,s.turns))continue;
   if(!active||!enabled||t.status!=='complete'||!primary||t.agentId&&t.agentId!==primary.id)continue;
   const text=speakable(t.content);if(text)void speak(text,t.runId??undefined);
  }
 },[s.turns,enabled,active]);
 const end=()=>{setSub(null);setMood('auto');setMoveId('auto');setLiveOn(false);setMuted(false);setSmall(false);setPicker(false);setHeard('');setSaid('');setEnabled(defaultReadAloud.current);mic.mute();stop();};
 const toggle = async()=>{if(liveOn){end();return;}seen.current=new Set(s.turns.map(voiceTurnKey));startKeys.current=new Set(s.turns.map(voiceTurnKey));liveReplies.current.clear();setLiveOn(true);setMuted(false);setSmall(false);setHeard('');setSaid('');setStartedAt(Date.now());setNow(Date.now());setEnabled(true);await mic.unmute();};
 const toggleMute=async()=>{if(muted){setMuted(false);await mic.unmute();}else{setMuted(true);mic.mute();}};
 useEffect(()=>{if(!liveOn)return;const t=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t);},[liveOn]);
 // AVATAR-01 (AV6): "Talk live" from the face card at the top of the chat sidebar.
 useEffect(()=>{if(!active&&liveOn)end();},[active]);
 useEffect(()=>{if(liveOn)end();},[s.activeId]);
 // Talk over it: when you start speaking while it speaks, it stops and listens.
 useEffect(()=>{if(liveOn&&m.phase==='transcribing'&&phase)stop();},[m.phase]);
 useEffect(()=>{if(!liveOn)return;const onKey=(e:KeyboardEvent)=>{if(e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLInputElement)return;const k=e.key.toLowerCase();if(e.key==='Escape'){e.preventDefault();if(sub)setSub(null);else if(picker)setPicker(false);else end();}else if(k==='l'&&!e.metaKey&&!e.ctrlKey){e.preventDefault();setPicker(v=>!v);setSub(null);}else if(k==='m'&&!e.metaKey&&!e.ctrlKey){e.preventDefault();void toggleMute();}else if(k==='c'&&!e.metaKey&&!e.ctrlKey){e.preventDefault();setCaptions(v=>!v);}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);},[liveOn,muted,picker,sub]);
 // LIVE-TALK-02: the meter beside "Listening" follows the real microphone level.
 useEffect(()=>{if(!liveOn||muted)return;const t=setInterval(()=>setLevel(Math.min(7,Math.round(liveMicLevel.value*140))),120);return()=>{clearInterval(t);setLevel(0);};},[liveOn,muted]);
 useEffect(()=>{if(!menu)return;const close=()=>setMenu(null);window.addEventListener('pointerdown',close);window.addEventListener('blur',close);return()=>{window.removeEventListener('pointerdown',close);window.removeEventListener('blur',close);};},[menu]);
 const setReadAloud=(on:boolean)=>{seen.current=new Set(s.turns.map(voiceTurnKey));liveReplies.current.clear();setEnabled(on);defaultReadAloud.current=on;if(!on)stop();void client.request({method:'POST',path:VOICE_LIBRARY_PATH,body:{action:'preferences',readAloud:on,language:speechLanguage}}).then(r=>{if(r.status!==200)setError(tr('chat.theSpeechPreferenceCouldNot'));}).catch(()=>setError(tr('chat.theSpeechPreferenceCouldNot')));};
 // CHAT-VOICE-01 (CV1, Mohamed 2026-12-05): microphone = voice message (VoiceNote), waveform = live talk.
 // Calls to a phone number stay hidden until they work. Read replies aloud moved to the headphones' right-click menu and Settings › Voice.
 const speakWith = own.voice && voices.some(v=>v.id===own.voice) ? own.voice : voiceId;
 const ready = available && !!speakWith;
 // AV7: "Talk live" from an agent's page or avatar names the agent: its chat opens here, then the talk starts.
 useEffect(()=>{const on=()=>{if(liveOn)return;const want=liveTalkRequest.agentId;if(want&&want!==primary?.id&&s.agents.some(a=>a.id===want)){controller.newChat();controller.selectAgent(want);return;}liveTalkRequest.agentId=null;if(ready)void toggle();else onOpenVoiceSettings?.();};window.addEventListener(LIVE_TALK_EVENT,on);return()=>window.removeEventListener(LIVE_TALK_EVENT,on);});
 useEffect(()=>{const want=liveTalkRequest.agentId;if(!want||!active||liveOn)return;if(!s.agents.some(a=>a.id===want)){liveTalkRequest.agentId=null;return;}if(primary?.id!==want){controller.newChat();controller.selectAgent(want);return;}liveTalkRequest.agentId=null;if(ready)void toggle();else onOpenVoiceSettings?.();},[active,primary?.id,ready,liveOn,s.agents.length]);
 const orbState = muted ? 'idle' : phase==='chat.speakingEllipsis' ? 'speaking' : phase || m.phase==='transcribing' || m.phase==='waiting' ? 'thinking' : m.phase==='listening' ? 'listening' : 'idle';
 const word = muted ? tr('chat.microphoneOff') : orbState==='speaking' ? tr('chat.speakingWord') : orbState==='thinking' ? tr('chat.thinkingEllipsis') : orbState==='listening' ? tr('chat.listeningEllipsis') : tr('chat.startingEllipsis');
 const problem = error || m.error;
 const host = liveOn && typeof document!=='undefined' ? document.querySelector('.chat-thread')?.parentElement ?? null : null;
 const outLevel = () => orbState==='speaking' ? 0.45+0.3*Math.abs(Math.sin(Date.now()/180)) : 0;
 const inLevel = () => orbState==='listening' ? 0.25+0.15*Math.abs(Math.sin(Date.now()/260)) : 0;
 useEffect(()=>{if(!active)return;const onKey=(e:KeyboardEvent)=>{if(e.shiftKey&&(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='v'){e.preventDefault();if(ready)void toggle();else onOpenVoiceSettings?.();}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);},[active,ready,liveOn]);
 // LIVE-TALK-02: the reply of this talk, shown word by word as it is written (before and while it is spoken).
 const liveReply = liveOn ? [...s.turns].reverse().find(t=>t.role==='assistant'&&!startKeys.current.has(voiceTurnKey(t))) : undefined;
 const replyText = liveReply ? speakable(liveReply.content) : '', writing = liveReply?.status==='running';
 const shownReply = replyText.length>320 ? '…'+replyText.slice(-320) : replyText;
 const setBody=(v:'head'|'half'|'full')=>{if(!primary||v===view)return;const before=view;setView(v);void client.request({method:'POST',path:avatarPath(primary.id),body:{action:'view',view:v}} as never).then(r=>{if(r.status===200||r.status===201)avatarChanged(primary.id);else setView(before);},()=>setView(before));};
 const meter = <span className="live-talk-meter" aria-hidden="true">{[5,9,14,18,14,9,5].map((h,i)=><i key={i} style={{height:h}} data-on={i<level||undefined}/>)}</span>;
 const panel = liveOn && host ? createPortal(small
  ? <div className="live-talk-small" role="region" aria-label={tr('chat.liveTalkWithAgent',{name:primary?.name??''})}>
    <button type="button" className="live-talk-back" title={tr('chat.backToTheLiveTalk')} onClick={()=>setSmall(false)}>{showFace?<AvatarFace client={client} agentId={primary!.id} name={primary!.name} size={28}/>:<span className="live-talk-orb small"><Orb finish="vessel" palette="spectrum" field="dark" state={orbState} outputLevelRef={outLevel} inputLevelRef={inLevel} pointerReactive={false} style={{width:'100%',height:'100%'}}/></span>}<span><b>{primary?.name}</b> · {word.toLowerCase()}</span><small>{trn('chat.live', { clock: clock((now-startedAt)/1000) })}</small></button>
    <button type="button" className="tool" aria-pressed={muted} aria-label={muted?tr('chat.turnTheMicrophoneOn'):tr('chat.turnTheMicrophoneOff')} title={muted?tr('chat.turnTheMicrophoneOnM'):tr('chat.turnTheMicrophoneOffM')} onClick={()=>void toggleMute()}><UiIcon name="mic" size={15}/></button>
    <button type="button" className="live-talk-end" onClick={end}>{tr('chat.end')}</button>
   </div>
  : <div className="live-talk" role="dialog" aria-label={tr('chat.liveTalkWithAgent',{name:primary?.name??''})}>
    <div className="live-talk-top"><span>{tr('chat.liveWithAgent', { name:primary?.name??'', clock: clock((now-startedAt)/1000) })}</span><button type="button" className="tool" aria-label={tr('chat.makeSmall')} title={tr('chat.makeSmallKeepTalking')} onClick={()=>setSmall(true)}><UiIcon name="minus" size={15}/></button></div>
    <div className="live-talk-body">
    <div className="live-talk-stage">
     {showFace?<span className="live-talk-avatar" ref={room} aria-label={word}><AvatarFace client={client} agentId={primary!.id} name={primary!.name} size={faceSize} className="avatar-stage" mood={mood!=='auto'?mood:shownLook.expression??(orbState==='thinking'?'thinking':undefined)} gesture={shownLook.gesture??undefined} motion={moveId!=='auto'?moveId:shownLook.motion} working={orbState==='thinking'}/></span>:<span className="live-talk-orb"><Orb finish="vessel" palette="spectrum" field="dark" state={orbState} outputLevelRef={outLevel} inputLevelRef={inLevel} pointerReactive={false} style={{width:'100%',height:'100%'}} label={word}/></span>}
     <p className="live-talk-word" role="status">{orbState==='listening'&&!problem&&meter}{problem || word}</p>
     {captions && <div className="live-talk-captions" aria-live="polite">{(heard||m.phase==='transcribing') && <p className="live-talk-you"><b>{tr('chat.you2')}</b> {m.phase==='transcribing'&&!heard?'…':heard}</p>}{(shownReply||said) && <p className="live-talk-reply" dir="auto"><b>{primary?.name}</b> {shownReply||said}{writing&&<i className="live-talk-caret"/>}</p>}</div>}
    </div>
    </div>
    <div className="live-talk-controls">
     <button type="button" className="live-talk-button" data-off={muted||undefined} aria-pressed={muted} aria-label={muted?tr('chat.turnTheMicrophoneOn'):tr('chat.turnTheMicrophoneOff')} title={muted?tr('chat.turnTheMicrophoneOnM'):tr('chat.turnTheMicrophoneOffM')} onClick={()=>void toggleMute()}><UiIcon name="mic" size={18}/></button>
     <button type="button" className="live-talk-button" aria-pressed={captions} aria-label={tr('chat.captions')} title={captions?tr('chat.captionsOnC'):tr('chat.captionsOffC')} onClick={()=>setCaptions(v=>!v)}><UiIcon name="type" size={18}/></button>
     <button type="button" className="live-talk-button" aria-expanded={picker} aria-label={tr('chat.howAgentLooks',{name:primary?.name??''})} title={tr('chat.howAgentLooksL',{name:primary?.name??''})} onClick={()=>{setPicker(v=>!v);setSub(null);}}><UiIcon name="sparkle" size={18}/></button>
     <button type="button" className="live-talk-end" title="End (Esc)" onClick={end}><UiIcon name="close" size={14}/>{tr('chat.end')}</button>
     {picker && <div className="live-talk-picker" role="menu" aria-label={tr('chat.howAgentLooks',{name:primary?.name??''})}>
      <p>{tr('chat.howAgentLooks',{name:primary?.name??''})}</p>
      <button type="button" role="menuitemradio" aria-checked={!showFace} onClick={()=>setLook('light')}><span className="live-talk-orb tiny"><Orb finish="vessel" palette="spectrum" field="dark" state="idle" pointerReactive={false} style={{width:'100%',height:'100%'}}/></span><span><b>{tr('chat.girruLight')}</b><small>{tr('chat.movesWithTheVoiceAs')}</small></span>{!showFace&&<UiIcon name="check" size={14}/>}</button>
      {faceKind==='2d'&&primary?<button type="button" role="menuitemradio" aria-checked={showFace} onClick={()=>setLook('avatar')}><AvatarFace client={client} agentId={primary.id} name={primary.name} size={22} talking="quiet"/><span><b>{tr('chat.itsAvatar')}</b><small>{tr('chat.itsMouthMovesWithThe')}</small></span>{showFace&&<UiIcon name="check" size={14}/>}</button>
      :<button type="button" role="menuitemradio" aria-checked="false" disabled><UiIcon name={faceKind==='3d'?'cube':'person'} size={16}/><span><b>{tr('chat.itsAvatar')}</b><small>{faceKind==='3d'?tr('chat.n3dModelsShowHereLater'):tr('chat.addOneInSettingsAvatar')}</small></span></button>}
      {showFace&&<div className="live-talk-body-choice" role="radiogroup" aria-label={tr('avatar.show')}><small>{tr('avatar.show')}</small>{(['head','half','full'] as const).map(v=><button key={v} type="button" role="radio" aria-checked={view===v} onClick={()=>setBody(v)}>{v==='head'?tr('avatar.viewHead'):v==='half'?tr('avatar.viewHalf'):tr('avatar.viewFull')}</button>)}</div>}
      {showFace&&(moods.length>0||moves.length>0)&&<hr/>}
      {showFace&&moods.length>0&&<button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={sub==='mood'} className="live-talk-sub-row" onClick={()=>setSub(v=>v==='mood'?null:'mood')}><UiIcon name="smile" size={15}/><span>{tr('chat.liveMood')}</span><small>{mood==='auto'?tr('avatar.motionAuto'):moods.find(x=>x.id===mood)?.label}</small><UiIcon name="chevron" size={13}/></button>}
      {showFace&&moves.length>0&&<button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={sub==='moves'} className="live-talk-sub-row" onClick={()=>setSub(v=>v==='moves'?null:'moves')}><UiIcon name="person" size={15}/><span>{tr('chat.liveMoves')}</span><small>{moveId==='auto'?tr('avatar.motionAuto'):moves.find(x=>x.id===moveId)?.label}</small><UiIcon name="chevron" size={13}/></button>}
      {showFace&&(moods.length>0||moves.length>0)&&<small className="live-talk-picker-note">{tr('chat.liveAutoNote',{name:primary?.name??''})}</small>}
     </div>}
     {picker && sub && <div className="live-talk-submenu" role="menu" aria-label={sub==='mood'?tr('chat.liveMood'):tr('chat.liveMoves')}>
      {[{id:'auto',label:tr('avatar.motionAuto')},...(sub==='mood'?moods:moves)].map(x=>{const on=(sub==='mood'?mood:moveId)===x.id;return <button key={x.id} type="button" role="menuitemradio" aria-checked={on} onClick={()=>{if(sub==='mood')setMood(x.id);else setMoveId(x.id);}}>
       {x.id==='auto'?<UiIcon name="sparkle" size={14}/>:sub==='mood'&&primary?<AvatarFace client={client} agentId={primary.id} name={primary.name} size={22} talking="quiet" view="head" mood={x.id}/>:<UiIcon name="play" size={13}/>}<span dir="auto">{x.label}</span>{on&&<UiIcon name="check" size={13}/>}</button>;})}
     </div>}
    </div>
   </div>, host) : null;
 return <span className="chat-voice" aria-label={tr('chat.voice2')}>
  {!liveOn && problem && <span className="chat-voice-state" role="status">{problem}</span>}
  {phase && !liveOn && <button type="button" className="tool" aria-label={tr('chat.stopSpeaking')} title={tr('chat.stopSpeaking')} onClick={stop}><UiIcon name="stop"/></button>}
  <button type="button" className="tool" aria-label={liveOn?tr('chat.endTheLiveTalk'):ready?tr('chat.talkLiveWithAgent',{name:primary?.name??''}):tr('chat.talkLiveWithAgentNoVoice',{name:primary?.name??''})} title={liveOn?tr('chat.endTheLiveTalkV'):ready?tr('chat.talkLiveWithAgentKeys',{name:primary?.name??''}):tr('chat.talkLiveWithAgentSetUp',{name:primary?.name??''})} aria-pressed={liveOn} disabled={ready && m.phase==='off'}
   onClick={()=>{if(ready)void toggle();else onOpenVoiceSettings?.();}} onContextMenu={e=>{e.preventDefault();setMenu({x:e.clientX,y:e.clientY});}}><UiIcon name="waveform"/></button>
  {menu && menuHost() && createPortal(<div className="voice-menu" role="menu" style={{left:menu.x,top:menu.y}} onPointerDown={e=>e.stopPropagation()}>
   <button type="button" role="menuitemcheckbox" aria-checked={enabled} disabled={!ready} onClick={()=>{setMenu(null);setReadAloud(!enabled);}}><UiIcon name="speaker" size={14}/>{tr('chat.readRepliesAloud')}{enabled&&<UiIcon name="check" size={13}/>}</button>
   <button type="button" role="menuitem" onClick={()=>{setMenu(null);onOpenVoiceSettings?.();}}><UiIcon name="gear" size={14}/>{tr('chat.voiceSettings')}</button>
  </div>, menuHost()!)}
  {panel}
 </span>;
}
