// CHAT-SECRETS-01: the keys saved from the chat. A secret typed in a message is
// stored encrypted by the backend; here the owner sees which ones exist (never
// their values), deletes one, and can move secrets of older chats once.
import { useEffect, useState } from 'react';
import type { ChatSecret, CleanupReport } from './chat-secrets-contract.js';
import { cleanupSecrets, deleteSecret, listSecrets, secretLabel } from './chat-secrets';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import { GiphyKeyRow } from './GiphyKeyRow';
import { tr, trn, dateLocale } from './i18n';

const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }); };
const secrets = (n: number) => tr('settings.secretCount', { count: n }), chats = (n: number) => tr('settings.chatCount', { count: n });

/** The chat chip opens it as a small panel; Settings › Saved keys shows it as a page (`page`). */
export function SavedKeys({ client, owner, highlight, onClose, page = false }: { client: SessionClient; owner: boolean; highlight?: string; onClose?: () => void; page?: boolean }) {
  const [keys, setKeys] = useState<ChatSecret[] | null | 'error'>(null);
  const [scan, setScan] = useState<CleanupReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const load = async () => setKeys((await listSecrets(client)) ?? 'error');
  useEffect(() => { void load(); }, [client]);
  const remove = async (k: ChatSecret) => {
    if (!window.confirm(tr('settings.deleteThisFromTheKey', { secretLabel: String(secretLabel(k.type)) }))) return;
    setNote((await deleteSecret(client, k.id)) ? tr('settings.deletedFromTheKeyStore') : tr('settings.itCouldNotBeDeletedTryAgain'));
    await load();
  };
  const check = async () => { setBusy(true); setNote(null); const r = await cleanupSecrets(client, false); setBusy(false); setScan(r); if (!r) setNote(tr('settings.olderChatsCouldNotBeChecked')); };
  const move = async () => {
    setBusy(true); const r = await cleanupSecrets(client, true); setBusy(false); setScan(null);
    setNote(r ? tr('settings.secretsMovedToTheKeyStore', { secrets: secrets(r.secrets), chats: chats(r.conversations) }) : tr('settings.nothingWasMovedTryAgain'));
    await load();
  };
  return <div className="saved-keys" data-page={page || undefined} role={page ? undefined : 'dialog'} aria-label={tr('settings.savedKeys')} onKeyDown={e => { if (e.key === 'Escape') onClose?.(); }}>
    {!page && <div className="saved-keys-head"><UiIcon name="lock" size={14}/><strong>{tr('settings.savedKeys')}</strong>
      <button type="button" className="tool" onClick={onClose} aria-label={tr('settings.close')}><UiIcon name="close" size={12}/></button></div>}
    <p className="chat-export-hint">{page ? tr('settings.keysTokensAndPasswordsYou') : tr('settings.keysTokensAndPasswordsYou2')}</p>
    {keys === null ? <p className="chat-export-hint" role="status">{tr('settings.loading')}</p>
      : keys === 'error' ? <p className="chat-export-note" role="alert">{tr('settings.theSavedKeysCouldNot')}</p>
        : keys.length === 0 ? <p className="chat-export-hint">{tr('settings.noKeysSavedFromThe')}</p>
          : <ul className="saved-keys-list">{keys.map(k => <li key={k.id} data-highlight={k.id === highlight || undefined}>
            <span className="saved-key-name"><b>{secretLabel(k.type)}</b><code dir="ltr" title={k.id} aria-label={`ending in ${k.id.slice(-4)}`}>···{k.id.slice(-4)}</code></span>
            <span className="saved-key-when">{when(k.createdAt)}{k.lastUsed ? tr('settings.used', { when: String(when(k.lastUsed)) }) : ''}</span>
            <button type="button" className="tool" onClick={() => void remove(k)} aria-label={tr('settings.delete', { secretLabel: String(secretLabel(k.type)), id: String(k.id) })}><UiIcon name="trash" size={12}/></button>
          </li>)}</ul>}
    {owner && page && <GiphyKeyRow client={client}/>}
    {owner && <div className="saved-keys-cleanup">
      {!scan ? <button type="button" className="link-button" disabled={busy} onClick={() => void check()}>{busy ? tr('settings.checking') : tr('settings.checkOlderChatsForSecrets')}</button>
        : scan.secrets === 0 ? <p className="chat-export-hint">{tr('settings.noSecretsFoundInYour')}</p>
          : <><p className="chat-export-hint">{trn('settings.foundInOfSavedBefore', { plural: secrets(scan.secrets), plural2: tr('settings.messageCount', { count: scan.messages }), plural3: chats(scan.conversations) })}</p>
            <div className="chat-export-actions"><button type="button" className="primary" disabled={busy} onClick={() => void move()}>{busy ? tr('settings.moving') : tr('settings.moveToKeyStore')}</button>
              <button type="button" className="link-button" onClick={() => setScan(null)}>{tr('settings.notNow')}</button></div></>}
    </div>}
    {note && <p className="chat-export-note" role="status">{note}</p>}
  </div>;
}
