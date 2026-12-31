// Wire contract for App Store › Downloads (DOWNLOADS-01, boards DL1–DL4), shared by the browser
// client (session.ts) and the local bridge (application-server.cjs).
//
//   GET  /api/downloads                 { items, device? }
//   POST /api/downloads/:id/add         { accept? }   -> { id, state }
//   POST /api/downloads/:id/pause|stop|forget|dismiss -> { id, … }
//   POST /api/downloads/restore         { kept }      -> { id }
//
// Only names, plain-word licences, states, sizes and times pass back: no addresses, no file paths.
// Suggest is for agents (MCP), not the window.

export const DOWNLOADS_PATH = '/api/downloads';
export const DOWNLOADS_RESTORE_PATH = '/api/downloads/restore';
export const DOWNLOAD_GROUPS = ['girru', 'phones', 'characters', 'models', 'pictures'];
export const DOWNLOAD_STATES = ['added', 'downloading', 'waiting', 'paused', 'failed', 'available', 'checking', 'not-here'];
const ACTIONS = ['add', 'pause', 'stop', 'forget', 'dismiss'];
const ID = /^[a-z0-9][a-z0-9-]{1,59}$/;
const KEPT = /^[a-z0-9][a-z0-9-]{1,59}-\d{13}$/;
const ACTION_PATH = /^\/api\/downloads\/([a-z0-9][a-z0-9-]{1,59})\/(add|pause|stop|forget|dismiss)$/;
const CODES = ['unknown', 'not-ready', 'not-here', 'accept', 'space', 'not-added', 'required', 'restore'];

const record = x => typeof x === 'object' && x !== null && !Array.isArray(x);
const text = (x, max) => (typeof x === 'string' ? x.slice(0, max) : '');
const count = x => (Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0);
const when = x => (typeof x === 'string' && x.length <= 40 && Number.isFinite(Date.parse(x)) ? x : null);

export function downloadActionPath(id, action) {
  if (!ID.test(id) || !ACTIONS.includes(action)) throw new Error('Unknown download action.');
  return `${DOWNLOADS_PATH}/${id}/${action}`;
}

export function downloadsRoute(path) {
  return path === DOWNLOADS_PATH || path === DOWNLOADS_RESTORE_PATH || ACTION_PATH.test(path);
}

export function allowedDownloads(method, path, body) {
  if (path === DOWNLOADS_PATH) return method === 'GET' && body === undefined;
  if (path === DOWNLOADS_RESTORE_PATH) return method === 'POST' && record(body) && Object.keys(body).length === 1 && typeof body.kept === 'string' && KEPT.test(body.kept);
  const m = ACTION_PATH.exec(path);
  if (!m || method !== 'POST') return false;
  if (m[2] === 'add') return body === undefined || (record(body) && Object.keys(body).every(k => k === 'accept') && (body.accept === undefined || typeof body.accept === 'boolean'));
  return body === undefined;
}

/** One item made safe for the page (unknown fields dropped). */
export function downloadRow(x) {
  const v = record(x) ? x : {};
  const licence = record(v.licence) ? v.licence : {};
  const suggested = record(v.suggested) ? v.suggested : null;
  const accepted = record(v.accepted) ? v.accepted : null;
  const terms = typeof licence.terms === 'string' && /^https:\/\/[^\s]{3,300}$/.test(licence.terms) ? licence.terms : null;
  return {
    id: ID.test(v.id) ? v.id : '',
    name: text(v.name, 80), publisher: text(v.publisher, 80), summary: text(v.summary, 160),
    group: DOWNLOAD_GROUPS.includes(v.group) ? v.group : 'girru',
    required: v.required === true,
    usedBy: Array.isArray(v.usedBy) ? v.usedBy.slice(0, 8).map(u => text(u, 60)) : [],
    licence: { words: text(licence.words, 400), terms, accept: licence.accept === true },
    size: Number.isFinite(v.size) && v.size > 0 ? Math.floor(v.size) : null,
    state: DOWNLOAD_STATES.includes(v.state) ? v.state : 'checking',
    received: count(v.received),
    platforms: Array.isArray(v.platforms) ? v.platforms.filter(p => typeof p === 'string' && /^(darwin|win32|linux)(-(arm64|x64))?$/.test(p)).slice(0, 9) : [],
    needed: Number.isSafeInteger(v.needed) && v.needed >= 0 ? v.needed : null,
    reason: ['not-expected', 'not-published', 'needs-runner', 'needs-install'].includes(v.reason) ? v.reason : typeof v.reason === 'string' ? 'other' : null,
    managed: v.managed === true,
    addedAt: when(v.addedAt),
    accepted: accepted ? { at: when(accepted.at) } : null,
    suggested: suggested ? { by: text(suggested.by, 60), why: text(suggested.why, 200), at: when(suggested.at) } : null,
  };
}

export function downloadsResponse(path, status, body) {
  if (status !== 200) {
    const code = record(body) && CODES.includes(body.code) ? body.code : 'unavailable';
    return { code };
  }
  const v = record(body) ? body : {};
  if (path === DOWNLOADS_PATH) {
    const d = v.device;
    const items = (Array.isArray(v.items) ? v.items : []).slice(0, 500).map(downloadRow).filter(row => row.id);
    if (!record(d) || !['darwin', 'linux', 'win32'].includes(d.platform) || !/^[a-z0-9_]{2,16}$/.test(d.arch) || typeof d.arch !== 'string') return { items };
    return { items, device: { platform: d.platform, arch: d.arch, cpu: text(d.cpu, 100), ram: count(d.ram),
      free: Number.isSafeInteger(d.free) && d.free >= 0 ? d.free : null } };
  }
  const out = { id: ID.test(v.id) ? v.id : '' };
  if (DOWNLOAD_STATES.includes(v.state)) out.state = v.state;
  if (typeof v.kept === 'string' && KEPT.test(v.kept)) out.kept = v.kept;
  return out;
}
