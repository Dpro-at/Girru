'use strict';
require('./load.cjs');
const test = require('node:test'), assert = require('node:assert/strict');
const S = require('../src/computers-state.ts'), {accountPlace, flowEndedWords} = require('../src/ComputerJoin.tsx');
const {computerResponse} = require('../src/computer-contract.js'), {googleAuthResponse} = require('../src/google-auth-contract.js');
const no = {silent: false, down: false};

test('the account not answering and the way to the other computers being down are two different things, and one missed answer is neither', () => {
  const ready = {connected: true, active: true, accountReached: true, linkUp: true};
  assert.deepEqual(S.computersPicture('ready', ready, no), {offline: false, onlySelf: false, bare: false, paused: false});
  const down = {...ready, linkUp: false};
  assert.equal(S.computersPicture('ready', down, no).paused, false);
  assert.deepEqual(S.computersPicture('ready', down, {silent: false, down: true}), {offline: false, onlySelf: false, bare: false, paused: true});
  const silent = {...ready, accountReached: false, linkUp: false};
  assert.equal(S.computersPicture('ready', silent, no).offline, false);
  // The account comes first: both down is said once, as “can't reach your account”.
  assert.deepEqual(S.computersPicture('ready', silent, {silent: true, down: true}), {offline: true, onlySelf: false, bare: false, paused: false});
  assert.deepEqual(S.computersPicture('ready', {...silent, listEnded: true}, no), {offline: true, onlySelf: true, bare: true, paused: false});
  // The account answered something, but the list is still the ended one: nothing of it is shown or used.
  const ended = S.computersPicture('ready', {...ready, listEnded: true}, no);
  assert.deepEqual(ended, {offline: true, onlySelf: true, bare: true, paused: false});
  assert.equal(S.sendBlock(ended, null), 'offline');
  for (const place of ['removed', 'signed-out']) assert.deepEqual(S.computersPicture(place, {}, no), {offline: false, onlySelf: true, bare: true, paused: false});
});
test('only the account’s own word makes a computer “removed”', () => {
  assert.equal(accountPlace({enabled: true, connected: false, standing: {state: 'removed', at: 1}}, true), 'removed');
  for (const state of ['ask', 'refused', 'ended']) assert.equal(accountPlace({enabled: true, connected: false, standing: {state, at: null}}, true), 'signed-out');
  assert.notEqual(accountPlace({enabled: true, connected: false, standing: null}, true), 'removed');
});
test('another version counts only with a date, and it is clear which computer needs the update', () => {
  for (const appVersionAt of [undefined, null]) assert.equal(S.versionGap('1.8.0', {appVersion: '1.9.0', appVersionAt}), null, 'an undated version never asks for an update');
  assert.equal(S.versionGap('1.8.0', {appVersion: '1.8.0', appVersionAt: 5}), null);
  assert.deepEqual(S.versionGap('1.8.0', {appVersion: '1.10.0', appVersionAt: 5}), {theirs: '1.10.0', mine: '1.8.0', at: 5, theirsNewer: true});
  const gap = S.versionGap('1.8.0', {appVersion: '1.7.0', appVersionAt: 5});
  assert.equal(gap.theirsNewer, false);
  assert.equal(S.sendBlock({offline: false, paused: false}, gap), 'version');
  assert.equal(S.sendBlock({offline: true, paused: false}, gap), 'offline');
  assert.equal(S.sendBlock({offline: false, paused: false}, null), null);
});
test('times: when it was last seen, and the minutes a request really has left', () => {
  assert.equal(S.seenAt({presence: 'online'}, 10, 50), 50);
  assert.equal(S.seenAt({presence: 'offline'}, 10, 50), 10);
  assert.equal(S.minutesLeft(600_000, 1), 10);
  assert.equal(S.minutesLeft(new Date(61_000).toISOString(), 0), 2);
  assert.equal(S.minutesLeft(5, 10), null);
  assert.equal(S.minutesLeft(null, 10), null);
});
test('the reason passes the bridge, and only known reasons do', () => {
  for (const code of ['computer_link_down', 'computer_other_version']) assert.equal(computerResponse('/api/computers/tasks', 409, {code}).code, code);
  assert.equal(googleAuthResponse('/api/auth/google/status', 200, {state: 'failed', reason: 'cancelled'}).reason, 'cancelled');
  assert.equal(googleAuthResponse('/api/auth/google/status', 200, {state: 'failed', reason: 'C:\\secret'}).reason, undefined);
  assert.equal(googleAuthResponse('/api/auth/google/status', 200, {state: 'ready', reason: 'cancelled'}).reason, undefined);
  assert.equal(new Set(['locked', 'unreachable', 'cancelled', 'refused', 'removed', undefined].map(flowEndedWords)).size, 6);
});
