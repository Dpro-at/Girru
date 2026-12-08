import { useEffect, useRef, useState } from 'react';
import {ApprovalVerificationSheet} from './ApprovalVerificationSheet';
import type { SessionClient } from './session';
import type { RecoveryApproval } from './recovery-approvals-contract.js';
import { UiIcon } from './ui-icons';
import { paramView, requestIcon, requestTitle } from './ApprovalPage';
import { tr } from './i18n';

const LIST = '/api/approvals?status=pending';
/** The category comes from the owner approval list when present; older answers have none. */
const categoryOf = (a: RecoveryApproval) => { const c = (a as { category?: unknown }).category; return typeof c === 'string' ? c : null; };

/** Reads the waiting list once when shown (a read, so nothing is retried) and decides per call. Never retries a mutation. */
export function RecoveryApprovals({ client, conversationId }: { client: SessionClient; conversationId: string }) {
  const [items, setItems] = useState<RecoveryApproval[]>([]);
  const [detail, setDetail] = useState<RecoveryApproval>();
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [verificationOpen,setVerificationOpen]=useState(false);
  const approvalButton=useRef<HTMLButtonElement>(null),wasVerificationOpen=useRef(false);
  const [notice, setNotice] = useState('');
  const [listState, setListState] = useState<'loading'|'ready'|'failed'>('loading');
  const epoch = client.getSnapshot().epoch;
  const serial = useRef(0);
  const busyRef = useRef(false);
  useEffect(() => { serial.current++; busyRef.current = false; setItems([]); setDetail(undefined); setReviewed(false); setNotice(''); setBusy(false); setVerificationOpen(false); setListState('loading'); return () => { serial.current++; }; }, [client, conversationId, epoch]);
  // One read on show, so the cards appear at once; "Show waiting actions" stays only to try again after a failed read.
  const sendRef = useRef<(path: string) => Promise<void>>(undefined);
  useEffect(() => { void sendRef.current?.(LIST); }, [client, conversationId, epoch]);
  useEffect(()=>{if(wasVerificationOpen.current&&!verificationOpen&&!approvalButton.current?.disabled)approvalButton.current?.focus();wasVerificationOpen.current=verificationOpen;},[verificationOpen]);
  if (client.getSnapshot().user?.role !== 'owner') return <p>{tr('settings.onlyTheOwnerCanReview')}</p>;
  const send = async (path: string, method: 'GET' | 'POST' = 'GET', body?: unknown) => {
    if (busyRef.current) return;
    busyRef.current = true;
    const attempt = ++serial.current;
    const current = () => attempt === serial.current && client.getSnapshot().epoch === epoch && client.getSnapshot().phase === 'authenticated';
    setBusy(true); setNotice(''); setReviewed(false);
    try {
      const response = await client.request(method === 'GET' ? { method: 'GET', path } : { method: 'POST', path, ...(body === undefined ? {} : { body }) });
      if (!current()) return;
      const refusal=(response.body as {code?:string})?.code;
      if(response.status===403&&refusal&&['reviewer_quorum_required','reviewer_denied','reviewer_policy_unavailable'].includes(refusal)){setNotice(refusal==='reviewer_denied'?tr('settings.aReviewerDeclinedThisAction'):refusal==='reviewer_quorum_required'?tr('settings.waitingForThePeopleThis'):tr('settings.theRequiredReviewPolicyIs'));return;}
      if(response.status===403&&(response.body as {code?:string})?.code==='verification_required'){if(detail)setDetail({...detail,verificationRequired:true});setNotice(tr('settings.yourCodeIsNeededCheck'));return;}
      if (path === LIST) setListState(response.status === 200 && !!response.body ? 'ready' : 'failed');
      if (response.status !== 200 || !response.body) { setDetail(undefined); setNotice(method === 'POST' ? tr('settings.decisionNotConfirmedReloadPending') : tr('settings.toolsCouldNotBeLoaded')); return; }
      const result = response.body as { approvals?: RecoveryApproval[]; approval?: RecoveryApproval };
      if (result.approvals) { const mine = result.approvals.filter(a => a.sessionId === conversationId); setItems(mine); setDetail(undefined); if (!mine.length) setNotice(tr('settings.nothingFromThisChatIs')); }
      if (result.approval) {
        if (result.approval.sessionId !== conversationId) { setDetail(undefined); setNotice(tr('settings.thisToolBelongsToAnother')); return; }
        if (method === 'GET') { setDetail(result.approval); if (!items.some(i => i.id === result.approval!.id)) setItems([...items, result.approval]); }
        else { setItems(items.filter(a => a.id !== result.approval!.id)); setDetail(undefined); setNotice(result.approval.status === 'executed' ? tr('settings.doneContinueTheChatTo') : result.approval.status === 'denied' ? tr('settings.rejectedItDidNotRun') : tr('settings.saved', { status: String(result.approval.status) })); }
      }
    } catch {
      if (current()) { if (path === LIST) setListState('failed'); setDetail(undefined); setNotice(method === 'POST' ? tr('settings.outcomeUnknownReloadPendingTools') : tr('settings.toolsCouldNotBeLoaded2')); }
    } finally { if (current()) { busyRef.current = false; setBusy(false); } }
  };
  sendRef.current = path => send(path);
  const allow=(d:RecoveryApproval)=>d.verificationRequired?setVerificationOpen(true):void send(`/api/approvals/${d.id}/approve`,'POST',{paramsHash:d.paramsHash});
  return <section className="panel recovery-approvals" aria-label={tr('settings.waitingActionsAfterRestart')}>
    <p className="recovery-head">{tr('settings.someActionsOfThisChat')}</p>
    {listState==='loading'&&!items.length&&<p role="status">{tr('settings.readingWaitingActions')}</p>}
    {listState==='failed'&&!items.length&&!detail&&<button type="button" disabled={busy || verificationOpen} onClick={() => void send(LIST)}>{tr('settings.showWaitingActions')}</button>}
    <ul className="recovery-cards">{items.map(a => { const open=detail?.id===a.id; return <li key={a.id} className="recovery-card" data-open={open||undefined}>
      <div className="recovery-card-row"><span className="approval-category" data-category={categoryOf(a)??'other'}><UiIcon name={requestIcon(categoryOf(a))} size={15}/></span><strong>{requestTitle(a.toolName,categoryOf(a))}</strong>
        {!open&&<button type="button" className="link" disabled={busy || verificationOpen} onClick={() => void send(`/api/approvals/${a.id}`)}>{tr('settings.details')}</button>}
        <button type="button" disabled={busy || verificationOpen} onClick={() => void send(`/api/approvals/${a.id}/deny`, 'POST')}>{tr('settings.reject')}</button>
        {open&&detail&&<button ref={approvalButton} type="button" className="primary" disabled={busy || verificationOpen || !reviewed || !detail.paramsHash || detail.params === null || detail.status !== 'pending'} onClick={()=>allow(detail)}>{tr('settings.allowOnce')}</button>}</div>
      {open&&detail&&<div className="recovery-detail">
        {detail.params===null?<p>{tr('settings.theFullRequestIsUnavailable')}</p>:(()=>{const view=paramView(detail.params,detail.maskedFields??[]);return <>{view.complete&&<dl className="approval-plain">{view.rows.map(([k,v,hidden])=><div key={k}><dt>{k}</dt><dd data-hidden={hidden||undefined}>{v}</dd></div>)}</dl>}<details className="approval-scope" open={!view.complete}><summary>{view.complete?tr('settings.showTheExactRequest'):tr('settings.thisRequestIsLongHere')}</summary><pre dir="auto" tabIndex={0}>{JSON.stringify(detail.params, null, 2)}</pre></details></>;})()}
        {!!detail.maskedFields?.length&&<p className="approval-masked">{tr('settings.someValuesAreHiddenAllowing')}</p>}
        <label className="check"><input type="checkbox" checked={reviewed} disabled={busy || verificationOpen || detail.status !== 'pending'} onChange={e => setReviewed(e.target.checked)}/>{tr('settings.iCheckedItIsSafe')}</label>
        {detail.verificationRequired&&<small>{tr('settings.allowOnceAsksForYour')}</small>}
      </div>}
    </li>;})}</ul>
    {notice && <p role="status">{notice}</p>}
    {verificationOpen&&detail?.paramsHash&&<ApprovalVerificationSheet key={detail.id+detail.paramsHash} client={client} id={detail.id} paramsHash={detail.paramsHash} toolName={requestTitle(detail.toolName,null)} onClose={()=>setVerificationOpen(false)} onApprove={receipt=>{setVerificationOpen(false);void send(`/api/approvals/${detail.id}/approve`,'POST',{paramsHash:detail.paramsHash,verificationReceipt:receipt});}}/>}
  </section>;
}
