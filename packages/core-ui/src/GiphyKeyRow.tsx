// GIF-01: optional own GIPHY key, on the Saved keys page. By default GIFs come through Girru (no key needed);
// an owner who prefers their own key saves it here, encrypted by the backend. The key is never shown again.
import { useEffect, useState } from 'react';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import { tr } from './i18n';

type Source = 'girru' | 'own';

export function GiphyKeyRow({ client }: { client: SessionClient }) {
  const [source, setSource] = useState<Source | null>(null);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void client.request({ method: 'GET', path: '/api/gif/settings' } as never).then(r => { if (r.status === 200) setSource((r.body as { source: Source }).source); }, () => {});
  }, [client]);
  const save = async () => {
    setBusy(true); setNote(null);
    const r = await client.request({ method: 'PUT', path: '/api/gif/key', body: { key: value } } as never).catch(() => null);
    setBusy(false); setValue('');
    if (r?.status === 200) { setSource('own'); setEditing(false); setNote(tr('settings.giphyKeySaved')); }
    else setNote((r?.body as { code?: string } | undefined)?.code === 'invalid_key' ? tr('settings.giphyKeyInvalid') : tr('settings.giphyKeyNotSaved'));
  };
  const remove = async () => {
    setBusy(true); setNote(null);
    const r = await client.request({ method: 'DELETE', path: '/api/gif/key' } as never).catch(() => null);
    setBusy(false);
    if (r?.status === 200) { setSource('girru'); setNote(tr('settings.giphyKeyRemoved')); }
  };
  if (source === null) return null;
  return <div className="giphy-key">
    <div className="giphy-key-row">
      <span className="saved-key-name"><b>{tr('settings.giphyKeyTitle')}</b><small>{source === 'own' ? tr('settings.giphyKeyOwn') : tr('settings.giphyKeyGirru')}</small></span>
      {source === 'own'
        ? <button type="button" className="tool" disabled={busy} onClick={() => void remove()} aria-label={tr('settings.giphyKeyRemove')} title={tr('settings.giphyKeyRemove')}><UiIcon name="trash" size={12}/></button>
        : !editing && <button type="button" className="link-button" onClick={() => setEditing(true)}>{tr('settings.giphyKeyUseOwn')}</button>}
    </div>
    {editing && source === 'girru' && <form className="giphy-key-edit" onSubmit={e => { e.preventDefault(); void save(); }}>
      <input type="password" autoComplete="off" spellCheck={false} aria-label={tr('settings.giphyKeyTitle')} placeholder={tr('settings.giphyKeyPlaceholder')} value={value} onChange={e => setValue(e.target.value)} autoFocus/>
      <button type="submit" className="primary" disabled={busy || !value.trim()}>{tr('settings.giphyKeySave')}</button>
      <button type="button" className="link-button" onClick={() => { setEditing(false); setValue(''); }}>{tr('settings.notNow')}</button>
    </form>}
    {note && <p className="chat-export-note" role="status">{note}</p>}
  </div>;
}
