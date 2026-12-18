import {useEffect,useRef,useState} from 'react';
import {UiIcon} from './ui-icons';
import { tr } from './i18n';

/** CAPTURE-01 (CAP1): what a picture takes. */
export type CaptureKind='visible'|'full'|'part';
export type CaptureDone={name:string;copied:boolean;thumb?:string};

/**
 * CAP1: the Capture icon in the Browser toolbar and its menu. The first choice is the default and also runs on
 * ⌘⇧S. Recording and the Captures place join this menu when they are built (CAP3, CAP4).
 */
export function BrowserCaptureMenu({disabled,onCapture}:{disabled:boolean;onCapture:(kind:CaptureKind)=>void}){
 const root=useRef<HTMLDetailsElement>(null);
 useEffect(()=>{const close=(e:PointerEvent)=>{if(root.current?.open&&!root.current.contains(e.target as Node))root.current.open=false;};document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close);},[]);
 const pick=(kind:CaptureKind)=>{if(root.current)root.current.open=false;onCapture(kind);};
 const rows:[CaptureKind,string,string?][]=[['visible',tr('browser.pictureOfWhatYouSee'),'⌘⇧S'],['full',tr('browser.pictureOfTheWholePage')],['part',tr('browser.pickAPartOfThePage')]];
 return <details ref={root} className="browser-device browser-capture" onKeyDown={e=>{if(e.key==='Escape'&&root.current?.open){e.stopPropagation();root.current.open=false;root.current.querySelector('summary')?.focus();}}}>
  <summary className="tool" aria-label={tr('browser.capture')} title={tr('browser.captureS')} aria-disabled={disabled} onClick={e=>{if(disabled)e.preventDefault();}}><UiIcon name="capture" size={16}/></summary>
  <div className="browser-device-panel browser-capture-panel" role="menu" aria-label={tr('browser.capture')}>
   {rows.map(([kind,label,keys])=><button key={kind} role="menuitem" className="browser-device-option" onClick={()=>pick(kind)}><span>{label}</span>{keys&&<kbd>{keys}</kbd>}</button>)}
  </div>
 </details>;
}

/**
 * CAP2: after a capture. No dialog: a small notice with the picture, gone after 6 s, and it stays while the pointer
 * is on it. The picture is already saved in Captures and copied. Undo (⌘Z) removes it.
 */
export function CaptureNotice({capture,onShow,onUndo,onDone}:{capture:CaptureDone&{id:number};onShow:()=>void;onUndo:()=>void;onDone:()=>void}){
 const [hover,setHover]=useState(false);
 useEffect(()=>{if(hover)return;const t=setTimeout(onDone,6000);return()=>clearTimeout(t);},[capture.id,hover]);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{const el=e.target as HTMLElement|null;if(!(e.metaKey||e.ctrlKey)||e.shiftKey||e.altKey||e.key.toLowerCase()!=='z'||el?.closest?.('input,textarea,[contenteditable="true"]'))return;e.preventDefault();onUndo();};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[capture.id]);
 return <div className="dk-notice browser-capture-notice" role="status" aria-label={tr('browser.captureSaved')} onPointerEnter={()=>setHover(true)} onPointerLeave={()=>setHover(false)}>
  {capture.thumb&&<img src={capture.thumb} alt="" width={48} height={32}/>}
  <span dir="auto" title={capture.name}>{capture.copied?tr('browser.pictureSavedInCapturesAndCopied'):tr('browser.pictureSavedInCaptures')}</span>
  <button type="button" className="tool" aria-label={tr('browser.showInFolder')} title={tr('browser.showInFolder')} onClick={onShow}><UiIcon name="folder" size={14}/></button>
  <button type="button" className="tool" aria-label={tr('browser.undoZ')} title={tr('browser.undoZRemovesThisCapture')} onClick={onUndo}><UiIcon name="undo" size={14}/></button>
 </div>;
}
