import {useEffect,useRef,useState} from 'react';
import {canAgreeToPolicy,type LegalPolicy} from './legal-policy-contract.js';
import { tr } from './i18n';
/** newGoogleAccount: Google already confirmed the person and said this email is not yet a Girru account. */
export interface LegalConsentState {status:'loading'|'ready'|'failed';policy?:LegalPolicy;newGoogleAccount?:true}
export function LegalConsent({state,onAgree,onCancel,onRetry}:{state:LegalConsentState;onAgree:()=>void;onCancel:()=>void;onRetry:()=>void}){
 const reader=useRef<HTMLDivElement>(null),heading=useRef<HTMLHeadingElement>(null);
 const [readToEnd,setReadToEnd]=useState(false),[checked,setChecked]=useState(false),[showCue,setShowCue]=useState(false);
 const sync=()=>{const node=reader.current;if(!node)return;const scrollable=node.scrollHeight-node.clientHeight>4,atEnd=node.scrollHeight-node.scrollTop-node.clientHeight<=3;if(state.status==='ready'&&(!scrollable||atEnd))setReadToEnd(true);setShowCue(state.status==='ready'&&scrollable&&!atEnd);};
 useEffect(()=>{setReadToEnd(false);setChecked(false);setShowCue(false);if(reader.current)reader.current.scrollTop=0;heading.current?.focus();const observer=new ResizeObserver(sync);if(reader.current)observer.observe(reader.current);sync();return()=>observer.disconnect();},[state.status,state.policy?.version,state.policy?.contentSha256]);
 const scrollDown=()=>{const node=reader.current;if(node)node.scrollBy({top:node.clientHeight*0.85,behavior:'instant'});};
 const ready=state.status==='ready'&&!!state.policy;
 return <section className="legal-consent setup-pane" aria-labelledby="legal-consent-title" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();onCancel();}}}>
  <h1 id="legal-consent-title" ref={heading} tabIndex={-1}>{tr('settings.beforeYouContinue')}</h1>
  <p id="legal-read-help">{state.newGoogleAccount?tr('settings.googleConfirmedItIsYou'):tr('settings.readTheTermsOfUse')}</p>
  <div className="legal-consent-reader-wrap">
   <div className="legal-consent-reader" ref={reader} id="legal-policy-reader" tabIndex={0} role="region" aria-label={tr('settings.termsOfUseAndPrivacy')} aria-describedby="legal-read-help" aria-busy={state.status==='loading'} onScroll={sync}>
    {state.status==='loading'&&<p role="status">{tr('settings.loadingTheCurrentPolicies')}</p>}
    {state.status==='failed'&&<p role="alert">{tr('settings.theCurrentPoliciesCouldNot')}</p>}
    {ready&&(['terms','privacy'] as const).map(key=><section key={key}><h2>{state.policy!.documents[key].title}</h2>{state.policy!.documents[key].sections.map((section,index)=><section key={index}><h3>{section.title}</h3>{section.paragraphs.map((text,i)=><p key={i}>{text}</p>)}</section>)}</section>)}
    {ready&&<p className="legal-text-end">{tr('settings.endOfBothDocuments')}</p>}
   </div>
   {showCue&&<button type="button" className="legal-scroll-cue" aria-controls="legal-policy-reader" aria-label={tr('settings.scrollDownToReadThe')} onClick={scrollDown}>{tr('settings.scrollDown')}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>}
  </div>
  <p className="fine-print" role="status" aria-live="polite">{ready?(readToEnd?tr('settings.endReachedConfirmThatYou'):tr('settings.scrollToTheEndOf')):state.status==='loading'?tr('settings.checkingThePublishedVersion'):tr('settings.agreementRemainsDisabled')}</p>
  <label className="legal-consent-check"><input type="checkbox" checked={checked} disabled={!ready} onChange={e=>setChecked(e.target.checked)}/><span>{tr('settings.iHaveReadAndAgree')}</span></label>
  <div className="legal-consent-actions"><button type="button" className="primary" disabled={!ready||!canAgreeToPolicy(readToEnd,checked)} onClick={onAgree}>{tr('settings.agreeAndContinue')}</button><button type="button" onClick={onCancel}>{tr('settings.cancel')}</button>{state.status==='failed'&&<button type="button" onClick={onRetry}>{tr('settings.tryAgain')}</button>}</div>
 </section>;
}
