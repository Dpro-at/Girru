import {useState} from 'react';
import {IconButton,Sheet} from './desktop-ui';
import type {MenuItem} from './desktop-ui';
import {UiIcon} from './ui-icons';
import {FORMATS,fmt,handleOf,zoneName,zones} from './content-planner-data';
import type {Account,AccountType,Format,NeedItem,Note,Platform,PlannerApi,PlannerState,Post,Strategy,View,Works} from './content-planner-data';
import {AutoField,Choice,Field,Logo,WorksMark,accountLine,accountMore,formatIcon,formatName,typeIcon,typeName,worksIcon,worksName} from './ContentPlannerParts';
import {Film} from './content-planner-media';
import type {Posters} from './content-planner-media';
import {failText} from './ContentPlannerPost';
import {tr,useI18n} from './i18n';
import type {MouseEvent} from 'react';

type Menu=(e:MouseEvent,items:MenuItem[])=>void;
const WORKS:readonly Works[]=['yes','no','unknown'];
const works=()=>WORKS.map(id=>({id,name:worksName(id),icon:worksIcon[id]}));

/** P5: an account knows its own style. Everything saves by itself. */
export function AccountPage({account,platform,onSave,onRemove,menu}:{account:Account;platform?:Platform;onSave:(change:Record<string,unknown>)=>void;onRemove:()=>void;menu:Menu}){
 const s=account.strategy,put=(k:keyof Strategy)=>(value:string)=>onSave({strategy:{[k]:value}});
 const open=account.url||platform?.url;
 return <div className="cplan-page"><header className="cplan-head"><Logo platform={account.platform} size={44}/><div><h2 dir="auto">{account.name}</h2><p>{platform?.name} · {typeName(account.type)} · <bdi>{accountLine(account)}</bdi></p></div>
   {account.checkedAt?<span className="cplan-chip" data-status="published"><UiIcon name="check" size={12}/>{tr('content-planner.checkedByYou')}</span>:<button type="button" title={tr('content-planner.thisIsMyAccountTip')} onClick={()=>onSave({checked:true})}><UiIcon name="check" size={14}/>{tr('content-planner.thisIsMyAccount')}</button>}
   {open&&<IconButton icon="open" label={tr('content-planner.openAccount')} onClick={()=>window.open(open,'_blank','noopener')}/>}
   <IconButton icon="more" label={tr('content-planner.more')} onClick={e=>menu(e,[{label:tr('content-planner.removeFromPlanner'),icon:'trash',run:onRemove}])}/></header>
  <AutoField wide lines={3} label={tr('content-planner.whatItIsAbout')} value={s.about??''} onSave={put('about')}/><p className="fine-print">{tr('content-planner.onlyForThisAccount')}</p>
  <AutoField wide label={tr('content-planner.topics')} value={s.topics??''} onSave={put('topics')}/>
  <div className="cplan-row"><AutoField label={tr('content-planner.language')} value={s.language??''} onSave={put('language')}/><AutoField label={tr('content-planner.tone')} value={s.tone??''} onSave={put('tone')}/><AutoField label={tr('content-planner.postsADay')} value={s.daily??''} onSave={put('daily')}/></div>
  <div className="cplan-row"><AutoField label={tr('content-planner.usualTimes')} placeholder="09:00, 13:00, 18:00" value={s.times??''} onSave={put('times')}/><AutoField label={tr('content-planner.hashtags')} value={s.hashtags??''} onSave={put('hashtags')}/></div>
  <AutoField wide lines={3} label={tr('content-planner.rules')} value={s.rules??''} onSave={put('rules')}/>
  <AutoField wide lines={2} label={tr('content-planner.lastLesson')} value={s.lesson??''} onSave={put('lesson')}/>
  <div className="cplan-row"><AutoField label={tr('content-planner.name')} value={account.name} onSave={name=>name.trim()&&onSave({name})}/><AutoField label={tr('content-planner.handleOrId')} value={account.handle} onSave={handle=>onSave({handle})}/><AutoField label={tr('content-planner.link')} value={account.url} onSave={url=>onSave({url})}/></div>
 </div>;
}

/** P6: add an account in two steps; no password, no key. */
export function AddAccountSheet({state,api,onClose,onDone}:{state:PlannerState;api:PlannerApi;onClose:()=>void;onDone:(a:Account)=>void}){
 const [platform,setPlatform]=useState(''),[type,setType]=useState<AccountType>('profile'),[where,setWhere]=useState(''),[name,setName]=useState(''),[other,setOther]=useState(false),[site,setSite]=useState({name:'',url:''}),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const p=state.platforms.find(x=>x.id===platform);
 const types:AccountType[]=platform==='youtube'?['channel']:platform==='x'||platform==='instagram'||platform==='tiktok'?['profile']:platform==='facebook'||platform==='linkedin'?['profile','page','group']:['profile','page','group','channel'];
 const pick=(id:string)=>{setPlatform(id);setType(id==='youtube'?'channel':'profile');setError('');};
 const run=async(fn:()=>Promise<void>)=>{setBusy(true);setError('');try{await fn();}catch(e){setError(failText(e));}setBusy(false);};
 const save=()=>run(async()=>{const h=handleOf(where);onDone((await api.do<{account:Account}>('save-account',{platform,type,name:name.trim()||h.handle.replace(/^@/,''),...h})).account);});
 const addSite=()=>run(async()=>{const r=await api.do<{platform:Platform}>('save-platform',{name:site.name.trim(),url:/^https?:/.test(site.url)?site.url:'https://'+site.url});state.platforms.push(r.platform);setOther(false);pick(r.platform.id);});
 return <Sheet title={other?tr('content-planner.addAPlatform'):!p?tr('content-planner.whereIsIt'):tr('content-planner.whichOneOn',{platform:p.name})} onClose={onClose} actions={<>{error&&<p role="alert" className="cplan-error">{error}</p>}{(p||other)&&<button type="button" onClick={()=>{setOther(false);setPlatform('');}}><UiIcon name="arrow-left" size={14}/>{tr('content-planner.back')}</button>}<button type="button" onClick={onClose}>{tr('content-planner.cancel')}</button>{other?<button type="button" className="primary" disabled={busy||!site.name.trim()||!site.url.trim()} onClick={()=>void addSite()}>{tr('content-planner.add')}</button>:p&&<button type="button" className="primary" disabled={busy||!where.trim()} onClick={()=>void save()}>{tr('content-planner.addAccount')}</button>}</>}>
  {other?<><Field label={tr('content-planner.name')} wide><input value={site.name} onChange={e=>setSite(s=>({...s,name:e.target.value}))}/></Field><Field label={tr('content-planner.webAddress')} wide><input dir="ltr" placeholder="https://" value={site.url} onChange={e=>setSite(s=>({...s,url:e.target.value}))}/></Field><p className="fine-print">{tr('content-planner.newPlatformStartsUnknown')}</p></>
  :!p?<div className="cplan-tiles">{state.platforms.map(x=><button key={x.id} type="button" onClick={()=>pick(x.id)}><Logo platform={x.id} size={30}/>{x.name}</button>)}<button type="button" onClick={()=>setOther(true)}><span className="cplan-logo" data-plain style={{inlineSize:30,blockSize:30}}><UiIcon name="plus" size={18}/></span>{tr('content-planner.anotherPlatform')}</button></div>
  :<>{types.length>1&&<Choice label={tr('content-planner.kind')} value={type} options={types.map(id=>({id,name:typeName(id),icon:typeIcon[id]}))} onChange={setType}/>}
   <Field label={tr('content-planner.linkNameOrId')} wide><input dir="ltr" value={where} onChange={e=>setWhere(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&where.trim())void save();}}/></Field><Field label={tr('content-planner.name')} wide><input value={name} dir="auto" placeholder={handleOf(where).handle.replace(/^@/,'')} onChange={e=>setName(e.target.value)}/></Field><p className="fine-print">{tr('content-planner.youSignInYourself')}</p></>}
 </Sheet>;
}

/** P7: what each platform can do. Unknown stays unknown. */
export function PlatformsPage({state,onSave,onAdd}:{state:PlannerState;onSave:(id:string,change:Record<string,unknown>)=>Promise<string>;onAdd:()=>void}){
 const {lang}=useI18n(),[id,setId]=useState(state.platforms[0]?.id??''),[edit,setEdit]=useState<Format|'rule'|null>(null),p=state.platforms.find(x=>x.id===id)??state.platforms[0];
 if(!p)return null;
 return <div className="cplan-platforms"><nav aria-label={tr('content-planner.platforms')}>{state.platforms.map(x=><button key={x.id} type="button" className="nav-item" aria-current={x.id===p.id?'page':undefined} onClick={()=>setId(x.id)}><Logo platform={x.id} size={22}/><span>{x.name}</span></button>)}<button type="button" className="nav-item" onClick={onAdd}><UiIcon name="plus" size={16}/><span>{tr('content-planner.addAPlatform')}</span></button></nav>
  <div className="cplan-page"><header className="cplan-head"><Logo platform={p.id} size={36}/><div><h2>{p.name}</h2><p dir="ltr">{p.url.replace(/^https?:\/\/(www\.)?/,'').replace(/\/$/,'')}</p></div></header>
   <div className="cplan-facts"><section><h3>{tr('content-planner.mayAProgramPost')}</h3><WorksMark value={p.allowsProgram}/><p dir="auto">{p.ruleNote}</p>{p.ruleSource&&<a href={p.ruleSource} target="_blank" rel="noreferrer"><UiIcon name="link" size={13}/>{tr('content-planner.source')}</a>}<button type="button" onClick={()=>setEdit('rule')}><UiIcon name="pencil" size={13}/>{tr('content-planner.change')}</button></section>
    <section><AutoField wide lines={4} label={tr('content-planner.stepsThatWorked')} placeholder={tr('content-planner.noStepsYet')} value={p.steps} onSave={steps=>void onSave(p.id,{steps})}/></section></div>
   <div className="cplan-table"><table><thead><tr><th scope="col">{tr('content-planner.format')}</th><th scope="col">{tr('content-planner.worksHere')}</th><th scope="col">{tr('content-planner.canSchedule')}</th><th scope="col">{tr('content-planner.limits')}</th><th scope="col">{tr('content-planner.lastChecked')}</th><th><span className="sr-only">{tr('content-planner.change')}</span></th></tr></thead><tbody>{FORMATS.map(f=>{const i=p.formats[f];return <tr key={f} onDoubleClick={()=>setEdit(f)}><th scope="row"><UiIcon name={formatIcon[f]} size={14}/>{formatName(f)}</th><td><WorksMark value={i.works}/></td><td><WorksMark value={i.schedule}/></td><td dir="auto">{i.limits||'—'}</td><td>{i.checked?i.source?<a href={i.source} target="_blank" rel="noreferrer" title={i.source}>{fmt(i.checked,lang,{day:'numeric',month:'short',year:'numeric'})}</a>:fmt(i.checked,lang,{day:'numeric',month:'short',year:'numeric'}):'—'}</td><td><IconButton icon="pencil" label={tr('content-planner.changeFormat',{format:formatName(f)})} onClick={()=>setEdit(f)}/></td></tr>;})}</tbody></table></div>
   <p className="fine-print">{tr('content-planner.everyValueKeepsItsSource')}</p></div>
  {edit&&<FactSheet key={p.id+edit} platform={p} part={edit} onClose={()=>setEdit(null)} onSave={async change=>{const e=await onSave(p.id,change);if(!e)setEdit(null);return e;}}/>}
 </div>;
}
function FactSheet({platform:p,part,onClose,onSave}:{platform:Platform;part:Format|'rule';onClose:()=>void;onSave:(change:Record<string,unknown>)=>Promise<string>}){
 const i=part==='rule'?null:p.formats[part],[a,setA]=useState<Works>(i?i.works:p.allowsProgram),[b,setB]=useState<Works>(i?.schedule??'unknown'),[note,setNote]=useState(i?i.limits:p.ruleNote),[source,setSource]=useState(i?i.source:p.ruleSource),[error,setError]=useState('');
 const save=async()=>setError(await onSave(part==='rule'?{allowsProgram:a,ruleNote:note,ruleSource:source}:{formats:{[part]:{works:a,schedule:b,limits:note,source}}}));
 return <Sheet title={part==='rule'?tr('content-planner.mayAProgramPost'):`${p.name} · ${formatName(part)}`} mark={<Logo platform={p.id} size={22}/>} onClose={onClose} actions={<>{error&&<p role="alert" className="cplan-error">{error}</p>}<button type="button" onClick={onClose}>{tr('content-planner.cancel')}</button><button type="button" className="primary" onClick={()=>void save()}>{tr('content-planner.save')}</button></>}>
  <Field label={part==='rule'?tr('content-planner.answer'):tr('content-planner.worksHere')} wide><Choice label={tr('content-planner.answer')} value={a} options={works()} onChange={setA}/></Field>
  {i&&<Field label={tr('content-planner.canSchedule')} wide><Choice label={tr('content-planner.canSchedule')} value={b} options={works()} onChange={setB}/></Field>}
  <Field label={i?tr('content-planner.limits'):tr('content-planner.theRuleInOneSentence')} wide><input dir="auto" value={note} onChange={e=>setNote(e.target.value)}/></Field><Field label={tr('content-planner.pageOfThePlatform')} wide><input dir="ltr" placeholder="https://" value={source} onChange={e=>setSource(e.target.value)}/></Field><p className="fine-print">{tr('content-planner.aYesNeedsASource')}</p></Sheet>;
}

/** P10: what waits for the owner, one clear action each. */
export function NeedsPage({items,later,state,api,posters,onOpen,onAct}:{items:NeedItem[]|null;later:number;state:PlannerState;api:PlannerApi;posters:Posters;onOpen:(p:Post)=>void;onAct:(p:Post,why:NeedItem['why'])=>void}){
 const {lang}=useI18n();
 if(!items)return <div className="cplan-page"><p role="status">{tr('content-planner.oneMoment')}</p></div>;
 const say={problem:tr('content-planner.lookAtItFirst'),check:tr('content-planner.itsTimeHasPassed'),hand:tr('content-planner.youPostIt'),review:tr('content-planner.waitsForYourYes')},act={problem:tr('content-planner.lookNow'),check:tr('content-planner.addTheLink'),hand:tr('content-planner.postItNow'),review:tr('content-planner.look')};
 return <div className="cplan-page"><h2>{tr('content-planner.needsYou')}</h2>{items.length?<ul className="cplan-needs">{items.map(({why,post})=>{const a=state.accounts.find(x=>x.id===post.account);return <li key={post.id}><button type="button" className="cplan-need-open" onClick={()=>onOpen(post)}>{post.media.length?<Film post={post} posters={posters} api={api}/>:<span className="cplan-film" data-empty><UiIcon name={formatIcon[post.format]} size={18}/></span>}<Logo platform={a?.platform??''} size={20}/><span><b dir="auto">{post.title||post.body.slice(0,60)||tr('content-planner.untitled')}</b><small><bdi>{a?.name}</bdi>{post.day&&<> · {fmt(post.day,lang,{weekday:'short',day:'numeric',month:'short'})} {post.time}</>} · {post.problem&&why==='problem'?<bdi>{post.problem}</bdi>:say[why]}</small></span></button><button type="button" onClick={()=>onAct(post,why)}><UiIcon name={why==='hand'?'open':why==='check'?'link':'eye'} size={14}/>{act[why]}</button></li>;})}</ul>:<div className="cplan-empty"><UiIcon name="check" size={24}/><p>{tr('content-planner.nothingWaits')}</p></div>}{later>0&&<p className="fine-print">{tr('content-planner.moreLater',{count:later})}</p>}</div>;
}

export function NotesPage({state,onEdit,onRemove,onPost,menu}:{state:PlannerState;onEdit:(n:Partial<Note>)=>void;onRemove:(n:Note)=>void;onPost:(n:Note)=>void;menu:Menu}){
 return <div className="cplan-page"><header className="cplan-head"><div><h2>{tr('content-planner.ideasAndNotes')}</h2></div><button type="button" className="primary" onClick={()=>onEdit({})}><UiIcon name="plus" size={14}/>{tr('content-planner.newNote')}</button></header>
  {state.notes.length?<ul className="cplan-notes">{state.notes.map(n=>{const a=state.accounts.find(x=>x.id===n.account),items:MenuItem[]=[{label:tr('content-planner.edit'),icon:'pencil',run:()=>onEdit(n)},{label:tr('content-planner.makeAPost'),icon:'plus',run:()=>onPost(n)},'sep',{label:tr('content-planner.remove'),icon:'trash',run:()=>onRemove(n)}];return <li key={n.id} onContextMenu={e=>menu(e,items)}>{a?<Logo platform={a.platform} size={20}/>:<UiIcon name="bulb" size={18}/>}<div><p dir="auto">{n.body}</p><small><bdi>{a?.name??tr('content-planner.allAccounts')}</bdi>{n.source&&<> · {/^https?:/.test(n.source)?<a href={n.source} target="_blank" rel="noreferrer">{tr('content-planner.source')}</a>:<bdi>{n.source}</bdi>}</>}</small></div><IconButton icon="more" label={tr('content-planner.more')} onClick={e=>menu(e,items)}/></li>;})}</ul>:<div className="cplan-empty"><UiIcon name="bulb" size={24}/><p>{tr('content-planner.keepIdeasHere')}</p></div>}</div>;
}
export function NoteSheet({note,state,api,onClose,onDone}:{note:Partial<Note>;state:PlannerState;api:PlannerApi;onClose:()=>void;onDone:()=>void}){
 const [body,setBody]=useState(note.body??''),[account,setAccount]=useState(note.account??''),[source,setSource]=useState(note.source??''),[error,setError]=useState('');
 const save=async()=>{try{await api.do('save-note',{...(note.id?{id:note.id}:{}),body,source,...(account?{account}:{})});onDone();}catch(e){setError(failText(e));}};
 return <Sheet title={note.id?tr('content-planner.edit'):tr('content-planner.newIdeaOrNote')} onClose={onClose} actions={<>{error&&<p role="alert" className="cplan-error">{error}</p>}<button type="button" onClick={onClose}>{tr('content-planner.cancel')}</button><button type="button" className="primary" disabled={!body.trim()} onClick={()=>void save()}>{tr('content-planner.save')}</button></>}><Field label={tr('content-planner.whatIsIt')} wide><textarea rows={4} dir="auto" value={body} onChange={e=>setBody(e.target.value)}/></Field><Field label={tr('content-planner.for')} wide><select value={account} onChange={e=>setAccount(e.target.value)}><option value="">{tr('content-planner.allAccounts')}</option>{state.accounts.map(a=><option key={a.id} value={a.id}>{a.name}{accountMore(a)&&` · ${accountMore(a)}`}</option>)}</select></Field><Field label={tr('content-planner.sourceIfAny')} wide><input dir="auto" value={source} onChange={e=>setSource(e.target.value)}/></Field></Sheet>;
}

/** P11: planner settings. Asking before every post has no switch. */
export function PlannerSettings({state,onSave,onImport,busy}:{state:PlannerState;onSave:(s:{zone?:string;view?:View})=>void;onImport:()=>void;busy:boolean}){
 const s=state.settings,all=zones(),list=all.includes(s.zone)?all:[s.zone,...all];
 return <div className="cplan-page cplan-settings"><h2>{tr('content-planner.plannerSettings')}</h2>
  <section><UiIcon name="calendar" size={18}/><div><b>{tr('content-planner.openWith')}</b></div><Choice label={tr('content-planner.openWith')} value={s.view} options={viewOptions()} onChange={view=>onSave({view})}/></section>
  <section><UiIcon name="globe" size={18}/><div><b>{tr('content-planner.zoneForNewPosts')}</b><small>{tr('content-planner.everyPostKeepsItsOwn')}</small></div><select aria-label={tr('content-planner.zoneForNewPosts')} value={s.zone} onChange={e=>onSave({zone:e.target.value})}>{list.map(z=><option key={z} value={z}>{zoneName(z)}</option>)}</select></section>
  <section><UiIcon name="shield" size={18}/><div><b>{tr('content-planner.askBeforeEveryPost')}</b><small>{tr('content-planner.cannotBeSwitchedOff')}</small></div><span className="cplan-chip">{tr('content-planner.always')}</span></section>
  {state.importReady&&<section><UiIcon name="download" size={18}/><div><b>{tr('content-planner.bringInPostStudio')}</b><small>{tr('content-planner.postStudioStays')}</small></div><button type="button" disabled={busy} onClick={onImport}>{busy?tr('content-planner.oneMoment'):tr('content-planner.copyItIn')}</button></section>}</div>;
}
export const viewOptions=()=>[{id:'day' as View,name:tr('content-planner.day'),icon:'list' as const},{id:'week' as View,name:tr('content-planner.week'),icon:'board' as const},{id:'month' as View,name:tr('content-planner.month'),icon:'calendar' as const}];
