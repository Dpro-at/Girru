/** Provider kit, step 0: one list of providers. These values are what each caller did before the list existed. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const R = await import('../src/llm/provider-registry.ts');
const { providerIsLocal } = await import('../src/memory/stays-local.ts');
const { isPaidProviderUrl } = await import('../src/llm/model-call.ts');
const { priceFor, isPaidProvider } = await import('../src/services/cost-budget.ts');
const { providerHost } = await import('../src/vault/store.ts');
const { appOfModel } = await import('../src/services/task-page.ts');
const { appOf } = await import('../src/services/runs.ts');
const { modelLabel } = await import('../src/services/genvr-world.ts');
const { canonicalModelSelection } = await import('../src/services/model-catalogue.ts');
const { isLocalTurnProvider } = await import('../src/services/local-turn.ts');

test('every entry is complete and no two entries share a name or a prefix', () => {
  const ids = R.PROVIDERS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  const names = R.PROVIDERS.filter((p) => p.kind !== 'subscription').flatMap((p) => [p.saved, ...(p.aliases ?? [])]);
  assert.equal(new Set(names).size, names.length);
  const prefixes = R.PROVIDERS.flatMap((p) => p.modelPrefix ?? []);
  for (const a of prefixes) for (const b of prefixes) assert.ok(a === b || !a.startsWith(b), `${a} / ${b}`);
  for (const p of R.PROVIDERS) {
    assert.ok(!p.pickable || p.runner, `${p.id} can be picked but nothing answers`);
    assert.equal(!!p.host, p.kind === 'key', `${p.id}: only an online API has a host`);
  }
});

test('coding apps: model ids, names and saved words stay as they were', () => {
  const rows = [
    ['subscription:claude', 'Claude Code', 'Claude Code'], ['subscription:claude/opus', 'Claude Code', 'Claude Code'],
    ['subscription:codex:0123456789abcdef0123456789abcdef/gpt-6', 'Codex', 'Codex'], ['subscription:gemini', 'Antigravity', 'Gemini'],
  ];
  for (const [model, name, taskName] of rows) {
    assert.equal(modelLabel(model), name);
    assert.deepEqual(appOfModel(model), { app: taskName, paid: false });
    assert.equal(appOf(model), taskName);
  }
  assert.deepEqual(R.CODING_APPS.map((p) => [p.modelPrefix, p.app.kind, p.app.command]), [['subscription:claude', 'claude', 'claude'], ['subscription:codex', 'codex', 'codex'], ['subscription:gemini', 'gemini', 'agy']]);
  assert.equal(R.codingAppOf('claude-opus-5'), undefined);
  assert.equal(R.codingAppOf(null), undefined);
});

test('a model id leads to its provider', () => {
  for (const [model, id] of [['qwen3.5:9b', 'ollama'], ['hf.co/x/y:Q4', 'ollama'], ['lmstudio:qwen/qwen3-8b', 'lmstudio'], ['openai-local:qwen3', 'openai-local'], ['claude-sonnet-5-5', 'claude'], ['subscription:codex/gpt-6', 'codex']]) assert.equal(R.providerOfModel(model).id, id, model);
  assert.deepEqual(['claude-opus-5', 'lmstudio:x', 'openai-local:x', 'qwen3:8b', 'claude'].map(R.notAnOllamaModel), [true, true, true, false, false]);
});

test('only the offered providers can be chosen', () => {
  const m = (id, provider) => canonicalModelSelection(id, [{ id, provider }]);
  assert.deepEqual(m('qwen3:8b', 'local'), { model: 'qwen3:8b', provider: 'ollama' });
  assert.deepEqual(m('lmstudio:a/b', 'lmstudio'), { model: 'lmstudio:a/b', provider: 'lmstudio' });
  assert.deepEqual(m('claude-opus-5', 'claude'), { model: 'claude-opus-5', provider: 'claude' });
  assert.deepEqual(m('subscription:gemini', 'subscription'), { model: 'subscription:gemini', provider: 'subscription' });
  for (const [id, provider] of [['gpt-4', 'openai'], ['openai-local:x', 'openai-local'], ['x', 'unknown'], ['x', 'constructor'], ['lmstudio:a', 'local'], ['x', 'subscription']]) assert.throws(() => m(id, provider), /invalid_model/, `${provider} ${id}`);
  assert.deepEqual([...R.AGENT_PROVIDERS].sort(), ['claude', 'gemini', 'lmstudio', 'local', 'ollama', 'openai']);
});

test('an unknown provider is online and paid, never local or free', () => {
  for (const p of ['provider:acme', 'acme', 'subscription', 'constructor', '__proto__', '', null, undefined]) {
    assert.equal(providerIsLocal(p, 'x'), false, String(p));
    assert.equal(R.providerNamed(p), undefined, String(p));
    assert.equal(providerHost(p ?? undefined), '');
    assert.equal(isLocalTurnProvider(p), false);
  }
  assert.equal(priceFor('acme').known, false);
  assert.equal(isPaidProvider('acme'), true);
  assert.equal(providerIsLocal('claude'), false);
  assert.equal(providerIsLocal('lmstudio'), true);
  assert.equal(providerIsLocal('local', 'qwen3:8b'), false, 'an alias is not a runner name here');
});

test('prices and hosts: the same names lead to the same place', () => {
  assert.deepEqual(priceFor('anthropic', 'claude-opus-5'), priceFor('claude', 'claude-opus-5'));
  assert.equal(priceFor('anthropic').known, true);
  for (const free of ['ollama', 'local']) assert.equal(isPaidProvider(free), false);
  assert.equal(priceFor('gemini').known, false);
  const hosts = { openai: 'api.openai.com', anthropic: 'api.anthropic.com', claude: 'api.anthropic.com', gemini: 'generativelanguage.googleapis.com', google: 'generativelanguage.googleapis.com', openrouter: 'openrouter.ai', groq: 'api.groq.com', mistral: 'api.mistral.ai', deepseek: 'api.deepseek.com', xai: 'api.x.ai' };
  for (const [name, host] of Object.entries(hosts)) {
    assert.equal(providerHost(name), host);
    assert.equal(providerHost(name.toUpperCase()), host);
    assert.equal(isPaidProviderUrl(`https://${host}/v1`), true);
  }
  assert.equal(R.PAID_API_HOSTS.length, new Set(Object.values(hosts)).size);
  for (const url of ['http://127.0.0.1:11434', 'https://api.openai.com.evil.example', 'not a url']) assert.equal(isPaidProviderUrl(url), false);
});

test('a key is checked where and how each provider expects it', () => {
  const claude = { path: '/v1/models', headers: { 'x-api-key': 'k', 'anthropic-version': '2023-06-01' } };
  const google = { path: '/v1beta/models', headers: { 'x-goog-api-key': 'k' } };
  const bearer = { path: '/v1/models', headers: { Authorization: 'Bearer k' } };
  for (const [name, want] of [['anthropic', claude], ['Claude', claude], ['gemini', google], ['google', google], ['openai', bearer], ['xai', bearer], ['other', bearer], [undefined, bearer]]) assert.deepEqual(R.keyCheckRequest(name, 'k'), want, String(name));
});

test('coding app model ids: the same ids are accepted and refused', () => {
  const s = '0123456789abcdef0123456789abcdef';
  for (const ok of ['subscription:claude', 'subscription:claude/opus', `subscription:codex:${s}`, `subscription:claude:${s}/opus`, 'subscription:gemini', 'subscription:gemini/pro-3']) assert.match(ok, R.CODING_APP_MODEL);
  for (const bad of ['subscription:', 'subscription:other', `subscription:gemini:${s}`, 'subscription:claude:xyz', 'subscription:codex/', 'subscription:codex/A', 'x subscription:codex', 'subscription:codex\n--flag', 'subscription:claude/a/b']) assert.doesNotMatch(bad, R.CODING_APP_MODEL, bad);
});

test('the terminal setup offers the same choices in the same order', () => {
  assert.deepEqual(R.SETUP_CHOICES.map((c) => [c.name, c.label]), [['anthropic', 'Claude (Anthropic)'], ['openai', 'ChatGPT (OpenAI)'], ['google', 'Gemini (Google)'], ['ollama', 'Local LLM (Ollama)']]);
});

const repo = path.resolve(import.meta.dirname, '../../..');
const read = (p) => fs.readFileSync(path.join(repo, p), 'utf8');

test('the list is data only: it imports nothing and calls nothing', () => {
  const src = read('packages/backend/src/llm/provider-registry.ts');
  assert.doesNotMatch(src, /^\s*import\s|\bimport\(|\bfetch\(|process\.env|require\(/m);
});

test('the screens and the MCP tools know the same providers', async () => {
  const ui = await import('../../core-ui/src/provider-list.js');
  assert.deepEqual(ui.codingApps.map((a) => [a.id, a.tool, a.name, a.sessions]), R.CODING_APPS.map((p) => [p.modelPrefix, p.app.kind, p.name, p.app.sessions]));
  const pickable = R.PROVIDERS.filter((p) => p.pickable && !p.app && p.kind !== 'store'); // the Store's companies have their own list (services/store-providers.ts)
  assert.deepEqual(ui.modelProviders.map((p) => [p.id, p.name, p.local, p.prefix]), pickable.map((p) => [p.saved, p.name, p.kind === 'local', p.modelPrefix ?? '']));
  for (const s of ui.keyServices) assert.ok(R.providerApiHost(s.id), `${s.id} has no address for its key`);
  const reply = /export function replyApp[\s\S]*?\n}/.exec(read('packages/mcp-server/src/tools.ts'))[0];
  assert.deepEqual([...reply.matchAll(/\['(subscription:[a-z]+)','([^']+)'\]/g)].map((m) => [m[1], m[2]]), R.CODING_APPS.map((p) => [p.modelPrefix, p.app.taskName]));
  const wizard = /export const PROVIDERS = \[([^\]]+)\]/.exec(read('packages/backend/src/onboarding/web-wizard.ts'))[1].match(/\w+/g);
  for (const name of wizard) assert.ok(R.providerNamed(name), name);
});

test('one new entry is enough: every derived list follows it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'provider-list-'));
  try {
    const file = path.join(dir, 'registry.ts');
    const entry = "{ id: 'acme', name: 'Acme', kind: 'key', runner: 'openai-format', saved: 'acme', modelPrefix: 'acme:', pickable: true, replyKey: true, host: 'api.acme.example' },\n];\n\ntype CodingApp";
    fs.writeFileSync(file, read('packages/backend/src/llm/provider-registry.ts').replace('];\n\ntype CodingApp', () => entry));
    const X = await import(pathToFileURL(file).href);
    assert.equal(X.providerOfModel('acme:one').id, 'acme');
    assert.equal(X.notAnOllamaModel('acme:one'), true);
    assert.ok(X.PICKABLE_PROVIDERS.has('acme') && X.AGENT_PROVIDERS.has('acme') && X.PAID_API_HOSTS.includes('api.acme.example'));
    assert.equal(X.providerApiHost('acme'), 'api.acme.example');
    assert.ok(!X.LOCAL_PROVIDERS.includes('acme'), 'never local');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('no other file keeps its own list of the coding apps', () => {
  const allowed = new Set(['packages/backend/src/llm/provider-registry.ts', 'packages/core-ui/src/provider-list.js', 'packages/core-ui/src/providers.tsx', 'packages/core-ui/src/agents-mock.ts']);
  const found = [];
  const walk = (dir) => { for (const e of fs.readdirSync(path.join(repo, dir), { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|tsx|js|cjs)$/.test(e.name) && !/\.d\.ts$/.test(e.name) && !allowed.has(p)) {
      const code = read(p).split('\n').filter((l) => !/^\s*(\/\/|\/?\*)/.test(l)).join('\n');
      if (new Set(code.match(/['"`]subscription:(claude|codex|gemini)\b/g)).size > 1) found.push(p);
    }
  } };
  walk('packages/backend/src'); walk('packages/core-ui/src');
  // Which of the apps can see pictures is the runner's own rule.
  assert.deepEqual(found, ['packages/backend/src/services/subscription-chat.ts']);
});
