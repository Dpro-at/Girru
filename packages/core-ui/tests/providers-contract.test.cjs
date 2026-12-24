const test = require('node:test');
const assert = require('node:assert/strict');
require('./load.cjs');
const { allowedProviders, providersResponse, providersRoute, PROVIDER_CODES } = require('../src/providers-contract.js');
const { companyParts, companyModel } = require('../src/company-marks.tsx');
const { companyGroups, firstModels } = require('../src/CompanyChat.tsx');
const { agentCardResponse } = require('../src/agent-card-contract.js');

const company = (over = {}) => ({ id: 'sample-router', name: 'Sample Router', state: 'ready', problem: null, changes: [], before: null, logos: { v: 'abc123', dark: false },
  info: { summary: 'One key', maker: 'Sample Company', version: '1.0.0', website: 'https://router-sample.net', supportUrl: 'javascript:alert(1)', statusUrl: null, keyPageUrl: 'https://router-sample.net/keys',
    privacy: { regions: ['EU'], retentionDays: 30, trainsOnUserData: 'no', forwardsToOthers: true, policyUrl: 'https://router-sample.net/p', termsUrl: 'https://router-sample.net/t' }, pricing: { model: 'usage', url: 'https://router-sample.net/prices' } },
  models: [{ id: 'example/small', name: 'Small' }], modelCount: 9, favourites: [], key: 'must never pass', ...over });

test('a company reads the same after the bridge and the screen both project it', () => {
  const body = { providers: [company(), company({ id: 'other', state: 'changed', changes: ['retention'], before: { regions: ['EU'], retentionDays: 0, trains: 'no', forwards: false, pricing: 'usage' } })], asOf: '2026-12-24', fresh: true, vault: { exists: true, unlocked: false } };
  const once = providersResponse('/api/providers', 200, body), twice = providersResponse('/api/providers', 200, once);
  assert.deepEqual(twice, once);
  const c = twice.providers[0];
  assert.equal(c.info.privacy.trains, 'no'); assert.equal(c.info.privacy.forwards, true); assert.equal(c.logo, 'abc123');
  assert.equal(c.info.supportUrl, '', 'only https pages become links'); assert.equal(JSON.stringify(twice).includes('must never pass'), false);
  assert.equal(twice.providers[1].before.forwards, false);
  for (const [path, value] of [['/api/providers/sample-router', { provider: company() }], ['/api/providers/sample-router/logo/small', { type: 'image/png', data: 'aGVsbG8=' }]]) {
    const a = providersResponse(path, 200, value); assert.deepEqual(providersResponse(path, 200, a), a);
  }
});

test('what a company did not say is shown as the careful answer', () => {
  const c = providersResponse('/api/providers', 200, { providers: [company({ info: { summary: '', maker: 'X', version: '1.0.0', privacy: {}, pricing: {} } })] }).providers[0];
  assert.equal(c.info.privacy.trains, 'yes'); assert.equal(c.info.privacy.forwards, true); assert.equal(c.info.pricing.model, 'paid');
});

test('only the exact owner actions pass; an error carries its code and nothing else', () => {
  const put = body => allowedProviders('PUT', '/api/providers/sample-router', body);
  assert.equal(put({ action: 'turn_on', version: '1.0.0', key: 'k' }), true);
  for (const bad of [{ action: 'turn_on', key: 'k' }, { action: 'agree' }, { action: 'off', key: 'k' }, { action: 'other' }, { action: 'change_key', key: '' }]) assert.equal(put(bad), false, JSON.stringify(bad));
  assert.equal(allowedProviders('POST', '/api/providers/sample-router', {}), false);
  assert.equal(providersRoute('/api/vault'), false); assert.equal(allowedProviders('GET', '/api/providers/../vault'), false);
  assert.deepEqual(providersResponse('/api/providers/sample-router', 400, { code: 'provider_key_refused', error: 'key sk-123 refused' }), { code: 'provider_key_refused' });
  assert.ok(PROVIDER_CODES.includes('provider_vault_locked'));
});

test('signing in: only the exact steps pass, and only a short code comes back', () => {
  const path = '/api/providers/sample-router/sign-in', put = body => allowedProviders('PUT', '/api/providers/sample-router', body);
  assert.equal(put({ action: 'sign_in', version: '1.0.0' }), true); assert.equal(put({ action: 'sign_in_page' }), true); assert.equal(put({ action: 'sign_in_finish' }), true);
  assert.equal(put({ action: 'sign_in' }), false); assert.equal(put({ action: 'sign_in_finish', token: 'x' }), false);
  assert.equal(allowedProviders('GET', path), true); assert.equal(allowedProviders('DELETE', path), true); assert.equal(allowedProviders('PUT', path, {}), false);
  const once = providersResponse(path, 200, { signIn: { state: 'waiting', code: 'WDJB-MJHT', tokens: 'must never pass', page: 'https://x.net' } });
  assert.deepEqual(once, { signIn: { state: 'waiting', code: 'WDJB-MJHT' } }); assert.deepEqual(providersResponse(path, 200, once), once);
  assert.equal(providersResponse(path, 200, { signIn: { state: 'waiting', code: '<b>x</b>' } }).signIn.code, null);
  const c = over => providersResponse('/api/providers', 200, { providers: [company(over)] }).providers[0];
  assert.deepEqual([c({}).way, c({}).info.signIn], [null, null]);
  const s = c({ way: 'signin', problem: 'provider_signin_ended', info: { ...company().info, keyPageUrl: null, signIn: 'browser' } });
  assert.deepEqual([s.way, s.problem, s.info.signIn, s.info.keyPageUrl], ['signin', 'provider_signin_ended', 'browser', '']);
});

test('Settings says how the owner is connected and when a sign-in ended', () => {
  const { companyNeeds } = require('../src/CompanyPlaces.tsx');
  const needs = over => { const c = providersResponse('/api/providers', 200, { providers: [company(over)] }).providers[0], n = companyNeeds(c); return [n.tone, n.line, n.fix]; };
  assert.deepEqual(needs({ way: 'key' }), ['ready', 'Your key', undefined]);
  assert.deepEqual(needs({ way: 'signin' }), ['ready', 'Signed in', undefined]);
  for (const over of [{ problem: 'provider_signin_ended' }, { state: 'needs_key' }]) assert.deepEqual(needs({ way: 'signin', ...over }), ['warn', 'The sign-in ended', 'key']);
});

test('the model menu groups by company, favourites first, and keeps the picked one in sight', () => {
  const m = (company, id, over = {}) => ({ id: `provider:${company}/example/${id}`, provider: 'provider', label: id, size: '', company, companyName: company.toUpperCase(), companyState: 'ready', ...over });
  const raw = [m('north', 'a'), m('north', 'b'), m('north', 'c'), m('north', 'd', { favourite: true }), m('fjord', 'z', { companyState: 'needs_key' })];
  const once = agentCardResponse('/api/models', 200, { models: raw.map(({ label, ...x }) => ({ ...x, name: label })) }).models, twice = agentCardResponse('/api/models', 200, { models: once }).models;
  assert.deepEqual(twice, once, 'the model list is projected twice too');
  const groups = companyGroups(raw);
  assert.deepEqual(groups.map(g => [g.id, g.usable, g.models.length]), [['north', true, 4], ['fjord', false, 1]]);
  assert.deepEqual(firstModels(groups[0].models, '').map(x => x.label), ['d', 'a', 'b']);
  assert.deepEqual(firstModels(groups[0].models, raw[2].id).map(x => x.label), ['c', 'd', 'a']);
  assert.deepEqual(companyParts('provider:north/example/a'), { company: 'north', model: 'example/a' });
  assert.equal(companyParts('subscription:codex/gpt'), null);
  assert.deepEqual(companyModel('provider:north/example/a', raw), { company: 'north', name: 'NORTH', label: 'a' });
});

test('a company that asks to wait reaches the chat live, and a saved reply keeps its company model through both readings', () => {
  const { RunEventParser, conversationResponse } = require('../src/conversation-contract.js');
  const feed = o => new RunEventParser().consume(`data: ${JSON.stringify(o)}\n\n`);
  const [live] = feed({ type: 'preview', content: '', waitSec: 18 });
  assert.equal(live.waitSec, 18);
  assert.equal(feed(live)[0].waitSec, 18, 'the bridge and the screen both read it');
  assert.equal(feed({ type: 'preview', content: '', waitSec: 'soon' })[0].waitSec, undefined);
  const wire = { id: 'm1', role: 'assistant', content: 'Hello', status: 'complete', runId: null, durationMs: 1, createdAt: '2026-01-01 00:00:00', model: 'provider:sample-router/example/large' };
  const id = '11111111-1111-4111-8111-111111111111', path = `/api/chat/conversations/${id}/messages`, body = m => ({ conversation: { id, title: 'A', pinned: false, preview: '', createdAt: '', updatedAt: '' }, messages: [m], activeRunId: null });
  const once = conversationResponse(path, 200, body(wire)).messages[0];
  assert.equal(once.model, wire.model);
  assert.equal(conversationResponse(path, 200, body(once)).messages[0].model, wire.model);
  assert.equal(conversationResponse(path, 200, body({ ...wire, model: 'some-local-model' })).messages[0].model, undefined);
});
