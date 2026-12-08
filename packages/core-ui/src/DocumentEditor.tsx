import {useEffect,useRef,useState} from 'react';
import {UiIcon} from './ui-icons';
import {applyHunk,hunkLabel,lineHunks,type Hunk} from './line-diff';
import { tr, trn } from './i18n';
export type EditorFile={id:string;name:string;content:string;readOnly?:boolean};
type Props={title:string;files:EditorFile[];onChange:(id:string,text:string)=>void;onClose:()=>void;maxLength?:number;inline?:boolean;onSave?:()=>void;saveLabel?:string;note?:string;message?:string;
 /** MEM-READ-01 MR4: a notice under the header (e.g. changed while you edit), extra controls in the bottom bar (importance), and how plain runs show in the preview (lock chips). */
 banner?:React.ReactNode;footer?:React.ReactNode;leaf?:(text:string,key:string)=>React.ReactNode;
 /** MEM-READ-01 MR5: Ask an agent (⌘J). The agent proposes; the owner accepts or discards each change; nothing is saved by it. */
 ask?:AskAgent};
export type AskAgent={agents:{id:string;name:string}[];agentId?:string;run:(agentId:string,request:string,text:string)=>Promise<{text:string;note:string}|{error:string}>};
/** Shared local-draft editor. Saving a draft never publishes it to agents. `inline` shows it inside a page instead of a window of its own.
 * `onSave` (CH6 Change the task…): the header offers Cancel and a Save button (also ⌘S); `note` replaces the draft wording. */
export function DocumentEditor({title,files,onChange,onClose,maxLength=30000,inline=false,onSave,saveLabel=tr('files.save'),note,message,banner,footer,leaf,ask}:Props){
 const [asking,setAsking]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLDivElement>(null),sourcePane=useRef<HTMLDivElement>(null),findInput=useRef<HTMLInputElement>(null);
 const [fileId,setFileId]=useState(files[0]?.id??''),[mode,setMode]=useState<'split'|'source'|'preview'>(inline?'preview':'split'),[finding,setFinding]=useState(false),[query,setQuery]=useState(''),[replacement,setReplacement]=useState(''),[notice,setNotice]=useState('');
 const findPosition=useRef(-1);
 useEffect(()=>{const media=window.matchMedia('(max-width: 950px)');const changed=()=>{if(media.matches)setMode(m=>m==='split'?'source':m);};changed();media.addEventListener('change',changed);return()=>media.removeEventListener('change',changed);},[]);
 useEffect(()=>{findPosition.current=-1;},[query,fileId]);
 const [,redraw]=useState(0),histories=useRef(new Map<string,{items:string[];index:number}>());
 const file=files.find(f=>f.id===fileId)??files[0];
 const text=file?.content??'',lines=text.split('\n');
 function history(){let h=histories.current.get(fileId);if(!h){h={items:[text],index:0};histories.current.set(fileId,h);}return h;}
 useEffect(()=>{if(inline)return;const node=dialog.current;node?.showModal();return()=>{node?.close();};},[inline]);
 useEffect(()=>{if(input.current)input.current.textContent=text;},[file?.id]);
 function replaceText(value:string,record=true){if(!file||file.readOnly)return;if(value.length>maxLength){if(input.current)input.current.textContent=text;setNotice(tr('files.documentLimitCharacters', { maxLength2: String(maxLength.toLocaleString()) }));return;}if(record){const h=history();h.items=h.items.slice(0,h.index+1);h.items.push(value);if(h.items.length>100)h.items.shift();h.index=h.items.length-1;}onChange(file.id,value);if(input.current&&input.current.innerText!==value)input.current.textContent=value;setNotice(onSave?'':tr('files.draftSavedNotPublished'));redraw(n=>n+1);}
 function undo(redo=false){const h=history(),next=h.index+(redo?1:-1);if(next<0||next>=h.items.length)return;h.index=next;replaceText(h.items[next],false);}
 function insert(value:string){if(!input.current||file?.readOnly)return;const selection=window.getSelection();if(!selection?.rangeCount)return;const range=selection.getRangeAt(0);if(!input.current.contains(range.commonAncestorContainer))return;range.deleteContents();const node=document.createTextNode(value);range.insertNode(node);range.setStartAfter(node);range.collapse(true);selection.removeAllRanges();selection.addRange(range);replaceText(input.current.innerText);}
 function findNext(direction=1){
  const node=input.current;if(!node||!query)return;setMode(m=>m==='preview'?'source':m);
  if(node.textContent!==text)node.textContent=text;
  const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT),nodes:Text[]=[];let current:Node|null;
  while((current=walker.nextNode()))nodes.push(current as Text);
  const source=nodes.map(n=>n.data).join(''),positions:number[]=[];let offset=source.indexOf(query);while(offset!==-1){positions.push(offset);offset=source.indexOf(query,offset+query.length);}
  if(!positions.length)return;findPosition.current=(findPosition.current+direction+positions.length)%positions.length;const start=positions[findPosition.current],end=start+query.length;
  const range=document.createRange();let at=0,started=false;for(const n of nodes){if(!started&&start>=at&&start<at+n.length){range.setStart(n,start-at);started=true;}if(started&&end<=at+n.length){range.setEnd(n,end-at);break;}at+=n.length;}
  node.focus();const selection=window.getSelection();selection?.removeAllRanges();selection?.addRange(range);const box=range.getBoundingClientRect(),pane=sourcePane.current;if(pane)pane.scrollBy({top:box.top-pane.getBoundingClientRect().top-pane.clientHeight/3,behavior:'smooth'});setNotice(tr('files.matchOf', { value: String(findPosition.current+1), length: String(positions.length) }));
 }
 function highlight(line:string){if(!query)return line||' ';return line.split(query).flatMap((part,i)=>i?[<mark key={'m'+i}>{query}</mark>,part]:[part]);}
 const outline=lines.flatMap((line,i)=>/^#{1,4} /.test(line)?[{name:line.replace(/^#+ /,''),line:i}]:[]);
 const matches=query?text.split(query).length-1:0;
 return <dialog ref={dialog} open={inline||undefined} className={`document-editor doc-mode-${mode}${inline?' doc-inline':''}`} aria-labelledby={inline?undefined:'document-title'} aria-label={inline?title:undefined} onCancel={e=>{e.preventDefault();onClose();}} onKeyDown={e=>{if(!inline)e.stopPropagation();const mod=e.metaKey||e.ctrlKey;if(mod&&e.key.toLowerCase()==='j'&&ask&&!file?.readOnly){e.preventDefault();e.stopPropagation();setAsking(true);return;}if(mod&&e.key.toLowerCase()==='f'){e.preventDefault();e.stopPropagation();setFinding(true);queueMicrotask(()=>findInput.current?.focus());}if(mod&&e.key.toLowerCase()==='s'){e.preventDefault();e.stopPropagation();if(onSave){onSave();return;}setNotice(file?.readOnly?tr('files.readOnlyDocument'):tr('files.draftSavedReviewChangesTo'));}if(mod&&e.key.toLowerCase()==='z'){e.preventDefault();e.stopPropagation();undo(e.shiftKey);}if(e.key==='Escape'&&finding){e.preventDefault();e.stopPropagation();setFinding(false);}}}>
  {!inline&&<header className="doc-header"><UiIcon name="file"/><div><h2 id="document-title">{title}</h2><small>{note??(file?.readOnly?tr('files.readOnlyPackageFiles'):tr('files.localDraftChangesReachAgents'))}</small></div>{onSave?<><button type="button" className="doc-cancel" onClick={onClose}>{tr('files.cancel')}</button><button type="button" className="doc-done" title={`${saveLabel} (⌘S)`} onClick={onSave}>{saveLabel}</button></>:<button type="button" className="doc-done" onClick={onClose}>{tr('files.done')}</button>}<button type="button" className="tool" title={tr('files.closeEditorEsc')} aria-label={tr('files.closeEditor')} onClick={onClose}><UiIcon name="close"/></button></header>}
  {banner&&<div className="doc-banner">{banner}</div>}
  <div className="doc-toolbar">{ask&&!file?.readOnly&&<button type="button" className="doc-ask-button" title={tr('files.askAnAgentJ')} aria-label={tr('files.askAnAgent')} aria-pressed={asking} onClick={()=>setAsking(a=>!a)}><UiIcon name="sparkle" size={15}/>{tr('files.askAnAgent')}</button>}<button type="button" title="Undo (⌘/Ctrl+Z)" aria-label={tr('files.undoDocumentEdit')} disabled={file?.readOnly||history().index===0} onClick={()=>undo()}><UiIcon name="undo" size={16}/></button><button type="button" title="Redo (⇧⌘/Ctrl+Z)" aria-label={tr('files.redoDocumentEdit')} disabled={file?.readOnly||history().index>=history().items.length-1} onClick={()=>undo(true)}><span className="doc-redo"><UiIcon name="undo" size={16}/></span></button><button type="button" title={tr('files.findAndReplaceCtrlF')} aria-label={tr('files.findAndReplace')} onClick={()=>{setFinding(v=>!v);queueMicrotask(()=>findInput.current?.focus());}}><UiIcon name="search" size={16}/></button><small>{file?.name}</small><div className="doc-modes" aria-label={tr('files.documentView')}>{(['source','split','preview'] as const).map(m=><button type="button" key={m} className={m==='split'?'doc-split-button':''} aria-pressed={mode===m} onClick={()=>setMode(m)}>{m==='source'?tr('files.source'):m==='split'?tr('files.split'):tr('files.preview')}</button>)}</div></div>
  {finding&&<div className="doc-find" onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();findNext(e.shiftKey?-1:1);}}}><label>{tr('files.find')}<input ref={findInput} value={query} onChange={e=>setQuery(e.target.value)}/></label><label>{tr('files.replaceWith')}<input value={replacement} onChange={e=>setReplacement(e.target.value)}/></label><button type="button" disabled={!query||file?.readOnly} onClick={()=>replaceText(text.split(query).join(replacement))}>{tr('files.replaceAll')}</button><button type="button" disabled={!query||!matches} onClick={()=>findNext(-1)}>{tr('files.previousMatch')}</button><button type="button" disabled={!query||!matches} onClick={()=>findNext()}>{tr('files.nextMatch')}</button><small>{matches} matches</small></div>}
  {asking&&ask&&file&&!file.readOnly&&<AskPanel ask={ask} text={text} apply={value=>replaceText(value)} onClose={()=>setAsking(false)}/>}
  <div className="doc-workspace"><nav className="doc-outline" aria-label={tr('files.documentOutline')}>{files.length>1&&<><h3>{tr('files.files')}</h3>{files.map(f=><button type="button" key={f.id} aria-current={fileId===f.id?'page':undefined} onClick={()=>setFileId(f.id)}><UiIcon name="file" size={13}/>{f.name}</button>)}</>}<h3>{tr('files.outline')}</h3>{outline.map(o=><button type="button" key={o.line} onClick={()=>{sourcePane.current?.scrollTo({top:o.line*24,behavior:'smooth'});const heading=dialog.current?.querySelector(`[data-line="${o.line}"]`);heading?.scrollIntoView({block:'nearest'});}}>{o.name}</button>)}</nav>
  <div className="doc-source" ref={sourcePane}><div className="doc-lines" aria-hidden="true">{lines.map((_,i)=><div key={i}>{i+1}</div>)}</div><div className="doc-code-wrap"><pre className="doc-highlight" aria-hidden="true">{lines.map((line,i)=><span className={/^#{1,6} /.test(line)?'doc-heading':/^[-*] /.test(line)?'doc-list-marker':undefined} key={i}>{highlight(line)}{'\n'}</span>)}</pre><div ref={input} className="doc-input" role="textbox" aria-label={tr('files.edit', { value: String(file?.name??'document') })} aria-multiline="true" aria-readonly={!!file?.readOnly} contentEditable={!file?.readOnly} suppressContentEditableWarning spellCheck={false} onInput={e=>{const value=e.currentTarget.innerText;if(value.length>maxLength){e.currentTarget.textContent=text;setNotice(tr('files.documentLimitReached'));return;}replaceText(value);}} onPaste={e=>{e.preventDefault();insert(e.clipboardData.getData('text/plain'));}} onKeyDown={e=>{if(e.key==='Tab'){e.preventDefault();insert('  ');}}}/></div></div>
  <article className="doc-preview" aria-label={tr('files.markdownPreview')}><MarkdownDocument text={text} leaf={leaf}/></article></div>
  <footer className="doc-status">{footer}<span>{text.trim()?text.trim().split(/\s+/).length:0} {trn('files.wordsLines', { length: lines.length })}</span><span>{tr('files.utf8Markdown')}</span><span role="status">{message||notice||(file?.readOnly?tr('files.readOnlyDocument'):onSave?tr('files.ofCharacters', { length2: String(text.length.toLocaleString()), maxLength2: String(maxLength.toLocaleString()) }):tr('files.draftSavedInThisEditor'))}</span></footer>
 </dialog>;
}
/** Inline Markdown: **bold**, `code`, [text](link) shown as its text. `leaf` draws plain runs (e.g. lock chips for hidden keys). */
type Leaf=(text:string,key:string)=>React.ReactNode;
function inlineMarkdown(s:string,leaf:Leaf|undefined,key:string):React.ReactNode[]{
 const out:React.ReactNode[]=[];const re=/(\*\*|__)(.+?)\1|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;let last=0,m:RegExpExecArray|null,n=0;
 const plain=(t:string)=>{if(t)out.push(leaf?leaf(t,key+'-t'+n++):t);};
 while((m=re.exec(s))){plain(s.slice(last,m.index));if(m[2]!==undefined)out.push(<strong key={key+'-b'+n++}>{inlineMarkdown(m[2],leaf,key+'-b'+n)}</strong>);else if(m[3]!==undefined)out.push(<code key={key+'-c'+n++}>{m[3]}</code>);else out.push(<span key={key+'-l'+n++} className="doc-link" title={m[5]}>{inlineMarkdown(m[4],leaf,key+'-l'+n)}</span>);last=m.index+m[0].length;}
 plain(s.slice(last));return out;
}
export function MarkdownDocument({text,leaf}:{text:string;leaf?:Leaf}){
 const out:React.ReactNode[]=[];const lines=text.split('\n');let code:string[]|null=null,start=0;
 const md=(t:string,k:string|number)=>inlineMarkdown(t,leaf,String(k));
 for(let i=0;i<lines.length;i++){const line=lines[i];if(line.startsWith('```')){if(code){out.push(<pre key={'code'+start}><code>{code.join('\n')}</code></pre>);code=null;}else{code=[];start=i;}continue;}if(code){code.push(line);continue;}const heading=/^(#{1,4}) (.*)/.exec(line);if(heading){const level=heading[1].length;out.push(level===1?<h1 data-line={i} key={i}>{md(heading[2],i)}</h1>:level===2?<h2 data-line={i} key={i}>{md(heading[2],i)}</h2>:<h3 data-line={i} key={i}>{md(heading[2],i)}</h3>);}else if(/^\s*[-*] /.test(line)){out.push(<p className="doc-preview-list" key={i}>{md(line.replace(/^\s*[-*] /,''),i)}</p>);}else if(/^\s*\d+[.)] /.test(line)){out.push(<p className="doc-preview-list doc-preview-numbered" key={i}>{md(line.trim(),i)}</p>);}else if(line.trim())out.push(<p key={i}>{md(line,i)}</p>);}
 if(code)out.push(<pre key={'code'+start}><code>{code.join('\n')}</code></pre>);
 return <>{out}</>;
}

/** MR5: one line to the agent, its proposal as changes to accept or discard. Accepting goes through the editor (⌘Z undoes it). */
function AskPanel({ask,text,apply,onClose}:{ask:AskAgent;text:string;apply:(value:string)=>void;onClose:()=>void}){
 const [agentId,setAgentId]=useState(ask.agentId??ask.agents[0]?.id??''),[request,setRequest]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
 const [proposal,setProposal]=useState<{hunks:Hunk[];note:string;state:Array<'open'|'accepted'|'discarded'|'gone'>}|null>(null);
 const name=ask.agents.find(a=>a.id===agentId)?.name??tr('files.theAgent');
 async function run(){if(!request.trim()||!agentId||busy)return;setBusy(true);setError(null);const r=await ask.run(agentId,request.trim(),text).catch(()=>({error:tr('files.theAgentCouldNotAnswer')}));setBusy(false);
  if('error' in r){setError(r.error);return;}const hunks=lineHunks(text,r.text);if(!hunks.length){setError(tr('files.proposedNoChange', { name: String(name) }));setProposal(null);return;}setProposal({hunks,note:r.note,state:hunks.map(()=>'open')});}
 function decide(i:number,accept:boolean,current=text):string{if(!proposal)return current;let next=current;const state=[...proposal.state];if(accept){const out=applyHunk(current,proposal.hunks[i]);if(out===null)state[i]='gone';else{next=out;state[i]='accepted';}}else state[i]='discarded';setProposal({...proposal,state});return next;}
 function all(accept:boolean){if(!proposal)return;let cur=text;const state=[...proposal.state];proposal.hunks.forEach((h,i)=>{if(state[i]!=='open')return;if(accept){const out=applyHunk(cur,h);if(out===null)state[i]='gone';else{cur=out;state[i]='accepted';}}else state[i]='discarded';});setProposal({...proposal,state});if(cur!==text)apply(cur);}
 const open=proposal?.state.filter(s=>s==='open').length??0;
 return <section className="doc-ask" aria-label={tr('files.askAnAgent')}>
  <div className="doc-ask-row"><UiIcon name="sparkle" size={15}/><label className="doc-ask-agent">{tr('files.agent')}<select value={agentId} onChange={e=>setAgentId(e.target.value)} disabled={busy}>{ask.agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
   <input className="doc-ask-input" autoFocus value={request} maxLength={500} placeholder={tr('files.whatShouldChange')} aria-label={tr('files.whatShouldChange')} disabled={busy} onChange={e=>setRequest(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void run();}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();}}}/>
   <button type="button" className="primary" disabled={busy||!request.trim()} onClick={()=>void run()}>{busy?tr('files.asking'):proposal?tr('files.askAgain'):tr('files.ask')}</button>
   <button type="button" aria-label={tr('files.closeAskAnAgent')} title="Close (Esc)" onClick={onClose}><UiIcon name="close" size={14}/></button></div>
  {error&&<p className="doc-ask-note" role="alert">{error}</p>}
  {proposal&&<div className="doc-ask-proposal">
   <p className="doc-ask-head"><b>{trn('files.proposedChange', { length: proposal.hunks.length })}{proposal.hunks.length===1?'':'s'}</b>{open>0&&<><button type="button" onClick={()=>all(false)}>{tr('files.discard')}</button><button type="button" className="primary" onClick={()=>all(true)}>{tr('files.acceptAll')}</button></>}</p>
   <ul>{proposal.hunks.map((h,i)=><li key={i} data-state={proposal.state[i]}><span className="doc-ask-label">{hunkLabel(h)}</span>
    <span className="doc-ask-diff">{h.old.map((l,k)=><del key={'o'+k}>{l||' '}</del>)}{h.add.map((l,k)=><ins key={'a'+k}>{l||' '}</ins>)}</span>
    {proposal.state[i]==='open'?<span className="doc-ask-actions"><button type="button" onClick={()=>decide(i,false)}>{tr('files.discard')}</button><button type="button" onClick={()=>{const next=decide(i,true);if(next!==text)apply(next);}}>{tr('files.accept')}</button></span>
     :<span className="fine-print">{proposal.state[i]==='accepted'?tr('files.acceptedZUndoesIt'):proposal.state[i]==='gone'?tr('files.theTextChangedHereNot'):tr('files.discarded')}</span>}</li>)}</ul>
   {proposal.note&&<p className="doc-ask-note"><b>{name} says:</b> {proposal.note}</p>}
   <p className="fine-print">{tr('files.nothingIsSavedUntilYou')}</p></div>}
 </section>;
}
