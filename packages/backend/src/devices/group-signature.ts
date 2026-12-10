/**
 * QSL-01 Q6b: group documents carry an ML-DSA-65 signature (NIST FIPS 204) next to the P-256 one.
 *
 * Group documents are the signed commands that hold a computer group together: owner-membership
 * snapshots (computer groups and the account path), and witness requests and answers. Normal link
 * messages are not group documents and keep their exact shape (older computers refuse extra fields).
 *
 * - Signing: when the signing key has an ML-DSA-65 key next to it (made from a random 32-byte seed
 *   kept in the desktop safe store with the P-256 key; only keys made by this version have one),
 *   the signed command gets one extra field `pq: {key, sig}`. Older verifiers ignore it.
 * - Checking: the P-256 signature is checked first, as before. Then, per P-256 signing key: a `pq`
 *   field must verify; the first good one pins that ML-DSA key; from then on a document without
 *   `pq`, or with another ML-DSA key, is refused (downgrade lock, kept in
 *   <data>/devices/group-signatures.json). A key that never dual-signed is accepted as before.
 * - Pinned at setup (QSL-01, every profile): a computer pins its own keys when it unlocks them, and
 *   a joining computer pins the group's membership key from the owner invitation once the owner
 *   confirmed the check code. Pin-on-first-use is only left for keys no setup step has seen.
 */
import fs from 'node:fs';
import path from 'node:path';
import {createHash,createPrivateKey,createPublicKey,sign,verify,type KeyObject} from 'node:crypto';
import {dataRoot} from '../config/data-root.js';
import type {Identity,SignedCommand} from '../phone/protocol/e2e.js';

export interface GroupPqKey {privateKey:KeyObject;publicKey:KeyObject;text:string}
export type GroupSigner=Identity&{pq?:GroupPqKey|null};
export type GroupSigned=SignedCommand&{pq?:{key:string;sig:string}};

const CONTEXT=Buffer.from('girru/v1/group-doc');
const LOCK_FILE=()=>path.join(dataRoot(),'devices','group-signatures.json');
const B64=/^[A-Za-z0-9_-]+$/;
const sha=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');

/** The ML-DSA-65 key made from a stored seed; null when the key has none (made before Q6b). */
export function groupPqKey(seed:unknown):GroupPqKey|null{
 if(seed===undefined||seed===null)return null;
 const bytes=typeof seed==='string'&&B64.test(seed)?Buffer.from(seed,'base64url'):null;
 if(!bytes||bytes.length!==32)throw Error('computer_group_pq_seed_invalid');
 const privateKey=createPrivateKey({key:bytes,format:'raw-seed',asymmetricKeyType:'ml-dsa-65'} as any);bytes.fill(0);
 const publicKey=createPublicKey(privateKey);
 return {privateKey,publicKey,text:(publicKey.export({format:'der',type:'spki'}) as Buffer).toString('base64url')};
}

const message=(s:SignedCommand)=>Buffer.from('girru/v1/group-pq\n'+JSON.stringify([s.device,s.to,s.ctr,s.ts,s.nonce,s.body,s.sig]),'utf8');

/** Add the ML-DSA-65 signature to a signed command when the signer has the key. */
export function addGroupSignature(signed:SignedCommand,signer:GroupSigner):GroupSigned{
 if(!signer.pq)return signed;
 return {...signed,pq:{key:signer.pq.text,sig:sign(null,message(signed),{key:signer.pq.privateKey,context:CONTEXT} as any).toString('base64url')}};
}

function readLocks():Record<string,string>{try{const v=JSON.parse(fs.readFileSync(LOCK_FILE(),'utf8'));if(v?.v!==1||!v.locks||typeof v.locks!=='object')return {};const out:Record<string,string>={};for(const [k,x] of Object.entries(v.locks))if(/^[a-f0-9]{64}$/.test(k)&&typeof x==='string'&&/^[a-f0-9]{64}$/.test(x))out[k]=x;return out;}catch{return {};}}
function writeLock(id:string,keyHash:string){const f=LOCK_FILE(),locks=readLocks();if(locks[id])return;if(Object.keys(locks).length>=4096)throw Error('computer_group_lock_capacity');locks[id]=keyHash;fs.mkdirSync(path.dirname(f),{recursive:true,mode:0o700});const tmp=`${f}.${process.pid}.${Date.now()}.tmp`;fs.writeFileSync(tmp,JSON.stringify({v:1,locks}),{mode:0o600});fs.renameSync(tmp,f);}

/** The ML-DSA-65 public key text (base64url SPKI) checked for shape; throws when it is not one. */
export function groupPqKeyText(text:unknown):string{
 if(typeof text!=='string'||!B64.test(text)||text.length>4096)throw Error('computer_group_signature_invalid');
 let key:KeyObject;try{key=createPublicKey({key:Buffer.from(text,'base64url'),format:'der',type:'spki'});}catch{throw Error('computer_group_signature_invalid');}
 if((key.asymmetricKeyType as string)!=='ml-dsa-65')throw Error('computer_group_signature_invalid');
 return text;
}

/** The fingerprint (sha256 hex of the SPKI) that an owner invitation carries for an ML-DSA-65 key. */
export const groupPqFingerprint=(pqText:string)=>sha(Buffer.from(groupPqKeyText(pqText),'base64url'));

/**
 * Pin the ML-DSA-65 key of a P-256 group key at an owner-confirmed setup step, by key text or by
 * fingerprint. Another key already pinned is refused.
 */
export function pinGroupKey(signerPublicKey:string,pq:{text:string}|{fingerprint:string}):void{
 const keyHash='text' in pq?groupPqFingerprint(pq.text):pq.fingerprint;
 if(typeof keyHash!=='string'||!/^[a-f0-9]{64}$/.test(keyHash))throw Error('computer_group_signature_invalid');
 const id=sha('girru/v1/group-lock\n'+signerPublicKey),pinned=readLocks()[id];
 if(pinned===keyHash)return;
 if(pinned)throw Error('computer_group_signature_key_changed');
 writeLock(id,keyHash);
}

/**
 * Check the ML-DSA-65 part of a group document whose P-256 signature by `signerPublicKey` (base64url
 * SPKI text) has already been verified. Returns 'dual' or 'p256' (only for a key that never dual-signed).
 */
export function checkGroupSignature(signed:GroupSigned,signerPublicKey:string):'dual'|'p256'{
 const id=sha('girru/v1/group-lock\n'+signerPublicKey),pinned=readLocks()[id],pq=(signed as any).pq;
 if(pq===undefined){if(pinned)throw Error('computer_group_signature_downgrade');return 'p256';}
 if(!pq||typeof pq!=='object'||Array.isArray(pq)||Object.keys(pq).sort().join(',')!=='key,sig'||typeof pq.key!=='string'||typeof pq.sig!=='string'||!B64.test(pq.key)||!B64.test(pq.sig)||pq.key.length>4096||pq.sig.length>6000)throw Error('computer_group_signature_invalid');
 let key:KeyObject;try{key=createPublicKey({key:Buffer.from(pq.key,'base64url'),format:'der',type:'spki'});}catch{throw Error('computer_group_signature_invalid');}
 if((key.asymmetricKeyType as string)!=='ml-dsa-65')throw Error('computer_group_signature_invalid');
 const keyHash=sha(Buffer.from(pq.key,'base64url'));
 if(pinned&&pinned!==keyHash)throw Error('computer_group_signature_key_changed');
 let ok=false;try{ok=verify(null,message(signed),{key,context:CONTEXT} as any,Buffer.from(pq.sig,'base64url'));}catch{ok=false;}
 if(!ok)throw Error('computer_group_signature_invalid');
 if(!pinned)writeLock(id,keyHash);
 return 'dual';
}
