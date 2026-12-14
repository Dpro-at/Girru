/**
 * ACCOUNT-ONLINE-01: the Girru password (required at sign-up).
 *
 * Everything here runs on the owner's computer. The account service receives only:
 * - a check value: SHA-256 of a key derived from the password (scrypt, then HKDF "auth"),
 * - the account key locked (AES-256-GCM) with a second key derived from the password (HKDF "wrap"),
 * - the same pair for the recovery key (32 random bytes, shown once as 13 groups of 4).
 * The password and the recovery key never leave this computer.
 */
import {createCipheriv,createDecipheriv,createHash,hkdfSync,randomBytes,scrypt} from 'node:crypto';

export const PASSWORD_KDF={name:'scrypt',n:65536,r:8,p:1} as const;
export type PasswordKdf={name:'scrypt';n:number;r:number;p:number};
const ALPHABET='0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function passwordProblem(password:unknown):string|null{if(typeof password!=='string')return 'account_password_invalid';if([...password].length<10)return 'account_password_short';if(password.length>256)return 'account_password_invalid';return null;}

function stretch(password:string,salt:string,kdf:PasswordKdf):Promise<Buffer>{return new Promise((resolve,reject)=>scrypt(password.normalize('NFC'),Buffer.from(salt,'base64url'),32,{N:kdf.n,r:kdf.r,p:kdf.p,maxmem:256*1024*1024},(e,k)=>e?reject(Error('account_password_kdf_failed')):resolve(k)));}
function keys(material:Buffer,kind:'password'|'recovery'){const auth=Buffer.from(hkdfSync('sha256',material,Buffer.alloc(0),`girru-${kind}-auth-v1`,32)),wrap=Buffer.from(hkdfSync('sha256',material,Buffer.alloc(0),`girru-${kind}-wrap-v1`,32));return {proof:auth.toString('hex'),verifier:createHash('sha256').update(auth).digest('hex'),wrap};}
function lock(wrap:Buffer,accountKey:Buffer,accountId:string){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',wrap,iv);c.setAAD(Buffer.from('girru-account-key-v1:'+accountId));const body=Buffer.concat([c.update(accountKey),c.final()]);return Buffer.concat([iv,body,c.getAuthTag()]).toString('base64url');}
export function openBox(wrap:Buffer,box:string,accountId:string):Buffer{const raw=Buffer.from(box,'base64url');if(raw.length!==60)throw Error('account_password_box_invalid');const d=createDecipheriv('aes-256-gcm',wrap,raw.subarray(0,12));d.setAAD(Buffer.from('girru-account-key-v1:'+accountId));d.setAuthTag(raw.subarray(44));try{return Buffer.concat([d.update(raw.subarray(12,44)),d.final()]);}catch{throw Error('account_password_box_invalid');}}

/** 32 random bytes as 52 letters and digits (no I, L, O, U), in 13 groups of 4. */
export function formatRecoveryKey(raw:Buffer){let bits=0,value=0,out='';for(const b of raw){value=value<<8|b;bits+=8;while(bits>=5){out+=ALPHABET[value>>>bits-5&31];bits-=5;}}if(bits>0)out+=ALPHABET[value<<5-bits&31];return out.match(/.{1,4}/g)!.join('-');}
export function parseRecoveryKey(text:unknown):Buffer{if(typeof text!=='string')throw Error('account_recovery_key_invalid');const clean=text.toUpperCase().replace(/[\s-]/g,'').replace(/O/g,'0').replace(/[IL]/g,'1');if(!/^[0-9A-HJKMNP-TV-Z]{52}$/.test(clean))throw Error('account_recovery_key_invalid');let bits=0,value=0;const out:number[]=[];for(const ch of clean){value=(value<<5|ALPHABET.indexOf(ch))&0xffff;bits+=5;if(bits>=8){out.push(value>>>bits-8&255);bits-=8;}}return Buffer.from(out.slice(0,32));}

/** A new password for an account that has none: what the service keeps, and the recovery key to show once. */
export async function newPasswordVault(password:string,accountId:string){const problem=passwordProblem(password);if(problem)throw Error(problem);const accountKey=randomBytes(32),salt=randomBytes(16).toString('base64url'),recoverySalt=randomBytes(16).toString('base64url'),recoveryRaw=randomBytes(32);
 const p=keys(await stretch(password,salt,PASSWORD_KDF),'password'),r=keys(Buffer.from(hkdfSync('sha256',recoveryRaw,Buffer.from(recoverySalt,'base64url'),'girru-recovery-v1',32)),'recovery');
 return {payload:{kdf:{...PASSWORD_KDF},salt,verifier:p.verifier,box:lock(p.wrap,accountKey,accountId),recoverySalt,recoveryVerifier:r.verifier,recoveryBox:lock(r.wrap,accountKey,accountId),confirmed:true},recoveryKey:formatRecoveryKey(recoveryRaw),accountKey};}

/** What proves the password to the service, and the key that opens the box it sends back. */
export async function passwordKeys(password:string,salt:string,kdf:PasswordKdf){if(typeof password!=='string'||!password)throw Error('account_password_wrong');return keys(await stretch(password,salt,kdf),'password');}
export function recoveryKeys(recoveryKey:string,recoverySalt:string){return keys(Buffer.from(hkdfSync('sha256',parseRecoveryKey(recoveryKey),Buffer.from(recoverySalt,'base64url'),'girru-recovery-v1',32)),'recovery');}

/** Forgot the password: the recovery key opens the account key; a new password locks it again. */
export async function rewrapWithRecovery(recoveryKey:string,recoverySalt:string,recoveryBox:string,newPassword:string,accountId:string){const problem=passwordProblem(newPassword);if(problem)throw Error(problem);const r=recoveryKeys(recoveryKey,recoverySalt);let accountKey:Buffer;try{accountKey=openBox(r.wrap,recoveryBox,accountId);}catch{throw Error('account_recovery_key_wrong');}const salt=randomBytes(16).toString('base64url'),p=keys(await stretch(newPassword,salt,PASSWORD_KDF),'password');return {payload:{recoveryProof:r.proof,kdf:{...PASSWORD_KDF},salt,verifier:p.verifier,box:lock(p.wrap,accountKey,accountId)},accountKey};}

/** Change the password: the same account key, locked with the new one. */
export async function rewrapWithPassword(accountKey:Buffer,newPassword:string,accountId:string){const problem=passwordProblem(newPassword);if(problem)throw Error(problem);const salt=randomBytes(16).toString('base64url'),p=keys(await stretch(newPassword,salt,PASSWORD_KDF),'password');return {kdf:{...PASSWORD_KDF},salt,verifier:p.verifier,box:lock(p.wrap,accountKey,accountId)};}
/** A new recovery key for the same account key; the old one stops working once the service keeps this. */
export function newRecoveryFor(accountKey:Buffer,accountId:string){const recoverySalt=randomBytes(16).toString('base64url'),raw=randomBytes(32),r=keys(Buffer.from(hkdfSync('sha256',raw,Buffer.from(recoverySalt,'base64url'),'girru-recovery-v1',32)),'recovery');return {payload:{recoverySalt,recoveryVerifier:r.verifier,recoveryBox:lock(r.wrap,accountKey,accountId)},recoveryKey:formatRecoveryKey(raw)};}

/** KEEP-ONLINE (Mohamed, 2026-12-14): the key that locks the work kept on the owner's own server comes from the account key, so the Girru password (or its recovery key) opens it on any of the owner's computers; there is no second key to keep. */
export function workKeyFrom(accountKey:Buffer,accountId:string):Buffer{if(accountKey.length!==32)throw Error('account_password_box_invalid');return Buffer.from(hkdfSync('sha256',accountKey,Buffer.alloc(0),'girru-work-online-v1:'+accountId,32));}

/** NEWPC-PLACES-01: the key that seals the owner's place list in the account; the Girru password opens it on a new computer. */
export function placesKeyFrom(accountKey:Buffer,accountId:string):Buffer{if(accountKey.length!==32)throw Error('account_password_box_invalid');return Buffer.from(hkdfSync('sha256',accountKey,Buffer.alloc(0),'girru-places-v1:'+accountId,32));}
const placesAad=(accountId:string)=>Buffer.from('girru-places-v1:'+accountId);
export function sealPlaces(key:Buffer,accountId:string,data:unknown):string{const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(placesAad(accountId));const body=Buffer.concat([c.update(Buffer.from(JSON.stringify(data),'utf8')),c.final()]);return Buffer.concat([iv,body,c.getAuthTag()]).toString('base64url');}
export function openPlaces(key:Buffer,accountId:string,box:string):unknown{const raw=Buffer.from(box,'base64url');if(raw.length<29)throw Error('account_places_invalid');const d=createDecipheriv('aes-256-gcm',key,raw.subarray(0,12));d.setAAD(placesAad(accountId));d.setAuthTag(raw.subarray(raw.length-16));try{return JSON.parse(Buffer.concat([d.update(raw.subarray(12,raw.length-16)),d.final()]).toString('utf8'));}catch{throw Error('account_places_invalid');}}
