// AVATAR-01 (board AV6 a): Main Agent's face at the top of the chat's side panel. It talks when its voice
// plays; a click or right-click opens its menu (Talk live, Versions…, Avatar settings). Customize…
// (the Avatar designer) joins this menu in the next part.
import { useSyncExternalStore } from 'react';
import type { SessionClient } from './session';
import type { ConversationsController } from './conversations';
import { AvatarFace } from './AvatarFace';
import { speech } from './lip-sync';
import { ContextMenu, useMenu } from './desktop-ui';
import type { MenuItem } from './desktop-ui';

/** Asks the live talk to start (ChatVoice listens; it starts only when a voice is set up). */
export const LIVE_TALK_EVENT = 'girru-live-talk';

export function AgentFaceCard({ client, controller, onAvatarSettings }: { client: SessionClient; controller: ConversationsController; onAvatarSettings: () => void }) {
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const voice = useSyncExternalStore(speech.subscribe, speech.getSnapshot, speech.getSnapshot);
  const menu = useMenu();
  const primary = s.agents.find(a => a.primary);
  if (!primary) return null;
  const speaking = voice.speaking && (!voice.agentId || voice.agentId === primary.id);
  const state = speaking ? 'speaking' : s.runId ? 'working' : 'ready';
  const items: MenuItem[] = [
    { label: 'Talk live', icon: 'waveform', run: () => window.dispatchEvent(new CustomEvent(LIVE_TALK_EVENT)) },
    'sep',
    { label: 'Versions…', icon: 'history', run: onAvatarSettings },
    { label: 'Avatar settings', icon: 'gear', run: onAvatarSettings },
  ];
  return <>
    <button type="button" className="agent-face-card" aria-label={`${primary.name}, ${state}. Avatar menu`} title={`${primary.name} · click for the avatar menu`}
      onClick={e => menu.at(e, items)} onContextMenu={e => menu.at(e, items)}>
      <AvatarFace client={client} agentId={primary.id} name={primary.name} size={34} mood={state === 'working' ? 'thinking' : undefined} />
      <span className="agent-face-text"><b dir="auto">{primary.name}</b><small>{state}</small></span>
    </button>
    <ContextMenu menu={menu.menu} onClose={menu.close} />
  </>;
}
