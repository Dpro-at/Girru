// MEM-UNIFY-01 (board M42): Settings › Memory › Sources › Coding apps.
// One quiet row per app: logo, name, what Girru reads and writes, the last
// write and a switch. Click = the details; right-click = Switch off · Open its
// folder · Write everything again. "Add app" opens a sheet with the apps found
// on this computer and "Another app" by hand.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { CodingAppsController } from './coding-apps';
import type { CodingApp } from './memory-bridge-contract.js';
import { AppLogo } from './BoardTaskFile';
import { ContextMenu, Sheet, useMenu } from './desktop-ui';
import type { MenuItem } from './desktop-ui';
import { canRevealFolder, revealFolder } from './chat-actions';
import { ago } from './memory-store';
import { UiIcon } from './ui-icons';
import { tr } from './i18n';

const wrote = (a: CodingApp) => !a.lastWrite ? tr('coding-apps.notWrittenYet') : ago(a.lastWrite) === 'now' ? tr('coding-apps.wroteJustNow') : tr('coding-apps.wroteAgo', { ago: ago(a.lastWrite) });

export function CodingAppsView({ c, details }: { c: CodingAppsController; details?: ReactNode }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const menu = useMenu();
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  if (s.phase === 'error') return <p className="empty-note">{s.notice} <button type="button" className="link-button" onClick={() => void c.load()}>{tr('coding-apps.tryAgain')}</button></p>;
  if (s.phase !== 'ready') return <p className="empty-note" role="status">{tr('coding-apps.loading')}</p>;
  const items = (a: CodingApp): MenuItem[] => [
    { label: a.on ? tr('coding-apps.switchOff') : tr('coding-apps.switchOn'), icon: 'power', run: () => void c.setOn(a.id, !a.on) },
    ...(a.folder && canRevealFolder() ? [{ label: tr('coding-apps.openItsFolder'), icon: 'folder' as const, run: () => revealFolder(a.folder!) }] : []),
    { label: tr('coding-apps.writeEverythingAgain'), icon: 'refresh', run: () => void c.writeAgain(), disabled: !a.on },
    ...(!a.builtIn ? ['sep' as const, { label: tr('coding-apps.removeFromList'), icon: 'trash' as const, danger: true, run: () => { setSelected(null); void c.remove(a.id); } }] : []),
  ];
  const sel = s.apps.find(a => a.id === selected) ?? null;
  return <div className="coding-apps">
    <div className="coding-apps-head">
      <p className="fine-print">{tr('coding-apps.intro')}</p>
      <button type="button" onClick={() => setAdding(true)}><UiIcon name="plus" size={14}/>{tr('coding-apps.addApp')}</button>
    </div>
    {s.notice && <p className="card-notice" role="alert">{s.notice}</p>}
    {s.result && <p className="memory-status" role="status">{s.result}</p>}
    <ul className="coding-apps-list" aria-label={tr('coding-apps.title')}>{s.apps.map(a =>
      <li key={a.id} className="coding-app-row" data-selected={a.id === selected || undefined} data-off={!a.on || undefined}
        onClick={() => setSelected(a.id === selected ? null : a.id)} onContextMenu={e => menu.at(e, items(a))}
        onKeyDown={e => { if (e.key === 'Enter') setSelected(a.id); if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) menu.at(e, items(a)); }} tabIndex={0} aria-selected={a.id === selected}>
        <AppLogo name={a.name} size={18}/>
        <span className="coding-app-text"><strong>{a.name}</strong><span className="fine-print">{tr('coding-apps.reads', { things: a.reads })} · {tr('coding-apps.writes', { things: a.writes })}</span></span>
        <span className="fine-print coding-app-when">{a.on ? wrote(a) : tr('coding-apps.off')}</span>
        <label className="check" onClick={e => e.stopPropagation()}><input type="checkbox" role="switch" checked={a.on} disabled={s.busy} aria-label={tr('coding-apps.mayWrite', { name: a.name })} onChange={e => void c.setOn(a.id, e.target.checked)}/>{tr('coding-apps.on')}</label>
      </li>)}</ul>
    <p className="fine-print">{tr('coding-apps.rowHint')}</p>
    {sel && <dl className="coding-app-details" aria-label={sel.name}>
      <div><dt>{tr('coding-apps.whereItReads')}</dt><dd>{sel.reads}</dd></div>
      <div><dt>{tr('coding-apps.whereItWrites')}</dt><dd>{sel.writes}</dd></div>
      {sel.folder && <div><dt>{tr('coding-apps.itsFolder')}</dt><dd><span dir="ltr">{sel.folder}</span>{canRevealFolder() && <button type="button" className="link-button" onClick={() => revealFolder(sel.folder!)}>{tr('coding-apps.openItsFolder')}</button>}</dd></div>}
      <div><dt>{tr('coding-apps.lastWrite')}</dt><dd>{wrote(sel)}</dd></div>
    </dl>}
    {details && <details className="coding-apps-more"><summary>{tr('coding-apps.connectionAndFolders')}</summary>{details}</details>}
    <ContextMenu menu={menu.menu} onClose={menu.close}/>
    {adding && <AddAppSheet c={c} onClose={() => setAdding(false)}/>}
  </div>;
}

function AddAppSheet({ c, onClose }: { c: CodingAppsController; onClose: () => void }) {
  const s = useSyncExternalStore(c.subscribe, c.getSnapshot, c.getSnapshot);
  const [byHand, setByHand] = useState(false);
  const [v, setV] = useState({ name: '', file: '', folder: '' });
  useEffect(() => { void c.load(); }, [c]);
  const done = (ok: boolean) => { if (ok) onClose(); };
  return <Sheet title={tr('coding-apps.addTitle')} onClose={onClose} actions={byHand
    ? <><button type="button" onClick={() => setByHand(false)}>{tr('coding-apps.cancel')}</button><button type="button" className="primary" disabled={s.busy || !v.name.trim() || !v.file.trim()} onClick={() => void c.addByHand(v).then(done)}>{tr('coding-apps.add')}</button></>
    : <button type="button" onClick={onClose}>{tr('coding-apps.cancel')}</button>}>
    <p className="fine-print">{tr('coding-apps.addIntro')}</p>
    {s.notice && <p className="card-notice" role="alert">{s.notice}</p>}
    {!byHand ? <ul className="coding-apps-list">
      {s.available.map(a => <li key={a.id} className="coding-app-row">
        <AppLogo name={a.name} size={18}/>
        <span className="coding-app-text"><strong>{a.name}</strong><span className="fine-print">{tr('coding-apps.found')} · <span dir="ltr">{a.folder}</span> · {tr('coding-apps.itsMemoryFile', { file: a.file })}</span></span>
        <button type="button" className="primary" disabled={s.busy} onClick={() => void c.addKnown(a.id).then(done)}>{tr('coding-apps.add')}</button>
      </li>)}
      {s.available.length === 0 && <li className="fine-print">{tr('coding-apps.nothingFound')}</li>}
      <li className="coding-app-row">
        <UiIcon name="plus" size={18}/>
        <span className="coding-app-text"><strong>{tr('coding-apps.anotherApp')}</strong><span className="fine-print">{tr('coding-apps.anotherAppHint')}</span></span>
        <button type="button" onClick={() => setByHand(true)}>{tr('coding-apps.setUp')}</button>
      </li>
    </ul> : <div className="coding-app-form">
      <label>{tr('coding-apps.name')}<input value={v.name} maxLength={40} onChange={e => setV({ ...v, name: e.target.value })} autoFocus/></label>
      <label>{tr('coding-apps.memoryFile')}<input value={v.file} maxLength={64} placeholder="QWEN.md" dir="ltr" onChange={e => setV({ ...v, file: e.target.value })}/><span className="fine-print">{tr('coding-apps.memoryFileHint')}</span></label>
      <label>{tr('coding-apps.folder')}<input value={v.folder} maxLength={200} placeholder="~/.qwen" dir="ltr" onChange={e => setV({ ...v, folder: e.target.value })}/></label>
    </div>}
    <p className="fine-print">{tr('coding-apps.logoNote')}</p>
  </Sheet>;
}
