import {useState} from 'react';
import {rows,str,num,bounded,record} from './utils';
import {SpecTable,XYChart,PieChart,niceTicks} from './charts';
/** Short readable numbers: no float noise, compact for large values. */
export function fmtNum(v:unknown,digits=2):string{const n=num(v);if(n===null)return str(v);if(Math.abs(n)>=100000)return Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(n);return Intl.NumberFormat('en',{maximumFractionDigits:digits}).format(n);}
export function Candles({p}:{p:Record<string,unknown>}){
 const [table,setTable]=useState(false);const data=rows(p.data).filter(r=>['open','high','low','close'].every(k=>num(r[k])!==null)&&Number(r.high)>=Math.max(Number(r.open),Number(r.close))&&Number(r.low)<=Math.min(Number(r.open),Number(r.close))).slice(0,60);
 if(!data.length)return <p role="status">No valid OHLC data available.</p>;
 if(data.some(r=>['open','high','low','close'].some(k=>Math.abs(Number(r[k]))>1e15)))return <p role="status">OHLC values exceed the supported numeric range.</p>;
 const showVolume=p.showVolume!==false,W=560,L=48,R=10,T=10,priceBottom=showVolume?168:200,H=232;
 const min=Math.min(...data.map(r=>Number(r.low))),max=Math.max(...data.map(r=>Number(r.high))),pad=(max-min||1)*.06,lo=min-pad,hi=max+pad,span=hi-lo,step=(W-L-R)/data.length,y=(v:number)=>T+(hi-v)/span*(priceBottom-T),volume=Math.max(1,...data.map(r=>num(r.volume)??0));
 const ticks=niceTicks(lo,hi).filter(t=>t>=lo&&t<=hi),every=Math.ceil(data.length/6),last=data[data.length-1],first=data[0],change=(Number(last.close)-Number(first.open))/Number(first.open)*100;
 return <figure className="spec-chart spec-candles"><figcaption><span>{str(p.symbol)}{str(p.timeframe)&&<span className="spec-muted"> · {str(p.timeframe)}</span>}<span className="spec-chart-value"> {fmtNum(last.close)}</span><span className="spec-change" data-trend={change>=0?'up':'down'}> {change>=0?'+':''}{fmtNum(change)}%</span></span><button type="button" className="link-button" onClick={()=>setTable(!table)} aria-pressed={table}>{table?'Chart':'Table'}</button></figcaption>
  {table?<SpecTable props={{data}}/>:<svg viewBox={`0 0 ${W} ${H}`} className="spec-svg" role="img" aria-label={str(p.symbol)+' OHLC candlestick chart'} style={{height:bounded(p.height,120,600,260)}}>
   {ticks.map(t=><g key={t}><line x1={L} x2={W-R} y1={y(t)} y2={y(t)} className="spec-gridline"/><text x={L-6} y={y(t)+3} className="spec-tick" textAnchor="end">{fmtNum(t)}</text></g>)}
   {data.map((r,i)=>{const x=L+i*step+step/2,up=Number(r.close)>=Number(r.open),bw=Math.max(2,Math.min(14,step*.55));return <g key={i} className={up?'spec-up':'spec-down'}><title>{`${str(r.timestamp)}: open ${fmtNum(r.open)}, high ${fmtNum(r.high)}, low ${fmtNum(r.low)}, close ${fmtNum(r.close)}`}</title><line x1={x} x2={x} y1={y(Number(r.high))} y2={y(Number(r.low))} className="spec-wick"/><rect x={x-bw/2} y={y(Math.max(Number(r.open),Number(r.close)))} width={bw} height={Math.max(1,Math.abs(y(Number(r.open))-y(Number(r.close))))} rx={1.5} className="spec-body"/>{showVolume&&<rect x={x-bw/2} y={H-20-Math.max(0,num(r.volume)??0)/volume*30} width={bw} height={Math.max(0,num(r.volume)??0)/volume*30} className="spec-vol"/>}{i%every===0&&<text x={x} y={H-4} className="spec-tick" textAnchor="middle">{str(r.timestamp).slice(5,10)||str(r.timestamp)}</text>}</g>;})}
  </svg>}</figure>;
}
export function Options({p}:{p:Record<string,unknown>}){
 const data=rows(p.chains);const price=num(p.currentPrice),nearest=price===null?null:data.map(r=>num(r.strike)).filter((v):v is number=>v!==null).sort((a,b)=>Math.abs(a-price)-Math.abs(b-price))[0];
 const cell=(k:string,v:unknown)=>k==='iv'&&num(v)!==null?fmtNum(Number(v)*100,1)+'%':k==='volume'?fmtNum(v,0):fmtNum(v);
 return <figure className="spec-chart spec-options"><figcaption><span>{str(p.symbol)} options<span className="spec-muted"> · {str(p.expirationDate)}{price!==null?' · price '+fmtNum(price):''}</span></span></figcaption><div className="spec-table-wrap" style={{maxHeight:bounded(p.height,120,600,400)}}><table className="spec-table"><thead><tr><th colSpan={5} className="spec-side">Calls</th><th/><th colSpan={5} className="spec-side">Puts</th></tr><tr>{['Bid','Ask','Volume','IV','Delta'].map(x=><th key={'c'+x} data-num>{x}</th>)}<th className="spec-strike">Strike</th>{['Bid','Ask','Volume','IV','Delta'].map(x=><th key={'p'+x} data-num>{x}</th>)}</tr></thead><tbody>{data.map((r,i)=>{const calls=record(r.calls)?r.calls:{},puts=record(r.puts)?r.puts:{};return <tr key={i} data-selected={p.highlightATM!==false&&num(r.strike)===nearest||undefined}>{['bid','ask','volume','iv','delta'].map(k=><td key={'c'+k} data-num>{cell(k,calls[k])}</td>)}<th className="spec-strike">{fmtNum(r.strike)}</th>{['bid','ask','volume','iv','delta'].map(k=><td key={'p'+k} data-num>{cell(k,puts[k])}</td>)}</tr>;})}</tbody></table>{!data.length&&<p>No options data available.</p>}</div></figure>;
}
export function Portfolio({p}:{p:Record<string,unknown>}){
 const [table,setTable]=useState(false);const data=rows(p.data).filter(r=>num(r.portfolioValue)!==null).slice(0,60),initial=num(data[0]?.portfolioValue),benchmark=num(data[0]?.benchmarkValue);
 if(!data.length||initial===null||initial<=0)return <p role="status">A positive initial portfolio value is required for return comparison.</p>;
 let peak=initial;const points=data.map(r=>{const value=Number(r.portfolioValue);peak=Math.max(peak,value);return {date:str(r.date),portfolio:(value-initial)/initial*100,benchmark:p.showBenchmark!==false&&benchmark!==null&&benchmark>0&&num(r.benchmarkValue)!==null?(Number(r.benchmarkValue)-benchmark)/benchmark*100:null,drawdown:(value-peak)/peak*100};});
 if(points.some(r=>[r.portfolio,r.benchmark,r.drawdown].some(v=>v!==null&&(!Number.isFinite(v)||Math.abs(v)>1e15))))return <p role="status">Return data exceeds the supported numeric range.</p>;
 const W=560,H=220,L=44,R=12,T=12,B=28,values=points.flatMap(r=>[r.portfolio,...(r.benchmark!==null?[r.benchmark]:[])]),low=Math.min(0,...values),high=Math.max(0,...values),span=high-low||1,x=(i:number)=>L+i*(W-L-R)/Math.max(1,points.length-1),y=(v:number)=>T+(high-v)/span*(H-T-B);
 const path=(key:'portfolio'|'benchmark')=>{let previous=false;return points.map((r,i)=>{const value=r[key];if(value===null){previous=false;return '';}const command=previous?'L':'M';previous=true;return command+x(i).toFixed(1)+','+y(value).toFixed(1);}).join(' ');};
 const hasBench=p.showBenchmark!==false&&points.some(r=>r.benchmark!==null),lastP=points[points.length-1],every=Math.ceil(points.length/6);
 return <figure className="spec-chart spec-portfolio"><figcaption><span>Portfolio return<span className="spec-change" data-trend={lastP.portfolio>=0?'up':'down'}> {lastP.portfolio>=0?'+':''}{fmtNum(lastP.portfolio,1)}%</span></span><button type="button" className="link-button" onClick={()=>setTable(!table)} aria-pressed={table}>{table?'Chart':'Table'}</button></figcaption>
  {table?<SpecTable props={{data:points}}/>:<svg viewBox={`0 0 ${W} ${H}`} className="spec-svg" role="img" aria-label="Portfolio and benchmark percentage returns" style={{height:bounded(p.height,120,600,240)}}>
   {niceTicks(low,high).map(t=><g key={t}><line x1={L} x2={W-R} y1={y(t)} y2={y(t)} className={t===0?'spec-axis':'spec-gridline'}/><text x={L-6} y={y(t)+3} className="spec-tick" textAnchor="end">{fmtNum(t,1)}%</text></g>)}
   {points.map((r,i)=>i%every===0&&<text key={i} x={x(i)} y={H-8} className="spec-tick" textAnchor="middle">{r.date.slice(0,7)}</text>)}
   {hasBench&&<path d={path('benchmark')} className="spec-line spec-line-2"/>}<path d={path('portfolio')} className="spec-line"/>
  </svg>}
  <ul className="spec-legend spec-legend-row"><li><i className="spec-swatch" aria-hidden="true"/>Portfolio</li>{hasBench&&<li><i className="spec-swatch spec-swatch-2" aria-hidden="true"/>{str(p.benchmarkName)||'Benchmark'}</li>}</ul>
  {p.showDrawdown===true&&<XYChart kind="AreaChart" props={{title:'Drawdown (%)',data:points,xKey:'date',yKey:'drawdown'}}/>}</figure>;
}
export function Allocation({p}:{p:Record<string,unknown>}){
 const holdings=rows(p.holdings),hasPercent=holdings.length>0&&holdings.every(r=>num(r.percentage)!==null&&Number(r.percentage)>=0);
 const sum=hasPercent?holdings.reduce((v,r)=>v+Number(r.percentage),0):null;
 if(sum!==null&&(!Number.isFinite(sum)||Math.abs(sum-100)>.05))return <p role="status">Supplied allocation percentages must total 100.</p>;
 const data=holdings.map(r=>({name:str(r.name)||str(r.symbol),value:hasPercent?Number(r.percentage):num(r.value)??0}));
 return <PieChart props={{title:'Asset allocation',data,nameKey:'name',valueKey:'value',height:p.height,interactive:p.interactive,showPercentages:p.showPercentages}}/>;
}
