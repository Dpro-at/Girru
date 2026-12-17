import {UiIcon} from './ui-icons';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { SessionClient } from './session';
import type { Connection, Publication } from './connections-contract.js';
import { CONNECTIONS_PATH } from './connections-contract.js';
import { tr, trn, dateLocale } from './i18n';

const GENVR = `${CONNECTIONS_PATH}/genvr`;
const STATUS: Record<Connection['status'], string> = { not_connected: 'settings.genvrNotConnected', connecting: 'settings.genvrConnecting', connected: 'settings.genvrConnected', expired: 'settings.genvrExpiredConnectAgain', error: 'settings.genvrNotConnected' };
const MESSAGES: Record<string, string> = {
  relink_required: 'settings.genvrLinkExpiredOrRevoked',
  missing_scope: 'settings.genvrLinkDoesNotAllowAction',
  not_found: 'settings.genvrWorldNotYours',
  conflict: 'settings.genvrWorldChanged',
  link_expired: 'settings.genvrApprovalCodeExpired',
  other_account: 'settings.genvrTestWorldOtherAccount',
  published_unpublish_first: 'settings.genvrTestWorldAlreadyPublished',
  upload_first: 'settings.genvrUploadTestWorldFirst',
  forbidden: 'settings.genvrOnlyOwnerManagesConnections',
  unavailable: 'settings.genvrCouldNotBeReached',
};
const message = (code?: string) => tr((code && MESSAGES[code]) || 'settings.genvrRequestFailed');
const CONTENT = { violence: false, blood: false, horror: false, romance: false, userChat: false, paidItems: false };
const CONTENT_LABELS: Record<keyof typeof CONTENT, string> = { violence: 'settings.contentViolence', blood: 'settings.contentBlood', horror: 'settings.contentHorror', romance: 'settings.contentRomance', userChat: 'settings.contentVisitorsCanChat', paidItems: 'settings.contentPaidItems' };
/** "Girru may" in plain words (AA5); a code Girru does not know yet is shown as it is. */
const SCOPE_WORDS: Record<string, string> = { 'worlds:read': 'settings.scopeSeeYourSpaces', 'worlds:write': 'settings.scopeSaveWorldsAsPrivateDrafts', 'worlds:publish': 'settings.scopePublishOnlyAfterYouAgree', 'worlds:join': 'settings.scopeJoinWorlds' };
export const scopeWords = (scope: string) => SCOPE_WORDS[scope] ? tr(SCOPE_WORDS[scope]) : scope;
const date = (v: string | null) => v ? new Date(v).toLocaleString(dateLocale()) : '';

/** Apps › Accounts (AA5): online accounts linked to this Girru, today GenVR (owner only). */
export function ConnectionsSettings({ client, onOpenGenvr }: { client: SessionClient; onOpenGenvr?: () => void }) {
  const owner = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot).user?.role === 'owner';
  const [genvr, setGenvr] = useState<Connection>();
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState(''), [confirmOff, setConfirmOff] = useState(false), [testing, setTesting] = useState(false);
  const send = useCallback(async (method: 'GET' | 'POST', path: string, body?: unknown) => {
    const r = await client.request({ method, path, ...(body === undefined ? {} : { body }) } as never);
    return { ok: r.status === 200, body: r.body as Record<string, any> };
  }, [client]);
  const load = useCallback(async () => {
    try { const r = await send('GET', CONNECTIONS_PATH); if (!r.ok) { setPhase('error'); return; } setGenvr(r.body.connections.find((c: Connection) => c.id === 'genvr')); setPhase('ready'); }
    catch { setPhase('error'); }
  }, [send]);
  useEffect(() => { if (owner) void load(); }, [owner, load]);
  // While the owner approves on the Genvr website, the backend polls; the page only reads the state.
  useEffect(() => { if (genvr?.status !== 'connecting') return; const t = setInterval(() => void load(), 3000); return () => clearInterval(t); }, [genvr?.status, load]);
  const act = async (path: string, body: unknown) => {
    if (busy) return; setBusy(true); setNotice('');
    try { const r = await send('POST', path, body); if (r.ok) setGenvr(r.body.connection); else setNotice(message(r.body?.code)); }
    catch { setNotice(message()); } finally { setBusy(false); setConfirmOff(false); }
  };
  if (!owner) return <section aria-label={tr('settings.accounts')}><p className="fine-print">{tr('settings.onlyTheOwnerCanSee')}</p></section>;
  const linked = genvr?.status === 'connected';
  return <section aria-label={tr('settings.accounts')} className="connections apps-accounts"><div className="apps-panes" data-selected={!!genvr}>
    <div className="apps-list">
      {phase === 'loading' && <p role="status" className="apps-empty">{tr('settings.loadingConnections')}</p>}
      {phase === 'error' && <div role="alert" className="apps-empty"><p>{tr('settings.connectionsCouldNotBeLoaded')}</p><button type="button" onClick={() => void load()}>{tr('settings.tryAgain')}</button></div>}
      {genvr && <div role="listbox" aria-label={tr('settings.accounts')}><button type="button" role="option" aria-selected="true" className="apps-row"><span className="apps-icon" data-app="genvr"><UiIcon name="globe" size={18}/></span><span><strong>GenVR</strong><small>{tr('settings.yourWorldAccount')}</small></span><span className="st-state" data-state={linked ? 'ready' : genvr.status === 'expired' ? 'warn' : 'off'}><i aria-hidden="true"/>{tr(STATUS[genvr.status])}</span></button></div>}
      <p className="apps-help">{tr('settings.moreAccountsWillAppearHere')}</p>
    </div>
    <aside className="apps-inspector" aria-label={tr('settings.selectedAccount')}>{genvr && <article className="connection-card" aria-label={tr('settings.genvrConnection')}>
      <div className="apps-inspector-head"><span className="apps-tile-icon" data-app="genvr" aria-hidden="true"><UiIcon name="globe" size={22}/></span><div><h3>GenVR</h3><p className="apps-inspector-line" role="status">{linked && genvr.account ? tr('settings.connected', { name: String(genvr.account.name) }) : tr(STATUS[genvr.status])}</p></div>
        {(linked || genvr.status === 'expired') && <details className="st-menu"><summary className="tool" aria-label={tr('settings.moreForGenvr')} title={tr('settings.more')}><UiIcon name="more" size={15}/></summary><div role="menu">{linked && <button type="button" role="menuitem" onClick={e => { e.currentTarget.closest('details')?.removeAttribute('open'); setTesting(true); }}>{tr('settings.tryPublishingATestWorld')}</button>}<button type="button" role="menuitem" disabled={busy} onClick={e => { e.currentTarget.closest('details')?.removeAttribute('open'); setConfirmOff(true); }}>{tr('settings.disconnect')}</button></div></details>}</div>
      {genvr.status === 'connecting' && genvr.pending && <div className="connection-pending">
        <p>{trn('settings.openGenvrSignInAnd', { b: <b>Girru</b> })}</p>
        <p className="connection-code" aria-label={tr('settings.approvalCode')}>{genvr.pending.userCode}</p>
        <div className="connection-actions"><a className="button primary" href={genvr.pending.verificationUri} target="_blank" rel="noopener noreferrer">{tr('settings.openGenvrToApprove')}</a>
          <button type="button" disabled={busy} onClick={() => void act(`${GENVR}/cancel`, {})}>{tr('settings.cancel')}</button></div>
        <p className="fine-print">{trn('settings.waitingForYourOkThe', { date: date(genvr.pending.expiresAt) })}</p>
      </div>}
      {linked && <><h4>{tr('settings.girruMay')}</h4><ul className="apps-may-list">{genvr.scopes.map(x => <li key={x}>{scopeWords(x)}</li>)}</ul><dl className="apps-facts"><dt>{tr('settings.linked')}</dt><dd>{date(genvr.linkedAt)}</dd><dt>{tr('settings.validUntil')}</dt><dd>{date(genvr.expiresAt)}</dd></dl></>}
      {genvr.error && genvr.status !== 'connecting' && <p role="alert" className="error">{message(genvr.error)}</p>}
      {confirmOff && <div className="apps-confirm" role="alertdialog" aria-label={tr('settings.disconnectGenvr')}><p>{tr('settings.disconnectGenvrGirruRemovesThe')}</p><div className="connection-actions"><button type="button" onClick={() => setConfirmOff(false)}>{tr('settings.keep2')}</button><button type="button" className="danger" disabled={busy} onClick={() => void act(`${GENVR}/disconnect`, { confirm: true })}>{tr('settings.disconnect2')}</button></div></div>}
      <div className="apps-actions">
        {(genvr.status === 'not_connected' || genvr.status === 'error' || genvr.status === 'expired') && <button type="button" className="primary" disabled={busy} onClick={() => void act(`${GENVR}/link`, {})}>{genvr.status === 'expired' ? tr('settings.connectAgain') : tr('settings.connectGenvr')}</button>}
        {linked && onOpenGenvr && <button type="button" className="primary" onClick={onOpenGenvr}>{tr('settings.openGenvr')}</button>}
      </div>
      {notice && <p role="alert" className="error">{notice}</p>}
      {!linked && genvr.status !== 'connecting' && <p className="fine-print">{tr('settings.connectShowsACodeTo')}</p>}
      {linked && testing && <details open className="preference-help" onToggle={e => { if (!e.currentTarget.open) setTesting(false); }}><summary>{tr('settings.tryPublishingATestWorld2')}</summary><TestPublication send={send}/></details>}
    </article>}</aside>
  </div></section>;
}

function TestPublication({ send }: { send: (method: 'GET' | 'POST', path: string, body?: unknown) => Promise<{ ok: boolean; body: Record<string, any> }> }) {
  const [pub, setPub] = useState<Publication | null>(null), [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  const [uploadOk, setUploadOk] = useState(false), [publishOk, setPublishOk] = useState(false);
  const [title, setTitle] = useState(() => tr('settings.girruTestWorld')), [type, setType] = useState<'social' | 'game' | 'event'>('social'), [access, setAccess] = useState<'public' | 'friends' | 'invite'>('public');
  const [content, setContent] = useState(CONTENT);
  useEffect(() => { void send('GET', `${GENVR}/publications`).then(r => { if (r.ok) setPub(r.body.publications.find((p: Publication) => p.localId === 'dpro.publication.test') ?? null); }).catch(() => undefined); }, [send]);
  const run = async (path: string, body: unknown) => {
    if (busy) return; setBusy(true); setNotice('');
    try { const r = await send('POST', path, body); if (r.ok) setPub(r.body.publication); else setNotice(message(r.body?.code)); }
    catch { setNotice(message()); } finally { setBusy(false); setUploadOk(false); setPublishOk(false); }
  };
  return <section className="connection-publish" aria-label={tr('settings.testWorldPublication')}>
    <h4>{tr('settings.testWorldPublication')}</h4>
    <p className="fine-print">{tr('settings.aNewSmallWorldMade')}</p>
    {pub && <dl className="settings-facts"><dt>{tr('settings.genvrWorld')}</dt><dd>{pub.serverId}</dd><dt>{tr('settings.state')}</dt><dd>{pub.status === 'published' ? `Published (${pub.access})` : tr('settings.privateDraft')} {trn('settings.version', { version: pub.version })}</dd>{pub.link && <><dt>{tr('settings.link')}</dt><dd><a href={pub.link} target="_blank" rel="noopener noreferrer">{pub.link}</a></dd></>}</dl>}
    {pub?.status !== 'published' && <>
      <label className="check"><input type="checkbox" checked={uploadOk} disabled={busy} onChange={e => setUploadOk(e.target.checked)}/>{pub ? tr('settings.uploadTheTestWorldAgain') : tr('settings.createOnePrivateDraftOn')}</label>
      <div className="connection-actions"><button type="button" disabled={busy || !uploadOk} onClick={() => void run(`${GENVR}/test-world/upload`, { confirm: true })}>{pub ? tr('settings.uploadAgain') : tr('settings.createDraftAndUpload')}</button></div>
    </>}
    {pub && pub.status === 'draft' && pub.version > 0 && <fieldset className="connection-form" disabled={busy}><legend>Publish (separate confirmation)</legend>
      <label className="field"><span>{tr('settings.title')}</span><input value={title} maxLength={120} onChange={e => setTitle(e.target.value)}/></label>
      <label className="field"><span>{tr('settings.type')}</span><select value={type} onChange={e => setType(e.target.value as typeof type)}><option value="social">{tr('settings.social')}</option><option value="game">{tr('settings.game')}</option><option value="event">{tr('settings.event')}</option></select></label>
      <label className="field"><span>{tr('settings.whoCanEnter')}</span><select value={access} onChange={e => setAccess(e.target.value as typeof access)}><option value="public">Everyone (public)</option><option value="friends">{tr('settings.friends')}</option><option value="invite">{tr('settings.inviteOnly')}</option></select></label>
      <p className="fine-print">{tr('settings.contentQuestionsAnswerTruthfullyGenvr')}</p>
      {(Object.keys(CONTENT) as (keyof typeof CONTENT)[]).map(k => <label key={k} className="check"><input type="checkbox" checked={content[k]} onChange={e => setContent({ ...content, [k]: e.target.checked })}/>{tr(CONTENT_LABELS[k])}</label>)}
      <label className="check"><input type="checkbox" checked={publishOk} onChange={e => setPublishOk(e.target.checked)}/>{tr('settings.publishThisWorldOnGenvr')}{title.trim() || '…'}” ({access}).</label>
      <div className="connection-actions"><button type="button" className="primary" disabled={!publishOk || !title.trim()} onClick={() => void run(`${GENVR}/test-world/publish`, { confirm: true, title: title.trim(), type, access, content })}>{tr('settings.publish')}</button></div>
    </fieldset>}
    {notice && <p role="alert" className="error">{notice}</p>}
  </section>;
}
