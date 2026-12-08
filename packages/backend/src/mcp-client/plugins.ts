/**
 * MCP-ICONS-01 (board MI, Mohamed 2026-12-08): the MCP servers that come inside the plugins
 * Claude Code and Codex installed, with each plugin's own logo and colour.
 *
 * Claude Code: `~/.claude/plugins/installed_plugins.json` names each plugin's folder; a plugin
 * the owner switched off in `~/.claude/settings.json › enabledPlugins` is skipped. Codex: the
 * newest version folder of each plugin in `~/.codex/plugins/cache/<market>/<plugin>/`; a plugin
 * set `enabled = false` in `~/.codex/config.toml` is skipped. In each plugin the servers are in
 * its manifest's `mcpServers` (an object or a file path) or in its `.mcp.json`.
 *
 * Reading never starts a program, never contacts a server and never changes the other app's
 * files. Codex "apps" (`.app.json`, connector ids that only work inside Codex) are not MCP and
 * are not listed (Q-MI-1 recommendation).
 */
import path from 'node:path';
import { discoveryFs, isolatedReadRegularFile } from '../services/discovery-fs.js';
import { redactImportText } from '../memory/import/redact.js';

export const CLAUDE_PLUGIN = 'Claude plugin';
export const CODEX_PLUGIN = 'Codex plugin';
export const isPluginOrigin = (origin: string) => origin === CLAUDE_PLUGIN || origin === CODEX_PLUGIN;

export interface PluginServers {
  origin: typeof CLAUDE_PLUGIN | typeof CODEX_PLUGIN;
  /** `name@market`, the id the app itself uses. */
  pluginId: string;
  pluginName: string;
  version: string | null;
  root: string;
  /** The file the servers were read from (manifest or .mcp.json). */
  file: string;
  servers: Record<string, Record<string, any>>;
  /** The plugin's logo file inside its folder, when it has one. */
  logo: string | null;
  /** The plugin's brand colour (`#rrggbb`), when it has one. */
  color: string | null;
}

const object = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);
const SAFE_SEGMENT = /^[A-Za-z0-9._@+-]{1,128}$/;
const COLOR = /^#[0-9a-f]{6}$/i;
const LOGO_EXT = /\.(png|svg|jpe?g|webp)$/i;
const MAX_PLUGINS = 300;

async function readJson(file: string, root: string, limit = 256 * 1024): Promise<any> {
  const st = await discoveryFs.lstat(file);
  if (!st.isFile()) throw new Error('not a file');
  return JSON.parse((await isolatedReadRegularFile(file, limit, { root })).data.toString('utf8'));
}
async function isDir(p: string): Promise<boolean> { try { const s = await discoveryFs.lstat(p); return s.isDirectory() && !s.isSymbolicLink(); } catch { return false; } }
async function isFile(p: string): Promise<boolean> { try { const s = await discoveryFs.lstat(p); return s.isFile(); } catch { return false; } }

/** A path a manifest names, kept inside the plugin folder. */
function inside(root: string, rel: unknown): string | null {
  if (typeof rel !== 'string' || !rel || rel.length > 300 || path.isAbsolute(rel)) return null;
  const full = path.resolve(root, rel);
  return full.startsWith(root + path.sep) ? full : null;
}

/** Claude writes `${CLAUDE_PLUGIN_ROOT}` where the plugin's own folder goes. */
function withRoot(x: unknown, root: string): unknown {
  if (typeof x === 'string') return x.split('${CLAUDE_PLUGIN_ROOT}').join(root);
  if (Array.isArray(x)) return x.map((v) => withRoot(v, root));
  if (object(x)) return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, withRoot(v, root)]));
  return x;
}

async function pluginIn(origin: PluginServers['origin'], pluginId: string, root: string, home: string): Promise<PluginServers | null> {
  const manifestFile = (await isFile(path.join(root, '.codex-plugin', 'plugin.json'))) ? path.join(root, '.codex-plugin', 'plugin.json')
    : (await isFile(path.join(root, '.claude-plugin', 'plugin.json'))) ? path.join(root, '.claude-plugin', 'plugin.json') : null;
  let manifest: Record<string, any> = {};
  if (manifestFile) try { const m = await readJson(manifestFile, home); if (object(m)) manifest = m; } catch { /* no usable manifest */ }
  let servers: unknown = null, file = manifestFile ?? '';
  if (object(manifest.mcpServers)) servers = manifest.mcpServers;
  else {
    const named = typeof manifest.mcpServers === 'string' ? inside(root, manifest.mcpServers) : null;
    const mcpFile = named ?? path.join(root, '.mcp.json');
    if (await isFile(mcpFile)) try { const j = await readJson(mcpFile, home); servers = object(j?.mcpServers) ? j.mcpServers : j; file = mcpFile; } catch { return null; }
  }
  if (!object(servers) || !Object.keys(servers).length) return null;
  const ui = object(manifest.interface) ? manifest.interface : {};
  let logo: string | null = null;
  for (const rel of [ui.logo, ui.composerIcon, 'assets/logo-small.svg', 'assets/logo.svg', 'assets/icon.png', 'assets/logo.png']) {
    const f = inside(root, rel);
    if (f && LOGO_EXT.test(f) && await isFile(f)) { logo = f; break; }
  }
  const nameRaw = typeof ui.displayName === 'string' ? ui.displayName : typeof manifest.name === 'string' ? manifest.name : pluginId.split('@')[0];
  return {
    origin, pluginId, pluginName: redactImportText(nameRaw).text.slice(0, 80), root, file,
    version: typeof manifest.version === 'string' ? manifest.version.slice(0, 40) : null,
    servers: Object.fromEntries(Object.entries(withRoot(servers, root) as Record<string, unknown>).filter(([, v]) => object(v)).slice(0, 20)) as PluginServers['servers'],
    logo, color: typeof ui.brandColor === 'string' && COLOR.test(ui.brandColor) ? ui.brandColor : null,
  };
}

/** Claude Code's installed plugins that are on. */
async function claudePlugins(home: string): Promise<PluginServers[]> {
  const base = path.join(home, '.claude', 'plugins');
  let installed: any; try { installed = await readJson(path.join(base, 'installed_plugins.json'), home, 1024 * 1024); } catch { return []; }
  let off = new Set<string>();
  try { const s = await readJson(path.join(home, '.claude', 'settings.json'), home); if (object(s?.enabledPlugins)) off = new Set(Object.entries(s.enabledPlugins).filter(([, v]) => v === false).map(([k]) => k)); } catch { /* none switched off */ }
  const plugins = object(installed?.plugins) ? installed.plugins : {};
  const out: PluginServers[] = [];
  for (const [id, entries] of Object.entries(plugins).slice(0, MAX_PLUGINS)) {
    if (off.has(id)) continue;
    const entry = (Array.isArray(entries) ? entries : [entries]).find((e) => object(e) && typeof e.installPath === 'string');
    const root = entry ? await discoveryFs.realpath(path.resolve(entry.installPath)).catch(() => null) : null;
    if (!root || !root.startsWith(base + path.sep) || !(await isDir(root))) continue;
    const p = await pluginIn(CLAUDE_PLUGIN, id, root, home).catch(() => null);
    if (p) out.push(p);
  }
  return out;
}

/** `[plugins."name@market"] enabled = false` in Codex's config. */
async function codexOff(home: string): Promise<Set<string>> {
  const out = new Set<string>();
  let text = '';
  try { text = (await isolatedReadRegularFile(path.join(home, '.codex', 'config.toml'), 1024 * 1024, { root: home })).data.toString('utf8'); } catch { return out; }
  let current: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const head = /^\[plugins\."([^"]+)"\]/.exec(line);
    if (line.startsWith('[')) { current = head ? head[1] : null; continue; }
    if (current && /^enabled\s*=\s*false\b/.test(line)) out.add(current);
  }
  return out;
}

/** Codex's installed plugins: the newest version folder of each, unless switched off. */
async function codexPlugins(home: string): Promise<PluginServers[]> {
  const cache = path.join(home, '.codex', 'plugins', 'cache');
  const off = await codexOff(home);
  const out: PluginServers[] = [];
  let markets: string[] = [];
  try { markets = (await discoveryFs.readdir(cache)).filter((m) => SAFE_SEGMENT.test(m) && !m.startsWith('.')); } catch { return out; }
  for (const market of markets.slice(0, 40)) {
    let names: string[] = [];
    try { names = (await discoveryFs.readdir(path.join(cache, market))).filter((n) => SAFE_SEGMENT.test(n) && !n.startsWith('.')); } catch { continue; }
    for (const name of names.slice(0, MAX_PLUGINS)) {
      if (out.length >= MAX_PLUGINS) return out;
      const id = `${name}@${market}`;
      if (off.has(id)) continue;
      const dir = path.join(cache, market, name);
      let versions: { v: string; t: number }[] = [];
      try {
        for (const v of (await discoveryFs.readdir(dir)).filter((x) => SAFE_SEGMENT.test(x) && !x.startsWith('.')).slice(0, 50)) {
          const s = await discoveryFs.lstat(path.join(dir, v)).catch(() => null);
          if (s?.isDirectory() && !s.isSymbolicLink()) versions.push({ v, t: s.mtimeMs });
        }
      } catch { continue; }
      versions = versions.sort((a, b) => b.t - a.t);
      if (!versions.length) continue;
      const p = await pluginIn(CODEX_PLUGIN, id, path.join(dir, versions[0].v), home).catch(() => null);
      if (p) out.push(p);
    }
  }
  return out;
}

/** Every installed, switched-on plugin of Claude Code and Codex that brings MCP servers. */
export async function pluginServers(home: string): Promise<PluginServers[]> {
  let real = home;
  try { real = await discoveryFs.realpath(home); } catch { return []; }
  const [claude, codex] = await Promise.all([claudePlugins(real).catch(() => []), codexPlugins(real).catch(() => [])]);
  return [...claude, ...codex];
}

/**
 * A plugin entry in the shape the import checks know. Keys that only describe how the other app
 * shows or approves tools are dropped; tracking-only query parameters (`client`, `utm_*`) are
 * taken off the address. A server the app keeps off (`enabled: false`) is not offered.
 */
export function adaptPluginEntry(raw: Record<string, any>): Record<string, any> | null {
  if (raw.enabled === false) return null;
  const { enabled: _e, tools: _t, default_tools_approval_mode: _d, omit_tools_from: _o, enabled_tools: _en, disabled_tools: _dis, description: _de, extensions: _x, ...rest } = raw;
  if (typeof rest.url === 'string') {
    try {
      const u = new URL(rest.url);
      for (const k of [...u.searchParams.keys()]) if (k === 'client' || /^utm_[a-z]+$/.test(k)) u.searchParams.delete(k);
      rest.url = u.toString();
    } catch { /* the import checks refuse it */ }
  }
  return rest;
}
