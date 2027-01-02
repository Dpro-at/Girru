// SCREEN-SWITCH-01: Settings › Permissions › Agents can use apps on this Mac. Off as delivered; the owner chooses the
// apps, macOS has to allow it once, and every task is asked about in the chat.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import type { UiIconName } from './ui-icons';
import { ContextMenu, useMenu } from './desktop-ui';
import { tr } from './i18n';

type MacApp = { id: string; name: string; icon?: string };
type Ends = 'close' | 'hour' | 'manual';
type State = { support: 'ok' | 'platform' | 'helper' | 'isolated'; on: boolean; ends: Ends; apps: MacApp[]; access: boolean | null };
const ENDS: { id: Ends; icon: UiIconName; words: () => string }[] = [
  { id: 'close', icon: 'power', words: () => tr('screen-control.whenGirruCloses') },
  { id: 'hour', icon: 'clock', words: () => tr('screen-control.afterOneHour') },
  { id: 'manual', icon: 'pointer', words: () => tr('screen-control.onlyWhenITurnItOff') },
];
const PATH = '/api/me/screen-control';

function AppIcon({ app }: { app: MacApp }) {
  return app.icon && /^[A-Za-z0-9+/=]+$/.test(app.icon) ? <img className="screen-app-icon" src={`data:image/png;base64,${app.icon}`} alt="" width={22} height={22}/> : <span className="screen-app-icon"><UiIcon name="window" size={18}/></span>;
}

/** One window in front of the page; Esc and Cancel close it. */
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = ref.current, from = document.activeElement; if (el && !el.open) el.showModal?.(); return () => { el?.close?.(); if (from instanceof HTMLElement && from.isConnected) from.focus(); }; }, []);
  return <dialog ref={ref} className="verification-sheet screen-sheet" aria-labelledby="screen-sheet-title" onCancel={e => { e.preventDefault(); onClose(); }}><h3 id="screen-sheet-title">{title}</h3>{children}</dialog>;
}

export function ScreenControlSwitch({ client }: { client: SessionClient }) {
  const [s, setS] = useState<State | 'member' | 'failed' | null>(null);
  const [sheet, setSheet] = useState<'apps' | 'access' | null>(null);
  const [offered, setOffered] = useState<MacApp[] | 'failed' | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const menu = useMenu(), here = useRef(true);
  const ask = (method: 'GET' | 'PUT' | 'POST', path: string, body?: unknown) => client.request({ method, path, ...(body === undefined ? {} : { body }) } as never);
  const load = () => ask('GET', PATH).then(r => { if (here.current) setS(r.status === 200 ? r.body as State : r.status === 403 ? 'member' : 'failed'); }).catch(() => { if (here.current) setS('failed'); });
  useEffect(() => { here.current = true; void load(); return () => { here.current = false; }; }, [client]);
  // The person allows it in System Settings; this goes on by itself.
  const waits = typeof s === 'object' && s !== null && s.on && s.access === false;
  useEffect(() => { if (!waits) { setSheet(v => v === 'access' ? null : v); return; } const t = setInterval(() => void load(), 2500); return () => clearInterval(t); }, [waits]);

  const row = (small: ReactNode, end: ReactNode, name = tr('screen-control.title'), warn = false) => <div className="phone-row" role="listitem"><span className="screen-row-icon"><UiIcon name="pointer" size={16}/></span>
    <span className="phone-row-text"><b>{name}</b><small data-warn={warn || undefined}>{small}</small></span>{end}</div>;
  const list = (body: ReactNode) => <div className="phone-list screen-control" role="list">{body}</div>;
  if (s === null) return null;
  if (s === 'member') return list(row(tr('screen-control.onlyTheOwner'), <span className="preference-status">{tr('screen-control.off')}</span>));
  if (s === 'failed') return list(row(tr('screen-control.couldNotBeRead'), <button type="button" onClick={() => void load()}><UiIcon name="refresh" size={14}/>{tr('screen-control.tryAgain')}</button>));
  if (s.support !== 'ok') return list(row(s.support === 'platform' ? tr('screen-control.macOnly') : tr('screen-control.notInThisGirru'), <label className="switch"><input type="checkbox" checked={false} disabled readOnly aria-label={tr('screen-control.titleComputer')}/><span aria-hidden="true"/></label>, s.support === 'platform' ? tr('screen-control.titleComputer') : tr('screen-control.title')));

  const save = (next: { on: boolean; ends: Ends; apps: string[] }) => {
    setBusy(true); setNotice('');
    return ask('PUT', PATH, next).then(r => {
      if (!here.current) return;
      if (r.status !== 200) { setNotice(tr('screen-control.notSaved')); return; }
      const now = r.body as State; setS(now); setSheet(now.on && now.access === false && next.on && !s.on ? 'access' : null);
    }).catch(() => { if (here.current) setNotice(tr('screen-control.notSaved')); }).finally(() => { if (here.current) setBusy(false); });
  };
  const choose = () => {
    setSheet('apps'); setNotice(''); setFind(''); setChosen(s.on ? s.apps.map(a => a.id) : []); setOffered(null);
    void ask('GET', `${PATH}/apps`).then(r => { if (here.current) setOffered(r.status === 200 ? (r.body as { apps: MacApp[] }).apps : 'failed'); }).catch(() => { if (here.current) setOffered('failed'); });
  };
  const ids = s.apps.map(a => a.id), ends = ENDS.find(e => e.id === s.ends) ?? ENDS[0];
  const openSettings = (main = false) => <button type="button" className={main ? 'primary' : undefined} onClick={() => void ask('POST', `${PATH}/access`, {}).catch(() => undefined)}><UiIcon name="open" size={14}/>{tr('screen-control.openSystemSettings')}</button>;
  const words = !s.on ? tr('screen-control.offWords') : s.access === false ? tr('screen-control.macDoesNotAllow') : !s.apps.length ? tr('screen-control.noApp') : tr('screen-control.onWords');
  const shown = Array.isArray(offered) ? offered.filter(a => a.name.toLowerCase().includes(find.trim().toLowerCase())) : [];
  return <>{list(<>
    {row(words, <>{s.on && s.access === false && openSettings()}<label className="switch"><input type="checkbox" checked={s.on} disabled={busy} onChange={e => { if (e.target.checked) choose(); else void save({ on: false, ends: s.ends, apps: ids }); }} aria-label={tr('screen-control.title')}/><span aria-hidden="true"/></label></>, tr('screen-control.title'), s.on && s.access === false)}
    {s.on && <div className="screen-control-apps" role="listitem">
      {s.apps.map(a => <div key={a.id} className="screen-app"><AppIcon app={a}/><span dir="auto">{a.name}</span><button type="button" className="icon-button" disabled={busy} title={tr('screen-control.remove', { app: a.name })} aria-label={tr('screen-control.remove', { app: a.name })} onClick={() => void save({ on: true, ends: s.ends, apps: ids.filter(i => i !== a.id) })}><UiIcon name="close" size={13}/></button></div>)}
      <div className="screen-app"><button type="button" className="link-button" disabled={busy} onClick={choose}><UiIcon name="plus" size={13}/>{tr('screen-control.addAnApp')}</button></div>
      <div className="screen-app"><UiIcon name="clock" size={16}/><span>{tr('screen-control.turnsOff')}</span><button type="button" disabled={busy} aria-haspopup="menu" onClick={e => menu.at(e, ENDS.map(x => ({ label: x.words(), icon: x.icon, checked: x.id === s.ends, run: () => { if (x.id !== s.ends) void save({ on: true, ends: x.id, apps: ids }); } })))}>{ends.words()}<UiIcon name="chevron-down" size={12}/></button></div>
    </div>}
    {notice && !sheet && <small role="status">{notice}</small>}
  </>)}
  <ContextMenu menu={menu.menu} onClose={menu.close}/>
  {sheet === 'apps' && <Sheet title={tr('screen-control.whichApps')} onClose={() => setSheet(null)}>
    <p>{tr('screen-control.whichAppsWords')}</p>
    {offered === null ? <p role="status">{tr('screen-control.readingApps')}</p> : offered === 'failed' ? <p role="alert">{tr('screen-control.appsNotRead')}</p> : <>
      <label className="screen-find"><UiIcon name="search" size={14}/><input type="search" value={find} onChange={e => setFind(e.target.value)} placeholder={tr('screen-control.search')} aria-label={tr('screen-control.search')}/></label>
      <div className="screen-pick" role="group" aria-label={tr('screen-control.whichApps')}>{shown.map(a => <label key={a.id}><input type="checkbox" checked={chosen.includes(a.id)} onChange={e => setChosen(c => e.target.checked ? [...c, a.id] : c.filter(i => i !== a.id))}/><AppIcon app={a}/><span dir="auto">{a.name}</span></label>)}{!shown.length && <p>{tr('screen-control.nothingFound')}</p>}</div></>}
    <p className="screen-never"><UiIcon name="lock" size={14}/><span>{tr('screen-control.neverOffered')}</span></p>
    {notice && <p role="alert">{notice}</p>}
    <div className="screen-sheet-end"><button type="button" onClick={() => setSheet(null)}>{tr('screen-control.cancel')}</button>
      <button type="button" className="primary" disabled={busy || !chosen.length || chosen.length > 30 || !Array.isArray(offered)} onClick={() => void save({ on: true, ends: s.ends, apps: chosen })}>{s.on ? tr('screen-control.save') : chosen.length ? tr('screen-control.turnOnFor', { count: chosen.length }) : tr('screen-control.turnOn')}</button></div>
  </Sheet>}
  {sheet === 'access' && <Sheet title={tr('screen-control.macMustAllow')} onClose={() => setSheet(null)}>
    <p>{tr('screen-control.macMustAllowWords')}</p>
    <div className="phone-list"><div className="phone-row"><span className="screen-row-icon"><UiIcon name="pointer" size={16}/></span><span className="phone-row-text"><b>Girru</b><small>{tr('screen-control.accessPath')}</small></span></div></div>
    <p className="fine-print">{tr('screen-control.goesOn')}</p>
    <div className="screen-sheet-end"><button type="button" onClick={() => setSheet(null)}>{tr('screen-control.later')}</button>{openSettings(true)}</div>
  </Sheet>}</>;
}
