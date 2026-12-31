/**
 * An update of GenVR's bundled MCP server keeps what the owner decided about its tools.
 *
 * A changed launch gives any other server a new generation: its tools are found again and every
 * grant is given again by the owner. GenVR's bundled server changes its launch with each GenVR
 * version, although both ends are Girru's own hash-pinned files. So when one recorded launch
 * (isManagedGenvrLaunch) moves to the current one (isTrustedBundledLaunch), the valid grants and
 * the owner's own "ask" choices are noted in the same transaction that revokes them, and given
 * back in the transaction that stores the tools found next.
 *
 * Not given back: a tool that is new or gone, a tool that only read before and may change
 * something now, a grant that was no longer valid, a removed agent. Any other server, and any
 * launch the owner edited, still loses its grants.
 */
import { all, dialect, one, run, sql, tableExists, type Step } from '../repositories/sql-steps.js';
import { GENVR_ENV_NAMES, isManagedGenvrLaunch, isTrustedBundledLaunch } from './bundled-genvr.js';
import { currentMcpToolStep, isMcpGrantBoundStep, type RevokedGrant } from './grant-binding.js';
import { parseList, parseObject, type McpServerRow, type McpToolRow } from './store.js';

const KEY = 'mcp.genvr-local.kept-grants';
/** On SQLite app_settings is made on first use (settings-manager.ts); PostgreSQL has it from a migration. */
const APP_SETTINGS_SQL = 'CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)';
interface KeptTool { tool: string; readOnly: boolean; asks: number | null; grants: Array<{ agentId: string; scopes: string | null; by: string | null }> }
/** `on`: it was switched on before the update and is not on again yet. */
interface Kept { serverId: string; on: boolean; tools: KeptTool[] }

const readsOnly = (annotations: string | null): boolean => {
  const hints = parseObject(annotations);
  return hints?.readOnlyHint === true && hints.destructiveHint !== true;
};

/** Is this change of launch an update of the bundled server, from one recorded launch to the current one? */
export function isGenvrUpdate(before: McpServerRow, after: Pick<McpServerRow, 'command' | 'args' | 'env_names' | 'description'>): boolean {
  return isManagedGenvrLaunch(before) && parseList(before.env_names).every(name => GENVR_ENV_NAMES.includes(name))
    && isTrustedBundledLaunch({ ...before, ...after });
}

function* readKept(serverId: string): Step<Kept | null> {
  if (!(yield* tableExists('app_settings'))) return null;
  const row = yield* one<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', KEY);
  try {
    const kept = row ? JSON.parse(row.value) as Kept : null;
    return kept?.serverId === serverId && Array.isArray(kept.tools) ? kept : null;
  } catch { return null; }
}

/** Before the old tools and grants are removed (joins that transaction). Without found tools an earlier note stays. */
export function* keepGenvrGrantsStep(row: McpServerRow): Step<void> {
  const tools: KeptTool[] = [], found = yield* all<McpToolRow>('SELECT * FROM mcp_server_tools WHERE server_id = ?', row.id);
  if (!found.length) return;
  for (const t of found) {
    const grants: KeptTool['grants'] = [];
    for (const g of yield* all<{ agent_id: string; scopes: string | null; granted_by: string | null }>('SELECT agent_id, scopes, granted_by FROM agent_tool_grants WHERE tool_name = ? ORDER BY agent_id', t.registry_name)) {
      if (yield* isMcpGrantBoundStep(g.agent_id, t.registry_name)) grants.push({ agentId: g.agent_id, scopes: g.scopes, by: g.granted_by });
    }
    if (grants.length || t.requires_approval !== null) tools.push({ tool: t.registry_name, readOnly: readsOnly(t.annotations), asks: t.requires_approval, grants });
  }
  if ((yield* dialect()) === 'sqlite') yield* run(APP_SETTINGS_SQL);
  yield* run('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    KEY, JSON.stringify({ serverId: row.id, on: row.enabled === 1, tools } satisfies Kept), Date.now());
}

/** Did an update that was cut off leave the server off, although the owner had it on? */
export async function genvrUpdateLeftOff(serverId: string): Promise<boolean> {
  return (await sql().read(readKept(serverId)))?.on === true;
}
/**
 * Joins the transaction of every switch on or off: from here on the server's state is a decision,
 * never something an unfinished update left behind. The kept grants stay noted.
 */
export function* genvrUpdateSettledStep(serverId: string): Step<void> {
  const kept = yield* readKept(serverId);
  if (kept?.on) yield* run('UPDATE app_settings SET value = ?, updated_at = ? WHERE key = ?', JSON.stringify({ ...kept, on: false }), Date.now(), KEY);
}

/** After the tools of the new version are stored (joins that transaction). Uses the note once. */
export function* restoreGenvrGrantsStep(row: McpServerRow): Step<RevokedGrant[]> {
  if (!isTrustedBundledLaunch(row)) return [];
  const kept = yield* readKept(row.id), given: RevokedGrant[] = [];
  if (!kept) return given;
  for (const old of kept.tools) {
    const now = yield* one<McpToolRow>('SELECT * FROM mcp_server_tools WHERE server_id = ? AND registry_name = ?', row.id, old.tool);
    if (!now) continue;
    // The owner's "ask first" always stays; "do not ask" and the grants only for a tool that does no more than before.
    const riskier = old.readOnly && !readsOnly(now.annotations);
    if (now.requires_approval === null && old.asks !== null && (old.asks === 1 || !riskier)) {
      yield* run('UPDATE mcp_server_tools SET requires_approval = ? WHERE server_id = ? AND registry_name = ?', old.asks, row.id, old.tool);
    }
    const current = yield* currentMcpToolStep(old.tool);
    if (riskier || !current) continue;
    for (const g of old.grants) {
      if (!(yield* one('SELECT id FROM agents_config WHERE id = ?', g.agentId))) continue;
      if (yield* one('SELECT agent_id FROM agent_tool_grants WHERE agent_id = ? AND tool_name = ?', g.agentId, old.tool)) continue;
      yield* run('INSERT INTO agent_tool_grants (agent_id, tool_name, scopes, granted_by) VALUES (?, ?, ?, ?)', g.agentId, old.tool, g.scopes, g.by);
      yield* run('DELETE FROM mcp_grant_bindings WHERE agent_id = ? AND tool_name = ?', g.agentId, old.tool);
      yield* run('INSERT INTO mcp_grant_bindings (agent_id, tool_name, server_id, fingerprint, granted_by) VALUES (?, ?, ?, ?, ?)', g.agentId, old.tool, current.serverId, current.fingerprint, g.by);
      given.push({ agentId: g.agentId, tool: old.tool });
    }
  }
  yield* run('DELETE FROM app_settings WHERE key = ?', KEY);
  return given;
}
