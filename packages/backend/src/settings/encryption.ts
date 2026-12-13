/**
 * Encryption Utilities for API Keys
 *
 * Uses AES-256-GCM for strong encryption
 */

import crypto from 'node:crypto';
import { maskSecret, SECRET_PLACEHOLDER } from '../credentials/secret-mask.js';
import { parseHexKey32 } from '../encryption/key-errors.js';
import { isGq1, openAtRest, sealAtRest, type AtRestContext } from '../security/qsl/at-rest.js';
import { legacyAtRestRefused } from '../config/at-rest-state.js';

/** Where a value belongs (QSL-01 Q4): a gq1 value opens only in the same place. */
export interface SecretPlace { purpose: string; context: AtRestContext }
/** Settings API keys: one place per provider. */
export const settingsKeyPlace = (provider: string): SecretPlace => ({ purpose: 'settings.api-key', context: [provider] });

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16; // kept at 16 bytes: values stored by earlier versions use it
const AUTH_TAG_LENGTH = 16;

/**
 * The key comes only from ENCRYPTION_KEY (created by config/secrets-bootstrap.ts
 * on first start). It is read at each use and never replaced by a temporary
 * random key: a missing or malformed key throws, so nothing is written that a
 * later run could not read (QSL-01 Q0).
 */
function getMasterKey(): Buffer {
  return parseHexKey32('ENCRYPTION_KEY', process.env.ENCRYPTION_KEY);
}

/**
 * Encrypt sensitive data (API keys)
 */
export function encrypt(plaintext: string, place?: SecretPlace): string {
  // QSL-01: gq1 (bound to its place) for every profile; the older format only without a place.
  if (place) return sealAtRest(plaintext, place.purpose, place.context);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, getMasterKey(), iv);

  let encrypted = cipher.update(plaintext, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  const authTag = cipher.getAuthTag();

  // Format: iv:authTag:encrypted
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
}

/**
 * Decrypt sensitive data (API keys)
 */
export function decrypt(ciphertext: string, place?: SecretPlace): string {
  if (isGq1(ciphertext)) {
    if (!place) throw new Error('This value needs to know where it belongs');
    return openAtRest(ciphertext, place.purpose, place.context);
  }
  if (!isEncrypted(ciphertext)) {
    throw new Error('Invalid encrypted data format');
  }
  // After the one-time move to gq1, an older-format value in a known place is refused.
  if (place && legacyAtRestRefused()) throw new Error('This value is in an older format that is no longer accepted');

  const [ivHex, authTagHex, encrypted] = ciphertext.split(':');
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');

  const decipher = crypto.createDecipheriv(ALGORITHM, getMasterKey(), iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');

  return decrypted;
}

/**
 * Mask API key for display (show first/last 4 chars)
 */
export function maskApiKey(apiKey: string): string {
  // Only the last 4 characters may be shown (S0-Q.4)
  return maskSecret(apiKey) || SECRET_PLACEHOLDER;
}

/**
 * Check if a string has exactly our stored shape: 16-byte IV, 16-byte tag and
 * a non-empty ciphertext, all hex (`iv:tag:ct`). Shape only: it says nothing
 * about whether the value decrypts.
 */
const ENCRYPTED_SHAPE = new RegExp(`^[0-9a-f]{${IV_LENGTH * 2}}:[0-9a-f]{${AUTH_TAG_LENGTH * 2}}:(?:[0-9a-f]{2})+$`, 'i');
export function isEncrypted(value: string): boolean {
  return ENCRYPTED_SHAPE.test(value) || isGq1(value);
}
/** The older format only (what a re-seal still has to convert). */
export const isLegacyEncrypted = (value: string) => ENCRYPTED_SHAPE.test(value);
