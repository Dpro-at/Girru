// CH8 Results colours: the pull request line passes the contract and shows in the git colours.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { allowedConversation, conversationPath, conversationResponse: res, chatPanePath } = require('../src/conversation-contract.js');
const { PanesController } = require('../src/panes.ts');
const PID = '9a8b7c6d-1d2a-4f4e-9b1a-6c7d8e9f0a1b';
const P = `/api/chat/projects/${PID}/pr`;

test('the pull request path is a plain read, for a project id only', () => {
  assert.equal(allowedConversation('GET', P, undefined), true);
  for (const [m, p, b] of [['POST', P, {}], ['PUT', P, {}], ['GET', P, {}], ['GET', '/api/chat/projects/../pr', undefined], ['GET', `${P}?fresh=1`, undefined]]) assert.equal(allowedConversation(m, p, b), false, `${m} ${p}`);
});

test('only a GitHub pull request link and the four states pass; checks are one of three or none', () => {
  const ok = { number: 38, title: 'Fixes', state: 'open', url: 'https://github.com/acme/widgets/pull/38', checks: 'failing' };
  assert.deepEqual(res(P, 200, { pr: ok }), { pr: ok });
  assert.deepEqual(res(P, 200, { pr: { ...ok, checks: 'weird', token: 'ghp_secret' } }), { pr: { ...ok, checks: null } });
  for (const bad of [{ url: 'https://evil.example/acme/widgets/pull/38' }, { url: 'javascript:alert(1)' }, { state: 'reopened' }, { number: -1 }])
    assert.deepEqual(res(P, 200, { pr: { ...ok, ...bad } }), { pr: null }, JSON.stringify(bad));
  assert.deepEqual(res(P, 200, { pr: null, unavailable: true }), { pr: null, unavailable: true });
});

test('the Results card colours the state and the checks dot, and is quiet when GitHub cannot be asked', () => {
  const view = fs.readFileSync(path.join(__dirname, '..', 'src', 'ChatView.tsx'), 'utf8');
  assert.match(view, /'Pull request state unavailable'/);
  assert.match(view, /pr=\{owner && client \?/, 'owner only');
  assert.match(view, /addEventListener\('focus', focus\)/, 'read again when the window comes back');
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');
  for (const [state, colour] of [['open', '--pr-open'], ['merged', '--pr-merged'], ['closed', '--pr-closed']]) assert.match(css, new RegExp(`\\.pr-dot\\[data-state="${state}"\\] \\{ background:var\\(${colour}\\)`));
  assert.match(css, /--pr-open:#1A7F37; --pr-merged:#8250DF; --pr-closed:#CF222E; --pr-draft:#6E7781/);
  for (const c of ['passing', 'pending', 'failing']) assert.match(css, new RegExp(`\\.pr-checks\\[data-checks="${c}"\\] \\.pr-dot`));
});

// TEAM-AUTO-CARDS: the open chat's Results and panes read its own work folder (its task branch).
const CID = '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d';
test('the chat routes pass the contract as plain reads with the project answers; anything else is blocked', () => {
  for (const r of ['git', 'pr', 'changes', 'tree', 'tree?path=src', 'diff?path=src%2Fa.ts', 'file?path=a.md', 'pdf?path=a.pdf', 'media?path=a.png', 'office?path=a.docx'])
    assert.equal(allowedConversation('GET', `/api/chat/conversations/${CID}/${r}`, undefined), true, r);
  for (const [m, r, b] of [['POST', 'git', {}], ['PUT', 'pr', {}], ['GET', 'git', {}], ['GET', 'file', undefined], ['GET', 'file?path=..%2Fx', undefined], ['GET', 'git?fresh=1', undefined]])
    assert.equal(allowedConversation(m, `/api/chat/conversations/${CID}/${r}`, b), false, `${m} ${r}`);
  assert.equal(allowedConversation('GET', '/api/chat/conversations/x/git', undefined), false);
  assert.deepEqual(conversationPath(`/api/chat/conversations/${CID}/pr`), { kind: 'project-pr', id: CID, chat: true });
  const ok = { number: 38, title: 'Fixes', state: 'open', url: 'https://github.com/acme/widgets/pull/38', checks: null };
  assert.deepEqual(res(`/api/chat/conversations/${CID}/pr`, 200, { pr: { ...ok, token: 'x' } }), { pr: ok });
  assert.equal(res(`/api/chat/conversations/${CID}/git`, 200, { git: { branch: 'task/1b2c3d4e', remote: null, dirty: true, files: 2 } }).git.branch, 'task/1b2c3d4e');
  assert.equal(chatPanePath(CID, 'file', 'src/a b.ts'), `/api/chat/conversations/${CID}/file?path=src%2Fa%20b.ts`);
});

test('the Results card and git state read the open chat; the panes read it too and drop answers for another chat', async () => {
  const view = fs.readFileSync(path.join(__dirname, '..', 'src', 'ChatView.tsx'), 'utf8');
  assert.match(view, /conversationId \? `\/api\/chat\/conversations\/\$\{conversationId\}\/pr`/);
  assert.match(view, /panes\?\.setProject\(folderProject, s\.activeId\)/);
  const ctl = fs.readFileSync(path.join(__dirname, '..', 'src', 'conversations.ts'), 'utf8');
  assert.match(ctl, /chat \? `\/api\/chat\/conversations\/\$\{chat\}\/git` : `\/api\/chat\/projects\/\$\{p\.id\}\/git`/);
  const calls = [];
  const pending = [];
  const panes = new PanesController({ request: (r) => { calls.push(r.path); return new Promise((resolve) => pending.push(resolve)); } });
  panes.setProject(PID, CID);
  const a = panes.loadChanges(), b = panes.loadFolder(''), c = panes.openFile('src/a.ts');
  assert.deepEqual(calls, [`/api/chat/conversations/${CID}/changes`, `/api/chat/conversations/${CID}/tree`, `/api/chat/conversations/${CID}/file?path=src%2Fa.ts`]);
  // Another chat in the same project opens before the answers arrive: they are dropped.
  panes.setProject(PID, '2c3d4e5f-6071-4b8c-9d0e-1f2a3b4c5d6e');
  for (const r of pending) r({ status: 200, body: { branch: 'task/x', truncated: false, notGit: false, changes: [], path: '', entries: [], text: 'old', size: 3, binary: false, hidden: false } });
  await Promise.all([a, b, c]);
  const s = panes.getSnapshot();
  assert.deepEqual([s.changes, s.tree[''], s.file], [undefined, undefined, undefined]);
  // Without an open chat the project routes are used as before.
  calls.length = 0; pending.length = 0;
  panes.setProject(PID, null);
  void panes.loadChanges(); void panes.loadFolder('');
  assert.deepEqual(calls, [`/api/chat/projects/${PID}/changes`, `/api/chat/projects/${PID}/tree`]);
});
