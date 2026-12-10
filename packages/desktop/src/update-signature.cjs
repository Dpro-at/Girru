'use strict';
/**
 * Signed app updates (QSL-01 Q8).
 *
 * Every release carries SHA256SUMS.sig.json next to its SHA256SUMS-<platform>.txt
 * files: a statement naming the version and the SHA-256 of each sums file, signed
 * by the owner's update key with a composite signature (Ed25519 and ML-DSA-65,
 * NIST FIPS 204; both must verify). The update key is a different key from the
 * Store key; its private part is made and kept offline by the owner
 * (packages/backend/scripts/update-signing.ts) and is never on GitHub or a server.
 *
 * The updater refuses an update when, with a key pinned below:
 *   - the signature file is missing, or either signature part does not verify;
 *   - the statement is for another version, or the sums file differs from it;
 *   - the statement's sequence is lower than one this computer already took
 *     (rollback), or the same sequence comes with a different statement.
 * A changed zip/installer is then caught by its checksum in the signed sums file.
 *
 * Byte format, the same as packages/backend/src/security/qsl/signatures.ts:
 *   signed text    = "girru-qsl/v1/sig\n" + alg + "\n" + "update.sums" + "\n" + canonical JSON of the statement
 *   ML-DSA context = "girru-qsl/v1/" + alg
 *   signature      = "gqs1:" + base64url(JSON {v:1, alg, c, q})
 *
 * This file uses node:crypto only. The app runs it with its bundled Node (the one
 * that runs the backend), whose OpenSSL has ML-DSA: `node update-signature.cjs`
 * reads one JSON request on stdin and prints one JSON answer.
 */
const { createHash, createPublicKey, verify } = require('node:crypto');

const ALG = 'ED25519+MLDSA65';
const LABEL = 'update.sums';
const SIG_FILE = 'SHA256SUMS.sig.json';
const KEY_ID = /^[a-z0-9][a-z0-9-]{2,40}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
const SUMS_NAME = /^SHA256SUMS-(mac-arm64|mac-x64|win-x64|linux-x64)\.txt$/;
const DAY = 86_400_000;

/**
 * The update keys this app trusts. Empty = update signatures are not checked yet
 * (the checksum check still runs). The owner's key goes here before the first
 * signed release; a key that must stop being trusted gets `revoked: true`.
 */
const UPDATE_KEYS = Object.freeze([]);

class UpdateSignatureError extends Error {
  constructor(reason) { super(`update signature: ${reason}`); this.reason = reason; }
}

const b64url = b => Buffer.from(b).toString('base64url');
function fromB64url(text, length) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text)) throw new UpdateSignatureError('bad_format');
  const b = Buffer.from(text, 'base64url');
  if (b64url(b) !== text || (length !== undefined && b.length !== length)) throw new UpdateSignatureError('bad_format');
  return b;
}

function canonical(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') { if (!Number.isFinite(value)) throw new UpdateSignatureError('bad_statement'); return JSON.stringify(value); }
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
}

/** A JSON object with exactly these keys (no more, no fewer, no repeats). */
function exactObject(text, keys) {
  let r;
  try { r = JSON.parse(text); } catch { throw new UpdateSignatureError('bad_statement'); }
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw new UpdateSignatureError('bad_statement');
  const got = Object.keys(r).sort();
  if (got.join(',') !== [...keys].sort().join(',')) throw new UpdateSignatureError('bad_statement');
  return r;
}

const sha256Hex = text => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

/** 1.4.0 → 1004000: the sequence a release's statement must carry. */
function versionSeq(version) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(version));
  if (!m) return null;
  return Number(m[1]) * 1_000_000 + Number(m[2]) * 1_000 + Number(m[3]);
}

function decodeKey(text) {
  if (typeof text !== 'string' || !text.startsWith('gqp1:')) throw new UpdateSignatureError('bad_key');
  const r = exactObject(fromB64url(text.slice(5)).toString('utf8'), ['v', 'alg', 'c', 'q']);
  if (r.v !== 1 || r.alg !== ALG) throw new UpdateSignatureError('bad_key');
  let classic, pq;
  try {
    classic = createPublicKey({ key: fromB64url(r.c), format: 'der', type: 'spki' });
    pq = createPublicKey({ key: fromB64url(r.q), format: 'der', type: 'spki' });
  } catch { throw new UpdateSignatureError('bad_key'); }
  if (classic.asymmetricKeyType !== 'ed25519' || pq.asymmetricKeyType !== 'ml-dsa-65') throw new UpdateSignatureError('bad_key');
  return { classic, pq };
}

function verifyComposite(keyText, message, signature) {
  const key = decodeKey(keyText);
  if (typeof signature !== 'string' || !signature.startsWith('gqs1:')) throw new UpdateSignatureError('bad_signature');
  let r;
  try { r = exactObject(fromB64url(signature.slice(5)).toString('utf8'), ['v', 'alg', 'c', 'q']); } catch { throw new UpdateSignatureError('bad_signature'); }
  if (r.v !== 1 || r.alg !== ALG) throw new UpdateSignatureError('bad_signature');
  let ok = false;
  try {
    const data = Buffer.concat([Buffer.from(`girru-qsl/v1/sig\n${ALG}\n${LABEL}\n`, 'utf8'), Buffer.from(message, 'utf8')]);
    ok = verify(null, data, key.classic, fromB64url(r.c, 64))
      && verify(null, data, { key: key.pq, context: Buffer.from(`girru-qsl/v1/${ALG}`, 'utf8') }, fromB64url(r.q, 3309));
  } catch { ok = false; }
  if (!ok) throw new UpdateSignatureError('bad_signature');
}

/** The statement, without its signature (signer and verifier build the same text). */
function statementText(s) { return canonical({ v: s.v, keyId: s.keyId, seq: s.seq, version: s.version, issued: s.issued, files: s.files }); }

function parseStatement(sigText) {
  const r = exactObject(sigText, ['v', 'keyId', 'seq', 'version', 'issued', 'files', 'sig']);
  const f = r.files;
  const ok = r.v === 1 && typeof r.keyId === 'string' && KEY_ID.test(r.keyId)
    && typeof r.version === 'string' && versionSeq(r.version) !== null && r.seq === versionSeq(r.version)
    && typeof r.issued === 'string' && ISO.test(r.issued)
    && f && typeof f === 'object' && !Array.isArray(f) && Object.keys(f).length >= 1 && Object.keys(f).length <= 4
    && Object.entries(f).every(([name, hex]) => SUMS_NAME.test(name) && typeof hex === 'string' && HEX64.test(hex))
    && typeof r.sig === 'string';
  if (!ok) throw new UpdateSignatureError('bad_statement');
  return r;
}

/**
 * Checks one release before its download is trusted.
 *   sigText  SHA256SUMS.sig.json (null when the release has none)
 *   sumsText / sumsName  the sums file for this computer
 *   state    { seq, digest } of the last statement this computer took, or null
 * Returns { mode: 'not_checked' } with no key pinned, else { mode: 'signed', state, keyId }.
 * Throws UpdateSignatureError when the update must not be installed.
 */
function checkUpdateSignature({ sigText, sumsText, sumsName, version, keys = UPDATE_KEYS, state = null, now = Date.now() }) {
  if (!keys.length) return { mode: 'not_checked' };
  if (typeof sigText !== 'string') throw new UpdateSignatureError('unsigned');
  const s = parseStatement(sigText);
  const key = keys.find(k => k.keyId === s.keyId);
  if (!key) throw new UpdateSignatureError('unknown_key');
  if (key.revoked) throw new UpdateSignatureError('revoked_key');
  verifyComposite(key.publicKey, statementText(s), s.sig);
  if (s.version !== version) throw new UpdateSignatureError('wrong_version');
  if (!SUMS_NAME.test(sumsName) || s.files[sumsName] !== sha256Hex(String(sumsText))) throw new UpdateSignatureError('file_mismatch');
  if (Date.parse(s.issued) > now + DAY) throw new UpdateSignatureError('not_yet_valid');
  const digest = sha256Hex(sigText);
  if (state && Number.isSafeInteger(state.seq)) {
    if (s.seq < state.seq) throw new UpdateSignatureError('rollback');
    if (s.seq === state.seq && digest !== state.digest) throw new UpdateSignatureError('replaced');
  }
  return { mode: 'signed', state: { seq: s.seq, digest }, keyId: s.keyId };
}

/** One request (JSON text) → one answer, as plain data; used by the bundled Node. */
function answer(requestText) {
  try {
    const q = JSON.parse(requestText);
    return { ok: true, result: checkUpdateSignature({ sigText: q.sigText, sumsText: q.sumsText, sumsName: q.sumsName, version: q.version, state: q.state, now: Date.now() }) };
  } catch (e) {
    return { ok: false, reason: e instanceof UpdateSignatureError ? e.reason : 'bad_request' };
  }
}

/**
 * Runs the check with the app's bundled Node (Electron's own crypto has no ML-DSA).
 * The app is packed in an asar archive that Node cannot open by path, so this
 * file's text is passed with -e and the request as the one argument.
 */
function checkWithNode(nodePath, request, { execFile = require('node:child_process').execFile, source = require('node:fs').readFileSync(__filename, 'utf8') } = {}) {
  const program = `${source}\n;process.stdout.write(JSON.stringify(module.exports.answer(process.argv[1])));`;
  return new Promise((resolve, reject) => {
    execFile(nodePath, ['-e', program, JSON.stringify(request)], { timeout: 60_000, maxBuffer: 64 * 1024, windowsHide: true }, (error, stdout) => {
      if (error) { reject(new UpdateSignatureError('checker_failed')); return; }
      let out;
      try { out = JSON.parse(String(stdout)); } catch { reject(new UpdateSignatureError('checker_failed')); return; }
      if (out && out.ok === true && out.result) resolve(out.result);
      else reject(new UpdateSignatureError(out && typeof out.reason === 'string' ? out.reason : 'checker_failed'));
    });
  });
}

module.exports = { ALG, LABEL, SIG_FILE, UPDATE_KEYS, UpdateSignatureError, canonical, statementText, versionSeq, sha256Hex, checkUpdateSignature, answer, checkWithNode };
