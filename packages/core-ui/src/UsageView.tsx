/** Settings > Models and replies > Usage: what the chat replies used, by app and by project. Read only. */
import { useEffect, useState } from 'react';
import { counted, type Usage } from './ChatDetails';
import { companyParts, companyName } from './company-marks';
import { CODING_APPS, ProviderMark } from './providers';
import { codingAppOf, providerOfModel } from './provider-list.js';
import { modelDisplayName } from './model-names';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import { tr } from './i18n';

export const USAGE_DAYS = [1, 7, 30, 90] as const;
type Days = (typeof USAGE_DAYS)[number];
/** `others`: this row adds up that many smaller ones. */
type Sums = Omit<Usage, 'model'> & { others?: number };
export type UsageSummary = { days: number; models: (Usage & { others?: number })[]; projects: (Sums & { id: string | null; name: string | null })[] };
/** One app (or company, or local program) with the models that answered. */
export type AppUsage = Sums & { id: string; models: string[] };

const tokensOf = (u: Sums) => u.tokensIn + u.tokensOut;
export const shortTokens = (n: number) => n >= 999_950 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(n >= 99_950 ? 0 : 1)}k` : String(n);

/** The models of one app, company or local program in one row, the largest first. A part that was estimated makes the whole row an estimate. */
export function usageByApp(models: UsageSummary['models']): AppUsage[] {
  const out = new Map<string, AppUsage>();
  for (const u of models) {
    if (u.others) { out.set('', { id: '', models: [], tokensIn: u.tokensIn, tokensOut: u.tokensOut, tokensCached: u.tokensCached ?? null, replies: u.replies, exactReplies: u.exactReplies, others: u.others }); continue; }
    const company = companyParts(u.model), app = codingAppOf(u.model);
    const id = company ? `provider:${company.company}` : app?.id ?? providerOfModel(u.model)?.id ?? u.model;
    const row = out.get(id) ?? { id, models: [], tokensIn: 0, tokensOut: 0, tokensCached: null, replies: 0, exactReplies: 0 };
    // A coding app says its model only when one was picked in the chat.
    const name = app ? u.model.split('/')[1] : company ? company.model.split('/').pop()! : modelDisplayName(u.model) || u.model;
    if (name && !row.models.includes(name)) row.models.push(name);
    row.tokensIn += u.tokensIn; row.tokensOut += u.tokensOut; row.replies += u.replies; row.exactReplies = (row.exactReplies ?? 0) + (u.exactReplies ?? 0);
    if (typeof u.tokensCached === 'number') row.tokensCached = (row.tokensCached ?? 0) + u.tokensCached;
    out.set(id, row);
  }
  return [...out.values()].sort((a, b) => tokensOf(b) - tokensOf(a));
}
const appName = (id: string) => id.startsWith('provider:') ? companyName(id.slice(9)) : CODING_APPS.find(a => a.id === id)?.name ?? providerOfModel(id)?.name ?? id;
const LOCAL: Record<string, string> = { ollama: 'Ollama', lmstudio: 'LM Studio', claude: 'Claude' };
const way = (id: string) => id.startsWith('subscription:') ? tr('usage.subscription') : id.startsWith('provider:') || id === 'claude' ? tr('usage.yourKeyPaidByUse') : tr('usage.freeOnThisComputer');

function Bar({ row, most }: { row: Sums; most: number }) {
  const exact = counted({ model: '', ...row });
  return <>
    <span className="usage-bar" aria-hidden="true"><i data-estimated={!exact || undefined} style={{ inlineSize: `${most ? Math.max(1, tokensOf(row) / most * 100) : 0}%` }}/></span>
    <strong className="usage-amount"><bdi dir="ltr">{exact ? '' : '~'}{shortTokens(tokensOf(row))}</bdi></strong>
    <small className="usage-kind">{tr(exact ? 'usage.counted' : 'usage.estimated')}</small>
  </>;
}

export function UsageView({ client, days, refresh = 0 }: { client: SessionClient; days: Days; refresh?: number }) {
  const [read, setRead] = useState<{ client: SessionClient; days: number; data: UsageSummary | null } | null>(null);
  // Only what was read for this person and period is drawn; an earlier answer never stays on screen.
  const now = read?.client === client && read.days === days ? read : null, data = now?.data, failed = !!now && !now.data;
  useEffect(() => {
    let stopped = false; setRead(null);
    const done = (d: UsageSummary | null) => { if (!stopped) setRead({ client, days, data: d }); };
    void client.request({ method: 'GET', path: `/api/chat/usage/${days}` } as never).then(r => {
      done(r.status === 200 ? r.body as unknown as UsageSummary : null);
    }).catch(() => done(null));
    return () => { stopped = true; };
  }, [client, days, refresh]);
  if (failed) return <p className="reply-notice" role="alert">{tr('usage.usageNotRead')}</p>;
  if (!data) return <p className="reply-notice" role="status">{tr('reply.checking')}</p>;
  const apps = usageByApp(data.models);
  if (!apps.length) return <div className="reply-empty"><UiIcon name="history" size={18}/><span>{tr('usage.noUsageYet')}</span></div>;
  const mostApp = tokensOf(apps[0]), mostProject = Math.max(0, ...data.projects.map(tokensOf));
  const cached = apps.reduce((n, a) => n + (a.tokensCached ?? 0), 0);
  return <div className="usage-view">
    <section aria-label={tr('usage.byAppAndModel')}>
      <h3>{tr('usage.byAppAndModel')} <small>{tr('usage.tokensBarsCompare')}</small></h3>
      <ul>{apps.map(a => <li className="usage-row" key={a.id}>
        <span className="usage-mark">{a.others ? <UiIcon name="more" size={18}/> : <ProviderMark id={a.id} size={20}/>}</span>
        <span className="usage-name"><strong>{a.others ? tr('usage.otherModels', { count: a.others }) : LOCAL[a.id] ?? appName(a.id)}</strong>{!a.others && <small>{a.models.length > 0 && <bdi>{a.models.slice(0, 3).join(', ')}{a.models.length > 3 ? '…' : ''}</bdi>}{a.models.length > 0 ? ' · ' : a.id.startsWith('subscription:') ? `${tr('usage.modelUnknown')} · ` : ''}{way(a.id)}</small>}</span>
        <Bar row={a} most={mostApp}/>
      </li>)}</ul>
    </section>
    <section aria-label={tr('usage.byProject')}>
      <h3>{tr('usage.byProject')}</h3>
      <ul>{data.projects.map(p => { const name = p.others ? tr('usage.otherProjects', { count: p.others }) : p.id === null ? tr('usage.noProject') : p.name ?? tr('usage.deletedProject'); return <li className="usage-row" key={p.id ?? '-'}>
        <span className="usage-mark"><UiIcon name={p.others ? 'more' : p.id === null ? 'message' : 'folder'} size={18}/></span>
        <span className="usage-name"><strong><bdi>{name}</bdi></strong></span>
        <Bar row={p} most={mostProject}/>
      </li>; })}</ul>
    </section>
    <p className="usage-note"><UiIcon name="info" size={14}/><span>{tr('usage.usageNote')}{cached > 0 && <> {tr('usage.cacheApart', { tokens: shortTokens(cached) })}</>}</span></p>
  </div>;
}
