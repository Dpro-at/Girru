// PHONE-JOIN-01 (boards PJ1–PJ3): a new computer can be allowed from the phone; the computers only say who answered.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { ComputerJoinRequests } = require('../src/ComputerJoin.tsx');

const client = {};
const at = new Date(2026, 11, 5, 9, 41).getTime();
const render = pairing => renderToStaticMarkup(React.createElement(ComputerJoinRequests, { client, status: { pairing } }));

test('after Allow on the phone, the card becomes one quiet line with the phone’s name and Remove', () => {
  const html = render({ self: null, requests: [], addedWithCode: [], fromPhone: [{ deviceId: 'd1', label: 'MacBook Air', allowed: true, phone: 'Mohamed’s iPhone', at }] });
  assert.match(html, /“MacBook Air” was allowed from <b>Mohamed’s iPhone<\/b>/);
  assert.match(html, />Remove</);
  assert.doesNotMatch(html, /Yes, it’s me/, 'nothing left to press');
});

test('after Not me on the phone, the line says it was removed, with no button', () => {
  const html = render({ self: null, requests: [], addedWithCode: [], fromPhone: [{ deviceId: 'd1', label: 'MacBook Air', allowed: false, phone: 'Pixel 9', at }] });
  assert.match(html, /“MacBook Air” was removed from <b>Pixel 9<\/b> \(Not me\)/);
  assert.match(html, /is-removed/);
  assert.doesNotMatch(html, /<button/);
});

test('nothing waiting and nothing answered: no section', () => {
  assert.equal(render({ self: null, requests: [], addedWithCode: [], fromPhone: [] }), '');
});
