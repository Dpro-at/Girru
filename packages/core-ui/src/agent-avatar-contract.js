// Wire contract for agent avatars (AVATAR-01, AV8–AV9), shared by the browser client
// (session.ts) and the local bridge (application-server.cjs). Owner only.
//   GET  /api/agents/:id/avatar
//   POST /api/agents/:id/avatar   { action:'add'|'use'|'remove'|'forget'|'bring_back', … }
//                                 { action:'design' } → 201 { conversation:{ id, title } } (AVATAR-MAKE-01: "Make your own…" chat)
//   GET  /api/agents/:id/avatar/picture?version=&part=
//   GET  /api/agents/:id/avatar/expression            (AV11: the expression the agent shows now)
//   GET  /api/agents/:id/avatar/face                  (AV18: the head picture for round faces, crop head|body)
//   GET  /api/avatar-library   GET /api/avatar-library/:avatar/cover   (AV12: the gallery)
//   POST /api/avatar-library { action:'import', kind, … }   (AV17 Upload…: a file into the library, Yours)
//   GET  /api/agents/:id/avatar/model                 (AV17: the GLB/VRM GenVR draws)
import { validAgentId } from './agent-id.js';

const record = x => typeof x === 'object' && x !== null && !Array.isArray(x);
const only = (b, keys) => record(b) && Object.keys(b).every(k => keys.includes(k));
const b64len = bytes => Math.ceil(bytes / 3) * 4;
export const AVATAR_PICTURE_BYTES = Math.floor(2.5 * 1024 * 1024);
export const AVATAR_LAYER_BYTES = Math.floor(2.5 * 1024 * 1024);
export const AVATAR_LAYERS = 128;
export const AVATAR_LAYER_SET_BYTES = 24 * 1024 * 1024;
export const AVATAR_MODEL_BYTES = 250 * 1024 * 1024;
/** The largest avatar body the bridge takes (a 24 MB layer set as base64 JSON). */
export const AVATAR_BODY_LIMIT = b64len(Math.max(AVATAR_MODEL_BYTES, AVATAR_LAYER_SET_BYTES)) + 64 * 1024;
/** Standard expression ids: the same feeling on every avatar (AV11). Each can have a talking version. */
/** AV17 (D4): a saved voice id from the local voice service, kept per agent. */
export const AVATAR_VOICE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
/** AV7 (D1): the language an agent speaks in ('' or none = automatic). */
export const AVATAR_VOICE_LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
/** How much of the avatar shows; full only when the avatar has a full-body view. */
export const AVATAR_VIEWS = ['head', 'half', 'full'];
/** Hand poses (rest is the kit's own arms). */
export const AVATAR_GESTURES = ['think', 'point', 'wave', 'explain', 'clap', 'ok'];
/** AVATAR-2D-MOTION-01: a move of a 2D motion avatar's own list (dance, rain-walk …). */
export const AVATAR_MOTION_ID = /^(?=.{1,40}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const AVATAR_MOTION_ENGINES = ['shapes', 'stick-figures', 'ascii-souls', 'painted'];
export const AVATAR_EXPRESSIONS = ['smile', 'happy', 'laugh', 'thinking', 'surprised', 'shy', 'sad', 'worried', 'angry', 'wink'];
const GENDERS = ['girl', 'boy', 'none'], FRAMINGS = ['full-body', 'half-body', 'head'], STYLES = ['painted-3d', 'anime', 'flat-2d', 'realistic', 'pixel'], TYPES = ['2d-layers', '2d-picture', '3d'];
/** GenVR's own bodies (AV17), drawn by GenVR. */
export const GENVR_BODIES = ['robot', 'classic', 'simple', 'starter', 'human', 'anime-boy', 'warrior'];
/** A model answer (the largest model as base64 JSON). */
export const AVATAR_MODEL_RESPONSE = b64len(AVATAR_MODEL_BYTES) + 4096;
const libraryId = x => typeof x === 'string' && /^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/.test(x);
/** A picture answer (2.5 MB as base64 JSON). */
export const AVATAR_PICTURE_RESPONSE = b64len(AVATAR_PICTURE_BYTES) + 4096;
/** AVATAR-2D-MOTION-01: the cut pieces Girru's motion engine moves for a painted character (Rin, Maple). */
export const AVATAR_RIG_PARTS = ['face', 'coat', 'hand_peace', 'hand_open', 'arm_left', 'arm_right', 'leg_left', 'leg_right', 'eye_left', 'eye_right', 'laugh', 'speak',
  ...[1, 2, 3, 4, 5, 6, 7, 8].map(i => `mouth_${i}`), ...[1, 2, 3, 4].map(i => `lid_${i}`)].map(p => `rig_${p}`);
export const AVATAR_PARTS = ['body', 'face', 'eyes_open', 'eyes_closed', 'mouth_closed', 'mouth_half', 'mouth_open', 'back_hair', 'legs', 'arm_left', 'arm_right', 'front_hair', 'brows', 'iris', 'mouth_round', 'mouth_wide', 'mouth_mbp', 'mouth_fv', 'mouth_l', 'glasses', ...AVATAR_EXPRESSIONS, ...AVATAR_EXPRESSIONS.map(e => `${e}_talk`), ...AVATAR_EXPRESSIONS.map(e => `${e}_mouth`), ...AVATAR_GESTURES.flatMap(g => [`${g}_arm_left`, `${g}_arm_right`]), ...AVATAR_GESTURES.flatMap(g => ['left', 'right'].flatMap(side => Array.from({ length: 24 }, (_, i) => `${g}_arm_${side}_${i + 1}`))), ...AVATAR_GESTURES.map(g => `${g}_clip`), 'clip_rest', 'ready_arm_left', 'ready_arm_right', 'preview', 'talk_rest', 'talk_mouths', 'talk_eyes', 'talk', ...AVATAR_RIG_PARTS];
const KINDS = ['picture', 'layers', 'model'];
const versionId = x => typeof x === 'string' && /^\d{13}-[a-f0-9]{8}$/.test(x);
const base64 = (x, n) => typeof x === 'string' && x.length > 0 && x.length <= n && /^[A-Za-z0-9+/]+={0,2}$/.test(x);
const text = (x, n) => typeof x === 'string' && x.length <= n;
const label = x => x === undefined || (typeof x === 'string' && x.length <= 200);

export const avatarPath = (id, part = '', query) => `/api/agents/${encodeURIComponent(id)}/avatar${part}${query ? '?' + new URLSearchParams(query).toString() : ''}`;
function parse(path) {
  const [base, search = ''] = String(path).split('?');
  const q = new URLSearchParams(search);
  if (base === '/api/avatar-library') return { id: '', part: 'library', q, keys: [...q.keys()] };
  const rig = /^\/api\/avatar-library\/(rin|maple)\/rig$/.exec(base);
  if (rig) return { id: rig[1], part: 'rig', q, keys: [...q.keys()] };
  const c = /^\/api\/avatar-library\/([a-z0-9-]{1,64})\/cover$/.exec(base);
  if (c) return libraryId(c[1]) ? { id: c[1], part: 'cover', q, keys: [...q.keys()] } : null;
  const m = /^\/api\/agents\/([^/?#]+)\/avatar(\/picture|\/expression|\/face|\/model)?$/.exec(base);
  if (!m) return null;
  let id; try { id = decodeURIComponent(m[1]); } catch { return null; }
  if (!validAgentId(id)) return null;
  return { id, part: m[2] ? m[2].slice(1) : 'avatar', q, keys: [...q.keys()] };
}
/** An uploaded file: a picture, a 3D model or a layer set (agent 'add' and library 'import'). */
function upload(body) {
  if (!only(body, ['action', 'kind', 'label', 'name', 'data', 'layers']) || !KINDS.includes(body.kind) || !label(body.label) || !label(body.name)) return false;
  if (body.kind === 'picture') return body.layers === undefined && base64(body.data, b64len(AVATAR_PICTURE_BYTES));
  if (body.kind === 'model') return body.layers === undefined && base64(body.data, b64len(AVATAR_MODEL_BYTES));
  if (body.data !== undefined || !Array.isArray(body.layers) || body.layers.length < 1 || body.layers.length > AVATAR_LAYERS) return false;
  let total = 0;
  for (const l of body.layers) { if (!only(l, ['name', 'data']) || !text(l.name, 200) || !base64(l.data, b64len(AVATAR_LAYER_BYTES))) return false; total += l.data.length; }
  return total <= b64len(AVATAR_LAYER_SET_BYTES) + AVATAR_LAYERS * 4;
}
/** AV20 "Pick at random": 2D, 3D or any; one gallery group or one avatar set; ids to avoid; the try it replaces. */
export const RANDOM_SIDES = ['2d', '3d', 'any'], RANDOM_GROUPS = ['yours', 'ready-made', 'pixel-3d', 'smooth-3d'];
function randomChoice(body) {
  return only(body, ['action', 'side', 'group', 'set', 'exclude', 'replace']) && (body.side === undefined || RANDOM_SIDES.includes(body.side))
    && (body.group === undefined || RANDOM_GROUPS.includes(body.group)) && (body.set === undefined || libraryId(body.set)) && !(body.group !== undefined && body.set !== undefined)
    && (body.exclude === undefined || (Array.isArray(body.exclude) && body.exclude.length <= 100 && body.exclude.every(libraryId)))
    && (body.replace === undefined || versionId(body.replace));
}
const picked = a => record(a) && libraryId(a.id) && (a.side === '2d' || a.side === '3d') ? { id: a.id, name: word(a.name, 80), side: a.side, group: RANDOM_GROUPS.includes(a.group) ? a.group : null, ...(libraryId(a.set) ? { set: a.set } : {}) } : null;
export function avatarRoute(path) { return parse(path) !== null; }
export function allowedAvatar(method, path, body) {
  const p = parse(path);
  if (!p) return false;
  if (p.part === 'picture') {
    if (method !== 'GET' || body !== undefined || !p.keys.every(k => k === 'version' || k === 'part') || new Set(p.keys).size !== p.keys.length) return false;
    return (!p.q.has('version') || versionId(p.q.get('version'))) && (!p.q.has('part') || AVATAR_PARTS.includes(p.q.get('part')));
  }
  if (p.keys.length) return false;
  if (p.part === 'library' && method === 'POST') return record(body) && body.action === 'import' && upload(body);
  if (p.part !== 'avatar') return method === 'GET' && body === undefined;
  if (method === 'GET') return body === undefined;
  if (method !== 'POST' || !record(body)) return false;
  switch (body.action) {
    case 'add': return upload(body);
    case 'use': case 'forget': case 'bring_back': return only(body, ['action', 'version']) && versionId(body.version);
    case 'remove': case 'design': return only(body, ['action']);
    case 'use_library': return only(body, ['action', 'avatar']) && libraryId(body.avatar);
    case 'random': return only(body, ['action', 'gender']) && (body.gender === undefined || GENDERS.includes(body.gender));
    case 'use_random': return randomChoice(body);
    case 'expression': return only(body, ['action', 'expression', 'seconds']) && (body.expression === null || body.expression === 'normal' || AVATAR_EXPRESSIONS.includes(body.expression))
      && (body.seconds === undefined || (typeof body.seconds === 'number' && body.seconds >= 1 && body.seconds <= 60));
    case 'view': return only(body, ['action', 'view']) && AVATAR_VIEWS.includes(body.view);
    case 'voice': return only(body, ['action', 'voice', 'language']) && typeof body.voice === 'string' && (body.voice === '' || AVATAR_VOICE_ID.test(body.voice)) && (body.language === undefined || (typeof body.language === 'string' && (body.language === '' || AVATAR_VOICE_LANGUAGE.test(body.language))));
    case 'motion': return only(body, ['action', 'motion', 'seconds']) && (body.motion === null || body.motion === 'auto' || AVATAR_MOTION_ID.test(body.motion)) && (body.seconds === undefined || (typeof body.seconds === 'number' && body.seconds >= 1 && body.seconds <= 60));
    case 'gesture': return only(body, ['action', 'gesture', 'seconds']) && (body.gesture === null || body.gesture === 'rest' || AVATAR_GESTURES.includes(body.gesture))
      && (body.seconds === undefined || (typeof body.seconds === 'number' && body.seconds >= 1 && body.seconds <= 60));
    default: return false;
  }
}
const CODES = ['invalid_agent', 'invalid_input', 'invalid_kind', 'invalid_data', 'too_large', 'too_many_layers', 'not_a_picture', 'not_a_model', 'no_layers', 'invalid_layer', 'duplicate_part', 'layer_not_transparent', 'no_known_layers', 'too_many_versions', 'invalid_version', 'no_version', 'invalid_part', 'no_avatar', 'no_picture', 'no_part', 'avatar_unavailable', 'invalid_avatar', 'invalid_expression', 'not_usable_yet', 'invalid_view', 'invalid_gesture', 'store_unavailable', 'invalid_talk', 'no_agent', 'skill_missing', 'no_model', 'invalid_body', 'too_many_avatars', 'invalid_voice', 'nothing_to_pick', 'invalid_side', 'invalid_group', 'invalid_set', 'group_or_set', 'invalid_exclude', 'invalid_motion'];
const iso = x => text(x, 40) ? x : null;
const word = (x, n) => text(x, n) ? x : '';
const expressionList = list => Array.isArray(list) ? list.filter(e => record(e) && AVATAR_EXPRESSIONS.includes(e.id)).slice(0, 40).map(e => ({ id: e.id, label: word(e.label, 40) || e.id, talk: e.talk === true })) : [];
function info(x) {
  if (!record(x) || !libraryId(x.source)) return null;
  return { source: x.source, name: word(x.name, 80), type: TYPES.includes(x.type) ? x.type : '2d-layers', gender: GENDERS.includes(x.gender) ? x.gender : 'none',
    framing: FRAMINGS.includes(x.framing) ? x.framing : 'head', style: STYLES.includes(x.style) ? x.style : 'painted-3d', expressions: expressionList(x.expressions),
    ...(views(x.views) ? { views: views(x.views) } : {}), ...(motion(x.motion) ? { motion: motion(x.motion) } : {}), ...(collection(x.collection) ? { collection: collection(x.collection) } : {}) };
}
/** AVATAR-2D-MOTION-01: the engine and character Girru's 2D motion engine plays (data only). */
function motion(m) {
  if (!record(m) || !AVATAR_MOTION_ENGINES.includes(m.engine) || !libraryId(m.character)) return null;
  return { engine: m.engine, character: m.character, speech: m.speech === 'voice-only' ? 'voice-only' : 'mouth' };
}
function collection(c) {
  return record(c) && libraryId(c.id) && text(c.name, 80) && c.name ? { id: c.id, name: c.name } : null;
}
const part = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1;
/** Where the head is in a picture (fractions of it); anything else is dropped. */
const headBox = b => record(b) && part(b.x) && part(b.y) && part(b.w) && part(b.h) && b.w > 0 && b.h > 0 ? { x: b.x, y: b.y, w: b.w, h: b.h } : undefined;
/** The kit's crop boxes (fractions of the canvas); anything else is dropped. */
function views(v) {
  if (!record(v)) return null;
  const out = {};
  for (const k of AVATAR_VIEWS) {
    const b = v[k];
    if (record(b) && ['x', 'y', 'w', 'h'].every(n => typeof b[n] === 'number' && b[n] >= 0 && b[n] <= 1) && b.w > 0 && b.h > 0) out[k] = { x: b.x, y: b.y, w: b.w, h: b.h };
  }
  return Object.keys(out).length ? out : null;
}
function version(v) {
  if (!record(v) || !versionId(v.id) || !KINDS.includes(v.kind)) return null;
  const i = info(v.info);
  return { id: v.id, kind: v.kind, label: text(v.label, 120) ? v.label : '', createdAt: iso(v.createdAt), bytes: Number.isSafeInteger(v.bytes) ? v.bytes : 0, format: text(v.format, 20) ? v.format : '',
    ...(Array.isArray(v.parts) ? { parts: v.parts.filter(x => AVATAR_PARTS.includes(x)) } : {}), ...(Array.isArray(v.missing) ? { missing: v.missing.filter(x => AVATAR_PARTS.includes(x)) } : {}), ...(GENVR_BODIES.includes(v.body) ? { body: v.body } : {}), ...(i ? { info: i } : {}) };
}
function libraryAvatar(a) {
  if (!record(a) || !libraryId(a.id) || !text(a.name, 80) || !a.name) return null;
  return { id: a.id, name: a.name, summary: word(a.summary, 200), version: word(a.version, 40), updated: iso(a.updated), maker: word(a.maker, 80),
    type: TYPES.includes(a.type) ? a.type : '2d-layers', gender: GENDERS.includes(a.gender) ? a.gender : 'none', framing: FRAMINGS.includes(a.framing) ? a.framing : 'head',
    style: STYLES.includes(a.style) ? a.style : a.own === true ? '' : 'painted-3d', madeWithAI: a.madeWithAI === true, expressions: expressionList(a.expressions), usable: a.usable === true, ...(a.store === true ? { store: true } : {}),
    ...(motion(a.motion) ? { motion: motion(a.motion) } : {}), ...(collection(a.collection) ? { collection: collection(a.collection) } : {}),
    ...(a.own === true ? { own: true } : {}), ...(GENVR_BODIES.includes(a.body) ? { body: a.body } : {}), ...(['GLB', 'VRM', 'GenVR'].includes(a.format) ? { format: a.format } : {}),
    // AVATAR-SETS-01: a choice installed from an avatar set says which set it came from.
    ...(record(a.fromSet) && /^[a-z0-9-]{1,64}$/.test(a.fromSet.id) && text(a.fromSet.name, 80) && a.fromSet.name ? { fromSet: { id: a.fromSet.id, name: a.fromSet.name } } : {}) };
}
function status(s) {
  if (!record(s) || !Array.isArray(s.versions) || s.versions.length > 250 || !Array.isArray(s.forgotten) || s.forgotten.length > 250) throw Error('protocol');
  return { current: s.current === null ? null : version(s.current), view: AVATAR_VIEWS.includes(s.view) ? s.view : 'half', voice: typeof s.voice === 'string' && AVATAR_VOICE_ID.test(s.voice) ? s.voice : null, voiceLanguage: typeof s.voiceLanguage === 'string' && AVATAR_VOICE_LANGUAGE.test(s.voiceLanguage) ? s.voiceLanguage : null, versions: s.versions.map(version).filter(Boolean),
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
  if (p.part === 'library' && 'avatar' in body) { const a = libraryAvatar(body.avatar); if (!a) throw Error('protocol'); return { avatar: a }; }
  if (p.part === 'library') {
    if (!Array.isArray(body.avatars) || body.avatars.length > 1000) throw Error('protocol');
    // Older servers can still list retired bodies. Keep saved versions readable.
    return { avatars: body.avatars.map(libraryAvatar).filter(a => a &&
      a.body !== 'human' && a.body !== 'anime-boy' && a.id !== 'genvr-human' && a.id !== 'genvr-anime-boy') };
  }
  if (p.part === 'model') {
    if (!versionId(body.version) || !['GLB', 'VRM'].includes(body.format) || !base64(body.data, b64len(AVATAR_MODEL_BYTES))) throw Error('protocol');
    return { version: body.version, format: body.format, data: body.data };
  }
  if (p.part === 'rig') {
    if (!record(body.images)) throw Error('protocol');
    const images = {};
    let total = 0;
    for (const part of AVATAR_RIG_PARTS) {
      const data = body.images[part];
      if (!base64(data, b64len(AVATAR_LAYER_BYTES)) || (total += data.length) > b64len(AVATAR_LAYER_SET_BYTES) + 96) throw Error('protocol');
      images[part] = 'data:image/webp;base64,' + data;
    }
    return { images };
  }
  if (p.part === 'cover') {
    if (!['image/png', 'image/webp', 'image/jpeg'].includes(body.type) || !base64(body.data, b64len(AVATAR_PICTURE_BYTES))) throw Error('protocol');
    const box = headBox(body.box);
    return { type: body.type, data: body.data, ...(box ? { box } : {}) };
  }
  if (p.part === 'expression' || ('expression' in body && 'until' in body)) {
    return { expression: AVATAR_EXPRESSIONS.includes(body.expression) ? body.expression : null, until: iso(body.until),
      ...('gesture' in body ? { gesture: AVATAR_GESTURES.includes(body.gesture) ? body.gesture : null, gestureUntil: iso(body.gestureUntil) } : {}),
      ...('motion' in body ? { motion: text(body.motion, 40) && AVATAR_MOTION_ID.test(body.motion) ? body.motion : null, motionUntil: iso(body.motionUntil) } : {}) };
  }
  if ('motion' in body && 'motionUntil' in body) return { motion: text(body.motion, 40) && AVATAR_MOTION_ID.test(body.motion) ? body.motion : null, motionUntil: iso(body.motionUntil) };
  if ('gesture' in body && 'gestureUntil' in body) return { gesture: AVATAR_GESTURES.includes(body.gesture) ? body.gesture : null, gestureUntil: iso(body.gestureUntil) };
  if (p.part === 'face') {
    if (!versionId(body.version) || !['image/png', 'image/jpeg', 'image/webp'].includes(body.type) || !base64(body.data, b64len(AVATAR_PICTURE_BYTES)) || !['head', 'body'].includes(body.crop)) throw Error('protocol');
    const box = headBox(body.box);
    return { version: body.version, type: body.type, data: body.data, crop: body.crop, ...(box ? { box } : {}) };
  }
  if (p.part === 'picture') {
    if (!versionId(body.version) || !['image/png', 'image/jpeg', 'image/webp'].includes(body.type) || !base64(body.data, b64len(AVATAR_PICTURE_BYTES))) throw Error('protocol');
    return { version: body.version, type: body.type, data: body.data };
  }
  if ('versions' in body) return status(body);
  if ('conversation' in body) {
    const c = body.conversation;
    if (!record(c) || typeof c.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/.test(c.id)) throw Error('protocol');
    return { conversation: { id: c.id, title: word(c.title, 120) } };
  }
  if (!record(body.status)) throw Error('protocol');
  return { status: status(body.status), ...(picked(body.avatar) ? { avatar: picked(body.avatar) } : {}), ...('given' in body ? { given: body.given === true } : {}), ...(body.version ? { version: version(body.version) } : {}), ...('previous' in body ? { previous: versionId(body.previous) ? body.previous : null } : {}), ...('wasInUse' in body ? { wasInUse: body.wasInUse === true } : {}), ...('previousView' in body ? { previousView: AVATAR_VIEWS.includes(body.previousView) ? body.previousView : 'half' } : {}), ...('previousVoice' in body ? { previousVoice: typeof body.previousVoice === 'string' && AVATAR_VOICE_ID.test(body.previousVoice) ? body.previousVoice : null } : {}), ...('previousLanguage' in body ? { previousLanguage: typeof body.previousLanguage === 'string' && AVATAR_VOICE_LANGUAGE.test(body.previousLanguage) ? body.previousLanguage : null } : {}) };
}
