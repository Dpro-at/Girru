// I18N-ALL-01: reply texts written in English in route code are sent in the request's language.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { translateReplyBody, translateReplyText, loadServerMessages } from '../src/i18n/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const locales = join(here, '..', '..', '..', 'locales');

test('every listed reply text is a plain English text or a {placeholder} pattern', () => {
  for (const file of readdirSync(join(locales, 'en')).filter(f => /^server-.+\.json$/.test(f))) {
    const table = JSON.parse(readFileSync(join(locales, 'en', file), 'utf8'));
    for (const [key, value] of Object.entries(table)) {
      assert.equal(typeof value, 'string', `${file} ${key}`);
      assert.doesNotMatch(value, /<\/?[A-Za-z][^>]*>/, `${file} ${key}: no HTML`);
    }
  }
});

test('English replies are never changed; unknown text and non-text fields pass through', () => {
  const body = JSON.stringify({ error: 'Card not found', code: 'card_missing' });
  assert.equal(translateReplyBody('en', body), body);
  assert.equal(translateReplyText('en', 'Card not found'), 'Card not found');
  assert.equal(translateReplyText('xx', 'Something nobody listed'), 'Something nobody listed');
  assert.equal(translateReplyBody('de', '{"items":[1,2]}'), '{"items":[1,2]}');
  assert.equal(translateReplyBody('de', 'not json "error"'), 'not json "error"');
});

test('the loader reads server*.json of every language, English first', () => {
  const dir = mkdtempSync(join(tmpdir(), 'girru-locales-'));
  for (const [code, files] of Object.entries({ en: { 'server-api.json': { cardNotFound: 'Card not found', couldNotOpen: 'Could not open {name}.' } }, de: { 'server-api.json': { cardNotFound: 'Karte nicht gefunden', couldNotOpen: '{name} konnte nicht geöffnet werden.' } } })) {
    mkdirSync(join(dir, code));
    writeFileSync(join(dir, code, 'meta.json'), JSON.stringify({ name: code, nativeName: code, dir: 'ltr', status: 'draft' }));
    for (const [f, t] of Object.entries(files)) writeFileSync(join(dir, code, f), JSON.stringify(t));
  }
  const all = loadServerMessages(dir);
  assert.equal(all.get('de')['server-api.cardNotFound'], 'Karte nicht gefunden');
  assert.equal(all.get('en')['server-api.couldNotOpen'], 'Could not open {name}.');
});
