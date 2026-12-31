// One provider list: marks at every size, unknown ids are never "local", picked ids are split the same way.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const L = require('../src/provider-list.js');
const { CODING_APPS, ProviderMark } = require('../src/providers.tsx');
const { modelApp } = require('../src/ChatDetails.tsx');
const mark = (id, size) => renderToStaticMarkup(React.createElement(ProviderMark, { id, size }));

test('every listed provider has its own mark at every size, and nothing is loaded from the internet', () => {
  const ids = [...L.codingApps.map(a => a.id), ...L.modelProviders.map(p => p.id)], chip = mark('local', 14);
  for (const id of ids) for (const size of [10, 14, 20, 48]) {
    assert.match(mark(id, size), new RegExp(`width="${size}"`), `${id} ${size}`);
    assert.doesNotMatch(mark(id, size), /(?:src|href)="https?:/);
  }
  for (const id of ids) assert.notEqual(mark(id, 14), chip, id);
  for (const a of CODING_APPS) for (const w of ['settingsName', 'chatName', 'description', 'signIn']) assert.ok(a.words[w], `${a.id} ${w}`);
});

test('an unknown provider is never shown as a model on this computer', () => {
  for (const id of ['provider:acme:one', 'subscription:other']) { assert.equal(modelApp(id), null, id); assert.equal(L.providerOfModel(id), undefined, id); }
  assert.equal(modelApp('lmstudio:qwen/qwen3-8b').id, 'local');
  for (const name of ['acme', 'openai', '', 'constructor']) { assert.equal(L.modelProvider(name), undefined); assert.equal(L.isLocalProvider(name), false); }
  assert.equal(L.modelProvider('local').id, 'ollama');
});

test('a picked coding app model: app, session and own model', () => {
  const s = '0123456789abcdef0123456789abcdef';
  assert.equal(L.codingAppChoice(`subscription:claude:${s}/opus`).variant, 'opus');
  assert.equal(L.codingAppChoice(`subscription:codex:${s}`).base, `subscription:codex:${s}`);
  for (const bad of [`subscription:gemini:${s}`, 'subscription:claude/', 'subscription:claude/a/b', 'subscription:claude:xyz', 'claude-opus-5']) assert.equal(L.codingAppChoice(bad), undefined, bad);
});
