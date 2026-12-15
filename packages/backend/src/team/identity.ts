/**
 * TEAM-ACCESS-01: each account's team key pair, the one-person invite link, and its number.
 *
 * The key pair is made from the account key (which the Girru password or the recovery key opens on any of
 * the account's computers), so no extra file is kept anywhere: X25519 + ML-KEM-1024 to lock project keys for
 * a member, Ed25519 + ML-DSA-87 to sign the access list and a member's changes (NIST category 5, Mohamed 2026-12-14).
 *
 * The link carries a random secret after '#'. The account service gets only sha256(claim proof); the number
 * both screens show comes from the secret and the claiming account's key fingerprint, so a forwarded link
 * opened by someone else shows a different number, and the service (which never has the secret) cannot make it.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, createPrivateKey, createPublicKey, hkdfSync, randomBytes, randomInt, type KeyObject } from 'node:crypto';
import { hybridDecapsulate, hybridEncapsulate, hybridSizes, type HybridKemPrivateKey } from '../security/qsl/kem.js';
import { signComposite, verifyComposite, type CompositePrivateKey, type CompositePublicKey } from '../security/qsl/signatures.js';
import { ALG } from '../security/qsl/algorithms.js';
import { rawPublicKey } from '../security/qsl/node-pq.js';

const VERSION = 2, ED_PUB = 32, DSA_PUB = 2592;
const KEM = ALG.X25519_MLKEM1024, SIG = ALG.ED25519_MLDSA87;
const HYBRID_PUBLIC_KEY_BYTES = hybridSizes(KEM).publicKey, CT_BYTES = hybridSizes(KEM).ciphertext;
export const TEAM_PUBLIC_KEY_BYTES = 1 + HYBRID_PUBLIC_KEY_BYTES + ED_PUB + DSA_PUB;

export interface TeamIdentity { publicKey: string; fingerprint: string; kem: HybridKemPrivateKey; kemPublic: Buffer; sign: CompositePrivateKey; verify: CompositePublicKey }
export interface TeamPublic { publicKey: string; fingerprint: string; kemPublic: Buffer; verify: CompositePublicKey }

const seed = (root: Buffer, accountId: string, part: string, n: number) => Buffer.from(hkdfSync('sha256', root, Buffer.alloc(0), `girru-team-v1:${part}:${accountId}`, n));
/** The team root: made from the account key, never the account key itself. A computer may keep it in its vault so it
 *  can sign team files without asking for the Girru password each time (like the key of the work online). */
export const teamRootFrom = (accountKey: Buffer, accountId: string) => {
  if (!Buffer.isBuffer(accountKey) || accountKey.length !== 32) throw Error('team_identity_invalid');
  return Buffer.from(hkdfSync('sha256', accountKey, Buffer.alloc(0), 'girru-team-root-v1:' + accountId, 32));
};
export const fingerprintOf = (publicKey: string) => createHash('sha256').update(publicKey).digest('hex');

/** The same key pair on every computer of the account; nothing is stored. */
export function teamIdentity(accountKey: Buffer, accountId: string): TeamIdentity { return teamIdentityFromRoot(teamRootFrom(accountKey, accountId), accountId); }
export function teamIdentityFromRoot(root: Buffer, accountId: string): TeamIdentity {
  if (!Buffer.isBuffer(root) || root.length !== 32) throw Error('team_identity_invalid');
  const accountKey = root;
  const x = createPrivateKey({ key: seed(accountKey, accountId, 'x25519', 32), format: 'raw-private', asymmetricKeyType: 'x25519' } as any);
  const m = createPrivateKey({ key: seed(accountKey, accountId, 'ml-kem-1024', 64), format: 'raw-seed', asymmetricKeyType: 'ml-kem-1024' } as any);
  const e = createPrivateKey({ key: seed(accountKey, accountId, 'ed25519', 32), format: 'raw-private', asymmetricKeyType: 'ed25519' } as any);
  const d = createPrivateKey({ key: seed(accountKey, accountId, 'ml-dsa-87', 32), format: 'raw-seed', asymmetricKeyType: 'ml-dsa-87' } as any);
  const kemPublic = Buffer.concat([rawPublicKey(createPublicKey(x)), rawPublicKey(createPublicKey(m))]);
  const edPub = rawPublicKey(createPublicKey(e)), dsaPub = rawPublicKey(createPublicKey(d));
  const publicKey = Buffer.concat([Buffer.from([VERSION]), kemPublic, edPub, dsaPub]).toString('base64url');
  return { publicKey, fingerprint: fingerprintOf(publicKey), kem: { x25519: x, mlkem: m }, kemPublic,
    sign: { alg: SIG, classic: e, pq: d }, verify: { alg: SIG, classic: createPublicKey(e), pq: createPublicKey(d) } };
}

/** Another account's team public key, checked against the fingerprint the account service gave. */
export function teamPublic(publicKey: unknown, fingerprint?: string): TeamPublic {
  if (typeof publicKey !== 'string' || publicKey.length > 6000) throw Error('team_key_invalid');
  const raw = Buffer.from(publicKey, 'base64url');
  if (raw.length !== TEAM_PUBLIC_KEY_BYTES || raw[0] !== VERSION || raw.toString('base64url') !== publicKey) throw Error('team_key_invalid');
  if (fingerprint !== undefined && fingerprintOf(publicKey) !== fingerprint) throw Error('team_key_changed');
  const kemPublic = raw.subarray(1, 1 + HYBRID_PUBLIC_KEY_BYTES);
  const ed = raw.subarray(1 + HYBRID_PUBLIC_KEY_BYTES, 1 + HYBRID_PUBLIC_KEY_BYTES + ED_PUB), dsa = raw.subarray(1 + HYBRID_PUBLIC_KEY_BYTES + ED_PUB);
  let verify: CompositePublicKey;
  try {
    verify = { alg: SIG,
      classic: createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: ed.toString('base64url') }, format: 'jwk' }),
      pq: createPublicKey({ key: { kty: 'AKP', alg: 'ML-DSA-87', pub: dsa.toString('base64url') }, format: 'jwk' } as any) };
  } catch { throw Error('team_key_invalid'); }
  return { publicKey, fingerprint: fingerprintOf(publicKey), kemPublic: Buffer.from(kemPublic), verify };
}

/** Lock bytes so that only the holder of `to` opens them, bound to `context` (what it is and for whom). */
export function sealFor(to: TeamPublic, plaintext: Buffer, context: string): string {
  const { ciphertext, sharedSecret } = hybridEncapsulate(to.kemPublic, KEM);
  const key = Buffer.from(hkdfSync('sha256', sharedSecret, Buffer.alloc(0), 'girru-team-seal-v1:' + context, 32)), iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv); c.setAAD(Buffer.from(context));
  const body = Buffer.concat([c.update(plaintext), c.final()]);
  return Buffer.concat([Buffer.from([VERSION]), ciphertext, iv, c.getAuthTag(), body]).toString('base64url');
}
export function openFor(me: TeamIdentity, sealed: string, context: string): Buffer {
  const raw = Buffer.from(String(sealed), 'base64url'), ctLen = CT_BYTES;
  if (raw[0] !== VERSION || raw.length < 1 + ctLen + 28) throw Error('team_sealed_invalid');
  const shared = hybridDecapsulate(me.kem, me.kemPublic, raw.subarray(1, 1 + ctLen), KEM);
  const key = Buffer.from(hkdfSync('sha256', shared, Buffer.alloc(0), 'girru-team-seal-v1:' + context, 32));
  const iv = raw.subarray(1 + ctLen, 13 + ctLen), tag = raw.subarray(13 + ctLen, 29 + ctLen);
  try { const d = createDecipheriv('aes-256-gcm', key, iv); d.setAAD(Buffer.from(context)); d.setAuthTag(tag); return Buffer.concat([d.update(raw.subarray(29 + ctLen)), d.final()]); }
  catch { throw Error('team_sealed_invalid'); }
}
export const signTeam = (me: TeamIdentity, label: string, message: Buffer | string) => signComposite(me.sign, 'team.' + label, message);
export function verifyTeam(from: TeamPublic, label: string, message: Buffer | string, signature: string) { verifyComposite(from.verify, 'team.' + label, message, signature, [SIG]); }

/** A new invite link. `secret` never leaves the owner's computer except inside the link. */
export function newInviteSecret() { return randomBytes(32); }
export const claimProof = (secret: Buffer) => createHmac('sha256', secret).update('girru-team-claim').digest('hex');
export const claimCheck = (secret: Buffer) => createHash('sha256').update(claimProof(secret)).digest('hex');
export const inviteLink = (inviteId: string, secret: Buffer) => `https://girru.net/join#${inviteId}.${secret.toString('base64url')}`;
export function parseInviteLink(text: unknown): { inviteId: string; secret: Buffer } {
  const m = typeof text === 'string' ? /#([a-f0-9-]{36})\.([A-Za-z0-9_-]{43})$/.exec(text.trim()) : null;
  if (!m) throw Error('team_link_invalid');
  return { inviteId: m[1], secret: Buffer.from(m[2], 'base64url') };
}
/** The 2-digit number on the person's screen; the owner's computer works out the same from the secret it kept. */
export function inviteNumber(secret: Buffer, memberFingerprint: string): number {
  return createHmac('sha256', secret).update('girru-team-number:' + memberFingerprint).digest().readUInt32BE(0) % 100;
}
/** The right number and two others, in random order (board ST2t: the owner picks the one the person says). */
export function numberChoices(right: number): number[] {
  const set = new Set([right]); while (set.size < 3) set.add(randomInt(100));
  const out = [...set];
  // Fisher-Yates with an unbiased index, so the right number is equally likely in each place.
  for (let i = out.length - 1; i > 0; i--) { const j = randomInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
