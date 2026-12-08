/**
 * MCP-ICONS-01 (board MI): the real picture of each MCP connection, kept as a file in Girru's own
 * data folder. First that exists wins:
 *   1. plugin — the logo file of the Claude Code / Codex plugin the connection came in;
 *   2. server — the icon the server sends when Girru connects (MCP `serverInfo.icons`);
 *   3. site   — the website icon of the server's own address, read once after it is turned on.
 * Without one the UI keeps Girru's built-in mark or the letter tile (in the plugin's colour).
 *
 * Files are named by their content hash. An SVG with scripts, event handlers, outside links or
 * embedded HTML is refused. Only PNG, SVG, JPEG, WebP and ICO up to 2 MB are kept.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { q } from '../repositories/sql-steps.js';
import { dataPath } from '../config/data-root.js';
import { isolatedReadRegularFile } from '../services/discovery-fs.js';

export type IconSource = 'plugin' | 'server' | 'site';
const RANK: Record<IconSource, number> = { plugin: 3, server: 2, site: 1 };
const TYPES: Record<string, string> = { png: 'image/png', svg: 'image/svg+xml', jpg: 'image/jpeg', webp: 'image/webp', ico: 'image/x-icon' };
const ID = /^[a-f0-9]{64}\.(png|svg|jpg|webp|ico)$/;
export const MAX_ICON_BYTES = 2 * 1024 * 1024;

const dir = () => dataPath('mcp-icons');

let ready: Promise<void> | undefined;
function init() {
  return ready ??= q.run(`CREATE TABLE IF NOT EXISTS mcp_server_icons (server_id TEXT PRIMARY KEY, icon TEXT, color TEXT, source TEXT NOT NULL, updated_at TEXT NOT NULL)`)
    .then(() => undefined).catch((e) => { ready = undefined; throw e; });
}

/** The kind of picture these bytes are, or null when it is not one Girru keeps. */
export function iconKind(bytes: Buffer): keyof typeof TYPES | null {
  if (bytes.length < 8 || bytes.length > MAX_ICON_BYTES) return null;
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) return 'ico';
  const text = bytes.subarray(0, 4096).toString('utf8').replace(/^﻿/, '').trimStart();
  if (startsWithSvg(text)) return safeSvg(bytes.toString('utf8')) ? 'svg' : null;
  return null;
}

/** An optional XML declaration and comments, then <svg: read with indexOf (linear time, no backtracking). */
function startsWithSvg(text: string): boolean {
  let t = text;
  if (t.startsWith('<?xml')) { const end = t.indexOf('>'); if (end < 0) return false; t = t.slice(end + 1).trimStart(); }
  while (t.startsWith('<!--')) { const end = t.indexOf('-->', 4); if (end < 0) return false; t = t.slice(end + 3).trimStart(); }
  return /^<svg[\s>]/i.test(t);
}

/** No scripts, handlers, outside references, embedded HTML or entities. */
export function safeSvg(text: string): boolean {
  return !/<script|<foreignObject|<iframe|<object|<embed|<!ENTITY|<!DOCTYPE|\son[a-z]+\s*=|javascript:|(?:xlink:)?href\s*=\s*["'](?!#)|url\(\s*["']?(?!#)|@import/i.test(text);
}

/** Keep these bytes as an icon file; returns its id, or null when they are not a picture Girru keeps. */
export function keepIconBytes(bytes: Buffer): string | null {
  const kind = iconKind(bytes);
  if (!kind) return null;
  const id = `${createHash('sha256').update(bytes).digest('hex')}.${kind}`;
  const file = path.join(dir(), id);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dir(), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, bytes, { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  return id;
}

/** Keep a logo file from another app's folder (read inside `root`, never following links). */
export async function keepIconFile(file: string, root: string): Promise<string | null> {
  try { return keepIconBytes((await isolatedReadRegularFile(file, MAX_ICON_BYTES, { root })).data); } catch { return null; }
}

/** The picture of an icon id, for the UI. */
export function readIcon(id: string): { type: string; data: string } | null {
  if (!ID.test(id)) return null;
  try {
    const bytes = fs.readFileSync(path.join(dir(), id));
    const kind = id.split('.').pop()!;
    if (kind === 'svg' && !safeSvg(bytes.toString('utf8'))) return null;
    return { type: TYPES[kind], data: bytes.toString('base64') };
  } catch { return null; }
}

export interface ServerIcon { icon: string | null; color: string | null; source: IconSource }

/** Record a server's picture; a picture from a better source is never replaced by a weaker one. */
export async function setServerIcon(serverId: string, next: { icon: string | null; color?: string | null; source: IconSource }): Promise<boolean> {
  await init();
  if (!next.icon && !next.color) return false;
  const now = await q.one<{ icon: string | null; color: string | null; source: IconSource }>('SELECT icon, color, source FROM mcp_server_icons WHERE server_id = ?', serverId);
  if (now && now.icon && RANK[now.source] > RANK[next.source]) {
    if (!now.color && next.color) await q.run('UPDATE mcp_server_icons SET color = ? WHERE server_id = ?', next.color, serverId);
    return false;
  }
  if (now && now.icon === next.icon && now.source === next.source && (!next.color || now.color === next.color)) return false;
  await q.run(`INSERT INTO mcp_server_icons (server_id, icon, color, source, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(server_id) DO UPDATE SET icon = COALESCE(excluded.icon, mcp_server_icons.icon), color = COALESCE(excluded.color, mcp_server_icons.color), source = excluded.source, updated_at = excluded.updated_at`,
  serverId, next.icon, next.color ?? null, next.source, new Date().toISOString());
  return true;
}

export async function serverIcon(serverId: string): Promise<ServerIcon | null> {
  await init();
  return (await q.one<ServerIcon>('SELECT icon, color, source FROM mcp_server_icons WHERE server_id = ?', serverId)) ?? null;
}

export async function serverIcons(): Promise<Map<string, ServerIcon>> {
  await init();
  return new Map((await q.all<ServerIcon & { server_id: string }>('SELECT server_id, icon, color, source FROM mcp_server_icons')).map((r) => [r.server_id, { icon: r.icon, color: r.color, source: r.source }]));
}

export async function forgetServerIcon(serverId: string): Promise<void> {
  await init();
  await q.run('DELETE FROM mcp_server_icons WHERE server_id = ?', serverId);
}
