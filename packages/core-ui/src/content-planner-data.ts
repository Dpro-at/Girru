/** Types, dates and the app's requests for Content Planner. No React in here, so it can be tested alone. */
export type Works='yes'|'no'|'unknown';
export type Format='text'|'image'|'short-video'|'long-video'|'carousel'|'story'|'link';
export type Status='draft'|'needs_review'|'approved'|'scheduled'|'published'|'problem';
export type FormatInfo={works:Works;schedule:Works;limits:string;source:string;checked:string|null};
export type Platform={id:string;name:string;url:string;composeUrl:string;allowsProgram:Works;ruleNote:string;ruleSource:string;formats:Record<Format,FormatInfo>;steps:string;checkedAt:string|null};
export type Strategy=Partial<Record<'about'|'topics'|'language'|'tone'|'daily'|'times'|'hashtags'|'rules'|'lesson',string>>;
export type AccountType='profile'|'page'|'group'|'channel';
export type Account={id:string;platform:string;type:AccountType;name:string;handle:string;url:string;checkedAt:string|null;strategy:Strategy};
export type Media={name:string;type:string;size:number;path:string};
export type Post={id:string;account:string;title:string;body:string;format:Format;media:Media[];day:string|null;time:string|null;zone:string;status:Status;revision:number;approvedAt:string|null;link:string|null;publishedAt:string|null;problem:string;note:string;source:string;hasPoster:boolean};
export type Twin={id:string;title:string;day:string|null;time:string|null;status:Status};
export type Note={id:string;account:string|null;body:string;source:string;createdAt:string};
export type View='day'|'week'|'month';
export type PlannerState={platforms:Platform[];accounts:Account[];settings:{zone:string;view:View};notes:Note[];needs:number;importReady:boolean};
export type Handoff={post:Post;account:Account;platform:Pick<Platform,'id'|'name'|'allowsProgram'|'ruleNote'|'steps'>;openUrl:string;canScheduleThere:Works;limits:string;files:{name:string;path:string;ready:boolean}[];twins:Twin[]};
export type NeedItem={why:'problem'|'check'|'hand'|'review';post:Post};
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
