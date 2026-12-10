'use strict';
/**
 * QSL-01 Q3: the install root key (IRK) for the backend's root secrets, kept with the OS
 * keychain (Electron safeStorage: macOS Keychain, Windows DPAPI, Linux libsecret/kwallet).
 *
 * One 32-byte random key per user, stored only as safeStorage ciphertext in
 * <settings>/secrets-custody/secrets-key.bin (folder 0700, file 0600). It goes to the backend
 * once per launch over the private IPC channel, never through the environment, a file or a log.
 * Linux without a real keyring (basic_text) is refused, as device custody does.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function createSecretsKeyCustody({ root, safeStorage, platform = process.platform }) {
  root = path.resolve(root);
  const file = path.join(root, 'secrets-key.bin');
  async function available() {
    if (platform === 'linux' && ['basic_text', 'unknown', undefined].includes(safeStorage.getSelectedStorageBackend?.())) throw Error('secrets_os_encryption_unavailable');
    const yes = safeStorage.isAsyncEncryptionAvailable ? await safeStorage.isAsyncEncryptionAvailable() : safeStorage.isEncryptionAvailable?.();
    if (!yes) throw Error('secrets_os_encryption_unavailable');
  }
  async function encrypt(text) {
    const v = safeStorage.encryptStringAsync ? await safeStorage.encryptStringAsync(text) : safeStorage.encryptString(text);
    return Buffer.isBuffer(v) ? v : Buffer.from(v.encrypted ?? v);
  }
  async function decrypt(bytes) {
    const v = safeStorage.decryptStringAsync ? await safeStorage.decryptStringAsync(bytes) : safeStorage.decryptString(bytes);
    if (typeof v === 'string') return v;
    if (v?.isTemporarilyUnavailable) throw Error('secrets_os_encryption_unavailable');
    if (typeof v?.result !== 'string') throw Error('secrets_os_decryption_unavailable');
    return v.result;
  }
  function secureDirectory() {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    const st = fs.lstatSync(root);
    if (!st.isDirectory() || st.isSymbolicLink() || (platform !== 'win32' && ((st.mode & 0o077) !== 0 || st.uid !== process.getuid()))) throw Error('secrets_custody_directory_refused');
  }
  function readBytes() {
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    try { const st = fs.fstatSync(fd); if (!st.isFile() || st.nlink !== 1 || st.size > 4096) throw Error('secrets_custody_file_refused'); return fs.readFileSync(fd); } finally { fs.closeSync(fd); }
  }
  async function open() {
    const hex = await decrypt(readBytes());
    if (!/^[a-f0-9]{64}$/.test(hex)) throw Error('secrets_custody_file_refused');
    return Buffer.from(hex, 'hex');
  }
  return {
    exists: () => fs.existsSync(file),
    /** The key; a new one is made only when `create` is true and none exists. null = none and not made. */
    async getKey({ create = false } = {}) {
      if (!fs.existsSync(file) && !create) return null;
      await available();
      secureDirectory();
      if (fs.existsSync(file)) return open();
      const key = crypto.randomBytes(32);
      const tmp = path.join(root, `pending-${crypto.randomUUID()}`);
      const fd = fs.openSync(tmp, 'wx', 0o600);
      try { fs.writeFileSync(fd, await encrypt(key.toString('hex'))); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      try { fs.linkSync(tmp, file); } finally { fs.rmSync(tmp, { force: true }); } // never replaces a key made at the same time
      const back = await open();
      if (!back.equals(key)) { back.fill(0); throw Error('secrets_custody_file_refused'); }
      key.fill(0);
      return back;
    },
    root,
  };
}

/**
 * Whether this start seals the root secrets with the keychain (Mohamed, 2026-12-10):
 * - a profile whose secrets are already sealed always uses it (they cannot be opened otherwise);
 * - GIRRU_SECRETS_KEYCHAIN=on turns it on, =off keeps a new profile on the plain file;
 * - a profile that has never started (no secrets file and no database) gets it from the start;
 * - an existing profile with secrets.env keeps it until the owner moves it, even when another
 *   profile of the same user already made a keychain key.
 */
function keychainForProfile({ env = process.env, dataDir }) {
  const has = (f) => fs.existsSync(path.join(dataDir, f));
  if (has('secrets.sealed') || env.GIRRU_SECRETS_KEYCHAIN === 'on') return true;
  if (env.GIRRU_SECRETS_KEYCHAIN === 'off') return false;
  return !has('secrets.env') && !has('agent-player.db');
}

module.exports = { createSecretsKeyCustody, keychainForProfile };
