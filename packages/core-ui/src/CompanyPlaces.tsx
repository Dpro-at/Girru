/** Model providers in the Store (MP1) and in Settings › Models and replies (MP4). */
import { useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { companiesChanged, ConnectSheet, Facts, forwardWords, keptWords, openWeb, payWords, putCompany, regionWords, RulesSheet, trainWords, UnlockSheet, useCompanies, useVaultGate, WebLink, type Company } from './companies';
import { CompanyMark } from './company-marks';
import { ContextMenu, IconButton, Notice, useMenu, type MenuItem } from './desktop-ui';
import { tr } from './i18n';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import { req } from './VaultSection';

const goToStore = (id?: string) => window.dispatchEvent(new CustomEvent('girru:open-place', { detail: { place: id ? `providers:${id}` : 'providers' } }));

type Tone = 'ready' | 'warn' | 'off';
/** What a company needs now: its state word, one line, and the one button that solves it. */
export function companyNeeds(c: Company): { tone: Tone; word: string; line: string; fix?: 'key' | 'rules' | 'unlock' | 'credit' } {
  const needs = tr('model-providers.needsYou'), signIn = c.way === 'signin';
  if (c.state === 'off') return { tone: 'off', word: tr('model-providers.off'), line: signIn ? tr('model-providers.offLineSignIn') : tr('model-providers.offLine') };
  if (c.state === 'gone') return { tone: 'warn', word: needs, line: tr('model-providers.goneShort') };
  if (c.state === 'changed') return { tone: 'warn', word: needs, line: tr('model-providers.rulesChangedShort'), fix: 'rules' };
  if (signIn && (c.state === 'needs_key' || c.problem === 'provider_signin_ended')) return { tone: 'warn', word: needs, line: tr('model-providers.signInEnded'), fix: 'key' };
  if (c.state === 'needs_key') return { tone: 'warn', word: needs, line: tr('model-providers.keyMissing'), fix: 'key' };
  if (c.problem === 'provider_key_refused') return { tone: 'warn', word: needs, line: tr('model-providers.keyNotAccepted'), fix: 'key' };
  if (c.state === 'locked') return { tone: 'warn', word: needs, line: tr('model-providers.vaultLockedShort'), fix: 'unlock' };
  if (c.problem === 'provider_no_credit') return { tone: 'warn', word: needs, line: tr('model-providers.noCreditShort'), fix: 'credit' };
  return { tone: 'ready', word: tr('model-providers.ready'), line: signIn ? tr('model-providers.signedIn') : tr('model-providers.yourKey') };
}
const State = ({ c }: { c: Company }) => { const n = companyNeeds(c); return <span className="st-state" data-state={n.tone}><i aria-hidden="true"/>{n.word}</span>; };

/** The sheets, the row menu, Remove with Undo: the same in the Store and in Settings. */
function useCompanyActions(client: SessionClient) {
  const [open, setOpen] = useState<{ kind: 'get' | 'key' | 'rules' | 'unlock'; company: Company; way?: 'key' | 'signin' } | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string; undo: boolean } | null>(null), [name, setName] = useState('');
  const undo = useRef<(() => void) | null>(null), gate = useVaultGate(client, name), menu = useMenu();
  const say = (text: string, back?: () => void) => { undo.current = back ?? null; setToast({ id: Date.now(), text, undo: !!back }); };
  const act = async (c: Company, call: () => ReturnType<typeof req>) => {
    setName(c.name); const r = await gate.run(call);
    if (!r) return false;
    companiesChanged(); if (r.status !== 200) say(tr('model-providers.didNotWork'));
    return r.status === 200;
  };
  const remove = async (c: Company) => {
    if (await act(c, () => req(client, 'DELETE', `/api/providers/${c.id}`))) say(tr('model-providers.removed', { name: c.name }), () => void act(c, () => putCompany(client, c.id, { action: 'undo_remove' })));
  };
  const turn = (c: Company, on: boolean) => void act(c, () => putCompany(client, c.id, { action: on ? 'on' : 'off' }));
  const fix = (c: Company) => { const f = companyNeeds(c).fix; if (f === 'credit') openWeb(c.info?.website ?? ''); else if (f) setOpen({ kind: f, company: c }); };
  // The way in use first, then the other one when the company offers it.
  const connect = (c: Company): MenuItem[] => {
    const item = (way: 'key' | 'signin', label: string): MenuItem => ({ label, icon: way === 'key' ? 'key' : 'person', disabled: c.state === 'changed', run: () => setOpen({ kind: 'key', company: c, way }) });
    const signIn = !!c.info?.signIn, key = !!c.info?.keyPageUrl;
    return c.way === 'signin' ? [...(signIn ? [item('signin', tr('model-providers.signInAgain'))] : []), ...(key ? [item('key', tr('model-providers.keyInsteadMenu'))] : [])]
      : [...(key ? [item('key', tr('model-providers.changeKey'))] : []), ...(signIn ? [item('signin', tr('model-providers.signInMenu'))] : [])];
  };
  const items = (c: Company, inStore: boolean): MenuItem[] => [
    ...(c.info ? [...connect(c),
      { label: tr('model-providers.prices'), icon: 'open' as const, run: () => openWeb(c.info!.pricing.url) }, { label: tr('model-providers.privacy'), icon: 'shield' as const, run: () => openWeb(c.info!.privacy.policyUrl) },
      ...(inStore ? [] : [{ label: tr('model-providers.showInStore'), icon: 'store' as const, run: () => goToStore(c.id) }]), 'sep' as const,
      { label: c.state === 'off' ? tr('model-providers.turnOn') : tr('model-providers.turnOff'), icon: 'power' as const, run: () => turn(c, c.state === 'off') }] : []),
    { label: tr('model-providers.remove'), icon: 'trash', run: () => void remove(c) }];
  const layer = <>
    {gate.sheet}
    {open?.kind === 'unlock' && <UnlockSheet client={client} name={open.company.name} onClose={() => setOpen(null)} onDone={() => { setOpen(null); companiesChanged(); }}/>}
    {(open?.kind === 'get' || open?.kind === 'key') && <ConnectSheet client={client} company={open.company} change={open.kind === 'key'} way={open.way} onClose={() => setOpen(null)} onDone={() => { setOpen(null); say(tr('model-providers.isReady', { name: open.company.name })); }}/>}
    {open?.kind === 'rules' && <RulesSheet client={client} company={open.company} onClose={() => setOpen(null)} onDone={() => setOpen(null)}/>}
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
    <Notice toast={toast} onUndo={() => { setToast(null); undo.current?.(); }} onDone={id => setToast(t => t?.id === id ? null : t)}/>
  </>;
  return { layer, fix, menu: (e: MouseEvent, c: Company, inStore: boolean) => { e.preventDefault(); menu.at(e, items(c, inStore)); }, get: (company: Company) => setOpen({ kind: 'get', company }) };
}
const fixWord = (c: Company) => { const f = companyNeeds(c).fix; return f === 'key' ? (c.way === 'signin' && c.info?.signIn ? tr('model-providers.signInMenu') : tr('model-providers.changeKey')) : f === 'rules' ? tr('model-providers.read') : f === 'unlock' ? tr('model-providers.unlock') : f === 'credit' ? tr('model-providers.openWebsite') : ''; };

/** One row of the Store's list (also used for the Store's search). */
export function CompanyRow({ company: c, selected, onOpen, onMenu }: { company: Company; selected?: boolean; onOpen: () => void; onMenu?: (e: MouseEvent) => void }) {
  return <div className="st-row" data-selected={selected || undefined} onContextMenu={c.state === 'available' ? undefined : onMenu}>
    <button type="button" className="st-row-main" aria-pressed={selected} onClick={onOpen}><CompanyMark id={c.id} size={36}/><span><strong>{c.name}</strong><small>{c.info?.summary ?? tr('model-providers.goneShort')}</small></span></button>
    {c.state !== 'available' && <State c={c}/>}
  </div>;
}

/** MP1: one row per company; the picked one shows what the company says, and Get. */
export function ModelProvidersPlace({ client, active, open, fresh }: { client: SessionClient; active: boolean; open?: { id?: string; n: number }; /** Counts the owner's "check again". */ fresh: number }) {
  const { data, failed, load } = useCompanies(client, active), acts = useCompanyActions(client), [picked, setPicked] = useState<string | null>(null);
  useEffect(() => { if (open?.id) setPicked(open.id); }, [open?.n]);
  useEffect(() => { if (fresh) void load(true); }, [fresh]);
  if (!data) return failed ? <div className="dk-empty st-empty"><p>{tr('model-providers.couldNotRead')}</p><button type="button" onClick={() => void load()}>{tr('model-providers.tryAgain')}</button></div> : <p className="st-empty" role="status">{tr('model-providers.reading')}</p>;
  if (!data.companies.length) return <p className="st-empty">{tr('model-providers.noneYet')}</p>;
  const c = data.companies.find(x => x.id === picked) ?? data.companies[0], info = c.info, n = companyNeeds(c);
  return <><div className="st-split mp-split" data-open={picked !== null || undefined}>
    <section className="st-list" aria-label={tr('model-providers.title')}>{data.companies.map(x => <CompanyRow key={x.id} company={x} selected={x.id === c.id} onOpen={() => setPicked(x.id)} onMenu={e => acts.menu(e, x, true)}/>)}</section>
    <aside className="st-inspector mp-inspector" aria-label={c.name}>
      <div className="mp-head"><CompanyMark id={c.id} size={52}/><div><h3>{c.name}</h3>{info && <p className="st-maker">{info.maker}</p>}</div><span className="mp-close"><IconButton icon="close" label={tr('model-providers.close')} onClick={() => setPicked(null)}/></span></div>
      {c.state === 'available' ? <button type="button" className="primary" onClick={() => acts.get(c)}>{tr('model-providers.get')}</button>
        : <div className="mp-state-line"><State c={c}/>{n.fix && <button type="button" onClick={() => acts.fix(c)}>{fixWord(c)}</button>}<IconButton icon="more" label={tr('model-providers.moreFor', { name: c.name })} onClick={e => acts.menu(e, c, true)}/></div>}
      {c.state !== 'available' && n.tone !== 'ready' && <p className="st-inspector-text">{n.line}</p>}
      {info && <><p className="st-inspector-text">{info.summary}</p><h4 className="mp-says">{tr('model-providers.companySays')}</h4>
        <Facts rows={[[tr('model-providers.youPay'), payWords(info.pricing.model, info.maker)], [tr('model-providers.keptFor'), keptWords(info.privacy.retentionDays)], [tr('model-providers.training'), trainWords(info.privacy.trains)], [tr('model-providers.passedOn'), forwardWords(info.privacy.forwards)], [tr('model-providers.storedIn'), regionWords(info.privacy.regions)]]}/>
        <WebLink href={info.pricing.url}>{tr('model-providers.prices')}</WebLink></>}
    </aside></div>{acts.layer}</>;
}

/** MP4: the companies the owner added, beside the coding apps and the local models. */
export function ModelProvidersSection({ client }: { client: SessionClient }) {
  const { data } = useCompanies(client, true), acts = useCompanyActions(client), mine = data?.companies.filter(c => c.state !== 'available') ?? [];
  const add = <button type="button" onClick={() => goToStore()}><UiIcon name="plus" size={13}/>{tr('model-providers.addFromStore')}</button>;
  return <section className="reply-section" aria-label={tr('model-providers.title')}><div className="reply-section-head"><div><h3>{tr('model-providers.title')}</h3><p>{tr('model-providers.ownKeyPaid')}</p></div>{mine.length > 0 && add}</div>
    <div className="reply-engine-list">
      {mine.map(c => { const n = companyNeeds(c); return <div className="reply-engine" key={c.id} onContextMenu={e => acts.menu(e, c, false)}><CompanyMark id={c.id} size={28}/><div className="reply-engine-copy"><strong>{c.name}</strong><small>{n.line}</small></div><State c={c}/>{n.fix && <button type="button" onClick={() => acts.fix(c)}>{fixWord(c)}</button>}<IconButton icon="more" label={tr('model-providers.moreFor', { name: c.name })} onClick={e => acts.menu(e, c, false)}/></div>; })}
      {data && !mine.length && <div className="mp-none"><p>{tr('model-providers.noneAdded')}</p>{add}</div>}
    </div>{acts.layer}
  </section>;
}
