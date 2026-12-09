/**
 * Encryption Service
 *
 * Handles encryption/decryption of sensitive credentials
 * Uses AES-256-GCM for authenticated encryption
 */

import crypto from 'crypto';
import type { IEncryptionService } from './types.js';
import { parseHexKey32 } from '../encryption/key-errors.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;  // 128 bits
const AUTH_TAG_LENGTH = 16; // 128 bits

export class EncryptionService implements IEncryptionService {
  private masterKey: Buffer;

  /**
   * The key is required: 64 hex characters (ENCRYPTION_KEY). There is no
   * temporary random key any more; credentials saved with one were lost at
   * the next restart (QSL-01 Q0).
   */
  constructor(masterKeyHex: string | undefined) {
    this.masterKey = parseHexKey32('ENCRYPTION_KEY', masterKeyHex);
  }

  /**
   * Encrypt plaintext using AES-256-GCM
   */
  async encrypt(plaintext: string): Promise<{
    encrypted: string;
    iv: string;
    authTag: string;
  }> {
    try {
      // Generate random IV
      const iv = crypto.randomBytes(IV_LENGTH);

      // Create cipher
      const cipher = crypto.createCipheriv(ALGORITHM, this.masterKey, iv);

      // Encrypt
      let encrypted = cipher.update(plaintext, 'utf8', 'hex');
      encrypted += cipher.final('hex');

      // Get authentication tag
      const authTag = cipher.getAuthTag();

      return {
        encrypted,
        iv: iv.toString('hex'),
        authTag: authTag.toString('hex')
      };
    } catch (err) {
      console.error('[Encryption] Failed to encrypt:', err);
      throw new Error('Encryption failed');
    }
  }

  /**
   * Decrypt ciphertext using AES-256-GCM
   */
  async decrypt(encrypted: string, iv: string, authTag: string): Promise<string> {
    try {
      // Create decipher
      const decipher = crypto.createDecipheriv(
        ALGORITHM,
        this.masterKey,
        Buffer.from(iv, 'hex'),
        { authTagLength: AUTH_TAG_LENGTH }
      );

      // Set authentication tag
      decipher.setAuthTag(Buffer.from(authTag, 'hex'));

      // Decrypt
      let decrypted = decipher.update(encrypted, 'hex', 'utf8');
      decrypted += decipher.final('utf8');

      return decrypted;
    } catch (err) {
      console.error('[Encryption] Failed to decrypt:', err);
      throw new Error('Decryption failed - data may be corrupted or tampered with');
    }
  }

  /**
   * Hash a value using SHA-256
   */
  hash(value: string): string {
    return crypto
      .createHash('sha256')
      .update(value)
      .digest('hex');
  }

  /**
   * Generate a secure random token
   */
  generateToken(length = 32): string {
    return crypto.randomBytes(length).toString('hex');
  }

}

// Singleton instance
let encryptionService: EncryptionService | null = null;

export function getEncryptionService(): EncryptionService {
  // Throws EncryptionKeyMissingError when ENCRYPTION_KEY is not set; the
  // singleton is only kept once a real key was read.
  if (!encryptionService) {
    encryptionService = new EncryptionService(process.env.ENCRYPTION_KEY);
  }
  return encryptionService;
}
