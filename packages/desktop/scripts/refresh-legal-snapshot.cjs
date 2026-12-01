'use strict';
/**
 * Put the current approved Terms and Privacy policy from girru.dev into
 * packages/backend/legal/policy-snapshot.json before a release is staged.
 *
 * The app still reads the live policy first. The bundled copy is used only
 * when girru.dev cannot be reached (no internet, a blocked or inspected
 * connection), so a first start never stops on "policies could not be verified".
 * The backend checks the copy with the same rules as the live policy.
 *
 * The download is done by curl (see the release workflow); this script only
 * checks the downloaded files and writes the bundled copy:
 *
 *   curl -fsS --proto =https https://girru.dev/legal/policy.json  -o <dir>/policy.json
 *   curl -fsS --proto =https https://girru.dev/legal/content.json -o <dir>/content.json
 *   curl -fsS --proto =https https://girru.dev/legal/policy.json  -o <dir>/policy-again.json
 *   node packages/desktop/scripts/refresh-legal-snapshot.cjs <dir>
 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const ORIGIN = 'https://girru.dev';
const FILE = path.resolve(__dirname, '..', '..', 'backend', 'legal', 'policy-snapshot.json');
const MAX_BYTES = 524288;

function readJson(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (Buffer.byteLength(text) > MAX_BYTES) throw new Error(`${path.basename(file)} is too large`);
  return JSON.parse(text);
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

/** Checks the three downloaded files and writes the bundled copy in one step (temp file, then rename). */
function refresh(dir, file = FILE) {
  const manifest = readJson(path.join(dir, 'policy.json'));
  const content = readJson(path.join(dir, 'content.json'));
  const again = readJson(path.join(dir, 'policy-again.json'));
  const hash = verify(manifest, content);
  if (again.version !== manifest.version || again.approval?.contentSha256 !== hash) throw new Error('the policy changed while it was downloaded; run again');
  const text = JSON.stringify({ schema: 1, source: ORIGIN, manifest, content }, null, 2) + '\n';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(temp, text, { flag: 'wx' });
  fs.renameSync(temp, file);
  return { version: manifest.version };
}

if (require.main === module) {
  try {
    const dir = process.argv[2];
    if (!dir) throw new Error('give the folder that holds the downloaded policy.json, content.json and policy-again.json');
    console.log(`Policy ${refresh(path.resolve(dir)).version}: bundled copy written`);
  } catch (error) {
    console.error(`Policy refresh failed: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { refresh, verify, FILE };
