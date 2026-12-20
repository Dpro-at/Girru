// QSL-01 Q8: signed app updates. A composite (Ed25519 + ML-DSA-65) signature over the
// release's sums files; the updater refuses a missing or changed signature, a changed
// sums file, a statement for another version and a rollback. Test keys only; no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const S = require('../src/update-signature.cjs');
const { createUpdater } = require('../src/app-update.cjs');

const b64 = b => Buffer.from(b).toString('base64url');
function makeKey() {
  const c = crypto.generateKeyPairSync('ed25519'), q = crypto.generateKeyPairSync('ml-dsa-65');
  const der = k => b64(k.export({ format: 'der', type: 'spki' }));
  return { privateKey: { c: c.privateKey, q: q.privateKey }, publicKey: 'gqp1:' + b64(JSON.stringify({ v: 1, alg: S.ALG, c: der(c.publicKey), q: der(q.publicKey) })) };
}
function signText(key, text) {
  const data = Buffer.concat([Buffer.from(`girru-qsl/v1/sig\n${S.ALG}\n${S.LABEL}\n`), Buffer.from(text)]);
  const c = crypto.sign(null, data, key.privateKey.c);
  const q = crypto.sign(null, data, { key: key.privateKey.q, context: Buffer.from(`girru-qsl/v1/${S.ALG}`) });
  return 'gqs1:' + b64(JSON.stringify({ v: 1, alg: S.ALG, c: b64(c), q: b64(q) }));
}
function statement(key, { keyId = 'update-test', version = '1.4.0', files, issued = '2026-12-10T10:00:00.000Z', seq } = {}) {
  const s = { v: 1, keyId, seq: seq ?? S.versionSeq(version), version, issued, files };
  return JSON.stringify({ ...s, sig: signText(key, S.statementText(s)) }, null, 2) + '\n';
}

const key = makeKey(), other = makeKey();
const keys = [{ keyId: 'update-test', publicKey: key.publicKey }];
const sumsName = 'SHA256SUMS-mac-arm64.txt';
const sumsText = `${'a'.repeat(64)}  Girru-1.4.0-mac-arm64.zip\n`;
const files = { [sumsName]: S.sha256Hex(sumsText), 'SHA256SUMS-win-x64.txt': 'b'.repeat(64) };
const now = Date.parse('2026-12-10T12:00:00Z');
const check = (o = {}) => S.checkUpdateSignature({ sigText: statement(key, { files }), sumsText, sumsName, version: '1.4.0', keys, state: null, now, ...o });
const refused = (reason, o) => assert.throws(() => check(o), e => e instanceof S.UpdateSignatureError && e.reason === reason, reason);

test('a signed statement for this version and sums file is accepted', () => {
  const r = check();
  assert.equal(r.mode, 'signed');
  assert.equal(r.state.seq, 1_004_000);
  assert.equal(S.checkUpdateSignature({ sigText: null, sumsText, sumsName, version: '1.4.0', keys: [], now }).mode, 'not_checked', 'no key pinned: not checked');
});

test('missing, changed or foreign signatures are refused', () => {
  refused('unsigned', { sigText: null });
  const good = JSON.parse(statement(key, { files }));
  const inner = JSON.parse(Buffer.from(good.sig.slice(5), 'base64url'));
  for (const part of ['c', 'q']) {
    const bytes = Buffer.from(inner[part], 'base64url'); bytes[5] ^= 1;
    const bad = { ...good, sig: 'gqs1:' + b64(JSON.stringify({ ...inner, [part]: b64(bytes) })) };
    refused('bad_signature', { sigText: JSON.stringify(bad) });
  }
  refused('bad_signature', { sigText: statement(other, { files }) }); // the right key id, another key
  refused('unknown_key', { sigText: statement(key, { files, keyId: 'update-other' }) });
  refused('revoked_key', { keys: [{ ...keys[0], revoked: true }] });
  const changed = JSON.parse(statement(key, { files })); changed.issued = '2026-12-09T10:00:00.000Z';
  refused('bad_signature', { sigText: JSON.stringify(changed) });
});

test('a changed sums file, another version, a future date or a rollback is refused', () => {
  refused('file_mismatch', { sumsText: sumsText.replace('a', 'c') });
  refused('file_mismatch', { sumsName: 'SHA256SUMS-mac-x64.txt' });
  refused('wrong_version', { version: '1.5.0' });
  refused('bad_statement', { sigText: statement(key, { files, seq: 7 }) }); // seq must follow the version
  refused('not_yet_valid', { sigText: statement(key, { files, issued: '2026-12-20T10:00:00.000Z' }) });
  refused('rollback', { state: { seq: 1_005_000, digest: 'x' } });
  refused('replaced', { state: { seq: 1_004_000, digest: 'x' } });
  const sigText = statement(key, { files });
  const same = check({ sigText });
  assert.equal(check({ sigText, state: same.state }).mode, 'signed', 'the same statement again is fine');
  refused('replaced', { state: same.state }); // a newly made statement with the same seq
});

test('the bundled-Node path gives the same answers (the app runs the check there)', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'update-signature.cjs'), 'utf8')
    .replace(/const UPDATE_KEYS = Object\.freeze\(\[[\s\S]*?\]\);/, `const UPDATE_KEYS = Object.freeze(${JSON.stringify(keys)});`);
  const request = { sigText: statement(key, { files, issued: new Date().toISOString() }), sumsText, sumsName, version: '1.4.0', state: null };
  const ok = await S.checkWithNode(process.execPath, request, { source });
  assert.equal(ok.mode, 'signed');
  await assert.rejects(S.checkWithNode(process.execPath, { ...request, sumsText: 'changed' }, { source }), e => e.reason === 'file_mismatch');
  await assert.rejects(S.checkWithNode(process.execPath, { ...request, sigText: null }, { source }), e => e.reason === 'unsigned');
});

function updater({ sig = 'good', sumsOk = true, zipOk = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-update-sig-'));
  const apps = path.join(dir, 'Applications'); fs.mkdirSync(path.join(apps, 'Girru.app', 'Contents', 'MacOS'), { recursive: true });
  const zipBytes = Buffer.from('zip of 1.4.0');
  const sums = `${crypto.createHash('sha256').update(zipBytes).digest('hex')}  Girru-1.4.0-mac-arm64.zip\n`;
  const signedSums = { [sumsName]: S.sha256Hex(sums) };
  const sigText = sig === 'good' ? statement(key, { files: signedSums, issued: '2026-10-31T10:00:00.000Z' }) : sig === 'old' ? statement(key, { files: signedSums, version: '1.3.9', issued: '2026-10-31T10:00:00.000Z' }) : null;
  const url = n => `https://github.com/Dpro-at/Girru/releases/download/v1.4.0/${n}`;
  const assets = ['Girru-1.4.0-mac-arm64.zip', sumsName, ...(sigText ? [S.SIG_FILE] : [])].map(name => ({ name, browser_download_url: url(name) }));
  const calls = [];
  const u = createUpdater({
    currentVersion: '1.3.2', settingsDir: dir, platform: 'darwin', arch: 'arm64', execPath: path.join(apps, 'Girru.app', 'Contents', 'MacOS', 'Girru'),
    now: () => Date.parse('2026-10-31T12:00:00Z'), updateKeys: keys,
    fetchRelease: async () => ({ tag_name: 'v1.4.0', draft: false, prerelease: false, html_url: 'https://github.com/Dpro-at/Girru/releases/tag/v1.4.0', assets }),
    download: async (u2, opts = {}) => {
      if (u2.endsWith('.sig.json')) { calls.push('sig'); return sigText; }
      if (u2.endsWith('.txt')) { calls.push('sums'); return sumsOk ? sums : sums.replace(/^./, '0'); }
      calls.push('zip'); const bytes = zipOk ? zipBytes : Buffer.from('changed zip'); fs.writeFileSync(opts.file, bytes); return crypto.createHash('sha256').update(bytes).digest('hex');
    },
    backUp: async () => { calls.push('backup'); return { ok: true, id: 'x' }; },
    unpack: async (_zip, to) => { calls.push('unpack'); fs.mkdirSync(path.join(to, 'Girru.app')); },
    readApp: async () => ({ id: 'app.dpro.desktop', version: '1.4.0' }), keepPrevious: false, relaunch: () => calls.push('relaunch'),
  });
  return { u, dir, calls };
}

test('the updater installs a signed update and records its sequence', async () => {
  const { u, dir, calls } = updater();
  await u.check();
  assert.equal(u.view().update.canInstall, true);
  const v = await u.install();
  assert.equal(v.error, null);
  assert.deepEqual(calls, ['sums', 'sig', 'zip', 'backup', 'unpack', 'relaunch']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'update-signature.json'), 'utf8')).seq, 1_004_000);
});

test('the updater refuses an unsigned release, a changed sums file, a statement for another version and a changed zip', async () => {
  const unsigned = updater({ sig: null });
  await unsigned.u.check();
  assert.equal(unsigned.u.view().update.canInstall, false, 'no signature file: no install button');
  for (const [o, pattern] of [[{ sumsOk: false }, /not signed by Girru \(file_mismatch\)/], [{ sig: 'old' }, /not signed by Girru \(wrong_version\)/], [{ zipOk: false }, /does not match its checksum/]]) {
    const { u, calls } = updater(o);
    await u.check();
    const v = await u.install();
    assert.match(v.error, pattern);
    assert.equal(calls.includes('backup'), false, 'nothing is backed up or replaced');
    assert.equal(calls.includes('unpack'), false);
  }
});

test('the shipping trust roots require signed updates', () => {
  assert.ok(S.UPDATE_KEYS.some(key => !key.revoked && key.keyId === 'update-girru-2026' && key.publicKey.startsWith('gqp1:')));
  assert.throws(() => S.checkUpdateSignature({ sigText: null }), error => error.reason === 'unsigned');
});
