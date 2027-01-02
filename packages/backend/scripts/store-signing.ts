/**
 * Store index signing, run by the owner on the owner's own computer (QSL-01 Q2).
 *
 *   npx tsx scripts/store-signing.ts keygen <keyId>
 *       Makes a new key pair. The encrypted private key goes to
 *       ~/.girru-signing/<keyId>.key (folder 0700, file 0600, never overwritten).
 *       Prints only the public key, to pin in src/security/qsl/trust-roots.ts.
 *
 *   npx tsx scripts/store-signing.ts sign <keyId> <girru-store folder> [--days N]
 *       Signs index.json (+ setups.json if present) and writes index.sig.json.
 *       The sequence number is one more than the current index.sig.json.
 *       With a providers.json (model providers), it is checked and signed too,
 *       on its own, into providers.sig.json. The same with a wallpapers.json
 *       (ready live wallpapers), into wallpapers.sig.json.
 *
 *   npx tsx scripts/store-signing.ts verify <girru-store folder> [gqp1:… public key]
 *       Checks index.sig.json against the given key or the pinned keys.
 *
 * The passphrase is typed at the prompt (not shown, never an argument or an
 * environment variable). Nothing is sent anywhere.
 */
import { chmodSync, closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createSigningKeyFile, openSigningKeyFile } from '../src/security/qsl/signing-key-file.js';
import { buildStoreStatement, checkStoreSignature, signStoreStatement, STORE_SIG_FILE } from '../src/security/qsl/store-signature.js';
import { checkProviderList, PROVIDER_LIST_FILE, PROVIDER_SIG_FILE, PROVIDER_SIG_LABEL, signProviderList } from '../src/security/qsl/provider-list-signature.js';
import { parseProviderList } from '../src/llm/store-providers/manifest.js';
import { parseWallpaperList, WALLPAPER_LIST_FILE, WALLPAPER_SIG_FILE, WALLPAPER_SIG_LABEL } from '../src/services/ready-wallpapers.js';
import { STORE_INDEX_KEYS, type TrustedKey } from '../src/security/qsl/trust-roots.js';

/** The lists with a signature of their own. */
const LISTS = [
  { file: PROVIDER_LIST_FILE, sig: PROVIDER_SIG_FILE, label: PROVIDER_SIG_LABEL, what: 'model provider(s)', parse: (text: string) => { const r = parseProviderList(text); return { count: r.providers.length, skipped: r.skipped }; } },
  { file: WALLPAPER_LIST_FILE, sig: WALLPAPER_SIG_FILE, label: WALLPAPER_SIG_LABEL, what: 'live wallpaper(s)', parse: (text: string) => { const r = parseWallpaperList(text); return { count: r.wallpapers.length, skipped: r.skipped }; } },
] as const;
const KEY_DIR = join(homedir(), '.girru-signing');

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

const readOptional = (p: string) => { try { return readFileSync(p, 'utf8'); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e; } };

function createOnly(file: string): number {
  try { return openSync(file, 'wx', 0o600); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`${file} already exists; choose a new key id`);
    throw e;
  }
}

async function keygen(keyId: string) {
  const file = join(KEY_DIR, `${keyId}.key`);
  mkdirSync(KEY_DIR, { recursive: true, mode: 0o700 }); chmodSync(KEY_DIR, 0o700);
  // Claim the name first (create-only), so no check-then-write gap exists; an unfinished key file is removed.
  const fd = createOnly(file);
  let publicKey: string;
  try {
    const pass = await askHidden('New passphrase (12+ characters): ');
    if ((await askHidden('Repeat passphrase: ')) !== pass) throw new Error('the passphrases differ');
    const made = await createSigningKeyFile(keyId, pass);
    writeFileSync(fd, made.fileText); publicKey = made.publicKey;
  } catch (e) { closeSync(fd); rmSync(file, { force: true }); throw e; }
  closeSync(fd);
  console.log(`Private key saved (encrypted): ${file}\nKeep a copy on an offline backup. Never commit or upload it.\n\nPublic key for trust-roots.ts:\n{ keyId: '${keyId}', publicKey: '${publicKey}' }`);
}

async function sign(keyId: string, storeDir: string, days: number) {
  const { privateKey, keyId: id } = await openSigningKeyFile(readFileSync(join(KEY_DIR, `${keyId}.key`), 'utf8'), await askHidden(`Passphrase for ${keyId}: `));
  const previous = readOptional(join(storeDir, STORE_SIG_FILE));
  const seq = previous ? Number((JSON.parse(previous) as { seq?: unknown }).seq) + 1 : 1;
  if (!Number.isSafeInteger(seq)) throw new Error(`cannot read seq from the current ${STORE_SIG_FILE}`);
  const statement = buildStoreStatement({ keyId: id, seq, issued: new Date(), validDays: days, indexText: readFileSync(join(storeDir, 'index.json'), 'utf8'), setupsText: readOptional(join(storeDir, 'setups.json')) });
  writeFileSync(join(storeDir, STORE_SIG_FILE), signStoreStatement(privateKey, statement));
  console.log(`Wrote ${STORE_SIG_FILE}: seq ${seq}, valid until ${statement.expires}. Commit it together with index.json and setups.json.`);
  for (const list of LISTS) {
    const listText = readOptional(join(storeDir, list.file));
    if (listText === null) continue;
    const { count, skipped } = list.parse(listText);
    if (skipped.length) throw new Error(`${list.file} has entries Girru would refuse: ${skipped.join(', ')}`);
    const last = readOptional(join(storeDir, list.sig)), next = last ? Number((JSON.parse(last) as { seq?: unknown }).seq) + 1 : 1;
    writeFileSync(join(storeDir, list.sig), signProviderList(privateKey, { keyId: id, seq: next, issued: new Date(), validDays: days, listText, label: list.label }));
    console.log(`Wrote ${list.sig}: ${count} ${list.what}, seq ${next}. Commit it together with ${list.file}.`);
  }
}

function verify(storeDir: string, publicKey?: string) {
  const keys: readonly TrustedKey[] = publicKey ? [{ keyId: String((JSON.parse(readFileSync(join(storeDir, STORE_SIG_FILE), 'utf8')) as { keyId?: unknown }).keyId), publicKey }] : STORE_INDEX_KEYS;
  if (!keys.length) throw new Error('no key given and none pinned yet');
  const r = checkStoreSignature({ indexText: readFileSync(join(storeDir, 'index.json'), 'utf8'), setupsText: readOptional(join(storeDir, 'setups.json')), sigText: readFileSync(join(storeDir, STORE_SIG_FILE), 'utf8'), keys, state: null, now: new Date() });
  console.log(r.mode === 'signed' ? `OK: signed by ${r.keyId}, seq ${r.state.seq}, valid until ${r.expires}` : r.mode);
  for (const list of LISTS) {
    const listText = readOptional(join(storeDir, list.file));
    if (listText !== null) console.log(`OK: ${list.file}, seq ${checkProviderList({ listText, sigText: readOptional(join(storeDir, list.sig)), keys, state: null, now: new Date(), label: list.label }).seq}`);
  }
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const daysAt = args.indexOf('--days');
  const days = daysAt >= 0 ? Number(args.splice(daysAt, 2)[1]) : 180;
  if (cmd === 'keygen' && args.length === 1) return keygen(args[0]);
  if (cmd === 'sign' && args.length === 2) return sign(args[0], resolve(args[1]), days);
  if (cmd === 'verify' && (args.length === 1 || args.length === 2)) return verify(resolve(args[0]), args[1]);
  console.error('usage: keygen <keyId> | sign <keyId> <store folder> [--days N] | verify <store folder> [publicKey]');
  process.exitCode = 2;
}

main().catch((e: unknown) => { console.error(`error: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; });
