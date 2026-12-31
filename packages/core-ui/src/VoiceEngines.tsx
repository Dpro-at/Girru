// VOICE-SETTINGS-02 (VS9): Voice engines. Girru checks this computer and your languages and picks the engine that fits.
import {useEffect,useState} from 'react';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {IconButton,Popover,Sheet,useMenu,ContextMenu} from './desktop-ui';
import {VOICE_LANGUAGES} from './voice-library-contract.js';
import {ENGINE_WORDS,FitBadge,LanguageList,computerWord,engineName,languageName,size} from './voice-ui';
import type {Catalog,Model} from './voice-ui';
import { tr, trn } from './i18n';

export type EngineActions={install(m:Model):void;use(id:string):void;remove(m:Model):void;languages(list:string[]):void;refresh():void;show?(m:Model):void};
// DOWNLOADS-01 (DL5): the engine's files in App Store › Downloads, when it is listed there.
export type EngineDownload={state:string;progress:number|null};
type Job={model:string;stage:'download'|'try';progress?:number}|null;

export function VoiceEngines({data,busy,job:ownJob,stt,actions,onBack,focus,downloads={}}:{data:Catalog;busy:boolean;job:Job;stt:boolean|null;actions:EngineActions;onBack:()=>void;focus?:string;downloads?:Record<string,EngineDownload>}){
 // A download started in App Store › Downloads shows here the same way (DL5).
 const busyIn=Object.entries(downloads).find(([,d])=>d.state==='downloading'||d.state==='waiting');
 const job:Job=ownJob??(busyIn?{model:busyIn[0],stage:'download',progress:busyIn[1].progress??undefined}:null);
 const c=data.computer,word=computerWord(c);
 const engines=data.models,best=engines.find(m=>m.id===data.recommendedEngine);
 const [selected,setSelected]=useState(focus||data.recommendedEngine||engines[0]?.id||'');
 const [langs,setLangs]=useState(false),[about,setAbout]=useState<Model|null>(null),[showUnfit,setShowUnfit]=useState(false);
 const menu=useMenu();
 useEffect(()=>{if(focus)setSelected(focus);},[focus]);
 const chosen=engines.find(m=>m.id===selected);
 const groups:[string,Model[]][]=[
  [tr('voice.groupBestForThis',{word}),best?[best]:[]],
  [tr('voice.groupOnThisComputer'),engines.filter(m=>m!==best&&m.installed&&m.fit.label!=='unfit')],
  [tr('voice.groupMoreEngines'),engines.filter(m=>m!==best&&!m.installed&&m.fit.label!=='unfit').sort((a,b)=>Number(a.fit.label==='no-language')-Number(b.fit.label==='no-language'))],
 ];
 const unfit=engines.filter(m=>m.fit.label==='unfit');
 const state=(m:Model)=>job?.model===m.id?(job.stage==='try'?tr('voice.stateTrying'):tr('voice.downloading')):data.engineId===m.id?<span className="vs-ok"><UiIcon name="check" size={12}/>{tr('voice.inUse')}</span>:m.installed?tr('voice.downloaded'):size(m.downloadBytes);
 const row=(m:Model)=>{const w=ENGINE_WORDS[m.id];return <button type="button" key={m.id} className="vs-engine" aria-current={selected===m.id?'true':undefined} data-dim={m.fit.label==='no-language'||m.fit.label==='unfit'||undefined} onClick={()=>setSelected(m.id)} onContextMenu={e=>menu.at(e,items(m))}>
  <span className="vs-engine-icon"><UiIcon name={w?.icon??'cpu'} size={16}/></span>
  <span className="vs-engine-text"><span>{engineName(m.id)}<FitBadge fit={m.fit} computer={c}/></span><small>{w?.says??''} · {m.languages.length===1?tr('voice.languageOnly', { language: String(languageName(m.languages[0])) }):m.languages.length===2?tr('voice.twoLanguages', { first: String(languageName(m.languages[0])), second: String(languageName(m.languages[1])) }):tr('voice.languageCount', { count: m.languages.length })}</small></span>
  <span className="vs-engine-state">{state(m)}</span></button>;};
 const items=(m:Model)=>[{label:tr('voice.aboutThisEngine'),icon:'info' as UiIconName,run:()=>setAbout(m)},...(m.installed?[{label:tr('voice.useThisEngine'),icon:'check' as UiIconName,disabled:!m.defaultable||data.engineId===m.id||!m.runtimeAvailable,run:()=>actions.use(m.id)},'sep' as const,{label:downloads[m.id]?.state==='added'?tr('voice.forget'):tr('voice.removeDownload'),icon:'trash' as UiIconName,danger:true,run:()=>actions.remove(m)}]:[{label:tr('voice.download', { size: String(size(m.downloadBytes)) }),icon:'download' as UiIconName,disabled:busy||!m.compatible,run:()=>actions.install(m)}])];
 const can=(yes:boolean,t:string)=><span className="vs-can" data-yes={yes||undefined}><UiIcon name={yes?'check':'close'} size={13}/>{t}</span>;
 const spoken=data.yourLanguages.filter(l=>chosen?.languages.includes(l));
 const why=(m:Model)=>m.fit.label==='best'?(m.id==='chatterbox-multilingual-v3'?tr('voice.whyBestAppleGraphics',{word}):m.id==='chatterbox-torch'?tr('voice.whyBestGraphicsCard'):tr('voice.whyBestSmall'))
  :m.fit.label==='slow'?tr('voice.whySlow',{word}):m.fit.label==='unfit'?(m.id==='voice-design-4bit'?tr('voice.whyUnfitAppleChip'):tr('voice.whyUnfit')):m.fit.label==='no-language'?tr('voice.whyNoLanguage',{languages:m.fit.missing.map(languageName).join(', ')}):tr('voice.whyWorksWell');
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
     {can(chosen.fit.label!=='no-language',chosen.fit.label==='no-language'?tr('voice.canDoesNotSpeak',{languages:chosen.fit.missing.map(languageName).join(', ')}):chosen.languages.length>spoken.length+1?tr('voice.canSpeaksMore',{languages:spoken.map(languageName).join(tr('voice.andSeparator'))||languageName(chosen.languages[0]??'en'),count:chosen.languages.length-spoken.length}):tr('voice.canSpeaks',{languages:spoken.map(languageName).join(tr('voice.andSeparator'))||languageName(chosen.languages[0]??'en')}))}
     {can(chosen.id!=='piper-voices',chosen.id==='piper-voices'?tr('voice.canVoiceChangesWithLanguage'):tr('voice.canMixesLanguages'))}
     {can(!!ENGINE_WORDS[chosen.id]?.copies,tr('voice.canCopiesAVoice'))}
     {can(!!ENGINE_WORDS[chosen.id]?.designs,ENGINE_WORDS[chosen.id]?.designs?tr('voice.canDesigns'):tr('voice.canDesignsNeedsDesigner'))}
    </div>
    <hr/>
    <span className="vs-line"><UiIcon name="drive" size={13}/>{chosen.installed?tr('voice.downloaded'):tr('voice.sizeDownload', { size: String(size(chosen.downloadBytes)) })}<small className="vs-push">{c?.freeGB??'?'} {tr('voice.gbFree')}</small></span>
    {chosen.fit.needsSpace&&<p className="vs-warn"><UiIcon name="alert" size={15}/>{trn('voice.needsThisComputerHasGb', { size: size(chosen.downloadBytes+2*1024**3), freeGB: c?.freeGB })}</p>}
    {job?.model===chosen.id?<div className="vs-progress"><span>{job.stage==='try'?tr('voice.tryingItOnThisComputer'):tr('voice.downloading')}</span><span className="vs-bar"><i style={{inlineSize:`${Math.round((job.progress??.15)*100)}%`}}/></span><small className="vs-muted">{tr('voice.youCanCloseSettingsIt')}</small></div>
     :chosen.installed?(data.engineId===chosen.id&&chosen.runtimeAvailable?<span className="vs-ok"><UiIcon name="check" size={13}/>{tr('voice.readyAndInUse')}</span>:!chosen.runtimeAvailable&&chosen.compatible?<button type="button" className="primary" disabled={busy||!chosen.runtimeInstallAvailable} onClick={()=>actions.install(chosen)}><UiIcon name="download" size={14}/>{tr('voice.finishSetup')}</button>:chosen.defaultable?<button type="button" className="primary" disabled={busy||!chosen.runtimeAvailable} onClick={()=>actions.use(chosen.id)}>{tr('voice.useThisEngine')}</button>:<span className="vs-ok"><UiIcon name="check" size={13}/>{tr('voice.downloaded')}</span>)
     :<button type="button" className="primary" disabled={busy||!chosen.compatible||chosen.fit.needsSpace||(!chosen.runtimeAvailable&&!chosen.runtimeInstallAvailable)} onClick={()=>actions.install(chosen)}><UiIcon name="download" size={14}/>{trn('voice.download', { size: size(chosen.downloadBytes) })}</button>}
    {!chosen.installed&&chosen.compatible&&!chosen.runtimeAvailable&&!chosen.runtimeInstallAvailable&&<small className="vs-muted">{tr('voice.thisComputerNeedsPython3')}</small>}
    {actions.show&&downloads[chosen.id]&&(job?.model===chosen.id||downloads[chosen.id].state!=='available')&&<button type="button" className="link-button" onClick={()=>actions.show?.(chosen)}><UiIcon name="download" size={13}/>{tr('voice.showInDownloads')}</button>}
   </aside>}
  </div>
  <ContextMenu menu={menu.menu} onClose={menu.close}/>
  {about&&<Sheet title={tr('voice.about', { engineName: String(engineName(about.id)) })} onClose={()=>setAbout(null)} actions={<button type="button" onClick={()=>setAbout(null)}>{tr('voice.close')}</button>}>
   <p className="vs-about">{trn('voice.modelRunsOnSizeLicence', { name: about.name, br: <br/>, platform: about.platform, br2: <br/>, size: size(about.downloadBytes), license: about.license, br3: <br/>, length: about.languages.length })} {about.languages.map(languageName).join(', ')}{about.note?<><br/>{about.note}</>:null}</p>
   <small className="vs-muted">{tr('voice.downloadsComeOnlyFromThe')}</small>
  </Sheet>}
 </div>;
}
