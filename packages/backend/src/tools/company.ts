/**
 * TEAM-ACCESS-01 step 7: the owner's company (people who share projects) for agents, with the same owner gates.
 *
 * - company_people: read only — who is in the team and what each may open, links not used yet, the companies this
 *   account is in, and whether this workspace is one of them.
 * - company_invite / company_invite_cancel: each waits for the owner's Allow. The link (a secret) never enters the chat:
 *   the owner copies it in Settings › Team, so it is never sent to a model provider.
 * - Letting someone in, changing access, removing and opening a company need the Girru password, which an agent never
 *   types: the agent points the owner to Settings › Team, where the owner finishes.
 */
import type { Tool, ToolExecutionContext, ToolResult } from './types.js';
import { getDatabase } from '../db/index.js';
import { userActor } from '../repositories/actor.js';

const text = (t: string, error?: string, data?: Record<string, unknown>): ToolResult => ({ content: [{ type: 'text', text: t }], ...(error ? { error } : {}), ...(data ? { data } : {}) } as ToolResult);
const own = (context?: ToolExecutionContext) => !!context?.userId && !!context.sessionId && !context.toolPolicy && !context.delegatedFrom?.length && !context.taskId;
function ownerActor(context?: ToolExecutionContext) {
  if (!own(context)) return null;
  let row: { role?: string; status?: string } | undefined;
  try { row = getDatabase().getDb().prepare("SELECT role, status FROM users WHERE id = ?").get(context!.userId) as typeof row; } catch { return null; }
  return row?.role === 'owner' && row.status === 'active' ? userActor({ id: context!.userId!, role: 'owner' }) : null;
}
const NOT_OWNER = 'Only the owner’s own chat can see or change the company’s people.';
const FINISH = 'Letting someone in, changing what a person may open, removing someone and opening a company each need the owner’s Girru password, so the owner finishes them in Settings › Team. Never ask the owner to type the password in the chat.';
const WORDS: Readonly<Record<string, string>> = {
  team_online_needed: 'The team needs “Keep my work online” on the owner’s own server first (Settings › Backups).',
  team_server_needed: 'The team needs the work kept online on the owner’s own server (SFTP), not Girru Online.',
  team_admin_place_missing: 'The owner’s server needs its admin sign-in in Settings › Backups before people can be let in.',
  account_sign_in_required: 'The owner is not signed in to the Girru account on this computer.',
  team_access_invalid: 'The access is not valid: give all projects (Read or Read and write) or chosen project ids with read or write.',
};
const reason = (e: unknown) => WORDS[(e as Error)?.message] ?? 'The team could not be reached now. Try again in a moment.';
const LEVEL = new Set(['read', 'write']);

export const companyPeopleTool: Tool = {
  name: 'company_people',
  description: 'Read only: the owner’s team (who may open which projects, Read or Read and write), invite links not used yet, the companies this account is in, and whether this workspace is a company. Owner’s own chat only.',
  input_schema: { type: 'object', properties: {}, required: [] },
  async execute(_params, context): Promise<ToolResult> {
    const actor = ownerActor(context);
    if (!actor) return text(NOT_OWNER, 'not_owner', { success: false });
    const T = await import('../team/runtime.js');
    try {
      const [view, companies, here] = await Promise.all([T.teamView(actor), T.teamMemberships(actor).catch(() => ({ teams: [] })), T.companyView(actor).catch(() => ({ company: false }))]);
      const name = new Map(view.projects.map(p => [p.id, p.name]));
      const members = view.members.map(m => ({ name: m.name, since: new Date(m.since).toISOString().slice(0, 10),
        access: m.all ? { all: m.all } : Object.fromEntries(Object.entries(m.projects).map(([id, l]) => [name.get(id) ?? id, l])) }));
      const links = view.invites.map(i => ({ name: i.name || null, waitingToBeLetIn: i.waiting, until: new Date(i.expiresAt).toISOString().slice(0, 10) }));
      const lines = [
        view.ready.server ? `${members.length} in the team, ${links.length} link(s) not used yet.` : 'The team is not set up: the work must be kept online on the owner’s own server first.',
        ...members.map(m => `- ${m.name}: ${'all' in m.access ? `all projects (${m.access.all})` : Object.entries(m.access).map(([p, l]) => `${p} (${l})`).join(', ')}`),
        ...links.filter(l => l.waitingToBeLetIn).map(l => `- ${l.name ?? 'Someone'} is waiting to be let in (the owner picks their number in Settings › Team).`),
        ...(companies.teams ?? []).map((c: any) => `- This account is in ${c.ownerName ? `${c.ownerName}’s company` : 'a company'}.`),
        ...((here as any).company ? [`This workspace is ${(here as any).ownerName ? `${(here as any).ownerName}’s company` : 'a company'} (${(here as any).state}).`] : []),
      ];
      return text(lines.join('\n'), undefined, { success: true, ready: view.ready, projects: view.projects, members, links, companies: companies.teams ?? [], workspace: here });
    } catch (e) { return text(reason(e), 'unavailable', { success: false }); }
  },
};

export const companyInviteTool: Tool = {
  name: 'company_invite',
  description: 'Make a one-time invite link (3 days) for a person to join the owner’s company, with what they may open. Waits for the owner’s Allow. The link itself never comes back to you: the owner copies it in Settings › Team. ' + FINISH,
  input_schema: { type: 'object', properties: {
    name: { type: 'string', description: 'The person’s name, as the owner says it (up to 60 characters).' },
    all: { type: 'string', enum: ['read', 'write'], description: 'All projects with this level. Leave out to give chosen projects.' },
    projects: { type: 'object', description: 'Chosen projects: project id → "read" or "write" (ids from company_people).' },
  }, required: ['name'] },
  async execute(params, context): Promise<ToolResult> {
    const actor = ownerActor(context);
    if (!actor) return text(NOT_OWNER, 'not_owner', { success: false });
    const name = typeof params?.name === 'string' ? params.name.trim() : '';
    if (!name || name.length > 60) return text('Give the person’s name (up to 60 characters).', 'bad_name');
    const all = params?.all === undefined ? null : params.all;
    const projects = (params?.projects ?? {}) as Record<string, unknown>;
    if ((all !== null && !LEVEL.has(all as string)) || typeof projects !== 'object' || Array.isArray(projects) || Object.values(projects).some(l => !LEVEL.has(l as string))) return text(WORDS.team_access_invalid, 'bad_access');
    if (all === null && !Object.keys(projects).length) return text('Say what the person may open: all projects, or chosen projects.', 'bad_access');
    const T = await import('../team/runtime.js');
    try {
      const r = await T.teamInvite(actor, { name, access: { all: all as 'read' | 'write' | null, projects: all ? {} : projects as Record<string, 'read' | 'write'> } }) as { inviteId: string; expiresAt: number };
      return text(`An invite link for ${name} is ready (one use, until ${new Date(r.expiresAt).toISOString().slice(0, 10)}). The owner copies it in Settings › Team (select ${name}, then Copy link) and sends it to ${name} privately. When ${name} opens it, the owner lets them in there by picking the number ${name} reads out.`, undefined, { success: true, expiresAt: r.expiresAt });
    } catch (e) { return text(reason(e), 'not_made', { success: false }); }
  },
};

export const companyInviteCancelTool: Tool = {
  name: 'company_invite_cancel',
  description: 'Cancel an invite link that is not used yet. Waits for the owner’s Allow.',
  input_schema: { type: 'object', properties: { name: { type: 'string', description: 'The name the link was made for (from company_people).' } }, required: ['name'] },
  async execute(params, context): Promise<ToolResult> {
    const actor = ownerActor(context);
    if (!actor) return text(NOT_OWNER, 'not_owner', { success: false });
    const T = await import('../team/runtime.js');
    try {
      const view = await T.teamView(actor);
      const wanted = String(params?.name ?? '').trim().toLowerCase();
      const found = view.invites.filter(i => i.name.trim().toLowerCase() === wanted);
      if (found.length !== 1) return text(found.length ? 'More than one link has that name: the owner cancels the right one in Settings › Team.' : 'No link not used yet has that name.', 'not_found', { success: false });
      await T.teamCancel(actor, { inviteId: found[0].inviteId });
      return text(`The link for ${found[0].name} is cancelled; it no longer works.`, undefined, { success: true });
    } catch (e) { return text(reason(e), 'not_cancelled', { success: false }); }
  },
};
