#!/usr/bin/env node
/**
 * girru-relay: runs the relay with settings from the environment.
 *
 *   GIRRU_RELAY_URL    this relay's public name, signed by devices in their hello
 *                      (e.g. wss://relay.example.org/v1; default ws://<host>:<port>/v1)
 *   GIRRU_RELAY_HOST   interface to bind (default 127.0.0.1)
 *   GIRRU_RELAY_PORT   port to bind (default 41540, 0 = any free port)
 *   GIRRU_RELAY_MAX_ENVELOPE_BYTES, GIRRU_RELAY_MESSAGES_PER_SECOND,
 *   GIRRU_RELAY_BYTES_PER_SECOND, GIRRU_RELAY_MAX_CONNECTIONS   optional limits
 *   GIRRU_GIPHY_KEY    turns on GET /v1/gif/search (GIF-01); never printed
 *   GIRRU_GIF_PER_HOUR searches per client address per hour (default 60)
 *   GIRRU_GIF_TOTAL_PER_HOUR searches per hour for the whole relay (default 3000)
 *   GIRRU_RELAY_TRUST_PROXY=1  read the client address from the last X-Forwarded-For entry (only behind our proxy)
 *   GIRRU_APNS_KEY_B64, GIRRU_APNS_KEY_ID, GIRRU_APNS_TEAM_ID, GIRRU_APNS_TOPIC   turn on iPhone pushes
 *                      (the Apple .p8 key as base64, so the relay still reads no files; never printed)
 *   GIRRU_FCM_SERVICE_ACCOUNT_B64   turns on Android pushes (the Firebase service account JSON as base64; never printed)
 *
 * The only output is one line when it starts listening and one when it stops.
 * Message contents, device ids and addresses are never printed.
 */

import { RELAY_NAME_PATTERN } from './encoding.js';
import { createRelay } from './relay.js';
import { createGifSearch } from './gif.js';
import { createPushSender, type ApnsOptions, type FcmOptions } from './push.js';

function numberFromEnv(name: string): number | undefined {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    process.stderr.write(`girru-relay: ${name} must be a whole number\n`);
    process.exit(2);
  }
  return value;
}

const relayUrl = process.env.GIRRU_RELAY_URL || undefined;
if (relayUrl !== undefined && !RELAY_NAME_PATTERN.test(relayUrl)) {
  process.stderr.write('girru-relay: GIRRU_RELAY_URL must look like wss://relay.example.org/v1\n');
  process.exit(2);
}

const giphyKey = process.env.GIRRU_GIPHY_KEY || '';
const http = giphyKey ? [createGifSearch({ apiKey: giphyKey, perHour: numberFromEnv('GIRRU_GIF_PER_HOUR'), totalPerHour: numberFromEnv('GIRRU_GIF_TOTAL_PER_HOUR'), trustProxy: process.env.GIRRU_RELAY_TRUST_PROXY === '1' })] : [];

function secretText(name: string): string | undefined {
  const raw = process.env[name];
  if (!raw) return undefined;
  const text = Buffer.from(raw, 'base64').toString('utf8');
  if (!text.trim()) { process.stderr.write(`girru-relay: ${name} must be base64 text\n`); process.exit(2); }
  return text;
}

const apnsKey = secretText('GIRRU_APNS_KEY_B64');
const apnsId = process.env.GIRRU_APNS_KEY_ID || '', apnsTeam = process.env.GIRRU_APNS_TEAM_ID || '';
if (apnsKey && (!/^[A-Z0-9]{10}$/.test(apnsId) || !/^[A-Z0-9]{10}$/.test(apnsTeam))) {
  process.stderr.write('girru-relay: GIRRU_APNS_KEY_ID and GIRRU_APNS_TEAM_ID must be the 10-character ids from Apple\n');
  process.exit(2);
}
const apns: ApnsOptions | undefined = apnsKey ? { keyPem: apnsKey, keyId: apnsId, teamId: apnsTeam, topic: process.env.GIRRU_APNS_TOPIC || 'dev.girru.app' } : undefined;
const fcmJson = secretText('GIRRU_FCM_SERVICE_ACCOUNT_B64');
const fcm: FcmOptions | undefined = fcmJson ? { serviceAccountJson: fcmJson } : undefined;
let push = null;
try { push = createPushSender({ apns, fcm }); }
catch { process.stderr.write('girru-relay: the push key files are not valid\n'); process.exit(2); }

const relay = createRelay({
  relayUrl,
  host: process.env.GIRRU_RELAY_HOST || undefined,
  port: numberFromEnv('GIRRU_RELAY_PORT'),
  maxEnvelopeBytes: numberFromEnv('GIRRU_RELAY_MAX_ENVELOPE_BYTES'),
  messagesPerSecond: numberFromEnv('GIRRU_RELAY_MESSAGES_PER_SECOND'),
  bytesPerSecond: numberFromEnv('GIRRU_RELAY_BYTES_PER_SECOND'),
  maxConnections: numberFromEnv('GIRRU_RELAY_MAX_CONNECTIONS'),
}, http, push);

relay.listen().then(
  ({ host, port }) => {
    process.stderr.write(`girru-relay: listening on ${host}:${port}${push ? ' (push on)' : ''}\n`);
  },
  (err: NodeJS.ErrnoException) => {
    process.stderr.write(`girru-relay: failed to start (${err.code ?? 'unknown error'})\n`);
    process.exit(1);
  },
);

let stopping = false;
function stop(): void {
  if (stopping) return;
  stopping = true;
  relay.close().then(() => {
    process.stderr.write('girru-relay: stopped\n');
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
