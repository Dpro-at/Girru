import {useEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {UiIcon} from './ui-icons';
import type {UiIconName} from './ui-icons';
import {PLATFORM_LOGOS} from './content-planner-logos';
import type {Account,AccountType,Format,Status,Works} from './content-planner-data';
import {tr} from './i18n';

export const statusIcon:Record<Status,UiIconName>={draft:'pencil',needs_review:'eye',approved:'check',scheduled:'clock',published:'globe',problem:'alert'};
export const statusName=(s:Status)=>({draft:tr('content-planner.draft'),needs_review:tr('content-planner.needsReview'),approved:tr('content-planner.approvedYouPostIt'),scheduled:tr('content-planner.scheduled'),published:tr('content-planner.published'),problem:tr('content-planner.checkFirst')})[s];
export const formatIcon:Record<Format,UiIconName>={text:'file',image:'image','short-video':'device-phone','long-video':'film',carousel:'layers',story:'stories',link:'link'};
export const formatName=(f:Format)=>({text:tr('content-planner.textPost'),image:tr('content-planner.image'),'short-video':tr('content-planner.shortVideo'),'long-video':tr('content-planner.longVideo'),carousel:tr('content-planner.carousel'),story:tr('content-planner.story'),link:tr('content-planner.link')})[f];
export const typeIcon:Record<AccountType,UiIconName>={profile:'person',page:'file',group:'users',channel:'film'};
export const typeName=(t:AccountType)=>({profile:tr('content-planner.profile'),page:tr('content-planner.page'),group:tr('content-planner.group'),channel:tr('content-planner.channel')})[t];
export const worksIcon:Record<Works,UiIconName>={yes:'check',no:'close',unknown:'info'};
export const worksName=(w:Works)=>({yes:tr('content-planner.yes'),no:tr('content-planner.no'),unknown:tr('content-planner.notChecked')})[w];

export function Logo({platform,size=18}:{platform:string;size?:number}){const src=PLATFORM_LOGOS[platform];return <span className="cplan-logo" style={{inlineSize:size,blockSize:size}} aria-hidden="true">{src?<img src={src} alt="" style={{inlineSize:Math.round(size*.74),blockSize:Math.round(size*.74)}}/>:<UiIcon name="globe" size={Math.round(size*.72)}/>}</span>;}
export const Chip=({status}:{status:Status})=><span className="cplan-chip" data-status={status}><UiIcon name={statusIcon[status]} size={12}/>{statusName(status)}</span>;
export const WorksMark=({value}:{value:Works})=><span className="cplan-works" data-works={value}><UiIcon name={worksIcon[value]} size={13}/>{worksName(value)}</span>;
export function Field({label,children,wide}:{label:string;children:ReactNode;wide?:boolean}){return <label className="cplan-field" data-wide={wide||undefined}><span>{label}</span>{children}</label>;}
/** A choice where every option has its icon. */
export function Choice<T extends string>({label,value,options,onChange}:{label:string;value:T;options:readonly {id:T;name:string;icon?:UiIconName;mark?:ReactNode}[];onChange:(v:T)=>void}){return <div className="cplan-choice" role="radiogroup" aria-label={label}>{options.map(o=><button key={o.id} type="button" role="radio" aria-checked={value===o.id} onClick={()=>onChange(o.id)}>{o.mark??(o.icon&&<UiIcon name={o.icon} size={15}/>)}<span>{o.name}</span></button>)}</div>;}
/** Saves by itself when the person leaves the field. */
export function AutoField({label,value,lines,placeholder,onSave,wide}:{label:string;value:string;lines?:number;placeholder?:string;onSave:(v:string)=>void;wide?:boolean}){
 const [text,setText]=useState(value),editing=useRef(false),latest=useRef(value);latest.current=text;const save=useRef(onSave);save.current=onSave;const saved=useRef(value);
 useEffect(()=>{if(!editing.current){setText(value);saved.current=value;}},[value]);
 const done=()=>{editing.current=false;if(latest.current!==saved.current){saved.current=latest.current;save.current(latest.current);}};
 useEffect(()=>()=>{if(editing.current&&latest.current!==saved.current)save.current(latest.current);},[]);
 const props={value:text,placeholder,dir:'auto' as const,onFocus:()=>{editing.current=true;},onBlur:done,onChange:(e:{target:{value:string}})=>setText(e.target.value)};
 return <Field label={label} wide={wide}>{lines?<textarea rows={lines} {...props}/>:<input {...props} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}/>}</Field>;
}
/** The handle, only when it says more than the name. */
export const accountMore=(a:Account)=>{const l=accountLine(a);return l.replace(/^@/,'').toLowerCase()===a.name.toLowerCase()?'':l;};
export const accountLine=(a:Account)=>a.handle||a.url.replace(/^https?:\/\/(www\.)?/,'');
export async function copyText(text:string){try{await navigator.clipboard.writeText(text);return true;}catch{return false;}}
