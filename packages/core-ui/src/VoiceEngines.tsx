// VOICE-SETTINGS-02 (VS9): Voice engines. Girru checks this computer and your languages and picks the engine that fits.
import {useEffect,useState} from 'react';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {IconButton,Popover,Sheet,useMenu,ContextMenu} from './desktop-ui';
import {VOICE_LANGUAGES} from './voice-library-contract.js';
import {ENGINE_WORDS,FitBadge,LanguageList,computerWord,engineName,languageName,size} from './voice-ui';
import type {Catalog,Model} from './voice-ui';

export type EngineActions={install(m:Model):void;use(id:string):void;remove(m:Model):void;languages(list:string[]):void;refresh():void};
type Job={model:string;stage:'download'|'try';progress?:number}|null;

export function VoiceEngines({data,busy,job,stt,actions,onBack,focus}:{data:Catalog;busy:boolean;job:Job;stt:boolean|null;actions:EngineActions;onBack:()=>void;focus?:string}){
 const c=data.computer,word=computerWord(c);
 const engines=data.models,best=engines.find(m=>m.id===data.recommendedEngine);
 const [selected,setSelected]=useState(focus||data.recommendedEngine||engines[0]?.id||'');
 const [langs,setLangs]=useState(false),[about,setAbout]=useState<Model|null>(null),[showUnfit,setShowUnfit]=useState(false);
 const menu=useMenu();
 useEffect(()=>{if(focus)setSelected(focus);},[focus]);
 const chosen=engines.find(m=>m.id===selected);
 const groups:[string,Model[]][]=[
  [`Best for this ${word}`,best?[best]:[]],
  ['On this computer',engines.filter(m=>m!==best&&m.installed&&m.fit.label!=='unfit')],
  ['More engines',engines.filter(m=>m!==best&&!m.installed&&m.fit.label!=='unfit').sort((a,b)=>Number(a.fit.label==='no-language')-Number(b.fit.label==='no-language'))],
 ];
 const unfit=engines.filter(m=>m.fit.label==='unfit');
 const state=(m:Model)=>job?.model===m.id?(job.stage==='try'?'Trying it…':'Downloading…'):data.engineId===m.id?<span className="vs-ok"><UiIcon name="check" size={12}/>In use</span>:m.installed?'Downloaded':size(m.downloadBytes);
 const row=(m:Model)=>{const w=ENGINE_WORDS[m.id];return <button type="button" key={m.id} className="vs-engine" aria-current={selected===m.id?'true':undefined} data-dim={m.fit.label==='no-language'||m.fit.label==='unfit'||undefined} onClick={()=>setSelected(m.id)} onContextMenu={e=>menu.at(e,items(m))}>
  <span className="vs-engine-icon"><UiIcon name={w?.icon??'cpu'} size={16}/></span>
  <span className="vs-engine-text"><span>{engineName(m.id)}<FitBadge fit={m.fit} computer={c}/></span><small>{w?.says??''} · {m.languages.length===1?languageName(m.languages[0])+' only':m.languages.length===2?m.languages.map(languageName).join(' and '):`${m.languages.length} languages`}</small></span>
  <span className="vs-engine-state">{state(m)}</span></button>;};
 const items=(m:Model)=>[{label:'About this engine',icon:'info' as UiIconName,run:()=>setAbout(m)},...(m.installed?[{label:'Use this engine',icon:'check' as UiIconName,disabled:!m.defaultable||data.engineId===m.id||!m.runtimeAvailable,run:()=>actions.use(m.id)},'sep' as const,{label:'Remove download…',icon:'trash' as UiIconName,danger:true,run:()=>actions.remove(m)}]:[{label:`Download · ${size(m.downloadBytes)}`,icon:'download' as UiIconName,disabled:busy||!m.compatible,run:()=>actions.install(m)}])];
 const can=(yes:boolean,t:string)=><span className="vs-can" data-yes={yes||undefined}><UiIcon name={yes?'check':'close'} size={13}/>{t}</span>;
 const spoken=data.yourLanguages.filter(l=>chosen?.languages.includes(l));
 const why=(m:Model)=>m.fit.label==='best'?(m.id==='chatterbox-multilingual-v3'?`It runs on this ${word}’s Apple graphics, so it is fast, and it sounds the most human. It can also copy a voice.`:m.id==='chatterbox-torch'?'It runs on your graphics card, so it is fast, and it sounds the most human. It can also copy a voice.':'Small and light, so it speaks at once on this computer.')
  :m.fit.label==='slow'?`It works on this ${word}, but speaking takes longer than the words.`:m.fit.label==='unfit'?(m.id==='voice-design-4bit'?'It needs an Apple chip with 16 GB memory or more.':'It cannot run on this computer.'):m.fit.label==='no-language'?`It cannot speak ${m.fit.missing.map(languageName).join(', ')}.`:'It works well on this computer.';
 return <div className="vs-engines" aria-label="Voice engines">
  <div className="vs-toolbar"><IconButton icon="arrow-left" label="Back to Voice" shortcut="⌘[" onClick={onBack}/><span className="vs-title"><b>Voice engines</b><small>{best?`Girru checked this ${word} and picked the engine that fits it best.`:'Girru checks this computer and your languages.'}</small></span></div>
  <div className="vs-strip" aria-label="This computer"><b>This computer</b>
   <span><UiIcon name={c?.platform==='darwin'?'pc-mini':'pc-other'} size={14}/>{c?.appleChip||(c?.platform==='win32'?'Windows PC':c?.platform==='linux'?'Linux PC':'Computer')}</span>
   <span><UiIcon name="cpu" size={14}/>{c?.memoryGB??'?'} GB memory</span>
   <span><UiIcon name="screen" size={14}/>{c?.graphics?.name??(c?.appleChip?'Apple graphics':'No graphics card')}</span>
   <span><UiIcon name="drive" size={14}/>{c?.freeGB??'?'} GB free</span>
   <span className="vs-push"><IconButton icon="refresh" label="Check again" onClick={actions.refresh}/></span></div>
  <div className="vs-strip" aria-label="Your languages"><b>Your languages</b><UiIcon name="globe" size={14}/>{data.yourLanguages.map(l=><span key={l} className="vs-chip"><UiIcon name="check" size={11}/>{languageName(l)}</span>)}
   <span className="vs-push" data-popover-anchor=""><button type="button" className="link-button" onClick={()=>setLangs(o=>!o)}>Change…</button>
    <Popover open={langs} onClose={()=>setLangs(false)} label="Languages your agents speak"><b className="vs-pop-title">Languages your agents speak</b><LanguageList codes={VOICE_LANGUAGES} chosen={data.yourLanguages} note={code=>engines.filter(m=>m.languages.includes(code)&&ENGINE_WORDS[m.id]&&m.id!=='voice-design-4bit').length+' engines'} onPick={code=>{const has=data.yourLanguages.includes(code);if(has&&data.yourLanguages.length===1)return;actions.languages(has?data.yourLanguages.filter(l=>l!==code):[...data.yourLanguages,code]);}}/><small className="vs-muted">All 36 languages Girru can speak. Engines are sorted again at once.</small></Popover></span></div>
  <div className="vs-split">
   <div className="vs-list" role="list" aria-label="Engines">
    {groups.map(([title,list])=>list.length?<section key={title}><h4>{title}</h4>{list.map(row)}</section>:null)}
    {unfit.length>0&&<section><h4><button type="button" className="vs-fold" aria-expanded={showUnfit} onClick={()=>setShowUnfit(v=>!v)}><UiIcon name={showUnfit?'chevron-down':'chevron'} size={12}/>Not for this computer<span>{unfit.length}</span></button></h4>{showUnfit&&unfit.map(row)}</section>}
    <section><h4>Listening · speech to text</h4><div className="vs-engine" role="listitem"><span className="vs-engine-icon"><UiIcon name="mic" size={16}/></span><span className="vs-engine-text"><span>Whisper</span><small>Turns what you say into text on this computer · 36 languages</small></span><span className="vs-engine-state">{stt===null?'Checking…':stt?<span className="vs-ok"><UiIcon name="check" size={12}/>In use</span>:'Not set up yet'}</span></div></section>
   </div>
   {chosen&&<aside className="vs-inspector" aria-label={engineName(chosen.id)}>
    <div className="vs-insp-head"><span className="vs-engine-icon vs-big"><UiIcon name={ENGINE_WORDS[chosen.id]?.icon??'cpu'} size={22}/></span><span><b>{engineName(chosen.id)}</b><FitBadge fit={chosen.fit} computer={c}/></span><span className="vs-push"><IconButton icon="more" label="More" onClick={e=>menu.at(e,items(chosen))}/></span></div>
    <p>{why(chosen)}</p>
    <div className="vs-cans">
     {can(chosen.fit.label!=='no-language',chosen.fit.label==='no-language'?`Does not speak ${chosen.fit.missing.map(languageName).join(', ')}`:`Speaks ${spoken.map(languageName).join(' and ')||languageName(chosen.languages[0]??'en')}${chosen.languages.length>spoken.length+1?` (and ${chosen.languages.length-spoken.length} more)`:''}`)}
     {can(chosen.id!=='piper-voices',chosen.id==='piper-voices'?'The voice changes with the language':'Mixes languages in one reply, same voice')}
     {can(!!ENGINE_WORDS[chosen.id]?.copies,'Copies a voice')}
     {can(!!ENGINE_WORDS[chosen.id]?.designs,ENGINE_WORDS[chosen.id]?.designs?'Makes a voice from a description':'Makes a voice from a description · needs Voice designer')}
    </div>
    <hr/>
    <span className="vs-line"><UiIcon name="drive" size={13}/>{chosen.installed?'Downloaded':`${size(chosen.downloadBytes)} download`}<small className="vs-push">{c?.freeGB??'?'} GB free</small></span>
    {chosen.fit.needsSpace&&<p className="vs-warn"><UiIcon name="alert" size={15}/>Needs {size(chosen.downloadBytes+2*1024**3)}, this computer has {c?.freeGB} GB free.</p>}
    {job?.model===chosen.id?<div className="vs-progress"><span>{job.stage==='try'?'Trying it on this computer…':'Downloading…'}</span><span className="vs-bar"><i style={{inlineSize:`${Math.round((job.progress??.15)*100)}%`}}/></span><small className="vs-muted">You can close Settings; it keeps going.</small></div>
     :chosen.installed?(data.engineId===chosen.id?<span className="vs-ok"><UiIcon name="check" size={13}/>Ready and in use</span>:chosen.defaultable?<button type="button" className="primary" disabled={busy||!chosen.runtimeAvailable} onClick={()=>actions.use(chosen.id)}>Use this engine</button>:<span className="vs-ok"><UiIcon name="check" size={13}/>Downloaded</span>)
     :<button type="button" className="primary" disabled={busy||!chosen.compatible||chosen.fit.needsSpace||(!chosen.runtimeAvailable&&!chosen.runtimeInstallAvailable)} onClick={()=>actions.install(chosen)}><UiIcon name="download" size={14}/>Download · {size(chosen.downloadBytes)}</button>}
    {!chosen.installed&&chosen.compatible&&!chosen.runtimeAvailable&&!chosen.runtimeInstallAvailable&&<small className="vs-muted">This computer needs Python 3 before Girru can add this engine.</small>}
   </aside>}
  </div>
  <ContextMenu menu={menu.menu} onClose={menu.close}/>
  {about&&<Sheet title={`About · ${engineName(about.id)}`} onClose={()=>setAbout(null)} actions={<button type="button" onClick={()=>setAbout(null)}>Close</button>}>
   <p className="vs-about">Model: {about.name}<br/>Runs on: {about.platform}<br/>Size: {size(about.downloadBytes)} · Licence: {about.license}<br/>Languages ({about.languages.length}): {about.languages.map(languageName).join(', ')}{about.note?<><br/>{about.note}</>:null}</p>
   <small className="vs-muted">Downloads come only from the pinned sources. Nothing you say leaves this computer.</small>
  </Sheet>}
 </div>;
}
