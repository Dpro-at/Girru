// STORE-SUGGEST-01 + CHAT-STORE-01: the Store items an agent showed become a card that installs in the chat.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { turnStoreCards, turnStoreQuery } = require('../src/turns.ts');
const { StoreCards, MomentsContext } = require('../src/ChatMoments.tsx');

const output = 'The owner now sees these cards in the chat:\n- [store:browser] Browser · app · installed — Open and check web pages\n- [store:pdf] PDF · skill · available — Read and fill PDF files\nStop here.';
const parts = [{ kind: 'tools', step: 1, calls: [{ id: 'c1', name: 'store_suggest', input: '{"need":"browser"}', output, running: false }] }];

test('a store_suggest result reads as cards; a refused or other call shows none', () => {
  const cards = turnStoreCards(parts);
  assert.deepEqual(cards.map(c => [c.id, c.kind, c.state]), [['store:browser', 'app', 'installed'], ['store:pdf', 'skill', 'available']]);
  assert.equal(cards[0].summary, 'Open and check web pages');
  assert.deepEqual(turnStoreCards([{ kind: 'tools', step: 1, calls: [{ ...parts[0].calls[0], isError: true }] }]), []);
  assert.deepEqual(turnStoreCards([{ kind: 'tools', step: 1, calls: [{ ...parts[0].calls[0], name: 'web_fetch' }] }]), []);
});

// CHAT-STORE-01: the card installs in the chat. The owner gets Install for a new item and Installed + Open for an
// added one; someone else sees "Only the owner can install"; no client = no card. Kinds mcp and specialty parse too.
const client = { request: async () => ({ status: 503, body: null }) };
test('the owner gets Install for a new item and Installed + Open for an added one; others cannot install', () => {
  const items = turnStoreCards(parts);
  const render = value => renderToStaticMarkup(React.createElement(MomentsContext.Provider, { value }, React.createElement(StoreCards, { items })));
  const owner = render({ onOpenStoreItem: () => {}, storeClient: client });
  assert.match(owner, /Girru Store/);
  assert.match(owner, />Installed</);
  assert.match(owner, />Open</);
  assert.match(owner, />Install</);
  assert.doesNotMatch(owner, /Get…/);
  const member = render({ storeClient: client });
  assert.match(member, /Only the owner can install/);
  assert.doesNotMatch(member, />Install</);
  assert.equal(render({ onOpenStoreItem: () => {} }), '', 'no client: no card');
});

test('MCP servers and specialties read as cards too', () => {
  const out = '- [store:stripe] Stripe · mcp · available — Payments\n- [store:accountant] Accountant · specialty · available — Books';
  const cards = turnStoreCards([{ kind: 'tools', step: 1, calls: [{ id: 'c2', name: 'store_suggest', input: '{}', output: out, running: false }] }]);
  assert.deepEqual(cards.map(c => c.kind), ['mcp', 'specialty']);
});

test('two searches in one reply: the card shows the newest one that found something', () => {
  const call = (id, output) => ({ id, name: 'store_suggest', input: '{}', output, running: false });
  const cards = turnStoreCards([{ kind: 'tools', step: 1, calls: [
    call('a', '- [store:code] Code · app · available — Editor'),
    call('b', '- [store:security] Security · app · available — Watch your sites'),
    call('c', 'Nothing in the Girru Store matches "fax".'),
  ] }]);
  assert.deepEqual(cards.map(c => c.id), ['store:security']);
});

test('Show all in the Store: the owner gets it with the words of the search that found the items', () => {
  const call = (id, input, output) => ({ id, name: 'store_suggest', input, output, running: false });
  const p = [{ kind: 'tools', step: 1, calls: [call('a', '{"need":"watch my sites","query":"security"}', '- [store:security] Security · app · available — Watch'), call('b', '{"need":"fax"}', 'Nothing in the Girru Store matches.')] }];
  assert.equal(turnStoreQuery(p), 'security');
  const items = turnStoreCards(p); let asked = '';
  const render = value => renderToStaticMarkup(React.createElement(MomentsContext.Provider, { value }, React.createElement(StoreCards, { items, query: turnStoreQuery(p) })));
  assert.match(render({ onOpenStoreItem: () => {}, storeClient: client, onSearchStore: q => { asked = q; } }), /Show all in the Store/);
  assert.doesNotMatch(render({ storeClient: client, onSearchStore: () => {} }), /Show all in the Store/);
  assert.equal(asked, '');
});
