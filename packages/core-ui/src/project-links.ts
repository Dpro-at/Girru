// CH18 (board W2): the Memory and Rules rows under each open project in the chat sidebar, with their counts:
// the project's memories (Memory tree) and the active rules that reach it (everywhere + this project).
// Owner only; quiet on failure (the rows then show without a count).
import { useEffect, useState } from 'react';
import type { SessionClient } from './session';

export type ProjectCounts = ReadonlyMap<string, { memories: number | null; rules: number | null }>;
type RuleLite = { projectId?: unknown; status?: unknown; paused?: unknown };

/** Counts for each chat project: memories by its memory key (id, or slug with P3 off), rules that reach it. */
export function projectCounts(projects: readonly { id: string; slug: string }[], tree: { projects?: { slug: string; memories: number }[] } | null, rules: readonly RuleLite[] | null): ProjectCounts {
  const out = new Map<string, { memories: number | null; rules: number | null }>();
  const live = rules?.filter(r => r.status === 'active' && r.paused !== true) ?? null;
  for (const p of projects) {
    const t = tree?.projects?.find(x => x.slug === p.id) ?? tree?.projects?.find(x => x.slug === p.slug);
    out.set(p.id, { memories: tree ? (t?.memories ?? 0) : null, rules: live ? live.filter(r => !r.projectId || r.projectId === p.id).length : null });
  }
  return out;
}

export function useProjectCounts(client: SessionClient | undefined, projects: readonly { id: string; slug: string }[]): ProjectCounts {
  const [data, setData] = useState<{ tree: { projects?: { slug: string; memories: number }[] } | null; rules: RuleLite[] | null }>({ tree: null, rules: null });
  const key = projects.map(p => p.id).join(',');
  useEffect(() => {
    if (!client || !projects.length) return;
    let on = true;
    const get = async (path: string) => { try { const r = await client.request({ method: 'GET', path } as never); return r.status === 200 ? r.body as Record<string, unknown> : null; } catch { return null; } };
    void Promise.all([get('/api/memory/scopes/tree'), get('/api/agent-rules')]).then(([t, r]) => {
      if (on) setData({ tree: t as { projects?: { slug: string; memories: number }[] } | null, rules: Array.isArray(r?.rules) ? r!.rules as RuleLite[] : null });
    });
    return () => { on = false; };
  }, [client, key]);
  return projectCounts(projects, data.tree, data.rules);
}
