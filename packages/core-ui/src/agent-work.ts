// AVATAR-FACE-01 follow-up: which agents are working on a task right now, for every face on screen.
// Each place that sees work (the open chat today) reports its own set; an agent works while any place says so.
// While an agent works its face plays work gestures; when the task ends it goes back to rest.
import { useSyncExternalStore } from 'react';
import type { Turn } from './turns';

const sources = new Map<string, ReadonlySet<string>>();
const listeners = new Set<() => void>();
let working: ReadonlySet<string> = new Set();

/** One place's agents at work now (an empty list clears that place). */
export function reportWork(source: string, agentIds: Iterable<string>): void {
  const next = new Set([...agentIds].filter(Boolean));
  const old = sources.get(source);
  if (old && old.size === next.size && [...next].every(id => old.has(id))) return;
  if (next.size) sources.set(source, next); else sources.delete(source);
  const all = new Set<string>(); for (const s of sources.values()) for (const id of s) all.add(id);
  working = all;
  for (const l of listeners) l();
}

/** True while this agent works on a task (a yes/no snapshot: faces redraw only when it changes). */
export function useAgentWorking(agentId: string | null): boolean {
  return useSyncExternalStore(l => { listeners.add(l); return () => { listeners.delete(l); }; }, () => !!agentId && working.has(agentId), () => false);
}

/** The agents working in a chat: the agent of each running reply, and each agent it handed a task to that is still running. */
export function chatWorkers(turns: readonly Turn[], leadId: string | null): string[] {
  const ids: string[] = [];
  for (const t of turns) {
    if (t.role !== 'assistant') continue;
    const running = t.status === 'running';
    if (running && (t.agentId ?? leadId)) ids.push((t.agentId ?? leadId)!);
    for (const p of t.parts) if (p.kind === 'tools') for (const c of p.calls) if (c.name === 'team_delegate' && c.running) {
      try { const a = (JSON.parse(c.input) as { agent_id?: unknown }).agent_id; if (typeof a === 'string' && a) ids.push(a); } catch { /* not a hand-off we can read */ }
    }
  }
  return [...new Set(ids)];
}

/** The work gestures a face plays in turn while its agent works (only those the kit has are shown). */
export const WORK_GESTURES = ['think', 'explain', 'point'] as const;
export const WORK_TIMING = { holdS: [2, 3.5], gapS: [3, 6] } as const;
