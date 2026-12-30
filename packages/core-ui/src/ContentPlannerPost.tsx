import {useEffect,useMemo,useState} from 'react';
import {Sheet} from './desktop-ui';
import {UiIcon} from './ui-icons';
import {FORMATS,PlannerFailure,fmt,zoneName,zones} from './content-planner-data';
import type {Account,Handoff,PlannerApi,PlannerState,Post,Twin} from './content-planner-data';
import {Field,Logo,accountMore,copyText,formatIcon,formatName,statusName,worksName} from './ContentPlannerParts';
import {Film} from './content-planner-media';
import type {Posters} from './content-planner-media';
import {tr,useI18n} from './i18n';

export type Draft=Partial<Pick<Post,'id'|'revision'|'account'|'title'|'body'|'format'|'day'|'time'|'zone'|'note'|'source'>>&{files?:string[];from?:Post};
export const failText=(e:unknown)=>e instanceof PlannerFailure&&e.message?e.message:tr('content-planner.thatDidNotWork');
type Desktop={chooseMediaFiles?:()=>Promise<string[]>};
const desktop=():Desktop|undefined=>typeof window==='undefined'?undefined:(window as unknown as {dproApp?:Desktop}).dproApp;

/** P4: one post, opened. */
export function PostSheet({draft,state,api,posters,onClose,onSaved}:{draft:Draft;state:PlannerState;api:PlannerApi;posters:Posters;onClose:()=>void;onSaved:(p:Post,twins:Twin[],was?:Post)=>void}){
 const old=draft.from&&draft.id?draft.from:undefined;
 const [v,set]=useState({account:draft.account??state.accounts[0]?.id??'',title:draft.title??'',body:draft.body??'',format:draft.format??'text',day:draft.day??'',time:draft.time??'',zone:draft.zone??state.settings.zone,note:draft.note??'',source:draft.source??''});
 const [files,setFiles]=useState<string[]|undefined>(draft.files),[typing,setTyping]=useState(false),[path,setPath]=useState(''),[more,setMore]=useState(!!(draft.note||draft.source)),[busy,setBusy]=useState(false),[error,setError]=useState(''),[picked,setPicked]=useState(!!draft.format);
 const change=<K extends keyof typeof v>(k:K,x:(typeof v)[K])=>set(o=>({...o,[k]:x}));
 const account=state.accounts.find(a=>a.id===v.account),platform=state.platforms.find(p=>p.id===account?.platform),info=platform?.formats[v.format];
 const all=useMemo(()=>{const z=zones();return z.includes(v.zone)?z:[v.zone,...z];},[]);
 const addFiles=(paths:string[])=>{if(!paths.length)return;setFiles(paths);if(!picked)change('format',paths.length>1?'carousel':/\.(mp4|m4v|mov|webm)$/i.test(paths[0])?'short-video':'image');};
 const choose=async()=>{const pick=desktop()?.chooseMediaFiles;if(!pick){setTyping(true);return;}try{addFiles(await pick());}catch{setTyping(true);}};
 const save=async()=>{if(busy)return;setBusy(true);setError('');try{const body:Record<string,unknown>={account:v.account,title:v.title,body:v.body,format:v.format,day:v.day||null,time:v.time||null,zone:v.zone,note:v.note,source:v.source,...(files?{files}:{}),...(draft.id?{id:draft.id,revision:draft.revision}:{})};const r=await api.do<{post:Post;twins:Twin[]}>('save-post',body);onSaved(r.post,r.twins,old);}catch(e){setError(failText(e));setBusy(false);}};
 const names=files?files.map(f=>f.replace(/^.*[/\\]/,'')):(old?.media.map(m=>m.name)??[]);
 return <Sheet wide title={draft.id?tr('content-planner.editPost'):tr('content-planner.newPost')} onClose={onClose} actions={<>{error&&<p role="alert" className="cplan-error">{error}</p>}<button type="button" onClick={onClose}>{tr('content-planner.cancel')}</button><button type="button" className="primary" disabled={busy||!v.account} onClick={()=>void save()}>{tr('content-planner.save')}</button></>}>
  <div className="cplan-edit">
   <div className="cplan-edit-media">
    {old&&!files&&old.media.length?<Film post={old} posters={posters} api={api} play/>:<div className="cplan-film" data-empty><UiIcon name={names.length?'film':'image'} size={26}/></div>}
    <button type="button" onClick={()=>void choose()}><UiIcon name="folder" size={14}/>{names.length?tr('content-planner.chooseAnotherFile'):tr('content-planner.chooseFile')}</button>
    {typing&&<input aria-label={tr('content-planner.fileAddress')} placeholder={tr('content-planner.fileAddress')} value={path} dir="ltr" onChange={e=>setPath(e.target.value)} onBlur={()=>{if(path.trim())addFiles([path.trim()]);}}/>}
    {names.length>0&&<><small>{tr('content-planner.linkedNotCopied')}</small>{names.map((n,i)=><small key={i} dir="auto" title={files?.[i]??old?.media[i]?.path}>{n}</small>)}<button type="button" className="link-button" onClick={()=>{setFiles([]);setPath('');}}>{tr('content-planner.withoutFile')}</button></>}
   </div>
   <div className="cplan-edit-fields">
    <div className="cplan-row"><Field label={tr('content-planner.account')}><span className="cplan-with-logo"><Logo platform={account?.platform??''} size={20}/><select value={v.account} onChange={e=>change('account',e.target.value)}>{state.accounts.map(a=><option key={a.id} value={a.id}>{a.name}{accountMore(a)&&` · ${accountMore(a)}`}</option>)}</select></span></Field>
     <Field label={tr('content-planner.format')}><span className="cplan-with-logo"><UiIcon name={formatIcon[v.format]} size={15}/><select value={v.format} onChange={e=>{setPicked(true);change('format',e.target.value as Post['format']);}}>{FORMATS.map(f=><option key={f} value={f}>{formatName(f)}</option>)}</select></span></Field></div>
    <div className="cplan-row"><Field label={tr('content-planner.day')}><input type="date" value={v.day} onChange={e=>change('day',e.target.value)}/></Field><Field label={tr('content-planner.time')}><input type="time" value={v.time} onChange={e=>change('time',e.target.value)}/></Field><Field label={tr('content-planner.timeZone')}><select value={v.zone} onChange={e=>change('zone',e.target.value)}>{all.map(z=><option key={z} value={z}>{zoneName(z)}</option>)}</select></Field></div>
    <Field label={tr('content-planner.title')} wide><input value={v.title} dir="auto" maxLength={300} onChange={e=>change('title',e.target.value)}/></Field>
    <Field label={tr('content-planner.text')} wide><textarea rows={8} value={v.body} dir="auto" onChange={e=>change('body',e.target.value)}/></Field>
    {platform&&info&&(info.works==='no'||info.limits)&&<p className="cplan-hint"><UiIcon name="info" size={14}/><span dir="auto">{info.works==='no'?tr('content-planner.formatNotOnPlatform',{format:formatName(v.format),platform:platform.name}):`${platform.name}: ${info.limits}`}</span></p>}
    {more?<><Field label={tr('content-planner.noteNeverPosted')} wide><textarea rows={2} value={v.note} dir="auto" onChange={e=>change('note',e.target.value)}/></Field><Field label={tr('content-planner.source')} wide><input value={v.source} dir="auto" onChange={e=>change('source',e.target.value)}/></Field></>:<button type="button" className="cplan-quiet" onClick={()=>setMore(true)}><UiIcon name="note" size={14}/>{tr('content-planner.notesAndSource')}</button>}
    {old?.status==='approved'&&<p className="cplan-hint"><UiIcon name="info" size={14}/>{tr('content-planner.aChangeNeedsANewYes')}</p>}
   </div>
  </div>
 </Sheet>;
}

/** P8: the owner posts by hand; the planner has everything ready and writes down what happened. */
export function HandoffSheet({post,account,api,start,onClose,onDone}:{post:Post;account?:Account;api:PlannerApi;start?:'link';onClose:()=>void;onDone:(p:Post)=>void}){
 const {lang}=useI18n(),[data,setData]=useState<Handoff|null>(null),[copied,setCopied]=useState(''),[error,setError]=useState(''),[step,setStep]=useState<'post'|'link'>(start??'post'),[link,setLink]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{if(start==='link')return;let live=true;api.do<Handoff>('handoff',{id:post.id}).then(d=>{if(live)setData(d);},e=>{if(live)setError(failText(e));});return()=>{live=false;};},[post.id]);
 const copy=async(id:string,text:string)=>{if(await copyText(text))setCopied(id);else setError(tr('content-planner.couldNotCopy'));};
 const result=async(result:string,more:Record<string,unknown>={})=>{setBusy(true);setError('');try{onDone((await api.do<{post:Post}>('result',{id:post.id,result,...more})).post);}catch(e){setError(failText(e));setBusy(false);}};
 const name=data?.platform.name??account?.platform??'';
 if(step==='link')return <Sheet title={tr('content-planner.youPostedIt')} onClose={onClose} actions={<>{error&&<p role="alert" className="cplan-error">{error}</p>}<button type="button" onClick={onClose}>{tr('content-planner.cancel')}</button><button type="button" className="primary" disabled={busy||!link.trim()} onClick={()=>void result('published',{link:link.trim()})}>{tr('content-planner.save')}</button></>}>
  <Field label={tr('content-planner.linkToThePost')} wide><input value={link} dir="ltr" placeholder="https://" onChange={e=>setLink(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&link.trim())void result('published',{link:link.trim()});}}/></Field><p className="fine-print">{tr('content-planner.withoutALinkItNeverSays')}</p></Sheet>;
 return <Sheet title={tr('content-planner.postItOn',{platform:name})} mark={<Logo platform={account?.platform??''} size={22}/>} onClose={onClose} actions={data?<>{error&&<p role="alert" className="cplan-error">{error}</p>}<button type="button" disabled={busy} title={tr('content-planner.notSureTip')} onClick={()=>void result('unsure')}><UiIcon name="info" size={14}/>{tr('content-planner.notSure')}</button>{data.canScheduleThere!=='no'&&post.status!=='scheduled'&&<button type="button" disabled={busy} onClick={()=>void result('scheduled')}><UiIcon name="clock" size={14}/>{tr('content-planner.iScheduledIt')}</button>}<button type="button" onClick={()=>setStep('link')}><UiIcon name="check" size={14}/>{tr('content-planner.iPostedIt')}</button><button type="button" className="primary" onClick={()=>{if(data.post.body)void copy('text',data.post.body);window.open(data.openUrl,'_blank','noopener');}}><UiIcon name="open" size={14}/>{tr('content-planner.openPlatform',{platform:name})}</button></>:<button type="button" onClick={onClose}>{tr('content-planner.close')}</button>}>
  {!data?<p role={error?'alert':'status'}>{error||tr('content-planner.oneMoment')}</p>:<div className="cplan-handoff">
   <p><UiIcon name="person" size={15}/><span>{tr('content-planner.postOnlyAs')} <b>{data.account.name}</b> <bdi>{accountMore(data.account)}</bdi></span></p>
   {data.post.day&&<p><UiIcon name="calendar" size={15}/><span>{fmt(data.post.day,lang,{weekday:'long',day:'numeric',month:'long'})} · {data.post.time} · {zoneName(data.post.zone)}</span></p>}
   <p><UiIcon name="clock" size={15}/><span>{tr('content-planner.canScheduleThere')} {worksName(data.canScheduleThere)}{data.limits&&<> · <bdi>{data.limits}</bdi></>}</span></p>
   {data.post.title&&<div className="cplan-copy"><span dir="auto">{data.post.title}</span><button type="button" onClick={()=>void copy('title',data.post.title)}><UiIcon name={copied==='title'?'check':'copy'} size={14}/>{tr('content-planner.copyTitle')}</button></div>}
   {data.post.body&&<div className="cplan-copy"><span dir="auto" className="cplan-body">{data.post.body}</span><button type="button" onClick={()=>void copy('text',data.post.body)}><UiIcon name={copied==='text'?'check':'copy'} size={14}/>{tr('content-planner.copyText')}</button></div>}
   {data.files.map((f,i)=><div key={i} className="cplan-copy"><span dir="ltr" title={f.path}>{f.name}{!f.ready&&<em> · {tr('content-planner.filmNotFound')}</em>}</span><button type="button" onClick={()=>void copy('f'+i,f.path)}><UiIcon name={copied==='f'+i?'check':'folder'} size={14}/>{tr('content-planner.copyAddress')}</button></div>)}
   {data.twins.length>0&&<p className="cplan-warn"><UiIcon name="alert" size={15}/><span>{tr('content-planner.sameAlreadyThere')} {data.twins.map(t=>`${t.title||tr('content-planner.untitled')} (${t.day??'–'}, ${statusName(t.status)})`).join('; ')}</span></p>}
   <p className="fine-print" dir="auto">{data.platform.steps||data.platform.ruleNote}</p>
  </div>}
 </Sheet>;
}
/** Another day or time, without opening the whole post. */
export function MoveSheet({post,onClose,onMove}:{post:Post;onClose:()=>void;onMove:(day:string,time:string)=>void}){
 const [day,setDay]=useState(post.day??''),[time,setTime]=useState(post.time??'');
 return <Sheet title={tr('content-planner.moveToAnotherDay')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('content-planner.cancel')}</button><button type="button" className="primary" disabled={!day||!time} onClick={()=>onMove(day,time)}>{tr('content-planner.move')}</button></>}><div className="cplan-row"><Field label={tr('content-planner.day')}><input type="date" value={day} onChange={e=>setDay(e.target.value)}/></Field><Field label={tr('content-planner.time')}><input type="time" value={time} onChange={e=>setTime(e.target.value)}/></Field></div></Sheet>;
}
