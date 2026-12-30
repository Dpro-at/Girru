// Board P9: a post an agent wrote with the Content Planner's own tools, shown in the chat. Approve is the owner's
// press here, on exactly the revision shown; nothing is ever sent from this card.
import {useEffect,useMemo,useState} from 'react';
import type {SessionClient} from './session';
import {fmt,plannerApi} from './content-planner-data';
import type {PlannerState,Post} from './content-planner-data';
import {Chip,Logo,accountMore,formatName} from './ContentPlannerParts';
import {Film,Posters} from './content-planner-media';
import {failText} from './content-planner-fail';
import {UiIcon} from './ui-icons';
import {tr,useI18n} from './i18n';

export function ChatPlannerCard({client,ids,onOpen}:{client:SessionClient;ids:readonly string[];/** Opens this post in the planner; `edit` opens it to write. */onOpen:(id:string,edit?:boolean)=>void}){
 const {lang}=useI18n(),api=useMemo(()=>plannerApi(client as never),[client]),posters=useMemo(()=>new Posters(api),[api]);
 const [state,setState]=useState<PlannerState|null>(null),[posts,setPosts]=useState<Post[]>([]),[hidden,setHidden]=useState<string[]>([]),[busy,setBusy]=useState(''),[said,setSaid]=useState<Record<string,string>>({}),shown=ids.slice(-3),key=shown.join();
 useEffect(()=>{posters.open();return()=>posters.close();},[posters]);
 useEffect(()=>{let live=true;const read=async()=>{try{const s=await api.state(),found=await Promise.all(shown.map(id=>api.do<{post:Post}>('post',{id}).then(r=>r.post,()=>null)));if(live){setState(s);setPosts(found.filter((p):p is Post=>!!p));}}catch{/* the app is off or gone: the reply's own words stay */}};void read();window.addEventListener('focus',read);return()=>{live=false;window.removeEventListener('focus',read);};},[api,key]);
 const tell=(id:string,text:string)=>setSaid(s=>({...s,[id]:text}));
 const approve=async(p:Post)=>{if(!p.day||!p.time){onOpen(p.id,true);return;}setBusy(p.id);try{const r=await api.do<{post:Post}>('approve',{id:p.id,revision:p.revision});setPosts(l=>l.map(x=>x.id===p.id?r.post:x));tell(p.id,tr('content-planner.approvedNothingSent'));}
  catch(e){tell(p.id,failText(e));const now=await api.do<{post:Post}>('post',{id:p.id}).catch(()=>null);if(now)setPosts(l=>l.map(x=>x.id===p.id?now.post:x));}setBusy('');};
 const list=posts.filter(p=>!hidden.includes(p.id));
 if(!state||!list.length)return null;
 return <div className="moment-card chat-store-card chat-planner-card" role="group" aria-label={tr('content-planner.contentPlanner')}>{list.map(p=>{const a=state.accounts.find(x=>x.id===p.account),open=p.status==='draft'||p.status==='needs_review';return <article key={p.id} className="chat-planner-post">
  {p.media.length>0&&<Film post={p} posters={posters} api={api}/>}
  <div><header><Logo platform={a?.platform??''} size={18}/><b dir="auto">{a?.name??tr('content-planner.removedAccount')}</b>{a&&<bdi>{accountMore(a)}</bdi>}<Chip status={p.status}/></header>
   <small>{p.day?`${fmt(p.day,lang,{weekday:'short',day:'numeric',month:'long'})}${p.time?` · ${p.time}`:''}`:tr('content-planner.noDay')} · {formatName(p.format)}</small>
   {p.title&&<b dir="auto">{p.title}</b>}{p.body&&<p dir="auto">{p.body}</p>}
   <footer>{open?<><button type="button" className="chat-store-btn" data-main disabled={busy===p.id} title={tr('content-planner.yourYesIsForExactlyThis')} onClick={()=>void approve(p)}><UiIcon name="check" size={13}/>{tr('content-planner.approve')}</button><button type="button" className="chat-store-btn" onClick={()=>onOpen(p.id,true)}><UiIcon name="pencil" size={13}/>{tr('content-planner.edit')}</button><button type="button" className="chat-store-btn" onClick={()=>setHidden(h=>[...h,p.id])}><UiIcon name="clock" size={13}/>{tr('content-planner.notNow')}</button></>:<button type="button" className="chat-store-btn" onClick={()=>onOpen(p.id)}><UiIcon name="calendar" size={13}/>{tr('content-planner.openThePlanner')}</button>}
    <span role="status">{said[p.id]??(open?tr('content-planner.notSentBeforeYouApprove'):'')}</span></footer></div></article>;})}
  {ids.length>shown.length&&<button type="button" className="chat-store-all" onClick={()=>onOpen(ids[0])}>{tr('content-planner.andMore',{count:ids.length-shown.length})}</button>}</div>;
}
