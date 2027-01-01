/** Content Planner in the chat (boards P15 to P17): what a reply's posts become. No React in here, so it can be tested alone. */
import type {Account,Post,PlannerState} from './content-planner-data';

/** One film for several accounts is one card. */
export type FilmGroup={key:string;posts:Post[]};
export const filmKey=(p:Post)=>p.media[0]?p.media.map(m=>m.sha256??m.path+':'+m.size).join('|'):p.title.trim()?'title:'+p.title.trim().toLowerCase():'post:'+p.id;
export function groupPosts(posts:readonly Post[]):FilmGroup[]{const m=new Map<string,Post[]>();for(const p of posts){const k=filmKey(p),l=m.get(k);if(l&&!l.some(x=>x.account===p.account))l.push(p);else m.set(l?k+':'+p.id:k,[p]);}return [...m].map(([key,posts])=>({key,posts}));}
export const byTime=(a:Post,b:Post)=>(a.day??'9999').localeCompare(b.day??'9999')||(a.time??'99').localeCompare(b.time??'99');
/** More than three films are shown as a plan by day; the first seven days that have posts. */
/** One film at one time on several accounts is one tile. */
export type PlanDay={day:string|null;posts:Post[][]};
export const isPlan=(posts:readonly Post[])=>groupPosts(posts).length>3;
export function planDays(posts:readonly Post[],days=7,each=3):{days:PlanDay[];more:number}{
 const all=[...posts].sort(byTime),list:PlanDay[]=[];for(const p of all){let d=list.find(x=>x.day===p.day);if(!d)list.push(d={day:p.day,posts:[]});const g=d.posts.find(x=>x[0].time===p.time&&filmKey(x[0])===filmKey(p)&&!x.some(y=>y.account===p.account));if(g)g.push(p);else d.posts.push([p]);}
 const shown=list.slice(0,days).map(d=>({day:d.day,posts:d.posts.slice(0,each)}));return {days:shown,more:all.length-shown.reduce((n,d)=>n+d.posts.flat().length,0)};
}
/** The one next step of a post. */
export type Step='signin'|'review'|'time'|'hand'|'later'|'scheduled'|'posted'|'problem'|'file';
export function nextStep(p:Post,a:Account|undefined,noFile=false,now:string=''):Step{
 if(p.status==='published')return 'posted';if(p.status==='scheduled')return 'scheduled';if(p.status==='problem')return 'problem';
 if(noFile)return 'file';if(a?.signedOut)return 'signin';
 if(p.status==='approved')return p.day&&p.time&&now&&`${p.day} ${p.time}`>now?'later':'hand';
 return p.day&&p.time?'review':'time';
}
export const waits=(p:Post)=>p.status==='draft'||p.status==='needs_review';
/** The time before the last move, from the app's own history of the post. */
export function timeBefore(events:readonly {action:string;detail:string;revision:number}[],p:Post):{day:string;time:string}|null{const e=events.find(x=>x.revision===p.revision&&x.action==='changed'),m=e&&/Time before: (\d{4}-\d\d-\d\d) (\d\d:\d\d)/.exec(e.detail);return m&&(m[1]!==p.day||m[2]!==p.time)?{day:m[1],time:m[2]}:null;}
export const nowIn=(zone:string)=>{try{return new Intl.DateTimeFormat('sv-SE',{timeZone:zone,dateStyle:'short',timeStyle:'short'}).format(new Date());}catch{return '';}};
export const accountOf=(s:PlannerState,p:Post)=>s.accounts.find(a=>a.id===p.account);
/** Told after a reply or news touched posts, so older cards show today's state too. */
export const PLANNER_CHANGED='girru:planner-changed';
export const plannerChanged=()=>{if(typeof window!=='undefined')window.dispatchEvent(new Event(PLANNER_CHANGED));};
