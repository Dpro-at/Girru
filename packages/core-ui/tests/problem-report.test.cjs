// REPORT-01 (boards RP1–RP3): the title-bar flag, ⌥⌘B, the report sheet's wire contract and the Account row.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('the window and the local server let report requests through, and nothing else', async () => {
  const C = await import('../src/problem-report-contract.js');
  const { allowed } = require('../scripts/application-server.cjs');
  for (const check of [C.allowedProblemReport, allowed]) {
    assert.equal(check('GET', '/api/problem-reports/status', undefined), true);
    assert.equal(check('POST', '/api/problem-reports/link/start', undefined), true);
    assert.equal(check('POST', '/api/problem-reports/preview', { what: 'It froze', page: 'chat', errors: ['x'], log: ['y'], includeErrors: true, includeLog: false }), true);
    assert.equal(check('POST', '/api/problem-reports/preview', { what: 'It froze', token: 'x' }), false, 'no extra fields');
    assert.equal(check('POST', '/api/problem-reports/send', { previewId: 'p', confirmed: true }), true);
    assert.equal(check('POST', '/api/problem-reports/send', { previewId: 'p' }), false, 'sending is confirmed');
    assert.equal(check('POST', '/api/problem-reports/send', { previewId: 'p', confirmed: true, title: 'x' }), false);
    assert.equal(check('DELETE', '/api/problem-reports/status', undefined), false);
    assert.equal(check('GET', '/api/problem-reports/other', undefined), false);
  }
});

test('answers are cut to what the window shows; links only to github.com', async () => {
  const C = await import('../src/problem-report-contract.js');
  assert.deepEqual(C.problemReportResponse('/api/problem-reports/send', 200, { id: 'R-128', url: 'https://github.com/Dpro-at/girru-reports/issues/128', extra: 1 }), { id: 'R-128', url: 'https://github.com/Dpro-at/girru-reports/issues/128' });
  assert.equal(C.problemReportResponse('/api/problem-reports/send', 200, { id: 'R-1', url: 'https://evil.example/x' }).url, '');
  assert.deepEqual(C.problemReportResponse('/api/problem-reports/status', 200, { ready: true, repo: 'Dpro-at/girru-reports', linked: { login: 'tester', token: 'x' } }), { ready: true, repo: 'Dpro-at/girru-reports', linked: { login: 'tester' } });
  assert.deepEqual(C.problemReportResponse('/api/problem-reports/link/poll', 200, { state: 'linked', login: 'tester' }), { state: 'linked', login: 'tester' });
  assert.deepEqual(C.problemReportResponse('/api/problem-reports/link/poll', 200, { state: 'evil', login: 'a b' }), { state: 'stopped', login: null });
  assert.deepEqual(C.problemReportResponse('/api/problem-reports/send', 429, { code: 'report_limit' }), { code: 'report_limit' });
  assert.deepEqual(C.problemReportResponse('/api/problem-reports/link/start', 200, { code: 'WDJB-MJHT', url: 'javascript:alert(1)', interval: 1 }).url, '');
});

test('the preview marks every removed part', () => {
  const { MarkRemoved } = require('../src/ProblemReport.tsx');
  const { renderToStaticMarkup } = require('react-dom/server');
  const React = require('react');
  const html = renderToStaticMarkup(React.createElement(MarkRemoved, { text: 'key [removed: openai key] from [removed: email]' }));
  assert.equal((html.match(/<mark class="report-removed">/g) || []).length, 2);
});

test('the flag sits at the end of the title bar, with ⌥⌘B, and the page name — never the chat title — is sent', () => {
  const shell = fs.readFileSync(path.join(__dirname, '..', 'src', 'SignedInShell.tsx'), 'utf8');
  assert.match(shell, /<div className="titlebar-tools end" ref=\{setTitleSlot\}\/>\n      \{!phone&&<ProblemReportButton onOpen=\{\(\)=>setReporting\(true\)\}\/>\}/);
  assert.match(shell, /<ProblemReportSheet client=\{client\} page=\{page\}/);
  assert.match(shell, /if \(destination === 'report'\) \{ setReporting\(true\); return; \}/);
  assert.match(shell, /id: 'report-problem', group: 'Actions'/);
  const { ProblemReportButton } = require('../src/ProblemReport.tsx');
  const { renderToStaticMarkup } = require('react-dom/server');
  const html = renderToStaticMarkup(require('react').createElement(ProblemReportButton, { onOpen() {} }));
  assert.match(html, /aria-label="Report a problem \((⌥⌘B|Ctrl\+Alt\+B)\)"/);
  const account = fs.readFileSync(path.join(__dirname, '..', 'src', 'SettingsAccount.tsx'), 'utf8');
  assert.match(account, /user\.role!=='guest'&&<ProblemReportAccount client=\{client\}\/>/);
});
