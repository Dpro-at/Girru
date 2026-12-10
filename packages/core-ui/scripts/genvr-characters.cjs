'use strict';
/**
 * AV19 (AVATAR-ONE-02): GenVR's own characters live in Girru's avatar library, so Settings › Avatar and
 * GenVR show the same avatars. Each character imported in GenVR becomes one library folder:
 *
 *   <data>/avatar-library/avatars/own-<first 10 hex of its SHA-256>/
 *     avatar.json   the library manifest (type 3d, own, format GLB, moves)
 *     model.glb     the character as GenVR's importer converted it
 *     genvr.json    GenVR's own metadata (joints, height, rest pose…), read back by GenVR
 *     cover.webp    the portrait GenVR made, when it made one
 *
 * Motions are not avatars and stay in the GenVR host's own folder. Forgetting a character moves its folder to
 * <data>/avatar-library/forgotten/ (nothing is deleted). Characters imported before this change are copied in
 * once; their old files are left where they were.
 */
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto');

const CHARACTER_ID = /^user\.mixamo\.([a-f0-9]{64})\.character$/;
const FOLDER = /^own-[a-f0-9]{10}$/;
const MAX_MODEL = 64 * 1024 * 1024;
const MAX_META = 200000;
const MAX_FOLDERS = 2000;

/** Girru's avatar library folder (the backend's dataPath('avatar-library', 'avatars')). */
function avatarLibraryRoot(env = process.env) {
  if (env.DPRO_GENVR_AVATARS) return path.resolve(env.DPRO_GENVR_AVATARS);
  const data = (env.AGENT_PLAYER_DATA_DIR ?? '').trim();
  return path.join(data ? path.resolve(data) : path.join(process.cwd(), '.data'), 'avatar-library', 'avatars');
}

/** True when a binary glTF has a skin (a skeleton the body can move with). */
function glbHasSkin(data) {
  try {
    if (data.length < 20 || data.readUInt32LE(0) !== 0x46546c67) return false;
    const len = data.readUInt32LE(12);
    if (data.readUInt32LE(16) !== 0x4e4f534a || 20 + len > data.length) return false;
    const gltf = JSON.parse(data.subarray(20, 20 + len).toString('utf8'));
    return Array.isArray(gltf.skins) && gltf.skins.some(s => Array.isArray(s?.joints) && s.joints.length > 0);
  } catch { return false; }
}

const isDir = p => { try { const st = fs.lstatSync(p); return st.isDirectory() && !st.isSymbolicLink(); } catch { return false; } };

function createCharacterLibrary({ root }) {
  const forgottenRoot = path.join(path.dirname(root), 'forgotten');
  const folderOf = id => { const m = CHARACTER_ID.exec(id); return m ? `own-${m[1].slice(0, 10)}` : null; };

  async function readMeta(folder) {
    try {
      const dir = path.join(root, folder);
      if (!FOLDER.test(folder) || !isDir(dir)) return null;
      const st = await fsp.lstat(path.join(dir, 'genvr.json'));
      if (!st.isFile() || st.size > MAX_META) return null;
      const meta = JSON.parse(await fsp.readFile(path.join(dir, 'genvr.json'), 'utf8'));
      return meta && CHARACTER_ID.test(meta.id) && meta.kind === 'character' && folderOf(meta.id) === folder ? meta : null;
    } catch { return null; }
  }

  async function list() {
    let names = [];
    try { names = (await fsp.readdir(root)).filter(n => FOLDER.test(n)).sort().slice(0, MAX_FOLDERS); } catch { return []; }
    const out = [];
    for (const n of names) { const meta = await readMeta(n); if (meta) out.push(meta); }
    return out;
  }

  async function has(id) { const f = folderOf(id); return !!f && (await readMeta(f))?.id === id; }

  async function get(id) {
    const folder = folderOf(id); if (!folder) return null;
    const metadata = await readMeta(folder); if (!metadata || metadata.id !== id) return null;
    const file = path.join(root, folder, 'model.glb');
    const st = await fsp.lstat(file).catch(() => null);
    if (!st || !st.isFile() || st.size > MAX_MODEL) return null;
    return { metadata, data: await fsp.readFile(file) };
  }

  /** Saves a character GenVR converted; false when the same character is already there. */
  async function put(metadata, data) {
    const folder = folderOf(metadata?.id);
    if (!folder || metadata.kind !== 'character' || data.length > MAX_MODEL) throw Object.assign(Error('Invalid character.'), { status: 400 });
    const existing = await readMeta(folder);
    if (existing) { if (existing.id === metadata.id) return false; throw Object.assign(Error('Another avatar already uses this name.'), { status: 409 }); }
    await fsp.mkdir(root, { recursive: true, mode: 0o700 });
    const dest = path.join(root, folder);
    if (fs.existsSync(dest)) throw Object.assign(Error('Another avatar already uses this name.'), { status: 409 });
    const temp = path.join(root, `.${folder}-${crypto.randomUUID()}`);
    await fsp.mkdir(temp, { mode: 0o700 });
    try {
      const moves = (Array.isArray(metadata.joints) && metadata.joints.length > 0) || glbHasSkin(data);
      const manifest = {
        schema: 1, kind: 'avatar', id: folder, type: '3d', name: String(metadata.name).slice(0, 150), own: true, maker: 'you',
        updated: new Date().toISOString().slice(0, 10), framing: 'full-body', format: 'GLB', moves, from: 'genvr',
      };
      await fsp.writeFile(path.join(temp, 'model.glb'), data, { flag: 'wx', mode: 0o600 });
      await fsp.writeFile(path.join(temp, 'genvr.json'), JSON.stringify(metadata), { flag: 'wx', mode: 0o600 });
      const cover = /^data:image\/webp;base64,([A-Za-z0-9+/=]+)$/.exec(metadata.thumbnail ?? '');
      if (cover) await fsp.writeFile(path.join(temp, 'cover.webp'), Buffer.from(cover[1], 'base64'), { flag: 'wx', mode: 0o600 });
      await fsp.writeFile(path.join(temp, 'avatar.json'), JSON.stringify(manifest, null, 1), { flag: 'wx', mode: 0o600 });
      await fsp.rename(temp, dest);
    } catch (e) { await fsp.rm(temp, { recursive: true, force: true }).catch(() => {}); throw e; }
    return true;
  }

  /** Forget: the folder moves out of the library into forgotten/ (kept, not deleted). */
  async function forget(id) {
    const folder = folderOf(id); if (!folder || (await readMeta(folder))?.id !== id) return false;
    await fsp.mkdir(forgottenRoot, { recursive: true, mode: 0o700 });
    await fsp.rename(path.join(root, folder), path.join(forgottenRoot, `${folder}-${Date.now()}`));
    return true;
  }

  /**
   * Copies characters saved by older versions (index entries + <state>/user-library/<id>.glb) into the library,
   * once. Old files stay. Returns how many were copied.
   */
  async function moveIn(assets, fileOf) {
    let copied = 0;
    for (const meta of assets) {
      if (meta?.kind !== 'character' || !CHARACTER_ID.test(meta.id)) continue;
      let data; try { data = await fsp.readFile(fileOf(meta.id)); } catch { continue; }
      if (crypto.createHash('sha256').update(data).digest('hex') !== meta.sha256) continue;
      try { if (await put(meta, data)) copied++; } catch { /* a name clash: leave it in the old place */ }
    }
    return copied;
  }

  return { root, list, has, get, put, forget, moveIn };
}

module.exports = { createCharacterLibrary, avatarLibraryRoot, glbHasSkin };
