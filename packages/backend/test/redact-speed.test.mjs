// The secret scan reads long text once: no run of characters makes it start over from every place, and nothing is missed for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { redactImportText } from '../src/memory/import/redact.ts';
import { PREVIEW_CHARS, liveWork, previewText } from '../src/services/chat-runs.ts';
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
});

test('a long secret is hidden to its last character, and the field after it stays', () => {
  for (const size of [199, 200, 201, 499, 500, 501, 5000]) {
    const value = 'k'.repeat(size - 1) + 'Z';
    for (const [text, rest] of [[`token=${value}, name=demo`, ', name=demo'], [`"password": "${value}", "name": "demo"`, ', "name": "demo"'], [`password is ${value}; name demo`, '; name demo'], [`كلمة السر هي ${value}، demo`, '، demo']]) {
      const result = redactImportText(text); assert.equal(result.total, 1, `${size} ${text.slice(0, 14)}`); assert.ok(!/kk|Z/.test(result.text) && result.text.endsWith(rest), `${size}: ${result.text.slice(-60)}`);
    }
  }
  // A quote that is never closed on its line is not a value; the scan stays quick.
  const open = `token="${'word '.repeat(40_000)}`, start = performance.now(); assert.equal(redactImportText(open).text, open); assert.ok(performance.now() - start < 1500);
});

test('the short input of a running step is cut after the scan, not before', () => {
  for (const words of [100, 3000, 60_000]) {
    const call = { name: 'run', input: `{"password": "${'loose words '.repeat(words)}", "next": "x"}` }, show = () => liveWork([{ kind: 'tools', calls: [call] }]).steps[0].input;
    assert.ok(!show().includes('loose') && show().includes('"next"'), show());
    const start = performance.now(); for (let n = 0; n < 50; n++) show(); assert.ok(performance.now() - start < 500, 'scanned once');
    call.input = 'changed'; assert.equal(show(), 'changed');
  }
});

test('the live preview of a long reply shows no end of a secret whose start lies before the part shown', () => {
  const shown = previewText(`Intro password: "${'loose words '.repeat(3000)}" and ${'more text '.repeat(200)}`);
  assert.ok(!shown.includes('loose') && shown.includes('more text') && shown.length <= PREVIEW_CHARS);
  const text = 'plain words here '.repeat(30_000), start = performance.now(); assert.equal(previewText(text).length, PREVIEW_CHARS); assert.ok(performance.now() - start < 500);
});

test('a quoted secret still being written never shows in the live preview, at any point of the reply', () => {
  for (const [name, text] of [...['password = ', 'Password : ', 'PASSWORT=', 'my pin = "1" passcode : ', 'api_key => ', 'secret token: ', 'auth_key = '].map((name) => [name, `${name}"loose words here" then more `]), ['plain', 'Use password: "loose words here" and go on now '], ['json', '{ "api_key": "loose words here", "next": "x y" } '], ['single', "token = 'loose words here' then more "], ['next line', 'password:\n  "loose words here" then more ']]) {
    for (let end = 1; end <= text.length; end++) { const shown = previewText(text.slice(0, end)); assert.ok(!/loose|words|here/.test(shown), `${name} ${end}: ${shown}`); }
    assert.ok(/go on now|next|then more/.test(previewText(text)), name);
  }
  assert.equal(previewText('She said: "open words that are no secret '), 'She said: "open words that are no secret ');
  assert.equal(previewText('the token: "open\nnext line stays '), 'the token: "open\nnext line stays ');
  for (const text of ['token="a b" '.repeat(20_000), `token="${'word '.repeat(40_000)}`, `token:"x secret:'y `.repeat(10_000)]) { const start = performance.now(); previewText(text); assert.ok(performance.now() - start < 1500, text.slice(0, 20)); }
});

test('the title of a plan step is cut after the scan, not before', () => {
  const cut = JSON.stringify({ steps: [{ title: 'Deploy password = "loose words', status: 'active' }] });
  assert.ok(!/loose|words/.test(liveWork([{ kind: 'tools', calls: [{ name: 'plan_steps', input: cut }] }]).plan[0].title));
  const input = JSON.stringify({ steps: [{ title: `Deploy password: "${'loose words '.repeat(100)}" then go`, status: 'active' }] });
  const [step] = liveWork([{ kind: 'tools', calls: [{ name: 'plan_steps', input }] }]).plan;
  assert.ok(!step.title.includes('loose') && step.title.endsWith('then go') && step.title.length <= 120, step.title);
});

test('a quoted secret with another kind of quote inside is hidden whole, while it is written and after', () => {
  for (const [open, inner] of [['"', "owner's loose words"], ["'", 'the "loose" words'], ['`', `owner's "loose" words`]]) {
    const text = `{"password": ${open}${inner}${open}, "note": "keep this"} `, hidden = (shown) => assert.ok(!/owner|loose|words|the /.test(shown), shown);
    for (let end = 1; end <= text.length; end++) hidden(previewText(text.slice(0, end)));
    const [step] = liveWork([{ kind: 'tools', calls: [{ name: 'run', input: text }] }]).steps;
    for (const shown of [previewText(text), step.input, redactImportText(text).text]) { hidden(shown); assert.ok(shown.includes('"note": "keep this"'), shown); }
    assert.equal(redactImportText(text).total, 1);
  }
  const many = `token:"x secret:'y `.repeat(10_000), start = performance.now(); redactImportText(many); assert.ok(performance.now() - start < 1500);
});

test('a secret inside a quoted value that is left as it is, is still found', () => {
  for (const text of [`password: "[REDACTED:openai_key] password='loose words'" end`, `token: "<a> token='loose words'>" end`, `password: "sk-ant-${'a'.repeat(30)} passwort=loose" end`]) { const shown = redactImportText(text).text; assert.ok(!shown.includes('loose') && shown.endsWith(' end'), shown); }
  for (const text of [`token: "<a> token=" secret: "real loose words" end`, `password: '<a> password=' password: 'loose words' end`, `token="a token=" secret='it"s loose words' end`, `token: "<a> token='<b> token=\`loose words\`>'>" end`]) { const shown = redactImportText(text).text; assert.ok(!shown.includes('loose') && shown.endsWith(' end'), shown); }
  for (const text of ['password: "[REDACTED:password]" and more', 'token=[REDACTED:secret_assignment]']) assert.equal(redactImportText(text).text, text);
});

test('the live preview stays quick on a long text, with or without spaces', () => {
  for (const text of ['a-'.repeat(100_000) + ' ', 'a-'.repeat(100_000), 'const token = getToken(config.apiKey);\n'.repeat(5000), `token:"[REDACTED token:'[REDACTED token:\`[REDACTED `.repeat(5000), 'token=[REDACTED'.repeat(10_000) + ' ']) {
    const start = performance.now(); previewText(text); assert.ok(performance.now() - start < 500, `${text.slice(0, 20)} ${performance.now() - start}`);
  }
  assert.equal(previewText('one two'), 'one '); assert.equal(previewText('one two\n'), 'one two\n'); assert.equal(previewText('word'), '');
});

test('where a quote could close a value or open the next one, the rest of the line is hidden', () => {
  for (const text of [`token: "<a> token="loose words">" end`, `password: "[REDACTED:openai_key] password="loose words" end`, `token: "<a> token=" secret: "real loose words" end`, `password='x token='loose words' end`, `token="abc API_KEY : "loose words" end`,
    `token="a token=" secret='it"s loose words' end`, `password="a password=" password='it"s loose words' end`, `token="a token=" secret=\`it"s loose words\` end`]) {
    const shown = redactImportText(`before ${text}\nnext line`).text; assert.ok(!shown.includes('loose') && shown.startsWith('before ') && shown.endsWith('\nnext line'), shown);
  }
  // The quote clearly closes here: what follows on the line stays.
  for (const rest of [', "note": "kept"}', '}', '; next()', ' + key', '+key', ' end', '   ']) { const shown = redactImportText(`{"token_url": "https://a.example/?token="${rest}`).text; assert.ok(shown.endsWith(rest) && !shown.includes('a.example'), shown); }
  const kept = [], onSecret = (type, value) => { kept.push(value); return 'KEPT'; };
  const two = redactImportText(`token: "a token="loose words" x=1\ntoken: "ordinary one"`, { onSecret }); assert.ok(!two.text.includes('loose')); assert.equal(two.total, 2); assert.deepEqual(kept, ['ordinary one']);
  kept.length = 0; redactImportText('token: "abc token="   \n', { onSecret }); assert.deepEqual(kept, ['abc token=']);
  const clear = '{"token": "abcdef", "note": "the token is set", "x": "y"}'; assert.equal(redactImportText(clear).text, '{"token": "[REDACTED:secret_assignment]", "note": "the token is set", "x": "y"}');
  for (const text of ['token="'.repeat(30_000), `token="${'token='.repeat(30_000)}`, `token="${'token= '.repeat(30_000)}" x`, `token="a token=${' '.repeat(100_000)}`, `${'token="<a>" '.repeat(20_000)}`]) {
    const start = performance.now(); redactImportText(text); assert.ok(performance.now() - start < 1000, `${text.slice(0, 16)} ${performance.now() - start}`);
  }
});

test('a quote opened inside a value that is left as it is, and closed after it, hides the rest of the line', () => {
  for (const key of ['token', 'password']) for (const [o, i] of ['"\'', '"`', '\'"', '`"']) {
    const kept = [], text = `${key}: ${o}<a> ${key}=${i}loo${o}se words${i}>${o} end`;
    const shown = redactImportText(text, { onSecret: (_t, value) => { kept.push(value); return 'KEPT'; } }).text;
    assert.ok(!/loo|se words/.test(shown) && shown.startsWith(`${key}: ${o}<a> ${key}=${i}[REDACTED:`), shown); assert.deepEqual(kept, []);
  }
  const three = redactImportText('token: "<a> token=\'real loose token=`x\' y" z loose` end\nnext').text; assert.ok(!/loose|real/.test(three) && three.endsWith('\nnext'), three);
  for (const text of [`token: "<a> x='lo token=\`loose" words\` end`, `token: "<a> x=' token=\`loose"se words\` end`, `token: "<a> token=' b>" secret: "it's loose" end`]) {
    const kept = [], shown = redactImportText(`${text}\nnext line`, { onSecret: (_t, value) => { kept.push(value); return 'KEPT'; } }).text;
    assert.ok(!/loose|words/.test(shown) && shown.endsWith('\nnext line'), shown); assert.deepEqual(kept, []);
  }
  // Nothing after it closes that quote: the line goes on as usual.
  assert.equal(redactImportText(`token: "<a> token='lo" end\n'`).text, `token: "<a> token='lo" end\n'`);
  for (const part of [`token: "<a> token='lo`, `token="<a token='<b token=\`<c `, `token: "<a> x='" `, `a='`, 'a = ']) {
    const text = part.repeat(Math.ceil(200_000 / part.length)), start = performance.now(); redactImportText(text); assert.ok(performance.now() - start < 1000, `${part} ${performance.now() - start}`);
  }
});
