/** SESSION-TASK-LINK-01: reads and changes the link between an outside conversation and a task. A change is sent once, never repeated by itself. */
import type { SessionClient } from './session';
import { LINK_TASKS_PATH, cardSessionsPath, cardUnlinkPath, sessionLinkPath } from './session-links-contract.js';
import type { LinkTask, LinkedSession, SessionLink } from './session-links-contract.js';

type Client = Pick<SessionClient, 'request'>;
/** `refused`: nothing was changed. `unknown`: no clear answer, so it may have been saved. */
export type LinkFailure = 'task_closed' | 'link_changed' | 'refused' | 'unknown';
type Answer = { status: number; body: Record<string, unknown> };

async function ask(client: Client, method: string, path: string, body?: unknown): Promise<Answer | null> {
  try { const r = await client.request({ method, path, ...(body === undefined ? {} : { body }) } as never); return { status: r.status, body: (r.body ?? {}) as Record<string, unknown> }; } catch { return null; }
}
const failure = (r: Answer | null): LinkFailure => !r || r.status >= 500 ? 'unknown' : r.body.code === 'link_changed' ? 'link_changed' : r.body.code === 'task_closed' || r.body.code === 'not_found' ? 'task_closed' : 'refused';

export async function readOpenTasks(client: Client): Promise<LinkTask[] | null> { const r = await ask(client, 'GET', LINK_TASKS_PATH); return r?.status === 200 ? r.body.tasks as LinkTask[] : null; }
export async function readSessionLink(client: Client, id: string): Promise<SessionLink | null> { const r = await ask(client, 'GET', sessionLinkPath(id)); return r?.status === 200 ? r.body as SessionLink : null; }
/** Links to `task`, or unlinks with null, only while the link is still `rev`. */
export async function writeSessionLink(client: Client, id: string, task: Pick<LinkTask, 'boardId' | 'cardId'> | null, rev: string | null): Promise<SessionLink | LinkFailure> {
  const r = await ask(client, 'PUT', sessionLinkPath(id), { task: task && { boardId: task.boardId, cardId: task.cardId }, rev });
  return r?.status === 200 ? r.body as SessionLink : failure(r);
}
/** `hidden`: this window is not on the computer the conversations are on, so nothing is shown. */
export async function readLinkedSessions(client: Client, boardId: string, cardId: string): Promise<LinkedSession[] | 'hidden' | null> {
  const r = await ask(client, 'GET', cardSessionsPath(boardId, cardId));
  return r?.status === 200 ? r.body.sessions as LinkedSession[] : r?.status === 403 ? 'hidden' : null;
}
export async function unlinkFromTask(client: Client, boardId: string, cardId: string, s: Pick<LinkedSession, 'id' | 'rev'>): Promise<{ rev: string } | LinkFailure> {
  const r = await ask(client, 'POST', cardUnlinkPath(boardId, cardId), { sessionId: s.id, rev: s.rev });
  return r?.status === 200 ? r.body as { rev: string } : failure(r);
}

/** Every word is in the title or the number; the tasks of the conversation's own project come first, each project together. */
export function groupTasks(tasks: readonly LinkTask[], query: string, own: { id?: string; name?: string | null }): Array<{ key: string; name: string | null; tasks: LinkTask[] }> {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean), groups = new Map<string, { key: string; name: string | null; tasks: LinkTask[] }>();
  for (const t of tasks) {
    const all = `${t.no ?? ''} ${t.title}`.toLocaleLowerCase(); if (!words.every(w => all.includes(w))) continue;
    const key = t.projectId ?? ''; if (!groups.has(key)) groups.set(key, { key, name: t.projectName, tasks: [] }); groups.get(key)!.tasks.push(t);
  }
  const rank = (g: { key: string; name: string | null }) => (g.key && (g.key === own.id || (!own.id && !!own.name && g.name === own.name)) ? 0 : g.key ? 1 : 2);
  return [...groups.values()].sort((a, b) => rank(a) - rank(b));
}
