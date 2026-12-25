// Wire contract for Avatar Sets (AVATAR-SETS-01, boards AS1–AS4), shared by the browser client
// (session.ts) and the local bridge (application-server.cjs). Owner only.
// One Store card per set; inside it the owner picks a character, a style where the character has
// styles, tries its moves, then installs only that one choice (a ready GLB with its skin and moves).
//   GET  /api/store/avatar-sets                                   → { items: AvatarSet[] }
//   GET  /api/store/avatar-sets/:set                              → AvatarSet
//   GET  /api/store/avatar-sets/:set/pictures/:picture            → { type, data(base64) }   (card cover, thumbnails)
//   GET  /api/store/avatar-sets/:set/options/:option/preview      → { type:'model/gltf-binary', format:'GLB', size, data(base64) }  (checked, not installed)
//   POST /api/store/avatar-sets/:set/options/:option/install      { agentId? } → { job }
//   GET  /api/store/avatar-sets/jobs/:job                         → AvatarSetJob
//   POST /api/store/avatar-sets/jobs/:job                         { action:'cancel' } → AvatarSetJob
// Names are a proposal from the front (docs: INTERFACE.md); the backend side is built against this file.
import { validAgentId } from './agent-id.js';

export const AVATAR_SETS_PATH = '/api/store/avatar-sets';
/** A Store id: lower case words joined by "-", like the Store's own folders. */
const ID = /^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const JOB = /^[A-Za-z0-9_-]{8,64}$/;
const HTTPS = /^https:\/\/[^\s<>"']{1,300}$/;
const B64 = /^[A-Za-z0-9+/]*={0,2}$/;
/** The 3D file of one choice: Girru's limit for a model (agent-avatar.ts MAX_MODEL_BYTES). */
export const AVATAR_SET_OPTION_BYTES = 20 * 1024 * 1024;
export const AVATAR_SET_PICTURE_BYTES = 1024 * 1024;
const b64len = bytes => Math.ceil(bytes / 3) * 4;
/** The largest answer the bridge takes: a preview file as base64 JSON. */
export const AVATAR_SET_RESPONSE = b64len(AVATAR_SET_OPTION_BYTES) + 64 * 1024;
export const AVATAR_SET_ERRORS = ['offline', 'store_unavailable', 'file_mismatch', 'too_large', 'no_space', 'too_old', 'not_allowed', 'genvr_missing', 'not_found', 'busy'];
const STATES = ['downloading', 'checking', 'installing', 'done', 'failed', 'cancelled'];
/** The licences a set's maker may choose; private-preview is only for a list on the owner's own computer. */
export const AVATAR_SET_LICENCES = ['own-art', 'CC0-1.0', 'CC-BY-4.0', 'private-preview'];
const LIMITS = { sets: 200, characters: 64, styles: 16, options: 256, clips: 64 };

const record = x => typeof x === 'object' && x !== null && !Array.isArray(x);
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const id = v => typeof v === 'string' && ID.test(v);
const count = v => Number.isSafeInteger(v) && v >= 0;
const list = (v, max) => Array.isArray(v) && v.length <= max;

function parse(path) {
  if (typeof path !== 'string' || !path.startsWith(AVATAR_SETS_PATH)) return null;
  if (/[?#]/.test(path)) return null;
  const rest = path.slice(AVATAR_SETS_PATH.length);
  if (rest === '') return { part: 'list' };
  const p = rest.split('/');
  if (p[0] !== '') return null;
  if (p[1] === 'jobs') return p.length === 3 && JOB.test(p[2]) ? { part: 'job', job: p[2] } : null;
  if (!id(p[1])) return null;
  if (p.length === 2) return { part: 'set', set: p[1] };
  if (p.length === 4 && p[2] === 'pictures' && id(p[3])) return { part: 'picture', set: p[1], picture: p[3] };
  if (p.length === 5 && p[2] === 'options' && id(p[3]) && (p[4] === 'preview' || p[4] === 'install')) return { part: p[4], set: p[1], option: p[3] };
  return null;
}

/** The path of one call, built from ids the backend gave (never from free text). */
export const avatarSetPath = (set) => `${AVATAR_SETS_PATH}/${set}`;
export const avatarSetPicturePath = (set, picture) => `${AVATAR_SETS_PATH}/${set}/pictures/${picture}`;
export const avatarSetPreviewPath = (set, option) => `${AVATAR_SETS_PATH}/${set}/options/${option}/preview`;
export const avatarSetInstallPath = (set, option) => `${AVATAR_SETS_PATH}/${set}/options/${option}/install`;
export const avatarSetJobPath = (job) => `${AVATAR_SETS_PATH}/jobs/${job}`;

export function avatarSetsRoute(path) { return parse(path) !== null; }
export function allowedAvatarSets(method, path, body) {
  const p = parse(path);
  if (!p) return false;
  if (p.part === 'install') return method === 'POST' && record(body) && Object.keys(body).every(k => k === 'agentId') && (body.agentId === undefined || validAgentId(body.agentId));
  if (p.part === 'job' && method === 'POST') return record(body) && Object.keys(body).length === 1 && body.action === 'cancel';
  return method === 'GET' && body === undefined;
}

function style(s) {
  if (!record(s) || !id(s.id) || !text(s.name, 80) || !id(s.thumb)) return null;
  return { id: s.id, name: s.name, thumb: s.thumb };
}
function character(c) {
  if (!record(c) || !id(c.id) || !text(c.name, 80) || !id(c.thumb) || !list(c.styles, LIMITS.styles)) return null;
  if (c.gender !== undefined && c.gender !== 'man' && c.gender !== 'woman') return null;
  const styles = c.styles.map(style);
  if (styles.some(x => !x)) return null;
  return { id: c.id, name: c.name, ...(c.gender ? { gender: c.gender } : {}), thumb: c.thumb, styles };
}
function option(o, headOnly) {
  if (!record(o) || !id(o.id) || !id(o.character) || !(o.style === null || id(o.style)) || !count(o.size) || o.size > AVATAR_SET_OPTION_BYTES) return null;
  if (!list(o.clips, LIMITS.clips) || !o.clips.every(c => text(c, 64))) return null;
  if (headOnly ? o.moves !== null || o.clips.length !== 0 : !record(o.moves) || !['idle', 'walk', 'run'].every(k => o.clips.includes(o.moves[k]))) return null;
  return { id: o.id, character: o.character, style: o.style, size: o.size, clips: [...o.clips], moves: o.moves ? { idle: o.moves.idle, walk: o.moves.walk, run: o.moves.run } : null };
}
/** One set as the page draws it; anything that does not fit drops the set (never a half-drawn card). */
export function avatarSet(x) {
  if (!record(x) || !id(x.id) || x.kind !== 'avatar' || x.type !== '3d-set') return null;
  if (!text(x.name, 80) || !text(x.summary, 200) || !text(x.version, 20) || !text(x.updated, 10) || !text(x.maker, 80) || !AVATAR_SET_LICENCES.includes(x.license) || !id(x.cover)) return null;
  if (!record(x.owner) || !id(x.owner.id) || !text(x.owner.name, 80)) return null;
  if (!record(x.source) || !text(x.source.designer, 80) || !HTTPS.test(x.source.url ?? '') || !text(x.source.license, 40)) return null;
  if (!record(x.abilities) || !['bodyMoves', 'expressions', 'mouth'].every(k => typeof x.abilities[k] === 'boolean')) return null;
  if (!list(x.characters, LIMITS.characters) || !x.characters.length || !list(x.options, LIMITS.options) || !x.options.length) return null;
  const characters = x.characters.map(character), options = x.options.map(o => option(o, x.license === 'private-preview' && !x.abilities.bodyMoves));
  if (characters.some(c => !c) || options.some(o => !o)) return null;
  // Every option names a character of the set and, when it has one, a style of that character.
  for (const o of options) { const c = characters.find(k => k.id === o.character); if (!c || (o.style === null ? c.styles.length > 0 : !c.styles.some(s => s.id === o.style))) return null; }
  let installed;
  if (x.installed !== undefined) {
    if (!list(x.installed, LIMITS.options) || !x.installed.every(i => record(i) && options.some(o => o.id === i.option) && typeof i.libraryId === 'string' && i.libraryId.length <= 80)) return null;
    installed = x.installed.map(i => ({ option: i.option, libraryId: i.libraryId }));
  }
  return {
    id: x.id, kind: 'avatar', type: '3d-set', name: x.name, summary: x.summary, version: x.version, updated: x.updated,
    owner: { id: x.owner.id, name: x.owner.name }, maker: x.maker, license: x.license,
    source: { designer: x.source.designer, url: x.source.url, license: x.source.license }, cover: x.cover,
    abilities: { bodyMoves: x.abilities.bodyMoves, expressions: x.abilities.expressions, mouth: x.abilities.mouth },
    characters, options, ...(installed ? { installed } : {}),
  };
}
function job(j) {
  if (!record(j) || !STATES.includes(j.state)) throw Error('protocol');
  if (j.state === 'downloading') { if (!count(j.received) || !count(j.total) || j.received > j.total) throw Error('protocol'); return { state: j.state, received: j.received, total: j.total }; }
  if (j.state === 'done') {
    if (typeof j.libraryId !== 'string' || j.libraryId.length > 80) throw Error('protocol');
    const used = record(j.usedBy) && validAgentId(j.usedBy.agentId) && (j.usedBy.previous === null || typeof j.usedBy.previous === 'string') ? { agentId: j.usedBy.agentId, previous: j.usedBy.previous } : undefined;
    return { state: 'done', libraryId: j.libraryId, ...(used ? { usedBy: used } : {}) };
  }
  if (j.state === 'failed') return { state: 'failed', code: AVATAR_SET_ERRORS.includes(j.code) ? j.code : 'store_unavailable', ...(text(j.message, 200) ? { message: j.message } : {}) };
  return { state: j.state };
}
export function avatarSetsResponse(path, status, body) {
  const p = parse(path);
  if (!p) throw Error('protocol');
  if (status !== 200 && status !== 201 && status !== 202) {
    const code = record(body) && AVATAR_SET_ERRORS.includes(body.code) ? body.code : status === 403 ? 'not_allowed' : status === 404 ? 'not_found' : 'store_unavailable';
    return { code, ...(record(body) && text(body.message, 200) ? { message: body.message } : {}) };
  }
  if (!record(body)) throw Error('protocol');
  if (p.part === 'list') { if (!list(body.items, LIMITS.sets)) throw Error('protocol'); return { items: body.items.map(avatarSet).filter(Boolean) }; }
  if (p.part === 'set') { const s = avatarSet(body); if (!s || s.id !== p.set) throw Error('protocol'); return s; }
  if (p.part === 'picture') {
    if (!['image/webp', 'image/png'].includes(body.type) || typeof body.data !== 'string' || body.data.length > b64len(AVATAR_SET_PICTURE_BYTES) || !B64.test(body.data)) throw Error('protocol');
    return { type: body.type, data: body.data };
  }
  if (p.part === 'preview') {
    if ((body.type !== undefined && body.type !== 'model/gltf-binary') || body.format !== 'GLB' || !count(body.size) || body.size > AVATAR_SET_OPTION_BYTES || typeof body.data !== 'string' || body.data.length !== b64len(body.size) || !B64.test(body.data)) throw Error('protocol');
    return { ...(body.type ? { type: body.type } : {}), format: 'GLB', size: body.size, data: body.data };
  }
  if (p.part === 'install') { if (typeof body.job !== 'string' || !JOB.test(body.job)) throw Error('protocol'); return { job: body.job }; }
  return job(body);
}
