/**
 * App update signing, run by the owner on the owner's own computer (QSL-01 Q8).
 * The update key is a different key from the Store key.
 *
 *   npx tsx scripts/update-signing.ts keygen <keyId>
 *       Makes a new update key pair (keyId must start with "update-"). The encrypted
 *       private key goes to ~/.girru-signing/<keyId>.key (folder 0700, file 0600,
 *       never overwritten). Prints only the public key, to pin in
 *       packages/desktop/src/update-signature.cjs (UPDATE_KEYS).
 *
 *   npx tsx scripts/update-signing.ts sign <keyId> <folder> <version>
 *       Signs every SHA256SUMS-<platform>.txt in <folder> (the files of the draft
 *       release) and writes <folder>/SHA256SUMS.sig.json. Upload that file to the
 *       draft release before publishing it.
 *
 *   npx tsx scripts/update-signing.ts verify <folder> <version> [gqp1:… public key]
 *       Checks SHA256SUMS.sig.json against every sums file, with the given key or
 *       the pinned ones.
 *
 * The passphrase is typed at the prompt (not shown, never an argument or an
 * environment variable). Nothing is sent anywhere; CI never signs.
 */
import { chmodSync, closeSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSigningKeyFile, openSigningKeyFile } from '../src/security/qsl/signing-key-file.js';
import { signComposite } from '../src/security/qsl/signatures.js';
import { STORE_INDEX_KEYS } from '../src/security/qsl/trust-roots.js';

const require = createRequire(import.meta.url);
// The app's own statement format and checker, so signer and app cannot drift apart.
const U = require('../../desktop/src/update-signature.cjs') as {
  ALG: string; LABEL: string; SIG_FILE: string; UPDATE_KEYS: readonly { keyId: string; publicKey: string; revoked?: boolean }[];
  statementText(s: object): string; versionSeq(v: string): number | null; sha256Hex(t: string): string;
  checkUpdateSignature(o: object): { mode: string; keyId?: string };
};

const KEY_DIR = join(homedir(), '.girru-signing');
const SUMS = /^SHA256SUMS-(mac-arm64|mac-x64|win-x64|linux-x64)\.txt$/;

function askHidden(question: string): Promise<string> {
  return new Promise((done, fail) => {
    const input = process.stdin;
    if (!input.isTTY) { fail(new Error('run this in a terminal: the passphrase is typed at the prompt')); return; }
    process.stdout.write(question);
    input.setRawMode(true); input.resume(); input.setEncoding('utf8');
    let text = '';
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') { input.setRawMode(false); input.pause(); input.off('data', onData); process.stdout.write('\n'); done(text); return; }
        if (ch === '\u0003') { input.setRawMode(false); process.stdout.write('\n'); process.exit(130); }
        if (ch === '\u007f' || ch === '\b') text = [...text].slice(0, -1).join('');
        else text += ch;
      }
    };
    input.on('data', onData);
  });
}

function sumsFiles(folder: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of readdirSync(folder).filter((n) => SUMS.test(n)).sort()) files[name] = U.sha256Hex(readFileSync(join(folder, name), 'utf8'));
  if (!Object.keys(files).length) throw new Error(`no SHA256SUMS-<platform>.txt in ${folder}`);
  return files;
}

/** The statement file text (exported for the tests). */
export function buildSignedStatement(privateKey: Parameters<typeof signComposite>[0], keyId: string, version: string, files: Record<string, string>, issued = new Date()): string {
  const seq = U.versionSeq(version);
  if (seq === null) throw new Error('version must be x.y.z');
  if (!/^update-[a-z0-9-]{2,33}$/.test(keyId)) throw new Error('the update key id must start with "update-"');
  const statement = { v: 1, keyId, seq, version, issued: issued.toISOString(), files };
  return `${JSON.stringify({ ...statement, sig: signComposite(privateKey, U.LABEL, U.statementText(statement)) }, null, 2)}\n`;
}

function createOnly(file: string): number {
  try { return openSync(file, 'wx', 0o600); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`${file} already exists; choose a new key id`);
    throw e;
  }
}

async function keygen(keyId: string) {
  if (!/^update-[a-z0-9-]{2,33}$/.test(keyId)) throw new Error('the update key id must start with "update-" (the Store key is a different key)');
  const file = join(KEY_DIR, `${keyId}.key`);
  mkdirSync(KEY_DIR, { recursive: true, mode: 0o700 }); chmodSync(KEY_DIR, 0o700);
  // Claim the name first (create-only), so no check-then-write gap exists; an unfinished key file is removed.
  const fd = createOnly(file);
  let publicKey: string;
  try {
    const pass = await askHidden('New passphrase (12+ characters): ');
    if ((await askHidden('Repeat passphrase: ')) !== pass) throw new Error('the passphrases differ');
    const made = await createSigningKeyFile(keyId, pass);
    if (STORE_INDEX_KEYS.some((k) => k.publicKey === made.publicKey)) throw new Error('this is the Store key; make a new one');
    writeFileSync(fd, made.fileText); publicKey = made.publicKey;
  } catch (e) { closeSync(fd); rmSync(file, { force: true }); throw e; }
  closeSync(fd);
  console.log(`Private key saved (encrypted): ${file}\nKeep a copy on an offline backup. Never commit or upload it, and never put it in GitHub secrets.\n\nPublic line for packages/desktop/src/update-signature.cjs (UPDATE_KEYS):\n{ keyId: '${keyId}', publicKey: '${publicKey}' }`);
}

async function sign(keyId: string, folder: string, version: string) {
  const { privateKey, keyId: id, publicKey } = await openSigningKeyFile(readFileSync(join(KEY_DIR, `${keyId}.key`), 'utf8'), await askHidden(`Passphrase for ${keyId}: `));
  if (STORE_INDEX_KEYS.some((k) => k.publicKey === publicKey)) throw new Error('this is the Store key; updates are signed with the update key');
  const text = buildSignedStatement(privateKey, id, version, sumsFiles(folder));
  writeFileSync(join(folder, U.SIG_FILE), text);
  console.log(`Wrote ${U.SIG_FILE} for Girru ${version} (${Object.keys(sumsFiles(folder)).join(', ')}). Upload it to the draft release, then publish.`);
}

function verify(folder: string, version: string, publicKey?: string) {
  const sigText = readFileSync(join(folder, U.SIG_FILE), 'utf8');
  const keys = publicKey ? [{ keyId: String((JSON.parse(sigText) as { keyId?: unknown }).keyId), publicKey }] : U.UPDATE_KEYS;
  if (!keys.length) throw new Error('no key given and none pinned yet');
  for (const name of Object.keys(sumsFiles(folder))) {
    const r = U.checkUpdateSignature({ sigText, sumsText: readFileSync(join(folder, name), 'utf8'), sumsName: name, version, keys, state: null, now: Date.now() });
    console.log(`OK ${name}: ${r.mode} by ${r.keyId}`);
  }
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === 'keygen' && args.length === 1) return keygen(args[0]);
  if (cmd === 'sign' && args.length === 3) return sign(args[0], resolve(args[1]), args[2]);
  if (cmd === 'verify' && (args.length === 2 || args.length === 3)) return verify(resolve(args[0]), args[1], args[2]);
  console.error('usage: keygen <update-keyId> | sign <update-keyId> <folder> <version> | verify <folder> <version> [publicKey]');
  process.exitCode = 2;
}

if (process.argv[1] && /update-signing\.ts$/.test(process.argv[1])) {
  main().catch((e: unknown) => { console.error(`error: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; });
}
