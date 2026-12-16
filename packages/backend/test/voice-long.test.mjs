// VOICE-LONG-01: the backend spoken answer shrinks a long WAV to 16 kHz instead of refusing it.
import test from 'node:test';
import assert from 'node:assert/strict';
const { fitVoiceWav } = await import('../src/services/spoken-answer.ts');
function tone(seconds, rate) {
  const n = Math.round(seconds * rate), data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(16000 * Math.sin(2 * Math.PI * 220 * i / rate)), i * 2);
  const h = Buffer.alloc(44); h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8, 'latin1'); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36, 'latin1'); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
test('a 3-minute 24 kHz answer fits 6 MB at 16 kHz with its full length; a short one is untouched', () => {
  const cap = 6 * 1024 * 1024, short = tone(5, 24000);
  assert.equal(fitVoiceWav(short, cap), short);
  const out = fitVoiceWav(tone(180, 24000), cap);
  assert.ok(out && out.length <= cap);
  assert.equal(out.readUInt32LE(24), 16000);
  assert.ok(Math.abs(out.readUInt32LE(40) / 32000 - 180) < 0.01);
  assert.equal(fitVoiceWav(Buffer.alloc(cap + 1), cap), null);
});
