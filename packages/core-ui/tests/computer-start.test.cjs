// DEVICES-PROJECT-01 (boards CP1–CP2): the road a new computer takes, and what “Same as” brings.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/ComputerStart.tsx');
const devices = [{ id: 'self', label: 'Office PC', status: 'approved' }, { id: 'mac', label: 'This Mac', status: 'approved' }];
test('the road comes from the account after a restart, never from browser storage', () => {
  assert.equal(S.setupRoad(undefined), null);
  assert.equal(S.setupRoad({ connected: false }), null);
  assert.equal(S.setupRoad({ connected: true, view: { deviceId: 'self', deviceStatus: 'pending', devices } }, true, true), 'signin');
  assert.equal(S.setupRoad({ connected: true, workspaces: [], view: { deviceId: 'self', deviceStatus: 'approved', devices } }, true, true), 'signin');
  assert.equal(S.SETUP_SAME_AS, false, 'the Same as / Start fresh page is off for now (owner, 2026-12-01)');
  assert.equal(S.setupRoad({ connected: true, view: { deviceId: 'self', deviceStatus: 'pending', devices } }, undefined, true), 'signin', 'an owner with another computer brings the data, never sets up from zero (owner, 2026-12-04)');
  assert.equal(S.setupRoad({ connected: true, workspaces: [], view: { deviceId: 'self', deviceStatus: 'approved', devices } }, undefined, true), 'signin');
  assert.equal(S.setupRoad({ connected: true, view: { deviceId: 'self', deviceStatus: 'pending', devices: [devices[0]] } }, undefined, true), null, 'no other computer: the usual first run');
  assert.equal(S.setupRoad({ connected: true, workspaces: [], view: { deviceId: 'self', deviceStatus: 'approved', devices: [devices[0]] } }, undefined, true), null, 'first computer of an account: the usual first run');
  assert.equal(S.setupRoad({ connected: true, workspaces: [{ id: 'w', label: 'W', mode: 'continuity', state: 'waiting_source_review' }], view: { deviceId: 'self', deviceStatus: 'approved', devices } }, undefined, true), 'same');
  assert.equal(S.setupRoad({ connected: true, workspaces: [{ id: 'w', label: 'W', mode: 'independent', state: 'ready' }], view: { deviceId: 'self', deviceStatus: 'approved', devices } }, undefined, true), null);
  assert.equal(S.ACCOUNT_MOVE, false, 'moving the account to another computer is off (owner, 2026-12-18)');
  assert.equal(S.setupRoad({ connected: true, view: { deviceId: 'self', deviceStatus: 'pending', devices } }), null, 'with the move off, every computer sets up on its own');
  assert.equal(S.setupRoad({ connected: true, workspaces: [{ id: 'w', label: 'W', mode: 'continuity', state: 'waiting_source_review' }], view: { deviceId: 'self', deviceStatus: 'approved', devices } }), null);
  S.writeSetupEntry('signin'); assert.equal(S.readSetupEntry(), 'signin'); S.writeSetupEntry(null); assert.equal(S.readSetupEntry(), null);
});
test('what “Same as” brings is counted in plain words', () => {
  const words = S.whatComes([{ category: 'agent', logicalId: 'a' }, { category: 'agent', logicalId: 'b' }, { category: 'rule', logicalId: 'r' }]).map(i => i.words);
  assert.deepEqual(words, ['2 agents', '1 rule']);
});
test('the client lets the new computer settings through, and nothing else (live check found this)', async () => {
  const C = await import('../src/computer-contract.js');
  assert.equal(C.allowedComputer('GET', '/api/computers/task-rules'), true);
  assert.equal(C.allowedComputer('POST', '/api/computers/task-rules', { rule: 'ask' }), true);
  assert.equal(C.allowedComputer('POST', '/api/computers/task-rules', { evil: 1 }), false);
  assert.equal(C.allowedComputer('GET', '/api/computers/look'), true);
  assert.equal(C.allowedComputer('POST', '/api/computers/look', { deviceId: 'a', icon: 'imac' }), true);
  assert.equal(C.allowedComputer('POST', '/api/computers/look', { deviceId: 'a/b', icon: 'imac' }), false);
});
test('the app’s local server passes Computers and Dpro account requests to the backend (live check found they were refused)', () => {
  const { allowed, project } = require('../scripts/application-server.cjs');
  assert.equal(allowed('GET', '/api/computers', undefined), true);
  assert.equal(allowed('GET', '/api/computers/account', undefined), true);
  assert.equal(allowed('POST', '/api/computers/account/requests/approve', { deviceId: 'd', number: 47, publicKey: 'k', confirmed: true }), true);
  assert.equal(allowed('POST', '/api/computers/account/requests/approve', { deviceId: 'd', comparisonCode: 'abcdefabcdef', publicKey: 'k', confirmed: true }), false);
  assert.equal(allowed('POST', '/api/computers/task-rules', { rule: 'ask' }), true);
  assert.equal(allowed('POST', '/api/computers/task-rules', { rule: 'ask', extra: 1 }), false);
  assert.equal(allowed('POST', '/api/computers/account/requests/approve', { deviceId: 'd', privateKey: 'x' }), false);
  assert.equal(typeof project, 'function');
});
