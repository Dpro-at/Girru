// VOICE-SETTINGS-02: shared parts of Settings › Voice (names, faces, the searchable language picker).
import {useMemo,useState} from 'react';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {Popover} from './desktop-ui';
import {VOICE_LANGUAGES} from './voice-library-contract.js';
import { tr } from './i18n';

export type Fit={label:'best'|'good'|'slow'|'unfit'|'no-language';missing:string[];needsSpace:boolean};
export type Voice={id:string;name:string;language:string;description?:string;duration?:number;authorization?:string;model:string;voiceType?:string;sourceId?:string;speaker?:{kind:'self'|'other';name?:string}};
export type Clip={id:string;voiceId?:string;text:string;duration:number;createdAt?:string;design?:boolean;language?:string};
export type Model={id:string;name:string;installed:boolean;downloadBytes:number;license:string;platform:string;languages:string[];compatible:boolean;runtimeAvailable:boolean;runtimeInstallAvailable:boolean;defaultable:boolean;features:string[];note?:string;fit:Fit};
export type Computer={platform:string;arch:string;appleChip:string;memoryGB:number;freeGB:number;graphics:{name:string;memoryGB:number}|null};
export type Catalog={engineId:string;voices:Voice[];forgottenVoices:{id:string;name:string}[];recordings:Clip[];models:Model[];demos:{id:string;name:string;language:string}[];selectedVoiceId:string;readAloud:boolean;microphone?:string;language:string;runtimeConfigured:boolean;busy:boolean;recommendedEngine:string;computer:Computer|null;yourLanguages:string[];dialects?:{id:string;language:string;name:string}[];dialect?:string};
export const emptyCatalog:Catalog={engineId:'',voices:[],forgottenVoices:[],recordings:[],models:[],demos:[],selectedVoiceId:'',readAloud:false,language:'auto',runtimeConfigured:false,busy:false,recommendedEngine:'',computer:null,yourLanguages:['en']};

const display=(code:string,locale:string)=>{try{return new Intl.DisplayNames([locale],{type:'language'}).of(code)??code;}catch{return code;}};
export const languageName=(id:string)=>id==='auto'?tr('voice.languageAutomatic'):id==='all'?tr('voice.allLanguages'):display(id,'en');
/** The language's own name (Deutsch, العربية), so people can search in their language too. */
export const nativeName=(id:string)=>id==='auto'||id==='all'?'':display(id,id);
export const size=(bytes:number)=>bytes>=1e9?`${(bytes/1e9).toFixed(1)} GB`:`${Math.max(1,Math.round(bytes/1e6))} MB`;

/** Plain engine names; the model names stay in "About this engine". */
export const ENGINE_WORDS:Record<string,{name:string;says:string;icon:UiIconName;copies:boolean;designs:boolean}>={
 'chatterbox-multilingual-v3':{get name(){return tr('voice.engineNaturalVoice');},get says(){return tr('voice.engineNaturalVoiceSays');},icon:'sparkle',copies:true,designs:false},
 'chatterbox-torch':{get name(){return tr('voice.engineNaturalAnyComputer');},get says(){return tr('voice.engineNaturalAnyComputerSays');},icon:'cpu',copies:true,designs:false},
 'supertonic-3':{get name(){return tr('voice.engineCompact');},get says(){return tr('voice.engineCompactSays');},icon:'cpu',copies:false,designs:false},
 'piper-voices':{get name(){return tr('voice.engineFast');},get says(){return tr('voice.engineFastSays');},icon:'cpu',copies:false,designs:false},
 'kitten-nano':{get name(){return tr('voice.engineEnglishTiny');},get says(){return tr('voice.engineEnglishTinySays');},icon:'cpu',copies:false,designs:false},
 'voice-design-4bit':{get name(){return tr('voice.engineDesigner');},get says(){return tr('voice.engineDesignerSays');},icon:'sparkle',copies:false,designs:true},
};
export const engineName=(id:string)=>ENGINE_WORDS[id]?.name??id;
export const computerWord=(c:Computer|null)=>c?.platform==='darwin'?'Mac':'PC';
export function fitText(f:Fit,c:Computer|null){
 if(f.label==='best')return tr('voice.groupBestForThis',{word:computerWord(c)});
 if(f.label==='good')return tr('voice.fitGood');
 if(f.label==='slow')return tr('voice.fitSlow');
 if(f.label==='unfit')return tr('voice.fitUnfit');
 return tr('voice.fitNoLanguage',{languages:f.missing.map(languageName).join(', ')});
}
export function FitBadge({fit,computer}:{fit:Fit;computer:Computer|null}){return <span className="vs-fit" data-fit={fit.label}>{fitText(fit,computer)}</span>;}

/** Which engine speaks a voice: Natural voices also play through the any-computer engine when that one is in use. */
export const voiceEngine=(v:Voice,engineId:string)=>v.model==='chatterbox-multilingual-v3'&&engineId==='chatterbox-torch'?'chatterbox-torch':v.model;
export const kindOf=(v:Voice):'man'|'woman'|'child'|'engine'=>v.voiceType==='male'?'man':v.voiceType==='female'?'woman':v.voiceType==='child'?'child':v.authorization==='built-in'?'engine':/·\s*(M|Man)\b/.test(v.name)?'man':/·\s*(F|Woman)\b/.test(v.name)?'woman':'engine';
export function origin(v:Voice){
 if(v.sourceId)return tr('voice.originCopy');
 if(v.authorization==='synthetic-design')return tr('voice.originDesign');
 if(v.authorization==='consented-sample')return v.speaker?.kind==='other'?tr('voice.originCopiedOtherSaidYes',{name:String(v.speaker.name)}):tr('voice.originCopiedRecording');
 if(v.authorization==='publisher-demo')return tr('voice.originLanguageExample');
 if(v.authorization==='built-in')return tr('voice.originEngineVoice',{name:engineName(v.model)});
 return tr('voice.originSaved');
}
export function Face({voice,size=28}:{voice:Voice;size?:number}){
 const k=kindOf(voice),icon:UiIconName=k==='engine'?'speaker':k==='child'?'smile':'person';
 return <span className="vs-face" data-kind={k} style={{inlineSize:size,blockSize:size}} aria-hidden="true"><UiIcon name={icon} size={Math.round(size*.5)}/></span>;
}

/** A language picker with search (36 languages). Your languages stay on top. */
export function LanguagePicker({value,onChange,label,automatic=false,only,top=[],disabled=false}:{value:string;onChange:(v:string)=>void;label:string;automatic?:boolean;only?:string[];top?:string[];disabled?:boolean}){
 const [open,setOpen]=useState(false);
 return <span className="vs-lang" data-popover-anchor="">
  <button type="button" className="vs-select" aria-label={label} aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={()=>setOpen(o=>!o)}><span dir="auto">{languageName(value)}</span><UiIcon name="chevron-down" size={12}/></button>
  <Popover open={open} onClose={()=>setOpen(false)} label={label}><LanguageList codes={[...(automatic?['auto']:[]),...(only??VOICE_LANGUAGES)]} top={top} chosen={[value]} onPick={v=>{onChange(v);setOpen(false);}}/></Popover>
 </span>;
}
/** A voice's base language: region and script do not matter (ar-EG and ar count as Arabic). */
export const baseLanguage=(code?:string|null)=>(code??'').trim().toLowerCase().split(/[-_]/)[0]??'';
/** A16c: "All languages" or one language; only languages that have voices are listed, each with its count. */
export function LanguageFilter({voices,value,onChange}:{voices:readonly {language?:string|null}[];value:string;onChange:(v:string)=>void}){
 const [open,setOpen]=useState(false);
 const counts=useMemo(()=>{const m=new Map<string,number>();for(const v of voices){const b=baseLanguage(v.language);if(b)m.set(b,(m.get(b)??0)+1);}return m;},[voices]);
 return <span className="vs-lang" data-popover-anchor="">
  <button type="button" className="vs-select" data-on={value!=='all'||undefined} aria-label={tr('voice.showVoicesInLanguage')} title={tr('voice.showVoicesInLanguage')} aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(o=>!o)}><UiIcon name="globe" size={12}/><span dir="auto">{languageName(value)}</span><UiIcon name="chevron-down" size={12}/></button>
  <Popover open={open} onClose={()=>setOpen(false)} label={tr('voice.showVoicesInLanguage')}><LanguageList codes={['all',...counts.keys()]} chosen={[value]} note={c=>String(c==='all'?voices.length:counts.get(c)??0)} onPick={v=>{onChange(v);setOpen(false);}}/></Popover>
 </span>;
}
/** The list inside a language picker; with several chosen it works as check boxes (Your languages). */
export function LanguageList({codes,top=[],chosen,onPick,note}:{codes:string[];top?:string[];chosen:string[];onPick:(v:string)=>void;note?:(code:string)=>string}){
 const [find,setFind]=useState('');
 const rows=useMemo(()=>{const q=find.trim().toLowerCase();const order=(c:string)=>c==='auto'||c==='all'?-2:chosen.includes(c)||top.includes(c)?-1:0;
  return codes.filter(c=>!q||`${c} ${languageName(c)} ${nativeName(c)}`.toLowerCase().includes(q)).sort((a,b)=>order(a)-order(b)||languageName(a).localeCompare(languageName(b)));},[codes,top,chosen,find]);
 return <div className="vs-lang-list">
  <input type="search" autoFocus aria-label={tr('voice.findALanguage')} placeholder={tr('voice.findALanguage')} value={find} onChange={e=>setFind(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&rows[0]){e.preventDefault();onPick(rows[0]);}}}/>
  <div role="listbox" aria-label={tr('voice.languages')}>{rows.map(c=><button type="button" role="option" key={c} aria-selected={chosen.includes(c)} onClick={()=>onPick(c)}><span className="vs-check">{chosen.includes(c)&&<UiIcon name="check" size={11}/>}</span><span dir="auto">{languageName(c)}</span>{c!=='auto'&&nativeName(c)!==languageName(c)&&<small dir="auto">{nativeName(c)}</small>}{note&&<small className="vs-note">{note(c)}</small>}</button>)}{!rows.length&&<p className="vs-muted">{tr('voice.noLanguageMatches')}</p>}</div>
 </div>;
}
