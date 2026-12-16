// A broken ffmpeg (e.g. after a Homebrew update) no longer stops the phone's voice messages on a Mac:
// speech-to-text and the playable copy fall back to macOS's own afconvert. Throwaway folder, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const mac = process.platform === 'darwin';
const dir = mkdtempSync(join(tmpdir(), 'ap-stt-fallback-'));
process.env.AGENT_PLAYER_DATA_DIR = dir;
// ffmpeg that is present but cannot run, like a Homebrew ffmpeg missing a library.
const broken = join(dir, 'ffmpeg'); writeFileSync(broken, '#!/bin/sh\nexit 1\n'); chmodSync(broken, 0o755);
process.env.DPRO_FFMPEG = broken;
// whisper-cli stand-in: checks it got a 16 kHz WAV and writes the text file whisper would write.
const whisper = join(dir, 'whisper-cli');
writeFileSync(whisper, '#!/bin/sh\nwhile [ $# -gt 0 ]; do case "$1" in -f) f="$2"; shift;; -of) o="$2"; shift;; esac; shift; done\nhead -c 4 "$f" | grep -q RIFF || exit 3\necho "hello from the phone" > "$o.txt"\n');
chmodSync(whisper, 0o755);
process.env.DPRO_WHISPER_CLI = whisper;
process.env.DPRO_WHISPER_MODEL = join(dir, 'model.bin'); writeFileSync(process.env.DPRO_WHISPER_MODEL, 'x');
test.after(() => rmSync(dir, { recursive: true, force: true }));

function phoneClip() {
  // One second of tone as WAV, made into AAC/M4A the way an iPhone records it.
  const rate = 16000, n = rate, pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) pcm.writeInt16LE(Math.round(8000 * Math.sin(2 * Math.PI * 440 * i / rate)), i * 2);
  const head = Buffer.alloc(44); head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8, 'latin1');
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36, 'latin1'); head.writeUInt32LE(pcm.length, 40);
  const wav = join(dir, 'tone.wav'), m4a = join(dir, 'tone.m4a');
  writeFileSync(wav, Buffer.concat([head, pcm]));
  execFileSync('/usr/bin/afconvert', ['-f', 'm4af', '-d', 'aac', wav, m4a]);
  return readFileSync(m4a);
}

test('with a broken ffmpeg a Mac still transcribes the phone recording and makes it playable', { skip: !mac && 'afconvert is macOS only' }, async () => {
  const stt = await import('../src/services/local-stt.ts');
  const setup = stt.sttSetup();
  assert.equal(setup.available, true);
  assert.equal(setup.afconvert, '/usr/bin/afconvert');
  const clip = phoneClip();
  assert.deepEqual(await stt.transcribe(clip, 'en').then((r) => r.text), 'hello from the phone');
  const v = await import('../src/services/chat-voice-notes.ts');
  const chat = '11111111-2222-4333-8444-555555555555';
  const note = v.saveChatVoice(chat, clip.toString('base64'), 1, 'owner');
  const play = await v.playableChatVoice(chat, { ...note, bytes: clip });
  assert.equal(play.type, 'audio/mp4');
  assert.ok(play.bytes.length > 100);
  // WebM cannot go through afconvert: speech-to-text says so instead of hanging.
  await assert.rejects(stt.transcribe(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(400, 7)]), 'en'), /could not be converted|not a supported/i);
});
