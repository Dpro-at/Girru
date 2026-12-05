'use strict';
// VOICE-LANG-01: replies are spoken in the language they are written in, never with another language's sounds.
const test = require('node:test');
const assert = require('node:assert/strict');
const { SPEECH_LANGUAGES, SAMPLE_SENTENCES, sampleSentence, detectLanguage, speechParts, unsupportedParts } = require('../src/speech-language.js');
const { VOICE_LANGUAGES } = require('../src/voice-library-contract.js');

const SENTENCES = {
  da: 'Jeg har ikke tid i dag, men vi kan tale om det i morgen.', no: 'Jeg har ikke tid i dag, men vi kan snakke om det i morgen.',
  sv: 'Jag har inte tid i dag, men vi kan prata om det i morgon.', hr: 'Danas nemam vremena, ali možemo razgovarati sutra.',
  sl: 'Danes nimam časa, lahko pa se pogovorimo jutri.', cs: 'Dnes nemám čas, ale můžeme si promluvit zítra.',
  sk: 'Dnes nemám čas, ale môžeme sa porozprávať zajtra.', id: 'Saya tidak punya waktu hari ini, tapi kita bisa bicara besok.',
  ms: 'Saya tidak ada masa hari ini, tetapi kita boleh bercakap esok.', es: 'No tengo tiempo hoy, pero podemos hablar mañana.',
  pt: 'Não tenho tempo hoje, mas podemos falar amanhã.', it: 'Oggi non ho tempo, ma possiamo parlare domani.',
  nl: 'Ik heb vandaag geen tijd, maar we kunnen morgen praten.', fi: 'Minulla ei ole tänään aikaa, mutta voimme puhua huomenna.',
  et: 'Mul ei ole täna aega, aga me saame homme rääkida.', hu: 'Ma nincs időm, de holnap beszélhetünk.',
  ro: 'Nu am timp astăzi, dar putem vorbi mâine.', lt: 'Šiandien neturiu laiko, bet galime pasikalbėti rytoj.',
  lv: 'Man šodien nav laika, bet mēs varam runāt rīt.', sw: 'Sina muda leo, lakini tunaweza kuzungumza kesho.',
  en: 'I do not have time today, but we can talk tomorrow.', de: 'Ich habe heute keine Zeit, aber wir können morgen reden.',
  fr: 'Je n’ai pas le temps aujourd’hui, mais nous pouvons parler demain.', tr: 'Bugün vaktim yok ama yarın konuşabiliriz.',
  pl: 'Nie mam dziś czasu, ale możemy porozmawiać jutro.', vi: 'Hôm nay tôi không có thời gian, nhưng chúng ta có thể nói chuyện vào ngày mai.',
  ru: 'Привет, как дела сегодня?', uk: 'Вітаю, як справи сьогодні?', bg: 'Здравейте, как сте днес?', el: 'Γεια σας, τι κάνετε σήμερα;',
  he: 'שלום, מה שלומך היום?', hi: 'नमस्ते, आज आप कैसे हैं?', ko: '안녕하세요, 오늘 어떠세요?', ja: 'こんにちは、今日はお元気ですか。',
  zh: '你好,你今天好吗?', ar: 'مرحباً، كيف حالك اليوم؟',
};

test('every spoken language has a sample sentence, and the Settings list offers all of them', () => {
  assert.equal(SPEECH_LANGUAGES.length, 36);
  assert.deepEqual(Object.keys(SAMPLE_SENTENCES).sort(), [...SPEECH_LANGUAGES].sort());
  assert.deepEqual([...VOICE_LANGUAGES].sort(), [...SPEECH_LANGUAGES].sort(), 'Slovenian and every other spoken language must be choosable');
});

test('sample sentences are in their own language and contain no personal names', () => {
  for (const [language, text] of Object.entries(SAMPLE_SENTENCES)) {
    assert.equal(detectLanguage(text), language, `sample for ${language}`);
    assert.doesNotMatch(text, /Mohamed|محمد|Sara|Omar|Girru/i);
  }
  assert.equal(sampleSentence('xx'), SAMPLE_SENTENCES.en);
});

test('a sentence is recognised in each of the 36 languages, including look-alike pairs', () => {
  assert.deepEqual(Object.keys(SENTENCES).sort(), [...SPEECH_LANGUAGES].sort());
  for (const [language, text] of Object.entries(SENTENCES)) assert.equal(detectLanguage(text), language, text);
});

test('German text with an Arabic voice is spoken in German, not with English sounds', () => {
  assert.deepEqual(speechParts('Das ist nicht schwer, wir machen das zusammen.', { appLanguage: 'ar' }), [{ text: 'Das ist nicht schwer, wir machen das zusammen.', language: 'de' }]);
});

test('a mixed reply is split by language; a single foreign word stays in its sentence', () => {
  assert.deepEqual(speechParts('هذا اسمه machine learning يعني تعلّم الآلة، and it learns from examples.', { appLanguage: 'ar' }).map(p => p.language), ['ar', 'en', 'ar', 'en']);
  assert.deepEqual(speechParts('مرحبا OK كيف الحال', { appLanguage: 'ar' }), [{ text: 'مرحبا OK كيف الحال', language: 'ar' }]);
});

test('unclear text falls back to Girru’s own language when it uses the same letters', () => {
  assert.equal(speechParts('OK', { appLanguage: 'de' })[0].language, 'de');
  assert.equal(speechParts('OK', { appLanguage: 'ar' })[0].language, 'en');
  assert.equal(speechParts('2026', { appLanguage: 'fr' })[0].language, 'fr');
});

test('a fixed language from Settings always wins', () => {
  assert.deepEqual(speechParts('Hello there', { fixed: 'de', appLanguage: 'en' }), [{ text: 'Hello there', language: 'de' }]);
  assert.equal(speechParts('Hello there', { fixed: 'auto', appLanguage: 'en' })[0].language, 'en');
});

test('languages the engine cannot speak are reported, not silently mis-spoken', () => {
  const parts = speechParts('Hallo, wie kann ich dir heute helfen? مرحباً، كيف حالك؟', { appLanguage: 'en' });
  assert.deepEqual(unsupportedParts(parts, ['ar', 'en']), ['de']);
});

test('listening understands every language Girru speaks', () => {
  const { STT_LANGUAGES } = require('../src/conversation-contract.js');
  assert.deepEqual([...STT_LANGUAGES].filter(l => l !== 'auto').sort(), [...SPEECH_LANGUAGES].sort());
});
