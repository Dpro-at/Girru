import {useId,useRef,useState,type KeyboardEvent} from 'react';
import {UiIcon,type UiIconName} from './ui-icons';

export type IconOption={value:string;name:string;icon:UiIconName};
/** A dropdown whose choices carry an icon, which a system menu cannot show. */
export function IconPick({label,value,options,onPick,add}:{label:string;value:string;options:IconOption[];onPick:(value:string)=>void;/** A plain "add one" button: shows the label, not a chosen value. */add?:true}){
 const id=useId(),button=useRef<HTMLButtonElement>(null),list=useRef<HTMLDivElement>(null);
 const [open,setOpen]=useState(false);
 const now=add?{value:'',name:label,icon:'plus' as const}:options.find(o=>o.value===value)??options[0];
 const rows=()=>[...(list.current?.querySelectorAll<HTMLButtonElement>('button')??[])];
 function show(){
  const box=button.current!.getBoundingClientRect(),el=list.current!;el.showPopover();
  const height=el.offsetHeight,below=innerHeight-box.bottom-12;
  el.style.minWidth=`${box.width}px`;
  el.style.left=`${Math.max(8,Math.min(box.right-el.offsetWidth,innerWidth-el.offsetWidth-8))}px`;
  el.style.top=`${height<=below?box.bottom+4:Math.max(8,box.top-height-4)}px`;
  (el.querySelector<HTMLElement>('[aria-selected="true"]')??rows()[0])?.focus();
 }
 function keys(e:KeyboardEvent){
  const all=rows(),at=all.indexOf(document.activeElement as HTMLButtonElement);
  if(e.key==='Tab')list.current?.hidePopover();
  const to=e.key==='ArrowDown'?at+1:e.key==='ArrowUp'?at-1:e.key==='Home'?0:e.key==='End'?all.length-1:null;
  if(to===null)return;
  e.preventDefault();all[(to+all.length)%all.length]?.focus();
 }
 return <span className="icon-pick">
  <button ref={button} type="button" aria-haspopup="listbox" aria-expanded={open} aria-controls={id} aria-label={add?label:`${label}: ${now?.name??''}`} onClick={()=>open?list.current?.hidePopover():show()}
   onKeyDown={e=>{if(!open&&(e.key==='ArrowDown'||e.key==='ArrowUp')){e.preventDefault();show()}}}>{now&&<UiIcon name={now.icon} size={16}/>}<span>{now?.name}</span><UiIcon name="chevron-down" size={14}/></button>
  <div ref={list} id={id} popover="auto" role="listbox" aria-label={label} onKeyDown={keys} onToggle={e=>setOpen(e.newState==='open')}>
   {options.map(o=><button key={o.value} type="button" role="option" aria-selected={o.value===value} tabIndex={-1} onClick={()=>{onPick(o.value);list.current?.hidePopover();button.current?.focus()}}>
    <UiIcon name={o.icon} size={16}/><span>{o.name}</span>{o.value===value&&<UiIcon name="check" size={14}/>}</button>)}
  </div>
 </span>;
}
