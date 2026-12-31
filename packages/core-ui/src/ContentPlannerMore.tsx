import {useEffect,useMemo,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {IconButton,Popover,Sheet} from './desktop-ui';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {EMPTY_FILTER,FORMATS,STATUSES,addMonths,bytes,fmt,monthDays,sendFile,weekDays,zoneName,zones} from './content-planner-data';
import type {Account,Filter,Format,PlannerApi,PlannerHost,PlannerState,Post,Rewritten,Status} from './content-planner-data';
import {Choice,Field,Logo,accountMore,formatIcon,formatName,statusIcon,statusName} from './ContentPlannerParts';
import {failText} from './content-planner-fail';
import {tr,useI18n} from './i18n';

const Failed=({text}:{text:string})=>text?<p role="alert" className="cplan-error">{text}</p>:null;
const Line=({icon,children}:{icon:UiIconName;children:ReactNode})=><li><UiIcon name={icon} size={15}/><span>{children}</span></li>;

/** P3: platform, format and state in one small list, several at once. */
export function FilterButton({state,value,onChange}:{state:PlannerState;value:Filter;onChange:(f:Filter)=>void}){
 const [open,setOpen]=useState(false),used=state.platforms.filter(p=>state.accounts.some(a=>a.platform===p.id)),count=value.platform.length+value.format.length+value.status.length;
 const flip=<K extends keyof Filter>(k:K,x:Filter[K][number])=>{const l=value[k] as string[];onChange({...value,[k]:l.includes(x)?l.filter(y=>y!==x):[...l,x]});};
 const row=(k:keyof Filter,id:string,name:string,mark:ReactNode)=><button key={k+id} type="button" role="checkbox" aria-checked={(value[k] as string[]).includes(id)} onClick={()=>flip(k,id as never)}>{mark}<span>{name}</span>{(value[k] as string[]).includes(id)&&<UiIcon name="check" size={14}/>}</button>;
 return <span className="cplan-anchor" data-popover-anchor><IconButton icon="filter" label={count?tr('content-planner.filterOn',{count}):tr('content-planner.filter')} pressed={open||count>0} onClick={()=>setOpen(o=>!o)}/>
  <Popover open={open} onClose={()=>setOpen(false)} label={tr('content-planner.showOnly')}><div className="cplan-filter"><b>{tr('content-planner.showOnly')}</b>
   {used.length>1&&<div role="group" aria-label={tr('content-planner.platforms')}>{used.map(p=>row('platform',p.id,p.name,<Logo platform={p.id} size={18}/>))}</div>}
   <div role="group" aria-label={tr('content-planner.format')}>{FORMATS.map((f:Format)=>row('format',f,formatName(f),<UiIcon name={formatIcon[f]} size={15}/>))}</div>
   <div role="group" aria-label={tr('content-planner.state')}>{STATUSES.map((s:Status)=>row('status',s,statusName(s),<span data-status={s} className="cplan-tone"><UiIcon name={statusIcon[s]} size={15}/></span>))}</div>
   <button type="button" className="cplan-filter-all" disabled={!count} onClick={()=>{onChange(EMPTY_FILTER);setOpen(false);}}>{tr('content-planner.showAll')}</button></div></Popover></span>;
}
/** P14: a click on the date opens a month. */
export function DateButton({title,day,today,onPick}:{title:string;day:string;today:string;onPick:(d:string)=>void}){
 const {lang}=useI18n(),[open,setOpen]=useState(false),[month,setMonth]=useState(day),flip=(n:number)=>setMonth(m=>addMonths(m,n));
 return <span className="cplan-anchor" data-popover-anchor><h2><button type="button" aria-expanded={open} title={tr('content-planner.chooseADay')} onClick={()=>{setMonth(day);setOpen(o=>!o);}}>{title}</button></h2>
  <Popover open={open} onClose={()=>setOpen(false)} label={tr('content-planner.chooseADay')} wide><div className="cplan-picker"><header><span className="cplan-flip"><IconButton icon="chevron-left" label={tr('content-planner.earlier')} onClick={()=>flip(-1)}/></span><b>{fmt(month,lang,{month:'long',year:'numeric'})}</b><span className="cplan-flip"><IconButton icon="chevron" label={tr('content-planner.later')} onClick={()=>flip(1)}/></span></header>
   <div className="cplan-picker-grid">{weekDays(day).map(d=><small key={d}>{fmt(d,lang,{weekday:'narrow'})}</small>)}{monthDays(month).map(d=><button key={d} type="button" data-out={d.slice(0,7)!==month.slice(0,7)||undefined} aria-current={d===today?'date':undefined} aria-pressed={d===day} aria-label={fmt(d,lang,{day:'numeric',month:'long',year:'numeric'})} onClick={()=>{setOpen(false);onPick(d);}}>{Number(d.slice(8))}</button>)}</div></div></Popover></span>;
}

/** P6, third step, and again whenever a sign-in ended: who is signed in, and where the post goes. */
export function ConfirmSheet({account,platform,isNew,api,open,onClose,onDone}:{account:Account;platform:{name:string;url:string}|undefined;isNew?:boolean;api:PlannerApi;open:(url:string)=>void;onClose:()=>void;onDone:()=>void}){
 const [who,setWho]=useState(account.signedInAs),[error,setError]=useState(''),[busy,setBusy]=useState(false),name=platform?.name??account.platform;
 const save=async()=>{setBusy(true);setError('');try{await api.do('save-account',{id:account.id,checked:true,signedInAs:who.trim()});onDone();}catch(e){setError(failText(e));setBusy(false);}};
 return <Sheet title={tr('content-planner.isThisYou')} mark={<Logo platform={account.platform} size={22}/>} onClose={onClose} actions={<><Failed text={error}/><button type="button" onClick={onClose}>{isNew?tr('content-planner.later'):tr('content-planner.cancel')}</button><button type="button" title={tr('content-planner.notMeTip')} onClick={()=>platform&&open(platform.url)}><UiIcon name="undo" size={14}/>{tr('content-planner.notMe')}</button><button type="button" className="primary" disabled={busy} onClick={()=>void save()}><UiIcon name="check" size={14}/>{tr('content-planner.yesThisIsMe')}</button></>}>{isNew&&<small className="cplan-step">{tr('content-planner.stepOf',{step:3,all:3})}</small>}
  <div className="cplan-confirm"><button type="button" onClick={()=>open(account.url||platform?.url||'')}><UiIcon name="open" size={14}/>{tr('content-planner.lookOn',{platform:name})}</button>
   <Field label={tr('content-planner.signedInAs')} wide><input dir="auto" value={who} placeholder={tr('content-planner.theNameYouSeeThere')} onChange={e=>setWho(e.target.value)}/></Field>
   <Field label={tr('content-planner.postsGoTo')} wide><span className="cplan-with-logo"><Logo platform={account.platform} size={20}/><b dir="auto">{account.name}</b><bdi>{accountMore(account)}</bdi></span></Field>
   <p className="fine-print">{tr('content-planner.youSignInYourself')}</p>{account.type==='group'&&<p className="cplan-hint"><UiIcon name="info" size={14}/><span>{tr('content-planner.aGroupMayNeedAModerator')}</span></p>}</div></Sheet>;
}

/** P12: a look at Post Studio before anything is copied. */
export function ImportSheet({api,onClose,onDone}:{api:PlannerApi;onClose:()=>void;onDone:(added:number)=>void}){
 const [look,setLook]=useState<{posts:number;known:number;notes:number;ideas:number;zone:string}|null>(null),[zone,setZone]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),all=useMemo(zones,[]);
 useEffect(()=>{let on=true;api.do<NonNullable<typeof look>>('import-look').then(l=>{if(on){setLook(l);setZone(l.zone);}},e=>{if(on)setError(failText(e));});return()=>{on=false;};},[api]);
 const go=async()=>{setBusy(true);setError('');try{onDone((await api.do<{added:number}>('import',{zone})).added);}catch(e){setError(failText(e));setBusy(false);}};
 const none=!!look&&!look.posts&&!look.notes&&!look.ideas;
 return <Sheet title={tr('content-planner.bringInPostStudio')} onClose={onClose} actions={<><Failed text={error}/><button type="button" onClick={onClose}>{tr('content-planner.cancel')}</button><button type="button" className="primary" disabled={busy||!look||none} onClick={()=>void go()}><UiIcon name="download" size={14}/>{busy?tr('content-planner.oneMoment'):tr('content-planner.copyItIn')}</button></>}>
  <p>{tr('content-planner.onlyALook')}</p>{!look?!error&&<p role="status">{tr('content-planner.oneMoment')}</p>:<><ul className="cplan-lines"><Line icon="calendar">{tr('content-planner.newPosts',{count:look.posts})}</Line><Line icon="note">{tr('content-planner.newNotes',{count:look.notes})}</Line><Line icon="bulb">{tr('content-planner.newIdeas',{count:look.ideas})}</Line>{look.known>0&&<Line icon="check">{tr('content-planner.alreadyHere',{count:look.known})}</Line>}</ul>
   <Field label={tr('content-planner.noTimeZoneSaved')} wide><select value={zone} onChange={e=>setZone(e.target.value)}>{(all.includes(zone)?all:[zone,...all]).map(z=><option key={z} value={z}>{zoneName(z)}</option>)}</select></Field><p className="fine-print">{tr('content-planner.everyPostArrivesUnapproved')}</p></>}</Sheet>;
}

/** P11: a look before anything is removed, and only the planner's own copies. */
const PERIODS=[0,30,90,365];
export const periodName=(d:number)=>d===0?tr('content-planner.never'):d===30?tr('content-planner.oneMonth'):d===90?tr('content-planner.threeMonths'):d===365?tr('content-planner.oneYear'):tr('content-planner.daysCount',{count:d});
export function TidySheet({api,now,onClose,onDone}:{api:PlannerApi;now:number;onClose:()=>void;onDone:(days:number,freed:{count:number;bytes:number}|null)=>void}){
 const {lang}=useI18n(),[pick,setPick]=useState(PERIODS.includes(now)?String(now||90):'other'),[own,setOwn]=useState(String(now||60)),[look,setLook]=useState<{count:number;bytes:number;files:{name:string;size:number;path:string}[]}|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const days=pick==='other'?Number(own):Number(pick),good=Number.isInteger(days)&&days>=0&&days<=3650;
 useEffect(()=>{setLook(null);if(!good||!days)return;let on=true;const t=setTimeout(()=>{api.do<NonNullable<typeof look>>('tidy-look',{days}).then(l=>{if(on)setLook(l);},e=>{if(on)setError(failText(e));});},200);return()=>{on=false;clearTimeout(t);};},[api,days,good]);
 const save=async()=>{setBusy(true);setError('');try{await api.do('save-settings',{tidy:days});onDone(days,days?await api.do('tidy'):null);}catch(e){setError(failText(e));setBusy(false);}};
 return <Sheet title={tr('content-planner.tidyPublishedFilms')} onClose={onClose} actions={<><Failed text={error}/><button type="button" onClick={onClose}>{tr('content-planner.cancel')}</button><button type="button" className="primary" disabled={busy||!good||(days>0&&!look)} onClick={()=>void save()}>{days?tr('content-planner.switchOn'):tr('content-planner.save')}</button></>}>
  <p>{tr('content-planner.howLongToKeepCopies')}</p><Choice label={tr('content-planner.tidyPublishedFilms')} value={pick} onChange={v=>{setError('');setPick(v);}} options={[...PERIODS.map(d=>({id:String(d),name:periodName(d),icon:(d?'clock':'close') as UiIconName})),{id:'other',name:tr('content-planner.otherPeriod'),icon:'pencil' as UiIconName}]}/>
  {pick==='other'&&<Field label={tr('content-planner.days')}><input type="number" min={1} max={3650} value={own} onChange={e=>setOwn(e.target.value)}/></Field>}
  <ul className="cplan-lines">{days>0&&<Line icon="check">{look?tr('content-planner.copiesCanGo',{count:look.count,size:bytes(look.bytes,lang)}):tr('content-planner.oneMoment')}</Line>}<Line icon="shield">{tr('content-planner.yourOriginalsStay')}</Line><Line icon="link">{tr('content-planner.textAndLinkStay')}</Line></ul>
  {!!look?.count&&<ul className="cplan-files">{look.files.map(f=><li key={f.path}><bdi>{f.name.replace(/^[0-9a-f]{16}-/,'')}</bdi><small>{bytes(f.size,lang)}</small></li>)}</ul>}</Sheet>;
}
/** P11: a backup is looked at before it comes back. */
export function RestoreSheet({file,api,onClose,onDone}:{file:File;api:PlannerApi;onClose:()=>void;onDone:(posts:number)=>void}){
 const [id,setId]=useState(''),[look,setLook]=useState<{posts:number;accounts:number;notes:number;same:number}|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),kept=useRef('');
 useEffect(()=>{let on=true;void(async()=>{try{const up=await sendFile(api,'backup',file,file.name,undefined,()=>on);kept.current=up;const l=await api.do<NonNullable<typeof look>>('restore-look',{id:up});if(on){setId(up);setLook(l);}}catch(e){if(on)setError(failText(e));}})();return()=>{on=false;if(kept.current)void api.do('upload-drop',{id:kept.current}).catch(()=>{});};},[api,file]);
 const go=async()=>{setBusy(true);setError('');try{const r=await api.do<{posts:number}>('restore',{id});kept.current='';onDone(r.posts);}catch(e){setError(failText(e));setBusy(false);}};
 const none=!!look&&!look.posts&&!look.accounts&&!look.notes;
 return <Sheet title={tr('content-planner.restoreABackup')} onClose={onClose} actions={<><Failed text={error}/><button type="button" onClick={onClose}>{tr('content-planner.cancel')}</button><button type="button" className="primary" disabled={busy||!look||none} onClick={()=>void go()}><UiIcon name="history" size={14}/>{tr('content-planner.bringItBack')}</button></>}>
  <p>{tr('content-planner.onlyALook')}</p>{!look?!error&&<p role="status">{tr('content-planner.oneMoment')}</p>:<><ul className="cplan-lines"><Line icon="calendar">{tr('content-planner.newPosts',{count:look.posts})}</Line><Line icon="users">{tr('content-planner.newAccounts',{count:look.accounts})}</Line><Line icon="note">{tr('content-planner.newNotes',{count:look.notes})}</Line>{look.same>0&&<Line icon="check">{tr('content-planner.alreadyHere',{count:look.same})}</Line>}</ul><p className="fine-print">{tr('content-planner.restoreNeverOverwrites')}</p></>}</Sheet>;
}

/** P4: the owner asks one agent; only this account's own style goes along, and the text stays a proposal. */
export function RewriteBox({host,account,platform,format,limits,title,body,onUse}:{host:PlannerHost;account:Account;platform:string;format:string;limits:string;title:string;body:string;onUse:(r:Rewritten)=>void}){
 const [open,setOpen]=useState(false),[agents,setAgents]=useState<{id:string;name:string}[]|null>(null),[agent,setAgent]=useState(''),[busy,setBusy]=useState(false),[out,setOut]=useState<Rewritten|null>(null),[error,setError]=useState(''),alive=useRef(true),turn=useRef(0);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{turn.current++;setOut(null);setBusy(false);setError('');},[account.id]);
 const start=async()=>{setOpen(true);if(agents)return;try{const l=await host.agents!();if(alive.current){setAgents(l);setAgent(l[0]?.id??'');}}catch{if(alive.current)setError(tr('content-planner.thatDidNotWork'));}};
 const run=async()=>{const mine=++turn.current;setBusy(true);setError('');setOut(null);const live=()=>alive.current&&turn.current===mine;const {about,topics,language,tone,hashtags,rules,lesson}=account.strategy,strategy=Object.fromEntries(Object.entries({about,topics,language,tone,hashtags,rules,lesson}).filter(([,v])=>v)) as Record<string,string>;
  try{const r=await host.rewrite!({agentId:agent,title,body,platform,format,limits,strategy},live);if(live())setOut(r);}catch(e){if(live())setError(failText(e));}if(live())setBusy(false);};
 if(!host.rewrite||!host.agents)return null;
 if(!open)return <button type="button" className="cplan-quiet" disabled={!body.trim()&&!title.trim()} onClick={()=>void start()}><UiIcon name="sparkle" size={14}/>{tr('content-planner.writeItAgain')}</button>;
 return <div className="cplan-rewrite"><div className="cplan-rewrite-bar"><UiIcon name="sparkle" size={14}/><select aria-label={tr('content-planner.whichAgent')} value={agent} disabled={busy} onChange={e=>setAgent(e.target.value)}>{agents?.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select><button type="button" disabled={busy||!agent||(!body.trim()&&!title.trim())} onClick={()=>void run()}>{busy?tr('content-planner.writing'):out?tr('content-planner.onceMore'):tr('content-planner.writeIt')}</button><span className="cplan-gap"/><IconButton icon="close" label={tr('content-planner.close')} onClick={()=>{turn.current++;setBusy(false);setOut(null);setOpen(false);}}/></div>
  <small>{tr('content-planner.onlyThisPostAndStyle',{name:account.name})}</small><Failed text={error}/>
  {out&&<><div className="cplan-proposal">{out.title&&<b dir="auto">{out.title}</b>}<p dir="auto" className="cplan-body">{out.body}</p></div>{out.note&&<small dir="auto">{out.note}</small>}<div className="cplan-rewrite-bar"><button type="button" onClick={()=>{onUse(out);setOut(null);setOpen(false);}}><UiIcon name="check" size={14}/>{tr('content-planner.useThisText')}</button><button type="button" onClick={()=>setOut(null)}><UiIcon name="close" size={14}/>{tr('content-planner.keepMine')}</button></div></>}</div>;
}

/** P9: one film, one draft for each chosen account at its next free time. Nothing is sent. */
export function SendFilmSheet({film,state,api,host,today,onAdd,onClose,onShow}:{film:{blob:Blob;name:string};state:PlannerState;api:PlannerApi;host?:PlannerHost;today:string;onAdd:()=>void;onClose:()=>void;onShow:(p:Post)=>void}){
 const {lang}=useI18n(),accounts=useMemo(()=>state.accounts.filter(a=>!a.paused),[state.accounts]);
 const [chosen,setChosen]=useState<string[]>([]),[times,setTimes]=useState<Record<string,{day:string;time:string}|null>>({}),[title,setTitle]=useState(film.name.replace(/\.[a-z0-9]+$/i,'').replace(/[-_]+/g,' ').trim()),[body,setBody]=useState(''),[agents,setAgents]=useState<{id:string;name:string}[]>([]),[agent,setAgent]=useState(''),[part,setPart]=useState(-1),[step,setStep]=useState(''),[error,setError]=useState(''),[made,setMade]=useState<Post[]|null>(null),[plain,setPlain]=useState(0),alive=useRef(true),done=useRef(new Map<string,Post>()),copy=useRef('');
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const [shape,setShape]=useState<Format>('short-video');
 useEffect(()=>{const v=document.createElement('video'),url=URL.createObjectURL(film.blob);v.preload='metadata';v.onloadedmetadata=()=>{if(alive.current&&(v.videoWidth>v.videoHeight||(Number.isFinite(v.duration)&&v.duration>180)))setShape('long-video');};v.src=url;return()=>{v.removeAttribute('src');v.load();URL.revokeObjectURL(url);};},[film]);
 useEffect(()=>{for(const a of accounts)api.do<{slots:{day:string;time:string}[]}>('free-times',{account:a.id,from:today,days:60}).then(r=>{if(alive.current)setTimes(t=>({...t,[a.id]:r.slots[0]??null}));},()=>{if(alive.current)setTimes(t=>({...t,[a.id]:null}));});if(host?.agents&&host.rewrite)host.agents().then(l=>{if(alive.current)setAgents(l);},()=>{});},[api,accounts,today,host]);
 const flip=(id:string)=>setChosen(c=>c.includes(id)?c.filter(x=>x!==id):[...c,id]);
 const go=async()=>{setError('');setPart(0);let skipped=0;try{
   if(!copy.current)copy.current=(await api.do<{path:string}>('upload-film',{id:await sendFile(api,'film',film.blob,film.name,p=>{if(alive.current)setPart(p);},()=>alive.current)})).path;
   // One draft after another: if one fails, the ones already made are kept and not made again.
   for(const id of chosen){if(done.current.has(id)||!alive.current)continue;const a=accounts.find(x=>x.id===id)!,p=state.platforms.find(x=>x.id===a.platform);let text={title,body};setStep(a.name);
    if(agent&&host?.rewrite&&(title.trim()||body.trim())){const s=a.strategy,strategy=Object.fromEntries(Object.entries({about:s.about,topics:s.topics,language:s.language,tone:s.tone,hashtags:s.hashtags,rules:s.rules,lesson:s.lesson}).filter(([,v])=>v)) as Record<string,string>;try{const r=await host.rewrite({agentId:agent,title,body,platform:p?.name??'',format:shape,limits:p?.formats[shape].limits??'',strategy},()=>alive.current);text={title:r.title||title,body:r.body};}catch{skipped++;}}
    const t=times[id];done.current.set(id,(await api.do<{post:Post}>('save-post',{account:id,...text,format:shape,files:[copy.current],source:tr('content-planner.fromTheFilmStudio'),...(t?{day:t.day,time:t.time}:{})})).post);}
   if(alive.current){setPlain(skipped);setMade([...done.current.values()]);}}catch(e){if(alive.current){setError(failText(e));setPart(-1);}}};
 const busy=part>=0&&!made;
 if(made)return <Sheet title={tr('content-planner.draftsMade',{count:made.length})} mark={<UiIcon name="check" size={18}/>} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('content-planner.close')}</button><button type="button" className="primary" onClick={()=>onShow(made[0])}><UiIcon name="calendar" size={14}/>{tr('content-planner.openThePlanner')}</button></>}><p>{tr('content-planner.nothingWasSent')}</p>{plain>0&&<p className="cplan-warn"><UiIcon name="alert" size={14}/><span>{tr('content-planner.notRewritten',{count:plain})}</span></p>}</Sheet>;
 return <Sheet title={tr('content-planner.sendToPlanner')} onClose={onClose} actions={<><Failed text={error}/>{busy&&<p role="status" className="cplan-busy">{part<1?tr('content-planner.copyingFilm',{percent:Math.round(part*100)}):tr('content-planner.writingFor',{name:step})}</p>}<button type="button" onClick={onClose}>{tr('content-planner.cancel')}</button>{accounts.length?<button type="button" className="primary" disabled={busy||!chosen.length||(!title.trim()&&!body.trim())} onClick={()=>void go()}>{tr('content-planner.makeDrafts',{count:chosen.length})}</button>:<button type="button" className="primary" onClick={onAdd}><UiIcon name="plus" size={14}/>{tr('content-planner.addAccount')}</button>}</>}>
  {!accounts.length?<p>{tr('content-planner.addAnAccountFirst')}</p>:<div className="cplan-send"><div role="group" aria-label={tr('content-planner.accounts')} className="cplan-send-accounts">{accounts.map(a=>{const t=times[a.id],on=chosen.includes(a.id);return <button key={a.id} type="button" role="checkbox" aria-checked={on} disabled={busy} onClick={()=>flip(a.id)}><Logo platform={a.platform} size={22}/><b dir="auto">{a.name}</b><bdi>{accountMore(a)}</bdi><span className="cplan-gap"/><small>{t===undefined?'…':t?`${fmt(t.day,lang,{weekday:'short',day:'numeric',month:'short'})} ${t.time}`:tr('content-planner.noUsualTimes')}</small><UiIcon name={on?'check':'plus'} size={15}/></button>;})}</div>
   <Field label={tr('content-planner.title')} wide><input value={title} dir="auto" maxLength={300} disabled={busy} onChange={e=>setTitle(e.target.value)}/></Field><Field label={tr('content-planner.text')} wide><textarea rows={3} value={body} dir="auto" disabled={busy} onChange={e=>setBody(e.target.value)}/></Field>
   {agents.length>0&&<Field label={tr('content-planner.inEachVoice')} wide><span className="cplan-with-logo"><UiIcon name="sparkle" size={15}/><select value={agent} disabled={busy} onChange={e=>setAgent(e.target.value)}><option value="">{tr('content-planner.sameTextEverywhere')}</option>{agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></span></Field>}
   <p className="fine-print">{tr('content-planner.oneDraftForEach')}</p></div>}</Sheet>;
}
