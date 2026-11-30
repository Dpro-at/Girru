import { useState } from 'react';
import { Sheet } from './desktop-ui';
import { UiIcon } from './ui-icons';
/**
 * SIGNIN-01 (D5): File › Connect to an Existing Girru… opens this sheet in the Girru window (no separate window).
 * The program checks the address and switches; you sign in there as usual.
 */
export function ConnectSheet({ onClose }: { onClose: () => void }) {
  const [url, setUrl] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!window.dproApp?.connect) return;
    setBusy(true); setError('');
    try { const r = await window.dproApp.connect(url); if (!r.ok) setError(r.error || 'Could not connect.'); }
    catch { setError('Could not connect.'); } finally { setBusy(false); }
  };
  return <Sheet title="Connect to Girru on another computer" onClose={onClose} actions={<><button type="button" onClick={onClose}>Cancel</button><button type="button" className="primary" disabled={busy || !url.trim()} onClick={() => void submit()}><UiIcon name="link" size={14}/>Connect</button></>}>
    <p>Its address, starting with https (or http on this computer, for example through an SSH tunnel). You sign in there as usual.</p>
    <label htmlFor="connect-url">Address</label>
    <input id="connect-url" type="url" placeholder="Address of the other Girru" autoComplete="url" spellCheck={false} value={url} onChange={e => setUrl(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && url.trim()) void submit(); }}/>
    {error && <p role="alert" className="setup-note"><UiIcon name="alert" size={14}/><span>{error}</span></p>}
  </Sheet>;
}
