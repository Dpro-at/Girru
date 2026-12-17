import {useCallback,useEffect,useRef,useState} from 'react';
import type {KeyboardEvent as ReactKeyboardEvent,MouseEvent as ReactMouseEvent,ReactNode} from 'react';
import type {SessionClient} from './session';
import {UiIcon} from './ui-icons';
import {Avatar,ContextMenu,IconButton,Notice,Sheet,Tile,useMenu} from './desktop-ui';
import type {MenuItem} from './desktop-ui';
import {CompanyTile,companyName} from './TeamCompany';
import {tr, dateLocale } from './i18n';

/** One team call; an error comes back as its code only. */
async function call(client:SessionClient,path:string,body?:unknown){
 const r=await client.request(body===undefined?{method:'GET',path}:{method:'POST',path,body});
 if(r.status!==200)throw Error((r.body as {code?:string})?.code??'team_operation_refused');
 return r.body as any;
}

type Level='read'|'write';
type Access={all:Level|null;projects:Record<string,Level>};
interface View{ready:{online:boolean;server:boolean;admin:boolean;keyKept:boolean;unlocked?:boolean};projects:{id:string;name:string}[];
 members:{fingerprint:string;name:string;all:Level|null;projects:Record<string,Level>;since:number}[];
 invites:{inviteId:string;name:string;state:string;expiresAt:number;waiting:boolean}[]}
type Member=View['members'][number];
type Invite=View['invites'][number];
type Toast={id:number;text:string;undo:boolean}|null;
const withPassword=(password:string)=>password?{password}:{};

const ERRORS:Record<string,()=>string>={account_password_wrong:()=>tr('team-settings.errorAccountPasswordWrong'),team_password_needed:()=>tr('team-settings.errorTeamPasswordNeeded'),team_admin_place_missing:()=>tr('team-settings.errorTeamAdminPlaceMissing'),team_server_refused:()=>tr('team-settings.errorTeamServerRefused'),team_server_key_missing:()=>tr('team-settings.errorTeamServerKeyMissing'),team_online_needed:()=>tr('team-settings.errorTeamOnlineNeeded'),team_server_needed:()=>tr('team-settings.errorTeamServerNeeded'),team_invite_not_waiting:()=>tr('team-settings.errorTeamInviteNotWaiting'),team_invite_unknown:()=>tr('team-settings.errorTeamInviteUnknown'),team_invite_ended:()=>tr('team-settings.errorTeamInviteEnded'),team_invite_taken:()=>tr('team-settings.errorTeamInviteTaken'),team_own_invite:()=>tr('team-settings.errorTeamOwnInvite'),team_link_invalid:()=>tr('team-settings.errorTeamLinkInvalid'),team_member_unknown:()=>tr('team-settings.errorTeamMemberUnknown'),team_access_empty:()=>tr('team-settings.errorTeamAccessEmpty'),team_name_invalid:()=>tr('team-settings.errorTeamNameInvalid'),team_handover_not_from_owner:()=>tr('team-settings.errorTeamHandoverNotFromOwner'),team_unavailable:()=>tr('team-settings.errorTeamUnavailable')};
const said=(e:unknown)=>{const c=e instanceof Error?e.message:'';return Object.hasOwn(ERRORS,c)?ERRORS[c]():tr('team-settings.errorGeneral');};
const day=(ms:number)=>new Date(ms).toLocaleDateString(dateLocale(),{day:'numeric',month:'short',year:'numeric'});
const sameAccess=(a:Access,b:Access)=>a.all===b.all&&JSON.stringify(Object.entries(a.projects).sort())===JSON.stringify(Object.entries(b.projects).sort());

/**
 * Settings › Team (TEAM-ACCESS-01, board ST2t): people of the owner's company and what each may open.
 * One list (people waiting to be let in, then links sent, then the people in the team) and the selected
 * person's details on the right. A waiting person is let in from their own row. Invite… is the one main
 * action. The first team change asks for the Girru password; after that Girru keeps the team key for this session
 * (until Girru closes, sign-out, 8 hours idle, 12 hours in all, or Lock), so changes apply at once with Undo.
 * Agents do the same through MCP with the same owner gates.
 */
export function TeamSettings({client,onBackups}:{client:SessionClient;onBackups?:()=>void}){
 const [view,setView]=useState<View|null>(null),[failed,setFailed]=useState<string|null>(null);
 const [pick,setPick]=useState<string|null>(null),[sheet,setSheet]=useState<null|'invite'|'join'|{remove:string}>(null);
 const [toast,setToast]=useState<Toast>(null),undoRef=useRef<(()=>void)|null>(null);
 const {menu,at,close}=useMenu();
 const say=(text:string,undo?:()=>void)=>{undoRef.current=undo??null;setToast({id:Date.now(),text,undo:!!undo});};
 const load=useCallback(async()=>{try{setView(await call(client,'/api/team'));setFailed(null);}catch(e){setFailed(said(e));}},[client]);
 useEffect(()=>{void load();const t=setInterval(()=>void load(),15000);return()=>clearInterval(t);},[load]);

 if(!view)return <div className="dk-empty"><p role="status">{failed??tr('team-settings.reading')}</p></div>;
 const r=view.ready;
 const notReady=!r.online?tr('team-settings.needOnline'):!r.server?tr('team-settings.needServer'):!r.admin?tr('team-settings.needAdmin'):null;
 if(notReady)return <div className="dk-empty team-empty"><UiIcon name="users" size={28}/><p>{notReady}</p>
  {onBackups&&<button type="button" className="primary" onClick={onBackups}>{tr('team-settings.openBackups')}</button>}
  <button type="button" className="link-button" onClick={()=>setSheet('join')}>{tr('team-settings.haveALink')}</button>
  {sheet==='join'&&<JoinSheet client={client} onClose={()=>setSheet(null)}/>}<CompaniesIn client={client}/></div>;

 const member=pick?view.members.find(m=>m.fingerprint===pick):undefined;
 const empty=!view.members.length&&!view.invites.length;
 const copyLink=(inviteId:string)=>void call(client,'/api/team/link',{inviteId}).then(x=>navigator.clipboard?.writeText(x.link)).then(()=>say(tr('team-settings.copied'))).catch(e=>say(said(e)));
 const cancelLink=(inviteId:string)=>void call(client,'/api/team/cancel',{inviteId}).then(()=>{say(tr('team-settings.linkCancelled'));void load();}).catch(e=>say(said(e)));
 const memberItems=(m:Member):MenuItem[]=>[{label:tr('team-settings.removeMenu'),icon:'trash',danger:true,shortcut:'⌫',run:()=>setSheet({remove:m.fingerprint})}];
 const inviteItems=(i:Invite):MenuItem[]=>[...(i.waiting?[]:[{label:tr('team-settings.copyLink'),icon:'copy' as const,run:()=>copyLink(i.inviteId)}]),
  {label:tr('team-settings.cancelLink'),icon:'close',danger:true,run:()=>cancelLink(i.inviteId)}];
 return <div className="team-settings">
  <div className="team-toolbar"><h2>{tr('team-settings.title')}</h2>
   <span className="team-toolbar-end">{view.ready.unlocked&&<IconButton icon="lock" label={tr('team-settings.lockTip')}
     onClick={()=>void call(client,'/api/team/lock',{}).then(()=>{say(tr('team-settings.locked'));void load();}).catch(e=>say(said(e)))}/>}
    <button type="button" className="primary" onClick={()=>setSheet('invite')}><UiIcon name="user-plus" size={14}/> {tr('team-settings.invite')}</button></span></div>
  {empty?<div className="dk-empty team-empty"><UiIcon name="users" size={28}/><p>{tr('team-settings.emptyText')}</p>
    <button type="button" className="link-button" onClick={()=>setSheet('join')}>{tr('team-settings.haveALink')}</button></div>
  :<div className="dk-split team-split">
   <div className="team-list">
    <TeamRows view={view} pick={pick} onPick={setPick} onCopy={copyLink} onCancel={cancelLink} onRemove={fp=>setSheet({remove:fp})}
     onMenu={at} memberItems={memberItems} inviteItems={inviteItems}
     waiting={i=><WaitingConfirm client={client} invite={i} unlocked={!!view.ready.unlocked} onDone={t=>{say(t);void load();}}/>}/>
    <button type="button" className="link-button team-join-link" onClick={()=>setSheet('join')}>{tr('team-settings.haveALink')}</button>
   </div>
   <aside className="dk-split-detail team-inspector">
    {member?<MemberDetails key={member.fingerprint} client={client} member={member} projects={view.projects} unlocked={!!view.ready.unlocked}
      onSaved={(t,undo)=>{say(t,undo);void load();}} onRemove={()=>setSheet({remove:member.fingerprint})} onMenu={e=>at(e,memberItems(member))}/>
     :<div className="dk-empty"><p className="fine-print">{tr('team-settings.selectOne')}</p></div>}
   </aside>
  </div>}
  {sheet==='invite'&&<InviteSheet client={client} projects={view.projects} onClose={()=>{setSheet(null);void load();}}/>}
  {sheet==='join'&&<JoinSheet client={client} onClose={()=>setSheet(null)}/>}
  <ContextMenu menu={menu} onClose={close}/>
  {sheet&&typeof sheet==='object'&&'remove' in sheet&&<RemoveSheet client={client} unlocked={!!view.ready.unlocked} member={view.members.find(m=>m.fingerprint===sheet.remove)} onClose={(t)=>{setSheet(null);if(t){say(t);setPick(null);}void load();}}/>}
  <CompaniesIn client={client}/>
  <Notice toast={toast} onUndo={()=>{const u=undoRef.current;undoRef.current=null;u?.();}} onDone={id=>setToast(t=>t?.id===id?null:t)}/>
 </div>;
}

/** Days a link still works: at least 1 while it is open. */
export const daysLeft=(expiresAt:number,now=Date.now())=>Math.max(1,Math.ceil((expiresAt-now)/86_400_000));
const memberLine=(m:Member,projects:View['projects'])=>m.all?tr('team-settings.allProjects')
 :Object.keys(m.projects).map(id=>projects.find(p=>p.id===id)?.name??id).join(', ');
const menuKey=(e:ReactKeyboardEvent)=>(e.key==='F10'&&e.shiftKey)||e.key==='ContextMenu';

/**
 * Board ST2t list: people waiting to be let in first (confirmed in their row), then links sent (copy, cancel),
 * then the people in the team (select for details; ⋯ and right-click give the same menu). States are icons with tooltips.
 */
export function TeamRows({view,pick,onPick,onCopy,onCancel,onRemove,onMenu,memberItems,inviteItems,waiting,now}:{view:View;pick:string|null;
 onPick:(fingerprint:string)=>void;onCopy:(inviteId:string)=>void;onCancel:(inviteId:string)=>void;onRemove:(fingerprint:string)=>void;
 onMenu:(e:ReactMouseEvent|ReactKeyboardEvent,items:MenuItem[])=>void;memberItems:(m:Member)=>MenuItem[];inviteItems:(i:Invite)=>MenuItem[];
 waiting:(i:Invite)=>ReactNode;now?:number}){
 const invites=[...view.invites.filter(i=>i.waiting),...view.invites.filter(i=>!i.waiting)];
 return <>
  {invites.length>0&&<div className="team-invites" role="list" aria-label={tr('team-settings.invitations')}>
   {invites.map(i=>{
    const name=i.name||tr('team-settings.someone'),menu=(e:ReactMouseEvent)=>onMenu(e,inviteItems(i));
    if(i.waiting)return <div key={i.inviteId} role="listitem" className="team-waiting" onContextMenu={menu}>
     <div className="team-row-head"><Avatar name={name} person size={24}/><span className="team-row-name">{name}</span>
      <span className="team-state" title={tr('team-settings.waitingTip')} aria-label={tr('team-settings.waitingTip')}><UiIcon name="hourglass" size={14}/></span>
      <IconButton icon="more" label={tr('team-settings.more')} onClick={menu}/></div>
     {waiting(i)}</div>;
    const left=tr('team-settings.daysLeft',{count:daysLeft(i.expiresAt,now)});
    return <div key={i.inviteId} role="listitem" className="team-row" onContextMenu={menu}>
     <Avatar name={name} person size={24}/><span className="team-row-name">{name}</span>
     <span className="team-state" title={tr('team-settings.linkSentTip',{left})} aria-label={tr('team-settings.linkSentTip',{left})}><UiIcon name="link" size={14}/></span>
     <span className="team-row-note">{left}</span>
     <IconButton icon="copy" label={tr('team-settings.copyLink')} onClick={()=>onCopy(i.inviteId)}/>
     <IconButton icon="close" label={tr('team-settings.cancelLink')} onClick={()=>onCancel(i.inviteId)}/></div>;})}
  </div>}
  {view.members.length>0&&<div className="dk-list" role="listbox" aria-label={tr('team-settings.title')}>
   {view.members.map(m=><div role="option" tabIndex={0} key={m.fingerprint} className="team-row" aria-selected={pick===m.fingerprint}
     onClick={()=>onPick(m.fingerprint)} onContextMenu={e=>{onPick(m.fingerprint);onMenu(e,memberItems(m));}}
     onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onPick(m.fingerprint);}
      else if(e.key==='Delete'||e.key==='Backspace')onRemove(m.fingerprint);else if(menuKey(e))onMenu(e,memberItems(m));}}>
    <Avatar name={m.name} person size={24}/><span className="team-row-name">{m.name}<span className="team-row-note">{memberLine(m,view.projects)}</span></span>
    <span className="team-state team-state-in" title={tr('team-settings.inTeamTip')} aria-label={tr('team-settings.inTeamTip')}><UiIcon name="check" size={14}/></span>
    <IconButton icon="more" label={tr('team-settings.more')} onClick={e=>{onPick(m.fingerprint);onMenu(e,memberItems(m));}}/></div>)}
  </div>}</>;
}

/** The number choice in a waiting row: the 3 numbers, the Girru password and Let in. A wrong pick closes the link for good. */
export function NumberPick({name,numbers,value,onPick,password,onPassword,needPassword=true,busy,error,onLetIn}:{name:string;numbers:number[]|null;value:number|null;
 onPick:(n:number)=>void;password:string;onPassword:(p:string)=>void;needPassword?:boolean;busy:boolean;error:string|null;onLetIn:()=>void}){
 return <form className="team-let-in" onSubmit={e=>{e.preventDefault();onLetIn();}}>
  <span className="fine-print">{tr('team-settings.numberOnScreen',{name})}</span>
  <div className="team-numbers" role="radiogroup" aria-label={tr('team-settings.numberOnScreen',{name})} title={tr('team-settings.numberRule')}>
   {(numbers??[]).map(x=><button key={x} type="button" role="radio" aria-checked={value===x} onClick={()=>onPick(x)}>{String(x).padStart(2,'0')}</button>)}</div>
  <div className="team-let-in-end">
   {needPassword&&<input type="password" autoComplete="current-password" aria-label={tr('team-settings.password')} placeholder={tr('team-settings.password')} value={password} onChange={e=>onPassword(e.target.value)}/>}
   <button type="submit" className="primary" disabled={value===null||(needPassword&&!password)||busy}>{tr('team-settings.letIn')}</button></div>
  {error&&<p className="fine-print team-error" role="alert">{error}</p>}</form>;
}

function WaitingConfirm({client,invite,unlocked,onDone}:{client:SessionClient;invite:Invite;unlocked:boolean;onDone:(t:string)=>void}){
 const name=invite.name||tr('team-settings.someone');
 const [numbers,setNumbers]=useState<number[]|null>(null),[n,setN]=useState<number|null>(null),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
 const [ask,setAsk]=useState(!unlocked);
 useEffect(()=>{void call(client,'/api/team/choices',{inviteId:invite.inviteId}).then(c=>setNumbers(c.numbers)).catch(e=>setError(said(e)));},[client,invite.inviteId]);
 const go=async()=>{if(n===null||(ask&&!password))return;setBusy(true);setError(null);
  try{const r=await call(client,'/api/team/let-in',{inviteId:invite.inviteId,number:n,...withPassword(password)});setPassword('');onDone(r.state==='joined'?tr('team-settings.joined',{name}):tr('team-settings.wrongNumber'));}
  catch(e){if(e instanceof Error&&e.message==='team_password_needed')setAsk(true);setError(said(e));}finally{setBusy(false);}};
 return <NumberPick name={name} numbers={numbers} value={n} onPick={setN} password={password} onPassword={setPassword} needPassword={ask} busy={busy} error={error} onLetIn={()=>void go()}/>;
}

/** All projects (Read or Read and write) or chosen ones, each with eye (Read) / pencil (Read and write); ✕ takes one away. */
function AccessEditor({value,onChange,projects}:{value:Access;onChange:(a:Access)=>void;projects:{id:string;name:string}[]}){
 const [adding,setAdding]=useState(false);
 const set=(id:string,l:Level|null)=>{const p={...value.projects};if(l)p[id]=l;else delete p[id];onChange({all:null,projects:p});};
 const levelButtons=(cur:Level|null,to:(l:Level)=>void)=><span className="team-levels" role="radiogroup">
  <IconButton icon="eye" label={tr('team-settings.read')} pressed={cur==='read'} onClick={()=>to('read')}/>
  <IconButton icon="pencil" label={tr('team-settings.readWrite')} pressed={cur==='write'} onClick={()=>to('write')}/></span>;
 const chosen=Object.keys(value.projects),others=projects.filter(p=>!chosen.includes(p.id));
 return <div className="team-access">
  <div className="dk-segmented" role="radiogroup" aria-label={tr('team-settings.projects')}>
   <button type="button" role="radio" aria-checked={!!value.all} onClick={()=>onChange({all:value.all??'read',projects:{}})}>{tr('team-settings.allProjects')}</button>
   <button type="button" role="radio" aria-checked={!value.all} onClick={()=>onChange({all:null,projects:value.all?{}:value.projects})}>{tr('team-settings.chosen')}</button></div>
  {value.all?<div className="team-access-row"><UiIcon name="folder" size={14}/><span>{tr('team-settings.everyProject')}</span>{levelButtons(value.all,l=>onChange({all:l,projects:{}}))}</div>
  :<>{chosen.map(id=>{const name=projects.find(p=>p.id===id)?.name??id;return <div key={id} className="team-access-row"><Tile name={name} size={18}/><span>{name}</span>
     {levelButtons(value.projects[id],l=>set(id,l))}<IconButton icon="close" label={tr('team-settings.takeAway')} onClick={()=>set(id,null)}/></div>;})}
   {adding?<select autoFocus aria-label={tr('team-settings.addProject')} defaultValue="" onChange={e=>{if(e.target.value)set(e.target.value,'read');setAdding(false);}} onBlur={()=>setAdding(false)}>
     <option value="" disabled>{tr('team-settings.chooseProject')}</option>{others.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
   :others.length>0&&<span className="team-add"><IconButton icon="plus" label={tr('team-settings.addProject')} onClick={()=>setAdding(true)}/></span>}</>}
 </div>;
}

/**
 * The selected person: what they may open. Unlocked for this session, every change applies at once with Undo
 * (one Notice). Locked, the first change asks for the Girru password with Save; after that the session is unlocked.
 */
function MemberDetails({client,member,projects,unlocked,onSaved,onRemove,onMenu}:{client:SessionClient;member:Member;projects:View['projects'];unlocked:boolean;
 onSaved:(t:string,undo?:()=>void)=>void;onRemove:()=>void;onMenu:(e:ReactMouseEvent)=>void}){
 const start:Access={all:member.all,projects:member.projects};
 const [access,setAccess]=useState<Access>(start),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
 const [ask,setAsk]=useState(!unlocked);
 const changed=!sameAccess(access,start);
 const apply=async(next:Access,before:Access,pass='')=>{setBusy(true);setError(null);
  try{const r=await call(client,'/api/team/access',{fingerprint:member.fingerprint,access:next,...withPassword(pass)});setPassword('');setAsk(false);
   onSaved(r?.newKeys?.length?tr('team-settings.savedNewKeys'):tr('team-settings.saved'),()=>void apply(before,next));}
  catch(e){if(e instanceof Error&&e.message==='team_password_needed')setAsk(true);else setAccess(before);setError(said(e));}finally{setBusy(false);}};
 const change=(next:Access)=>{setAccess(next);if(!ask&&!busy&&(next.all||Object.keys(next.projects).length))void apply(next,access);};
 return <div className="team-details"><div className="team-details-head"><Avatar name={member.name} person size={36}/>
   <span className="team-details-title"><h3>{member.name}</h3><span className="fine-print">{tr('team-settings.since',{date:day(member.since)})}</span></span>
   <IconButton icon="trash" danger label={tr('team-settings.removeMenu')} shortcut="⌫" onClick={onRemove}/><IconButton icon="more" label={tr('team-settings.more')} onClick={onMenu}/></div>
  <AccessEditor value={access} onChange={change} projects={projects}/>
  {ask&&changed&&<form className="team-save" onSubmit={e=>{e.preventDefault();void apply(access,start,password);}}>
   <input type="password" autoFocus autoComplete="current-password" aria-label={tr('team-settings.password')} placeholder={tr('team-settings.password')} value={password} onChange={e=>setPassword(e.target.value)}/>
   <div className="team-save-actions"><button type="button" onClick={()=>{setAccess(start);setPassword('');setError(null);}}>{tr('team-settings.undoChanges')}</button>
    <button type="submit" className="primary" disabled={busy||!password}>{tr('team-settings.save')}</button></div></form>}
  {error&&<p className="fine-print team-error" role="alert">{error}</p>}
  <p className="fine-print">{tr('team-settings.onlyThese',{name:member.name})}</p>
 </div>;
}

function InviteSheet({client,projects,onClose,start}:{client:SessionClient;projects:View['projects'];onClose:()=>void;start?:Access}){
 const [name,setName]=useState(''),[access,setAccess]=useState<Access>(start??{all:null,projects:{}}),[link,setLink]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
 const ok=name.trim()&&(access.all||Object.keys(access.projects).length);
 const make=async()=>{setBusy(true);setError(null);try{setLink((await call(client,'/api/team/invite',{name:name.trim(),access})).link);}catch(e){setError(said(e));}finally{setBusy(false);}};
 if(link)return <Sheet title={tr('team-settings.linkFor',{name:name.trim()})} onClose={onClose}
  actions={<><button type="button" onClick={onClose}>{tr('team-settings.done')}</button><button type="button" className="primary" onClick={()=>void navigator.clipboard?.writeText(link)}><UiIcon name="copy" size={14}/> {tr('team-settings.copyLink')}</button></>}>
  <p>{tr('team-settings.linkMade')}</p><input readOnly className="team-link" value={link} onFocus={e=>e.target.select()} aria-label={tr('team-settings.link')}/>
  <p className="fine-print">{tr('team-settings.linkRules')}</p></Sheet>;
 return <Sheet title={tr('team-settings.inviteTitle')} onClose={onClose}
  actions={<><button type="button" onClick={onClose}>{tr('team-settings.cancel')}</button><button type="button" className="primary" disabled={!ok||busy} onClick={()=>void make()}><UiIcon name="link" size={14}/> {tr('team-settings.makeLink')}</button></>}>
  <label className="team-field"><span>{tr('team-settings.name')}</span><input autoFocus maxLength={60} value={name} onChange={e=>setName(e.target.value)}/></label>
  <AccessEditor value={access} onChange={setAccess} projects={projects}/>
  {error&&<p className="fine-print team-error" role="alert">{error}</p>}</Sheet>;
}

function RemoveSheet({client,member,unlocked,onClose}:{client:SessionClient;member?:View['members'][number];unlocked:boolean;onClose:(t?:string)=>void}){
 const [password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null),[ask,setAsk]=useState(!unlocked);
 if(!member)return null;
 const go=async()=>{setBusy(true);setError(null);try{await call(client,'/api/team/remove',{fingerprint:member.fingerprint,...withPassword(password)});onClose(tr('team-settings.removed',{name:member.name}));}catch(e){if(e instanceof Error&&e.message==='team_password_needed')setAsk(true);setError(said(e));}finally{setBusy(false);}};
 return <Sheet title={tr('team-settings.removeTitle',{name:member.name})} onClose={()=>onClose()}
  actions={<><button type="button" onClick={()=>onClose()}>{tr('team-settings.cancel')}</button><button type="button" className="danger" disabled={(ask&&!password)||busy} onClick={()=>void go()}><UiIcon name="trash" size={14}/> {tr('team-settings.remove')}</button></>}>
  <p>{tr('team-settings.removeText')}</p><p className="fine-print">{tr('team-settings.removeLimit')}</p>
  {ask&&<input type="password" autoFocus autoComplete="current-password" aria-label={tr('team-settings.password')} placeholder={tr('team-settings.password')} value={password} onChange={e=>setPassword(e.target.value)}/>}
  {error&&<p className="fine-print team-error" role="alert">{error}</p>}</Sheet>;
}

/** The person who got a link: open it, tell the owner the number, wait to be let in. The password stays only while this is open. */
function JoinSheet({client,onClose}:{client:SessionClient;onClose:()=>void}){
 const [link,setLink]=useState(''),[password,setPassword]=useState(''),[opened,setOpened]=useState<{inviteId:string;number:number}|null>(null);
 const [state,setState]=useState('claimed'),[seed,setSeed]=useState<{ownerName?:string|null}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
 useEffect(()=>{if(!opened||state!=='claimed')return;const t=setInterval(()=>void call(client,'/api/team/join/state',{inviteId:opened.inviteId,password}).then(r=>{if(r.seed)setSeed(r.seed);setState(r.state);}).catch(()=>{}),5000);return()=>clearInterval(t);},[client,opened,state,password]);
 const close=()=>{setPassword('');onClose();};
 const open=async()=>{setBusy(true);setError(null);try{const r=await call(client,'/api/team/join/open',{link:link.trim(),password});setOpened({inviteId:r.inviteId,number:r.number});}catch(e){setError(said(e));}finally{setBusy(false);}};
 // Board ST2u screens 1–2: let in, the company opens as its own workspace (the desktop asks once, then restarts there).
 if(opened&&state==='joined'&&seed)return <Sheet title={tr('team-settings.joinTitle')} onClose={close}
  actions={<><button type="button" onClick={close}>{tr('team-settings.later')}</button>{window.dproApp?.openTeamCompany&&<button type="button" className="primary" onClick={()=>void window.dproApp!.openTeamCompany!(seed).then(r=>{if(r?.ok)close();})}>{tr('team-settings.openCompany')}</button>}</>}>
  <div className="team-joined"><CompanyTile name={seed.ownerName} size={56}/><b>{tr('team-settings.youreIn',{company:companyName(seed.ownerName)})}</b>
   <p className="fine-print">{tr('team-settings.ownWorkspaceText')}</p></div></Sheet>;
 if(opened)return <Sheet title={tr('team-settings.joinTitle')} onClose={close} actions={<button type="button" className="primary" onClick={close}>{state==='claimed'?tr('team-settings.hide'):tr('team-settings.done')}</button>}>
  {state==='claimed'?<><p>{tr('team-settings.tellNumber')}</p><p className="team-big-number" aria-live="polite">{String(opened.number).padStart(2,'0')}</p><p className="fine-print">{tr('team-settings.waitingToBeLetIn')}</p></>
  :<p role="status">{state==='joined'?tr('team-settings.youJoined'):tr('team-settings.notLetIn')}</p>}</Sheet>;
 return <Sheet title={tr('team-settings.joinTitle')} onClose={close}
  actions={<><button type="button" onClick={close}>{tr('team-settings.cancel')}</button><button type="button" className="primary" disabled={!link.trim()||!password||busy} onClick={()=>void open()}>{tr('team-settings.openLink')}</button></>}>
  <label className="team-field"><span>{tr('team-settings.link')}</span><input autoFocus value={link} onChange={e=>setLink(e.target.value)} placeholder={tr('team-settings.linkPlaceholder')}/></label>
  <input type="password" autoComplete="current-password" aria-label={tr('team-settings.password')} placeholder={tr('team-settings.password')} value={password} onChange={e=>setPassword(e.target.value)}/>
  {error&&<p className="fine-print team-error" role="alert">{error}</p>}</Sheet>;
}

type Company={inviteId:string;ownerId:string|null;ownerName:string|null;here:boolean};
/**
 * Board ST2u screen 7: Settings › Team › Companies I'm in. Select one: its inspector has Open. Right-click: Open,
 * Leave the company… (asked once: it removes the company's work from this computer and cannot be undone).
 */
function CompaniesIn({client}:{client:SessionClient}){
 const [list,setList]=useState<Company[]>([]),[pick,setPick]=useState<string|null>(null),[sheet,setSheet]=useState<null|{open:Company}|{leave:Company}>(null);
 const [password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
 const {menu,at,close}=useMenu();
 const load=useCallback(()=>void call(client,'/api/team/memberships').then(r=>setList((r.teams??[]).filter((t:Company)=>t.here))).catch(()=>{}),[client]);
 useEffect(()=>{load();},[load]);
 if(!list.length)return null;
 const chosen=list.find(c=>c.inviteId===pick);
 const done=()=>{setSheet(null);setPassword('');setError(null);setBusy(false);};
 const openIt=async(c:Company)=>{setBusy(true);setError(null);try{const r=await call(client,'/api/team/join/seed',{inviteId:c.inviteId,password});setPassword('');const ok=await window.dproApp?.openTeamCompany?.(r.seed);if(ok?.ok)done();else setBusy(false);}catch(e){setError(said(e));setBusy(false);}};
 const leave=async(c:Company)=>{setBusy(true);setError(null);try{await call(client,'/api/team/leave',{inviteId:c.inviteId,confirmed:true});setPick(null);done();load();}catch(e){setError(said(e));setBusy(false);}};
 return <div className="team-companies">
  <p className="section-label dk-label">{tr('team-settings.companiesImIn')}</p>
  <div className="dk-split team-split"><div className="dk-list" role="listbox" aria-label={tr('team-settings.companiesImIn')}>
   {list.map(c=><button type="button" role="option" key={c.inviteId} className="team-row" aria-selected={pick===c.inviteId} onClick={()=>setPick(c.inviteId)}
     onContextMenu={e=>{setPick(c.inviteId);at(e,[{label:tr('team-settings.open'),icon:'arrow-right',run:()=>setSheet({open:c})},'sep',{label:tr('team-settings.leaveCompany'),icon:'close',danger:true,run:()=>setSheet({leave:c})}]);}}>
    <CompanyTile name={c.ownerName}/><span className="team-row-name">{companyName(c.ownerName)}</span></button>)}
  </div>
  <aside className="dk-split-detail team-inspector">{chosen?<div className="team-details"><h3><CompanyTile name={chosen.ownerName} size={28}/> {companyName(chosen.ownerName)}</h3>
    <p className="fine-print">{tr('team-settings.companyText')}</p>
    <button type="button" className="primary" onClick={()=>setSheet({open:chosen})}>{tr('team-settings.open')}</button></div>
   :<div className="dk-empty"><p className="fine-print">{tr('team-settings.selectOne')}</p></div>}</aside></div>
  <ContextMenu menu={menu} onClose={close}/>
  {sheet&&'open' in sheet&&<Sheet title={tr('team-settings.openTitle',{company:companyName(sheet.open.ownerName)})} onClose={done}
   actions={<><button type="button" onClick={done}>{tr('team-settings.cancel')}</button><button type="button" className="primary" disabled={!password||busy} onClick={()=>void openIt(sheet.open)}>{tr('team-settings.open')}</button></>}>
   <input type="password" autoFocus autoComplete="current-password" aria-label={tr('team-settings.password')} placeholder={tr('team-settings.password')} value={password} onChange={e=>setPassword(e.target.value)}/>
   {error&&<p className="fine-print team-error" role="alert">{error}</p>}</Sheet>}
  {sheet&&'leave' in sheet&&<Sheet title={tr('team-settings.leaveTitle',{company:companyName(sheet.leave.ownerName)})} onClose={done}
   actions={<><button type="button" onClick={done}>{tr('team-settings.cancel')}</button><button type="button" className="primary danger" disabled={busy} onClick={()=>void leave(sheet.leave)}>{tr('team-settings.leave')}</button></>}>
   <p>{tr('team-settings.leaveText')}</p>{error&&<p className="fine-print team-error" role="alert">{error}</p>}</Sheet>}
 </div>;
}

/**
 * A project's right-click › Share with… (board ST2t): who on the team may open this project, each with eye (Read)
 * or pencil (Read and write); ✕ takes it away. One save; the Girru password only when this session is not unlocked yet.
 * Invite someone new from here too.
 */
export function ShareProjectSheet({client,project,onClose}:{client:SessionClient;project:{id:string;name:string};onClose:()=>void}){
 const [view,setView]=useState<View|null>(null),[failed,setFailed]=useState<string|null>(null),[levels,setLevels]=useState<Record<string,Level|null>>({});
 const [password,setPassword]=useState(''),[busy,setBusy]=useState(false),[inviting,setInviting]=useState(false);
 useEffect(()=>{void call(client,'/api/team').then((v:View)=>{setView(v);setLevels(Object.fromEntries(v.members.map(m=>[m.fingerprint,m.all??m.projects[project.id]??null])));}).catch(e=>setFailed(said(e)));},[client,project.id]);
 if(inviting&&view)return <InviteSheet client={client} projects={view.projects} start={{all:null,projects:{[project.id]:'read'}}} onClose={onClose}/>;
 const before=(m:View['members'][number])=>m.all??m.projects[project.id]??null;
 const changed=(view?.members??[]).filter(m=>!m.all&&levels[m.fingerprint]!==before(m));
 const save=async()=>{setBusy(true);setFailed(null);try{for(const m of changed){const p={...m.projects};const l=levels[m.fingerprint];if(l)p[project.id]=l;else delete p[project.id];
   if(!Object.keys(p).length)throw Error('team_access_empty');await call(client,'/api/team/access',{fingerprint:m.fingerprint,access:{all:null,projects:p},...withPassword(password)});}onClose();}
  catch(e){setFailed(said(e));}finally{setBusy(false);}};
 const r=view?.ready,notReady=!r?null:!r.online?tr('team-settings.needOnline'):!r.server?tr('team-settings.needServer'):!r.admin?tr('team-settings.needAdmin'):null;
 return <Sheet title={tr('team-settings.shareTitle',{name:project.name})} onClose={onClose}
  actions={<><button type="button" onClick={onClose}>{tr('team-settings.cancel')}</button>{changed.length>0&&<button type="button" className="primary" disabled={(!view?.ready.unlocked&&!password)||busy} onClick={()=>void save()}>{tr('team-settings.save')}</button>}</>}>
  {!view?<p role="status">{failed??tr('team-settings.reading')}</p>:notReady?<p>{notReady}</p>:<>
   {view.members.length===0&&<p className="fine-print">{tr('team-settings.noMembersYet')}</p>}
   {view.members.map(m=><div key={m.fingerprint} className="team-access-row"><UiIcon name="person" size={14}/><span>{m.name}</span>
    {m.all?<span className="fine-print">{tr('team-settings.allProjects')}</span>:<span className="team-levels" role="radiogroup" aria-label={m.name}>
     <IconButton icon="eye" label={tr('team-settings.read')} pressed={levels[m.fingerprint]==='read'} onClick={()=>setLevels(x=>({...x,[m.fingerprint]:'read'}))}/>
     <IconButton icon="pencil" label={tr('team-settings.readWrite')} pressed={levels[m.fingerprint]==='write'} onClick={()=>setLevels(x=>({...x,[m.fingerprint]:'write'}))}/>
     <IconButton icon="close" label={tr('team-settings.takeAway')} pressed={levels[m.fingerprint]===null} onClick={()=>setLevels(x=>({...x,[m.fingerprint]:null}))}/></span>}</div>)}
   <button type="button" className="link-button" onClick={()=>setInviting(true)}><UiIcon name="user-plus" size={13}/> {tr('team-settings.inviteSomeone')}</button>
   {changed.length>0&&!view.ready.unlocked&&<input type="password" autoComplete="current-password" aria-label={tr('team-settings.password')} placeholder={tr('team-settings.password')} value={password} onChange={e=>setPassword(e.target.value)}/>}
   {failed&&<p className="fine-print team-error" role="alert">{failed}</p>}</>}</Sheet>;
}
