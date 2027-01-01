// TEAM-FILES-01: the Paths section, Files in use and the approval words — contract, wiring and what each state shows.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { allowedRequest } = require('../src/session.ts');
const { allowedAgentPaths, agentPathsResponse } = require('../src/agent-paths-contract.js');
const { hireRoute, hireResponse } = require('../src/hire-contract.js');
const { pathName, placeOf } = require('../src/AgentPaths.tsx');
const { folderGrantWords } = require('../src/ChatMoments.tsx');
const ID = '3f0c2b6e-1d2a-4f4e-9b1a-6c7d8e9f0a1b';
const row = (x) => ({ id: ID, agentId: 'arden', path: '/Users/me/Invoices', access: 'read', lasting: true, task: '', byMain: false, ...x });

test('only the owner page\'s own calls pass the boundary', () => {
  for (const [m, p, b] of [['GET', '/api/agents/arden/paths'], ['POST', '/api/agents/arden/paths', { path: '/Users/me/x', access: 'edit' }], ['PUT', `/api/agents/arden/paths/${ID}`, { access: 'read' }], ['DELETE', `/api/agents/arden/paths/${ID}`],
    ['GET', '/api/agent-paths'], ['DELETE', '/api/agent-paths'], ['GET', '/api/file-reservations'], ['DELETE', `/api/file-reservations/${ID}`]]) {
    assert.ok(allowedAgentPaths(m, p, b), `${m} ${p}`); assert.ok(allowedRequest(m, p, b), `session ${m} ${p}`); assert.ok(hireRoute(p, 200), p);
  }
  for (const [m, p, b] of [['POST', '/api/agents/arden/paths', { path: '', access: 'edit' }], ['POST', '/api/agents/arden/paths', { path: '/x', access: 'all' }], ['POST', '/api/agents/arden/paths', { path: '/x', access: 'read', task: 'y' }],
    ['PUT', '/api/agents/arden/paths', { access: 'read' }], ['DELETE', '/api/agents/arden/paths'], ['DELETE', '/api/file-reservations'], ['POST', '/api/agent-paths', {}], ['DELETE', `/api/agents/arden/paths/${ID}/x`], ['GET', '/api/agents/a%2Fb/paths']]) assert.equal(allowedRequest(m, p, b), false, `${m} ${p}`);
});

test('answers keep only their own fields; a broken answer is refused', () => {
  const view = hireResponse('/api/agents/arden/paths', 200, { main: false, own: [{ name: 'App', path: '/Users/me/app', secret: 1 }], paths: [row({ sessionId: 'hidden' })] });
  assert.deepEqual(view, { main: false, own: [{ name: 'App', path: '/Users/me/app' }], paths: [row()] });
  assert.deepEqual(hireResponse('/api/agents/arden/paths', 400, { code: 'closed_folder', error: 'x' }), { code: 'closed_folder' });
  assert.equal(hireResponse('/api/agents/arden/paths', 500, { stack: 'x' }), null);
  assert.throws(() => agentPathsResponse('/api/agents/arden/paths', 200, { paths: [row({ access: 'all' })], own: [] }));
  assert.equal(agentPathsResponse('/api/agent-paths', 200, { paths: [row({ agentName: 'Arden' })] }).paths[0].agentName, 'Arden');
  assert.throws(() => agentPathsResponse('/api/file-reservations', 200, { files: [{ id: 1 }] }));
});

test('a folder is shown by name and place, with the home folder as ~', () => {
  assert.equal(pathName('/Users/me/Documents/Invoices'), 'Invoices'); assert.equal(placeOf('/Users/me/Documents/Invoices'), '~/Documents');
  assert.equal(placeOf('/Users/me/Invoices'), '~'); assert.equal(placeOf('/Volumes/Data/x'), '/Volumes/Data');
  assert.equal(pathName('C:\\Users\\me\\Docs\\Plans'), 'Plans'); assert.equal(placeOf('C:\\Users\\me\\Docs\\Plans'), '~\\Docs');
});

test('the approval card says how many agents, and when it ends', () => {
  const changes = [{ agent: 'Arden', field: 'folder_edit', from: '', to: '/x' }, { agent: 'Nora', field: 'folder_read', from: '', to: '/x' }];
  const w = folderGrantWords('Mind', changes, { task: 'Check invoices' });
  assert.equal(w.question, 'Give 2 agents a folder outside the project?'); assert.match(w.recap, /It ends with the task “Check invoices”\./);
  assert.match(folderGrantWords('Mind', changes.slice(0, 1), {}).question, /^Give 1 agent a folder/); assert.match(folderGrantWords('Mind', changes, {}).recap, /ends with this work/);
});
