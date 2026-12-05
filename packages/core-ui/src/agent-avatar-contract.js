// Wire contract for agent avatars (AVATAR-01, AV8–AV9), shared by the browser client
// (session.ts) and the local bridge (application-server.cjs). Owner only.
//   GET  /api/agents/:id/avatar
//   POST /api/agents/:id/avatar   { action:'add'|'use'|'remove'|'forget'|'bring_back', … }
//   GET  /api/agents/:id/avatar/picture?version=&part=
import { validAgentId } from './agent-id.js';

const record = x => typeof x === 'object' && x !== null && !Array.isArray(x);
const only = (b, keys) => record(b) && Object.keys(b).every(k => keys.includes(k));
const b64len = bytes => Math.ceil(bytes / 3) * 4;
export const AVATAR_PICTURE_BYTES = Math.floor(2.5 * 1024 * 1024);
export const AVATAR_LAYER_BYTES = Math.floor(2.5 * 1024 * 1024);
export const AVATAR_LAYERS = 24;
export const AVATAR_LAYER_SET_BYTES = 15 * 1024 * 1024;
export const AVATAR_MODEL_BYTES = 20 * 1024 * 1024;
/** The largest avatar body the bridge takes (a 20 MB model as base64 JSON). */
export const AVATAR_BODY_LIMIT = b64len(AVATAR_MODEL_BYTES) + 64 * 1024;
/** A picture answer (2.5 MB as base64 JSON). */
export const AVATAR_PICTURE_RESPONSE = b64len(AVATAR_PICTURE_BYTES) + 4096;
export const AVATAR_PARTS = ['body', 'face', 'eyes_open', 'eyes_closed', 'mouth_closed', 'mouth_half', 'mouth_open', 'back_hair', 'front_hair', 'brows', 'iris', 'mouth_round', 'mouth_wide', 'smile', 'thinking', 'surprised', 'preview'];
const KINDS = ['picture', 'layers', 'model'];
const versionId = x => typeof x === 'string' && /^\d{13}-[a-f0-9]{8}$/.test(x);
const base64 = (x, n) => typeof x === 'string' && x.length > 0 && x.length <= n && /^[A-Za-z0-9+/]+={0,2}$/.test(x);
const text = (x, n) => typeof x === 'string' && x.length <= n;
const label = x => x === undefined || (typeof x === 'string' && x.length <= 200);

export const avatarPath = (id, part = '', query) => `/api/agents/${encodeURIComponent(id)}/avatar${part}${query ? '?' + new URLSearchParams(query).toString() : ''}`;
function parse(path) {
  const [base, search = ''] = String(path).split('?');
  const m = /^\/api\/agents\/([^/?#]+)\/avatar(\/picture)?$/.exec(base);
  if (!m) return null;
  let id; try { id = decodeURIComponent(m[1]); } catch { return null; }
  if (!validAgentId(id)) return null;
  const q = new URLSearchParams(search);
  return { id, part: m[2] ? 'picture' : 'avatar', q, keys: [...q.keys()] };
}
export function avatarRoute(path) { return parse(path) !== null; }
export function allowedAvatar(method, path, body) {
  const p = parse(path);
  if (!p) return false;
  if (p.part === 'picture') {
    if (method !== 'GET' || body !== undefined || !p.keys.every(k => k === 'version' || k === 'part') || new Set(p.keys).size !== p.keys.length) return false;
    return (!p.q.has('version') || versionId(p.q.get('version'))) && (!p.q.has('part') || AVATAR_PARTS.includes(p.q.get('part')));
  }
  if (p.keys.length) return false;
  if (method === 'GET') return body === undefined;
  if (method !== 'POST' || !record(body)) return false;
  switch (body.action) {
    case 'add':
      if (!only(body, ['action', 'kind', 'label', 'name', 'data', 'layers']) || !KINDS.includes(body.kind) || !label(body.label) || !label(body.name)) return false;
      if (body.kind === 'picture') return body.layers === undefined && base64(body.data, b64len(AVATAR_PICTURE_BYTES));
      if (body.kind === 'model') return body.layers === undefined && base64(body.data, b64len(AVATAR_MODEL_BYTES));
      if (body.data !== undefined || !Array.isArray(body.layers) || body.layers.length < 1 || body.layers.length > AVATAR_LAYERS) return false;
      { let total = 0;
        for (const l of body.layers) { if (!only(l, ['name', 'data']) || !text(l.name, 200) || !base64(l.data, b64len(AVATAR_LAYER_BYTES))) return false; total += l.data.length; }
        return total <= b64len(AVATAR_LAYER_SET_BYTES) + AVATAR_LAYERS * 4; }
    case 'use': case 'forget': case 'bring_back': return only(body, ['action', 'version']) && versionId(body.version);
    case 'remove': return only(body, ['action']);
    default: return false;
  }
}
const CODES = ['invalid_agent', 'invalid_input', 'invalid_kind', 'invalid_data', 'too_large', 'too_many_layers', 'not_a_picture', 'not_a_model', 'no_layers', 'invalid_layer', 'duplicate_part', 'layer_not_transparent', 'no_known_layers', 'too_many_versions', 'invalid_version', 'no_version', 'invalid_part', 'no_avatar', 'no_picture', 'no_part', 'avatar_unavailable'];
const iso = x => text(x, 40) ? x : null;
function version(v) {
  if (!record(v) || !versionId(v.id) || !KINDS.includes(v.kind)) return null;
  return { id: v.id, kind: v.kind, label: text(v.label, 120) ? v.label : '', createdAt: iso(v.createdAt), bytes: Number.isSafeInteger(v.bytes) ? v.bytes : 0, format: text(v.format, 20) ? v.format : '',
    ...(Array.isArray(v.parts) ? { parts: v.parts.filter(x => AVATAR_PARTS.includes(x)) } : {}), ...(Array.isArray(v.missing) ? { missing: v.missing.filter(x => AVATAR_PARTS.includes(x)) } : {}) };
}
function status(s) {
  if (!record(s) || !Array.isArray(s.versions) || s.versions.length > 250 || !Array.isArray(s.forgotten) || s.forgotten.length > 250) throw Error('protocol');
  return { current: s.current === null ? null : version(s.current), versions: s.versions.map(version).filter(Boolean),
    forgotten: s.forgotten.filter(f => record(f) && versionId(f.id) && KINDS.includes(f.kind)).map(f => ({ id: f.id, kind: f.kind, label: text(f.label, 120) ? f.label : '', forgottenAt: iso(f.forgottenAt) })) };
}
/** Only what the avatar screens show passes back to the page. */
export function avatarResponse(path, status_, body) {
  const p = parse(path);
  if (!p) throw Error('protocol');
  if (status_ !== 200 && status_ !== 201) {
    const code = record(body) && CODES.includes(body.code) ? body.code : status_ === 403 ? 'forbidden' : 'unavailable';
    return { code, ...(record(body) && text(body.message, 200) && body.message ? { message: body.message } : {}) };
  }
  if (!record(body)) throw Error('protocol');
  if (p.part === 'picture') {
    if (!versionId(body.version) || !['image/png', 'image/jpeg', 'image/webp'].includes(body.type) || !base64(body.data, b64len(AVATAR_PICTURE_BYTES))) throw Error('protocol');
    return { version: body.version, type: body.type, data: body.data };
  }
  if ('versions' in body) return status(body);
  if (!record(body.status)) throw Error('protocol');
  return { status: status(body.status), ...(body.version ? { version: version(body.version) } : {}), ...('previous' in body ? { previous: versionId(body.previous) ? body.previous : null } : {}), ...('wasInUse' in body ? { wasInUse: body.wasInUse === true } : {}) };
}
