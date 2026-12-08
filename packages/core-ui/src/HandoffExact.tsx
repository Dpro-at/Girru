// HANDOFF-EXACT (board P8e): a handoff's exact items, shown exactly as they were saved.
// Each item sits in its own box with one Copy button (Tab to it, Enter copies; right-click copies
// too). Above them, "Unchanged since saved" when they still match their fingerprint, or an orange
// warning when they no longer do. More than one item: the first shows, the rest fold away.
// The fingerprint itself appears only in the tooltip; the handoff's ⋯ menu copies it.
import { useState } from 'react';
import { UiIcon } from './ui-icons';
import { tr, trn } from './i18n';

export type ExactItemsView = { exact?: readonly string[]; exactHash?: string | null; exactOk?: boolean };

const copyText = (text: string) => void navigator.clipboard?.writeText(text);

/** The items and their fingerprint as one text, for the handoff's ⋯ menu ("Copy exact items"). */
export function exactItemsText(h: ExactItemsView): string {
  if (!h.exact?.length) return '';
  return [...h.exact.map(i => JSON.stringify(i)), ...(h.exactHash ? [`sha256 ${h.exactHash}`] : [])].join('\n');
}

function Item({ text }: { text: string }) {
  return <span className="hx-item" onContextMenu={e => { e.preventDefault(); copyText(text); }}>
    <code dir="ltr">{text}</code>
    <button type="button" className="tool" aria-label={tr('memory.copyExactly')} title={tr('memory.copyExactly')} onClick={() => copyText(text)}><UiIcon name="copy" size={14}/></button>
  </span>;
}

/** The Exact row's content; nothing when the handoff has no exact items. */
export function ExactItems({ h }: { h: ExactItemsView }) {
  const [all, setAll] = useState(false);
  const items = h.exact ?? [];
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, 1), more = items.length - shown.length;
  return <span className="hx" data-ok={h.exactOk ? 'yes' : 'no'}>
    {h.exactOk
      ? <span className="hx-state" title={h.exactHash ? tr('memory.unchangedSinceSavedSha256', { exactHash: String(h.exactHash) }) : tr('memory.unchangedSinceSaved')}><UiIcon name="check" size={13}/>{tr('memory.unchangedSinceSaved')}</span>
      : <span className="hx-state" role="status"><UiIcon name="alert" size={13}/>{tr('memory.changedAfterItWasSaved')}</span>}
    {shown.map((t, i) => <Item key={i} text={t}/>)}
    {more > 0 && <button type="button" className="hx-more" aria-expanded={false} onClick={() => setAll(true)}><UiIcon name="chevron-down" size={12}/>{trn('memory.moreExact', { more: more })} {more === 1 ? 'item' : 'items'}</button>}
  </span>;
}
