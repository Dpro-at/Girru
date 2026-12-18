import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {tr} from './i18n';

type Tone='ok'|'busy'|'needs'|'down';
/** The worst state among the rows: read from the rows' own marks, so each row keeps its own logic. */
function toneOf(el:HTMLElement):{tone:Tone;tip:string}{
 // The row the mark sits in gives the words (a count badge alone says only a number).
 const pick=(sel:string)=>{const x=el.querySelector<HTMLElement>(sel);return x?(x.closest<HTMLElement>('.status-item')??x):null;};
 const down=pick('.team-company-away,.footer-online.is-err,[data-light="down"]');
 if(down)return {tone:'down',tip:down.getAttribute('title')||down.textContent||''};
 const needs=pick('.dk-badge-pill,.helper-pill[data-state="needs-you"],.footer-online.is-warn,[data-light="needs"]');
 if(needs)return {tone:'needs',tip:needs.getAttribute('title')||needs.textContent||''};
 const busy=pick('.helper-pill[data-state="working"],.footer-online.is-wait,[data-light="busy"]');
 if(busy)return {tone:'busy',tip:busy.getAttribute('title')||busy.textContent||''};
 return {tone:'ok',tip:''};
}

/**
 * FOOTER-FULL-01 (board F3): one status light in the footer in place of the dot and the status chips. Hover says the
 * worst state in one line; a click opens Status with each row (connection, Mind's reach, memory helper, computers,
 * online copy, company), and each row opens its own place. Green when all is well, amber while something needs the
 * owner, red when something is down. The rows stay mounted while closed, so their own checks keep running.
 */
export function FooterStatusLight({connected,children}:{connected:ReactNode;children:ReactNode}){
 const [open,setOpen]=useState(false),[pos,setPos]=useState<{bottom:number;right:number}|null>(null),[state,setState]=useState<{tone:Tone;tip:string}>({tone:'ok',tip:''});
 const panel=useRef<HTMLDivElement>(null),button=useRef<HTMLButtonElement>(null);
 useLayoutEffect(()=>{const el=panel.current;if(!el)return;const read=()=>setState(s=>{const n=toneOf(el);return n.tone===s.tone&&n.tip===s.tip?s:n;});read();
  const mo=new MutationObserver(read);mo.observe(el,{subtree:true,childList:true,attributes:true,characterData:true});return()=>mo.disconnect();},[]);
 useEffect(()=>{if(!open)return;
  const out=(e:Event)=>{const t=e.target as Node;if(!panel.current?.contains(t)&&!button.current?.contains(t)&&!(t as HTMLElement).closest?.('.popover,[role="dialog"]'))setOpen(false);};
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){setOpen(false);button.current?.focus();}};
  window.addEventListener('mousedown',out,true);window.addEventListener('keydown',key);return()=>{window.removeEventListener('mousedown',out,true);window.removeEventListener('keydown',key);};},[open]);
 const word=state.tone==='ok'?tr('shell.allIsWell'):state.tip;
 return <span className="footer-light-anchor">
  <button type="button" ref={button} className="status-item footer-light" data-tone={state.tone} aria-haspopup="dialog" aria-expanded={open} aria-label={tr('shell.statusLight',{state:word})} title={word} onClick={()=>{const r=button.current?.getBoundingClientRect();if(r)setPos({bottom:window.innerHeight-r.top+8,right:Math.max(8,window.innerWidth-r.right-8)});setOpen(o=>!o);}}>
   <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="4"/></svg>
  </button>
  <div ref={panel} className="dk-menu footer-light-panel" role="dialog" aria-label={tr('shell.status')} hidden={!open} style={pos?{insetBlockEnd:pos.bottom,right:pos.right}:undefined} onClick={e=>{if((e.target as HTMLElement).closest('button'))setOpen(false);}}>
   <p className="footer-light-title">{tr('shell.status')}</p>
   {connected}
   {children}
  </div>
 </span>;
}
