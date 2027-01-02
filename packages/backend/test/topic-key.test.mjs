// CORE-MEM-TOPIC / MEM-LANG-01: topic key generation and validation across scripts.
// Run: node --import tsx --test test/topic-key.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const {
  MAX_TOPIC_KEY,
  TopicKeyError,
  isTopicKey,
  normalizeTopicKey,
  suggestTopicKey,
} = await import(pathToFileURL(join(process.cwd(), 'src/memory/topic-key.ts')).href);

test('preserves combining marks in Indic and Thai topic keys', () => {
  assert.equal(suggestTopicKey('नमस्ते दुनिया'), 'नमस्ते-दुनिया');
  assert.equal(isTopicKey('नमस्ते-दुनिया'), true);
  assert.equal(normalizeTopicKey('  नमस्ते / दुनिया  '), 'नमस्ते-दुनिया');

  assert.equal(suggestTopicKey('สวัสดี ครับ'), 'สวัสดี-ครับ');
  assert.equal(isTopicKey('สวัสดี'), true);
  assert.equal(normalizeTopicKey('สวัสดี'), 'สวัสดี');
});

test('keeps Japanese dakuten and Korean Hangul in canonical NFC form', () => {
  assert.equal(suggestTopicKey('データベース 設定'), 'データベース-設定');
  assert.equal(isTopicKey('データベース-設定'), true);

  const korean = suggestTopicKey('한국어 메모리');
  assert.equal(korean, '한국어-메모리'.normalize('NFC'));
  assert.equal(isTopicKey(korean), true);
});

test('rejects bare combining marks and strips leading orphan marks', () => {
  assert.equal(suggestTopicKey('\u0947'), null);
  assert.equal(suggestTopicKey('\u0947-\u093e'), null);
  assert.equal(isTopicKey('\u0947'), false);
  assert.equal(isTopicKey('a-\u0947'), false);
  assert.throws(() => normalizeTopicKey('\u0947'), TopicKeyError);

  assert.equal(suggestTopicKey('\u0947 नमस्ते'), 'नमस्ते');
  assert.equal(suggestTopicKey('a \u0947 b'), 'a-b');
});

test('truncates long keys on grapheme boundaries without splitting surrogate pairs or marks', () => {
  const astral = suggestTopicKey(`a${'𐐷'.repeat(50)}`);
  assert.equal(astral, `a${'𐐷'.repeat(39)}`);
  assert.equal(astral.length, 79);
  assert.equal(isTopicKey(astral), true);

  const hindiLong = suggestTopicKey('नमस्ते '.repeat(20));
  assert.ok(hindiLong !== null && hindiLong.length <= MAX_TOPIC_KEY);
  assert.equal(isTopicKey(hindiLong), true);
  assert.ok(!hindiLong.endsWith('्'), 'must not leave a dangling virama');
});

test('keeps existing Latin, German, French, and Arabic behavior unchanged', () => {
  assert.equal(suggestTopicKey('Favorite Editor!'), 'favorite-editor');
  assert.equal(suggestTopicKey('  Project Alpha / Status  '), 'project-alpha-status');
  assert.equal(suggestTopicKey('Größe & Café'), 'große-cafe');
  assert.equal(suggestTopicKey('اللغة المفضلة'), 'اللغه-المفضله');
  assert.equal(suggestTopicKey('***'), null);
  assert.equal(suggestTopicKey(42), null);
  assert.equal(suggestTopicKey('x'.repeat(300)).length, MAX_TOPIC_KEY);
  assert.equal(normalizeTopicKey('Favorite-Editor'), 'favorite-editor');
  assert.equal(normalizeTopicKey(''), null);
  assert.equal(normalizeTopicKey(null), null);
  assert.throws(() => normalizeTopicKey('---'), TopicKeyError);
  assert.throws(() => normalizeTopicKey({}), TopicKeyError);
  assert.equal(isTopicKey('favorite-editor'), true);
  assert.equal(isTopicKey('Favorite Editor'), false);
});
