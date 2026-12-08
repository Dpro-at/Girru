import {useEffect,useId,useMemo,useRef,useSyncExternalStore} from 'react';
import type {SessionClient} from './session';
import {DesignRuleReviewController} from './design-rule-review-controller';
import {UiIcon} from './ui-icons';
import { tr, trn } from './i18n';
export function DesignRuleReviewSheet({client,slug,ruleId,onClose}:{client:SessionClient;slug:string;ruleId:string;onClose:()=>void}){
 const controller=useMemo(()=>new DesignRuleReviewController(client,slug,ruleId),[client,slug,ruleId]),state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot),dialog=useRef<HTMLDialogElement>(null),dismiss=useRef<HTMLButtonElement>(null),title=useId(),closeRef=useRef(onClose);closeRef.current=onClose;
 const owner=client.getSnapshot().phase==='authenticated'&&client.getSnapshot().user?.role==='owner';
 const close=()=>{controller.cancel();dialog.current?.close();closeRef.current();};
 useEffect(()=>{if(!owner)return;const element=dialog.current,invoker=document.activeElement,epoch=client.getSnapshot().epoch;element?.showModal();void controller.load();dismiss.current?.focus();const unsubscribe=client.subscribe(()=>{const current=client.getSnapshot();if(current.epoch!==epoch||current.phase!=='authenticated'||current.user?.role!=='owner'){controller.cancel();element?.close();closeRef.current();}});return()=>{unsubscribe();controller.cancel();element?.close();if(invoker instanceof HTMLElement&&invoker.isConnected)invoker.focus();};},[client,controller,owner]);
 useEffect(()=>{if(['applied','stale','unknown','unavailable'].includes(state.phase))dismiss.current?.focus();},[state.phase]);
 if(!owner)return null;
 return <dialog ref={dialog} className="verification-sheet design-rule-sheet" aria-labelledby={title} onCancel={event=>{event.preventDefault();close();}}><header><UiIcon name="shield" size={20}/><h3 id={title}>{tr('agent.reviewProjectRule')}</h3></header><div className="design-rule-content">
  {state.rule&&<><p className="fine-print">{trn('agent.foundIn', { source: state.rule.source })}</p><p>{state.rule.confirmed?tr('agent.usedAsProjectGuidance'):tr('agent.notApproved')}</p><pre className="design-rule-text" dir="auto">{state.rule.text}</pre><p className="fine-print">{tr('agent.projectGuidanceCannotGrantPermissions')}</p></>}
  {state.phase==='loading'&&<p role="status">{tr('agent.loadingTheFullRule')}</p>}{state.phase==='applying'&&<p role="status">{tr('agent.savingYourChoice')}</p>}
  {state.limited&&<p role="alert">{tr('agent.waitBeforeTryingAgain')}</p>}
  {state.phase==='applied'&&<p role="status">{state.rule?.confirmed?tr('agent.ruleIsNowUsedAs'):tr('agent.ruleIsNoLongerApproved')}{state.filePending?tr('agent.theProjectFileCouldNot'):''}</p>}
  {state.phase==='stale'&&<div role="alert"><p>{tr('agent.theProjectRulesChangedReload')}</p><button type="button" onClick={()=>void controller.load()}>{tr('agent.reloadRule')}</button></div>}
  {state.phase==='unknown'&&<p role="alert">{tr('agent.unableToConfirmTheChange')}</p>}
  {state.phase==='unavailable'&&<p role="alert">{tr('agent.thisExactRuleIsUnavailable')}</p>}
 </div><div className="actions"><button ref={dismiss} type="button" onClick={close}>{['applied','unknown','unavailable'].includes(state.phase)?tr('agent.close'):tr('agent.cancel')}</button>{state.phase==='review'&&<button type="button" className="primary" onClick={()=>void controller.apply()}>{state.rule?.confirmed?tr('agent.stopUsingRule'):tr('agent.useRule')}</button>}</div></dialog>;
}
