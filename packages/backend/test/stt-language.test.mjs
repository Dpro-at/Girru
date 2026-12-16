// The language of a short recording comes from the owner's own writing when nothing names it:
// Whisper's own guess on 3 s of Iraqi Arabic came back as English. No audio, no network.
// Run: node --import tsx --test test/stt-language.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
const { languageFromWriting } = await import('../src/services/local-stt.ts');
test('Arabic writing names Arabic; Latin writing leaves the guess to Whisper', () => {
  assert.equal(languageFromWriting(['شلونك اليوم؟', 'كمل الشغل', 'ok']), 'ar');
  assert.equal(languageFromWriting(['How are you today?', 'Please continue']), 'auto');
  assert.equal(languageFromWriting(['Hallo, wie geht es dir?']), 'auto');
  assert.equal(languageFromWriting(['שלום מה שלומך']), 'he');
});
test('too little writing, or a mix with no clear majority, names nothing', () => {
  assert.equal(languageFromWriting([]), 'auto');
  assert.equal(languageFromWriting(['ok']), 'auto');
  assert.equal(languageFromWriting(['hello there my friend how are you', 'مرحبا']), 'auto');
});
