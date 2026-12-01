// I18N-01: the server's own words come from locales/<code>/server.json; English is the source.
// Run: node --import tsx --test test/server-language.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { findLocalesDir, loadServerMessages, translateServer, pickServerLanguage, getTranslator, registerExtensionBackendTranslations } from '../src/i18n/index.ts';

test('the repository locales folder is found and English server text loads from it', () => {
  const dir = findLocalesDir();
  assert.equal(dir, resolve('..', '..', 'locales'));
  const en = JSON.parse(readFileSync(join(dir, 'en', 'server.json'), 'utf8'));
  assert.equal(getTranslator('en')('server.notFound'), en.notFound);
  assert.equal(getTranslator('xx')('server.internal'), en.internal, 'an unknown language shows English');
  assert.equal(existsSync(resolve('src', 'i18n', 'locales')), false, 'no second copy of the text inside the backend');
});

test('translation falls back per key and fills {placeholders}', () => {
  const root = mkdtempSync(join(tmpdir(), 'server-locales-'));
  try {
    const write = (file, data) => { mkdirSync(join(root, file, '..'), { recursive: true }); writeFileSync(join(root, file), JSON.stringify(data)); };
    write('en/meta.json', {}); write('en/server.json', { hello: 'Hello {name}', bye: 'Bye' }); write('en/server-trading.json', { order: 'Order {id}' }); write('en/chat.json', { send: 'Send' });
    write('de/meta.json', {}); write('de/server.json', { hello: 'Hallo {name}', bad: 3 });
    write('fr/server.json', { hello: 'Bonjour' }); // no meta.json: not a language
    const messages = loadServerMessages(root);
    assert.deepEqual([...messages.keys()].sort(), ['de', 'en']);
    assert.equal(translateServer(messages, 'de', 'server.hello', { name: 'Mo' }), 'Hallo Mo');
    assert.equal(translateServer(messages, 'de', 'server.bye'), 'Bye');
    assert.equal(translateServer(messages, 'de', 'server.bad'), 'server.bad', 'non-text values are dropped');
    assert.equal(translateServer(messages, 'en', 'server.hello', {}), 'Hello {name}');
    assert.equal(translateServer(messages, 'de', 'server-trading.order', { id: 7 }), 'Order 7', 'an app file is read too');
    assert.equal(translateServer(messages, 'en', 'chat.send'), 'chat.send', 'interface files are not the server\'s');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('Accept-Language picks the exact tag, Chinese script, then the base language; otherwise English', () => {
  const have = ['en', 'de', 'pt-BR', 'zh-Hant'];
  assert.equal(pickServerLanguage('de-AT,de;q=0.9,en;q=0.8', have), 'de');
  assert.equal(pickServerLanguage('fr;q=0.9, pt;q=0.8', have), 'pt-BR');
  assert.equal(pickServerLanguage('zh-TW', have), 'zh-Hant');
  assert.equal(pickServerLanguage('zh-CN', have), 'en', 'never across Chinese scripts');
  assert.equal(pickServerLanguage('en;q=0.5, de;q=0.9', have), 'de', 'weights are honoured');
  assert.equal(pickServerLanguage('de;q=0', have), 'en');
  assert.equal(pickServerLanguage(undefined, have), 'en');
  assert.equal(pickServerLanguage('x'.repeat(600), have), 'en');
});

test('extension keys still use the extension files and i18next placeholders', () => {
  registerExtensionBackendTranslations('demo', 'en', { greet: 'Hi {{name}}' });
  assert.equal(getTranslator('en')('ext-demo:greet', { name: 'Mo' }), 'Hi Mo');
  assert.equal(getTranslator('de')('ext-demo:greet', { name: 'Mo' }), 'Hi Mo', 'falls back to English');
});
