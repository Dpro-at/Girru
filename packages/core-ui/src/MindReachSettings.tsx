// R40 (board 5): Settings › Permissions › What Mind can reach. One choice for the owner; members see it but
// cannot change it. Shows the folders Mind can open now, macOS access, and what is never opened.
import { useEffect, useState } from 'react';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import { tr } from './i18n';

export type MindReachLevel = 'projects' | 'read' | 'change';
export type MindReachState = { level: MindReachLevel; canChange?: boolean; projects?: string[]; mac?: 'given' | 'missing' | 'not-mac' | 'not-needed' };

/** Footer words for each choice ("Mind · 3 projects", "Mind · reads your Mac", "Mind · whole Mac"). */
export function mindReachChip(s: Pick<MindReachState, 'level' | 'projects'>): string {
  if (s.level === 'read') return tr('mind-reach.chipRead');
  if (s.level === 'change') return tr('mind-reach.chipChange');
  const n = s.projects?.length ?? 0;
  return n === 1 ? tr('mind-reach.chipOneProject') : tr('mind-reach.chipProjects', { count: String(n) });
}

export function useMindReach(client: SessionClient | undefined, tick = 0): MindReachState | null {
  const [s, setS] = useState<MindReachState | null>(null);
  useEffect(() => {
    if (!client) return;
    let on = true;
    const load = () => void client.request({ method: 'GET', path: '/api/me/mind-reach' } as never).then(r => { if (on && r.status === 200 && (r.body as MindReachState).level) setS(r.body as MindReachState); }).catch(() => undefined);
    load();
    const again = () => load();
    window.addEventListener('girru:mind-reach', again);
    return () => { on = false; window.removeEventListener('girru:mind-reach', again); };
  }, [client, tick]);
  return s;
}

const CHOICES: { id: MindReachLevel; name: () => string; words: () => string }[] = [
  { id: 'projects', name: () => tr('mind-reach.projectsOnly'), words: () => tr('mind-reach.projectsOnlyWords') },
  { id: 'read', name: () => tr('mind-reach.readEverywhere'), words: () => tr('mind-reach.readEverywhereWords') },
  { id: 'change', name: () => tr('mind-reach.changeEverywhere'), words: () => tr('mind-reach.changeEverywhereWords') },
];

export function MindReachSettings({ client }: { client: SessionClient }) {
  const s = useMindReach(client);
  const [level, setLevel] = useState<MindReachLevel | null>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => { if (s) setLevel(s.level); }, [s?.level]);
  if (!s || !level) return null;
  const can = s.canChange === true;
  const choose = (next: MindReachLevel) => {
    if (!can || next === level) return;
    const before = level; setLevel(next); setNotice('');
    void client.request({ method: 'PUT', path: '/api/me/mind-reach', body: { level: next } } as never).then(r => {
      if (r.status !== 200) { setLevel(before); setNotice(tr('mind-reach.notSaved')); return; }
      window.dispatchEvent(new Event('girru:mind-reach'));
    }).catch(() => { setLevel(before); setNotice(tr('mind-reach.notSaved')); });
  };
  const projects = s.projects ?? [];
  return <section className="mind-reach" aria-label={tr('mind-reach.title')}>
    <h3 className="settings-sub-title">{tr('mind-reach.title')}</h3>
    <p className="fine-print">{tr('mind-reach.lead')}</p>
    <div className="mind-reach-choices" role="radiogroup" aria-label={tr('mind-reach.title')} aria-disabled={!can || undefined}>
      {CHOICES.map(c => <label key={c.id} className="mind-reach-choice" data-on={level === c.id || undefined}>
        <input type="radio" name="mind-reach" checked={level === c.id} disabled={!can} onChange={() => choose(c.id)}/>
        <span><b>{c.name()}{c.id === 'change' ? ` · ${tr('mind-reach.recommended')}` : ''}</b><small>{c.words()}</small></span>
      </label>)}
    </div>
    {!can && <p className="fine-print">{tr('mind-reach.onlyOwner')}</p>}
    {notice && <p className="ag-alert" role="alert">{notice}</p>}
    <h4 className="mind-reach-head">{tr('mind-reach.foldersNow')}</h4>
    <div className="mind-reach-folders">
      {level !== 'projects' && <div className="mind-reach-folder"><UiIcon name="home" size={13}/><span>{tr('mind-reach.homeFolder')}</span><small>{level === 'change' ? tr('mind-reach.readChange') : tr('mind-reach.read')}</small></div>}
      {projects.length ? <div className="mind-reach-folder"><UiIcon name="folder" size={13}/><span>{projects.join(', ')}</span><small>{tr('mind-reach.readChange')}</small></div>
        : level === 'projects' && <p className="fine-print">{tr('mind-reach.noProject')}</p>}
      {s.mac === 'missing' && <div className="mind-reach-folder mind-reach-warn"><UiIcon name="alert" size={13}/><span>{tr('mind-reach.macMissing')}</span></div>}
      {s.mac === 'given' && <div className="mind-reach-folder"><UiIcon name="check" size={13}/><span>{tr('mind-reach.macGiven')}</span><small>{tr('mind-reach.given')}</small></div>}
    </div>
    <h4 className="mind-reach-head">{tr('mind-reach.never')}</h4>
    <div className="mind-reach-never">{[tr('mind-reach.neverKeys'), tr('mind-reach.neverGirru'), tr('mind-reach.neverOthers')].map(x => <span key={x}><UiIcon name="lock" size={12}/>{x}</span>)}</div>
    <p className="fine-print">{tr('mind-reach.alwaysAsk')}</p>
  </section>;
}

/** R40 footer: one quiet line, always (signed in, live). Click it: Settings › Permissions. */
export function MindReachFooter({ client, onOpen }: { client: SessionClient; onOpen: () => void }) {
  const s = useMindReach(client);
  if (!s) return null;
  return <button type="button" className="status-item statusbar-button mind-reach-chip" title={`${s.level === 'read' ? tr('mind-reach.chipReadLong') : mindReachChip(s)} — ${tr('mind-reach.chipTip')}`} onClick={onOpen}>
    <UiIcon name={s.level === 'projects' ? 'folder' : 'globe'} size={12}/><span className="mind-reach-chip-text">{mindReachChip(s)}</span></button>;
}
