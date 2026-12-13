'use strict';
// VAULT-01 (board V3/V7): Touch ID for the Girru Vault on macOS.
// The backend makes a quick-unlock key once and the page hands it here; it is kept only
// encrypted with the system keychain (safeStorage). Touch ID gives it back to the page,
// which sends it to the backend. Without Touch ID (Windows, Linux) the passphrase is used.
const fs = require('node:fs');
const path = require('node:path');

const HEX = /^[0-9a-f]{64}$/;
function createVaultQuick({ root, safeStorage, systemPreferences, platform = process.platform }) {
  const file = () => path.join(root, 'vault-quick.bin');
  const can = () => {
    try { return platform === 'darwin' && !!systemPreferences?.canPromptTouchID?.() && !!safeStorage?.isEncryptionAvailable?.(); } catch { return false; }
  };
  return {
    available: () => can(),
    has: () => can() && fs.existsSync(file()),
    save(key) {
      if (!can() || typeof key !== 'string' || !HEX.test(key)) return false;
      fs.mkdirSync(root, { recursive: true, mode: 0o700 });
      fs.writeFileSync(file(), safeStorage.encryptString(key), { mode: 0o600 });
      return true;
    },
    forget() { try { fs.rmSync(file(), { force: true }); } catch { /* nothing kept */ } return true; },
    async unlock(reason) {
      if (!can() || !fs.existsSync(file())) return null;
      try { await systemPreferences.promptTouchID(typeof reason === 'string' && reason.length <= 80 ? reason : 'unlock the Girru Vault'); }
      catch { return null; }
      try { const key = safeStorage.decryptString(fs.readFileSync(file())); return HEX.test(key) ? key : null; } catch { return null; }
    },
  };
}
module.exports = { createVaultQuick };
