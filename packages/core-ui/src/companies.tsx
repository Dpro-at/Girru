/**
 * Model providers from the Store: the list, the owner's actions and their sheets (boards MP1, MP3, V9).
 * The key goes from the field straight to the Vault; it is never kept or shown here again.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CompanyMark, rememberCompanies, rememberLogo } from './company-marks';
import { IconButton, Sheet } from './desktop-ui';
import { dateLocale, tr } from './i18n';
import type { Company, CompanyPricing, CompanyRules, RuleChange, SignInState } from './providers-contract.js';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import { SetupSheet, req, useTouchId, vaultBridge, type VaultStatus } from './VaultSection';

export type { Company } from './providers-contract.js';
const CHANGED = 'girru:companies-changed';
/** Every open screen reads the list (and the model menu) again. */
export const companiesChanged = () => window.dispatchEvent(new CustomEvent(CHANGED));
export function useCompaniesChanged(fn: () => void) {
  const last = useRef(fn); last.current = fn;
  useEffect(() => { const go = () => last.current(); window.addEventListener(CHANGED, go); return () => window.removeEventListener(CHANGED, go); }, []);
}
export type CompanyList = { companies: Company[]; asOf: string | null; fresh: boolean } | null;
export function useCompanies(client: SessionClient | null | undefined, on: boolean) {
  const [data, setData] = useState<CompanyList>(null), [failed, setFailed] = useState(false);
  const load = useCallback(async (fresh = false) => {
    if (!client || !on) return;
    const r = await req(client, 'GET', `/api/providers${fresh ? '?fresh=1' : ''}`);
    if (r.status !== 200) { setFailed(true); return; }
    const companies = r.body.providers as Company[];
    rememberCompanies(companies); for (const c of companies) rememberLogo(c.id, c.logo);
    setFailed(false); setData({ companies, asOf: r.body.asOf as string | null, fresh: r.body.fresh === true });
  }, [client, on]);
  useEffect(() => { void load(); }, [load]);
  useCompaniesChanged(() => void load());
  return { data, failed, load };
}

// ---------------------------------------------------------------- the company's rules in plain words
const regionName = (r: string) => {
  if (r === 'global') return tr('model-providers.worldwide');
  if (r === 'EU' || r === 'US') return r;
  try { return new Intl.DisplayNames([dateLocale() ?? 'en'], { type: 'region' }).of(r) ?? r; } catch { return r; }
};
export const regionWords = (list: readonly string[]) => {
  const words = list.map(regionName);
  try { return new Intl.ListFormat(dateLocale(), { type: 'conjunction' }).format(words); } catch { return words.join(', '); }
};
export const keptWords = (d: number | null) => d === null ? tr('model-providers.noFixedLimit') : d === 0 ? tr('model-providers.notKept') : tr('model-providers.days', { count: d });
export const trainWords = (t: CompanyRules['trains']) => t === 'no' ? tr('model-providers.trainNo') : t === 'opt-in' ? tr('model-providers.trainOptIn') : t === 'opt-out' ? tr('model-providers.trainOptOut') : tr('model-providers.trainYes');
export const forwardWords = (f: boolean) => f ? tr('model-providers.forwardsYes') : tr('model-providers.forwardsNo');
export const payWords = (p: CompanyPricing, maker: string) => p === 'free' ? tr('model-providers.payFree') : p === 'free_plan' ? tr('model-providers.payFreePlan', { maker }) : p === 'usage' ? tr('model-providers.payUsage', { maker }) : tr('model-providers.payPlan', { maker });
export function Facts({ rows }: { rows: readonly (readonly [string, ReactNode, string?])[] }) {
  return <dl className="mp-facts">{rows.map(([k, v, old]) => <div key={k}><dt>{k}</dt><dd>{v}{old !== undefined && <s>{old}</s>}</dd></div>)}</dl>;
}
export const WebLink = ({ href, children }: { href: string; children: ReactNode }) => href ? <a className="mp-link" href={href} target="_blank" rel="noopener noreferrer">{children}<UiIcon name="open" size={12}/></a> : null;
export const openWeb = (href: string) => { if (href) window.open(href, '_blank', 'noopener,noreferrer'); };

// ---------------------------------------------------------------- the Vault, opened once
type Res = Awaited<ReturnType<typeof req>>;
/** V9: one unlock where the owner already is. The company's key then stays ready until Girru closes. */
export function UnlockSheet({ client, name, onClose, onDone }: { client: SessionClient; name: string; onClose: () => void; onDone: () => void }) {
  const [status, setStatus] = useState<VaultStatus | null>(null), [pass, setPass] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const touch = useTouchId(), done = useRef(onDone); done.current = onDone;
  useEffect(() => { void req(client, 'GET', '/api/vault').then(r => { if (r.status !== 200) return; const s = r.body as unknown as VaultStatus; if (s.unlocked) done.current(); else setStatus(s); }); }, [client]);
  const unlock = async (body: Record<string, unknown>) => {
    setBusy(true); setError('');
    const r = await req(client, 'POST', '/api/vault/unlock', body); setBusy(false);
    if (r.status === 200) { setPass(''); onDone(); return; }
    setError(r.body.code === 'wait' && typeof r.body.until === 'string' ? tr('vault.waitUntil', { time: new Date(r.body.until).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) }) : typeof r.body.error === 'string' ? r.body.error : tr('vault.somethingWentWrong'));
  };
  const canTouch = !!status?.touchId && touch.available && touch.saved && !status.touchIdNeedsPassphrase;
  const viaTouch = async () => { const k = await vaultBridge()?.unlockWithTouchId(tr('vault.touchReason')); if (k) await unlock({ quickKey: k }); };
  return <Sheet title={tr('model-providers.unlockVault')} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('model-providers.cancel')}</button><button type="button" className="primary" disabled={!pass || busy} onClick={() => void unlock({ passphrase: pass })}>{tr('vault.unlock')}</button></>}>
    <p>{tr('model-providers.unlockWhy', { name })}</p>
    {canTouch && <button type="button" className="mp-touch" disabled={busy} onClick={() => void viaTouch()}><UiIcon name="lock" size={14}/>{tr('vault.useTouchId')}</button>}
    <form onSubmit={e => { e.preventDefault(); if (pass && !busy) void unlock({ passphrase: pass }); }}>
      <label className="dk-field"><span>{canTouch ? tr('model-providers.orPassphrase') : tr('model-providers.passphrase')}</span><input type="password" autoFocus autoComplete="current-password" value={pass} aria-invalid={!!error} onChange={e => setPass(e.target.value)}/></label>
    </form>
    {error && <p className="mp-error" role="alert">{error}</p>}
  </Sheet>;
}
/**
 * Runs an owner action; when the Vault is locked or not set up yet, its own sheet comes first and the
 * action goes on by itself. While `sheet` is there it is drawn instead of the caller's own sheet.
 */
export function useVaultGate(client: SessionClient | null | undefined, name: string) {
  const [ask, setAsk] = useState<{ kind: 'unlock' | 'setup'; go: (ok: boolean) => void } | null>(null);
  const touch = useTouchId(), made = useRef(false);
  const run = async (act: () => Promise<Res>): Promise<Res | null> => {
    for (;;) {
      const r = await act(), kind = r.body.code === 'provider_vault_locked' ? 'unlock' as const : r.body.code === 'no_vault' ? 'setup' as const : null;
      if (!kind) return r;
      const ok = await new Promise<boolean>(go => setAsk({ kind, go }));
      setAsk(null); if (!ok) return null;
    }
  };
  const sheet = !ask || !client ? null : ask.kind === 'unlock' ? <UnlockSheet client={client} name={name} onClose={() => ask.go(false)} onDone={() => ask.go(true)}/>
    : <SetupSheet client={client} touchAvailable={touch.available} onDone={() => { made.current = true; }} onClose={() => { ask.go(made.current); made.current = false; }}/>;
  return { run, sheet };
}

// ---------------------------------------------------------------- actions
const signInFailed = (key: boolean) => key ? tr('model-providers.signInFailedKey') : tr('model-providers.signInFailed');
const why = (code: unknown, name: string): string => {
  switch (code) {
    case 'provider_key_refused': return tr('model-providers.keyRefusedSheet', { name });
    case 'provider_signin_ended': return signInFailed(true);
    case 'version_changed': case 'provider_changed': return tr('model-providers.entryChanged', { name });
    case 'provider_gone': return tr('model-providers.gone', { name });
    case 'provider_busy': return tr('model-providers.busyTryLater', { name });
    case 'provider_timeout': case 'provider_unreachable': case 'provider_unavailable': return tr('model-providers.didNotAnswer', { name });
    default: return tr('model-providers.didNotWork');
  }
};
export const putCompany = (client: SessionClient, id: string, body: Record<string, unknown>) => req(client, 'PUT', `/api/providers/${id}`, body);

/** MP1: read, paste the key once, done. The same sheet changes the key later. */
export function KeySheet({ client, company, change, onClose, onDone }: { client: SessionClient; company: Company; change?: boolean; onClose: () => void; onDone: () => void }) {
  const [key, setKey] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const gate = useVaultGate(client, company.name), field = useRef<HTMLInputElement>(null), info = company.info;
  const go = async () => {
    if (!info || busy || !key.trim()) return;
    setBusy(true); setError('');
    const r = await gate.run(() => putCompany(client, company.id, change ? { action: 'change_key', key: key.trim() } : { action: 'turn_on', version: info.version, key: key.trim() }));
    setBusy(false);
    if (!r) return;
    if (r.status === 200) { setKey(''); companiesChanged(); onDone(); return; }
    setError(why(r.body.code, company.name));
    if (r.body.code === 'version_changed') companiesChanged();
    if (r.body.code === 'provider_key_refused') { field.current?.focus(); field.current?.select(); }
  };
  if (gate.sheet) return <>{gate.sheet}</>;
  if (!info) return null;
  return <Sheet title={change && company.way !== 'signin' ? tr('model-providers.changeKeyTitle', { name: company.name }) : tr('model-providers.use', { name: company.name })} mark={<CompanyMark id={company.id} size={36}/>} onClose={onClose} actions={<><button type="button" onClick={onClose}>{tr('model-providers.cancel')}</button><button type="button" className="primary" disabled={!key.trim() || busy} onClick={() => void go()}>{busy ? tr('model-providers.checking') : change ? tr('model-providers.save') : tr('model-providers.turnOn')}</button></>}>
    {change ? <p>{company.way === 'signin' ? tr('model-providers.keyInsteadText') : tr('model-providers.changeKeyText')}</p> : <BeforeYouConnect info={info}/>}
    <form onSubmit={e => { e.preventDefault(); void go(); }}>
      <div className="mp-key-line"><label htmlFor={`mp-key-${company.id}`}>{tr('model-providers.yourKey')}</label><WebLink href={info.keyPageUrl}>{tr('model-providers.getAKey')}</WebLink></div>
      <input id={`mp-key-${company.id}`} ref={field} className="mp-key" type="password" autoFocus autoComplete="off" spellCheck={false} maxLength={4000} value={key} aria-invalid={!!error} onChange={e => { setKey(e.target.value); setError(''); }}/>
      {error && <p className="mp-error" role="alert">{error}</p>}
    </form>
    <p className="mp-kept"><UiIcon name="lock" size={14}/><span>{tr('model-providers.keptInVault')}{!change && ` ${tr('model-providers.testMessage')}`}</span></p>
  </Sheet>;
}

/** What the owner reads before connecting: where messages go and what the company says. */
function BeforeYouConnect({ info }: { info: NonNullable<Company['info']> }) {
  const p = info.privacy;
  return <><p>{p.forwards ? tr('model-providers.goesToAndOn', { maker: info.maker }) : tr('model-providers.goesTo', { maker: info.maker })}</p><h4 className="mp-says">{tr('model-providers.companySays')}</h4>
    <Facts rows={[[tr('model-providers.keptFor'), keptWords(p.retentionDays)], [tr('model-providers.training'), trainWords(p.trains)], [tr('model-providers.youPay'), payWords(info.pricing.model, info.maker)]]}/></>;
}
const POLL_MS = 1500;
/** MP7: sign in on the company's own page. `again` goes straight there: the rules were read before. */
export function SignInSheet({ client, company, again, onKey, onClose, onDone }: { client: SessionClient; company: Company; again?: boolean; /** Only when the company also takes keys. */ onKey?: () => void; onClose: () => void; onDone: () => void }) {
  const [step, setStep] = useState<'ask' | 'waiting' | 'saving'>('ask'), [code, setCode] = useState<string | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const gate = useVaultGate(client, company.name), info = company.info, live = useRef(false), alive = useRef(true), began = useRef(false);
  const url = `/api/providers/${company.id}/sign-in`, name = company.name;
  const stop = () => { if (!live.current) return; live.current = false; void req(client, 'DELETE', url); };
  // Closing the sheet in any way stops the sign-in: nothing is kept.
  useEffect(() => { alive.current = true; return () => { alive.current = false; stop(); }; }, []);
  const failed = (text: string) => { live.current = false; setCode(null); setStep('ask'); setError(text); };
  const begin = async () => {
    if (!info || busy) return;
    setBusy(true); setError('');
    const r = await gate.run(() => putCompany(client, company.id, { action: 'sign_in', version: info.version }));
    if (r?.status === 200) live.current = true;
    if (!alive.current) { stop(); return; }
    setBusy(false);
    if (!r) { if (again) onClose(); return; }
    if (r.status !== 200) { failed(why(r.body.code, name)); if (r.body.code === 'version_changed') companiesChanged(); return; }
    const s = r.body.signIn as SignInState;
    if (s.state === 'failed') { failed(why('provider_unreachable', name)); return; }
    setCode(s.code); setStep('waiting');
  };
  const save = async () => {
    setStep('saving');
    const r = await gate.run(() => putCompany(client, company.id, { action: 'sign_in_finish' }));
    if (r?.status === 200) { live.current = false; companiesChanged(); if (alive.current) onDone(); return; }
    if (!alive.current) return;
    if (!r) { onClose(); return; } // the Vault stayed locked
    failed(r.body.code === 'provider_signin_ended' ? signInFailed(!!onKey) : why(r.body.code, name));
  };
  useEffect(() => { if (again && !began.current) { began.current = true; void begin(); } }, []);
  useEffect(() => {
    if (step !== 'waiting') return;
    let on = true, timer = 0;
    const look = async () => {
      const r = await req(client, 'GET', url); if (!on) return;
      const s = r.status === 200 ? r.body.signIn as SignInState : null;
      if (s?.state === 'ready') void save(); else if (s?.state === 'failed') failed(signInFailed(!!onKey)); else timer = window.setTimeout(() => void look(), POLL_MS);
    };
    timer = window.setTimeout(() => void look(), POLL_MS);
    return () => { on = false; window.clearTimeout(timer); };
  }, [step]);
  if (gate.sheet) return <>{gate.sheet}</>;
  if (!info) return null;
  const mark = <CompanyMark id={company.id} size={36}/>, cancel = <button type="button" onClick={onClose}>{tr('model-providers.cancel')}</button>;
  const open = () => void putCompany(client, company.id, { action: 'sign_in_page' });
  const wait = <p className="mp-wait" role="status"><span className="spinner" aria-hidden="true"/>{step === 'saving' ? tr('model-providers.checking') : tr('model-providers.waitingFor', { name })}</p>;
  if (step !== 'ask' && code) return <Sheet key="code" title={tr('model-providers.enterCode')} mark={mark} onClose={onClose} actions={<>{cancel}<button type="button" className="primary" disabled={step === 'saving'} onClick={open}>{tr('model-providers.openPage')}</button></>}>
    <p>{tr('model-providers.typeCode', { name })}</p>
    <div className="mp-code" dir="ltr"><code>{code}</code><IconButton icon="copy" label={tr('model-providers.copyCode')} onClick={() => { void navigator.clipboard?.writeText(code).catch(() => undefined); }}/></div>
    {wait}
  </Sheet>;
  if (step !== 'ask') return <Sheet key="browser" title={tr('model-providers.finishInBrowser')} mark={mark} onClose={onClose} actions={<><button type="button" className="mp-start" disabled={step === 'saving'} onClick={open}>{tr('model-providers.openPageAgain')}</button>{cancel}</>}>
    <p>{tr('model-providers.allowThere', { name })}</p>{wait}
  </Sheet>;
  return <Sheet key="ask" title={again ? tr('model-providers.signInTo', { name }) : tr('model-providers.use', { name })} mark={mark} onClose={onClose} actions={<>{onKey && <button type="button" className="mp-start" disabled={busy} onClick={onKey}>{tr('model-providers.keyInstead')}</button>}{cancel}<button type="button" className="primary" disabled={busy} onClick={() => void begin()}>{tr('model-providers.signIn')}</button></>}>
    {!again && <BeforeYouConnect info={info}/>}
    <p className="mp-kept"><UiIcon name="lock" size={14}/><span>{tr('model-providers.signInKept')} {tr('model-providers.testMessage')}</span></p>
    {error && <p className="mp-error" role="alert">{error}</p>}
  </Sheet>;
}
/** Get, Change key and Sign in again: the easiest way the company offers comes first, the key stays one click away. */
export function ConnectSheet({ client, company, change, way, onClose, onDone }: { client: SessionClient; company: Company; /** Already added. */ change?: boolean; way?: 'key' | 'signin'; onClose: () => void; onDone: () => void }) {
  const info = company.info, [mode, setMode] = useState(way ?? (change && company.way ? company.way : info?.signIn ? 'signin' : 'key'));
  const signIn = !!info?.signIn && (mode === 'signin' || !info.keyPageUrl);
  return signIn ? <SignInSheet client={client} company={company} again={change} onKey={info?.keyPageUrl ? () => setMode('key') : undefined} onClose={onClose} onDone={onDone}/>
    : <KeySheet client={client} company={company} change={change} onClose={onClose} onDone={onDone}/>;
}

/** MP3: what changed, old and new side by side; nothing is sent until the owner agrees. */
export function RulesSheet({ client, company, onClose, onDone }: { client: SessionClient; company: Company; onClose: () => void; onDone: (agreed: boolean) => void }) {
  const gate = useVaultGate(client, company.name), [error, setError] = useState(''), [busy, setBusy] = useState(false), info = company.info, before = company.before;
  if (gate.sheet) return <>{gate.sheet}</>;
  if (!info || !before) return null;
  const act = async (body: Record<string, unknown>, agreed: boolean) => {
    setBusy(true); setError('');
    const r = await gate.run(() => putCompany(client, company.id, body)); setBusy(false);
    if (!r) return;
    companiesChanged();
    if (r.status === 200) onDone(agreed); else setError(why(r.body.code, company.name));
  };
  const p = info.privacy, row: Record<RuleChange, readonly [string, ReactNode, string?]> = {
    address: [tr('model-providers.address'), tr('model-providers.addressNew')],
    retention: [tr('model-providers.keptFor'), keptWords(p.retentionDays), keptWords(before.retentionDays)],
    training: [tr('model-providers.training'), trainWords(p.trains), trainWords(before.trains)],
    forwarding: [tr('model-providers.passedOn'), forwardWords(p.forwards), forwardWords(before.forwards)],
    regions: [tr('model-providers.storedIn'), regionWords(p.regions), regionWords(before.regions)],
    pricing: [tr('model-providers.youPay'), payWords(info.pricing.model, info.maker), payWords(before.pricing, info.maker)],
  };
  return <Sheet title={tr('model-providers.changedRules', { name: company.name })} mark={<CompanyMark id={company.id} size={36}/>} onClose={onClose} actions={<><button type="button" className="mp-start" disabled={busy} onClick={() => void act({ action: 'off' }, false)}>{tr('model-providers.turnOff')}</button><button type="button" onClick={onClose}>{tr('model-providers.later')}</button><button type="button" className="primary" disabled={busy} onClick={() => void act({ action: 'agree', version: info.version }, true)}>{tr('model-providers.agree')}</button></>}>
    <p>{tr('model-providers.pausedUntil')}</p>
    <h4 className="mp-says">{tr('model-providers.companySays')}</h4>
    <Facts rows={company.changes.map(c => row[c])}/>
    <WebLink href={p.policyUrl}>{tr('model-providers.privacy')}</WebLink>
    {error && <p className="mp-error" role="alert">{error}</p>}
  </Sheet>;
}
