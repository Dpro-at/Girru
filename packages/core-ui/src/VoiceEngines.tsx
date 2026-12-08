// VOICE-SETTINGS-02 (VS9): Voice engines. Girru checks this computer and your languages and picks the engine that fits.
import {useEffect,useState} from 'react';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {IconButton,Popover,Sheet,useMenu,ContextMenu} from './desktop-ui';
import {VOICE_LANGUAGES} from './voice-library-contract.js';
import {ENGINE_WORDS,FitBadge,LanguageList,computerWord,engineName,languageName,size} from './voice-ui';
import type {Catalog,Model} from './voice-ui';
import { tr, trn } from './i18n';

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
 const state=(m:Model)=>job?.model===m.id?(job.stage==='try'?'Trying it…':'Downloading…'):data.engineId===m.id?<span className="vs-ok"><UiIcon name="check" size={12}/>{tr('voice.inUse')}</span>:m.installed?'Downloaded':size(m.downloadBytes);
 const row=(m:Model)=>{const w=ENGINE_WORDS[m.id];return <button type="button" key={m.id} className="vs-engine" aria-current={selected===m.id?'true':undefined} data-dim={m.fit.label==='no-language'||m.fit.label==='unfit'||undefined} onClick={()=>setSelected(m.id)} onContextMenu={e=>menu.at(e,items(m))}>
  <span className="vs-engine-icon"><UiIcon name={w?.icon??'cpu'} size={16}/></span>
  <span className="vs-engine-text"><span>{engineName(m.id)}<FitBadge fit={m.fit} computer={c}/></span><small>{w?.says??''} · {m.languages.length===1?tr('voice.languageOnly', { language: String(languageName(m.languages[0])) }):m.languages.length===2?tr('voice.twoLanguages', { first: String(languageName(m.languages[0])), second: String(languageName(m.languages[1])) }):tr('voice.languageCount', { count: m.languages.length })}</small></span>
  <span className="vs-engine-state">{state(m)}</span></button>;};
 const items=(m:Model)=>[{label:tr('voice.aboutThisEngine'),icon:'info' as UiIconName,run:()=>setAbout(m)},...(m.installed?[{label:tr('voice.useThisEngine'),icon:'check' as UiIconName,disabled:!m.defaultable||data.engineId===m.id||!m.runtimeAvailable,run:()=>actions.use(m.id)},'sep' as const,{label:tr('voice.removeDownload'),icon:'trash' as UiIconName,danger:true,run:()=>actions.remove(m)}]:[{label:tr('voice.download', { size: String(size(m.downloadBytes)) }),icon:'download' as UiIconName,disabled:busy||!m.compatible,run:()=>actions.install(m)}])];
 const can=(yes:boolean,t:string)=><span className="vs-can" data-yes={yes||undefined}><UiIcon name={yes?'check':'close'} size={13}/>{t}</span>;
 const spoken=data.yourLanguages.filter(l=>chosen?.languages.includes(l));
 const why=(m:Model)=>m.fit.label==='best'?(m.id==='chatterbox-multilingual-v3'?`It runs on this ${word}’s Apple graphics, so it is fast, and it sounds the most human. It can also copy a voice.`:m.id==='chatterbox-torch'?'It runs on your graphics card, so it is fast, and it sounds the most human. It can also copy a voice.':'Small and light, so it speaks at once on this computer.')
  :m.fit.label==='slow'?`It works on this ${word}, but speaking takes longer than the words.`:m.fit.label==='unfit'?(m.id==='voice-design-4bit'?'It needs an Apple chip with 16 GB memory or more.':'It cannot run on this computer.'):m.fit.label==='no-language'?`It cannot speak ${m.fit.missing.map(languageName).join(', ')}.`:'It works well on this computer.';
 return <div className="vs-engines" aria-label={tr('voice.voiceEngines')}>
  <div className="vs-toolbar"><IconButton icon="arrow-left" label={tr('voice.backToVoice')} shortcut="⌘[" onClick={onBack}/><span className="vs-title"><b>{tr('voice.voiceEngines')}</b><small>{best?tr('voice.girruCheckedThisAndPicked', { word: String(word) }):tr('voice.girruChecksThisComputerAnd')}</small></span></div>
  <div className="vs-strip" aria-label={tr('voice.thisComputer')}><b>{tr('voice.thisComputer')}</b>
   <span><UiIcon name={c?.platform==='darwin'?'pc-mini':'pc-other'} size={14}/>{c?.appleChip||(c?.platform==='win32'?tr('voice.windowsPc'):c?.platform==='linux'?tr('voice.linuxPc'):tr('voice.computer'))}</span>
   <span><UiIcon name="cpu" size={14}/>{c?.memoryGB??'?'} {tr('voice.gbMemory')}</span>
   <span><UiIcon name="screen" size={14}/>{c?.graphics?.name??(c?.appleChip?tr('voice.appleGraphics'):tr('voice.noGraphicsCard'))}</span>
   <span><UiIcon name="drive" size={14}/>{c?.freeGB??'?'} {tr('voice.gbFree')}</span>
   <span className="vs-push"><IconButton icon="refresh" label={tr('voice.checkAgain')} onClick={actions.refresh}/></span></div>
  <div className="vs-strip" aria-label={tr('voice.yourLanguages')}><b>{tr('voice.yourLanguages')}</b><UiIcon name="globe" size={14}/>{data.yourLanguages.map(l=><span key={l} className="vs-chip"><UiIcon name="check" size={11}/>{languageName(l)}</span>)}
   <span className="vs-push" data-popover-anchor=""><button type="button" className="link-button" onClick={()=>setLangs(o=>!o)}>{tr('voice.change')}</button>
    <Popover open={langs} onClose={()=>setLangs(false)} label={tr('voice.languagesYourAgentsSpeak')}><b className="vs-pop-title">{tr('voice.languagesYourAgentsSpeak')}</b><LanguageList codes={VOICE_LANGUAGES} chosen={data.yourLanguages} note={code=>engines.filter(m=>m.languages.includes(code)&&ENGINE_WORDS[m.id]&&m.id!=='voice-design-4bit').length+' engines'} onPick={code=>{const has=data.yourLanguages.includes(code);if(has&&data.yourLanguages.length===1)return;actions.languages(has?data.yourLanguages.filter(l=>l!==code):[...data.yourLanguages,code]);}}/><small className="vs-muted">{tr('voice.all36LanguagesGirruCan')}</small></Popover></span></div>
  <div className="vs-split">
   <div className="vs-list" role="list" aria-label={tr('voice.engines')}>
    {groups.map(([title,list])=>list.length?<section key={title}><h4>{title}</h4>{list.map(row)}</section>:null)}
    {unfit.length>0&&<section><h4><button type="button" className="vs-fold" aria-expanded={showUnfit} onClick={()=>setShowUnfit(v=>!v)}><UiIcon name={showUnfit?'chevron-down':'chevron'} size={12}/>{trn('voice.notForThisComputer', { span: <span>{unfit.length}</span> })}</button></h4>{showUnfit&&unfit.map(row)}</section>}
    <section><h4>{tr('voice.listeningSpeechToText')}</h4><div className="vs-engine" role="listitem"><span className="vs-engine-icon"><UiIcon name="mic" size={16}/></span><span className="vs-engine-text"><span>{tr('voice.whisper')}</span><small>{tr('voice.turnsWhatYouSayInto')}</small></span><span className="vs-engine-state">{stt===null?tr('voice.checking'):stt?<span className="vs-ok"><UiIcon name="check" size={12}/>{tr('voice.inUse')}</span>:tr('voice.notSetUpYet')}</span></div></section>
   </div>
   {chosen&&<aside className="vs-inspector" aria-label={engineName(chosen.id)}>
    <div className="vs-insp-head"><span className="vs-engine-icon vs-big"><UiIcon name={ENGINE_WORDS[chosen.id]?.icon??'cpu'} size={22}/></span><span><b>{engineName(chosen.id)}</b><FitBadge fit={chosen.fit} computer={c}/></span><span className="vs-push"><IconButton icon="more" label={tr('voice.more')} onClick={e=>menu.at(e,items(chosen))}/></span></div>
    <p>{why(chosen)}</p>
    <div className="vs-cans">
     {can(chosen.fit.label!=='no-language',chosen.fit.label==='no-language'?`Does not speak ${chosen.fit.missing.map(languageName).join(', ')}`:`Speaks ${spoken.map(languageName).join(' and ')||languageName(chosen.languages[0]??'en')}${chosen.languages.length>spoken.length+1?` (and ${chosen.languages.length-spoken.length} more)`:''}`)}
     {can(chosen.id!=='piper-voices',chosen.id==='piper-voices'?'The voice changes with the language':'Mixes languages in one reply, same voice')}
     {can(!!ENGINE_WORDS[chosen.id]?.copies,'Copies a voice')}
     {can(!!ENGINE_WORDS[chosen.id]?.designs,ENGINE_WORDS[chosen.id]?.designs?'Makes a voice from a description':'Makes a voice from a description · needs Voice designer')}
    </div>
    <hr/>
    <span className="vs-line"><UiIcon name="drive" size={13}/>{chosen.installed?tr('voice.downloaded'):tr('voice.sizeDownload', { size: String(size(chosen.downloadBytes)) })}<small className="vs-push">{c?.freeGB??'?'} {tr('voice.gbFree')}</small></span>
    {chosen.fit.needsSpace&&<p className="vs-warn"><UiIcon name="alert" size={15}/>{trn('voice.needsThisComputerHasGb', { size: size(chosen.downloadBytes+2*1024**3), freeGB: c?.freeGB })}</p>}
    {job?.model===chosen.id?<div className="vs-progress"><span>{job.stage==='try'?tr('voice.tryingItOnThisComputer'):tr('voice.downloading')}</span><span className="vs-bar"><i style={{inlineSize:`${Math.round((job.progress??.15)*100)}%`}}/></span><small className="vs-muted">{tr('voice.youCanCloseSettingsIt')}</small></div>
     :chosen.installed?(data.engineId===chosen.id?<span className="vs-ok"><UiIcon name="check" size={13}/>{tr('voice.readyAndInUse')}</span>:chosen.defaultable?<button type="button" className="primary" disabled={busy||!chosen.runtimeAvailable} onClick={()=>actions.use(chosen.id)}>{tr('voice.useThisEngine')}</button>:<span className="vs-ok"><UiIcon name="check" size={13}/>{tr('voice.downloaded')}</span>)
     :<button type="button" className="primary" disabled={busy||!chosen.compatible||chosen.fit.needsSpace||(!chosen.runtimeAvailable&&!chosen.runtimeInstallAvailable)} onClick={()=>actions.install(chosen)}><UiIcon name="download" size={14}/>{trn('voice.download', { size: size(chosen.downloadBytes) })}</button>}
    {!chosen.installed&&chosen.compatible&&!chosen.runtimeAvailable&&!chosen.runtimeInstallAvailable&&<small className="vs-muted">{tr('voice.thisComputerNeedsPython3')}</small>}
   </aside>}
  </div>
  <ContextMenu menu={menu.menu} onClose={menu.close}/>
  {about&&<Sheet title={tr('voice.about', { engineName: String(engineName(about.id)) })} onClose={()=>setAbout(null)} actions={<button type="button" onClick={()=>setAbout(null)}>{tr('voice.close')}</button>}>
   <p className="vs-about">{trn('voice.modelRunsOnSizeLicence', { name: about.name, br: <br/>, platform: about.platform, br2: <br/>, size: size(about.downloadBytes), license: about.license, br3: <br/>, length: about.languages.length })} {about.languages.map(languageName).join(', ')}{about.note?<><br/>{about.note}</>:null}</p>
   <small className="vs-muted">{tr('voice.downloadsComeOnlyFromThe')}</small>
  </Sheet>}
 </div>;
}
