/** Metadata-only public contract. Workload/configuration payloads have no field or route here. */
import {createHash,randomBytes} from 'node:crypto';
import {peerKey,publicKeyText,type SignedCommand} from '../phone/protocol/e2e.js';
import {deviceIdOf} from '../phone/protocol/encoding.js';
export const ACCOUNT_PROTOCOL='dpro-account-v1';
export const DEFAULT_GOOGLE_CLIENT_ID='281410907967-kaljlvtllp3kleqfp07j1v7ri68hdun6.apps.googleusercontent.com';
export const RETENTION=Object.freeze({challengeMs:10*60000,accessMs:10*60000,sessionIdleMs:30*86400000,sessionAbsoluteMs:90*86400000,auditMs:30*86400000,purgeMs:86400000,presenceMs:30000,backupMaximumDays:7});
export const servicePeerId=(origin:string)=>createHash('sha256').update(ACCOUNT_PROTOCOL+'\n'+origin).digest('base64url');
export const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
export const opaque=()=>randomBytes(32).toString('base64url');
export function canonical(value:unknown):string{if(value===null||typeof value!=='object')return JSON.stringify(value);if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';return '{'+Object.entries(value as Record<string,unknown>).sort(([a],[b])=>a.localeCompare(b)).map(([key,v])=>JSON.stringify(key)+':'+canonical(v)).join(',')+'}';}
export const object=(v:unknown):v is Record<string,any>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function exact(value:unknown,allowed:readonly string[],required:readonly string[]=allowed):asserts value is Record<string,any>{if(!object(value)||Object.keys(value).some(k=>!allowed.includes(k))||required.some(k=>!Object.hasOwn(value,k)))throw Error('account_input_invalid');}
export const validOpaque=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
export const validId=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v);
export const safeLabel=(v:unknown):v is string=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=64&&!/[\x00-\x1f\x7f]/.test(v);
export function canonicalPublicKey(raw:unknown){if(typeof raw!=='string'||raw.length>256)throw Error('account_public_key_invalid');const key=peerKey(raw);if(publicKeyText(key)!==raw)throw Error('account_public_key_invalid');return {text:raw,key,id:deviceIdOf(key)};}
export function accountOrigin(raw:string,temporaryLoopback=false){const u=new URL(raw);if(u.username||u.password||u.search||u.hash||u.pathname!=='/identity/v1'||u.href.replace(/\/$/,'')!==raw||u.protocol!=='https:'&&!(temporaryLoopback&&u.protocol==='http:'&&u.hostname==='127.0.0.1'&&u.port))throw Error('account_origin_invalid');return u.href;}
export type DeviceStatus='pending'|'approved'|'revoked';
/** What a service can do beyond the first version. An older service sends no list, and the app then asks nothing new. */
export const ACCOUNT_FEATURES=Object.freeze(['version','standing','waiting'] as const);
/** Sent by apps that need only their own computer while it waits to be added. Older services ignore it. */
export const WAITING_VIEW_HEADER='x-girru-waiting-view';
export interface Standing {standing:'active'|'removed'|'refused'|'unknown';/** When it was removed or refused. */at:number|null}
export interface AccountRow {id:string;issuer:string;subject:string;status:'active'|'disabled';security_epoch:number;registry_version:number;created_at:number;reset_required:number;bootstrap_device_id:string|null;totp_secret:string;totp_pending:string;totp_last_counter:number;totp_failures:number;totp_window_start:number;totp_day_failures:number;totp_day_start:number;/** ACCOUNT-ONLINE-01 Girru password: JSON {kdf,salt,verifier,box,recoveryVerifier,recoveryBox}; '' until set. Never the password. */vault:string;places:string;vault_failures:number;vault_window_start:number;vault_day_failures:number;vault_day_start:number}
export interface DeviceRow {id:string;account_id:string;public_key:string;label:string;os_family:'macos'|'windows'|'linux'|'other';app_version:string;status:DeviceStatus;device_epoch:number;registered_at:number;approved_by:string|null;enrollment_hash:string;enrollment_expires_at:number;approved_via:string;revoked_at:number;/** When the app last said its version; 0 = never since the registration. */app_version_at:number;pair_commitment:string;pair_approver_id:string;pair_approver_nonce:string;pair_reveal:string}
export interface SessionRow {id:string;account_id:string;device_id:string;access_hash:string;refresh_hash:string;family_id:string;account_epoch:number;device_epoch:number;service_epoch:string;auth_time:number;issued_at:number;last_used_at:number;access_expires_at:number;absolute_expires_at:number;revoked_at:number|null}
export interface ChallengeRow {hash:string;purpose:'google'|'request'|'refresh'|'standing';public_key:string;account_id:string|null;device_id:string|null;session_id:string|null;operation:string;body_hash:string;created_at:number;expires_at:number}
export interface AccountDeviceView {id:string;publicKey:string;label:string;osFamily:string;appVersion:string;status:DeviceStatus;epoch:number;registeredAt:number;presence:'online'|'unknown';lastHeartbeatAt:number|null;/** Approved and not only on a Google sign-in (the Girru password, the code, a Yes or Keep). Absent from older services. */proven?:boolean;/** When that version was last reported; null = not known since the registration. Absent from older services. */appVersionAt?:number|null}
export interface AccountView {id:string;securityEpoch:number;registryVersion:number;resetRequired:boolean;deviceId:string;deviceStatus:DeviceStatus;devices:AccountDeviceView[];/** Absent from older services. */features?:readonly string[];/** Only for a waiting computer that asked for the short view: what it may do next. */waiting?:{/** Another computer opened the request, so there is a number to compare. */claimed:boolean;/** The account has a two-step code that can add this computer. */authenticator:boolean};protocol:typeof ACCOUNT_PROTOCOL}
export interface DeviceProof {challenge:string;command:SignedCommand}
export interface SessionMaterial {familyId:string;accessToken:string;refreshToken:string;accessExpiresAt:number;absoluteExpiresAt:number;accountId:string;deviceId:string;status:DeviceStatus;securityEpoch:number;serviceEpoch:string}

/** Short comparison shown as pictures on both computers (B2). Commit-then-reveal: the new computer commits to its secret before the approving computer adds its own random value, so nobody (the service included) can choose a value after seeing the others. */
export function deviceComparisonCode(i:{accountId:string;deviceId:string;publicKey:string;commitment:string;approverId:string;approverKey:string;approverNonce:string;reveal:string}){if(digest(i.reveal)!==i.commitment)throw Error('account_pairing_reveal_changed');return digest(canonical({purpose:'dpro-device-comparison-v2',accountId:i.accountId,deviceId:i.deviceId,publicKey:i.publicKey,commitment:i.commitment,approverId:i.approverId,approverKey:i.approverKey,approverNonce:i.approverNonce,reveal:i.reveal})).slice(0,12);}
/** Each computer checks the reveal itself against the commitment it saw before adding its own value; it never trusts the service for that. */
/** Code shown on both screens before keeping a computer that joined with the authenticator code: full 12 characters (48 bits) of its key. */
/** NC2: the two-digit number a new computer shows (10-99), taken from the code both computers compute on their own. */
export function joinNumber(code:string){return 10+parseInt(digest(canonical({purpose:'girru-join-number-v1',code})).slice(0,8),16)%90;}
/** NC2: three numbers for the owner to pick from: the right one and two others (never close to it), in an order that does not give it away. */
export function joinChoices(code:string){const real=joinNumber(code),h=digest(canonical({purpose:'girru-join-choices-v1',code})),out=[real];for(let i=0;out.length<3&&i<60;i+=4){const n=10+parseInt(h.slice(i,i+4),16)%90;if(out.every(x=>Math.abs(x-n)>=5))out.push(n);}for(let n=10;out.length<3;n+=11)if(out.every(x=>Math.abs(x-n)>=5))out.push(n);const at=parseInt(h.slice(60,64),16)%3;[out[0],out[at]]=[out[at],out[0]];return out;}
export function deviceKeyCheckCode(accountId:string,deviceId:string,publicKey:string){return digest(canonical({purpose:'dpro-device-key-check-v1',accountId,deviceId,publicKey})).slice(0,12);}
