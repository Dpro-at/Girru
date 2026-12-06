// AVATAR-01 (boards AV6 a, AV11): Main Agent's face at the top of the chat's side panel. It talks when its
// voice plays and shows the expression the agent asks for. A click opens the full-window face view with
// its expressions (AV11); a right-click keeps the menu (Talk live, Versions…, Avatar settings).
import { useState, useSyncExternalStore } from 'react';
import type { SessionClient } from './session';
import type { ConversationsController } from './conversations';
import { AvatarFace, useShownExpression } from './AvatarFace';
import { AvatarStage, LIVE_TALK_EVENT } from './AvatarStage';
import { speech } from './lip-sync';
import { ContextMenu, useMenu } from './desktop-ui';
import type { MenuItem } from './desktop-ui';

export { LIVE_TALK_EVENT };

export function AgentFaceCard({ client, controller, onAvatarSettings }: { client: SessionClient; controller: ConversationsController; onAvatarSettings: () => void }) {
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const voice = useSyncExternalStore(speech.subscribe, speech.getSnapshot, speech.getSnapshot);
  const menu = useMenu();
  const [stage, setStage] = useState(false);
  const primary = s.agents.find(a => a.primary);
  const speaking = !!primary && voice.speaking && (!voice.agentId || voice.agentId === primary.id);
  const shown = useShownExpression(client, primary?.id ?? '', !!primary && (speaking || !!s.runId));
  if (!primary) return null;
  const state = speaking ? 'speaking' : s.runId ? 'working' : 'ready';
  const items: MenuItem[] = [
    { label: 'Talk live', icon: 'waveform', run: () => window.dispatchEvent(new CustomEvent(LIVE_TALK_EVENT)) },
    'sep',
    { label: 'Versions…', icon: 'history', run: onAvatarSettings },
    { label: 'Avatar settings', icon: 'gear', run: onAvatarSettings },
  ];
  return <>
    <button type="button" className="agent-face-card" aria-label={`${primary.name}, ${state}. Open the face`} title={`${primary.name} · click to see its face and expressions, right-click for the menu`}
      onClick={() => setStage(true)} onContextMenu={e => menu.at(e, items)}>
      <AvatarFace client={client} agentId={primary.id} name={primary.name} size={34} mood={shown ?? (state === 'working' ? 'thinking' : undefined)} />
      <span className="agent-face-text"><b dir="auto">{primary.name}</b><small>{state}</small></span>
    </button>
    <ContextMenu menu={menu.menu} onClose={menu.close} />
    {stage && <AvatarStage client={client} agentId={primary.id} name={primary.name} onClose={() => setStage(false)} onSettings={onAvatarSettings} />}
  </>;
}
