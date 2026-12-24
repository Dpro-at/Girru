/** Companies from the Store in the model menu (MP2) and their cards in the chat (MP3, V9, MP5). */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { companiesChanged, ConnectSheet, openWeb, RulesSheet, UnlockSheet, useCompanies } from './companies';
import { CompanyMark } from './company-marks';
import type { ModelOption } from './conversations';
import { tr } from './i18n';
import type { ProviderCode } from './providers-contract.js';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import type { UiIconName } from './ui-icons';
import { req } from './VaultSection';

type Group = { id: string; name: string; usable: boolean; models: ModelOption[] };
export function companyGroups(models: readonly ModelOption[]): Group[] {
  const out = new Map<string, Group>();
  for (const m of models) {
    if (!m.company) continue;
    const g = out.get(m.company) ?? { id: m.company, name: m.companyName ?? m.company, usable: m.companyState === 'ready' || m.companyState === 'locked', models: [] };
    g.models.push(m); out.set(m.company, g);
  }
  return [...out.values()];
}
/** The few models a menu shows first: the picked one, the favourites, then the company's own first ones. */
export function firstModels(models: readonly ModelOption[], value: string, max = 3): ModelOption[] {
  const first = [...models.filter(m => m.favourite), ...models.filter(m => !m.favourite)].slice(0, max), picked = models.find(m => m.id === value);
  return picked && !first.includes(picked) ? [picked, ...first.slice(0, max - 1)] : first;
}
const Pick = ({ m, value, disabled, onPick }: { m: ModelOption; value: string; disabled?: boolean; onPick: (id: string) => void }) =>
  <button type="button" role="radio" aria-checked={m.id === value} disabled={disabled} className="pop-row" onClick={() => onPick(m.id)}><span className="pop-text"><b>{m.label}</b></span>{m.id === value && <span className="mp-check"><UiIcon name="check" size={13}/></span>}</button>;

/** One group per company, with its logo; "All models" opens the company's whole list. */
export function CompanyModelGroups({ models, value, onPick, onAll }: { models: readonly ModelOption[]; value: string; onPick: (id: string) => void; onAll: (company: string) => void }) {
  return <>{companyGroups(models).map(g => { const first = firstModels(g.models, value); return <div key={g.id} role="group" aria-label={g.name}>
    <p className="pop-title"><CompanyMark id={g.id} size={14}/>{g.name}<span>{g.usable ? tr('model-providers.paidByUse') : tr('model-providers.needsYouSmall')}</span></p>
    {first.map(m => <Pick key={m.id} m={m} value={value} disabled={!g.usable} onPick={onPick}/>)}
    {g.usable && g.models.length > first.length && <button type="button" className="pop-row" onClick={() => onAll(g.id)}><span className="pop-text"><b>{tr('model-providers.allModels')}</b></span><span className="mp-check"><UiIcon name="chevron" size={12}/></span></button>}
  </div>; })}</>;
}
const SHOWN = 150;
/** The whole list of one company: search, favourites first, a star on each row (the phone only picks). */
export function AllCompanyModels({ client, company, models, value, onPick, onBack }: { client?: SessionClient | null; company: string; models: readonly ModelOption[]; value: string; onPick: (id: string) => void; onBack: () => void }) {
  const g = companyGroups(models).find(x => x.id === company), [q, setQ] = useState(''), [stars, setStars] = useState<Record<string, boolean>>({});
  if (!g) return null;
  const fav = (m: ModelOption) => stars[m.id] ?? m.favourite === true;
  const star = async (m: ModelOption) => {
    if (!client) return; const on = !fav(m); setStars(s => ({ ...s, [m.id]: on }));
    const r = await req(client, 'PUT', `/api/providers/${company}/favourite`, { model: m.id.slice(m.id.indexOf('/') + 1), on });
    if (r.status !== 200) setStars(s => ({ ...s, [m.id]: !on })); else companiesChanged();
  };
  const found = g.models.filter(m => !q || `${m.label} ${m.id}`.toLowerCase().includes(q.toLowerCase())), favs = q ? [] : found.filter(fav), rest = q ? found : found.filter(m => !fav(m));
  const row = (m: ModelOption) => <div key={m.id} className="mp-model"><Pick m={m} value={value} onPick={onPick}/>{client && <button type="button" className="mp-star" aria-pressed={fav(m)} aria-label={tr('model-providers.favourite', { name: m.label })} title={tr('model-providers.favourite', { name: m.label })} onClick={() => void star(m)}><UiIcon name="star" size={13}/></button>}</div>;
  return <>
    <div className="mp-all-head"><button type="button" className="tool" aria-label={tr('model-providers.back')} title={tr('model-providers.back')} onClick={onBack}><UiIcon name="chevron-left" size={14}/></button><CompanyMark id={g.id} size={22}/><b>{g.name}</b></div>
    <input className="pop-search" placeholder={tr('model-providers.searchModels')} aria-label={tr('model-providers.searchModels')} value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && found[0]) { e.preventDefault(); onPick(found[0].id); } }}/>
    {favs.length > 0 && <><p className="pop-title">{tr('model-providers.favourites')}</p>{favs.map(row)}</>}
    {rest.length > 0 && <>{!q && <p className="pop-title">{tr('model-providers.all')}</p>}{rest.slice(0, SHOWN).map(row)}</>}
    {rest.length > SHOWN && <p className="pop-note">{tr('model-providers.searchForMore')}</p>}
    {!found.length && <p className="pop-note">{tr('model-providers.noModelFound')}</p>}
  </>;
}

function Card({ icon, title, text, alert, children }: { icon: UiIconName; title: string; text: string; alert?: boolean; children?: ReactNode }) {
  return <div className="mp-card" role={alert ? 'alert' : 'status'}><UiIcon name={icon} size={16}/><div className="mp-card-text"><strong>{title}</strong><span>{text}</span></div><div className="mp-card-actions">{children}</div></div>;
}
/** The company asked to slow down: Girru goes on by itself, the seconds count down. */
export function CompanyWaitCard({ name, until, onOther }: { name: string; until: number; onOther: () => void }) {
  const left = () => Math.max(0, Math.ceil((until - Date.now()) / 1000)), [seconds, setSeconds] = useState(left);
  useEffect(() => { setSeconds(left()); const t = window.setInterval(() => setSeconds(left()), 1000); return () => window.clearInterval(t); }, [until]);
  return <Card icon="clock" title={tr('model-providers.asksToWait', { name })} text={tr('model-providers.againIn', { count: seconds })}><button type="button" onClick={onOther}>{tr('model-providers.otherModel')}</button></Card>;
}

/**
 * Why this reply did not come, and one way out. The message stays; the model is never changed for the owner.
 * On the phone the key, the rules and the Vault stay on the computer; there the message is sent again once the Vault is open.
 */
export function CompanyProblemCard({ client, code, company, name, phone, onOther, onRetry, waiting }: { client: SessionClient; code: ProviderCode; company: string | null; name: string; phone: boolean; onOther: () => void; onRetry?: () => void; /** Phone: true once the company can answer again. */ waiting?: () => Promise<boolean> }) {
  const { data } = useCompanies(client, !phone && !!company), c = data?.companies.find(x => x.id === company), [sheet, setSheet] = useState<'unlock' | 'key' | 'rules' | null>(null);
  const retry = useRef(onRetry), ready = useRef(waiting); retry.current = onRetry; ready.current = waiting;
  const locked = code === 'provider_vault_locked';
  useEffect(() => {
    if (!phone || !locked) return;
    let done = false;
    const t = window.setInterval(() => { if (document.visibilityState !== 'visible') return; void ready.current?.().then(ok => { if (ok && !done) { done = true; window.clearInterval(t); retry.current?.(); } }).catch(() => undefined); }, 5000);
    return () => { done = true; window.clearInterval(t); };
  }, [phone, locked]);
  const other = <button type="button" onClick={onOther}>{tr('model-providers.otherModel')}</button>, again = onRetry && <button type="button" onClick={onRetry}>{tr('model-providers.tryAgain')}</button>;
  const after = () => { setSheet(null); onRetry?.(); };
  const kept = tr('model-providers.messageKept');
  const body = (): ReactNode => {
    switch (code) {
      case 'provider_vault_locked': return phone ? <Card alert icon="lock" title={tr('model-providers.unlockOnComputer')} text={tr('model-providers.messageWaits')}>{other}</Card>
        : <Card alert icon="lock" title={tr('model-providers.unlockForReply')} text={tr('model-providers.keyKeptThere', { name })}>{other}<button type="button" onClick={() => setSheet('unlock')}>{tr('model-providers.unlock')}</button></Card>;
      case 'provider_key_refused': case 'provider_needs_key': return <Card alert icon="key" title={code === 'provider_needs_key' ? tr('model-providers.needsKey', { name }) : tr('model-providers.keyRefused', { name })} text={phone ? tr('model-providers.changeOnComputer') : kept}>{other}{!phone && <button type="button" disabled={!c?.info} onClick={() => setSheet('key')}>{tr('model-providers.changeKey')}</button>}</Card>;
      case 'provider_signin_ended': return <Card alert icon="person" title={phone ? tr('model-providers.signInOnComputer') : tr('model-providers.signInToAgain', { name })} text={phone ? tr('model-providers.messageWaits') : kept}>{other}{!phone && <button type="button" disabled={!c?.info} onClick={() => setSheet('key')}>{tr('model-providers.signInMenu')}</button>}</Card>;
      case 'provider_no_credit': return <Card alert icon="coin" title={tr('model-providers.noCredit', { name })} text={tr('model-providers.addCredit')}>{c?.info?.website && <button type="button" onClick={() => openWeb(c.info!.website)}><UiIcon name="open" size={12}/>{tr('model-providers.openWebsite')}</button>}{again}</Card>;
      case 'provider_changed': return <Card alert icon="shield" title={tr('model-providers.paused', { name })} text={phone ? tr('model-providers.readOnComputer') : tr('model-providers.rulesChanged')}>{other}{!phone && <button type="button" disabled={!c?.before} onClick={() => setSheet('rules')}>{tr('model-providers.read')}</button>}</Card>;
      case 'provider_gone': return <Card alert icon="alert" title={tr('model-providers.gone', { name })} text={tr('model-providers.goneText')}><button type="button" onClick={onOther}>{tr('model-providers.pickAModel')}</button></Card>;
      case 'provider_off': return <Card alert icon="power" title={tr('model-providers.isOff', { name })} text={kept}><button type="button" onClick={onOther}>{tr('model-providers.pickAModel')}</button></Card>;
      case 'provider_cut': return <Card alert icon="alert" title={tr('model-providers.stoppedEarly')} text={tr('model-providers.partKept')}>{again}</Card>;
      case 'provider_no_images': return <Card alert icon="image" title={tr('model-providers.noImages')} text={kept}>{other}</Card>;
      case 'provider_busy': return <Card alert icon="clock" title={tr('model-providers.stillBusy', { name })} text={kept}>{other}{again}</Card>;
      case 'provider_timeout': return <Card alert icon="alert" title={tr('model-providers.didNotAnswer', { name })} text={tr('model-providers.waitedAMinute')}>{other}{again}</Card>;
      case 'provider_rejected': case 'provider_bad_answer': return <Card alert icon="alert" title={tr('model-providers.couldNotAnswer', { name })} text={kept}>{other}{again}</Card>;
      default: return <Card alert icon="alert" title={tr('model-providers.didNotAnswer', { name })} text={kept}>{other}{again}</Card>;
    }
  };
  return <>{body()}
    {sheet === 'unlock' && <UnlockSheet client={client} name={name} onClose={() => setSheet(null)} onDone={() => { companiesChanged(); after(); }}/>}
    {sheet === 'key' && c && <ConnectSheet client={client} company={c} change onClose={() => setSheet(null)} onDone={after}/>}
    {sheet === 'rules' && c && <RulesSheet client={client} company={c} onClose={() => setSheet(null)} onDone={agreed => { if (agreed) after(); else setSheet(null); }}/>}
  </>;
}
