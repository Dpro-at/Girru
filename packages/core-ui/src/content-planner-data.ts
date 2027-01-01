/** Types, dates and the app's requests for Content Planner. No React in here, so it can be tested alone. */
export type Works='yes'|'no'|'unknown';
export type Format='text'|'image'|'short-video'|'long-video'|'carousel'|'story'|'link';
export type Status='draft'|'needs_review'|'approved'|'scheduled'|'published'|'problem';
export type FormatInfo={works:Works;schedule:Works;limits:string;source:string;checked:string|null};
export type Platform={id:string;name:string;url:string;composeUrl:string;allowsProgram:Works;ruleNote:string;ruleSource:string;formats:Record<Format,FormatInfo>;steps:string;checkedAt:string|null};
export type Strategy=Partial<Record<'about'|'topics'|'language'|'tone'|'daily'|'times'|'hashtags'|'rules'|'lesson',string>>;
export type AccountType='profile'|'page'|'group'|'channel';
export type Account={id:string;platform:string;type:AccountType;name:string;handle:string;url:string;checkedAt:string|null;signedInAs:string;signedOut:boolean;paused:boolean;/** Where the owner signs in for this account; empty means the usual one. */browser?:{id:string;name:string}|null;strategy:Strategy};
/** A browser on this computer. `usual`: the one the system opens links in. */
export type Browser={id:string;name:string;icon:string;usual:boolean};
export type Media={name:string;type:string;size:number;path:string;seconds:number|null;own:boolean;tidied:boolean;/** The same film in two files has the same one. */sha256?:string};
export type Post={id:string;account:string;title:string;body:string;format:Format;media:Media[];day:string|null;time:string|null;zone:string;status:Status;revision:number;approvedAt:string|null;link:string|null;publishedAt:string|null;problem:string;problemKind:''|'problem'|'unsure'|'stopped';linkCheck:''|'platform'|'you';linkCheckedAt:string|null;tidiedAt:string|null;topic:string;note:string;source:string;hasPoster:boolean};
export type Twin={id:string;title:string;day:string|null;time:string|null;status:Status};
export type Note={id:string;account:string|null;body:string;source:string;createdAt:string};
export type View='day'|'week'|'month';
export type Settings={zone:string;view:View|'last';last:View;tidy:number;/** `girru`, `system`, or the id of a browser on this computer. */openIn:string};
export type PlannerState={platforms:Platform[];gonePlatforms:{id:string;name:string}[];accounts:Account[];settings:Settings;notes:Note[];needs:number};
export type Handoff={post:Post;account:Account;platform:Pick<Platform,'id'|'name'|'allowsProgram'|'ruleNote'|'steps'>;openUrl:string;canCheckLink:boolean;canScheduleThere:Works;limits:string;files:{name:string;path:string;ready:boolean}[];twins:Twin[]};
export type NeedItem={why:'signin'|'problem'|'check'|'hand'|'link'|'review';account:string;post:Post|null};
/** `seen` and `match` publish; every other answer is told to the owner. */
export type LinkLook={state:'match'|'seen'|'account_only'|'other_account'|'other_text'|'not_visible'|'not_possible';link:string;platform:string;author?:string;title?:string;post?:Post};
export type Rewritten={title:string;body:string;note:string};
/** What only Girru itself can do for the page: its Browser, its agents. */
export type PlannerHost={openBrowser?:(url:string)=>void;/** Empty where Girru cannot look. */browsers?:()=>Promise<Browser[]>;openIn?:(id:string,url:string)=>Promise<boolean>;openPlanner?:()=>void;agents?:()=>Promise<{id:string;name:string}[]>;rewrite?:(v:{agentId:string;title:string;body:string;platform:string;format:string;limits:string;strategy:Record<string,string>},live:()=>boolean)=>Promise<Rewritten>};
/** Something outside asks for the planner: a post to open, or a film from the Film Studio. */
export type PlannerRequest={n:number;post?:string;edit?:boolean;/** The browser chosen in the chat's card. */signIn?:Browser;film?:{blob:Blob;name:string}};
export type Filter={platform:string[];format:Format[];status:Status[]};
export type PlannerClient={request:(r:{method:string;path:string;body?:unknown},signal?:AbortSignal)=>Promise<{status:number;body:unknown}>};
export const FORMATS:readonly Format[]=['text','image','short-video','long-video','carousel','story','link'];
export const STATUSES:readonly Status[]=['draft','needs_review','approved','scheduled','published','problem'];

export class PlannerFailure extends Error{constructor(public code:string,message:string){super(message);}}
export function plannerApi(client:PlannerClient){
 const call=async<T,>(op:string,body?:unknown):Promise<T>=>{const r=await client.request(body===undefined?{method:'GET',path:'/api/ext/content-planner/'+op}:{method:'POST',path:'/api/ext/content-planner/'+op,body});const b=r.body as {code?:string;error?:string};if(r.status!==200)throw new PlannerFailure(b?.code??'unavailable',b?.error??'');return r.body as T;};
 return {state:()=>call<PlannerState>('state'),do:<T,>(op:string,body:Record<string,unknown>={})=>call<T>(op,body)};
}
export type PlannerApi=ReturnType<typeof plannerApi>;

/* Days are plain YYYY-MM-DD words; noon UTC keeps them on the same day everywhere. */
const at=(d:string)=>new Date(d+'T12:00:00Z');
export const addDays=(d:string,n:number)=>new Date(at(d).getTime()+n*864e5).toISOString().slice(0,10);
export const addMonths=(d:string,n:number)=>{const x=at(d.slice(0,8)+'01');x.setUTCMonth(x.getUTCMonth()+n);return x.toISOString().slice(0,10);};
export const todayIn=(timeZone:string)=>new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const weekStart=(d:string)=>addDays(d,-((at(d).getUTCDay()+6)%7));
export const weekDays=(d:string)=>Array.from({length:7},(_,i)=>addDays(weekStart(d),i));
/** The whole weeks that show the month of `d`. */
export const monthDays=(d:string)=>{const first=d.slice(0,8)+'01',start=weekStart(first),last=addDays(addMonths(first,1),-1),out:string[]=[];for(let x=start;x<=last||out.length%7;x=addDays(x,1))out.push(x);return out;};
export const rangeOf=(view:View,d:string):[string,string]=>{if(view==='day')return [d,d];const all=view==='week'?weekDays(d):monthDays(d);return [all[0],all[all.length-1]];};
export const step=(view:View,d:string,n:number)=>view==='day'?addDays(d,n):view==='week'?addDays(d,n*7):addMonths(d,n);
export const fmt=(d:string,lang:string,o:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat(lang==='ar'?'ar-u-nu-latn':lang,{...o,timeZone:'UTC'}).format(at(d));
/** "Europe/Vienna" → "Vienna". */
export const zoneName=(z:string)=>z.split('/').pop()!.replace(/_/g,' ');
export const zones=():string[]=>{try{return (Intl as unknown as {supportedValuesOf(k:string):string[]}).supportedValuesOf('timeZone');}catch{return ['UTC'];}};
/** A pasted link gives the handle, so nobody types it twice. */
export function handleOf(value:string):{handle:string;url:string}{
 const v=value.trim();let u:URL|null=null;try{u=new URL(/^https?:\/\//i.test(v)?v:/^[\w-]+(\.[\w-]+)+\//.test(v)?'https://'+v:'x:');}catch{/* a handle */}
 if(!u||!/^https?:$/.test(u.protocol))return {handle:v,url:''};
 const parts=u.pathname.split('/').filter(Boolean),last=parts[parts.length-1]??'';
 return {handle:last.startsWith('@')?last:parts.length===1&&last?'@'+last:last,url:u.href};
}
export const EMPTY_FILTER:Filter={platform:[],format:[],status:[]};
/** Topics are kept one per line; older ones were separated by commas. */
export const topicList=(v='')=>[...new Set(v.split(/[\n,·;]+/).map(x=>x.trim()).filter(Boolean))];
export const clock=(seconds:number)=>`${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,'0')}`;
/** "1.4 GB" in the words of the language. */
export const bytes=(n:number,lang:string)=>{const units=['megabyte','gigabyte'] as const,big=n>=1e9;return new Intl.NumberFormat(lang==='ar'?'ar-u-nu-latn':lang,{style:'unit',unit:units[big?1:0],unitDisplay:'short',maximumFractionDigits:1}).format(n/(big?1e9:1e6));};
export const stamp=(iso:string,lang:string,timeZone:string,o:Intl.DateTimeFormatOptions={day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})=>new Intl.DateTimeFormat(lang==='ar'?'ar-u-nu-latn':lang,{hourCycle:'h23',...o,timeZone}).format(new Date(iso));
const base64=(b:Blob)=>new Promise<string>((ok,no)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).replace(/^[^,]*,/,''));r.onerror=()=>no(Error('unreadable'));r.readAsDataURL(b);});
/** Sends one file to the app in pieces and gives back its id. The app checks what it really is. */
export async function sendFile(api:PlannerApi,kind:'film'|'backup',file:Blob,name:string,progress:(part:number)=>void=()=>{},live:()=>boolean=()=>true):Promise<string>{
 const {id,chunk}=await api.do<{id:string;chunk:number}>('upload-start',{kind,name:name.slice(-300)||'film',size:file.size});
 try{for(let i=0,at=0;at<file.size;i++,at+=chunk){if(!live())throw new PlannerFailure('stopped','');await api.do('upload-part',{id,index:i,data:await base64(file.slice(at,at+chunk))});progress(Math.min(1,(at+chunk)/file.size));}return id;}
 catch(e){void api.do('upload-drop',{id}).catch(()=>{});throw e;}
}
type Desktop={chooseMediaFiles?:()=>Promise<string[]>;revealFile?:(path:string)=>Promise<boolean>;mediaPath?:(file:File)=>string};
export const desktop=():Desktop|undefined=>typeof window==='undefined'?undefined:(window as unknown as {dproApp?:Desktop}).dproApp;
/** A dropped or chosen file is linked where Girru can see its place; otherwise the planner keeps its own copy. */
export async function takeFiles(api:PlannerApi,files:File[],progress?:(part:number)=>void):Promise<string[]>{
 const out:string[]=[];for(const f of files.slice(0,10)){let place='';try{place=desktop()?.mediaPath?.(f)??'';}catch{/* no place: copy it */}
  out.push(place||(await api.do<{path:string}>('upload-film',{id:await sendFile(api,'film',f,f.name,progress)})).path);}
 return out;
}
export function saveAs(blob:Blob,name:string){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
export async function wholeBackup(api:PlannerApi):Promise<{blob:Blob;name:string}>{
 type Part={id:string;part:number;parts:number;name:string;data:string};const out:BlobPart[]=[];let first:Part|null=null;
 for(let i=0;i<(first?.parts??1);i++){const p:Part=await api.do<Part>('backup',first?{id:first.id,part:i}:{});first??=p;out.push(Uint8Array.from(atob(p.data),c=>c.charCodeAt(0)) as BlobPart);}
 return {blob:new Blob(out,{type:'application/json'}),name:first!.name};
}
