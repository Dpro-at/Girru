// NEEDS-ONE-01 (Mohamed 2026-12-02): a memory question raised in a chat shows in that chat too, as one
// quiet card per question, besides Approvals › Memory questions. The card says the question in plain
// words with its two choices (the same decide actions as Approvals: MemoryReviewController) and
// "Open in Approvals". Answered here or there, it disappears: the chat reads its questions again when it
// opens, when a reply ends and after each decision. Owner only (the caller shows it to the owner).
// An open question (the agent asked something) is answered in the chat itself or in Approvals.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { SessionClient } from './session';
import { MemoryReviewController, SPECIAL_CATEGORY } from './memory-review';
import type { ReviewItem } from './memory-review';
import { chatQuestionsPath } from './memory-trust-contract.js';
import type { OpenQuestion } from './memory-trust-contract.js';
import { UiIcon } from './ui-icons';
import type { UiIconName } from './ui-icons';
import { tr } from './i18n';

type Choice = 'approve' | 'reject' | 'keep_new' | 'keep_old';
/** The card's words and its two choices (the primary one last). Null: decided only in Approvals. */
export function questionCard(i: ReviewItem): { icon: UiIconName; title: string; choices: readonly [[Choice, string], [Choice, string]] | null } {
  const s = i.summary, c = s?.counts;
  if (i.kind === 'conflict') return { icon: 'diff', title: tr('chat.thisChangesSomethingGirruAlready'), choices: [['keep_old', tr('chat.keepTheOldOne')], ['keep_new', tr('chat.useTheNewOne')]] };
  const single = !!c && c.add + c.update + c.delete === 1;
  const title = !single ? tr('chat.changeSeveralMemories') : c!.add ? tr('chat.rememberThis') : c!.update ? tr('chat.changeThisMemory') : tr('chat.forgetThisMemory');
  // Several changes need "I read every change", and a sensitive topic is never decided in one click: Approvals.
  const quick = single && !s?.reasons.includes(SPECIAL_CATEGORY);
  return { icon: c?.add && single ? 'brain' : 'sparkle', title, choices: quick ? [['reject', tr('chat.reject')], ['approve', c!.add ? tr('chat.remember') : c!.update ? tr('chat.changeIt') : tr('chat.forgetIt')]] : null };
}

export function ChatMemoryQuestions({ client, conversationId, active, refresh = 0, skip, onOpen, onChanged }: {
  client: SessionClient; conversationId: string; active: boolean;
  /** Changes when a reply ends: read again. */ refresh?: number;
  /** Proposals the chat already shows under a reply (Accept / Reject there). */ skip?: ReadonlySet<string>;
  /** Opens Approvals › Memory questions at this item ("p:<id>" or "q:<id>"). */ onOpen?: (item: string) => void;
  /** Something was decided: the Approvals badge reads again. */ onChanged?: () => void;
}) {
  const [c, setC] = useState<MemoryReviewController | null>(null);
  useEffect(() => { const x = new MemoryReviewController(client, () => onChanged?.(), conversationId); setC(x); return () => x.dispose(); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [client, conversationId]);
  const [asked, setAsked] = useState<readonly OpenQuestion[]>([]);
  useEffect(() => {
    if (!c || !active) return;
    let live = true;
    void c.load();
    void client.request({ method: 'GET', path: chatQuestionsPath(conversationId) }).then(r => {
      const items = r.status === 200 && r.body && typeof r.body === 'object' ? (r.body as { items?: OpenQuestion[] }).items : null;
      if (live) setAsked(Array.isArray(items) ? items.filter(q => q.status === 'open') : []);
    }, () => { if (live) setAsked([]); });
    return () => { live = false; };
  }, [c, client, conversationId, active, refresh]);
  const s = useSyncExternalStore(c ? c.subscribe : noSubscribe, c ? c.getSnapshot : noSnapshot, c ? c.getSnapshot : noSnapshot);
  const [busy, setBusy] = useState<string | null>(null);
  if (!c || !s || s.phase !== 'ready') return null;
  const items = s.items.filter(i => i.summary && !skip?.has(i.id));
  if (!items.length && !asked.length) return null;
  const choose = async (key: string, choice: Choice) => {
    setBusy(key);
    try { await c.choose(key, choice); } finally { setBusy(null); }
  };
  const open = onOpen ? (item: string) => <button type="button" className="link-button" title={tr('chat.seeItWithEveryOther')} onClick={() => onOpen(item)}>{tr('chat.openInApprovals')}</button> : null;
  return <div className="chat-memory-questions" role="group" aria-label={tr('chat.memoryQuestionsFromThisChat')}>
    {items.map(i => {
      const card = questionCard(i), text = s.texts[i.key];
      return <section key={i.key} className="memory-proposal memory-question" data-status="pending" aria-label={card.title}>
        <span title={tr('chat.aMemoryQuestionFromThis')}><UiIcon name={card.icon} size={13}/></span>
        <span className="card-suggestion-text"><span className="card-suggestion-label">{card.title} · {c.where(i.drawerId)}</span>
          <span className="memory-proposal-text" dir="auto">{text ?? '…'}</span>
          {open?.(i.key)}</span>
        {card.choices && <span className="memory-proposal-actions">
          <button type="button" className="ghost-action" disabled={!!busy || s.busy} onClick={() => void choose(i.key, card.choices![0][0])}>{card.choices[0][1]}</button>
          <button type="button" className="ghost-action strong" disabled={!!busy || s.busy} onClick={() => void choose(i.key, card.choices![1][0])}>{busy === i.key ? '…' : card.choices[1][1]}</button>
        </span>}
      </section>;
    })}
    {asked.map(q => <section key={q.id} className="memory-proposal memory-question" data-status="pending" aria-label={tr('chat.aQuestionForYou')}>
      <span title={tr('chat.theAgentAskedThisOnce')}><UiIcon name="message" size={13}/></span>
      <span className="card-suggestion-text"><span className="card-suggestion-label">{tr('chat.aQuestionForYouAnswer')}</span>
        <span className="memory-proposal-text" dir="auto">{q.question}</span>
        {open?.(`q:${q.id}`)}</span>
    </section>)}
    {s.notice && <p className="moment-line" role="status"><UiIcon name="alert" size={12}/>{s.notice}</p>}
  </div>;
}

const noSubscribe = () => () => {};
const noSnapshot = () => null;
