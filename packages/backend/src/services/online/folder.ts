/**
 * REMOTE-DB-01: the owner's server is only a folder. This is the small set of file
 * steps the online workspace needs, over SFTP (the real server) or a local folder
 * (tests, and a mounted drive). Paths are relative to the online folder's root and
 * checked, so nothing outside it is touched.
 *
 *   full/            the locked full copy (a new computer starts from it)
 *   changes/<id>/    each computer writes only its own folder, one file per batch
 *   computers.json   locked list of the computers that keep this workspace
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SftpSession } from '../net/sftp-client.js';

export interface OnlineFolder {
  put(rel: string, data: Buffer): Promise<void>;
  /** null when the file is not there. */
  get(rel: string): Promise<Buffer | null>;
  /** Names in a folder; empty when the folder is not there. */
  list(rel: string): Promise<string[]>;
  remove(rel: string): Promise<void>;
  close(): Promise<void>;
}

const PART = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
export function cleanRel(rel: string): string {
  const parts = rel.split('/').filter(Boolean);
  if (!parts.length || parts.some(p => !PART.test(p) || p.includes('..'))) throw new Error('online_bad_path');
  return parts.join('/');
}

/** A folder on this computer (tests; a mounted network drive). */
export function localFolder(root: string): OnlineFolder {
  const abs = (rel: string) => path.join(root, cleanRel(rel));
  return {
    async put(rel, data) {
      const file = abs(rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.part';
      fs.writeFileSync(tmp, data, { mode: 0o600 });
      fs.renameSync(tmp, file);
    },
    async get(rel) { try { return fs.readFileSync(abs(rel)); } catch { return null; } },
    async list(rel) { try { return fs.readdirSync(abs(rel)).filter(n => !n.endsWith('.part')); } catch { return []; } },
    async remove(rel) { fs.rmSync(abs(rel), { force: true }); },
    async close() { /* nothing open */ },
  };
}

/**
 * A folder on the owner's server over one open SFTP session. ssh2 moves files
 * through local files, so each step uses a private temporary file.
 */
export function sftpFolder(session: SftpSession, baseDir: string): OnlineFolder {
  const base = baseDir.replace(/\/+$/, '');
  const remote = (rel: string) => (base ? base + '/' : '') + cleanRel(rel);
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-online-'));
  let n = 0;
  const tmp = () => path.join(staging, String(++n));
  return {
    async put(rel, data) {
      const r = remote(rel);
      await session.mkdirp(r.slice(0, r.lastIndexOf('/')) || '/');
      const f = tmp();
      fs.writeFileSync(f, data, { mode: 0o600 });
      try { await session.put(r, f); } finally { fs.rmSync(f, { force: true }); }
    },
    async get(rel) {
      const f = tmp();
      try { await session.get(remote(rel), f); return fs.readFileSync(f); } catch { return null; } finally { fs.rmSync(f, { force: true }); }
    },
    async list(rel) { try { return await session.list(remote(rel)); } catch { return []; } },
    async remove(rel) { try { await session.remove(remote(rel)); } catch { /* already gone */ } },
    async close() { fs.rmSync(staging, { recursive: true, force: true }); await session.close(); },
  };
}
