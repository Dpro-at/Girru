/**
 * Push delivery (PROTOCOL.md "Notifications"): the computer hands the relay a
 * phone's push token and one sealed `g1.ntf` notice; the relay passes them to
 * Apple (APNs) or Google (FCM) and forgets them. The relay never opens the
 * notice and never stores or prints the token.
 *
 * Only Node's built-in modules: HTTP/2 for APNs, fetch for FCM, and a short
 * signed token (JWT) for each.
 */

import { connect, constants, type ClientHttp2Session } from 'node:http2';
import { createPrivateKey, sign, type KeyObject } from 'node:crypto';

/** Where a push goes: Apple's live service, Apple's development service (Xcode builds), or Google. */
export type PushVia = 'apns' | 'apns-dev' | 'fcm';
/** ok = handed over; gone = the token is dead (the computer forgets it); failed = try later. */
export type PushResult = 'ok' | 'gone' | 'failed';
export type PushSender = (via: PushVia, token: string, env: string) => Promise<PushResult>;

export const PUSH_VIAS: readonly PushVia[] = ['apns', 'apns-dev', 'fcm'];
/** A notice is at most 3500 bytes (PROTOCOL.md "Notice format"). */
export const MAX_NOTICE_BYTES = 3500;
export const APNS_TOKEN = /^[0-9a-f]{64,200}$/;
export const FCM_TOKEN = /^[A-Za-z0-9:_-]{20,4096}$/;

function b64url(data: Buffer | string): string {
  return Buffer.from(data).toString('base64url');
}

function jwt(header: object, claims: object, key: KeyObject, alg: 'ES256' | 'RS256'): string {
  const head = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const sig = alg === 'ES256'
    ? sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' })
    : sign('sha256', Buffer.from(head), key);
  return `${head}.${b64url(sig)}`;
}

export interface ApnsOptions {
  /** The .p8 key from Apple (PEM text). Never printed. */
  keyPem: string;
  keyId: string;
  teamId: string;
  /** The app's bundle id. */
  topic: string;
  /** Test hooks: other hosts (an h2c test server, e.g. http://127.0.0.1:1234). */
  liveHost?: string;
  devHost?: string;
}

/** One HTTP/2 connection per Apple host, reused; a fresh signed token every 50 minutes. */
export function createApnsSender(o: ApnsOptions): (dev: boolean, token: string, env: string) => Promise<PushResult> {
  const key = createPrivateKey(o.keyPem);
  const hosts = { live: o.liveHost ?? 'https://api.push.apple.com', dev: o.devHost ?? 'https://api.sandbox.push.apple.com' };
  const sessions = new Map<string, ClientHttp2Session>();
  let bearer = '';
  let madeAt = 0;

  function auth(): string {
    const now = Date.now();
    if (!bearer || now - madeAt > 50 * 60 * 1000) {
      bearer = jwt({ alg: 'ES256', kid: o.keyId }, { iss: o.teamId, iat: Math.floor(now / 1000) }, key, 'ES256');
      madeAt = now;
    }
    return bearer;
  }

  function session(host: string): ClientHttp2Session {
    const open = sessions.get(host);
    if (open && !open.closed && !open.destroyed) return open;
    const s = connect(host);
    s.on('error', () => { sessions.delete(host); });
    s.on('close', () => { sessions.delete(host); });
    s.unref();
    sessions.set(host, s);
    return s;
  }

  return (dev, token, env) => new Promise<PushResult>((resolve) => {
    const body = JSON.stringify({
      // Apple carries only this neutral line; the phone opens `g` and shows the real text.
      aps: { alert: { title: 'Girru', body: 'Something on your computer needs a look.' }, 'mutable-content': 1, sound: 'default' },
      g: env,
    });
    let done = false;
    const finish = (r: PushResult) => { if (!done) { done = true; resolve(r); } };
    try {
      const req = session(dev ? hosts.dev : hosts.live).request({
        [constants.HTTP2_HEADER_METHOD]: 'POST',
        [constants.HTTP2_HEADER_PATH]: `/3/device/${token}`,
        authorization: `bearer ${auth()}`,
        'apns-topic': o.topic,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        'apns-expiration': String(Math.floor(Date.now() / 1000) + 24 * 60 * 60),
        'content-type': 'application/json',
      });
      let status = 0;
      let answer = '';
      req.setEncoding('utf8');
      req.on('response', (h) => { status = Number(h[constants.HTTP2_HEADER_STATUS]) || 0; });
      req.on('data', (c: string) => { if (answer.length < 512) answer += c; });
      req.on('end', () => {
        if (status === 200) return finish('ok');
        let reason = '';
        try { reason = String((JSON.parse(answer) as { reason?: unknown }).reason ?? ''); } catch { /* no reason */ }
        finish(status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered' || reason === 'DeviceTokenNotForTopic' ? 'gone' : 'failed');
      });
      req.on('error', () => finish('failed'));
      req.setTimeout(10_000, () => { req.close(); finish('failed'); });
      req.end(body);
    } catch {
      finish('failed');
    }
  });
}

export interface FcmOptions {
  /** The Firebase service account JSON (text). Never printed. */
  serviceAccountJson: string;
  /** Test hooks. */
  tokenUrl?: string;
  sendUrl?: string;
}

/** Google: a service-account token (refreshed before it ends), then one data-only message. */
export function createFcmSender(o: FcmOptions): (token: string, env: string) => Promise<PushResult> {
  const account = JSON.parse(o.serviceAccountJson) as { client_email?: string; private_key?: string; project_id?: string; token_uri?: string };
  if (!account.client_email || !account.private_key || !account.project_id) throw new Error('service account incomplete');
  const key = createPrivateKey(account.private_key);
  const tokenUrl = o.tokenUrl ?? account.token_uri ?? 'https://oauth2.googleapis.com/token';
  const sendUrl = o.sendUrl ?? `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`;
  let access = '';
  let until = 0;

  async function auth(): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    if (access && now < until - 300) return access;
    const assertion = jwt({ alg: 'RS256', typ: 'JWT' }, {
      iss: account.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: tokenUrl, iat: now, exp: now + 3600,
    }, key, 'RS256');
    const r = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) throw new Error('token');
    const j = await r.json() as { access_token?: unknown; expires_in?: unknown };
    if (typeof j.access_token !== 'string') throw new Error('token');
    access = j.access_token;
    until = now + (typeof j.expires_in === 'number' ? j.expires_in : 3600);
    return access;
  }

  return async (token, env) => {
    try {
      const r = await fetch(sendUrl, {
        method: 'POST',
        headers: { authorization: `Bearer ${await auth()}`, 'content-type': 'application/json' },
        // Data only: the app opens the notice itself and builds the notification.
        body: JSON.stringify({ message: { token, data: { g: env }, android: { priority: 'high', ttl: '86400s' } } }),
        signal: AbortSignal.timeout(10_000),
      });
      if (r.ok) return 'ok';
      const text = (await r.text()).slice(0, 2048);
      return r.status === 404 || /UNREGISTERED|INVALID_ARGUMENT.*registration/i.test(text) ? 'gone' : 'failed';
    } catch {
      return 'failed';
    }
  };
}

/** One sender for the relay from whichever services are set up; null when none is. */
export function createPushSender(parts: { apns?: ApnsOptions; fcm?: FcmOptions }): PushSender | null {
  const apns = parts.apns ? createApnsSender(parts.apns) : null;
  const fcm = parts.fcm ? createFcmSender(parts.fcm) : null;
  if (!apns && !fcm) return null;
  return async (via, token, env) => {
    if (via === 'fcm') return fcm ? fcm(token, env) : 'failed';
    return apns ? apns(via === 'apns-dev', token, env) : 'failed';
  };
}
