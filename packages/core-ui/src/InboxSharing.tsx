import {useCallback, useEffect, useRef, useState} from 'react';
import type {SessionClient} from './session';
import {Avatar, Sheet} from './desktop-ui';
import {UiIcon} from './ui-icons';
import {inboxApi, inboxWords, type InboxSharedAgent} from './inbox-client';
import {tr} from './i18n';

const sharingWords = (code: string) => code === 'account_people_unavailable' ? tr('inbox-sharing.friendGone') : inboxWords(code);

/** Which of your own agents this one friend may see and write to. Nothing is shared until you press its button. */
export function InboxSharing({client, linkId, name, onClose}: {client: SessionClient; linkId: string; name: string; onClose: () => void}) {
  const [agents, setAgents] = useState<InboxSharedAgent[] | null>(null), [failed, setFailed] = useState(false), [busy, setBusy] = useState(''), [notice, setNotice] = useState('');
  const asked = useRef(0), working = useRef(false);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    setFailed(false);
    try { const r = await inboxApi.shared(client, linkId); if (mine === asked.current) setAgents(r.agents ?? []); }
    // Without an answer nobody knows what is shared, so nothing is claimed.
    catch (e) { if (mine === asked.current) { setAgents(null); setFailed(true); setNotice(sharingWords((e as Error).message)); } }
  }, [client, linkId]);
  useEffect(() => { void load(); return () => { asked.current++; }; }, [load]);

  const change = async (agent: InboxSharedAgent) => {
    if (working.current) return;
    working.current = true;
    const mine = ++asked.current, shared = !agent.shared;
    setBusy(agent.agentId); setNotice('');
    try {
      const r = await inboxApi.shareAgent(client, linkId, agent.agentId, shared);
      if (mine !== asked.current) return;
      setAgents(r.agents ?? []); setNotice(shared ? tr('inbox-sharing.nowShared', {agent: agent.name, name}) : tr('inbox-sharing.nowStopped', {agent: agent.name, name}));
    } catch (e) {
      if (mine !== asked.current) return;
      // It may have been kept although the answer got lost: read again what is really shared.
      setNotice(sharingWords((e as Error).message)); await load();
    } finally { working.current = false; setBusy(''); }
  };
  return <Sheet title={tr('inbox-sharing.shareWith', {name})} onClose={onClose} actions={<button type="button" className="primary" onClick={onClose}>{tr('inbox-sharing.done')}</button>}>
    <InboxSharingView name={name} agents={agents} busy={busy} notice={notice} onChange={a => void change(a)} onRetry={failed ? () => { setNotice(''); void load(); } : undefined}/>
  </Sheet>;
}

export function InboxSharingView({name, agents, busy, notice, onChange, onRetry}: {name: string; /** Null while not known. */ agents: InboxSharedAgent[] | null; /** The agent being changed. */ busy: string; notice: string; onChange: (agent: InboxSharedAgent) => void; /** Only when reading failed. */ onRetry?: () => void}) {
  return <div className="inbox-sharing">
    <p>{tr('inbox-sharing.offByDefault', {name})}</p>
    <ul className="inbox-sharing-facts">
      <li><UiIcon name="message" size={14}/><span>{tr('inbox-sharing.whatTheySee', {name})}</span></li>
      <li><UiIcon name="lock" size={14}/><span>{tr('inbox-sharing.whatStaysPrivate')}</span></li>
      <li><UiIcon name="info" size={14}/><span>{tr('inbox-sharing.noOwnActions')}</span></li>
    </ul>
    {agents === null && !onRetry && <p role="status" className="fine-print">{tr('inbox-sharing.reading')}</p>}
    {agents && !agents.length && <p role="status" className="fine-print">{tr('inbox-sharing.noOwnAgents')}</p>}
    {!!agents?.length && <div className="computer-list" role="list" aria-label={tr('inbox-sharing.yourAgents')}>{agents.map(a => <div key={a.agentId} className="computer-task" role="listitem">
      <Avatar name={a.name} size={28}/>
      <span className="computer-task-text"><b dir="auto">{a.name}</b><small>{a.shared ? tr('inbox-sharing.canSee', {name}) : tr('inbox-sharing.onlyYou')}</small></span>
      {/* Not `disabled` while it works: that would take the keyboard focus away from the button. */}
      <span className="computer-task-actions"><button type="button" aria-disabled={!!busy || undefined} aria-busy={busy === a.agentId || undefined} aria-label={a.shared ? tr('inbox-sharing.stopAgent', {agent: a.name, name}) : tr('inbox-sharing.shareAgent', {agent: a.name, name})} onClick={() => { if (!busy) onChange(a); }}>{a.shared ? tr('inbox-sharing.stop') : tr('inbox-sharing.share')}</button></span>
    </div>)}</div>}
    {notice && <p role="status" className="fine-print">{notice}</p>}
    {onRetry && <p><button type="button" onClick={onRetry}>{tr('inbox-sharing.tryAgain')}</button></p>}
    <p className="fine-print">{tr('inbox-sharing.stopAnyTime')}</p>
  </div>;
}
