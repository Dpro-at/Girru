import {useState} from 'react';
import type {SessionClient} from './session';
import type {ComputerOffer} from './turns';
import {useComputerOverview} from './ComputerDevices';
import {ComputerTaskRequest} from './ComputerTaskRequest';
import {computerName, useComputerLook} from './ComputerLook';
import {UiIcon} from './ui-icons';
import { tr, trn, joinNames } from './i18n';

/**
 * CP11a: “Send 2 steps to other computers?” under the agent's reply. Send sends each step through the
 * same route as Computers › Send a task (each computer still allows it there); Change… opens that sheet
 * for one step; Keep it here tells the agent to do the work on this computer.
 */
export function ComputerOfferCard({client, offer, conversationId, onKeepHere}: {client: SessionClient; offer: ComputerOffer; conversationId?: string | null; onKeepHere: () => void}) {
  const view = useComputerOverview();
  const {look} = useComputerLook(client);
  const [state, setState] = useState<'open' | 'sending' | 'sent' | 'kept'>('open');
  const [notice, setNotice] = useState('');
  const [changing, setChanging] = useState<number | null>(null);
  const devices = (view?.devices ?? []).filter(d => d.state !== 'revoked');
  const match = (name: string) => devices.find(d => [d.name, computerName(look, d.id, d.name)].some(n => n.trim().toLowerCase() === name.trim().toLowerCase()));
  const plan = offer.steps.map(s => ({...s, device: match(s.computer)}));
  const missing = plan.filter(p => !p.device).map(p => p.computer);
  const option = (d: NonNullable<typeof plan[number]['device']>) => (d.dispatchOptions?.length ? d.dispatchOptions : view?.dispatchOptions ?? [])[0];
  const send = async () => {
    setState('sending'); setNotice('');
    let sent = 0;
    for (const p of plan) {
      const o = p.device && option(p.device);
      if (!p.device || !o) continue;
      try {
        const r = await client.request({method: 'POST', path: '/api/computers/tasks', body: {target: p.device.id, task: {taskId: crypto.randomUUID(), attemptId: crypto.randomUUID(), projectBinding: o.id, agentBinding: o.agentBinding, modelBinding: o.modelBinding, text: `${p.title}\n\n${p.text}`, ...(conversationId ? {source: {conversationId}} : {})}}});
        if (r.status === 200) sent++;
      } catch { /* counted below */ }
    }
    if (sent === plan.length) setState('sent');
    else { setState('open'); setNotice(sent ? tr('computer.ofSentUseChangeFor', { sent: String(sent), length: String(plan.length) }) : tr('computer.nothingCouldBeSentUse')); }
  };
  if (state === 'sent') return <p className="moment-line"><UiIcon name="check" size={12}/>{tr('computer.sentTo')} {joinNames([...new Set(plan.map(p => p.device ? computerName(look, p.device.id, p.device.name) : p.computer))])}{tr('computer.eachComputerAllowsItThere')}</p>;
  if (state === 'kept') return <p className="moment-line"><UiIcon name="screen" size={12}/>{tr('computer.keptOnThisComputer')}</p>;
  return <div className="cp-offer" role="group" aria-label={tr('computer.sendStepsToOtherComputers')}>
    <b>{tr('computer.send')} {plan.length === 1 ? tr('computer.thisStep') : tr('computer.stepCount', { count: plan.length })} {tr('computer.toOtherComputers')}</b>
    {offer.why && <span className="cp-note">{offer.why}</span>}
    {/* What is sent is shown in full before Send: the title, the whole text, and the project and agent it runs with. */}
    <ul className="cp-offer-steps">{plan.map((p, i) => <li key={i}>
      <span className="cp-offer-head"><span className="cp-grow">{p.title}</span><span className={`cp-offer-to${p.device ? '' : ' is-missing'}`}><UiIcon name="screen" size={12}/>{p.device ? computerName(look, p.device.id, p.device.name) : `${p.computer}?`}</span><button type="button" className="cp-link" onClick={() => setChanging(i)}>{tr('computer.change')}</button></span>
      <details className="cp-offer-text" open={plan.length === 1}><summary>{tr('computer.whatItWillDo')}{p.device && option(p.device) ? ` · ${option(p.device)!.label}` : ''}</summary><p dir="auto">{p.text}</p></details>
    </li>)}</ul>
    {missing.length > 0 && <span className="cp-note">{trn('computer.notOneOfYourComputers', { join: missing.join(', ') })}</span>}
    <span className="cp-offer-actions">
      <button type="button" className="primary" disabled={state === 'sending' || missing.length === plan.length} onClick={() => void send()}>{state === 'sending' ? tr('computer.sending') : tr('computer.send')}</button>
      <button type="button" className="cp-soft" onClick={() => { setState('kept'); onKeepHere(); }}>{tr('computer.keepItHere')}</button>
    </span>
    {notice && <p role="status" className="cp-note">{notice}</p>}
    {changing !== null && <ComputerTaskRequest client={client} conversationId={conversationId ?? undefined} title={`${plan[changing].title}\n\n${plan[changing].text}`} presetTarget={plan[changing].device?.id} openNow onClosed={() => setChanging(null)}/>}
  </div>;
}
