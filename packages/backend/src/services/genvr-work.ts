/** Makes a GenVR work with the verified runtime and saves it; used by the GenVR routes and Live Wallpapers. */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { genvrRuntime } from '../config/genvr-runtime.js';
import { one, run, type Step } from '../repositories/sql-steps.js';

export const GENVR_DOCUMENT_BYTES = 64 * 1024 * 1024;
export interface WorkMaker { createWork: (input: unknown, sources?: unknown[]) => any; FILM_LOOKS: { id: string; group: string; name: string }[] }
/** The work maker and the film looks are read from the verified runtime and checked against its manifest; null without GenVR. */
export async function workMaker(): Promise<WorkMaker | null> {
  const runtime = genvrRuntime(); if (!runtime) return null;
  const file = path.join(runtime.packageDir, 'dist', 'studio-project.js'), expected = (runtime.manifest.files as Record<string, string>)['dist/studio-project.js'];
  if (!expected || createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== expected) return null;
  const sdk = await import(pathToFileURL(file).href); return typeof sdk.createWork === 'function' && Array.isArray(sdk.FILM_LOOKS) ? sdk : null;
}
export function* insertWork(owner: string, project: Record<string, any>): Step<void> {
  const document = JSON.stringify(project); if (Buffer.byteLength(document) > GENVR_DOCUMENT_BYTES || typeof project.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(project.id)) throw new TypeError();
  const count = yield* one<{ total: number }>('SELECT COUNT(*) AS total FROM genvr_projects WHERE user_id=?', owner); if ((count?.total ?? 0) >= 1000) throw new TypeError();
  yield* run('INSERT INTO genvr_projects(user_id,id,title,document,revision,updated_at) VALUES(?,?,?,?,1,?)', owner, project.id, project.title, document, new Date().toISOString());
}
