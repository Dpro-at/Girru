import {useContext,useState,useId,type ReactNode} from 'react';
import {normalizeDisplay,displayTree,COMPONENT_TYPES,safeDisplayUrl,type SpecNode} from './contract';
import {str,num,rows,record,bounded,color} from './utils';
import {SpecTable,XYChart,PieChart} from './charts';
import {Candles,Options,Portfolio,Allocation} from './finance';
import {Tabs,TabContent,Field,Choices,ActionButton,Overlay,Calendar,Carousel,Pagination,CommandSearch,Resizable,Support,DisplayHostContext,type DisplayHost} from './controls';
import {DisplayMarkdown,mdcAttributes} from './text';
import {DISPLAY_CSS,DISPLAY_CONTROL_CSS,DISPLAY_THEME_CSS} from './styles';
import {Icon,weatherIcon} from './icons';
const NOTE_ICON:Record<string,string>={info:'info',default:'info',tip:'tip',warning:'warning',important:'important',destructive:'important'};
export type {DisplayHost,DisplayAction} from './controls';
export {COMPONENT_TYPES};
export function parseSpec(text:string):SpecNode|null{const result=normalizeDisplay(text);return result.ok?displayTree(result.document):null;}
export function DisplayDocumentView({input,host={},surface='chat'}:{input:unknown;host?:DisplayHost;surface?:'chat'|'report'|'avatar'}){
 const normalized=normalizeDisplay(input);if(!normalized.ok)return <p className="display-error" role="status" data-display-error={normalized.error}>This display document is invalid or unsupported.</p>;
 return <DisplayHostContext.Provider value={{...host,readOnly:host.readOnly||surface==='report'}}><style>{DISPLAY_CSS+DISPLAY_CONTROL_CSS+DISPLAY_THEME_CSS}</style><div className="spec display-document" data-display-version="1" data-surface={surface} dir="auto"><SpecPart key={JSON.stringify(normalized.document)} node={displayTree(normalized.document)}/></div></DisplayHostContext.Provider>;
}
export function SpecView({text,host}:{text:string;host?:DisplayHost}){return <DisplayDocumentView input={text} host={host}/>;}
export function ReportSpecView({document,title,capturedAt,sourceLabel}:{document:unknown;title:string;capturedAt:string;sourceLabel:string}){return <article className="display-report"><header><h2>{title}</h2><p>Saved report · <time>{capturedAt}</time> · {sourceLabel}</p></header><DisplayDocumentView input={document} surface="report"/></article>;}
export function AvatarSpecView({document,host}:{document:unknown;host?:DisplayHost}){return <DisplayDocumentView input={document} host={host} surface="avatar"/>;}
function SpecPart({node}:{node:SpecNode}){return <Part node={node}/>;}
function Part({node:n}:{node:SpecNode}):ReactNode{
 const host=useContext(DisplayHostContext);const p=n.props,kids=n.children.map(c=><SpecPart key={c.id} node={c}/>);const gap=['sm','lg'].includes(str(p.gap))?str(p.gap):'md';
 switch(n.type){
  case 'Card':return <section className="spec-card">{str(p.title)&&<h4>{str(p.title,160)}</h4>}{str(p.description)&&<p className="spec-muted">{str(p.description)}</p>}{kids}</section>;
  case 'Stack':return <div className="spec-stack" data-dir={p.direction==='horizontal'?'h':'v'} data-gap={gap}>{kids}</div>;
  case 'Grid':return <div className="display-grid" style={{display:'grid',gap:gap==='sm'?8:gap==='lg'?24:16,gridTemplateColumns:`repeat(${Math.round(bounded(p.columns,1,6,2))},minmax(0,1fr))`}}>{kids}</div>;
  case 'Separator':return <hr className="spec-sep"/>;
  case 'Heading':{const Tag=(['h1','h2','h3','h4'].includes(str(p.level))?str(p.level):'h3') as 'h1'|'h2'|'h3'|'h4';return <Tag className="spec-h">{str(p.text,200)}</Tag>;}
  case 'Text':return <p className={p.muted===true?'spec-text spec-muted':'spec-text'} data-size={str(p.size)}>{str(p.content,8000)}</p>;
  case 'Link':{const href=safeDisplayUrl(p.href);return href?<a className="spec-link" href={href} target="_blank" rel="noopener noreferrer">{str(p.text)||href}</a>:<span>{str(p.text)||'Unavailable link'}</span>;}
  case 'Metric':return <div className="spec-metric"><span className="spec-metric-label">{str(p.label,80)}</span><strong className="spec-metric-value">{str(p.value,80)}</strong>{str(p.detail)&&<span className="spec-metric-detail" data-trend={str(p.trend)}>{str(p.detail)}</span>}</div>;
  case 'Badge':return <span className="spec-badge" data-variant={str(p.variant)}>{str(p.text,80)}</span>;
  case 'Table':return <SpecTable props={p}/>;
  case 'Callout':{const t=str(p.type)||'info';return <aside className="spec-callout spec-note" data-type={t}><span className="spec-note-icon"><Icon name={NOTE_ICON[t]??'info'}/></span><div>{str(p.title)&&<strong>{str(p.title)}</strong>}<p>{str(p.content,2000)}</p></div></aside>;}
  case 'Timeline':return <ol className="spec-timeline">{rows(p.items).slice(0,60).map((r,i)=><li key={i} data-status={str(r.status)}><span className="spec-tl-dot"/><div className="spec-tl-body"><div className="spec-tl-head"><strong>{str(r.title)}</strong>{str(r.date)&&<time>{str(r.date)}</time>}</div>{str(r.description)&&<p>{str(r.description,1000)}</p>}</div></li>)}</ol>;
  case 'Accordion':return <section className="spec-accordion">{rows(p.items).map((r,i)=><details key={i}><summary>{str(r.title)}</summary><p>{str(r.content,2000)}</p></details>)}</section>;
  case 'BarChart':case 'LineChart':case 'AreaChart':return <XYChart kind={n.type} props={p}/>;
  case 'PieChart':return <PieChart props={p}/>;
  case 'StockCandlestickChart':return <Candles p={p}/>;
  case 'OptionsChainTable':return <Options p={p}/>;
  case 'PortfolioPerformanceChart':return <Portfolio p={p}/>;
  case 'AssetAllocationPie':return <Allocation p={p}/>;
  case 'Tabs':return <Tabs p={p}>{kids}</Tabs>;
  case 'TabContent':return <TabContent p={p}>{kids}</TabContent>;
  case 'Button':return <ActionButton id={n.id} type={n.type} p={p}/>;
  case 'ProgressBar':{const max=num(p.max)??100,value=max>0?Math.max(0,Math.min(100,(num(p.value)??0)/max*100)):0;return <div className="spec-progress"><div className="spec-progress-head"><span>{str(p.label)}</span>{p.showPercent!==false&&<span>{Math.round(value)}%</span>}</div><div className="spec-progress-track" role="progressbar" aria-label={str(p.label)||'Progress'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}><i data-color={str(p.color)} style={{inlineSize:`${value}%`}}/></div></div>;}
  case 'Alert':{const t=str(p.variant)||'default';return <aside role="note" className="spec-callout spec-note" data-type={t}><span className="spec-note-icon"><Icon name={NOTE_ICON[t]??'info'}/></span><div><strong>{str(p.title)}</strong><p>{str(p.description)}</p></div></aside>;}
  case 'UserCard':return <section className="display-user spec-user" data-size={str(p.size)}>{safeDisplayUrl(p.src)&&host.renderMedia?host.renderMedia(safeDisplayUrl(p.src)!,str(p.name)):<span className="display-initials" aria-hidden="true">{str(p.name).split(/\s+/).map(w=>w[0]).join('').slice(0,2).toUpperCase()}</span>}<div><strong>{str(p.name)}</strong>{str(p.role)&&<p>{str(p.role)}</p>}{str(p.email)&&<span>{str(p.email)}</span>}</div>{str(p.src)&&!host.renderMedia&&<small>External portrait not loaded without a media adapter.</small>}</section>;
  case 'SwitchRow':case 'ToggleButton':case 'InputField':case 'SelectField':case 'TextArea':case 'SliderRow':return <Field kind={n.type} p={p}/>;
  case 'CheckboxList':case 'RadioGroup':case 'ToggleGroup':return <Choices kind={n.type} p={p}/>;
  case 'SkeletonBlock':return <div role="status" aria-label="Loading display"><span className="sr-only">Loading display</span>{Array.from({length:Math.round(bounded(p.lines,1,8,3))},(_,i)=><div key={i} className="display-skeleton" data-kind={str(p.type)}/>)}</div>;
  case 'CalendarView':return <Calendar p={p}/>;
  case 'CollapsibleSection':return <details className="spec-collapse" open={p.defaultOpen===true||undefined}><summary>{str(p.title)}</summary>{kids}</details>;
  case 'ScrollBox':return <div className="spec-scroll" style={{overflow:'auto',maxHeight:bounded(p.maxHeight,80,600,300)}}>{kids}</div>;
  case 'TooltipText':return <span title={str(p.tooltip)} className={p.muted===true?'spec-tip-text spec-muted':'spec-tip-text'} tabIndex={0}>{str(p.text)}</span>;
  case 'Breadcrumb':return <nav aria-label="Breadcrumb"><ol className="display-breadcrumb">{rows(p.items).map((r,i)=>{const href=safeDisplayUrl(r.href);return <li key={i}>{href?<a href={href} target="_blank" rel="noopener noreferrer">{str(r.label)}</a>:str(r.label)}</li>;})}</ol></nav>;
  case 'PaginationBar':return <Pagination p={p}/>;
  case 'Carousel':return <Carousel p={p}/>;
  case 'HoverCard':return <details className="spec-hover"><summary>{str(p.triggerText)||'Details'}</summary><div className="spec-hover-card"><strong>{str(p.title)}</strong><p>{str(p.description)}</p></div></details>;
  case 'OTPDisplay':return <Otp p={p}/>;
  case 'SidePanel':case 'DrawerCard':case 'DialogCard':case 'AlertDialogCard':return <Overlay kind={n.type} id={n.id} p={p}>{kids}</Overlay>;
  case 'DropdownList':return <details className="spec-menu"><summary>{str(p.label)||'Options'}<Icon name="down" size={14}/></summary><ul>{rows(p.items).map((r,i)=><li key={i} data-sep={r.separator===true||undefined} aria-disabled={r.disabled===true||undefined}><span>{str(r.label)}</span>{str(r.shortcut)&&<kbd>{str(r.shortcut)}</kbd>}</li>)}</ul></details>;
  case 'CommandSearch':return <CommandSearch p={p}/>;
  case 'ResizablePanel':return <Resizable p={p}>{kids}</Resizable>;
  case 'AspectBox':return <div className="spec-aspect" style={{aspectRatio:String(bounded(p.ratio,.25,4,16/9)),backgroundColor:color(p.bg,'transparent'),overflow:'auto'}}><span>{str(p.label)}</span>{kids}</div>;
  case 'JsonViewer':return <details className="spec-json" open={p.defaultExpanded===true||undefined}><summary>{str(p.title)||'JSON data'}</summary><pre style={{maxHeight:bounded(p.maxHeight,80,600,300),overflow:'auto'}}>{JSON.stringify(p.data,null,2)}</pre></details>;
  case 'MarkdownBlock':return <DisplayMarkdown text={str(p.content,8000)}/>;
  case 'MDCBlock':return <Mdc text={str(p.content,8000)}/>;
  case 'AvatarCard':return <AvatarCard p={p} content={host.avatar}/>;
  case 'SupportChatBlock':case 'AgentSupportPortal':return <Support type={n.type} id={n.id} p={p}/>;
  case 'AudioPlayer':{const file=safeAudioFile(p.file),title=str(p.title)||(file?file.split('/').pop()!:'Audio');return <section className="display-audio" aria-label={'Audio: '+title}><strong dir="auto">{title}</strong>{str(p.artist)&&<span dir="auto">{str(p.artist)}</span>}{file&&host.renderAudio?host.renderAudio(file,title):<small>{file?'Audio plays inside Girru chats only.':'Audio plays from a file in this chat\u2019s folder (mp3, wav or m4a).'}</small>}</section>;}
  case 'WeatherCard':return <section className="display-weather spec-weather" data-size={str(p.size)}><div className="spec-weather-main"><span className="spec-weather-icon"><Icon name={weatherIcon(str(p.condition))} size={34}/></span><div><strong>{str(p.location)}</strong><span className="spec-weather-temp">{str(p.temperature)}°{str(p.unit)}</span><span className="spec-muted">{str(p.condition)}</span></div></div><p className="spec-weather-facts"><span><Icon name="drop" size={13}/>Humidity {str(p.humidity)}%</span><span><Icon name="wind" size={13}/>Wind {str(p.wind)}</span>{p.feelsLike!=null&&<span>Feels like {str(p.feelsLike)}°</span>}</p>{rows(p.forecast).length>0&&<ul className="spec-forecast">{rows(p.forecast).map((r,i)=><li key={i}><span>{str(r.day)}</span><Icon name={weatherIcon(str(r.condition))} size={14}/><span>{str(r.low)}°–{str(r.high)}°</span></li>)}</ul>}</section>;
  case 'GifCard':{const id=safeGifId(p.id),title=str(p.title,120)||'GIF';return <figure className="spec-gif" aria-label={'GIF: '+title}>{id&&host.renderGif?host.renderGif(id,title):<span className="spec-gif-none">{title}</span>}<figcaption>Powered by GIPHY</figcaption></figure>;}
  case 'PlannerPosts':{const ids=safePostIds(p.ids);return ids.length&&host.renderPosts?<>{host.renderPosts(ids)}</>:<p className="spec-muted">Posts show in a Girru chat with the Content Planner app.</p>;}
  default:return <aside role="status" className="display-unsupported">Unsupported component: {n.type}</aside>;
 }
}
function Otp({p}:{p:Record<string,unknown>}){const [value,setValue]=useState(str(p.code)),id=useId();return <label className="display-field spec-otp" htmlFor={id}>{str(p.label)||'Code display'}<input id={id} inputMode="numeric" autoComplete="off" value={value} maxLength={bounded(p.length,1,12,6)} placeholder={str(p.placeholder)} onChange={e=>setValue(e.target.value.replace(/\D/g,''))}/><small>This display does not verify a code or grant approval.</small></label>;}
function Mdc({text}:{text:string}){
 const lines=text.split('\n').slice(0,100);return <div>{lines.map((line,i)=>{const match=/^::([A-Za-z]+)\{(.*)\}$/.exec(line.trim());if(!match)return line.trim()==='::'?null:<DisplayMarkdown key={i} text={line}/>;
  if(['MDCBlock','MarkdownBlock','Tabs','TabContent'].includes(match[1]))return <p key={i}>Unsupported nested directive: {match[1]}</p>;
  try{const input={root:'mdc',elements:{mdc:{type:match[1],props:mdcAttributes(match[2]),children:[]}}};const result=normalizeDisplay(input);return result.ok?<SpecPart key={i} node={displayTree(result.document)}/>:<p key={i}>Invalid component directive.</p>;}catch{return <p key={i}>Invalid component directive.</p>;}
 })}</div>;
}

function AvatarCard({p,content}:{p:Record<string,unknown>;content?:ReactNode}){const [hidden,setHidden]=useState(false);if(hidden)return <button type="button" onClick={()=>setHidden(false)}>Show avatar card</button>;return <section className="spec-card spec-empty" data-size={str(p.size)}><strong>{str(p.title)||'Avatar'}</strong>{content??<p>No avatar attached to this view.</p>}{p.removable===true&&<button type="button" onClick={()=>setHidden(true)}>Hide avatar card</button>}</section>;}
/** GIF-01: a GIPHY id is letters and digits only; anything else is not drawn. */
/** At most 60 well-formed post ids, each once. */
export function safePostIds(value:unknown):string[]{return Array.isArray(value)?[...new Set(value.filter((x):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(x)))].slice(0,60):[];}
export function safeGifId(value:unknown):string|null{return typeof value==='string'&&/^[A-Za-z0-9]{4,64}$/.test(value)?value:null;}
/** CHAT-TIDY-01: an audio file inside the chat's folder — a relative path to mp3, wav or m4a, nothing that climbs out. */
export function safeAudioFile(value:unknown):string|null{
 if(typeof value!=='string'||!value||value.length>512||/[\u0000-\u001f\\]/.test(value)||value.startsWith('/')||/^[a-z][a-z0-9+.-]*:/i.test(value))return null;
 const parts=value.split('/');if(parts.some(x=>!x||x==='.'||x==='..'))return null;
 return /\.(mp3|wav|m4a)$/i.test(value)?value:null;
}
