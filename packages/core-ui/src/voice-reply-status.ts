import { useSyncExternalStore } from 'react';

/** What the voice of one answer is doing right now, shown under that answer (never in the composer). */
export type VoiceReplyStatus = Readonly<{ kind: 'making' | 'failed'; message?: string }>;

const statuses = new Map<string, VoiceReplyStatus>();
const listeners = new Set<() => void>();
const tell = () => { for (const l of listeners) l(); };

export function setVoiceReplyStatus(runId: string, status: VoiceReplyStatus | null): void {
  if (status) statuses.set(runId, status); else if (!statuses.delete(runId)) return;
  tell();
}

export function voiceReplyStatus(runId: string | undefined): VoiceReplyStatus | null {
  return runId ? statuses.get(runId) ?? null : null;
}

export function useVoiceReplyStatus(runId: string | undefined): VoiceReplyStatus | null {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => voiceReplyStatus(runId),
    () => null,
  );
}
