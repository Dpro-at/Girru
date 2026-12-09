/**
 * Public keys Girru trusts, pinned in the app (QSL-01 Q2).
 *
 * The matching private keys are made and kept offline by the owner
 * (scripts/store-signing/keygen.mjs); they are never in this repository,
 * on GitHub or on a server. A new key ships in a new Girru release; a key
 * that must stop being trusted is marked `revoked` here.
 *
 * Empty list = Store index signatures are not checked yet (the Store works
 * as before). Once a key is listed and Girru has seen one valid signature,
 * an unsigned or badly signed index is refused from then on.
 */
export interface TrustedKey {
  /** Short id written into each signature, e.g. "store-2026-12". */
  readonly keyId: string;
  /** Composite public key text ("gqp1:…", Ed25519 + ML-DSA-65). */
  readonly publicKey: string;
  readonly revoked?: boolean;
}

export const STORE_INDEX_KEYS: readonly TrustedKey[] = Object.freeze([]);
