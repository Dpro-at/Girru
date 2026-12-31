/**
 * GenVR's own local MCP server ships with Girru and is on by default (Mohamed, 2026-11-04).
 *
 * Other stdio MCP servers start host processes and stay behind AGENT_EXEC_TOOLS. This one is
 * trusted without that switch, but only in its exact bundled form: Girru's own Node, the pinned
 * entry inside the app (its bytes are checked by hash when Node loads it), under the name
 * genvr-local, with no environment beyond its two folders. Any other command, arguments or
 * environment is an ordinary stdio server again. The owner's launch approval, the per-agent tool
 * grants and the approvals for tools that change things are unchanged.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinnedEntryArgs } from './pinned-entry.js';
import type { McpServerRow } from './store.js';
import { PIN } from '../config/genvr-runtime-path.cjs';
import { genvrRuntimesRoot, genvrRuntime } from '../config/genvr-runtime.js';

export const GENVR_MCP_NAME = 'genvr-local';
export const GENVR_MCP_DESCRIPTION = 'Bundled GenVR local authoring';
export const GENVR_PACKAGE_HASH = PIN.entrySha256;
/**
 * The MCP entry of every GenVR version Girru has pinned. An installation that still points at one
 * of them is moved to the current entry; a fingerprint that is not listed here is never touched.
 * Add the new fingerprint whenever the pin in genvr-runtime-path.cjs changes (a test checks it).
 */
export const GENVR_ENTRY_HASHES: readonly string[] = Object.freeze([
  '4d209c9e8fc7028ed5dbcba8b0d38c59a299f433afc3bb69af7d3f75d80afbab',
  '9a77a9669d5a220583f1937bb7b24adb9aebbe63c4fb50171a22f13441e8fb5b', // preview.17
  '34d0abf58aab383be1ca10eb8889f82e6e950d444feb7175dae9b3fbc37faecc', // preview.18
  'c7aeb9c49089b871e60a7b6471c8bba828df6f337faf24227f865370b6ecec67', // preview.19
  '050b0de3dba2ad8482ea9146c05eda22706aeb08d1c9b2991007a069b23e2ac6', // preview.20
  '80c5a4d6e7d876c53c13980a5fb0c303558e3471186dba1230e438c3689051b5', // preview.21
  '3deb372f59c024eb37528c6d6cd9af95381749161977c6c93feba54097344d90', // preview.22
  '384f1ded7636162e7ee9158a3c6ddf627306cfc0d1d10f792cef007e2f608dbc', // preview.23
  '3674179a576b7b772a0ad28e7680037cc27eb92c89a6513bb45e5f297ce53d5a', // preview.24
  '7738bb16a256d1f625739cf293c2f4b768b2f25d1f8a792657d921e54cae97a2', // preview.25
  '0eebc994b112014ff106bfbf53c7f186d8070572f30b674af4503776f9cfeadd', // preview.26
  '94b7b2adb1072e66a3d873f39f0596db9c8d8d4e6f5a6a86f4f2392769d089de', // preview.27
  '1843dd63ab01f8bacfe959c19f6405df6310bea9588c57dddab80a58169589a6', // preview.28
  '6b72c81d72d8b3f7ebb4959e618d1494af52d14dbd4d0947c77aa840395ec056', // preview.29
  // Local trial builds, never released: replace all five with the released entry when the next GenVR version is pinned.
  '5f46b059fa85dc7a3cf0e61d0d3b0ad0e9e26a10b4780d9ff04feb407e2a979d',
  'cd8b7f6d710625e3aa6d626d8ec54b4d7c6429d7bd701b4c3e7f491c991084ea',
  '293b97d8821554a5e795325faace0dfab77e373707680ac4a4edcba8448e9785',
  '232021474bf1d94e61f903f75608a3fbcc555becccf0b1fbb2049c501cc407ea',
  '6db72bf288f0ae65072ea73d4b74b4c3c954baf047f4311c1c3347f42ed321ea',
]);
/**
 * What the bundled GenVR tools may do without a question (owner decision, 2026-12-27). Anything not
 * listed here asks: publishing, sharing, accounts, voices, uploads, characters, films, recording,
 * scripts, and creating or opening other worlds.
 */
/** Only reads. Listed by name because the pinned package does not mark all of them as read-only itself. */
export const GENVR_READ_TOOLS: ReadonlySet<string> = new Set([
  'get_world_summary', 'get_game', 'search_catalog', 'list_library', 'get_resource_controls', 'get_script_api',
  'get_scripts', 'get_script_logs', 'list_capture_sessions', 'get_capture',
]);
/** Changes only the place that is open in the Studio, always as a step that Undo takes back. */
export const GENVR_BUILD_TOOLS: ReadonlySet<string> = new Set([
  'place_item', 'place_items', 'place_picture', 'scatter_items', 'move_item', 'remove_items', 'set_item_look', 'name_items', 'group_items',
  'ungroup_items', 'set_item_flags', 'settle_items', 'lock_items', 'set_resource_params', 'build_platforms', 'build_house',
  'draw_wall', 'add_opening', 'draw_road', 'pave_area', 'add_water', 'draw_river', 'edit_river', 'remove_parts', 'set_sea',
  'set_water_look', 'sculpt_terrain', 'paint_terrain', 'set_ground_heights', 'paint_ground_rule', 'cover_ground', 'make_world',
  'fill_blocks', 'block_line', 'block_floor', 'dig_blocks', 'set_sky', 'set_weather', 'set_lights', 'set_spawn', 'set_style',
  'set_game', 'set_rules', 'set_zone', 'set_travel', 'set_ride', 'set_agent_spots', 'change_building', 'set_story', 'world_history',
]);
export const GENVR_ENV_NAMES: readonly string[] = Object.freeze(['GENVR_STUDIO_CONNECTION', 'GENVR_WORLD_DIR', 'GENVR_PICTURE_DIR']);

/** The bundled GenVR MCP entry inside this app. */
export const genvrMcpEntry = () => {
  const runtime = genvrRuntime();
  return runtime ? path.join(runtime.packageDir, 'dist/mcp.js') : fileURLToPath(new URL('../../../core-ui/vendor/genvr/package/dist/mcp.js', import.meta.url));
};
/** The one launch that is trusted: Girru's Node with the hash-pinned bundled entry. */
export const genvrLaunch = () => ({ command: process.execPath, args: pinnedEntryArgs(genvrMcpEntry(), GENVR_PACKAGE_HASH) });

const list = (raw: string | null): unknown[] => { try { const v = JSON.parse(raw ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

/** True only for the exact bundled GenVR launch (see above); never for anything an owner or agent edited. */
export function isTrustedBundledLaunch(row: Pick<McpServerRow, 'name' | 'transport' | 'command' | 'args' | 'env_names' | 'description'>): boolean {
  if (row.name !== GENVR_MCP_NAME || row.transport !== 'stdio' || row.description !== GENVR_MCP_DESCRIPTION) return false;
  const launch = genvrLaunch();
  if (row.command !== launch.command || !path.isAbsolute(launch.command)) return false;
  if (JSON.stringify(list(row.args)) !== JSON.stringify(launch.args)) return false;
  const names = list(row.env_names);
  return names.length <= GENVR_ENV_NAMES.length && names.every(name => typeof name === 'string' && GENVR_ENV_NAMES.includes(name));
}

/** Recognise only Girru-managed historical launches, never an arbitrary matching filename. */
export function isManagedGenvrLaunch(row: Pick<McpServerRow, 'name' | 'transport' | 'command' | 'args' | 'description'>): boolean {
  if(row.name!==GENVR_MCP_NAME||row.description!==GENVR_MCP_DESCRIPTION||row.transport!=='stdio'||!row.command||!path.isAbsolute(row.command))return false;
  const args=list(row.args),file=args.at(-1);
  if(typeof file!=='string'||!path.isAbsolute(file)||path.normalize(file)!==file)return false;
  const bundled=/(?:^|[\\/])core-ui[\\/]vendor[\\/]genvr[\\/]package[\\/]dist[\\/]mcp\.js$/.test(file);
  const relative=path.relative(path.join(genvrRuntimesRoot(),'genvr'),file).split(path.sep).join('/');
  const cached=/^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[0-9A-Za-z.-]{1,40})?-[a-f0-9]{8}\/package\/dist\/mcp\.js$/.test(relative);
  if(!bundled&&!cached)return false;
  if(bundled&&args.length===1)return true;
  return [GENVR_PACKAGE_HASH,...GENVR_ENTRY_HASHES].some(hash=>JSON.stringify(args)===JSON.stringify(pinnedEntryArgs(file,hash)));
}
