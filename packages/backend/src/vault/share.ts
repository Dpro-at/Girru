/**
 * Sharing Vault items (VAULT-01 board V6).
 *
 * Every Vault has a sharing identity: a hybrid key pair for sealing to it (X25519 + ML-KEM-768)
 * and a signing key pair (Ed25519 + ML-DSA-65), both kept sealed inside the Vault. Its sharing
 * address (text the other side adds once) carries only the two public keys and a name.
 *
 * A share is a "share file": the item is sealed (gq1, AES-256-GCM) with a key that only the
 * recipient's private key can recover (hybrid KEM), and the whole file is signed by the sender.
 * Changing any part, sending it to someone else's Vault or replaying an older version fails.
 * Updates carry a higher version; stopping a share sends a signed "stopped" file and gives the
 * item a new item key on the sender's side.
 */
import { createHash, randomBytes } from 'node:crypto';
import { b64url, fromB64url, ALG } from '../security/qsl/algorithms.js';
import { deriveKey } from '../security/qsl/hkdf.js';
import { open, seal, SealingKey } from '../security/qsl/envelope.js';
import { exportHybridPrivateKey, generateHybridKemKeyPair, hybridDecapsulate, hybridEncapsulate, importHybridPrivateKey } from '../security/qsl/kem.js';
import { decodeCompositePublicKey, encodeCompositePublicKey, generateCompositeKeyPair, signComposite, verifyComposite, type CompositePrivateKey } from '../security/qsl/signatures.js';
import { createPrivateKey } from 'node:crypto';
import { addItem, deleteItemForever, editItem, getDetails, trashItem, listItems, readSealedExtra, readSecret, rotateItemKey, saveDetails, VaultError, VAULT_KINDS, writeSealedExtra, type ItemDetails, type VaultKind } from './store.js';

const ADDR = 'gva1:', SHARE = 'gvs1:';
interface Identity { name: string; kemPub: string; kemX: string; kemM: string; sigPub: string; sigC: string; sigQ: string }
export interface Person { id: string; name: string; kind: 'computer' | 'person'; address: string; fp: string; addedAt: string }

const fpOf = (kemPub: string, sigPub: string) => createHash('sha256').update(`${kemPub}\n${sigPub}`).digest('hex').slice(0, 24);
/** Fingerprint as the owner compares it: six groups of four. */
export const showFp = (fp: string) => fp.toUpperCase().match(/.{4}/g)!.join(' ');

function identity(name?: string): Identity {
  const text = readSealedExtra('identity');
  if (text) return JSON.parse(text) as Identity;
  const kem = generateHybridKemKeyPair(); const sig = generateCompositeKeyPair(ALG.ED25519_MLDSA65);
  const kp = exportHybridPrivateKey(kem.privateKey);
  const id: Identity = {
    name: (name ?? 'Girru').slice(0, 60), kemPub: b64url(kem.publicKey), kemX: b64url(kp.x25519), kemM: b64url(kp.mlkem),
    sigPub: encodeCompositePublicKey(sig.publicKey),
    sigC: b64url(sig.privateKey.classic.export({ format: 'der', type: 'pkcs8' }) as Buffer), sigQ: b64url(sig.privateKey.pq.export({ format: 'der', type: 'pkcs8' }) as Buffer),
  };
  kp.x25519.fill(0); kp.mlkem.fill(0);
  writeSealedExtra('identity', JSON.stringify(id));
  return id;
}
const sigPriv = (i: Identity): CompositePrivateKey => ({ alg: ALG.ED25519_MLDSA65, classic: createPrivateKey({ key: fromB64url(i.sigC), format: 'der', type: 'pkcs8' }), pq: createPrivateKey({ key: fromB64url(i.sigQ), format: 'der', type: 'pkcs8' }) });

/** This Vault's sharing address and its fingerprint. */
export function myAddress(name?: string): { address: string; fingerprint: string } {
  const i = identity(name);
  return { address: ADDR + b64url(Buffer.from(JSON.stringify({ v: 1, name: i.name, kem: i.kemPub, sig: i.sigPub }), 'utf8')), fingerprint: showFp(fpOf(i.kemPub, i.sigPub)) };
}
function parseAddress(text: unknown): { name: string; kem: string; sig: string; fp: string } {
  if (typeof text !== 'string' || !text.startsWith(ADDR) || text.length > 8000) throw new VaultError('bad_input', 'That is not a Girru sharing address');
  let r: { v?: unknown; name?: unknown; kem?: unknown; sig?: unknown };
  try { r = JSON.parse(fromB64url(text.slice(ADDR.length).trim()).toString('utf8')); } catch { throw new VaultError('bad_input', 'That is not a Girru sharing address'); }
  if (r.v !== 1 || typeof r.name !== 'string' || typeof r.kem !== 'string' || typeof r.sig !== 'string') throw new VaultError('bad_input', 'That is not a Girru sharing address');
  try { decodeCompositePublicKey(r.sig); if (fromB64url(r.kem).length !== 1216) throw new Error(); } catch { throw new VaultError('bad_input', 'That sharing address is damaged'); }
  return { name: r.name.slice(0, 60), kem: r.kem, sig: r.sig, fp: fpOf(r.kem, r.sig) };
}

export function listPeople(): Person[] { const t = readSealedExtra('people'); return t ? JSON.parse(t) as Person[] : []; }
function savePeople(p: Person[]): void { writeSealedExtra('people', JSON.stringify(p)); }
/** Adds a computer or a person by their sharing address (the owner compares the fingerprint first). */
export function addPerson(input: { address: unknown; name?: unknown; kind?: unknown }): Person {
  const a = parseAddress(input.address);
  const mine = identity(); if (a.fp === fpOf(mine.kemPub, mine.sigPub)) throw new VaultError('bad_input', 'That is this Vault’s own address');
  const kind = input.kind === 'computer' ? 'computer' : input.kind === 'person' ? 'person' : null;
  if (!kind) throw new VaultError('bad_input', 'Is it one of your computers or a person?');
  const people = listPeople();
  if (people.some((p) => p.fp === a.fp)) throw new VaultError('exists', 'Already added');
  const p: Person = { id: randomBytes(9).toString('base64url'), name: (typeof input.name === 'string' && input.name.trim() ? input.name.trim() : a.name).slice(0, 60), kind, address: [ADDR, String(input.address).slice(ADDR.length).trim()].join(''), fp: a.fp, addedAt: new Date().toISOString() };
  savePeople([...people, p]);
  return p;
}
export function removePerson(id: unknown): void { savePeople(listPeople().filter((p) => p.id !== id)); }

interface SharePayload { name: string; kind: VaultKind; fields: Record<string, string>; note: string; secret: Record<string, string> }
interface ShareFile { v: 1; shareId: string; version: number; from: string; to: string; canSee: boolean; stopped: boolean; at: string; ct: string; item: string | null; sig?: string }
const signedPart = (f: ShareFile) => JSON.stringify([f.v, f.shareId, f.version, f.from, f.to, f.canSee, f.stopped, f.at, f.ct, f.item]);
const shareKey = (ss: Buffer, f: Pick<ShareFile, 'shareId' | 'version' | 'to'>) => {
  const k = deriveKey(ss, 'vault.share.v1', { salt: Buffer.from(`${f.shareId}.${f.version}.${f.to}`, 'utf8') });
  try { return new SealingKey('share', k); } finally { k.fill(0); }
};

function makeShareFile(i: Identity, p: Person, shareId: string, version: number, canSee: boolean, payload: SharePayload | null): string {
  const to = parseAddress(p.address);
  const { ciphertext, sharedSecret } = hybridEncapsulate(fromB64url(to.kem));
  const f: ShareFile = { v: 1, shareId, version, from: myAddress().address, to: to.fp, canSee, stopped: !payload, at: new Date().toISOString(), ct: b64url(ciphertext), item: null };
  const k = shareKey(sharedSecret, f); sharedSecret.fill(0);
  try { if (payload) f.item = seal(k, JSON.stringify(payload), { purpose: 'vault.share', context: [shareId, String(version), to.fp, fpOf(i.kemPub, i.sigPub)] }); } finally { k.destroy(); }
  f.sig = signComposite(sigPriv(i), 'vault.share', signedPart(f));
  return SHARE + b64url(Buffer.from(JSON.stringify(f), 'utf8'));
}

/** Shares one item with people/computers. Returns one share file per recipient to deliver. */
export function shareItem(itemId: unknown, personIds: unknown, canSee: unknown): Array<{ to: string; name: string; file: string }> {
  if (!Array.isArray(personIds) || !personIds.length) throw new VaultError('bad_input', 'Pick who to share with');
  const d = getDetails(itemId); const id = itemId as string; const i = identity();
  if (d.received) throw new VaultError('not_allowed', 'An item shared with you can’t be shared on');
  const people = listPeople();
  const out: Array<{ to: string; name: string; file: string }> = [];
  const shared = [...d.shared];
  for (const pid of personIds) {
    const p = people.find((x) => x.id === pid); if (!p) throw new VaultError('not_found', 'Unknown person or computer');
    if (d.kind === 'card' && p.kind !== 'computer') throw new VaultError('not_allowed', 'Cards are shared only with your own computers');
    const see = d.kind === 'card' ? true : canSee === true;
    const prev = shared.find((s) => s.to === p.id);
    const version = (prev?.version ?? 0) + 1;
    const payload: SharePayload = { name: d.name, kind: d.kind, fields: d.fields, note: d.note, secret: readSecret(id) };
    out.push({ to: p.id, name: p.name, file: makeShareFile(i, p, `${id}.${p.id}`, version, see, payload) });
    const entry = { to: p.id, canSee: see, version, at: new Date().toISOString() };
    if (prev) Object.assign(prev, entry); else shared.push(entry);
  }
  saveDetails(id, { ...d, shared });
  return out;
}
/** Update files for everyone an item is shared with (after the owner changed it). */
export function shareUpdates(itemId: unknown): Array<{ to: string; name: string; file: string }> {
  const d = getDetails(itemId);
  return d.shared.length ? shareItem(itemId, d.shared.map((s) => s.to), undefined) : [];
}
/** Stops sharing with one person: a signed "stopped" file for them, and a new item key here. */
export function stopSharing(itemId: unknown, personId: unknown): { to: string; name: string; file: string } {
  const d = getDetails(itemId); const id = itemId as string; const i = identity();
  const s = d.shared.find((x) => x.to === personId); if (!s) throw new VaultError('not_found', 'Not shared with them');
  const p = listPeople().find((x) => x.id === personId); if (!p) throw new VaultError('not_found', 'Unknown person or computer');
  const file = makeShareFile(i, p, `${id}.${p.id}`, s.version + 1, s.canSee, null);
  saveDetails(id, { ...d, shared: d.shared.filter((x) => x.to !== personId) });
  rotateItemKey(id);
  return { to: p.id, name: p.name, file };
}

/** Opens a share file sent to this Vault. New items wait for Keep or Decline; updates and stops apply to kept items. */
export function receiveShare(text: unknown): { itemId: string | null; state: 'waiting' | 'updated' | 'stopped' } {
  if (typeof text !== 'string' || !text.trim().startsWith(SHARE) || text.length > 400_000) throw new VaultError('bad_input', 'That is not a Girru share file');
  let f: ShareFile;
  try { f = JSON.parse(fromB64url(text.trim().slice(SHARE.length)).toString('utf8')); } catch { throw new VaultError('bad_input', 'That share file is damaged'); }
  if (!f || f.v !== 1 || typeof f.shareId !== 'string' || !/^[A-Za-z0-9_.-]{1,80}$/.test(f.shareId) || !Number.isSafeInteger(f.version) || f.version < 1 || typeof f.sig !== 'string' || typeof f.ct !== 'string') throw new VaultError('bad_input', 'That share file is damaged');
  const i = identity(); const myFp = fpOf(i.kemPub, i.sigPub);
  if (f.to !== myFp) throw new VaultError('refused', 'This share file is for another Vault');
  const from = parseAddress(f.from);
  try { verifyComposite(decodeCompositePublicKey(from.sig), 'vault.share', signedPart(f), f.sig); }
  catch { throw new VaultError('refused', 'The share file was changed or is not signed by its sender'); }
  const existing = listItems().find((x) => x.received && x.received.shareId === f.shareId && x.received.from === from.fp);
  if (existing && f.version <= existing.received!.version) throw new VaultError('refused', 'This share file is older than the one you have');
  if (f.stopped) {
    if (!existing) return { itemId: null, state: 'stopped' };
    trashItem(existing.id, true); deleteItemForever(existing.id);
    return { itemId: null, state: 'stopped' };
  }
  let ss: Buffer;
  try { ss = hybridDecapsulate(importHybridPrivateKey({ x25519: fromB64url(i.kemX), mlkem: fromB64url(i.kemM) }), fromB64url(i.kemPub), fromB64url(f.ct)); }
  catch { throw new VaultError('refused', 'This share file can’t be opened here'); }
  const k = shareKey(ss, f); ss.fill(0);
  let p: SharePayload;
  try { p = JSON.parse(open(() => k, String(f.item), { purpose: 'vault.share', context: [f.shareId, String(f.version), myFp, from.fp], allow: [ALG.A256GCM] }).toString('utf8')); }
  catch { throw new VaultError('refused', 'The share file was changed'); }
  finally { k.destroy(); }
  if (!VAULT_KINDS.includes(p.kind)) throw new VaultError('refused', 'Unknown kind of item');
  const received = { from: from.fp, fromName: from.name, shareId: f.shareId, version: f.version, canSee: f.canSee === true, state: 'waiting' as const };
  if (existing) {
    const d = getDetails(existing.id);
    saveDetails(existing.id, { ...d, received: { ...received, state: d.received!.state } });
    editItemAsSender(existing.id, p);
    return { itemId: existing.id, state: 'updated' };
  }
  const item = addItem({ name: p.name, kind: p.kind, fields: p.fields, note: p.note, secret: p.secret }, { received });
  return { itemId: item.id, state: 'waiting' };
}
function editItemAsSender(id: string, p: SharePayload): void {
  // The sender changed it: write their values even when this side may not see them.
  const d = getDetails(id); const r = d.received!;
  saveDetails(id, { ...d, received: { ...r, canSee: true } });
  try { editItem(id, { name: p.name, fields: p.fields, note: p.note, secret: p.secret }); }
  finally { const after = getDetails(id); saveDetails(id, { ...after, received: r }); }
}
/** Keep or Decline a shared item that is waiting. */
export function decideShared(itemId: unknown, keep: unknown): void {
  const d: ItemDetails = getDetails(itemId);
  if (!d.received || d.received.state !== 'waiting') throw new VaultError('bad_input', 'Nothing is waiting here');
  if (keep === true) { saveDetails(itemId as string, { ...d, received: { ...d.received, state: 'kept' } }); return; }
  trashItem(itemId, true); deleteItemForever(itemId);
}

