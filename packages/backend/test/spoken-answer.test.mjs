import './fixtures/channel-library.mjs';
// CHAT-VOICE-01: answers spoken with the Main Agent's voice (for agents and channels) and channel voice notes.
// Run: node --import tsx --test test/spoken-answer.test.mjs — fake voice server and fake provider, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import Database from 'better-sqlite3';
import { CHANNEL_CATALOG } from 'agent-connect-dpro';
import { joinWavs, pieceLanguage, speak, speechPieces, speechText, voiceCaller, voiceNote, SpokenAnswerError } from '../src/services/spoken-answer.ts';
import { channelVoice, stopChannel } from '../extensions/shared/channel-host.js';
import { registerAgentConnect } from './fixtures/agent-connect-legacy/index.js';

const wav = (samples, rate = 24000) => { const b = Buffer.alloc(44 + samples * 2); b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVE', 8, 'latin1'); b.write('fmt ', 12, 'latin1'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36, 'latin1'); b.writeUInt32LE(samples * 2, 40); return b; };

test('answers become plain speech in short pieces, each in its language', () => {
  assert.equal(speechText('**Done.** See `x` and [the page](https://example.test)\n```js\ncode()\n```'), 'Done. See x and the page');
  const pieces = speechPieces('One. '.repeat(300));
  assert.ok(pieces.length > 1 && pieces.every(p => p.length <= 580));
  assert.equal(pieceLanguage('مرحبا بك', 'auto', ['ar', 'en']), 'ar');
  assert.equal(pieceLanguage('Hello there', 'auto', ['ar', 'de']), 'de');
  assert.equal(pieceLanguage('Hello', 'ar', ['ar', 'en']), 'ar');
  const joined = joinWavs([wav(24000), wav(12000)]);
  assert.equal(joined.seconds, 1.5); assert.equal(joined.bytes.length, 44 + 72000);
  assert.equal(joinWavs([wav(10), wav(10, 16000)]), null);
});

test('speaking goes to the desktop app only, with the owner sign-in, and joins the pieces', async () => {
  const calls = [];
  const send = async (url, init) => {
    calls.push({ url: String(url), ...init, body: init.body ? JSON.parse(init.body) : undefined });
    if (init.method === 'GET') return { status: 200, text: JSON.stringify({ available: true, selectedVoiceId: 'atlas', language: 'auto', languages: ['ar', 'en'] }) };
    const b = JSON.parse(init.body);
    if (b.action === 'speak') return { status: 200, text: JSON.stringify({ id: 'job-' + calls.length, status: 'working' }) };
    return { status: 200, text: JSON.stringify({ id: b.id, status: 'done', audio: wav(2400).toString('base64') }) };
  };
  const call = voiceCaller('Bearer owner-token', { target: () => new URL('http://127.0.0.1:41522/'), send });
  const out = await speak(call, 'Hello. ' + 'مرحبا. '.repeat(120), async () => {});
  assert.ok(out.seconds > 0.1);
  assert.ok(calls.every(c => c.url === 'http://127.0.0.1:41522/api/chat/voice' && c.headers.Authorization === 'Bearer owner-token'));
  assert.ok(calls.filter(c => c.body?.action === 'speak').every(c => c.body.voiceId === 'atlas' && c.body.text.length <= 600));
  await assert.rejects(() => voiceCaller('Bearer x', { target: () => null })('GET'), SpokenAnswerError);
  await assert.rejects(() => voiceCaller('not bearer', { target: () => new URL('http://127.0.0.1:1/'), send })('GET'), SpokenAnswerError);
  const none = voiceCaller('Bearer o', { target: () => new URL('http://127.0.0.1:41522/'), send: async () => ({ status: 200, text: JSON.stringify({ available: true, selectedVoiceId: '' }) }) });
  await assert.rejects(() => speak(none, 'hi'), /Settings › Voice/);
});

test('a spoken answer becomes an OGG/Opus voice note in the Girru app', async () => {
  const seen = [];
  const call = async (method, body) => { seen.push(body); return { type: 'audio/ogg', note: Buffer.from('OggS-note').toString('base64') }; };
  const note = await voiceNote(call, wav(2400));
  assert.equal(note.type, 'audio/ogg'); assert.equal(note.data.toString(), 'OggS-note');
  assert.equal(seen[0].action, 'encode'); assert.equal(Buffer.from(seen[0].audio, 'base64').toString('latin1', 0, 4), 'RIFF');
  await assert.rejects(() => voiceNote(async () => ({ type: 'audio/ogg', note: Buffer.from('RIFF').toString('base64') }), wav(10)), SpokenAnswerError);
  await assert.rejects(() => voiceNote(async () => ({}), wav(10)), SpokenAnswerError);
  await assert.rejects(() => voiceNote(call, Buffer.alloc(6 * 1024 * 1024 + 1)), /too long/);
});

test('a channel voice note is read only within the size limit', () => {
  assert.equal(channelVoice({ text: 'hi' }), null);
  assert.equal(channelVoice({ audio: { data: '../../etc/passwd' } }), null);
  assert.equal(channelVoice({ audio: { data: Buffer.alloc(6 * 1024 * 1024 + 1) } }), null);
  assert.equal(channelVoice({ audio: { data: Buffer.from('OggS'), type: 'audio/ogg' } }).type, 'audio/ogg');
  assert.equal(channelVoice({ audio: { data: Buffer.from('OggS').toString('base64') } }).bytes.toString(), 'OggS');
});

test('a voice note gets an answer; without the voice it falls back to text and never sends silence', async () => {
  const db = new Database(':memory:');
  db.exec("CREATE TABLE extension_configs (extension_id TEXT PRIMARY KEY, enabled INTEGER); INSERT INTO extension_configs VALUES ('agent-connect', 1)");
  let root = { channels: { telegram: { bot_token: 'fake-telegram-token', allowed_users: ['sender'], auto_reply: true, owner_user_id: 'owner' } } };
  const hooks = {}, sends = [], voices = [], turns = [];
  const app = Fastify();
  const api = { db, getConfig: () => root, setConfig: v => { root = v; }, log() {}, authorizeChannelRequest: () => 'owner', authorizeChannelUser() {},
    async processChannelMessage(...args) { turns.push(args); return 'agent answer'; }, registerRoutes(fn) { app.register(fn, { prefix: '/api/ext/agent-connect' }); }, registerTool() {} };
  await registerAgentConnect(api, { createConnector(id, _t, h) { hooks[id] = h.receive; return { state: 'disconnected', async connect() { this.state = 'connected'; }, async disconnect() {},
    async send(conversationId, text) { sends.push(text); return { id: `s${sends.length}`, conversationId }; }, canSendVoice() { return this.state === 'connected'; }, async sendVoice(conversationId, v) { voices.push(v); return { id: 'v1', conversationId }; } }; } });
  await app.ready();
  try {
    await app.inject({ url: '/api/ext/agent-connect/telegram/connect', method: 'POST', headers: { authorization: 'Bearer owner' } });
    const note = { channel: 'telegram', id: 'n1', conversationId: 'room', senderId: 'sender', senderName: 'S', text: '', timestamp: new Date().toISOString(), audio: { data: Buffer.from('OggS0000'), type: 'audio/ogg' } };
    await hooks.telegram(note);
    await hooks.telegram(note); // the same note again is ignored
    assert.equal(turns.length, 1);
    assert.match(turns[0][2], /voice message/i, 'the agent is told when the words could not be written out');
    assert.deepEqual(voices, [], 'no voice without the desktop app');
    assert.deepEqual(sends, ['agent answer'], 'the answer still arrives, as text');
    assert.equal(db.prepare("SELECT state FROM channel_events WHERE id = 'n1' AND direction = 'incoming'").get().state, 'processed');
  } finally { await Promise.allSettled(CHANNEL_CATALOG.map(c => stopChannel(c.id))); await app.close(); db.close(); }
});
