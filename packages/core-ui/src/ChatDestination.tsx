import { useEffect, useState, useSyncExternalStore } from 'react';
import type { SessionClient } from './session';
import { ChatController, retryText } from './chat';
import { isDeveloperBuild } from './developer-build';
import { tr, trn } from './i18n';
export function ChatDestination({ client }: { client: SessionClient }) {
  const [controller, setController] = useState<ChatController>();
  useEffect(() => { const c = new ChatController(client); setController(c); return () => c.dispose(); }, [client]);
  return <section className="chat-destination" aria-label={tr('chat.chat')}><h2>{tr('chat.chat')}</h2>
    <p>{client.getSnapshot().mode === 'mock' ? tr('chat.offlineFictionalStreamingExerciseNo') : tr('chat.authenticatedChatSendsOnlyAfter')}{isDeveloperBuild(client) ? tr('chat.copyEnglishDraft') : ''}</p>
    <p>{tr('chat.currentSignInConversationOnly')}</p>
    {controller ? <ChatReview controller={controller}/> : <p>{tr('chat.chatIsNotConnected')}</p>}
  </section>;
}
export function ChatReview({ controller }: { controller: ChatController }) {
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const blocked = ['sending', 'unknown', 'denied'].includes(s.phase);
  return <>
    <label>{tr('chat.agentIdOptional')}<input value={s.agentId} disabled={!!s.turns.length || s.phase !== 'ready'} onChange={e => controller.selectAgent(e.target.value)} maxLength={128}/></label>
    <p>{tr('chat.blankUsesTheServerSelected')}</p>
    {s.sessionId && <p>{trn('chat.conversation', { bdi: <bdi>{s.sessionId}</bdi> })}</p>}
    <div className="chat-history" aria-label={tr('chat.currentConversation')}>
      {s.turns.map(t => <article key={t.key}>
        <h3>{tr('chat.you')}</h3><pre>{t.prompt}</pre><h3>{tr('chat.assistant')}</h3><pre>{t.content || (s.phase === 'sending' ? tr('chat.waitingForText') : tr('chat.noMessageTextReceived'))}</pre>
        {t.runId && <p>{trn('chat.runMessage', { bdi: <bdi>{t.runId}</bdi>, bdi2: <bdi>{t.messageId}</bdi> })}</p>}
        {t.events > 0 && <p>{trn('chat.toolActivityEventsReceivedTool', { events: t.events })}</p>}
        {t.replayed && <p>{tr('chat.serverMarkedThisResponseAs')}</p>}
        {t.partial && <p>{tr('chat.incompleteOrTruncatedResponse')}</p>}
      </article>)}
    </div>
    <p role="status">{s.notice ?? (s.phase === 'sending' ? tr('chat.receivingResponse') : s.phase === 'denied' ? tr('chat.chatRequiresAnActiveNon') : tr('chat.readyToSend'))}</p>
    <form method="post" onSubmit={e => { e.preventDefault(); void controller.send(); }}>
      <label htmlFor="chat-composer">{tr('chat.message')}</label><textarea id="chat-composer" value={s.draft} onChange={e => controller.edit(e.target.value)} maxLength={32768} disabled={blocked} required/>
      <button className="primary" disabled={blocked || !s.draft.trim()}>{tr('chat.send')}</button>
      {s.phase === 'sending' && <button type="button" onClick={() => controller.cancel()}>{tr('chat.cancelReadingAndClearMessages')}</button>}
      {s.phase === 'unknown' && <button type="button" disabled title={retryText()}>{tr('chat.retryUnavailable')}</button>}
    </form>
  </>;
}
