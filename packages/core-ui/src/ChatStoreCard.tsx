// CHAT-STORE-01 (Mohamed 2026-12-13, boards SS1–SS3): Store items an agent found, installed from the chat.
// The agent only searches (store_suggest). Each row shows the item as the Store lists it (picture, name, reviewed
// tick, kind and maker). Install opens one question inside the row with what the item may do; only that press
// installs, through the Store's own route and job, so the owner gate and the checks are the Store window's.
import { useEffect, useState } from 'react';
import type { SessionClient } from './session';
import type { StoreSuggestion } from './turns';
import type { StoreData, StoreItem, StoreChange, StoreJob } from './apps-contract.js';
import { STORE_PATH, STORE_INSTALL_PATH, STORE_UNINSTALL_PATH, storeJobPath } from './apps-contract.js';
import { useStoreImage, itemName } from './StoreView';
import { UiIcon } from './ui-icons';
import { tr } from './i18n';

/** One read of the Store list for every card in the window; read again after an install. */
let storeRead: { at: number; data: Promise<StoreData | null> } | null = null;
function readStore(client: SessionClient, fresh = false): Promise<StoreData | null> {
  if (!fresh && storeRead && Date.now() - storeRead.at < 60_000) return storeRead.data;
  const data = client.request({ method: 'GET', path: STORE_PATH } as never)
    .then(r => r.status === 200 ? r.body as StoreData : null, () => null);
  storeRead = { at: Date.now(), data };
  void data.then(d => { if (!d) storeRead = null; });
  return data;
}

type Row = { phase: 'idle' } | { phase: 'asking' } | { phase: 'installing'; pct: number | null }
  | { phase: 'done' } | { phase: 'failed'; message: string } | { phase: 'removed' };

const KIND_ICON: Record<string, 'store' | 'puzzle' | 'server' | 'cap'> = { app: 'store', skill: 'puzzle', mcp: 'server', specialty: 'cap' };
const kindWord = (k: string) => k === 'skill' ? tr('chat-moments.storeSkill') : k === 'mcp' ? tr('chat-moments.storeMcp') : k === 'specialty' ? tr('chat-moments.storeSpecialty') : tr('chat-moments.storeApp');

function Tile({ client, item, kind }: { client: SessionClient; item: StoreItem | undefined; kind: string }) {
  const cover = item?.images?.find(i => i.role === 'cover');
  const url = useStoreImage(client, cover?.sha256);
  return <span className="chat-store-tile" aria-hidden="true">{url ? <img src={url} alt=""/> : <UiIcon name={KIND_ICON[kind] ?? 'store'} size={18}/>}</span>;
}

function StoreRow({ client, owner, found, item, onOpen }: { client: SessionClient; owner: boolean; found: StoreSuggestion; item: StoreItem | undefined; onOpen?: (id: string) => void }) {
  const [row, setRow] = useState<Row>({ phase: 'idle' });
  const installed = row.phase === 'done' || (row.phase !== 'removed' && (item ? item.state !== 'available' : found.state !== 'available'));
  const included = row.phase !== 'done' && (item ? item.state === 'included' : found.state === 'included');
  const name = item ? itemName(item) : found.name;
  const verified = item?.verified ?? true;
  const asks = item?.permissions ?? [];

  async function install() {
    if (!item) { setRow({ phase: 'failed', message: tr('chat-moments.storeNotListed') }); return; }
    setRow({ phase: 'installing', pct: null });
    try {
      const r = (await client.request({ method: 'POST', path: STORE_INSTALL_PATH, body: { id: item.id, hash: item.hash } } as never)).body as StoreChange;
      if (!('ok' in r)) { setRow({ phase: 'failed', message: r.message || tr('chat-moments.storeCouldNotInstall') }); if (r.code === 'changed') void readStore(client, true); return; }
      if (r.job) {
        for (let n = 0; n < 600; n++) {
          await new Promise(res => setTimeout(res, 600));
          let j: StoreJob;
          try { j = (await client.request({ method: 'GET', path: storeJobPath(r.job) } as never)).body as StoreJob; } catch { continue; }
          if ('code' in j) { setRow({ phase: 'failed', message: tr('chat-moments.storeLostTrack') }); return; }
          if (j.done) { if (!j.ok) { setRow({ phase: 'failed', message: j.message || tr('chat-moments.storeCouldNotInstall') }); return; } break; }
          setRow({ phase: 'installing', pct: j.total ? Math.min(100, Math.round(100 * (j.received ?? 0) / j.total)) : null });
        }
      }
      setRow({ phase: 'done' });
      void readStore(client, true);
      window.dispatchEvent(new Event('girru:apps-changed'));
    } catch { setRow({ phase: 'failed', message: tr('chat-moments.storeCouldNotInstall') }); }
  }

  async function undo() {
    if (!item) return;
    try {
      const r = (await client.request({ method: 'POST', path: STORE_UNINSTALL_PATH, body: { id: item.id } } as never)).body as StoreChange;
      // An app that already keeps data of its own asks in the Store window, which saves a copy first.
      if (!('ok' in r)) { if (r.code === 'has_data') onOpen?.(item.id); else setRow({ phase: 'failed', message: r.message || tr('chat-moments.storeCouldNotRemove') }); return; }
      setRow({ phase: 'removed' });
      void readStore(client, true);
      window.dispatchEvent(new Event('girru:apps-changed'));
    } catch { setRow({ phase: 'failed', message: tr('chat-moments.storeCouldNotRemove') }); }
  }

  const right = row.phase === 'asking' || row.phase === 'installing' ? null
    : installed ? <><span className="chat-store-installed"><UiIcon name="check" size={12}/>{included ? tr('chat-moments.storeIncluded') : tr('chat-moments.storeInstalled')}</span>
        {onOpen && <button type="button" className="chat-store-btn" onClick={() => onOpen(found.id)}>{tr('chat-moments.storeOpen')}</button>}</>
    : !owner ? <span className="chat-store-note">{tr('chat-moments.storeOwnerOnly')}</span>
    : <button type="button" className="chat-store-btn" onClick={() => setRow({ phase: 'asking' })}>
        {row.phase === 'failed' ? tr('chat-moments.storeTryAgain') : found.kind === 'specialty' ? tr('chat-moments.storeAdd') : tr('chat-moments.storeInstall')}</button>;

  return <li className="chat-store-row" data-phase={row.phase}>
    <div className="chat-store-main">
      <Tile client={client} item={item} kind={found.kind}/>
      <button type="button" className="chat-store-text" disabled={!onOpen} title={onOpen ? tr('chat-moments.storeDetails') : undefined} onClick={() => onOpen?.(found.id)}>
        <span className="chat-store-name" dir="auto">{name}{verified && <span className="chat-store-tick" title={tr('chat-moments.storeReviewed')}><UiIcon name="shield" size={11}/></span>}</span>
        {(item?.summary || found.summary) && <span className="chat-store-summary" dir="auto">{item?.summary || found.summary}</span>}
        <span className="chat-store-meta">{kindWord(found.kind)}{item?.maker ? ` · ${item.maker}` : ''}</span>
      </button>
      <span className="chat-store-right">{right}</span>
    </div>
    {row.phase === 'asking' && <div className="chat-store-below">
      {!verified && <p className="chat-store-warn"><UiIcon name="alert" size={13}/>{tr('chat-moments.storeNotReviewed')}</p>}
      <p>{asks.length ? tr('chat-moments.storeWillBeAbleTo', { name }) : tr('chat-moments.storeAsksNothing', { name })}</p>
      {asks.length > 0 && <ul>{asks.map(p => <li key={p}>{p}</li>)}</ul>}
      <span className="chat-store-actions">
        <button type="button" className="chat-store-btn" data-main autoFocus onClick={() => void install()}>{found.kind === 'specialty' ? tr('chat-moments.storeAdd') : tr('chat-moments.storeInstall')}</button>
        <button type="button" className="chat-store-btn" onClick={() => setRow({ phase: 'idle' })} onKeyDown={e => { if (e.key === 'Escape') setRow({ phase: 'idle' }); }}>{tr('chat-moments.storeNotNow')}</button>
      </span>
    </div>}
    {row.phase === 'installing' && <div className="chat-store-below" role="status">
      <span className="chat-store-live">{tr('chat-moments.storeInstalling', { name })}</span>
      <span className="chat-store-bar"><i style={{ inlineSize: `${row.pct ?? 30}%` }} data-unknown={row.pct === null ? '' : undefined}/></span>
    </div>}
    {row.phase === 'done' && <div className="chat-store-below chat-store-done" role="status">
      <span><UiIcon name="check" size={12}/>{tr('chat-moments.storeInstalledNow')}</span>
      <button type="button" className="chat-store-btn" onClick={() => void undo()}><UiIcon name="undo" size={12}/>{tr('chat-moments.storeUndo')}</button>
    </div>}
    {row.phase === 'removed' && <div className="chat-store-below" role="status">{tr('chat-moments.storeRemoved', { name })}</div>}
    {row.phase === 'failed' && <div className="chat-store-below" role="alert">{row.message}</div>}
  </li>;
}

/** The card under the agent's reply: up to three Store items, each installable here. */
export function ChatStoreCard({ client, items, owner, onOpen, onShowAll }: { client: SessionClient; items: readonly StoreSuggestion[]; owner: boolean; onOpen?: (id: string) => void; onShowAll?: () => void }) {
  const [data, setData] = useState<StoreData | null>(null);
  useEffect(() => { let live = true; void readStore(client).then(d => { if (live) setData(d); }); return () => { live = false; }; }, [client]);
  if (!items.length) return null;
  return <section className="moment-card chat-store-card" aria-label={tr('chat-moments.fromTheGirruStore')}>
    <p className="chat-store-head"><UiIcon name="store" size={13}/>{tr('chat-moments.girruStore')}</p>
    <ul className="chat-store-list">
      {items.map(x => <StoreRow key={x.id} client={client} owner={owner} found={x} item={data?.items.find(i => i.id === x.id)} onOpen={onOpen}/>)}
    </ul>
    {owner && onShowAll && <button type="button" className="chat-store-all" onClick={onShowAll}>{tr('chat-moments.storeShowAll')}</button>}
  </section>;
}
