// Wire contract for Settings › Backups (BACKUP-01), shared by the browser client
// (session.ts) and the local bridge (application-server.cjs). Owner only on the server.
// Restore and delete are owner actions in the app; the MCP tool only reads and backs up.

const ID = /^\d{8}-\d{6}-(daily|manual|before-update|before-restore)$/;
const KINDS = ['daily', 'manual', 'before-update', 'before-restore'];
const record = x => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x, max) => typeof x === 'string' ? x.slice(0, max) : '';
const iso = x => typeof x === 'string' && !Number.isNaN(Date.parse(x)) ? x : null;
const num = x => Number.isFinite(x) && x >= 0 ? x : 0;

const DEST_ID = /^[0-9a-f-]{36}$/i;
const FLOW_ID = /^[0-9a-f]{32}$/i;
/** A vault connection reference (`cred_<uuid>`) from the Connect flow; never a secret. */
const CONN_ID = /^cred_[0-9a-f-]{36}$/i;
// What the page may send to add each kind of place. Secrets (password, privateKey,
// passphrase, secretAccessKey) are allowed IN here so the server can store them in
// the vault; they are never echoed back (see the destination() projector below).
const DEST_FIELDS = {
  folder: { str: { folder: 1024 }, req: ['folder'] },
  sftp: { str: { host: 255, username: 128, path: 1024, password: 1024, privateKey: 16384, passphrase: 1024 }, num: ['port'], req: ['host', 'username'], oneOf: ['password', 'privateKey'] },
  webdav: { str: { url: 1024, username: 128, password: 1024 }, req: ['url', 'username', 'password'] },
  s3: { str: { endpoint: 1024, bucket: 63, accessKeyId: 128, secretAccessKey: 1024, region: 64, prefix: 512 }, req: ['endpoint', 'bucket', 'accessKeyId', 'secretAccessKey'] },
  // A connected cloud place carries no pasted secret: connectionId references the vault sign-in the Connect flow stored; account is a display-only email.
  dropbox: { str: { connectionId: 64, account: 256 }, req: ['connectionId'] },
  gdrive: { str: { connectionId: 64, account: 256 }, req: ['connectionId'] },
  onedrive: { str: { connectionId: 64, account: 256 }, req: ['connectionId'] },
};
const labelOk = (l) => l === undefined || (typeof l === 'string' && l.length <= 120);
function allowAddDestination(body) {
  if (!record(body) || typeof body.type !== 'string' || !body.type || body.type.length > 16) return false;
  // Dropbox, Google Drive and OneDrive are connectable now: each carries the Connect flow's opaque reference, handled by DEST_FIELDS below.
  const spec = DEST_FIELDS[body.type];
  if (!spec) return false;
  const allowed = new Set(['type', 'label', ...Object.keys(spec.str || {}), ...(spec.num || [])]);
  if (!Object.keys(body).every((k) => allowed.has(k)) || !labelOk(body.label)) return false;
  for (const [k, max] of Object.entries(spec.str || {})) { const v = body[k]; if (v !== undefined && (typeof v !== 'string' || v.length > max)) return false; }
  for (const k of (spec.num || [])) { const v = body[k]; if (v !== undefined) { const n = typeof v === 'number' ? v : Number(v); if (!Number.isInteger(n) || n < 1 || n > 65535) return false; } }
  for (const k of spec.req) { const v = body[k]; if (typeof v !== 'string' || v.trim().length === 0) return false; }
  if (spec.oneOf && !spec.oneOf.some((k) => typeof body[k] === 'string' && body[k].length > 0)) return false;
  return true;
}
function parse(path) {
  if (path === '/api/backups') return { kind: 'list' };
  if (path === '/api/backups/folder') return { kind: 'folder' };
  if (path === '/api/backups/retention') return { kind: 'retention' };
  if (path === '/api/backups/destinations') return { kind: 'destinations' };
  if (path === '/api/backups/ssh-hosts') return { kind: 'ssh-hosts' };
  if (path === '/api/backups/destinations/test') return { kind: 'dest-try' };
  if (path === '/api/backups/cloud/connect') return { kind: 'cloud-connect' };
  if (path === '/api/backups/sync') return { kind: 'sync' };
  if (path === '/api/backups/join') return { kind: 'join' };
  // QSL-01 Q5 (boards RC1–RC5): the recovery code and bringing a backup from another computer.
  if (path === '/api/backups/recovery-code') return { kind: 'recovery' };
  if (path === '/api/backups/bring/find') return { kind: 'bring-find' };
  if (path === '/api/backups/bring') return { kind: 'bring' };
  // REMOTE-DB-01: Settings › Database (owner only).
  if (path === '/api/backups/online') return { kind: 'online' };
  const om = /^\/api\/backups\/online\/(send|check|own-user|full-copy|recovery-key|unlock)$/.exec(path);
  if (om) return { kind: 'online-' + om[1] };
  const cm = /^\/api\/backups\/cloud\/connect\/([^/?#]+)(?:\/(cancel))?$/.exec(path);
  if (cm) return FLOW_ID.test(cm[1]) ? { kind: cm[2] ? 'cloud-cancel' : 'cloud-poll', flowId: cm[1] } : null;
  const dm = /^\/api\/backups\/destinations\/([^/?#]+)(?:\/(push|test|sync|folder))?$/.exec(path);
  if (dm) return DEST_ID.test(dm[1]) ? { kind: 'dest-' + (dm[2] || 'one'), destId: dm[1] } : null;
  const m = /^\/api\/backups\/([^/?#]+)(?:\/(restore|show|restore-with-code))?$/.exec(path);
  if (!m || !ID.test(m[1])) return null;
  return { kind: m[2] || 'one', id: m[1] };
}
export function backupsRoute(path) { return typeof path === 'string' && (path === '/api/backups' || path.startsWith('/api/backups/')); }
export function allowedBackups(method, path, body) {
  const r = parse(path);
  if (!r) return false;
  if (r.kind === 'list') {
    if (method === 'GET') return body === undefined;
    return method === 'POST' && record(body) && Object.keys(body).every(k => k === 'kind') && (body.kind === undefined || body.kind === 'manual' || body.kind === 'before-update');
  }
  if (r.kind === 'folder') return method === 'PUT' && record(body) && Object.keys(body).length === 1 && typeof body.folder === 'string' && body.folder.length > 0 && body.folder.length <= 1024;
  if (r.kind === 'retention') return method === 'PUT' && record(body) && Object.keys(body).length === 1 && Number.isInteger(body.keepDays) && body.keepDays >= 3 && body.keepDays <= 3650;
  if (r.kind === 'destinations') {
    if (method === 'GET') return body === undefined;
    return method === 'POST' && allowAddDestination(body);
  }
  if (r.kind === 'dest-try') return method === 'POST' && allowAddDestination(body);
  if (r.kind === 'cloud-connect') return method === 'POST' && record(body) && Object.keys(body).every((k) => k === 'provider' || k === 'appKey' || k === 'appSecret') && typeof body.provider === 'string' && body.provider.length > 0 && body.provider.length <= 16 && typeof body.appKey === 'string' && body.appKey.length > 0 && body.appKey.length <= 128 && (body.appSecret === undefined || (typeof body.appSecret === 'string' && body.appSecret.length > 0 && body.appSecret.length <= 512));
  if (r.kind === 'cloud-poll') return method === 'GET' && body === undefined;
  if (r.kind === 'cloud-cancel') return method === 'POST' && body === undefined;
  if (r.kind === 'ssh-hosts') return method === 'GET' && body === undefined;
  if (r.kind === 'dest-test') return method === 'POST' && body === undefined;
  if (r.kind === 'dest-push') return method === 'POST' && (body === undefined || (record(body) && Object.keys(body).every(k => k === 'backupId') && (body.backupId === undefined || (typeof body.backupId === 'string' && ID.test(body.backupId)))));
  if (r.kind === 'dest-one') return method === 'DELETE' && body === undefined;
  // SYNC-BACKUP-01: turn sync on/off for one place; read the sync; sync now (with the owner's both-changed answer).
  if (r.kind === 'dest-sync') return method === 'PUT' && record(body) && Object.keys(body).length === 1 && typeof body.on === 'boolean';
  if (r.kind === 'dest-folder') return method === 'PUT' && record(body) && Object.keys(body).length === 1 && typeof body.folder === 'string' && body.folder.length <= 1024;
  if (r.kind === 'sync') {
    if (method === 'GET') return body === undefined;
    if (method !== 'POST') return false;
    if (body === undefined) return true;
    if (!record(body)) return false;
    const keys = Object.keys(body).sort().join(',');
    // SB3a: Move work here (force: the other computer did not answer), or Not now.
    if (keys === 'move') return body.move === true;
    if (keys === 'force,move') return body.move === true && body.force === true;
    if (keys === 'standby') return body.standby === true;
    return Object.keys(body).every(k => k === 'keep') && (body.keep === undefined || body.keep === 'here' || body.keep === 'there');
  }
  // SB2: a new computer brings the owner's data from the computer that allowed it (owner, explicit).
  if (r.kind === 'join') {
    if (method === 'GET') return body === undefined;
    return method === 'POST' && record(body) && Object.keys(body).length === 2 && JOIN_DEVICE.test(body.deviceId) && body.confirmed === true;
  }
  if (r.kind === 'online') {
    if (method === 'GET' || method === 'DELETE') return body === undefined;
    return method === 'POST' && placeOnly(body);
  }
  if (r.kind === 'online-send' || r.kind === 'online-full-copy') return method === 'POST' && body === undefined;
  if (r.kind === 'online-check' || r.kind === 'online-own-user') return method === 'POST' && placeOnly(body);
  if (r.kind === 'online-recovery-key') return method === 'GET' && body === undefined;
  // DB4 1b: open the work with the recovery key when no other computer is on.
  if (r.kind === 'online-unlock') return method === 'POST' && record(body) && Object.keys(body).length === 2 && typeof body.placeId === 'string' && DEST_ID.test(body.placeId) && typeof body.key === 'string' && body.key.length > 0 && body.key.length <= 200;
  if (r.kind === 'restore' || r.kind === 'show') return method === 'POST' && body === undefined;
  // The code is made and shown only to the page on this computer; an agent never asks for it here.
  if (r.kind === 'recovery') return (method === 'GET' || method === 'POST') && body === undefined;
  if (r.kind === 'restore-with-code') return method === 'POST' && record(body) && Object.keys(body).length === 1 && typeof body.code === 'string' && body.code.length > 0 && body.code.length <= 100;
  if (r.kind === 'bring-find') return method === 'POST' && record(body) && Object.keys(body).length === 1 && folderPath(body.folder);
  if (r.kind === 'bring') return method === 'POST' && record(body) && Object.keys(body).length === 2 && folderPath(body.folder) && ID.test(body.id);
  return method === 'DELETE' && body === undefined;
}
const folderPath = (f) => typeof f === 'string' && f.length > 0 && f.length <= 4096;
const placeOnly = (body) => record(body) && Object.keys(body).length === 1 && typeof body.placeId === 'string' && DEST_ID.test(body.placeId);
const ms = (v) => Number.isSafeInteger(v) && v > 0 ? v : null;
const POWERS = ['root', 'sudo', 'limited'];
/** REMOTE-DB-01: the state of the work online. Never a key or a sign-in. */
function onlineView(v) {
  const p = record(v.place) && DEST_ID.test(v.place.id) ? { id: v.place.id, label: str(v.place.label, 120), type: DEST_TYPES.includes(v.place.type) ? v.place.type : 'folder', where: str(v.place.where, 300) } : null;
  return {
    on: v.on === true, placeId: DEST_ID.test(v.placeId) ? v.placeId : null, since: iso(v.since), busy: v.busy === true,
    waiting: num(v.waiting), lastSentAt: ms(v.lastSentAt), lastReceivedAt: ms(v.lastReceivedAt),
    problem: typeof v.problem === 'string' ? v.problem.slice(0, 64) : null, problemAt: ms(v.problemAt), needsUpdate: v.needsUpdate === true,
    computers: Array.isArray(v.computers) ? v.computers.slice(0, 20).filter(record).map(c => ({ id: str(c.id, 64), me: c.me === true, lastAt: ms(c.lastAt) })) : [],
    place: p,
  };
}

function backup(b) {
  const v = record(b) ? b : {};
  const p = record(v.parts) ? v.parts : {};
  return { id: ID.test(v.id) ? v.id : '', kind: KINDS.includes(v.kind) ? v.kind : 'manual', at: iso(v.at) ?? new Date(0).toISOString(), checked: v.checked === true, size: num(v.size),
    parts: { data: p.data === true, audit: p.audit === true, keys: p.keys === true }, keepUntil: iso(v.keepUntil),
    madeOn: typeof v.madeOn === 'string' ? v.madeOn.slice(0, 80) : null, needsCode: v.needsCode === true, sealed: v.sealed === true };
}
const CODE = /^[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){5}$/;
function recoveryView(v) {
  if (typeof v.code === 'string') return { code: CODE.test(v.code) ? v.code : '', createdAt: iso(v.createdAt) };
  return { hasCode: v.hasCode === true, createdAt: iso(v.createdAt), current: v.current === true, waitUntil: iso(v.waitUntil), asked: v.asked === true };
}
function found(f) {
  const v = record(f) ? f : {};
  return { id: ID.test(v.id) ? v.id : '', kind: KINDS.includes(v.kind) ? v.kind : 'manual', at: iso(v.at) ?? new Date(0).toISOString(), madeOn: typeof v.madeOn === 'string' ? v.madeOn.slice(0, 80) : null, usable: v.usable === true };
}
function status(s) {
  if (!record(s) || s.available !== true) return { available: false, reason: str(record(s) ? s.reason : '', 200) || 'Backups are not available' };
  const k = record(s.keeps) ? s.keeps : {};
  const e = record(s.lastError) ? s.lastError : null;
  const r = record(s.lastRestore) ? s.lastRestore : null;
  return {
    available: true, folder: str(s.folder, 1024), cloud: s.cloud === true, defaultFolder: str(s.defaultFolder, 1024), runsAt: /^\d\d:\d\d$/.test(s.runsAt) ? s.runsAt : '03:00',
    keeps: { days: num(k.days), sundays: num(k.sundays), beforeUpdateDays: num(k.beforeUpdateDays), min: num(k.min) || 3, max: num(k.max) || 3650, presets: Array.isArray(k.presets) ? k.presets.filter(Number.isInteger).slice(0, 8) : [] }, running: s.running === true,
    last: record(s.last) ? backup(s.last) : null, next: iso(s.next) ?? new Date(0).toISOString(),
    lastError: e ? { message: str(e.message, 300), at: iso(e.at) ?? new Date(0).toISOString() } : null,
    lastRestore: r ? { id: str(r.id, 64), at: iso(r.at) ?? new Date(0).toISOString(), ok: r.ok === true, ...(typeof r.error === 'string' ? { error: str(r.error, 300) } : {}) } : null,
    backups: Array.isArray(s.backups) ? s.backups.slice(0, 500).map(backup).filter(b => b.id) : [],
  };
}
const DEST_TYPES = ['folder', 'sftp', 'webdav', 's3', 'gdrive', 'dropbox', 'onedrive'];
// Only these config keys ever pass back out, per type — an allow-list, so a secret
// can never reach the page even if one somehow landed in config (it never does:
// secrets live in the vault, keyed by credentialId, which is also never projected).
const SAFE_CONFIG = {
  folder: ['folder'], sftp: ['host', 'port', 'username', 'path', 'hostKeyHash'], webdav: ['url', 'username'],
  s3: ['endpoint', 'region', 'bucket', 'prefix', 'accessKeyId'], gdrive: ['account'], dropbox: ['account'], onedrive: ['account'],
};
/** A backup place: its label and non-secret settings plus status — never any secret. */
function destination(d) {
  const v = record(d) ? d : {};
  const type = DEST_TYPES.includes(v.type) ? v.type : 'folder';
  const cfg = record(v.config) ? v.config : {};
  const s = record(v.status) ? v.status : {};
  const config = {};
  for (const k of (SAFE_CONFIG[type] || [])) { const val = cfg[k]; if (typeof val === 'string') config[k] = val.slice(0, 1024); else if (typeof val === 'number') config[k] = String(val); }
  return {
    id: str(v.id, 64), type, label: str(v.label, 120),
    folder: str(cfg.folder, 1024), config, enabled: v.enabled === true, sync: v.sync === true, createdAt: iso(v.createdAt) ?? new Date(0).toISOString(),
    status: { lastPushAt: iso(s.lastPushAt), lastOkAt: iso(s.lastOkAt), lastError: typeof s.lastError === 'string' ? s.lastError.slice(0, 300) : null, lastErrorAt: iso(s.lastErrorAt), lastVerifiedAt: iso(s.lastVerifiedAt), backups: num(s.backups) },
  };
}

/** Which computer sent a sync: a name to show, nothing more. */
function origin(o) {
  return record(o) && typeof o.computer === 'string' && o.computer.trim() ? { computer: o.computer.slice(0, 80), instance: str(o.instance, 40) } : null;
}
function placeBackup(p) {
  const v = record(p) ? p : {};
  return ID.test(v.id) ? { id: v.id, createdAt: iso(v.createdAt) ?? new Date(0).toISOString(), origin: origin(v.origin) } : null;
}
const DIRECTIONS = ['sent', 'brought'];
/** SYNC-BACKUP-01: the sync place and the last sync, for the footer button and the Backups page. */
function syncStatus(v) {
  const place = record(v.place) && DEST_ID.test(v.place.id) ? { id: v.place.id, label: str(v.place.label, 120), type: DEST_TYPES.includes(v.place.type) ? v.place.type : 'folder' } : null;
  const newer = record(v.newer) ? placeBackup(v.newer) : null;
  const e = record(v.error) ? v.error : null;
  return {
    place, lastSyncAt: iso(v.lastSyncAt), lastSyncFrom: origin(v.lastSyncFrom), lastDirection: DIRECTIONS.includes(v.lastDirection) ? v.lastDirection : null,
    changed: v.changed === true, newer: newer ? { ...newer, bothChanged: v.newer.bothChanged === true } : null,
    error: e ? { message: str(e.message, 300), at: iso(e.at) ?? new Date(0).toISOString() } : null,
    thisComputer: str(v.thisComputer, 80), running: v.running === true,
    otherActive: otherActive(v.otherActive), standby: v.standby === true,
  };
}
const JOIN_DEVICE = /^[a-f0-9-]{36}$/;
const JOIN_RESULTS = ['brought', 'wait', 'none', 'unavailable'];
/** SB2: the computer this one may bring the owner's data from, and how bringing went. Never a key or a sign-in. */
function joinAnswer(v) {
  if (typeof v.result !== 'string') {
    const f = record(v.from) && JOIN_DEVICE.test(v.from.deviceId) ? { deviceId: v.from.deviceId, label: str(v.from.label, 64) } : null;
    return { from: f };
  }
  const result = JOIN_RESULTS.includes(v.result) ? v.result : 'unavailable';
  if (result === 'brought') return { result, backupId: ID.test(v.backupId) ? v.backupId : '', from: origin(v.from), undoId: ID.test(v.undoId) ? v.undoId : '', restarting: v.restarting === true };
  if (result === 'none') return { result, reason: v.reason === 'sync_off' ? 'sync_off' : 'nothing_to_bring' };
  return { result };
}
/** SB3a: the computer that works now: a name and times only. */
function otherActive(o) {
  return record(o) && typeof o.computer === 'string' && o.computer.trim() ? { computer: o.computer.slice(0, 80), at: iso(o.at) ?? new Date(0).toISOString(), lastSyncAt: iso(o.lastSyncAt), stale: o.stale === true } : null;
}
const RESULTS = ['off', 'up-to-date', 'sent', 'brought', 'both-changed', 'other-active', 'other-unreachable', 'standby'];
function syncResult(v) {
  const result = RESULTS.includes(v.result) ? v.result : 'off';
  if (result === 'sent') return { result, backupId: ID.test(v.backupId) ? v.backupId : '' };
  if (result === 'brought') return { result, backupId: ID.test(v.backupId) ? v.backupId : '', from: origin(v.from), undoId: ID.test(v.undoId) ? v.undoId : '', restarting: v.restarting === true };
  if (result === 'both-changed') return { result, there: placeBackup(v.there), here: { computer: str(record(v.here) ? v.here.computer : '', 80) } };
  if (result === 'other-active') return { result, ...(otherActive(v) ?? { computer: 'Your other computer', at: new Date(0).toISOString(), lastSyncAt: null, stale: false }) };
  if (result === 'other-unreachable') return { result, computer: str(v.computer, 80) || 'Your other computer', lastSyncAt: iso(v.lastSyncAt) };
  return { result };
}

/** One SSH server the owner can pick for an SFTP place: names and addresses only, never a key's contents. */
function sshHost(h) {
  const o = record(h) ? h : {};
  return {
    alias: str(o.alias, 120),
    host: typeof o.host === 'string' ? o.host.slice(0, 255) : null,
    port: Number.isInteger(o.port) && o.port > 0 ? o.port : null,
    login: typeof o.login === 'string' ? o.login.slice(0, 128) : null,
    keyName: typeof o.keyName === 'string' ? o.keyName.slice(0, 255) : null,
  };
}

/** Only what the page shows passes back. */
export function backupsResponse(path, status_, body) {
  const v = record(body) ? body : {};
  if (status_ !== 200) return { code: typeof v.code === 'string' ? v.code.slice(0, 64) : 'unavailable', ...(typeof v.error === 'string' ? { error: v.error.slice(0, 300) } : {}) };
  const r = parse(path);
  if (!r) return { code: 'unavailable' };
  if (r.kind === 'list') return record(v.backup) ? { backup: backup(v.backup) } : status(v);
  if (r.kind === 'folder') return { folder: str(v.folder, 1024), cloud: v.cloud === true };
  if (r.kind === 'retention') return { keepDays: Number.isInteger(v.keepDays) ? v.keepDays : 0 };
  if (r.kind === 'destinations') return record(v.destination) ? { destination: destination(v.destination) } : { destinations: Array.isArray(v.destinations) ? v.destinations.slice(0, 50).map(destination) : [] };
  if (r.kind === 'dest-push' || r.kind === 'dest-folder') return { destination: destination(v.destination) };
  if (r.kind === 'dest-test' || r.kind === 'dest-try') return { ok: v.ok === true };
  if (r.kind === 'cloud-connect') return { flowId: FLOW_ID.test(v.flowId) ? v.flowId : '' };
  if (r.kind === 'cloud-poll') {
    const status = v.status === 'connected' || v.status === 'error' ? v.status : 'waiting';
    if (status === 'connected') return { status, connectionId: CONN_ID.test(v.connectionId) ? v.connectionId : '', account: typeof v.account === 'string' ? v.account.slice(0, 256) : null };
    if (status === 'error') return { status, error: str(v.error, 200) };
    // Device-code (OneDrive) waiting: show the owner the short code + verification URL. Nothing secret.
    return {
      status,
      ...(typeof v.userCode === 'string' && v.userCode ? { userCode: v.userCode.slice(0, 32) } : {}),
      ...(typeof v.verificationUri === 'string' && /^https:\/\//.test(v.verificationUri) ? { verificationUri: v.verificationUri.slice(0, 256) } : {}),
    };
  }
  if (r.kind === 'cloud-cancel') return { cancelled: v.cancelled === true };
  if (r.kind === 'ssh-hosts') return { hosts: Array.isArray(v.hosts) ? v.hosts.slice(0, 200).map(sshHost) : [] };
  if (r.kind === 'dest-one') return { deleted: v.deleted === true };
  if (r.kind === 'dest-sync') return { syncId: DEST_ID.test(v.syncId) ? v.syncId : null, previous: DEST_ID.test(v.previous) ? v.previous : null };
  if (r.kind === 'sync') return typeof v.result === 'string' ? syncResult(v) : syncStatus(v);
  if (r.kind === 'join') return joinAnswer(v);
  if (r.kind === 'online' || r.kind === 'online-send' || r.kind === 'online-full-copy') return onlineView(v);
  if (r.kind === 'online-check') return { label: str(v.label, 120), where: str(v.where, 300), power: POWERS.includes(v.power) ? v.power : 'limited' };
  if (r.kind === 'online-own-user') return { placeId: DEST_ID.test(v.placeId) ? v.placeId : '' };
  if (r.kind === 'online-recovery-key') return { key: typeof v.key === 'string' && /^[0-9A-Z]{4}(?:-[0-9A-Z]{4}){12}$/.test(v.key) ? v.key : '' };
  if (r.kind === 'online-unlock') return { restarting: v.restarting === true, undoId: ID.test(v.undoId) ? v.undoId : '' };
  if (r.kind === 'recovery') return recoveryView(v);
  if (r.kind === 'bring-find') return { folder: str(v.folder, 4096), backups: Array.isArray(v.backups) ? v.backups.slice(0, 400).map(found).filter((x) => x.id) : [] };
  if (r.kind === 'bring') return { backup: backup(v.backup) };
  if (r.kind === 'restore-with-code') return { restarting: v.restarting === true, undoId: ID.test(v.undoId) ? v.undoId : '' };
  if (r.kind === 'restore') return { restarting: v.restarting === true, undoId: ID.test(v.undoId) ? v.undoId : '' };
  if (r.kind === 'show') return { shown: v.shown === true };
  return { deleted: v.deleted === true };
}
