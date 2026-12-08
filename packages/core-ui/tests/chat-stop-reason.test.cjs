// A reply that ended early keeps a short reason ("run_stopped": timeout, exit code, an error, or the owner
// stopped it); the chat shows it live and again when the chat opens, never a bare "stopped".
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { RunEventParser, conversationResponse } = require('../src/conversation-contract.js');
const { applyEvent, liveTurn } = require('../src/turns.ts');
const { NoticeCard, MomentsContext } = require('../src/ChatMoments.tsx');

const frame = (o) => new TextEncoder().encode(`data: ${JSON.stringify(o)}\n\n`);
const html = part => renderToStaticMarkup(React.createElement(MomentsContext.Provider, { value: {} }, React.createElement(NoticeCard, { part })));
const reason = 'Stopped: the coding app ended with exit code 2.';

test('a live run_stopped notice is kept once on the reply', () => {
  const p = new RunEventParser(0);
  const [e] = p.push(frame({ seq: 1, type: 'notice', code: 'run_stopped', text: reason }));
  assert.equal(e.code, 'run_stopped');
  let t = applyEvent(liveTurn('run-1234567890', 0), e, 0);
  t = applyEvent(t, { ...e, seq: 2 }, 0);
  assert.deepEqual(t.parts.filter(x => x.kind === 'notice'), [{ kind: 'notice', code: 'run_stopped', text: reason }]);
});

test('a stored reply keeps its stop reason', () => {
  const CID = '3f0c2b6e-1d2a-4f4e-9b1a-6c7d8e9f0a1b';
  const m = conversationResponse(`/api/chat/conversations/${CID}/messages`, 200, { conversation: { id: CID, title: 't', agentId: null, projectId: null, pinned: false, preview: '', createdAt: '', updatedAt: '' }, activeRunId: null,
    messages: [{ id: 'm-1', role: 'assistant', content: '', status: 'stopped', runId: null, durationMs: 1, createdAt: '', parts: [{ kind: 'notice', code: 'run_stopped', text: reason }] }] }).messages;
  assert.deepEqual(m[0].parts, [{ kind: 'notice', code: 'run_stopped', text: reason }]);
});

test('the notice shows the reason, or a plain line without one', () => {
  assert.match(html({ kind: 'notice', code: 'run_stopped', text: reason }), /exit code 2/);
  assert.match(html({ kind: 'notice', code: 'run_stopped' }), /This reply stopped before it finished\./);
});
