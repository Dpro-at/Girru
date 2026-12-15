/**
 * memory_bridge / memory_bridge_apply tools (MEM-BRIDGE-01): the same
 * operations as the owner API, with the same gates.
 *
 * memory_bridge        read only: status, dry-run previews of a project's managed
 *                      files and of a CLI's MCP registration, the activity log
 * memory_bridge_apply  every call needs one-time owner approval (approvals.ts,
 *                      'settings'); the approval is the explicit confirm. Writing
 *                      files / registering carries the previewHash of the preview
 *                      the owner saw (a changed file -> refused). Also: undo a
 *                      registration, kill switch per CLI, back-flow now, the
 *                      "hide managed files from Git" option per folder.
 *
 * Owner's own turns only: never when answering an outside sender, never for
 * an account other than the owner.
 */
import type { Tool, ToolResult, ToolExecutionContext } from '../types.js';
import { toolActor } from '../../repositories/actor.js';
import {
  activity, backflowNow, BridgeError, bridgeStatus, filesApply, filesPreview, registrationApply, registrationPreview, registrationUndo, rewriteAllApps, setClient, setFolder,
} from '../../memory/bridge/service.js';
import { CodingAppError, addCodingApp, listCodingApps, removeCodingApp, setCodingAppOn } from '../../memory/bridge/coding-apps.js';
import { memUnifyEnabled } from '../../memory/bridge/app-memory-switch.js';
import { BRIDGE_CLIENTS, type BridgeClient } from '../../memory/bridge/clients.js';
import { listBridgeHandoffs } from '../../memory/bridge/store.js';
import { groupByPeriod, periodSummary } from '../../memory/handoff/periods.js';

const fail = (msg: string): ToolResult => ({ content: [{ type: 'text', text: `Memory bridge refused: ${msg}` }], error: msg });
const ok = (text: string, data: unknown): ToolResult => ({ content: [{ type: 'text', text }], data: { success: true, ...(data as object) } } as ToolResult);

/** The owner id when this is the owner's own turn, else a refusal text. */
function ownerOf(context?: ToolExecutionContext): string | { refused: string } {
  if (context?.toolPolicy) return { refused: 'not available when answering someone else' };
  let a;
  try { a = toolActor(context); } catch { return { refused: 'no user for this run' }; }
  if (a.channel) return { refused: 'not available in a channel turn' };
  if (a.role !== 'owner' || !a.userId) return { refused: 'only for the owner' };
  return a.userId;
}

async function guarded(context: ToolExecutionContext | undefined, fn: (owner: string, actor: string) => Promise<ToolResult>): Promise<ToolResult> {
  const owner = ownerOf(context);
  if (typeof owner !== 'string') return fail(owner.refused);
  try { return await fn(owner, `agent:${context?.agentId ?? 'unknown'}`); } catch (err) {
    if (err instanceof BridgeError || err instanceof CodingAppError) return fail(err.message);
    throw err;
  }
}

export const memoryBridgeTool: Tool = {
  name: 'memory_bridge',
  description: `Girru's memory bridge to Claude Code, Codex, Gemini CLI and Antigravity (read only).
action "status": which CLIs are on, registered, and which project folders have managed files.
action "preview_files" (project_id): the AGENTS.md / CLAUDE.md / GEMINI.md change for a project folder, as a diff, with a previewHash.
action "preview_registration" (client): the girru-memory entry for that CLI's config file, with a previewHash.
action "activity" (optional client, project_id, limit): what the bridge did, newest first (sessions, tool calls, files written, registrations, settings).
action "handoffs" (optional client, project_id, limit): the handoff notes coding apps left for each other (done / left / next), newest first.
action "coding_apps": Settings › Memory › Sources › Coding apps — each app Girru writes every memory into (on/off, what it reads and writes, its folder, last write) and the apps found on this computer that can be added.
To apply a preview, call memory_bridge_apply with its previewHash (the owner approves the call).`,
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['status', 'preview_files', 'preview_registration', 'activity', 'handoffs', 'coding_apps'] },
      project_id: { type: 'string' },
      client: { type: 'string', enum: [...BRIDGE_CLIENTS] },
      limit: { type: 'number', minimum: 1, maximum: 500 },
    },
    required: ['action'],
  },
  async execute(params: { action?: unknown; project_id?: unknown; client?: unknown; limit?: unknown }, context?: ToolExecutionContext): Promise<ToolResult> {
    return guarded(context, async (owner) => {
      if (params.action === 'status') {
        const s = await bridgeStatus(owner);
        return ok(`CLIs: ${s.clients.map((c) => `${c.name} ${c.enabled ? 'on' : 'off'}${c.registrationId ? ' (registered)' : ''}`).join(', ')}. Project folders: ${s.projects.length}.`, s);
      }
      if (params.action === 'preview_files') {
        const p = await filesPreview(owner, params.project_id);
        return ok(`${p.changes} file change(s), ${p.conflicts} conflict(s) in ${p.folder}. previewHash ${p.previewHash}\n${p.files.map((f) => `${f.relative}: ${f.action}${f.reason ? ` (${f.reason})` : ''}`).join('\n')}`, p);
      }
      if (params.action === 'preview_registration') {
        const p = await registrationPreview(owner, params.client);
        return ok(`${p.name}: ${p.action}${p.reason ? ` (${p.reason})` : ''} in ${p.configPath}. previewHash ${p.previewHash}`, p);
      }
      if (params.action === 'activity') {
        const entries = await activity(owner, { limit: params.limit ?? 30, client: params.client, projectId: params.project_id });
        const text = entries.length
          ? entries.map((e) => `- ${e.createdAt} ${e.action}${e.client ? ` [${e.client}]` : ''}${e.projectId ? ` project ${e.projectId}` : ''}${e.detail ? `: ${e.detail}` : ''}`).join('\n')
          : 'The bridge has not done anything yet.';
        return ok(text, { entries });
      }
      if (params.action === 'handoffs') {
        // MEM-GAPS-02 (board M12): read only; coding apps write them through the girru-memory MCP server.
        if (params.client !== undefined && !(BRIDGE_CLIENTS as readonly unknown[]).includes(params.client)) return fail(`client must be one of ${BRIDGE_CLIENTS.join(', ')}`);
        if (params.project_id !== undefined && (typeof params.project_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(params.project_id))) return fail('invalid project_id');
        const limit = typeof params.limit === 'number' ? Math.max(1, Math.min(200, Math.floor(params.limit))) : 20;
        const notes = await listBridgeHandoffs(owner, { projectId: params.project_id as string | undefined, client: params.client as BridgeClient | undefined, limit });
        const line = (xs: string[]) => xs.join('; ') || '-';
        const one = (n: (typeof notes)[number]) => `- ${n.createdAt} [${n.client}] project ${n.projectId}: done ${line(n.done)} | left ${line(n.left)} | next ${line(n.next)}${n.questions.length ? ` | questions ${line(n.questions)}` : ''}`;
        // HANDOFF-PERIOD-01: months of notes read as "what happened this week", not one long list.
        const groups = groupByPeriod(notes);
        const text = notes.length
          ? [periodSummary(notes), '', ...groups.flatMap((g) => [`${g.label}:`, ...g.items.map(one), ''])].join('\n').trimEnd()
          : 'No handoff notes from coding apps yet.';
        return ok(text, { handoffs: notes, periods: groups.map((g) => ({ period: g.period, label: g.label, count: g.items.length, ids: g.items.map((n) => n.id) })) });
      }
      if (params.action === 'coding_apps') {
        const l = listCodingApps();
        const text = `${l.apps.map((a) => `${a.name} (${a.id}) ${a.on ? 'on' : 'off'}: writes ${a.writes}${a.lastWrite ? `, last write ${a.lastWrite}` : ', not written yet'}`).join('\n')}${l.available.length ? `\nFound, can be added: ${l.available.map((a) => `${a.name} (${a.id})`).join(', ')}` : ''}${memUnifyEnabled() ? '' : '\n(The one-memory-for-every-app switch is off.)'}`;
        return ok(text, { ...l, unify: memUnifyEnabled() });
      }
      return fail('unknown action');
    });
  },
};

export const memoryBridgeApplyTool: Tool = {
  name: 'memory_bridge_apply',
  description: `Change Girru's memory bridge after the owner approves this call.
action "apply_files" (project_id, preview_hash): write the previewed managed section into the project's AGENTS.md / CLAUDE.md / GEMINI.md (only between Girru's markers) and keep it in sync.
action "stop_files" (project_id): stop updating that folder's files (they stay as they are).
action "register" (client, preview_hash): add the girru-memory server to that CLI's config (the original is backed up first).
action "undo_registration" (registration_id): restore the CLI config.
action "set_client" (client, enabled): kill switch for one CLI.
action "set_backflow" (project_id, enabled): import that folder's CLI memory files as review proposals from now on.
action "backflow_now" (project_id): do that import once now.
action "set_coding_app" (app_id, enabled): switch one coding app on or off (off: its files are left as they are).
action "add_coding_app" (known, or name + file + folder): add an app found on this computer (known = its id) or one by hand.
action "remove_coding_app" (app_id): remove an added app (built-in apps can only be switched off).
action "rewrite_coding_apps": write every memory into every app that is on again now.
action "set_git_exclude" (project_id, enabled): list the files Girru creates in that folder in .git/info/exclude (hidden from Git), or stop doing so for files it creates from now on.`,
  input_schema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: ['apply_files', 'stop_files', 'register', 'undo_registration', 'set_client', 'set_backflow', 'backflow_now', 'set_git_exclude', 'set_coding_app', 'add_coding_app', 'remove_coding_app', 'rewrite_coding_apps'] },
      app_id: { type: 'string', description: 'set_coding_app / remove_coding_app: claude-code, codex, antigravity or an added app id' },
      known: { type: 'string', description: 'add_coding_app: id of an app found on this computer' },
      name: { type: 'string', description: 'add_coding_app by hand: the app name' },
      file: { type: 'string', description: 'add_coding_app by hand: its memory file name, e.g. QWEN.md' },
      folder: { type: 'string', description: 'add_coding_app by hand: its own folder in the home folder, e.g. .qwen' },
      project_id: { type: 'string' },
      client: { type: 'string', enum: [...BRIDGE_CLIENTS] },
      preview_hash: { type: 'string' },
      registration_id: { type: 'string' },
      enabled: { type: 'boolean' },
    },
    required: ['action'],
  },
  async execute(params: Record<string, unknown>, context?: ToolExecutionContext): Promise<ToolResult> {
    // The owner's approval of this call is the explicit confirm.
    return guarded(context, async (owner, actor) => {
      switch (params.action) {
        case 'apply_files': { const r = await filesApply(owner, params.project_id, { previewHash: params.preview_hash, confirm: true }, actor); return ok(`${r.changes} file(s) written in ${r.folder}.`, r); }
        case 'stop_files': { const r = await setFolder(owner, params.project_id, { filesEnabled: false }, actor); return ok('Managed files are no longer updated for this folder.', r); }
        case 'register': { const r = await registrationApply(owner, params.client, { previewHash: params.preview_hash, confirm: true }, actor); return ok(`girru-memory ${r.registration ? 'registered' : 'already registered'} in ${r.preview.configPath}.`, r); }
        case 'undo_registration': { const r = await registrationUndo(owner, params.registration_id, actor); return ok(`Registration undone (${r.mode}).`, r); }
        case 'set_client': { const r = await setClient(owner, params.client, params.enabled, actor); return ok(`${r.client} is ${r.enabled ? 'on' : 'off'}.`, r); }
        case 'set_backflow': { const r = await setFolder(owner, params.project_id, { backflowEnabled: params.enabled }, actor); return ok(`Back-flow ${r.backflowEnabled ? 'on' : 'off'}.`, r); }
        case 'set_git_exclude': { const r = await setFolder(owner, params.project_id, { gitExclude: params.enabled }, actor); return ok(`Managed files ${r.gitExclude ? 'are hidden from Git (.git/info/exclude)' : 'are no longer added to .git/info/exclude'} for this folder.`, r); }
        case 'set_coding_app': { const apps = setCodingAppOn(params.app_id, params.enabled); return ok(`${String(params.app_id)} is ${params.enabled ? 'on' : 'off'}.`, { apps }); }
        case 'add_coding_app': { const apps = addCodingApp(typeof params.known === 'string' ? { known: params.known } : { name: params.name, file: params.file, folder: params.folder }); return ok('Coding app added; Girru writes every memory into it from the next sync.', { apps }); }
        case 'remove_coding_app': { const apps = removeCodingApp(params.app_id); return ok(`${String(params.app_id)} removed.`, { apps }); }
        case 'rewrite_coding_apps': { const result = await rewriteAllApps(owner); return ok('Every memory written again into every app that is on.', { result, apps: listCodingApps().apps }); }
        case 'backflow_now': { const r = await backflowNow(owner, params.project_id, actor); return ok(`${r.proposed} proposal(s) from ${r.files} file(s); the owner reviews them in Memory.`, r); }
        default: return fail('unknown action');
      }
    });
  },
};
