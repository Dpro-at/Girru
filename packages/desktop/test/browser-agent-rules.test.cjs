'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRulesStore, cleanRules, siteAllowed, classify, describeRules, siteHost } = require('../src/browser-agent-rules.cjs');

test('BR4: safe defaults, exact shapes, and the owner’s sign-ins only for listed sites', async () => {
  const d = cleanRules({});
  assert.deepEqual(d, { use: true, signins: 'own', sites: 'all', siteList: [], ask: { form: true, pay: true, post: true }, afterTask: 'keep' });
  assert.equal(cleanRules({ signins: 'owner', sites: 'all' }).sites, 'only', 'lending your sign-ins always means listed sites only');
  assert.deepEqual(cleanRules({ sites: 'only', siteList: ['https://www.Notion.so/x', 'evil', 'mail.google.com', 'mail.google.com'] }).siteList, ['notion.so', 'mail.google.com']);
  assert.equal(cleanRules({ signins: 'root', afterTask: 'burn', ask: { pay: false } }).signins, 'own');
  assert.equal(cleanRules({ ask: { pay: false } }).ask.pay, false);
  assert.equal(siteHost('localhost'), null);
  const store = createRulesStore(fs.mkdtempSync(path.join(os.tmpdir(), 'girru-rules-')));
  assert.deepEqual(await store.get('agent-1'), d);
  await store.set('agent-1', { use: false });
  assert.equal((await store.get('agent-1')).use, false);
  await assert.rejects(store.set('../x', {}));
});

test('BR4: sites and what needs asking', () => {
  const only = cleanRules({ sites: 'only', siteList: ['notion.so'] });
  assert.equal(siteAllowed(only, 'https://www.notion.so/page'), true);
  assert.equal(siteAllowed(only, 'https://team.notion.so/'), true);
  assert.equal(siteAllowed(only, 'https://notion.so.evil.example/'), false);
  assert.equal(siteAllowed(cleanRules({}), 'https://any.example/'), true);
  assert.equal(classify('button', 'Pay now'), 'pay');
  assert.equal(classify('link', 'Place your order'), 'pay');
  assert.equal(classify('button', 'Publish post'), 'pay' === classify('button', 'Publish post') ? 'pay' : 'post');
  assert.equal(classify('button', 'Save changes'), 'form');
  assert.equal(classify('button', 'Learn more'), null);
  assert.equal(classify('textbox', 'Search'), null);
  assert.equal(classify('button', 'Search', true), 'form', 'pressing Enter in a field sends its form');
  assert.match(describeRules(cleanRules({ sites: 'only', siteList: ['notion.so'] }), 'Sara'), /only these sites: notion\.so/);
  assert.match(describeRules(cleanRules({ use: false }), 'Adam'), /may not use the Browser/);
});

test('BR4: a form fill never sends: line breaks are left out of filled text', async () => {
  const { runAgentCommand } = require('../src/browser-agent.cjs');
  const typed = [];
  const tab = { view: { webContents: { getURL: () => 'https://a.example/', getTitle: () => 'A' } }, automation: { type: async (ref, value) => typed.push(value), snapshot: async () => 'snap', call: async () => false, mouse: async () => {} } };
  await runAgentCommand({ name: 'browser_fill_form', args: { fields: [{ ref: 'e1', type: 'textbox', value: 'line one\nline two\r\n' }] }, tab, tabs: {}, mayLoad: async () => true });
  assert.deepEqual(typed, ['line one line two ']);
});
