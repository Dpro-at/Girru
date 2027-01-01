import {useEffect,useMemo,useState} from 'react';
import {Sheet} from './desktop-ui';
import {UiIcon} from './ui-icons';
import {FORMATS,desktop,fmt,takeFiles,topicList,zoneName,zones} from './content-planner-data';
import {BrowserMark,browserName} from './content-planner-browsers';
import type {Account,Browser,Handoff,LinkLook,PlannerApi,PlannerHost,PlannerState,Post,Twin} from './content-planner-data';
import {Field,Logo,accountMore,copyText,formatIcon,formatName,statusName,worksName} from './ContentPlannerParts';
import {RewriteBox} from './ContentPlannerMore';
import {failText} from './content-planner-fail';
import {Film} from './content-planner-media';
import type {Posters} from './content-planner-media';
import {tr,useI18n} from './i18n';

export type Draft=Partial<Pick<Post,'id'|'revision'|'account'|'title'|'body'|'format'|'day'|'time'|'zone'|'topic'|'note'|'source'>>&{files?:string[];from?:Post};

/** P4: one post, opened. */
export function PostSheet({draft,state,api,posters,host,onClose,onSaved}:{draft:Draft;state:PlannerState;api:PlannerApi;posters:Posters;host?:PlannerHost;onClose:()=>void;onSaved:(p:Post,twins:Twin[],was?:Post)=>void}){
 const {lang}=useI18n(),old=draft.from&&draft.id?draft.from:undefined;
 const [v,set]=useState({account:draft.account??state.accounts[0]?.id??'',title:draft.title??'',body:draft.body??'',format:draft.format??'text',day:draft.day??'',time:draft.time??'',zone:draft.zone??state.settings.zone,topic:draft.topic??'',note:draft.note??'',source:draft.source??''});
 const [files,setFiles]=useState<string[]|undefined>(draft.files),[typing,setTyping]=useState(false),[path,setPath]=useState(''),[more,setMore]=useState(!!(draft.note||draft.source)),[busy,setBusy]=useState(false),[error,setError]=useState(''),[picked,setPicked]=useState(!!draft.format),[twins,setTwins]=useState<Twin[]>([]),[part,setPart]=useState(-1),[over,setOver]=useState(false);
 const change=<K extends keyof typeof v>(k:K,x:(typeof v)[K])=>set(o=>({...o,[k]:x}));
 const account=state.accounts.find(a=>a.id===v.account),platform=state.platforms.find(p=>p.id===account?.platform),info=platform?.formats[v.format];
 const topics=useMemo(()=>[...new Set([...topicList(account?.strategy.topics),...(v.topic?[v.topic]:[])])],[account,v.topic]);
 // A double speaks up while somebody still writes, and only then.
 useEffect(()=>{if(!v.account)return;let live=true;const t=setTimeout(()=>{api.do<{twins:Twin[]}>('twins',{account:v.account,body:v.body,...(draft.id?{id:draft.id}:{}),...(files?{files}:{})}).then(r=>{if(live)setTwins(r.twins);},()=>{if(live)setTwins([]);});},400);return()=>{live=false;clearTimeout(t);};},[api,v.account,v.body,files,draft.id]);
 const all=useMemo(()=>{const z=zones();return z.includes(v.zone)?z:[v.zone,...z];},[]);
 const addFiles=(paths:string[])=>{if(!paths.length)return;setFiles(paths);if(!picked)change('format',paths.length>1?'carousel':/\.(mp4|m4v|mov|webm)$/i.test(paths[0])?'short-video':'image');};
 const choose=async()=>{const pick=desktop()?.chooseMediaFiles;if(!pick){setTyping(true);return;}try{addFiles(await pick());}catch{setTyping(true);}};
 const dropped=async(list:File[])=>{setOver(false);if(!list.length)return;setError('');setPart(0);try{addFiles(await takeFiles(api,list,setPart));}catch(e){setError(failText(e));}setPart(-1);};
 const save=async()=>{if(busy||part>=0)return;setBusy(true);setError('');try{const body:Record<string,unknown>={account:v.account,title:v.title,body:v.body,format:v.format,day:v.day||null,time:v.time||null,zone:v.zone,topic:v.topic,note:v.note,source:v.source,...(files?{files}:{}),...(draft.id?{id:draft.id,revision:draft.revision}:{})};const r=await api.do<{post:Post;twins:Twin[]}>('save-post',body);onSaved(r.post,r.twins,old);}catch(e){setError(failText(e));setBusy(false);}};
 const names=files?files.map(f=>f.replace(/^.*[/\\]/,'')):(old?.media.map(m=>m.name)??[]);
 return <Sheet wide title={draft.id?tr('content-planner.editPost'):tr('content-planner.newPost')} onClose={onClose} actions={<>{error&&<p role="alert" className="cplan-error">{error}</p>}<button type="button" onClick={onClose}>{tr('content-planner.cancel')}</button><button type="button" className="primary" disabled={busy||part>=0||!v.account} onClick={()=>void save()}>{tr('content-planner.save')}</button></>}>
  <div className="cplan-edit">
   <div className="cplan-edit-media" data-over={over||undefined} onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();setOver(true);}}} onDragLeave={()=>setOver(false)} onDrop={e=>{e.preventDefault();void dropped([...e.dataTransfer.files]);}}>
    {old&&!files&&old.media.length?<Film post={old} posters={posters} api={api} play/>:<div className="cplan-film" data-empty><UiIcon name={names.length?'film':'image'} size={26}/></div>}
    {part>=0?<small role="status">{tr('content-planner.copyingFilm',{percent:Math.round(part*100)})}</small>:!names.length&&<small>{tr('content-planner.orDropItHere')}</small>}
    <button type="button" disabled={part>=0} onClick={()=>void choose()}><UiIcon name="folder" size={14}/>{names.length?tr('content-planner.chooseAnotherFile'):tr('content-planner.chooseFile')}</button>
    {typing&&<input aria-label={tr('content-planner.fileAddress')} placeholder={tr('content-planner.fileAddress')} value={path} dir="ltr" onChange={e=>setPath(e.target.value)} onBlur={()=>{if(path.trim())addFiles([path.trim()]);}}/>}
    {names.length>0&&<><small>{(files??old?.media.map(m=>m.path)??[]).some(f=>f.includes('content-planner'))||old?.media.some(m=>m.own)&&!files?tr('content-planner.plannersOwnCopy'):tr('content-planner.linkedNotCopied')}</small>{names.map((n,i)=><small key={i} dir="auto" title={files?.[i]??old?.media[i]?.path}>{n}</small>)}<button type="button" className="link-button" onClick={()=>{setFiles([]);setPath('');}}>{tr('content-planner.withoutFile')}</button></>}
   </div>
   <div className="cplan-edit-fields">
    <div className="cplan-row"><Field label={tr('content-planner.account')}><span className="cplan-with-logo"><Logo platform={account?.platform??''} size={20}/><select value={v.account} onChange={e=>change('account',e.target.value)}>{state.accounts.map(a=><option key={a.id} value={a.id}>{a.name}{accountMore(a)&&` · ${accountMore(a)}`}</option>)}</select></span></Field>
     <Field label={tr('content-planner.format')}><span className="cplan-with-logo"><UiIcon name={formatIcon[v.format]} size={15}/><select value={v.format} onChange={e=>{setPicked(true);change('format',e.target.value as Post['format']);}}>{FORMATS.map(f=><option key={f} value={f}>{formatName(f)}</option>)}</select></span></Field></div>
    <div className="cplan-row"><Field label={tr('content-planner.day')}><input type="date" value={v.day} onChange={e=>change('day',e.target.value)}/></Field><Field label={tr('content-planner.time')}><input type="time" value={v.time} onChange={e=>change('time',e.target.value)}/></Field><Field label={tr('content-planner.timeZone')}><select value={v.zone} onChange={e=>change('zone',e.target.value)}>{all.map(z=><option key={z} value={z}>{zoneName(z)}</option>)}</select></Field></div>
    {topics.length>0&&<Field label={tr('content-planner.topic')} wide><span className="cplan-with-logo"><UiIcon name="bulb" size={15}/><select value={v.topic} onChange={e=>change('topic',e.target.value)}><option value="">{tr('content-planner.noTopic')}</option>{topics.map(t=><option key={t} value={t}>{t}</option>)}</select></span></Field>}
    <Field label={tr('content-planner.title')} wide><input value={v.title} dir="auto" maxLength={300} onChange={e=>change('title',e.target.value)}/></Field>
    <Field label={tr('content-planner.text')} wide><textarea rows={8} value={v.body} dir="auto" onChange={e=>change('body',e.target.value)}/></Field>
    {host&&account&&<RewriteBox host={host} account={account} platform={platform?.name??''} format={formatName(v.format)} limits={info?.limits??''} title={v.title} body={v.body} onUse={r=>set(o=>({...o,title:r.title||o.title,body:r.body}))}/>}
    {twins.length>0&&<p className="cplan-warn"><UiIcon name="alert" size={14}/><span>{tr('content-planner.twinWarning',{name:account?.name??'',title:twins[0].title||tr('content-planner.untitled'),when:twins[0].day?fmt(twins[0].day,lang,{day:'numeric',month:'long'}):tr('content-planner.noDay'),status:statusName(twins[0].status)})}</span></p>}
    {platform&&info&&(info.works==='no'||info.limits)&&<p className="cplan-hint"><UiIcon name="info" size={14}/><span dir="auto">{info.works==='no'?tr('content-planner.formatNotOnPlatform',{format:formatName(v.format),platform:platform.name}):`${platform.name}: ${info.limits}`}</span></p>}
    {more?<><Field label={tr('content-planner.noteNeverPosted')} wide><textarea rows={2} value={v.note} dir="auto" onChange={e=>change('note',e.target.value)}/></Field><Field label={tr('content-planner.source')} wide><input value={v.source} dir="auto" onChange={e=>change('source',e.target.value)}/></Field></>:<button type="button" className="cplan-quiet" onClick={()=>setMore(true)}><UiIcon name="note" size={14}/>{tr('content-planner.notesAndSource')}</button>}
    {old?.status==='approved'&&<p className="cplan-hint"><UiIcon name="info" size={14}/>{tr('content-planner.aChangeNeedsANewYes')}</p>}
   </div>
  </div>
 </Sheet>;
}

/** P8: the owner posts by hand; the planner has everything ready and writes down what happened. */
export function HandoffSheet({post,account,platformName,today,api,start,browser,open,onClose,onDone,onSignIn}:{post:Post;account?:Account;platformName:string;today:string;api:PlannerApi;start?:'link';/** Where the platform opens, when Girru knows. */browser?:Browser;open:(url:string)=>void;onClose:()=>void;onDone:(p:Post,look?:LinkLook)=>void;onSignIn:()=>void}){
 const {lang}=useI18n(),[data,setData]=useState<Handoff|null>(null),[copied,setCopied]=useState(''),[error,setError]=useState(''),[step,setStep]=useState<'post'|'link'>(start??'post'),[link,setLink]=useState(post.link??''),[busy,setBusy]=useState(false),[look,setLook]=useState<LinkLook|null>(null);
 useEffect(()=>{if(start==='link')return;let live=true;api.do<Handoff>('handoff',{id:post.id}).then(d=>{if(live)setData(d);},e=>{if(!live)return;if((e as {code?:string}).code==='not_checked')onSignIn();else setError(failText(e));});return()=>{live=false;};},[post.id]);
 const copy=async(id:string,text:string)=>{if(await copyText(text))setCopied(id);else setError(tr('content-planner.couldNotCopy'));};
 const result=async(result:string)=>{setBusy(true);setError('');try{const p=(await api.do<{post:Post}>('result',{id:post.id,revision:data?.post.revision??post.revision,result})).post;if(result==='signed_out')onSignIn();else onDone(p);}catch(e){setError(failText(e));setBusy(false);}};
 // Girru asks the platform who wrote the post behind the link; what it cannot see, the owner confirms.
 const check=async(seen=false)=>{if(busy||!link.trim())return;setBusy(true);setError('');try{const l=await api.do<LinkLook>('check-link',{id:post.id,revision:data?.post.revision??post.revision,link:link.trim(),...(seen?{seen:true}:{})});if(l.post)onDone(l.post,l);else setLook(l);}catch(e){setError(failText(e));}setBusy(false);};
 const name=data?.platform.name??platformName,ahead=!!post.day&&post.day>=today,plan=data?.canScheduleThere==='yes'&&post.status!=='scheduled'&&post.status!=='problem'&&ahead,fail=error&&<p role="alert" className="cplan-error">{error}</p>;
 const found=(l:LinkLook)=>({account_only:tr('content-planner.accountIsRight'),other_account:tr('content-planner.otherAccount',{author:l.author??''}),other_text:tr('content-planner.otherText',{title:l.title??''}),not_visible:tr('content-planner.notVisibleYet',{platform:l.platform}),not_possible:tr('content-planner.cannotLook',{platform:l.platform})} as Record<string,string>)[l.state]??'';
 // Where Girru cannot read the platform, looking yourself is the way on, not asking again.
 const cannotRead=look?.state==='not_possible';
 if(step==='link')return <Sheet title={tr('content-planner.youPostedItOn',{platform:name})} mark={<Logo platform={account?.platform??''} size={22}/>} onClose={onClose} actions={<>{fail}<button type="button" onClick={onClose}>{tr('content-planner.cancel')}</button>{look&&look.state!=='other_account'&&<button type="button" className={cannotRead?'primary':undefined} disabled={busy} title={tr('content-planner.iSeeItTip')} onClick={()=>void check(true)}><UiIcon name="eye" size={14}/>{tr('content-planner.iSeeItThere')}</button>}<button type="button" className={cannotRead?undefined:'primary'} disabled={busy||!link.trim()} onClick={()=>void check()}>{busy?tr('content-planner.oneMoment'):look?tr('content-planner.checkAgain'):tr('content-planner.checkIt')}</button></>}>
  <Field label={tr('content-planner.linkToThePost')} wide><input value={link} dir="ltr" placeholder="https://" onChange={e=>{setLink(e.target.value);setLook(null);}} onKeyDown={e=>{if(e.key==='Enter')void check();}}/></Field>
  {look?<p className="cplan-warn" role="status"><UiIcon name="alert" size={15}/><span dir="auto">{found(look)}</span></p>:<p className="fine-print">{tr('content-planner.girruChecksTheLink')}</p>}
  {look&&<p><button type="button" className="link-button" onClick={()=>open(link.trim())}>{tr('content-planner.openTheLink')}</button></p>}</Sheet>;
 return <Sheet title={plan?tr('content-planner.scheduleItOn',{platform:name}):tr('content-planner.yourTurnOn',{platform:name})} mark={<Logo platform={account?.platform??''} size={22}/>} onClose={onClose} actions={data?<>{fail}{data.canScheduleThere!=='no'&&ahead&&!['scheduled','problem'].includes(post.status)&&<button type="button" disabled={busy} onClick={()=>void result('scheduled')}><UiIcon name="clock" size={14}/>{tr('content-planner.iScheduledIt')}</button>}<button type="button" onClick={()=>setStep('link')}><UiIcon name="check" size={14}/>{tr('content-planner.iPostedIt')}</button><button type="button" className="primary" onClick={()=>{if(data.post.body)void copy('text',data.post.body);open(data.openUrl);}}>{browser?<BrowserMark browser={browser} size={16}/>:<UiIcon name="open" size={14}/>}{tr('content-planner.openPlatform',{platform:name})}</button></>:<button type="button" onClick={onClose}>{tr('content-planner.close')}</button>}>
  {!data?<p role={error?'alert':'status'}>{error||tr('content-planner.oneMoment')}</p>:<div className="cplan-handoff">
   <p><UiIcon name="person" size={15}/><span>{tr('content-planner.postOnlyAs')} <b>{data.account.name}</b> <bdi>{accountMore(data.account)}</bdi>{data.account.signedInAs&&<> · {tr('content-planner.signedInAs')} <bdi>{data.account.signedInAs}</bdi></>}</span></p>
   {browser&&<p><UiIcon name="globe" size={15}/><span>{tr('content-planner.opensIn',{platform:name,browser:browserName(browser)})}</span></p>}
   {data.post.day&&<p><UiIcon name="calendar" size={15}/><span>{fmt(data.post.day,lang,{weekday:'long',day:'numeric',month:'long'})} · {data.post.time} · {zoneName(data.post.zone)}</span></p>}
   <p><UiIcon name="clock" size={15}/><span>{tr('content-planner.canScheduleThere')} {worksName(data.canScheduleThere)}{data.limits&&<> · <bdi>{data.limits}</bdi></>}</span></p>
   {data.post.title&&<div className="cplan-copy"><span dir="auto">{data.post.title}</span><button type="button" onClick={()=>void copy('title',data.post.title)}><UiIcon name={copied==='title'?'check':'copy'} size={14}/>{tr('content-planner.copyTitle')}</button></div>}
   {data.post.body&&<div className="cplan-copy"><span dir="auto" className="cplan-body">{data.post.body}</span><button type="button" onClick={()=>void copy('text',data.post.body)}><UiIcon name={copied==='text'?'check':'copy'} size={14}/>{tr('content-planner.copyText')}</button></div>}
   {data.files.map((f,i)=><div key={i} className="cplan-copy"><span dir="ltr" title={f.path}>{f.name}{!f.ready&&<em> · {tr('content-planner.filmNotFound')}</em>}</span>{desktop()?.revealFile&&f.ready&&<button type="button" onClick={()=>void desktop()!.revealFile!(f.path)}><UiIcon name="folder" size={14}/>{tr('content-planner.showTheFile')}</button>}<button type="button" onClick={()=>void copy('f'+i,f.path)}><UiIcon name={copied==='f'+i?'check':'copy'} size={14}/>{tr('content-planner.copyAddress')}</button></div>)}
   {data.twins.length>0&&<p className="cplan-warn"><UiIcon name="alert" size={15}/><span>{tr('content-planner.sameAlreadyThere')} {data.twins.map(t=>`${t.title||tr('content-planner.untitled')} (${t.day??'–'}, ${statusName(t.status)})`).join('; ')}</span></p>}
   <p className="fine-print" dir="auto">{data.platform.steps||data.platform.ruleNote}</p>
   <div className="cplan-else" role="group" aria-label={tr('content-planner.somethingElseHappened')}><span>{tr('content-planner.somethingElseHappened')}</span><button type="button" disabled={busy} onClick={()=>void result('signed_out')}><UiIcon name="key" size={14}/>{tr('content-planner.itAsksToSignIn')}</button><button type="button" disabled={busy} onClick={()=>void result('stopped')}><UiIcon name="alert" size={14}/>{tr('content-planner.itStoppedMe')}</button><button type="button" disabled={busy} title={tr('content-planner.notSureTip')} onClick={()=>void result('unsure')}><UiIcon name="info" size={14}/>{tr('content-planner.notSure')}</button></div>
  </div>}
 </Sheet>;
}
/** Another day or time, without opening the whole post. */
export function MoveSheet({post,there,onClose,onMove}:{post:Post;/** Already set on the platform: it has to be changed there first. */there?:string;onClose:()=>void;onMove:(day:string,time:string)=>void}){
 const [day,setDay]=useState(post.day??''),[time,setTime]=useState(post.time??'');
 return <Sheet title={there?tr('content-planner.changeTheTimeOn',{platform:there}):tr('content-planner.moveToAnotherDay')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('content-planner.cancel')}</button><button type="button" className="primary" disabled={!day||!time} onClick={()=>onMove(day,time)}>{there?tr('content-planner.iChangedIt'):tr('content-planner.move')}</button></>}><div className="cplan-row"><Field label={tr('content-planner.day')}><input type="date" value={day} onChange={e=>setDay(e.target.value)}/></Field><Field label={tr('content-planner.time')}><input type="time" value={time} onChange={e=>setTime(e.target.value)}/></Field></div>{there&&<p className="fine-print">{tr('content-planner.changeItThereFirst')}</p>}</Sheet>;
}
