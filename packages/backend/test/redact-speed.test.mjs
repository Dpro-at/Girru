// The secret scan reads long text once: no run of characters makes it start over from every place, and nothing is missed for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { redactImportText } from '../src/memory/import/redact.ts';
import { redactSecrets } from '../src/services/secret-redact.ts';

const long = (part, size = 200_000) => part.repeat(Math.ceil(size / part.length));

test('long runs without a secret are scanned quickly and stay as they are', () => {
  for (const text of [long('a-'), long('a+'), long('token'), long('token-'), long('eyJaaaaaaaaa-'), `password${long(' ')}!`, `كلمة السر${long(' ')},`]) {
    const start = performance.now(), result = redactImportText(text);
    assert.equal(result.text, text); assert.ok(performance.now() - start < 1500, `${text.slice(0, 20)}: ${Math.round(performance.now() - start)} ms`);
    const again = performance.now(); assert.equal(redactSecrets(text).text, text); assert.ok(performance.now() - again < 1500, `card: ${text.slice(0, 20)}`);
  }
  assert.equal(redactSecrets(`${long('a-', 20_000)}token: "abcd" ${long('b-', 20_000)}x://user:pw@host`).count, 2);
});

test('a secret after or inside a long run is still found', () => {
  const run = long('a-', 20_000);
  for (const [text, type, value] of [
    [`${run}token = Zx81kPq-77`, 'secret_assignment', 'Zx81kPq-77'], [`-.${run}"my.password": "two words"`, 'password', 'two words'],
    [`${run} eyJabcdefghij.klmnopqrst.uvwxyzabcd`, 'jwt', 'eyJabcdefghij.klmnopqrst.uvwxyzabcd'], [`${run}x://user:hunter2@host`, 'url_credentials', 'hunter2'],
    ['كلمة السر هي سر123', 'password', 'سر123'],
  ]) {
    const found = []; const result = redactImportText(text, { onSecret: (kind, secret) => { found.push([kind, secret]); return 'KEPT'; } });
    assert.ok(found.some(([kind, secret]) => kind === type && secret.includes(value)), `${type}: ${JSON.stringify(found)}`); assert.ok(!result.text.includes(value), type);
  }
  // A value is cut at 500 characters; the rest of the same run is looked at on its own.
  const cut = redactImportText(`token=${'k'.repeat(500)}-secret=abcdef`); assert.equal(cut.counts.secret_assignment, 2); assert.ok(!cut.text.includes('abcdef'));
});
