// AVATAR-SETS-01 (board AS1): Store › Avatars — one card per set; a card opens the set window, where the owner picks the agent that uses the choice (or none).
import { useEffect, useState } from 'react';
import type { SessionClient } from './session';
import { Cover } from './AvatarSettings';
import type { LibraryAvatar } from './AvatarSettings';
import { MotionSetCard, MotionSetSheet, motionCollections } from './avatar-motion/MotionSetSheet';
import { tr } from './i18n';
import { AvatarSetCard, AvatarSetSheet, useAvatarSets } from './AvatarSetSheet';

export function previewCollections(items: LibraryAvatar[]) {
  const local = items.filter(x => x.usable && !x.store && x.motion);
  const groups = motionCollections(local);
  const painted = local.filter(x => x.motion?.engine === 'painted' && ['rin', 'maple'].includes(x.id));
  if (painted.length) groups.push({ id: 'painted', name: tr('avatar-sets.painted'), items: painted });
  return groups;
}

export function AvatarSetsPlace({ client, active, say, installed, onDownloads }: { installed: boolean; onDownloads: () => void; client: SessionClient; active: boolean; say: (text: string) => void }) {
  const [refresh, setRefresh] = useState(0), [open, setOpen] = useState<string | null>(null);
  const { sets, failed } = useAvatarSets(client, active, refresh);
  const [library, setLibrary] = useState<LibraryAvatar[] | null>(null);
  const [libraryError, setLibraryError] = useState(false);
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!active) return;
    let alive = true;
    setLibrary(null);
    setLibraryError(false);
    void client.request({ method: 'GET', path: '/api/avatar-library' } as never).then(r => {
      const items = (r.body as { avatars?: LibraryAvatar[] })?.avatars;
      if (r.status !== 200 || !Array.isArray(items)) throw Error('library');
      if (alive) setLibrary(items);
    }).catch(() => { if (alive) setLibraryError(true); });
    return () => { alive = false; };
  }, [client, active, installed, refresh]);
  const groups = previewCollections(library ?? []);
  const selected = groups.find(g => g.id === preview);
  const retry = <button type="button" onClick={() => setRefresh(n => n + 1)}>{tr('store.tryAgain')}</button>;
  const set = sets?.find(s => s.id === open) ?? null;
  const [agents, setAgents] = useState<{ id: string; name: string; main?: boolean }[]>([]);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void client.request({ method: 'GET', path: '/api/agents' } as never).then(r => {
      const list = (r.body as { agents?: { id?: unknown; name?: unknown; role?: unknown }[] })?.agents;
      if (alive && r.status === 200 && Array.isArray(list)) setAgents(list.filter(a => typeof a.id === 'string' && typeof a.name === 'string').map(a => ({ id: a.id as string, name: a.name as string, main: a.role === 'main' })));
    }, () => {});
    return () => { alive = false; };
  }, [client, open]);
  return <>
    <section className="as-pack">
      <div><strong>{tr('avatar-sets.pack')}</strong>
        <p role="status">{libraryError ? tr('avatar-sets.libraryError') : !library ? tr('avatar-sets.loadingLibrary') : groups.length ? tr('avatar-sets.previewHint') : installed ? tr('avatar-sets.partial') : tr('avatar-sets.packHint')}</p>
      </div>
      {libraryError || (library && installed && !groups.length) ? retry : !installed && <button type="button" className="primary" onClick={onDownloads}>{tr('avatar-sets.getPack')}</button>}
    </section>
    <div className="as-grid">{groups.map(g => <MotionSetCard key={g.id} set={g} cover={x => <Cover client={client} item={x as LibraryAvatar}/>} onOpen={() => setPreview(g.id)}/>)}</div>
    {selected && <MotionSetSheet client={client} set={selected} agentName="" inUse={null} busy="" cover={x => <Cover client={client} item={x}/>} onClose={() => setPreview('')}/>}
    {failed && <p className="st-help">{tr('avatar-sets.otherError')} {retry}</p>}
    <div className="as-grid">{sets?.map(s => <AvatarSetCard key={s.id} client={client} set={s} selected={s.id === open} onOpen={() => setOpen(s.id)} />)}</div>
    {set && <AvatarSetSheet client={client} set={set} agents={agents} onClose={() => setOpen(null)} onDone={r => { say(r.text); setRefresh(n => n + 1); }} />}
  </>;
}
