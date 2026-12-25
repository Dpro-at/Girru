'use strict';
/**
 * AV19 (AVATAR-ONE-02): GenVR's own characters live in Girru's avatar library, so Settings › Avatar and
 * GenVR show the same avatars. Each character is one library folder:
 *
 *   <data>/avatar-library/avatars/own-<hex>/
 *     avatar.json   the library manifest (type 3d, own, format, moves)
 *     genvr.json    GenVR's own metadata (joints, height, rest pose…), read back by GenVR
 *     model.glb     the character (imported in GenVR: GenVR's converted file)
 *     genvr.glb     only for a file uploaded in Settings: GenVR's converted copy; model.* stays the original
 *     cover.webp    the portrait GenVR made, when it made one
 *
 * A character imported in GenVR gets the folder own-<first 10 hex of its SHA-256>. A 3D file uploaded in Settings
 * keeps its own folder; GenVR converts it once (waiting/waitingFile) and saves genvr.json + genvr.glb next to it.
 * Motions are not avatars and stay in the GenVR host's own folder. Forget moves the folder to
 * <data>/avatar-library/forgotten/ (nothing is deleted); restore brings the newest copy back (the Undo).
 * Characters imported before this change are copied in once; their old files are left where they were.
 *
 * A character made in GenVR's avatar editor is a recipe (body, face, colours…), not a file. Save puts it in
 * its own folder (avatar.json with format GenVR, recipe.json, cover.webp); saving the same character again
 * keeps the previous recipe in versions/<ms>/ and Undo brings it back (a first save's Undo forgets the folder).
 */
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto');

const CHARACTER_ID = /^user\.(?:mixamo|file)\.([a-f0-9]{64})\.character$/;
const FOLDER = /^own-[a-f0-9]{10}$/;
const MAX_MODEL = 256 * 1024 * 1024; // a 250 MB upload and GenVR's converted copy of it (GenVR's import cap)
const MAX_META = 200000;
const MAX_FOLDERS = 2000;
const MAX_FACE = 200 * 1024;
const MAX_COVER = MAX_META;
const MAX_FACES = 120;
const MAX_PEOPLE = 200;
const MAX_RECIPE = 64 * 1024;
const MAX_RECIPES = 200;
const MAX_VERSIONS = 30;
const VERSION = /^\d{13}$/;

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
/** Reads a regular file of at most `max` bytes through one descriptor (no symlink, no check-then-read gap). */
async function readSmall(file, max) {
  const fh = await fsp.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0)).catch(() => null);
  if (!fh) return null;
  try {
    const st = await fh.stat();
    if (!st.isFile() || st.size > max) return null;
    const data = await fh.readFile();
    return data.length > max ? null : data;
  } catch { return null; } finally { await fh.close().catch(() => {}); }
}
const textOf = v => typeof v === 'string' ? v : v && typeof v === 'object' && typeof v.en === 'string' ? v.en : '';
const fail = (status, message) => Object.assign(Error(message), { status });
/** The model bytes must hash to the SHA-256 named in the character id. */
const hashMatches = (id, data) => { const m = CHARACTER_ID.exec(id); return !!m && Buffer.isBuffer(data) && crypto.createHash('sha256').update(data).digest('hex') === m[1]; };
/** GenVR's metadata as stored JSON, or null when it is too large to be read back. */
const metaText = metadata => { const text = JSON.stringify(metadata); return Buffer.byteLength(text) <= MAX_META ? text : null; };
/** A portrait from a data URL: a RIFF/WEBP image within the size limit, else null (no cover is saved). */
function coverOf(thumbnail) {
  const m = typeof thumbnail === 'string' && thumbnail.length <= MAX_META ? /^data:image\/webp;base64,([A-Za-z0-9+/=]+)$/.exec(thumbnail) : null;
  if (!m) return null;
  const data = Buffer.from(m[1], 'base64');
  if (data.length < 4 || data.length > MAX_COVER || data.toString('latin1', 0, 4) !== 'RIFF') return null;
  return data.length < 12 || data.toString('latin1', 8, 12) === 'WEBP' ? data : null;
}

function createCharacterLibrary({ root }) {
  const forgottenRoot = path.join(path.dirname(root), 'forgotten');
  const ownFolder = id => { const m = CHARACTER_ID.exec(id); return m ? `own-${m[1].slice(0, 10)}` : null; };

  async function manifest(dir) {
    try { const raw = await readSmall(path.join(dir, 'avatar.json'), 65536); return raw ? JSON.parse(raw.toString('utf8')) : null; } catch { return null; }
  }
  /** GenVR's metadata of one folder, when its folder and links agree. */
  async function metaIn(dir, folder) {
    try {
      if (!FOLDER.test(folder) || !isDir(dir)) return null;
      const raw = await readSmall(path.join(dir, 'genvr.json'), MAX_META); if (!raw) return null;
      const meta = JSON.parse(raw.toString('utf8'));
      if (!meta || !CHARACTER_ID.test(meta.id) || meta.kind !== 'character') return null;
      return (meta.avatar === undefined ? ownFolder(meta.id) === folder : meta.avatar === folder) ? meta : null;
    } catch { return null; }
  }
  async function folders() {
    try { return (await fsp.readdir(root)).filter(n => FOLDER.test(n)).sort().slice(0, MAX_FOLDERS); } catch { return []; }
  }
  /** id → folder; a character from GenVR sits at its own name, a converted Settings upload at the upload's folder. */
  async function find(id) {
    if (!CHARACTER_ID.test(id)) return null;
    const direct = ownFolder(id);
    const atDirect = await metaIn(path.join(root, direct), direct);
    if (atDirect?.id === id) return { folder: direct, meta: atDirect };
    for (const n of await folders()) { const meta = await metaIn(path.join(root, n), n); if (meta?.id === id) return { folder: n, meta }; }
    return null;
  }

  async function list() {
    const out = [];
    for (const n of await folders()) { const meta = await metaIn(path.join(root, n), n); if (meta) out.push(meta); }
    return out;
  }

  async function has(id) { return !!await find(id); }

  async function get(id) {
    const found = await find(id); if (!found) return null;
    const dir = path.join(root, found.folder);
    const data = await readSmall(path.join(dir, found.meta.avatar ? 'genvr.glb' : 'model.glb'), MAX_MODEL);
    return data ? { metadata: found.meta, data } : null;
  }

  /** Saves a character GenVR converted; false when the same character is already there. */
  async function put(metadata, data) {
    if (!CHARACTER_ID.test(metadata?.id) || metadata.kind !== 'character' || !Buffer.isBuffer(data) || data.length > MAX_MODEL) throw fail(400, 'Invalid character.');
    if (await has(metadata.id)) return false;
    if (metadata.avatar !== undefined) return putLinked(metadata, data);
    if (!hashMatches(metadata.id, data) || metaText(metadata) === null) throw fail(400, 'Invalid character.');
    const folder = ownFolder(metadata.id), dest = path.join(root, folder);
    await fsp.mkdir(root, { recursive: true, mode: 0o700 });
    if (fs.existsSync(dest)) throw fail(409, 'Another avatar already uses this name.');
    const metaJson = metaText(metadata), cover = coverOf(metadata.thumbnail);
    const temp = path.join(root, `.${folder}-${crypto.randomUUID()}`);
    await fsp.mkdir(temp, { mode: 0o700 });
    try {
      const moves = (Array.isArray(metadata.joints) && metadata.joints.length > 0) || glbHasSkin(data);
      const avatar = {
        schema: 1, kind: 'avatar', id: folder, type: '3d', name: String(metadata.name).slice(0, 150), own: true, maker: 'you',
        updated: new Date().toISOString().slice(0, 10), framing: 'full-body', format: 'GLB', moves, from: 'genvr',
      };
      await fsp.writeFile(path.join(temp, 'model.glb'), data, { flag: 'wx', mode: 0o600 });
      await fsp.writeFile(path.join(temp, 'genvr.json'), metaJson, { flag: 'wx', mode: 0o600 });
      if (cover) await fsp.writeFile(path.join(temp, 'cover.webp'), cover, { flag: 'wx', mode: 0o600 });
      await fsp.writeFile(path.join(temp, 'avatar.json'), JSON.stringify(avatar, null, 1), { flag: 'wx', mode: 0o600 });
      await fsp.rename(temp, dest);
    } catch (e) { await fsp.rm(temp, { recursive: true, force: true }).catch(() => {}); throw e; }
    return true;
  }

  /** GenVR's converted copy of a 3D file uploaded in Settings: saved next to the original, nothing replaced. */
  async function putLinked(metadata, data) {
    const folder = metadata.avatar, dir = path.join(root, folder);
    const m = FOLDER.test(folder) && isDir(dir) ? await manifest(dir) : null;
    if (!m || m.own !== true || m.id !== folder || m.type !== '3d') throw fail(404, 'That avatar is not in the library.');
    if (fs.existsSync(path.join(dir, 'genvr.json'))) throw fail(409, 'This avatar already has a GenVR copy.');
    if (!hashMatches(metadata.id, data) || metaText(metadata) === null) throw fail(400, 'Invalid character.');
    const metaJson = metaText(metadata), stamp = crypto.randomUUID();
    const glbTemp = path.join(dir, `.genvr.glb.${stamp}`), metaTemp = path.join(dir, `.genvr.json.${stamp}`);
    try {
      await fsp.writeFile(glbTemp, data, { flag: 'wx', mode: 0o600 });
      await fsp.writeFile(metaTemp, metaJson, { flag: 'wx', mode: 0o600 });
      await fsp.rename(glbTemp, path.join(dir, 'genvr.glb'));
      await fsp.rename(metaTemp, path.join(dir, 'genvr.json'));
    } catch (e) { await fsp.rm(glbTemp, { force: true }).catch(() => {}); await fsp.rm(metaTemp, { force: true }).catch(() => {}); throw e; }
    return true;
  }

  /** Forget: the folder moves out of the library into forgotten/ (kept, not deleted). */
  async function forget(id) {
    const found = await find(id); if (!found) return false;
    await fsp.mkdir(forgottenRoot, { recursive: true, mode: 0o700 });
    await fsp.rename(path.join(root, found.folder), path.join(forgottenRoot, `${found.folder}-${Date.now()}`));
    return true;
  }

  /** Undo of Forget: the newest forgotten folder holding this character comes back, if its name is free. */
  async function restore(id) {
    if (!CHARACTER_ID.test(id)) throw fail(400, 'Invalid id.');
    let names = []; try { names = (await fsp.readdir(forgottenRoot)).filter(n => /^own-[a-f0-9]{10}-\d{13}$/.test(n)).sort().reverse().slice(0, MAX_FOLDERS); } catch { /* none */ }
    for (const n of names) {
      const folder = n.slice(0, 14), dir = path.join(forgottenRoot, n);
      if ((await metaIn(dir, folder))?.id !== id) continue;
      if (fs.existsSync(path.join(root, folder))) throw fail(409, 'Another avatar already uses this name.');
      await fsp.mkdir(root, { recursive: true, mode: 0o700 });
      await fsp.rename(dir, path.join(root, folder));
      return true;
    }
    throw fail(404, 'Not found.');
  }

  /** 3D files uploaded in Settings that GenVR has not converted (skeleton files only; `tried` ones are skipped). */
  async function waiting(tried = new Set()) {
    const out = [];
    for (const n of await folders()) {
      const dir = path.join(root, n);
      if (tried.has(n) || fs.existsSync(path.join(dir, 'genvr.json'))) continue;
      const m = await manifest(dir);
      if (!m || m.own !== true || m.id !== n || m.type !== '3d' || m.moves === false || !['GLB', 'VRM'].includes(m.format)) continue;
      out.push({ avatar: n, name: textOf(m.name).slice(0, 150) || 'Avatar', format: m.format });
      if (out.length >= 50) break;
    }
    return out;
  }
  async function waitingFile(avatar) {
    if (!FOLDER.test(avatar)) throw fail(400, 'Invalid avatar.');
    const dir = path.join(root, avatar);
    for (const name of ['model.glb', 'model.vrm']) { const data = await readSmall(path.join(dir, name), MAX_MODEL); if (data) return data; }
    throw fail(404, 'Not found.');
  }

  /** The library's 2D avatars as face cards for GenVR (name and a small picture; never a file path). */
  async function faces() {
    let names = []; try { names = (await fsp.readdir(root)).filter(n => /^[a-z0-9-]{1,64}$/.test(n)).sort().slice(0, MAX_FOLDERS); } catch { return []; }
    const out = [];
    for (const n of names) {
      const dir = path.join(root, n); if (!isDir(dir)) continue;
      const m = await manifest(dir);
      if (!m || m.id !== n || m.kind !== 'avatar' || !['2d-layers', '2d-picture'].includes(m.type)) continue;
      let picture;
      for (const [file, type] of [['cover.webp', 'image/webp'], ['cover.png', 'image/png'], ['cover.jpg', 'image/jpeg']]) {
        const data = await readSmall(path.join(dir, file), MAX_FACE); if (data) { picture = `data:${type};base64,${data.toString('base64')}`; break; }
      }
      out.push({ id: n, name: textOf(m.name).slice(0, 150) || n, ...(picture ? { picture } : {}) });
      if (out.length >= MAX_FACES) break;
    }
    return out;
  }

  /**
   * Every 3D character that can move, for the cast of a film in GenVR: its folder, name, small picture and the set it was
   * downloaded with; `body` is its GenVR id once GenVR has converted it.
   */
  async function people() {
    const out = [];
    for (const n of await folders()) {
      const dir = path.join(root, n), m = await manifest(dir);
      if (!m || m.own !== true || m.id !== n || m.type !== '3d' || m.moves === false || !['GLB', 'VRM'].includes(m.format)) continue;
      const meta = await metaIn(dir, n);
      let picture;
      for (const [file, type] of [['cover.webp', 'image/webp'], ['cover.png', 'image/png'], ['cover.jpg', 'image/jpeg']]) {
        const data = await readSmall(path.join(dir, file), MAX_FACE); if (data) { picture = `data:${type};base64,${data.toString('base64')}`; break; }
      }
      const set = m.fromSet && typeof m.fromSet.id === 'string' && textOf(m.fromSet.name) ? { id: m.fromSet.id.slice(0, 64), name: textOf(m.fromSet.name).slice(0, 80) } : null;
      out.push({ id: n, name: (textOf(m.name).split('__')[0].replace(/_/g, ' ').trim() || 'Avatar').slice(0, 60), format: m.format, ...(meta ? { body: meta.id } : {}), ...(picture ?? meta?.thumbnail ? { picture: picture ?? meta.thumbnail } : {}), ...(set ? { set } : {}) });
      if (out.length >= MAX_PEOPLE) break;
    }
    return out;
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

  /** A folder holding a character made in GenVR's avatar editor, with its manifest. */
  async function recipeFolder(folder) {
    if (typeof folder !== 'string' || !FOLDER.test(folder)) return null;
    const dir = path.join(root, folder);
    if (!isDir(dir)) return null;
    const m = await manifest(dir);
    return m && m.id === folder && m.own === true && m.type === '3d' && m.format === 'GenVR' && m.from === 'genvr' ? { dir, m } : null;
  }
  async function readRecipe(dir) {
    try { const raw = await readSmall(path.join(dir, 'recipe.json'), MAX_RECIPE); const r = raw ? JSON.parse(raw.toString('utf8')) : null; return r && typeof r === 'object' && !Array.isArray(r) ? r : null; } catch { return null; }
  }
  async function versionsOf(dir) {
    try { return (await fsp.readdir(path.join(dir, 'versions'))).filter(n => VERSION.test(n)).sort(); } catch { return []; }
  }

  /** The characters saved from GenVR's avatar editor, newest first. */
  async function recipes() {
    const out = [];
    for (const n of await folders()) {
      const found = await recipeFolder(n); if (!found) continue;
      const recipe = await readRecipe(found.dir); if (!recipe) continue;
      const st = await fsp.stat(path.join(found.dir, 'recipe.json')).catch(() => null);
      out.push({ avatar: n, name: textOf(found.m.name).slice(0, 150) || 'Character', recipe, savedAt: st ? Math.round(st.mtimeMs) : 0 });
    }
    return out.sort((a, b) => b.savedAt - a.savedAt).slice(0, MAX_RECIPES);
  }

  /**
   * Save from the avatar editor. The same character (its folder, or else the same name) gets a new version and the
   * previous one is kept; otherwise a new library item. Returns the folder and whether it is new.
   */
  async function saveRecipe({ avatar, name, recipe, cover } = {}) {
    const label = textOf(name).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    const body = recipe && typeof recipe === 'object' && !Array.isArray(recipe) ? JSON.stringify(recipe) : '';
    if (!label || !body || Buffer.byteLength(body) > MAX_RECIPE) throw fail(400, 'Invalid character.');
    const picture = typeof cover === 'string' ? /^data:image\/(webp|png);base64,([A-Za-z0-9+/=]+)$/.exec(cover) : null;
    const coverData = picture ? Buffer.from(picture[2], 'base64') : null;
    if (cover !== undefined && cover !== null && (!picture || coverData.length > MAX_FACE)) throw fail(400, 'Invalid picture.');
    let found = avatar === undefined || avatar === null ? null : await recipeFolder(avatar);
    if (avatar !== undefined && avatar !== null && !found) throw fail(404, 'That character is not in the library.');
    if (!found) for (const n of await folders()) { const f = await recipeFolder(n); if (f && textOf(f.m.name) === label) { found = f; break; } }
    const updated = new Date().toISOString().slice(0, 10);
    if (found) {
      const folder = found.m.id, last = (await versionsOf(found.dir)).at(-1);
      const keep = path.join(found.dir, 'versions', String(Math.max(Date.now(), last ? Number(last) + 1 : 0)));
      await fsp.mkdir(keep, { recursive: true, mode: 0o700 });
      for (const file of ['recipe.json', 'cover.webp', 'cover.png', 'avatar.json']) await fsp.copyFile(path.join(found.dir, file), path.join(keep, file)).catch(() => {});
      const old = await versionsOf(found.dir);
      for (const n of old.slice(0, Math.max(0, old.length - MAX_VERSIONS))) await fsp.rm(path.join(found.dir, 'versions', n), { recursive: true, force: true });
      await writeAtomic(path.join(found.dir, 'recipe.json'), body);
      for (const file of ['cover.webp', 'cover.png']) await fsp.rm(path.join(found.dir, file), { force: true });
      if (coverData) await writeAtomic(path.join(found.dir, `cover.${picture[1]}`), coverData);
      const count = Number.parseInt(String(found.m.version ?? '1'), 10);
      await writeAtomic(path.join(found.dir, 'avatar.json'), JSON.stringify({ ...found.m, name: label, updated, version: String((Number.isFinite(count) ? count : 1) + 1) }, null, 1));
      return { avatar: folder, created: false };
    }
    await fsp.mkdir(root, { recursive: true, mode: 0o700 });
    let folder; do { folder = `own-${crypto.randomBytes(5).toString('hex')}`; } while (fs.existsSync(path.join(root, folder)));
    const temp = path.join(root, `.${folder}-${crypto.randomUUID()}`);
    await fsp.mkdir(temp, { mode: 0o700 });
    try {
      const m = { schema: 1, kind: 'avatar', id: folder, type: '3d', name: label, own: true, maker: 'you', updated, version: '1', framing: 'full-body', format: 'GenVR', moves: true, from: 'genvr' };
      await fsp.writeFile(path.join(temp, 'recipe.json'), body, { flag: 'wx', mode: 0o600 });
      if (coverData) await fsp.writeFile(path.join(temp, `cover.${picture[1]}`), coverData, { flag: 'wx', mode: 0o600 });
      await fsp.writeFile(path.join(temp, 'avatar.json'), JSON.stringify(m, null, 1), { flag: 'wx', mode: 0o600 });
      await fsp.rename(temp, path.join(root, folder));
    } catch (e) { await fsp.rm(temp, { recursive: true, force: true }).catch(() => {}); throw e; }
    return { avatar: folder, created: true };
  }

  /** Undo of a Save: the previous version comes back; a first save's Undo forgets the new item (kept in forgotten/). */
  async function undoRecipe(avatar) {
    const found = await recipeFolder(avatar);
    if (!found) throw fail(404, 'That character is not in the library.');
    const versions = await versionsOf(found.dir);
    if (!versions.length) {
      await fsp.mkdir(forgottenRoot, { recursive: true, mode: 0o700 });
      await fsp.rename(found.dir, path.join(forgottenRoot, `${avatar}-${Date.now()}`));
      return { avatar, forgotten: true };
    }
    const from = path.join(found.dir, 'versions', versions.at(-1));
    const previous = await readRecipe(from);
    if (!previous) throw fail(409, 'The previous version can’t be read.');
    for (const file of ['cover.webp', 'cover.png']) await fsp.rm(path.join(found.dir, file), { force: true });
    for (const file of ['cover.webp', 'cover.png', 'avatar.json', 'recipe.json']) {
      const data = await readSmall(path.join(from, file), Math.max(MAX_RECIPE, MAX_FACE));
      if (data) await writeAtomic(path.join(found.dir, file), data);
    }
    await fsp.rm(from, { recursive: true, force: true });
    return { avatar, forgotten: false };
  }

  async function writeAtomic(file, data) {
    const temp = `${path.join(path.dirname(file), '.' + path.basename(file))}.${crypto.randomUUID()}`;
    try { await fsp.writeFile(temp, data, { flag: 'wx', mode: 0o600 }); await fsp.rename(temp, file); }
    catch (e) { await fsp.rm(temp, { force: true }).catch(() => {}); throw e; }
  }

  return { root, list, has, get, put, forget, restore, waiting, waitingFile, faces, people, moveIn, recipes, saveRecipe, undoRecipe };
}

module.exports = { createCharacterLibrary, avatarLibraryRoot, glbHasSkin, CHARACTER_ID };
