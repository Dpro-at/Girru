/** VOICE-PYTHON-01: a voice needs its files and the small program that speaks with them. Download in
 * App Store › Downloads brings the files; this brings the program with the same click, one engine after the other
 * (also when the owner leaves the page), and says which added voice still waits for it. */
import { useCallback, useEffect, useState } from 'react';
import type { SessionClient } from './session';
import { VOICE_LIBRARY_PATH } from './voice-library-contract.js';

export type VoiceProgram = 'ready' | 'missing' | 'working' | 'failed';
type Model = { id: string; compatible?: boolean; runtimeAvailable?: boolean; runtimeInstallAvailable?: boolean };
type Reply = { models?: Model[]; id?: string; status?: string };

/** The engine of a Downloads row (`voice-<engine>`), or ''. */
export const voiceEngineOf = (rowId: string) => rowId.startsWith('voice-') ? rowId.slice(6) : '';
const now = new Map<string, 'working' | 'failed'>(), watchers = new Set<() => void>();
const mark = (engine: string, state?: 'working' | 'failed') => { if (state) now.set(engine, state); else now.delete(engine); watchers.forEach(f => f()); };
let queue: Promise<unknown> = Promise.resolve();
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

async function ask(client: SessionClient, body?: unknown): Promise<Reply | null> {
  const r = await client.request((body ? { method: 'POST', path: VOICE_LIBRARY_PATH, body } : { method: 'GET', path: VOICE_LIBRARY_PATH }) as never).catch(() => null);
  return r?.status === 200 && r.body && typeof r.body === 'object' ? r.body as Reply : null;
}
async function setUp(client: SessionClient, engine: string, wait: number): Promise<boolean> {
  const until = Date.now() + 40 * 60_000;
  while (Date.now() < until) {
    const model = (await ask(client))?.models?.find(m => m.id === engine);
    if (model?.runtimeAvailable) return true;
    if (model && !model.runtimeInstallAvailable) return false;
    let job = await ask(client, { action: 'install_runtime', model: engine, confirm: true });
    // Busy: another voice is speaking or being set up.
    if (!job?.id) { if (model && Date.now() > until - 30 * 60_000) return false; await pause(wait * 4); continue; }
    while (job?.status === 'running' && Date.now() < until) { await pause(wait); job = await ask(client, { action: 'job', jobId: job.id }) ?? job; }
    return job?.status === 'done';
  }
  return false;
}
/** Brings the program of one engine; a second ask for the same engine joins the first. */
export function bringVoiceProgram(client: SessionClient, engine: string, wait = 1200): Promise<unknown> {
  if (now.get(engine) === 'working') return queue;
  mark(engine, 'working');
  return queue = queue.then(() => setUp(client, engine, wait)).then(ok => mark(engine, ok ? undefined : 'failed'), () => mark(engine, 'failed'));
}
/** What each voice engine's program is doing, for the Downloads rows. */
export function useVoicePrograms(client: SessionClient, added: string): (engine: string) => VoiceProgram {
  const [models, setModels] = useState<Model[]>([]), [tick, setTick] = useState(0);
  useEffect(() => { const f = () => setTick(n => n + 1); watchers.add(f); return () => { watchers.delete(f); }; }, []);
  useEffect(() => { let alive = true; if (added) void ask(client).then(r => { if (alive && r?.models) setModels(r.models); }); return () => { alive = false; }; }, [client, added, tick]);
  return useCallback((engine: string) => {
    const m = models.find(x => x.id === engine);
    return now.get(engine) ?? (m && m.compatible !== false && !m.runtimeAvailable ? 'missing' : 'ready');
  }, [models, tick]);
}
