'use strict';
/**
 * Recordings of a GenVR film as files in the work's own folder (<work>/recordings/<id>.webm …), so a long film or a
 * series does not have to fit in the window's storage. The folder of a work is only what Girru's backend answered
 * when the owner opened it, never what the page says.
 */
const fsp = require('node:fs/promises'), path = require('node:path'), fs = require('node:fs'), crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');

const WORK = /^[A-Za-z0-9_-]{1,100}$/, ID = /^[A-Za-z0-9_-]{1,100}$/;
/** One recording; the page sends it in pieces, so no request is long. */
const MAX_RECORDING = 2 * 1024 * 1024 * 1024, MAX_PIECE = 32 * 1024 * 1024, KEEP_FREE = 1024 * 1024 * 1024;
const TYPES = { 'video/webm': 'webm', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'audio/webm': 'weba', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const TYPE_OF = { webm: 'video/webm', mp4: 'video/mp4', mov: 'video/quicktime', weba: 'audio/webm', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', bin: 'application/octet-stream' };
const problem = (status, message, code) => Object.assign(Error(message), { status, code });

function createRecordings() {
  const folders = new Map();
  /** Called with the backend's own answer to "open this work". */
  function opened(project, folder) {
    if (!WORK.test(project) || typeof folder !== 'string' || !path.isAbsolute(folder)) return;
    folders.delete(project); folders.set(project, folder); if (folders.size > 200) folders.delete(folders.keys().next().value);
  }
  async function place(project, make) {
    if (typeof project !== 'string' || !WORK.test(project)) throw problem(400, 'Invalid work.');
    const folder = folders.get(project); if (!folder) throw problem(409, 'This work is not open yet.', 'not_open');
    const real = await fsp.realpath(folder).catch(() => { throw problem(409, 'The folder of this work is missing.', 'folder_missing'); }), dir = path.join(real, 'recordings');
    if (make) await fsp.mkdir(dir, { mode: 0o700 }).catch(e => { if (e.code !== 'EEXIST') throw e; });
    const st = await fsp.lstat(dir).catch(() => null);
    if (!st) return null;
    if (!st.isDirectory()) throw problem(409, 'The recordings folder is not a folder.');
    return dir;
  }
  const good = id => { if (typeof id !== 'string' || !ID.test(id)) throw problem(400, 'Invalid recording.'); return id; };
  /** Finished files only: <id>.<ending>. */
  async function files(dir) {
    const out = new Map(); if (!dir) return out;
    for (const e of await fsp.readdir(dir, { withFileTypes: true })) { const m = e.isFile() && /^([A-Za-z0-9_-]{1,100})\.([a-z0-9]{2,4})$/.exec(e.name); if (m && TYPE_OF[m[2]]) out.set(m[1], { file: path.join(dir, e.name), type: TYPE_OF[m[2]] }); }
    return out;
  }
  async function put({ project, id, type, upload, offset, size }, data) {
    good(id);
    if (typeof upload !== 'string' || !/^[a-f0-9-]{36}$/.test(upload) || !Number.isSafeInteger(size) || size < 1 || !Number.isSafeInteger(offset) || offset < 0 || offset + data.length > size || !data.length) throw problem(400, 'Invalid recording piece.');
    if (size > MAX_RECORDING) throw problem(413, 'One recording can be 2 GB at most.');
    const dir = await place(project, true), ending = TYPES[String(type ?? '').split(';')[0].trim().toLowerCase()] ?? 'bin', temp = path.join(dir, `.${id}.${upload}.part`);
    if ((await files(dir)).has(id)) return { ok: true, done: true };
    if (offset === 0) {
      const disk = await fsp.statfs(dir).catch(() => null);
      if (disk && disk.bavail * disk.bsize < size + KEEP_FREE) throw problem(507, 'There is not enough free space on this computer.');
      await sweep(dir);
    }
    const handle = await fsp.open(temp, offset === 0 ? 'wx' : fs.constants.O_WRONLY | (fs.constants.O_NOFOLLOW ?? 0), 0o600);
    try {
      if ((await handle.stat()).size !== offset) throw problem(409, 'The pieces of this recording are out of order.');
      await handle.write(data, 0, data.length, offset);
      if (offset + data.length === size) await handle.sync();
    } finally { await handle.close(); }
    if (offset + data.length < size) return { ok: true, done: false };
    await fsp.rename(temp, path.join(dir, `${id}.${ending}`)); return { ok: true, done: true };
  }
  /** Pieces of an upload that never ended go after a day. */
  async function sweep(dir) {
    for (const name of await fsp.readdir(dir)) { if (!/^\.[A-Za-z0-9_-]{1,100}\.[a-f0-9-]{36}\.part$/.test(name)) continue;
      const file = path.join(dir, name), st = await fsp.lstat(file).catch(() => null); if (st?.isFile() && Date.now() - st.mtimeMs > 24 * 60 * 60 * 1000) await fsp.rm(file, { force: true }); }
  }
  async function get({ project, id }, res) {
    const found = (await files(await place(project))).get(good(id)); if (!found) throw problem(404, 'Not found.');
    const { size } = await fsp.stat(found.file);
    res.writeHead(200, { 'Content-Type': found.type, 'Content-Length': size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    await pipeline(fs.createReadStream(found.file), res);
  }
  const list = async ({ project }) => ({ ids: [...(await files(await place(project))).keys()] });
  async function remove({ project, id }) { const found = (await files(await place(project))).get(good(id)); if (found) await fsp.rm(found.file); return { ok: true }; }
  return { opened, put, get, list, remove };
}
module.exports = { createRecordings, MAX_PIECE };
