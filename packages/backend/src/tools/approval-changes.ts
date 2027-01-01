/**
 * What a team request changes, in names: which agent, and old -> new for each field. The server reads it when the owner
 * opens the request, so the card never shows an id or a name written by the model.
 */
import { all, one, sql } from '../repositories/sql-steps.js';
import { folderAsks } from './tasks/team-folders.js';

export interface ApprovalChange { agent: string; field: string; from: string; to: string }
const FIELDS = ['name', 'description', 'emoji', 'system_prompt', 'department', 'role', 'modelSelection'] as const;
/** Fields that change nothing by themselves. */
const QUIET = new Set(['expectedVersion', 'confirmRisky', 'expectedPreviewHash']);
const MAX_TEXT = 20_000, MAX_ALL = 60_000;
const text = (v: unknown) => v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v);
type Draft = Record<string, unknown>;
const object = (v: unknown): v is Draft => !!v && typeof v === 'object' && !Array.isArray(v);
/** The agents one team request names: one (agentId + draft) or a list (draft.changes). */
export function namedChanges(params: unknown): Array<{ agentId: string; draft: Draft }> {
  if (!object(params) || !object(params.draft)) return [];
  const list = params.draft.changes;
  if (Array.isArray(list)) return list.filter(object).flatMap(({ agentId, ...draft }) => typeof agentId === 'string' ? [{ agentId, draft }] : []).slice(0, 50);
  return typeof params.agentId === 'string' ? [{ agentId: params.agentId, draft: params.draft }] : [];
}
/** complete = the list shows everything the request changes, uncut; only then may it stand in for the exact request. */
export async function approvalChanges(toolName: string, params: unknown): Promise<{ list: ApprovalChange[]; complete: boolean }> {
  // TEAM-FILES-01: each agent with the folder and the right it would get.
  if (toolName === 'team_folders') {
    const asks = object(params) && params.action === 'give' ? folderAsks(params) : '';
    if (typeof asks === 'string') return { list: [], complete: false };
    const ids = [...new Set(asks.flatMap((x) => x.agents))];
    const names = new Map((await sql().read(all<{ id: string; name: string }>(`SELECT id, name FROM agents_config WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids))).map((a) => [a.id, a.name]));
    return { list: asks.flatMap((x) => x.agents.map((id) => ({ agent: names.get(id) ?? id, field: x.access === 'edit' ? 'folder_edit' : 'folder_read', from: '', to: x.path }))), complete: ids.every((id) => names.has(id)) };
  }
  if (!['team_agent_update', 'team_access_apply', 'team_agent_delete'].includes(toolName)) return { list: [], complete: false };
  const out: ApprovalChange[] = [];
  const shown = new Set<string>(toolName === 'team_agent_update' ? FIELDS : ['add', 'remove', 'modes', 'memoryRead', 'memoryWrite', 'sharedMemory']);
  const named = namedChanges(params);
  let complete = named.length > 0 && named.every(({ draft }) => Object.keys(draft).every((k) => QUIET.has(k) || shown.has(k)));
  if (object(params) && object(params.draft) && Array.isArray(params.draft.changes) && params.draft.changes.length !== named.length) complete = false;
  for (const { agentId, draft } of named) {
    const row = await sql().read(one<Record<string, unknown>>('SELECT name, description, emoji, system_prompt, department, role, model FROM agents_config WHERE id = ?', agentId));
    const agent = text(row?.name ?? agentId);
    if (toolName === 'team_agent_delete') { out.push({ agent, field: 'delete', from: '', to: '' }); continue; }
    if (toolName === 'team_agent_update') {
      for (const f of FIELDS) if (draft[f] !== undefined) out.push({ agent, field: f === 'modelSelection' ? 'model' : f, from: text(f === 'modelSelection' ? row?.model : row?.[f]), to: text(draft[f]) });
      continue;
    }
    if (Array.isArray(draft.add) && draft.add.length) out.push({ agent, field: 'allow', from: '', to: text(draft.add.join(', ')) });
    if (Array.isArray(draft.remove) && draft.remove.length) out.push({ agent, field: 'take_away', from: '', to: text(draft.remove.join(', ')) });
    if (object(draft.modes)) {
      const now = await sql().read(all<{ modes: string }>('SELECT modes FROM agent_permissions WHERE agent_id = ?', agentId));
      let was: Draft = {}; try { was = JSON.parse(now[0]?.modes ?? '{}'); } catch { /* shown as empty */ }
      for (const [k, v] of Object.entries(draft.modes)) if (was[k] !== v) out.push({ agent, field: `mode_${k}`, from: text(was[k]), to: text(v) });
    }
    for (const f of ['memoryRead', 'memoryWrite', 'sharedMemory'] as const) if (draft[f] !== undefined) out.push({ agent, field: f, from: '', to: text(draft[f]) });
  }
  // Sent again with the same text: nothing changes, so nothing is listed.
  const real = out.filter((c) => !c.to || c.from !== c.to);
  if (real.length) out.splice(0, out.length, ...real);
  let size = 0;
  for (const c of out) for (const k of ['agent', 'field', 'from', 'to'] as const) {
    if (c[k].length > MAX_TEXT) { c[k] = `${c[k].slice(0, MAX_TEXT)}…`; complete = false; }
    size += c[k].length;
  }
  return size > MAX_ALL ? { list: out.map((c) => ({ ...c, from: c.from.slice(0, 200), to: c.to.slice(0, 200) })), complete: false } : { list: out, complete: complete && out.length > 0 };
}
