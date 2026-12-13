/**
 * Errors for missing or unusable encryption keys.
 *
 * Girru never invents a replacement key when the configured one is missing:
 * a made-up key would encrypt new values that no later run can read, and
 * values saved earlier would silently stop decrypting. Callers fail closed
 * with one of these errors instead. Messages never contain key material.
 */

export class EncryptionKeyMissingError extends Error {
  readonly code = 'ENCRYPTION_KEY_MISSING';
  constructor(readonly keyName: string, detail?: string) {
    super(`${keyName} is not set${detail ? ` (${detail})` : ''}. Girru does not create a temporary key, because values saved with it could not be read after a restart. Start Girru normally so it creates its keys, or set ${keyName}.`);
    this.name = 'EncryptionKeyMissingError';
  }
}

export class EncryptionKeyInvalidError extends Error {
  readonly code = 'ENCRYPTION_KEY_INVALID';
  constructor(readonly keyName: string, expected: string) {
    super(`${keyName} has the wrong format: expected ${expected}.`);
    this.name = 'EncryptionKeyInvalidError';
  }
}

/** Parse a 32-byte key written as 64 hex characters; throws (without echoing the value). */
export function parseHexKey32(keyName: string, value: string | undefined): Buffer {
  if (!value) throw new EncryptionKeyMissingError(keyName);
  if (!/^[0-9a-fA-F]{64}$/.test(value)) throw new EncryptionKeyInvalidError(keyName, '64 hex characters (32 bytes)');
  return Buffer.from(value, 'hex');
}
