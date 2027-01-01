import {useCallback,useEffect,useState} from 'react';
import type {MouseEvent as ReactMouseEvent} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {IconButton,Sheet} from './desktop-ui';
import {StoreIcon} from './StoreView';
import type {MenuItem} from './desktop-ui';
import {storeSetupPath,storeSetupAddPath,storeSetupRemovePath,storeSetupJobPath} from './apps-contract.js';
import type {StoreData,StoreItem,SetupPage as SetupState,SetupJob,SetupChange,SetupPartView} from './apps-contract.js';
import { initial } from './memory-desktop';
import { tr, trn, dateLocale, joinNames } from './i18n';

/**
 * Setups (SETUPS-01, boards SU1–SU5): ready companies from the Store. The place is a grid of
 * Setup covers (SU1); a Setup's page says in plain words what it brings and has one main button
 * (SU2); Add asks for the company name and shows everything it adds, apps' asks included (SU3);
 * adding is a short list of steps and ends with what still needs the owner (SU4); an added Setup
 * lists every part with its state, opens each where it lives and can be removed (SU5).
 */
/** useMedia is a hook (it reads a picture by checksum); each picture component calls it once per render. */
export type SetupsProps={client:SessionClient;data:StoreData;useMedia:(sha:string|undefined)=>string|null};
// Keys and getters: the words are read when shown, in the chosen language.
const DAY:Record<string,string>={sun:'store.daySunday',mon:'store.dayMonday',tue:'store.dayTuesday',wed:'store.dayWednesday',thu:'store.dayThursday',fri:'store.dayFriday',sat:'store.daySaturday'};
export const whenWords=(w:{repeat:'daily'|'weekly';day?:string;time:string})=>w.repeat==='daily'?tr('store.everyDayAt',{time:w.time}):DAY[w.day??'']?tr('store.everyDayNameAt',{day:tr(DAY[w.day??'']),time:w.time}):tr('store.everyWeekAt',{time:w.time});
const STEPS:[SetupJob['step'],string][]=[['apps','store.stepAddingTheApps'],['team','store.stepAddingYourTeam'],['skills','store.stepGivingThemSkills'],['about','store.stepWritingAboutCompany'],['work','store.stepPlanningRegularWork']];
const PART_CHIP:Record<SetupPartView['state'],[string,string|undefined]>={get 'as-added'():[string,string|undefined]{return [tr('store.chipAsAdded'),undefined];},get changed():[string,string|undefined]{return [tr('store.chipChangedByYou'),'warm'];},get gone():[string,string|undefined]{return [tr('store.chipRemovedByYou'),undefined];},get had():[string,string|undefined]{return [tr('store.chipYouHadItAlready'),undefined];}};
const ICON:Record<string,UiIconName>={send:'send',headset:'headset',heart:'heart',briefcase:'briefcase'};

const coverSha=(x:StoreItem)=>x.images.find(i=>i.role==='cover')?.sha256;
const bannerSha=(x:StoreItem)=>x.images.find(i=>i.role==='screenshot')?.sha256??coverSha(x);
const nameOf=(data:StoreData,kind:string,id:string)=>data.items.find(x=>x.kind===kind&&x.id.slice(x.id.indexOf(':')+1)===id);

function Tile({item,size=44}:{item:StoreItem;size?:number}){
 return <span className="st-setup-tile" data-cat={item.category} style={{inlineSize:size,blockSize:size,borderRadius:Math.round(size*.26)}} aria-hidden="true"><UiIcon name={ICON[item.icon??'']??'briefcase'} size={Math.round(size*.5)}/></span>;
}
function Face({sha,name,useMedia,size=34}:{sha:string|null;name:string;useMedia:SetupsProps['useMedia'];size?:number}){
 const url=useMedia(sha??undefined);
 return <span className="st-face" style={{inlineSize:size,blockSize:size}} aria-hidden="true">{url?<img src={url} alt=""/>:initial(name)}</span>;
}
function Banner({sha,alt,useMedia,tall=false}:{sha:string|undefined;alt:string;useMedia:SetupsProps['useMedia'];tall?:boolean}){
 const url=useMedia(sha);
 return <span className="st-setup-banner" data-tall={tall||undefined}>{url?<img src={url} alt={alt}/>:null}</span>;
}

/** SU1: one quiet line, then a cover card per Setup. */
export function SetupsPlace({data,useMedia,onOpen,onMenu}:{data:StoreData;useMedia:SetupsProps['useMedia'];onOpen:(x:StoreItem)=>void;onMenu:(x:StoreItem)=>(e:ReactMouseEvent)=>void}){
 const setups=data.items.filter(x=>x.kind==='setup');
 if(!setups.length)return <div className="st-calm st-setups"><UiIcon name="briefcase" size={22}/><strong>{tr('store.noSetupsInTheStore')}</strong><p>{tr('store.aSetupIsAReady')}</p></div>;
 return <div className="st-setups-place">
  <p className="st-setups-explain"><UiIcon name="briefcase" size={16}/>{tr('store.aSetupGivesYouA')}</p>
  <div className="st-cards" data-cover>{setups.map(x=><button key={x.id} type="button" className="st-card st-cover-card" onClick={()=>onOpen(x)} onContextMenu={onMenu(x)} title={x.name}>
   <span className="st-cover"><Banner sha={coverSha(x)} alt={x.images[0]?.alt??''} useMedia={useMedia} tall/></span>
   <span className="st-card-text"><strong>{x.name}</strong><small>{x.summary}</small><span className="st-chips"><span className="st-chip" data-tone="girru">{tr('store.madeByGirru')}</span>{x.state==='installed'?<span className="st-chip" data-tone="ok"><UiIcon name="check" size={11}/>{tr('store.added')}</span>:<span className="st-chip">{tr('store.free')}</span>}</span></span>
  </button>)}</div>
 </div>;
}

/** A Setup's page: what it brings (SU2), adding it (SU3/SU4), and once added its parts (SU5). */
export function SetupPage({client,data,useMedia,item,onChanged,onOpenAgent,onOpenCard,onOpenAgents,onMenu,say}:SetupsProps&{item:StoreItem;onChanged:()=>void;onOpenAgent:(id:string)=>void;onOpenCard:(boardId:string,cardId:string)=>void;onOpenAgents:()=>void;onMenu:(e:ReactMouseEvent,items:MenuItem[])=>void;say:(text:string)=>void}){
 const id=item.id.slice(item.id.indexOf(':')+1),setup=item.setup!;
 const [state,setState]=useState<SetupState|null>(null),[n,setN]=useState(0);
 const [sheet,setSheet]=useState(false),[company,setCompany]=useState(''),[offer,setOffer]=useState(''),[start,setStart]=useState(true),[busy,setBusy]=useState(false),[problem,setProblem]=useState('');
 const [job,setJob]=useState<{step:SetupJob['step'];done?:{ok:boolean;message:string;restart:'auto'|'manual'|null}}|null>(null),[removing,setRemoving]=useState(false);
 const reload=useCallback(()=>setN(x=>x+1),[]);
 useEffect(()=>{let stopped=false;void client.request({method:'GET',path:storeSetupPath(id)} as never).then(r=>{if(!stopped&&r.status===200)setState(r.body as SetupState);}).catch(()=>undefined);return()=>{stopped=true;};},[client,id,n]);
 const follow=useCallback(async(jobId:string)=>{
  setJob({step:'apps'});
  for(let i=0;i<900;i++){
   await new Promise(r=>setTimeout(r,500));
   let j:SetupJob|{code:string};try{j=(await client.request({method:'GET',path:storeSetupJobPath(jobId)} as never)).body as SetupJob;}catch{continue;}
   if('code' in j){setJob(null);reload();return;}
   if(j.done){setJob({step:j.step,done:{ok:!!j.ok,message:j.message??'',restart:j.restart??null}});reload();onChanged();if(j.ok)window.dispatchEvent(new Event('girru:apps-changed'));return;}
   setJob({step:j.step});
  }
 },[client,reload,onChanged]);
 // A page opened while its Setup is still being added follows that add.
 useEffect(()=>{if(state?.state==='adding'&&state.job&&!job)void follow(state.job);},[state?.job]);
 async function add(){
  setBusy(true);setProblem('');
  try{const r=(await client.request({method:'POST',path:storeSetupAddPath(id),body:{hash:item.hash,company:company.trim(),offer:offer.trim(),startWork:start}} as never)).body as SetupChange;
   if('ok' in r&&r.job){setSheet(false);void follow(r.job);}
   else{setProblem(('message' in r&&r.message)||tr('store.itCouldNotBeAdded'));if('code' in r&&r.code==='changed')onChanged();}
  }catch{setProblem(tr('store.itCouldNotBeAdded2'));}finally{setBusy(false);}
 }
 async function remove(){
  setBusy(true);
  try{const r=(await client.request({method:'POST',path:storeSetupRemovePath(id),body:{confirm:true}} as never)).body as SetupChange;
   setRemoving(false);reload();onChanged();
   if('ok' in r){const kept=r.kept.map(k=>state?.parts.find(p=>p.key===k)?.name??k);say(`${item.name} removed. A backup was made first.${kept.length?` Kept because you changed it: ${kept.join(', ')}.`:''}`);}
   else say(r.message||tr('store.itCouldNotBeRemoved'));
  }catch{say(tr('store.itCouldNotBeRemovedTryAgain'));}finally{setBusy(false);}
 }
 const added=state?.state==='added';
 const apps=setup.apps.map(a=>({id:a,item:nameOf(data,'app',a)}));
 const newApps=apps.filter(a=>!a.item||a.item.state==='available');
 const skills=[...new Set(setup.team.flatMap(m=>m.skills))].map(s=>nameOf(data,'skill',s)?.name??s);
 const partRow=(p:SetupPartView)=>{
  const member=setup.team.find(m=>m.id===p.key);
  const app=p.kind==='app'?nameOf(data,'app',p.key):undefined;
  const lead=p.kind==='agent'?<Face sha={member?.portrait??null} name={p.name} useMedia={useMedia}/>:app?<StoreIcon item={app} size={28}/>:<span className="st-part-icon"><UiIcon name={p.kind==='task'?'clock':p.kind==='note'?'note':'puzzle'} size={15}/></span>;
  const open=p.state==='gone'||p.state==='had'?undefined:p.kind==='agent'?()=>onOpenAgent(p.ref):p.kind==='task'&&p.board?()=>onOpenCard(p.board!,p.ref):undefined;
  const chip=p.kind==='task'&&p.state==='as-added'?(p.on?[tr('store.chipOn'),'ok']:[tr('store.chipPaused'),undefined]):PART_CHIP[p.state];
  return <li key={p.kind+p.key}><button type="button" className="st-part" disabled={!open} onClick={open}>{lead}<span><strong>{p.name}</strong><small>{p.sub||(p.kind==='agent'?tr('store.addedByThisSetup'):'')}</small></span><span className="st-chip" data-tone={chip[1]}>{chip[0]}</span></button></li>;
 };
 const more=(e:ReactMouseEvent)=>onMenu(e,[{label:tr('store.openTheTeamInAgents'),icon:'users',run:onOpenAgents},...(state?.parts.find(p=>p.kind==='task'&&p.state!=='gone')?[{label:tr('store.openTheRegularWorkIn'),icon:'board',run:()=>{const t=state!.parts.find(p=>p.kind==='task'&&p.state!=='gone')!;onOpenCard(t.board??'',t.ref);}} as MenuItem]:[]),'sep',{label:tr('store.removeTheSetup'),icon:'trash',danger:true,run:()=>setRemoving(true)} as MenuItem]);
 const keep=state?.parts.filter(p=>p.state==='changed')??[],go=state?.parts.filter(p=>p.state==='as-added')??[];
 return <article className="st-setup" aria-label={item.name}>
  {!added&&<Banner sha={bannerSha(item)} alt={item.images.find(i=>i.role==='screenshot')?.alt??''} useMedia={useMedia}/>}
  <header className="st-setup-head"><Tile item={item} size={52}/><div><h3>{item.name}</h3>{added&&state?.company?<span className="st-chip" data-tone="ok"><UiIcon name="check" size={11}/>{trn('store.added2', { company: state.company })}</span>:<p>{item.summary}</p>}</div>
   <span className="st-setup-actions">{added?<><button type="button" className="primary" onClick={onOpenAgents}>{tr('store.openTheTeam')}</button><IconButton icon="more" label={tr('store.more')} onClick={more}/></>
    :state?.state==='adding'||job&&!job.done?<span className="st-chip">{tr('store.adding')}</span>
    :<><span className="st-setup-price">{tr('store.freeMadeByGirru')}</span><button type="button" className="primary" onClick={()=>{setProblem('');setSheet(true);}}>{tr('store.add')}</button></>}</span></header>
  {job&&<section className="st-setup-progress" role="status" aria-label={tr('store.adding2', { name: String(item.name) })}>
   {job.done?(job.done.ok?<div className="st-setup-ready"><strong><UiIcon name="check" size={16}/>{state?.company||item.name} {tr('store.isReady')}</strong>
     <span className="st-faces">{setup.team.map(m=><Face key={m.id} sha={m.portrait} name={m.name} useMedia={useMedia} size={30}/>)}</span>
     {setup.needs.length>0&&<><p>{tr('store.oneThingIsLeftFor')}</p><ul className="st-needs">{setup.needs.map(x=><li key={x}><UiIcon name="link" size={14}/>{x}</li>)}</ul></>}
     {job.done.restart==='manual'&&<p className="st-help">{tr('store.startGirruAgainToFinish')}</p>}
     <span className="st-setup-ready-actions"><button type="button" onClick={()=>setJob(null)}>{tr('store.later')}</button><button type="button" className="primary" onClick={()=>{setJob(null);onOpenAgents();}}>{tr('store.meetYourTeam')}</button></span></div>
    :<div className="st-setup-ready" data-failed><strong><UiIcon name="alert" size={16}/>{trn('store.wasNotAdded', { name: item.name })}</strong><p>{job.done.message}</p><span className="st-setup-ready-actions"><button type="button" onClick={()=>setJob(null)}>{tr('store.close')}</button><button type="button" className="primary" onClick={()=>{setJob(null);setSheet(true);}}>{tr('store.tryAgain')}</button></span></div>)
   :<ul>{STEPS.map(([k,label],i)=>{const at=STEPS.findIndex(([s])=>s===job.step);return <li key={k} data-state={i<at?'done':i===at?'now':'wait'}><UiIcon name={i<at?'check':i===at?'refresh':'clock'} size={13}/>{tr(label)}</li>;})}<li className="st-help">{tr('store.ifSomethingFailsGirruTakes')}</li></ul>}
  </section>}
  <div className="st-setup-body"><div>
   {added?<section><h4>{trn('store.whatItAdded', { small: <small>{tr('store.openAPersonOrA')}</small> })}</h4><ul className="st-parts">{state!.parts.map(partRow)}</ul></section>
   :<><section><h4>{trn('store.yourTeam', { small: <small>{trn('store.agentsEachWithItsOwn', { length: setup.team.length })}</small> })}</h4><ul className="st-parts">{setup.team.map(m=><li key={m.id}><div className="st-part"><Face sha={m.portrait} name={m.name} useMedia={useMedia}/><span><strong>{m.name} — {m.role}</strong><small>{tr('store.specialty')} {nameOf(data,'specialty',m.specialty)?.name??m.specialty} · {m.job}</small></span></div></li>)}</ul></section>
    <section><h4>{trn('store.regularWork', { small: <small>{tr('store.youCanPauseOrChange')}</small> })}</h4><ul className="st-parts">{setup.work.map(w=><li key={w.id}><div className="st-part"><span className="st-part-icon"><UiIcon name="clock" size={15}/></span><span><strong>{w.title}</strong><small>{whenWords(w.when)} · {setup.team.find(m=>m.id===w.by)?.name}</small></span></div></li>)}</ul></section></>}
  </div><aside>
   {!added&&<><section><h4>{tr('store.apps')}</h4><ul className="st-parts">{apps.map(a=><li key={a.id}><div className="st-part">{a.item?<StoreIcon item={a.item} size={28}/>:<span className="st-part-icon"><UiIcon name="puzzle" size={15}/></span>}<span><strong>{a.item?.name??a.id}</strong><small>{a.item?.summary}</small></span>{a.item&&a.item.state!=='available'?<span className="st-chip" data-tone="ok"><UiIcon name="check" size={11}/>{tr('store.installed')}</span>:<span className="st-chip">{tr('store.willBeAdded')}</span>}</div></li>)}</ul></section>
    <section><h4>{tr('store.skillsTheyGet')}</h4><p className="st-skill-chips">{skills.map(s=><span key={s} className="st-chip">{s}</span>)}</p></section></>}
   {setup.needs.length>0&&<section><h4>{tr('store.needsYou')}</h4><ul className="st-needs">{setup.needs.map(x=><li key={x}><UiIcon name="link" size={14}/>{x}</li>)}</ul></section>}
   {added&&state?.addedAt&&<p className="st-help">{trn('store.addedOnChangeAnythingWhere', { toLocaleDateString: new Date(state.addedAt.replace(' ','T')+(state.addedAt.includes('Z')?'':'Z')).toLocaleDateString(dateLocale(),{day:'numeric',month:'short',year:'numeric'}) })}</p>}
  </aside></div>
  {sheet&&<Sheet title={tr('store.add2', { name: String(item.name) })} onClose={()=>setSheet(false)} actions={<><button type="button" onClick={()=>setSheet(false)}>{tr('store.cancel')}</button><button type="button" className="primary" disabled={busy||!company.trim()} onClick={()=>void add()}>{tr('store.addSetup')}</button></>}>
   <label className="st-folder"><span>{tr('store.yourCompanySName')}</span><input type="text" value={company} maxLength={80} autoFocus onChange={e=>setCompany(e.target.value)} placeholder={tr('store.northwindStudio')}/></label>
   <label className="st-folder"><span>{tr('store.whatYouSellAndTo')}</span><input type="text" value={offer} maxLength={200} onChange={e=>setOffer(e.target.value)} placeholder={tr('store.websitesForSmallBakeries')}/></label>
   <p>{tr('store.itAdds')}</p>
   <ul className="st-asks">
    <li><UiIcon name="users" size={13}/>{setup.team.length} agents: {setup.team.map(m=>m.name).join(', ')}{tr('store.youCanRenameThemLater')}</li>
    {newApps.length>0&&<li><UiIcon name="puzzle" size={13}/><span>{tr('store.theApps')} {joinNames(newApps.map(a=>a.item?.name??a.id))}.{newApps.flatMap(a=>a.item?.permissions??[]).length>0&&<ul className="st-asks st-asks-sub">{newApps.flatMap(a=>(a.item?.permissions??[]).map(p=><li key={a.id+p}><UiIcon name="shield" size={12}/>{a.item?.name}: {p}</li>))}</ul>}</span></li>}
    <li><UiIcon name="star" size={13}/>{trn('store.skillsForThemFromThe', { length: skills.length })}</li>
    <li><UiIcon name="note" size={13}/>{tr('store.oneNoteAboutYourCompany')}</li>
    <li><UiIcon name="clock" size={13}/>{trn('store.regularTasksOnYourBoard', { length: setup.work.length })}</li>
   </ul>
   <label className="st-switch"><input type="checkbox" checked={start} onChange={e=>setStart(e.target.checked)}/><span>{trn('store.startTheRegularTasksNow', { length: setup.work.length })}</span></label>
   {problem&&<p className="st-problem" role="alert">{problem}</p>}
  </Sheet>}
  {removing&&state&&<Sheet title={tr('store.remove', { name: String(item.name) })} onClose={()=>setRemoving(false)} actions={<><button type="button" onClick={()=>setRemoving(false)}>{tr('store.cancel')}</button><button type="button" className="primary" disabled={busy} onClick={()=>void remove()}><UiIcon name="trash" size={14}/>{tr('store.remove2')}</button></>}>
   <p>{tr('store.girruTakesAwayWhatIt')}{go.length?`: ${go.map(p=>p.name).join(', ')}`:''}.</p>
   <ul className="st-asks">{keep.length>0&&<li><UiIcon name="check" size={13}/>{tr('store.itKeepsWhatYouChanged')} {keep.map(p=>p.name).join(', ')}.</li>}<li><UiIcon name="check" size={13}/>{tr('store.itKeepsEverythingTheTeam')}</li><li><UiIcon name="shield" size={13}/>{tr('store.aBackupIsMadeFirst')}</li></ul>
  </Sheet>}
 </article>;
}
