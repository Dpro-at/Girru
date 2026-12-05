// CHAT-VOICE-01: voice messages kept with a chat (the owner's recording, the agent's spoken answer).
// Run: node --import tsx --test test/chat-voice-notes.test.mjs — throwaway data folder, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'ap-chat-voice-'));
process.env.AGENT_PLAYER_DATA_DIR = dir;
const v = await import('../src/services/chat-voice-notes.ts');
const chat = '11111111-2222-4333-8444-555555555555';
const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200, 7)]);
const wav = Buffer.alloc(200); wav.write('RIFF', 0, 'latin1'); wav.write('WAVE', 8, 'latin1');

test.after(() => rmSync(dir, { recursive: true, force: true }));

test('a recording is kept with its chat and read back by id only', () => {
  const note = v.saveChatVoice(chat, webm.toString('base64'), 4.26, 'owner');
  assert.match(note.id, /^[a-f0-9]{32}$/);
  assert.deepEqual({ type: note.type, seconds: note.seconds, from: note.from }, { type: 'audio/webm', seconds: 4.3, from: 'owner' });
  const back = v.readChatVoice(chat, note.id);
  assert.ok(back && back.bytes.equals(webm));
  const answer = v.saveChatVoice(chat, wav.toString('base64'), 12, 'agent');
  assert.equal(v.readChatVoice(chat, answer.id)?.from, 'agent');
  assert.equal(v.readChatVoice(chat, '../../etc/passwd'), null);
  assert.equal(v.readChatVoice(chat, 'a'.repeat(32)), null);
  assert.equal(v.readChatVoice('22222222-2222-4333-8444-555555555555', note.id), null, 'another chat cannot read it');
});

test('only real audio, at most 6 MB and 3 minutes', () => {
  assert.throws(() => v.saveChatVoice(chat, Buffer.from('#!/bin/sh').toString('base64'), 2, 'owner'), /WebM, Ogg, MP4 and WAV/);
  assert.throws(() => v.saveChatVoice(chat, webm.toString('base64'), 181, 'owner'), /3 minutes/);
  assert.throws(() => v.saveChatVoice(chat, webm.toString('base64'), 0, 'owner'), /3 minutes/);
  assert.throws(() => v.saveChatVoice(chat, 'not base64!', 2, 'owner'), /6 MB/);
  assert.throws(() => v.saveChatVoice(chat, 'A'.repeat(Math.ceil(v.MAX_VOICE_BYTES / 3) * 4 + 4), 2, 'owner'), /6 MB/);
  assert.throws(() => v.saveChatVoice('../x', webm.toString('base64'), 2, 'owner'), /bad chat/);
  assert.equal(v.sniffVoice(Buffer.from('OggS0000')), 'audio/ogg');
  assert.equal(v.sniffVoice(Buffer.from('0000ftypM4A ')), 'audio/mp4');
});

test('deleting the chat removes its voice messages', () => {
  const note = v.saveChatVoice(chat, webm.toString('base64'), 1, 'owner');
  assert.ok(existsSync(join(dir, 'chat-voice', chat)));
  v.deleteChatVoices(chat);
  assert.equal(existsSync(join(dir, 'chat-voice', chat)), false);
  assert.equal(v.readChatVoice(chat, note.id), null);
});
