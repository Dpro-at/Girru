'use strict';
/**
 * Pull the current approved Terms and Privacy policy from girru.dev into
 * packages/backend/legal/policy-snapshot.json before a release is staged.
 *
 * The app still reads the live policy first. The bundled copy is used only
 * when girru.dev cannot be reached (no internet, a blocked or inspected
 * connection), so a first start never stops on "policies could not be verified".
 * The backend checks the copy with the same rules as the live policy.
 *
 * Usage: node packages/desktop/scripts/refresh-legal-snapshot.cjs [--check]
 *   --check  fail when the committed copy differs from the live policy (nothing is written)
 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const ORIGIN = 'https://girru.dev';
const FILE = path.resolve(__dirname, '..', '..', 'backend', 'legal', 'policy-snapshot.json');

async function get(pathname) {
  const response = await fetch(ORIGIN + pathname, { headers: { Accept: 'application/json' }, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30000) });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error(`${pathname} answered ${response.status}`);
  return response.json();
}

/** The approval checks the build can make; the backend repeats all of them on every load. */
function verify(manifest, content) {
  if (manifest?.schema !== 1 || manifest.product !== 'Girru' || manifest.status !== 'approved') throw new Error('the published policy is not approved');
  if (content?.schema !== 1 || content.status !== 'approved' || content.version !== manifest.version) throw new Error('the published policy text does not match its version');
  for (const key of ['terms', 'privacy']) if (content.documents?.[key]?.status !== 'approved') throw new Error(`the published ${key} text is not approved`);
  const hash = createHash('sha256').update(JSON.stringify({ terms: content.documents.terms, privacy: content.documents.privacy })).digest('hex');
  if (manifest.approval?.contentSha256 !== hash) throw new Error('the published policy text does not match its approval');
  return hash;
}

async function refresh({ check = false } = {}) {
  const manifest = await get('/legal/policy.json');
  const content = await get('/legal/content.json');
  const hash = verify(manifest, content);
  const again = await get('/legal/policy.json');
  if (again.version !== manifest.version || again.approval?.contentSha256 !== hash) throw new Error('the policy changed while it was read; run again');
  const text = JSON.stringify({ schema: 1, source: ORIGIN, manifest, content }, null, 2) + '\n';
  const current = fs.existsSync(FILE) ? fs.readFileSync(FILE, 'utf8') : '';
  if (check) {
    if (current !== text) throw new Error(`the bundled policy copy is older than girru.dev (${manifest.version}); run this script without --check`);
    return { version: manifest.version, changed: false };
  }
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  if (current !== text) fs.writeFileSync(FILE, text);
  return { version: manifest.version, changed: current !== text };
}

if (require.main === module) {
  refresh({ check: process.argv.includes('--check') })
    .then(({ version, changed }) => console.log(`Policy ${version}: bundled copy ${changed ? 'updated' : 'current'}`))
    .catch(error => { console.error(`Policy refresh failed: ${error.message}`); process.exitCode = 1; });
}

module.exports = { refresh, verify, FILE };
