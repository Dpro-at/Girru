// Settings > Models and replies: the Usage view and the details of a coding app.
require('./load.cjs');
const { test } = require('node:test'), assert = require('node:assert/strict');
const React = require('../node_modules/react'), { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { usageByApp, shortTokens } = require('../src/UsageView.tsx');
const { appState, CodingAppDetails } = require('../src/CodingAppDetails.tsx');
const { allowedConversation, conversationResponse } = require('../src/conversation-contract.js');
const row = (model, tokensIn, replies, exactReplies, tokensCached = null) => ({ model, tokensIn, tokensOut: 0, tokensCached, replies, exactReplies });

test('the models of one app are one row; a part that was estimated makes the row an estimate', () => {
  const apps = usageByApp([row('subscription:codex/gpt-6', 500, 2, 2, 90), row('subscription:codex', 100, 1, 0), row('subscription:claude/opus', 900, 1, 1, 10), row('qwen3:8b', 50, 1, 0), row('provider:example/big/model-x', 40, 1, 1)]);
  assert.deepEqual(apps.map(a => [a.id, a.tokensIn, a.exactReplies >= a.replies]), [['subscription:claude', 900, true], ['subscription:codex', 600, false], ['ollama', 50, false], ['provider:example', 40, true]]);
  assert.deepEqual([apps[1].models, apps[1].tokensCached, apps[2].tokensCached], [['gpt-6'], 90, null]);
  assert.deepEqual(apps[3].models, ['model-x']);
});
test('token numbers stay short', () => assert.deepEqual([0, 999, 1000, 99_949, 99_950, 412_300, 999_950, 3_100_000].map(shortTokens), ['0', '999', '1.0k', '99.9k', '100k', '412k', '1.0M', '3.1M']));
test('the usage route takes only the offered periods and passes only reviewed fields', () => {
  for (const d of [1, 7, 30, 90]) assert.equal(allowedConversation('GET', '/api/chat/usage/' + d), true);
  for (const bad of ['/api/chat/usage/2', '/api/chat/usage/7/x', '/api/chat/usage/', '/api/chat/usage/07', '/api/chat/usage/7?user=x']) assert.equal(allowedConversation('GET', bad), false, bad);
  assert.equal(allowedConversation('POST', '/api/chat/usage/7'), false);
  const out = conversationResponse('/api/chat/usage/7', 200, { days: 7, models: [{ ...row('subscription:codex', 5, 1, 1), secret: 'x' }], projects: [{ id: null, name: null, folder: '/private', ...row('', 5, 1, 1) }], user: 'x' });
  assert.ok(!/secret|private|"user"/.test(JSON.stringify(out))); assert.equal(out.models[0].tokensIn, 5); assert.equal(out.projects[0].id, null);
});
test('Connected only after a real answer; a saved sign-in alone is "Signed in"', () => {
  const on = { installed: true, signedIn: true }, word = (t, h) => appState(t, h).word;
  assert.deepEqual([word(on), word(on, 'ok'), word(on, 'no_answer'), word(on, 'plan_blocked'), word(on, 'not_signed_in'), word({ installed: true, signedIn: false }), word(undefined)],
    ['Signed in', 'Connected', 'No answer', 'Plan does not allow it', 'Sign in needed', 'Sign in needed', 'Not installed']);
  const html = renderToStaticMarkup(React.createElement(CodingAppDetails, { id: 'subscription:codex', name: 'Codex', tool: { id: 'codex', ...on }, usedBy: ['Layla'], more: [], onTest() {}, onClose() {} }));
  assert.match(html, /Layla/); assert.match(html, /does not tell Girru its limits/); assert.doesNotMatch(html, /\d+%/);
});
test('the smallest models together stay one row of their own, never mixed into an app', () => {
  const apps = usageByApp([row('subscription:codex', 500, 1, 1), { ...row('', 90, 3, 2), others: 3 }]);
  assert.deepEqual(apps.map(a => [a.id, a.others]), [['subscription:codex', undefined], ['', 3]]);
  const out = conversationResponse('/api/chat/usage/7', 200, { days: 7, models: [{ ...row('', 9, 3, 3), others: 3 }], projects: [] }); assert.equal(out.models[0].others, 3);
});
test('an answer for another client or period is never drawn', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/UsageView.tsx'), 'utf8');
  assert.match(src, /read\?\.client === client && read\.days === days/);
});
test('the details say what a test proved and that permissions are a general rule; another sign-in starts anew', () => {
  const html = renderToStaticMarkup(React.createElement(CodingAppDetails, { id: 'subscription:codex', name: 'Codex', tool: { id: 'codex', installed: true, signedIn: true }, health: { state: 'ok', at: Date.now() }, usedBy: [], more: [], onTest() {}, onClose() {} }));
  assert.match(html, /default model answered a test at/); assert.match(html, /Other models and limits were not tested/); assert.match(html, /general rule/);
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/ReplySettingsPage.tsx'), 'utf8');
  assert.match(src, /<ReplySettings key=\{`\$\{clients\.get\(client\)\}:\$\{epoch\}`\}/); assert.match(src, /mine===round\.current/);
});
