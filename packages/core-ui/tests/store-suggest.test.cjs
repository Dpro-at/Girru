// STORE-SUGGEST-01: the Store apps and skills an agent showed become a card with Get (or Open) in the chat.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { turnStoreCards } = require('../src/turns.ts');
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

test('the owner gets Get for a new item and Open for an added one; others see the card without buttons', () => {
  const items = turnStoreCards(parts);
  const owner = renderToStaticMarkup(React.createElement(MomentsContext.Provider, { value: { onOpenStoreItem: () => {} } }, React.createElement(StoreCards, { items })));
  assert.match(owner, /From the Girru Store/);
  assert.match(owner, />Open</);
  assert.match(owner, />Get…</);
  const member = renderToStaticMarkup(React.createElement(StoreCards, { items }));
  assert.doesNotMatch(member, /<button/);
});
