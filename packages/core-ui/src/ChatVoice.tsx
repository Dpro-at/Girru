import { chooseMicrophone } from './mic';
import {VOICE_LIBRARY_PATH} from './voice-library-contract.js';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { SessionClient } from './session';
import type { ConversationsController } from './conversations';
import { CHAT_VOICE_PATH, voiceTurnKey, takeVoiceReply } from './chat-voice-contract.js';
import { MeetingVoice } from './meeting-voice';
import { speakable } from './ChatAvatar';
import { UiIcon } from './ui-icons';
import { useI18n } from './i18n';
import { speechParts, unsupportedParts } from './speech-language.js';
/** One request carries at most 600 characters; longer parts are cut at sentence ends (or spaces). */
const pieces=(text:string,max=580):string[]=>{const out:string[]=[];let rest=text.trim();while(rest.length>max){const cut=Math.max(rest.lastIndexOf('. ',max),rest.lastIndexOf('؟ ',max),rest.lastIndexOf('? ',max),rest.lastIndexOf('! ',max),rest.lastIndexOf('، ',max));const at=cut>max/3?cut+1:(rest.lastIndexOf(' ',max)>0?rest.lastIndexOf(' ',max):max);out.push(rest.slice(0,at).trim());rest=rest.slice(at).trim();}if(rest)out.push(rest);return out;};
type Voice = {id:string;name:string;language:string};
const object = (v:unknown):v is Record<string,unknown> => !!v && typeof v === 'object';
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
 const [mic] = useState(()=>new MeetingVoice(client, async (text,current) => {
  const snap = controller.getSnapshot();
  if (!current() || !latest.current.active || !latest.current.enabled || snap.draft.trim() || snap.attachments.length) return;
  const primary = snap.agents.find(a=>a.primary); if (!primary) return;
  if(snap.activeId) controller.setReplyAgent(primary.id); else controller.selectAgent(primary.id); await controller.send(text);
 },()=>pending.current || !!controller.getSnapshot().runId || !!controller.getSnapshot().draft.trim() || !!controller.getSnapshot().attachments.length));
 const m = useSyncExternalStore(mic.subscribe,mic.getSnapshot,mic.getSnapshot);
 const request = async (body?:unknown) => { const r = await client.request(body ? {method:'POST',path:CHAT_VOICE_PATH,body} : {method:'GET',path:CHAT_VOICE_PATH}); if(r.status!==200 || !object(r.body)) throw Error('Local voice is unavailable. Check the installed voice runtime.'); return r.body; };
 const stop = () => {
  epoch.current++; player.current?.pause(); player.current=null;
  if(url.current){URL.revokeObjectURL(url.current);url.current=null;}
  if(job.current) void request({action:'cancel',id:job.current}).catch(()=>{});
  job.current=null; pending.current=false;setPhase('');mic.sync();
 };
 useEffect(()=>{ let live=true;let first=true;mic.activate();void mic.check();const load=()=>{void request().then(b=>{if(!live)return;setAvailable(b.available===true);if(Array.isArray(b.languages))setSupportedLanguages(b.languages as string[]);chooseMicrophone(typeof b.microphone==='string'?b.microphone:'');setSpeechLanguage(typeof b.language==='string'?b.language:'auto');defaultReadAloud.current=b.readAloud===true;if(Array.isArray(b.voices)){const list=b.voices as Voice[];setVoices(list);setVoiceId(typeof b.selectedVoiceId==='string'&&list.some(v=>v.id===b.selectedVoiceId)?b.selectedVoiceId:'');}if(first){first=false;setEnabled(b.readAloud===true);}}).catch(()=>{});};load();window.addEventListener('girru-voice-changed',load);return()=>{live=false;window.removeEventListener('girru-voice-changed',load);stop();mic.dispose();};},[client]);
 useEffect(()=>{if(!active){setEnabled(false);mic.mute();stop();}else{seen.current=new Set(s.turns.map(voiceTurnKey));liveReplies.current.clear();setEnabled(defaultReadAloud.current);}},[active]);
 useEffect(()=>{const previous=previousChat.current;previousChat.current=s.activeId;if(previous===null&&s.activeId&&latest.current.enabled)return;setEnabled(defaultReadAloud.current);mic.mute();stop();seen.current=new Set(s.turns.map(voiceTurnKey));liveReplies.current.clear();},[s.activeId]);
 useEffect(()=>{mic.sync();},[s.runId,s.draft,s.attachments.length]);
 async function speak(text:string) {
  stop();const token=epoch.current;pending.current=true;setPhase('Preparing voice…');setError('');mic.sync();
  try {
   // VOICE-LANG-01: each part in its own language (same voice); unclear → Girru's language; a fixed Settings language wins.
   const parts=speechParts(text,{fixed:speechLanguage,appLanguage});
   const missing=unsupportedParts(parts,supportedLanguages);
   if(missing.length){const names=missing.map(l=>new Intl.DisplayNames(['en'],{type:'language'}).of(l)??l).join(', ');throw Error(`The speech engine cannot speak ${names}. Choose an engine that speaks it in Voice settings.`);}
   for(const part of parts) for(const piece of pieces(part.text)) {
    let b=await request({action:'speak',text:piece,voiceId,language:part.language});
    if(typeof b.id!=='string')throw Error('Voice could not start.');
    const id=b.id;
    if(token!==epoch.current){void request({action:'cancel',id}).catch(()=>{});return;} job.current=id;
    while(b.status==='working') {await new Promise(r=>setTimeout(r,700));if(token!==epoch.current)return;b=await request({action:'job',id});}
    if(token!==epoch.current)return;
    job.current=null;if(b.status!=='done'||typeof b.audio!=='string')throw Error('Voice generation failed. Your reply remains in the chat.');
    const bytes=Uint8Array.from(atob(b.audio),c=>c.charCodeAt(0));const src=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));if(url.current)URL.revokeObjectURL(url.current);url.current=src;
    const audio=new Audio(src);player.current=audio;setPhase('Speaking…');
    await new Promise<void>((resolve,reject)=>{audio.onended=()=>resolve();audio.onpause=()=>resolve();audio.onerror=()=>reject(Error('Audio playback failed.'));audio.play().catch(reject);});
    if(token!==epoch.current)return;
   }
   if(token===epoch.current)stop();
  } catch(e) {if(token===epoch.current){stop();setError(e instanceof Error?e.message:'Voice failed.');}}
 }
 useEffect(()=>{
  for(const t of s.turns){if(!takeVoiceReply(t,seen.current,liveReplies.current,active&&enabled))continue;
   const primary=s.agents.find(a=>a.primary);if(!active||!enabled||t.status!=='complete'||!primary||t.agentId&&t.agentId!==primary.id)continue;
   const text=speakable(t.content);if(text)void speak(text);
  }
 },[s.turns,enabled,active]);
 const toggle = async()=>{if(m.enabled){setEnabled(false);mic.mute();stop();return;}seen.current=new Set(s.turns.map(voiceTurnKey));liveReplies.current.clear();setEnabled(true);await mic.unmute();};
 // CV1 (Mohamed, 2026-11-11): voice lives in the message box as at most two icons; choosing the voice and previewing it are in Settings › Voice.
 const ready = available && !!voiceId;
 const talking = m.enabled;
 const live = phase || (talking ? (m.phase==='listening'?'Listening…':m.phase==='transcribing'?'Recognizing speech…':m.phase==='waiting'?'Waiting for reply…':'Starting microphone…') : '');
 const problem = (talking || phase) ? (error || m.error) : '';
 useEffect(()=>{if(!active)return;const onKey=(e:KeyboardEvent)=>{if(e.shiftKey&&(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='v'){e.preventDefault();if(ready)void toggle();else onOpenVoiceSettings?.();}};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey);},[active,ready,talking]);
 return <span className="chat-voice" aria-label="Voice">
  {(live || problem) && <span className="chat-voice-state" role="status">{problem || live}</span>}
  {phase && <button type="button" className="tool" aria-label="Stop speaking" title="Stop speaking" onClick={stop}><UiIcon name="stop"/></button>}
  <button type="button" className="tool" aria-label={talking?'End voice conversation':ready?'Talk to Main Agent':'Talk to Main Agent: set up a voice first'} title={talking?'End voice conversation (⇧⌘V)':ready?'Talk to Main Agent (⇧⌘V)':'Talk to Main Agent · set up a voice first (opens Settings › Voice)'} aria-pressed={talking} disabled={ready && m.phase==='off'} onClick={()=>{if(ready)void toggle();else onOpenVoiceSettings?.();}}><UiIcon name="phone"/></button>
  {ready && <button type="button" className="tool" aria-label="Read replies aloud" title={`Read replies aloud · ${enabled?'on':'off'}${voices.find(v=>v.id===voiceId)?` (voice: ${voices.find(v=>v.id===voiceId)!.name})`:''}`} aria-pressed={enabled} onClick={()=>{seen.current=new Set(s.turns.map(voiceTurnKey));liveReplies.current.clear();setEnabled(!enabled);if(enabled){mic.mute();stop();}void client.request({method:'POST',path:VOICE_LIBRARY_PATH,body:{action:'preferences',readAloud:!enabled,language:speechLanguage}}).then(r=>{if(r.status!==200)setError('The speech preference could not be saved.');}).catch(()=>setError('The speech preference could not be saved.'));}}><UiIcon name="speaker"/></button>}
 </span>;
}
