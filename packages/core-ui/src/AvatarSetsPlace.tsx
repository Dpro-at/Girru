// AVATAR-SETS-01 (board AS1): Store › Avatars — one card per set; a card opens the set window, where the owner picks the agent that uses the choice (or none).
import { useEffect, useState } from 'react';
import type { SessionClient } from './session';
import { UiIcon } from './ui-icons';
import { tr } from './i18n';
import { AvatarSetCard, AvatarSetSheet, useAvatarSets } from './AvatarSetSheet';

export function AvatarSetsPlace({ client, active, say }: { client: SessionClient; active: boolean; say: (text: string) => void }) {
  const [refresh, setRefresh] = useState(0), [open, setOpen] = useState<string | null>(null);
  const { sets, failed } = useAvatarSets(client, active, refresh);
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
  if (!sets) return <p className="st-empty" role="status">{tr('avatar-sets.reading')}</p>;
  if (failed) return <div className="dk-empty st-empty"><p>{tr('avatar-sets.cannotRead')}</p><button type="button" onClick={() => setRefresh(n => n + 1)}>{tr('store.tryAgain')}</button></div>;
  if (!sets.length) return <div className="dk-empty st-empty"><UiIcon name="person" size={26} /><b>{tr('avatar-sets.emptyTitle')}</b><span>{tr('avatar-sets.emptyText')}</span></div>;
  return <>
    <div className="as-grid">{sets.map(s => <AvatarSetCard key={s.id} client={client} set={s} selected={s.id === open} onOpen={() => setOpen(s.id)} />)}</div>
    {set && <AvatarSetSheet client={client} set={set} agents={agents} onClose={() => setOpen(null)} onDone={r => { say(r.text); setRefresh(n => n + 1); }} />}
  </>;
}
