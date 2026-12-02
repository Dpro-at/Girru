// NEEDS-ONE-01: one place for decisions. Memory questions live in Approvals,
// Needs you left the Memory sidebar, reports go to the Memory helper, the count
// never reads "0 questions" while something waits, and questions name the
// project, not its id.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { allowedRequest } = require('../src/session.ts');
const { MemoryReviewController } = require('../src/memory-review.ts');
const { NeedsYou } = require('../src/MemoryNeeds.tsx');
const { decisionCount, toDecideCount, decisionsLine, readDecisionParts } = require('../src/MemoryDecisions.tsx');

const src = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const H = n => String(n).repeat(64).slice(0, 64);
const PROJECT_ID = 'p-7f3a9c2e';

function fake(routes) {
  const calls = [];
  const client = { request: async r => {
    calls.push(`${r.method} ${r.path}`);
    assert.ok(allowedRequest(r.method, r.path, r.body), `${r.method} ${r.path}`);
    const hit = routes[`${r.method} ${r.path}`];
    return hit ? { status: 200, body: typeof hit === 'function' ? hit() : hit } : { status: 404, body: null };
  } };
  return { client, calls };
}
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0)); };

test('one count for the place, the sidebar and the footer; never "0 questions"', () => {
  assert.equal(toDecideCount({ reviews: 2, taskProblems: 1, hiddenKeys: 1 }), 4);
  assert.equal(decisionCount({ reviews: 0, taskProblems: 0, hiddenKeys: 0, openQuestions: 3, corrected: 1 }), 4, 'open questions count too');
  assert.equal(decisionCount({ reviews: -1, openQuestions: Number.NaN }), 0);
  assert.equal(decisionsLine(3), '3 waiting for you');
  assert.equal(decisionsLine(0), 'Nothing waits for you');
  assert.doesNotMatch(decisionsLine(0), /0 questions/);
  // The old line counted only the review list ("0 questions") while open questions, hidden keys and the morning report showed.
  assert.doesNotMatch(src('MemoryDesktop.tsx'), /\$\{decide\} \$\{decide === 1 \? 'question' : 'questions'\}/);
});

test('the badge reads proposals, links, hidden keys, task-number questions and open questions', async () => {
  const { client } = fake({
    'GET /api/memory/proposals?status=pending': { proposals: [{ id: 'a', status: 'pending' }, { id: 'b', status: 'pending' }, { id: 'c', status: 'approved' }] },
    'GET /api/memory/graph/links?status=pending&limit=500': { links: [{ id: 'l1' }] },
    'GET /api/memory/scopes/hidden-keys': { drawers: [{ drawer: 'owner', count: 2 }] },
    'GET /api/memory/project-files/needs-you': { items: [{ id: 't1' }] },
    'GET /api/memory/trust-waiting': { questions: 2, corrected: 1 },
  });
  const parts = await readDecisionParts(client, { p6: true, p9b: true });
  assert.deepEqual(parts, { reviews: 3, taskProblems: 1, hiddenKeys: 1, openQuestions: 2, corrected: 1 });
  assert.equal(decisionCount(parts), 8);
  const off = await readDecisionParts(client, {});
  assert.deepEqual(off, { reviews: 3, taskProblems: 0, hiddenKeys: 1, openQuestions: 0, corrected: 0 }, 'switches that are off ask nothing');
  assert.equal(await readDecisionParts(fake({}).client, {}), null, 'unknown when the reviews cannot be read');
});

test('a question names the project, not its id', async () => {
  const proposal = { id: 'q1', userId: 'u1', agentId: 'main', drawerId: `project:${PROJECT_ID}`, drawer: { kind: 'project', key: PROJECT_ID }, reviewHash: H(1), baseHash: H(2), baseRevision: 1, status: 'pending', source: 'learning', note: null, createdBy: 'agent:main', createdAt: '2026-12-01T09:00:00.000Z', decidedBy: null, decidedAt: null, appliedRevision: null, reasons: [], importBatchId: null };
  const { client } = fake({
    'GET /api/memory/proposals?status=pending': { proposals: [proposal] },
    'GET /api/memory/graph/links?status=pending&limit=500': { links: [] },
    'GET /api/agents': { agents: [{ id: 'main', name: 'Main Agent' }] },
    'GET /api/memory/scopes/tree': { projects: [{ slug: PROJECT_ID, name: 'Flowxtra' }, { slug: 'old', name: 'Old site', archived: true }] },
  });
  const c = new MemoryReviewController(client);
  await c.load(); await settle();
  const item = c.getSnapshot().items[0];
  assert.equal(c.label(item), 'Projects · Flowxtra · Main Agent');
  assert.doesNotMatch(c.label(item), new RegExp(PROJECT_ID));
  assert.equal(c.projectName(`project:${PROJECT_ID}`), 'Flowxtra');
  assert.deepEqual(c.getSnapshot().openProjects, [PROJECT_ID], 'an answer is kept only in open projects');
  assert.equal(c.where('owner'), 'About you');
  c.dispose();
});

test('Needs you holds only decisions: the morning report lives in the Memory helper', async () => {
  const { client } = fake({ 'GET /api/memory/proposals?status=pending': { proposals: [] }, 'GET /api/memory/graph/links?status=pending&limit=500': { links: [] } });
  const rv = new MemoryReviewController(client); await rv.load();
  const html = renderToStaticMarkup(React.createElement(NeedsYou, { c: rv, mode: 'one' }));
  assert.match(html, /Nothing needs you/);
  assert.doesNotMatch(src('MemoryNeeds.tsx'), /NightReportRow/);
  const helper = src('MemoryHelperPlace.tsx');
  assert.match(helper, /<NightReportRow c=\{night\} onReview=\{onOpenNeeds\}\/>/);
  assert.match(helper, /ideas wait'\} for you in Approvals/);
  rv.dispose();
});

test('Needs you left the Memory sidebar; every way in now opens Approvals › Memory questions', () => {
  const mem = src('MemoryDesktop.tsx');
  assert.doesNotMatch(mem, /row\('needs'/);
  assert.doesNotMatch(mem, /<NeedsYou /);
  assert.match(mem, /<ImportStatus client=\{client\} active=\{active\} onReview=\{onOpenDecisions \? \(\) => onOpenDecisions\(\) : undefined\}\/>/);
  assert.match(mem, /onOpenIdea=\{onOpenDecisions \? id => onOpenDecisions\(`p:\$\{id\}`\) : undefined\}/);
  assert.match(mem, /if \(ds\.toast!\.show === 'needs'\) onOpenDecisions\?\.\(\)/, 'an old notice\'s Show still lands on the questions');
  const ap = src('HumanReviewsPage.tsx');
  assert.match(ap, /owner&&placeButton\('memory','Memory questions','brain',memoryCount,'waiting for your decision'\)/);
  assert.match(ap, /<MemoryDecisions client=\{client\} active=\{active&&place==='memory'\}/);
  const shell = src('SignedInShell.tsx');
  assert.match(shell, /const approvalsWaiting=\(pendingApprovals\.count\?\?0\)\+\(memoryDecisions\.count\?\?0\);/);
  assert.match(shell, /onOpenDecisions=\{user\.role==='owner'\?item=>\{setApprovalsPlace\(r=>\(\{place:'memory',item,n:\(r\?\.n\?\?0\)\+1\}\)\);setPage\('approvals'\);\}:undefined\}/);
  // The questions read again each time the place opens (the old place read once and then said "0 questions").
  assert.match(src('MemoryDecisions.tsx'), /if \(!active \|\| !k\) return;\n    void k\.rv\.load\(\); void k\.hk\.load\(\);/);
});
