// Boards P9 and P15 to P17: posts the agent planned, shown in the chat. The film plays here. Approve is the owner's press
// on exactly the revision shown, one post at a time; nothing is ever sent from this card.
import {useCallback,useEffect,useMemo,useState} from 'react';
import type {SessionClient} from './session';
import {clock,fmt,plannerApi} from './content-planner-data';
import type {Browser,PlannerApi,PlannerState,Post} from './content-planner-data';
import {Logo,accountMore,formatIcon,formatName} from './ContentPlannerParts';
import {Film,Pictures,Posters} from './content-planner-media';
import {browserItems} from './content-planner-browsers';
import {installedBrowsers} from './installed-browsers';
import {ContextMenu,useMenu} from './desktop-ui';
import {failText} from './content-planner-fail';
import {PLANNER_CHANGED,accountOf,byTime,groupPosts,isPlan,nextStep,nowIn,planDays,plannerChanged,timeBefore,waits} from './chat-planner';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {tr,useI18n} from './i18n';

type Open=(id:string,edit?:boolean,signIn?:Browser)=>void;
type Shared={api:PlannerApi;posters:Posters;state:PlannerState;put:(p:Post)=>void;onOpen:Open;lang:string;browsers:readonly Browser[]};
const MOST=60;
const when=(p:{day:string|null;time:string|null},lang:string)=>p.day?`${fmt(p.day,lang,{weekday:'short',day:'numeric',month:'long'})}${p.time?` · ${p.time}`:''}`:tr('content-planner.noDay');
function Btn({icon,main,busy,tip,onClick,children}:{icon:UiIconName;main?:boolean;busy?:boolean;tip?:string;onClick:(e:React.MouseEvent)=>void;children:string}){return <button type="button" className="chat-store-btn" data-icon={icon} data-main={main||undefined} disabled={busy} title={tip} onClick={onClick}><UiIcon name={icon} size={13}/>{children}</button>;}

/** One post: its facts, its text and its one next step. `after` runs after a yes (the look-through goes on). */
function PostSide({p,s,named,after,skip,noFile}:{p:Post;s:Shared;named:boolean;after?:()=>void;skip:()=>void;noFile:boolean}){
 const {api,state,lang,put,onOpen}=s,a=accountOf(state,p),platform=state.platforms.find(x=>x.id===a?.platform)?.name??'',{menu,at,close}=useMenu(),[busy,setBusy]=useState(false),[said,setSaid]=useState(''),[was,setWas]=useState<{day:string;time:string}|null>(null);
 const step=nextStep(p,a,noFile,nowIn(p.zone));
 useEffect(()=>{setSaid('');},[p.id]);
 useEffect(()=>{setWas(null);if(p.revision<2||!waits(p))return;let live=true;void api.do<{events:{action:string;detail:string;revision:number}[]}>('history',{id:p.id}).then(r=>{if(live)setWas(timeBefore(r.events,p));},()=>{});return()=>{live=false;};},[api,p.id,p.revision,p.status]);
 const act=async(run:()=>Promise<Post>,ok:string,then?:()=>void)=>{setBusy(true);try{put(await run());setSaid(ok);then?.();}catch(e){setSaid(failText(e));const now=await api.do<{post:Post}>('post',{id:p.id}).catch(()=>null);if(now)put(now.post);}setBusy(false);};
 const approve=()=>void act(async()=>(await api.do<{post:Post}>('approve',{id:p.id,revision:p.revision})).post,tr('content-planner.approvedNothingSent'),after);
 const undo=()=>void act(async()=>(await api.do<{post:Post}>('save-post',{id:p.id,revision:p.revision,day:was!.day,time:was!.time})).post,tr('content-planner.moved'));
 const edit=<Btn icon="pencil" onClick={()=>onOpen(p.id,true)}>{tr('content-planner.edit')}</Btn>,yes=<Btn icon="check" main busy={busy} tip={tr('content-planner.yourYesIsForExactlyThis')} onClick={approve}>{named&&a?tr('content-planner.approveFor',{name:a.name}):tr('content-planner.approve')}</Btn>;
 const skipBtn=<Btn icon={after?'chevron':'clock'} onClick={skip}>{after?tr('content-planner.skip'):tr('content-planner.notNow')}</Btn>;
 const warn=(text:string)=><p className="chat-planner-warn" role="status"><UiIcon name="alert" size={14}/>{text}</p>,fact=(icon:UiIconName,text:string)=><p className="chat-planner-fact"><UiIcon name={icon} size={14}/>{text}</p>;
 return <>
  {p.body&&<p className="chat-planner-text" dir="auto">{p.body}</p>}
  {was&&step==='review'&&<p className="chat-planner-fact"><s>{when(was,lang)}</s><i data-icon="chevron"><UiIcon name="chevron" size={12}/></i><b>{when(p,lang)}</b></p>}
  {step==='signin'&&warn(tr('content-planner.isSignedOutOn',{name:a?.name??'',platform}))}
  {step==='file'&&warn(tr('content-planner.filmIsNotThere'))}
  {step==='problem'&&warn(p.problem||tr('content-planner.checkFirst'))}
  {step==='hand'&&fact('hand',tr('content-planner.yourTurnByHand'))}
  {step==='later'&&fact('hand',tr('content-planner.approvedYouPostIt'))}
  {step==='scheduled'&&fact('clock',tr('content-planner.scheduled'))}
  {step==='posted'&&fact('check',p.linkCheck?tr('content-planner.postedAndLookedAt'):tr('content-planner.published'))}
  <footer>
   {step==='review'&&<>{yes}{was?<Btn icon="undo" busy={busy} onClick={undo}>{tr('content-planner.undo')}</Btn>:edit}{(!was||after)&&skipBtn}</>}
   {step==='time'&&<><Btn icon="calendar" main onClick={()=>onOpen(p.id,true)}>{tr('content-planner.chooseADay')}</Btn>{skipBtn}</>}
   {step==='signin'&&<Btn icon="person" main onClick={e=>{/* An older planner app keeps no browser for an account: it asks on its own page. */if(!a||a.browser===undefined||!s.browsers.length)onOpen(p.id);else if(s.browsers.length===1)onOpen(p.id,false,s.browsers[0]);else at(e,browserItems(s.browsers,a.browser?.id,b=>onOpen(p.id,false,b)),{title:tr('content-planner.signInWith'),start:true});}}>{tr('content-planner.signIn')}</Btn>}
   {step==='file'&&<Btn icon="film" main onClick={()=>onOpen(p.id,true)}>{tr('content-planner.chooseFile')}</Btn>}
   {step==='problem'&&<Btn icon="eye" main onClick={()=>onOpen(p.id)}>{tr('content-planner.look')}</Btn>}
   {step==='hand'&&<Btn icon="hand" main onClick={()=>onOpen(p.id)}>{tr('content-planner.postItNow')}</Btn>}
   {(step==='later'||step==='scheduled')&&<Btn icon="calendar" onClick={()=>onOpen(p.id)}>{tr('content-planner.openThePlanner')}</Btn>}
   {step==='posted'&&p.link&&/^https?:\/\//.test(p.link)&&<Btn icon="link" main onClick={()=>window.open(p.link!,'_blank','noopener')}>{tr('content-planner.openThePost')}</Btn>}
   {after&&step!=='review'&&step!=='time'&&skipBtn}
   <span role="status">{said||(step==='review'?after?tr('content-planner.yesOpensNext'):tr('content-planner.notSentBeforeYouApprove'):'')}</span>
  </footer><ContextMenu menu={menu} onClose={close}/></>;
}
/** The film on one side, the accounts and the chosen one's own text on the other. */
function PostCard({posts,s,after,skip,head}:{posts:Post[];s:Shared;after?:()=>void;skip:(id:string)=>void;head?:boolean}){
 const [chosen,setChosen]=useState(posts[0].id),[size,setSize]=useState(''),[noFile,setNoFile]=useState(false),p=posts.find(x=>x.id===chosen)??posts[0],{api,posters,state,lang}=s,a=accountOf(state,p),seconds=posters.seconds(p),[,redraw]=useState(0);
 useEffect(()=>posters.subscribe(()=>redraw(n=>n+1)),[posters]);
 useEffect(()=>{setNoFile(false);setSize('');},[p.media[0]?.path]);
 // "this" in the next message is the post on screen: the agent reads it from the planner.
 const look=(id:string)=>{void api.do('look',{id}).catch(()=>{});};
 useEffect(()=>{if(after)look(p.id);},[p.id]);
 const pictures=p.media.length>1,video=p.media[0]?.type.startsWith('video/');
 return <article className="chat-planner-post" data-wide={pictures||undefined} onPointerDown={()=>{if(!after)look(p.id);}}>
  {pictures?<Pictures post={p} api={api}/>:p.media.length>0&&<Film key={p.media[0].path} post={p} posters={posters} api={api} play onSize={(w,h)=>setSize(`${w} × ${h}`)} onMissing={()=>setNoFile(true)}/>}
  <div>{p.title&&<b className="chat-planner-title" dir="auto">{p.title}</b>}
   <small className="chat-planner-info"><span><UiIcon name={formatIcon[p.format]} size={13}/>{formatName(p.format)}{video&&seconds!==null?` · ${clock(seconds)}`:''}</span>{size&&<span><UiIcon name="expand" size={12}/><bdi>{size}</bdi></span>}</small>
   {posts.length>1?<div className="chat-planner-accounts" role="group" aria-label={tr('content-planner.accounts')}>{posts.map(x=>{const acc=accountOf(state,x);return <button key={x.id} type="button" aria-pressed={x.id===p.id} onClick={()=>{setChosen(x.id);look(x.id);}}><Logo platform={acc?.platform??''} size={18}/><b dir="auto">{acc?.name??tr('content-planner.removedAccount')}</b>{acc&&<bdi>{accountMore(acc)}</bdi>}<span>{when(x,lang)}</span></button>;})}</div>
   :<header><Logo platform={a?.platform??''} size={18}/><b dir="auto">{a?.name??tr('content-planner.removedAccount')}</b>{a&&<bdi>{accountMore(a)}</bdi>}<span>{when(p,lang)}</span></header>}
   <PostSide p={p} s={s} named={posts.length>1&&!head} noFile={noFile} after={after} skip={()=>skip(p.id)}/></div></article>;
}
export function ChatPlannerCard({client,ids,onOpen,girruBrowser}:{/** Girru's own Browser is added. */girruBrowser?:boolean;client:SessionClient;ids:readonly string[];/** Opens this post in the planner; `edit` opens it to write. */onOpen:Open}){
 const {lang}=useI18n(),api=useMemo(()=>plannerApi(client as never),[client]),posters=useMemo(()=>new Posters(api),[api]);
 const [state,setState]=useState<PlannerState|null>(null),[posts,setPosts]=useState<Post[]>([]),[hidden,setHidden]=useState<string[]>([]),[at,setAt]=useState<string|null>(null),[browsers,setBrowsers]=useState<Browser[]>([]),shown=ids.slice(-MOST),key=shown.join();
 useEffect(()=>{posters.open();return()=>posters.close();},[posters]);
 useEffect(()=>{let live=true,wait:ReturnType<typeof setTimeout>|undefined;
  const read=async()=>{try{const s=await api.state(),found=await Promise.all(shown.map(id=>api.do<{post:Post}>('post',{id}).then(r=>r.post,()=>null)));if(live){setState(s);setPosts(found.filter((p):p is Post=>!!p));}}catch{/* the app is off or gone: the reply's own words stay */}};
  const soon=()=>{clearTimeout(wait);wait=setTimeout(()=>void read(),300);};void read();window.addEventListener('focus',soon);window.addEventListener(PLANNER_CHANGED,soon);
  return()=>{live=false;clearTimeout(wait);window.removeEventListener('focus',soon);window.removeEventListener(PLANNER_CHANGED,soon);};},[api,key]);
 const signedOut=!!state?.accounts.some(a=>a.signedOut);
 useEffect(()=>{if(!signedOut)return;let live=true;void installedBrowsers(!!girruBrowser).then(l=>{if(live)setBrowsers(l);});return()=>{live=false;};},[signedOut,girruBrowser]);
 const put=useCallback((p:Post)=>setPosts(l=>l.map(x=>x.id===p.id?p:x)),[]);
 const list=posts.filter(p=>!hidden.includes(p.id));
 if(!state||!list.length)return null;
 const s:Shared={api,posters,state,put,onOpen,lang,browsers},frame='moment-card chat-store-card chat-planner-card';
 const hide=(id:string)=>setHidden(h=>[...h,id]);
 if(!isPlan(posts))return <div className={frame} role="group" aria-label={tr('content-planner.contentPlanner')}>{groupPosts(list).map(g=><PostCard key={g.key} posts={g.posts} s={s} skip={hide}/>)}</div>;
 const all=[...posts].sort(byTime),waiting=all.filter(waits),i=at?all.findIndex(p=>p.id===at):-1,open=all[i];
 if(open){const go=(n:number)=>setAt(all[i+n]?.id??null),nextWaiting=()=>setAt((all.slice(i+1).find(waits)??all.slice(0,i).find(waits))?.id??null);
  return <div className={frame} role="group" aria-label={tr('content-planner.contentPlanner')} onKeyDown={e=>{if(e.key==='Escape')setAt(null);}}>
   <div className="chat-planner-bar"><b>{tr('content-planner.postOf',{n:i+1,all:all.length})}</b><button type="button" className="icon-button" disabled={i===0} title={tr('content-planner.back')} aria-label={tr('content-planner.back')} onClick={()=>go(-1)}><UiIcon name="chevron-left" size={15}/></button><button type="button" className="icon-button" disabled={i===all.length-1} title={tr('content-planner.next')} aria-label={tr('content-planner.next')} onClick={()=>go(1)}><UiIcon name="chevron" size={15}/></button><button type="button" className="icon-button" title={tr('content-planner.close')} aria-label={tr('content-planner.close')} onClick={()=>setAt(null)}><UiIcon name="close" size={14}/></button></div>
   <PostCard key={open.id} posts={[open]} s={s} head after={nextWaiting} skip={()=>go(1)}/></div>;}
 const plan=planDays(all);
 return <div className={frame} role="group" aria-label={tr('content-planner.contentPlanner')}>
  <div className="chat-planner-week">{plan.days.map(d=><div key={d.day??'none'}><b>{d.day?fmt(d.day,lang,{weekday:'short',day:'numeric'}):tr('content-planner.noDay')}</b>{d.posts.map(g=>{const p=g[0];return <button key={p.id} type="button" title={p.title||p.body.slice(0,80)} onClick={()=>setAt((g.find(waits)??p).id)}>{p.media.length?<Film post={p} posters={posters} api={api}/>:<span className="cplan-film chat-planner-words" dir="auto">{(p.title||p.body).slice(0,60)}</span>}<small>{g.map(x=><Logo key={x.id} platform={accountOf(state,x)?.platform??''} size={15}/>)}{p.time??''}{!g.some(waits)&&<UiIcon name="check" size={12}/>}</small></button>;})}</div>)}</div>
  <footer className="chat-planner-foot">{waiting.length>0&&<Btn icon="play" main onClick={()=>setAt(waiting[0].id)}>{tr('content-planner.lookThroughThem')}</Btn>}<Btn icon="calendar" onClick={()=>onOpen(all[0].id)}>{tr('content-planner.openThePlanner')}</Btn>
   <span>{[plan.more>0?tr('content-planner.andMore',{count:plan.more}):'',waiting.length?tr('content-planner.waiting',{count:waiting.length}):''].filter(Boolean).join(' · ')}</span></footer></div>;
}
/** A reply's or a news message's posts; its arrival also refreshes the older cards. */
export function useTellPlannerCards(){useEffect(()=>{plannerChanged();},[]);}
