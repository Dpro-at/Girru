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

// STT-LANG-02 / STT-QUALITY-01: one vote per message; the preferred model.
test('one long English paste does not outvote Arabic messages; large-v3 comes first', async () => {
  const stt = await import('../src/services/local-stt.ts');
  const paste = 'Please review this long English document about the release plan and the backlog. '.repeat(20);
  assert.equal(stt.languageFromWriting(['شلونك', paste, 'هسه شنو صار', 'تمام']), 'ar');
  assert.equal(stt.languageFromWriting([paste, 'Erð útis manni?', 'هلو']), 'auto');
  assert.equal(stt.languageFromWriting(['hi']), 'auto');
  assert.deepEqual([...stt.WHISPER_MODELS], ['ggml-large-v3-q5_0.bin', 'ggml-large-v3-turbo-q5_0.bin']);
});
