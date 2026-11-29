// MEM-TRUST-01 boards RT1–RT2 (approved 2026-11-29): where a reply's time went,
// under the reply, in Details and in Health's reply speed. Pure rendering, no network.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('../node_modules/react');
const { renderToStaticMarkup } = require('../node_modules/react-dom/server');
const { memoryRecallResponse } = require('../src/memory-recall-contract.js');
const T = require('../src/reply-timings.ts');
const { ContextCard } = require('../src/ChatRecall.tsx');
const { ReplySpeedCard } = require('../src/MemoryHealth.tsx');

const timings = (over = {}) => ({
  v: 1, provider: 'ollama', model: 'qwen3.5:9b', modelLoaded: false, modelLoadMs: 2400, beforeTurnMs: 4,
  steps: { drawers: 1, pack: 3, query: 2, recall: 9, modelSetup: 1 }, rerankMs: 6, fellBack: false,
  scheduler: { waitedMs: 0, ranDuringReply: 0 }, firstVisibleMs: 2900, completeMs: 4100, ...over,
});

test('the line under a reply: first word, and the reason only for a slow reply', () => {
  assert.deepEqual(T.firstWordLine(timings()), { text: 'First word 2.9 s', reason: 'the local model was started for this reply' });
  assert.deepEqual(T.firstWordLine(timings({ modelLoaded: true, modelLoadMs: 20, firstVisibleMs: 900 })), { text: 'First word 0.90 s', reason: null });
  const slow = T.firstWordLine(timings({ modelLoaded: true, steps: { recall: 800, query: 40 } }));
  assert.equal(slow.reason, 'memory took 0.84 s');
  // A cloud model says nothing about loading: no reason from the model.
  assert.equal(T.firstWordLine(timings({ provider: 'claude', modelLoaded: null, modelLoadMs: null })).reason, null);
  assert.equal(T.firstWordLine(timings({ firstVisibleMs: null })), null);
  assert.equal(T.firstWordLine(null), null);
});

test('the bar: memory, starting the model only when it was started, the model until its first word', () => {
  assert.deepEqual(T.timeParts(timings()).map((p) => [p.key, p.ms]), [['memory', 20], ['start', 2400], ['model', 480]]);
  assert.deepEqual(T.timeParts(timings({ modelLoaded: true })).map((p) => p.key), ['memory', 'model']);
  const steps = T.memorySteps(timings({ fellBack: true, scheduler: { waitedMs: 200, ranDuringReply: 0 } }));
  assert.equal(steps.find((s) => s.label === 'Ordering them by meaning').value, 'fast order');
  assert.equal(steps.at(-1).label, 'Background work waited');
});

test('Details: "Where the time went" replaces the one first-word line; nothing of the conversation in it', () => {
  const trace = { items: [], context: { keptTurns: 6, summarisedTurns: 0, summaries: [], droppedTurns: 0, fromCache: { pack: true, recall: false }, promptTokens: 3120, budgetTokens: 8192, numCtx: 32768, ttftMs: 2900, timings: timings() } };
  const html = renderToStaticMarkup(React.createElement(ContextCard, { trace }));
  assert.match(html, /Where the time went/);
  assert.match(html, /Starting the local model/);
  assert.match(html, /2\.9 s · 4\.1 s/);
  assert.match(html, /aria-expanded="false"[^>]*>.*Memory steps/);
  assert.doesNotMatch(html, /Time to first word/);
  // An older trace without timings keeps the one line.
  const old = renderToStaticMarkup(React.createElement(ContextCard, { trace: { ...trace, context: { ...trace.context, timings: undefined } } }));
  assert.match(old, /Time to first word/);
  assert.doesNotMatch(old, /Where the time went/);
});

test('Health: reply speed as lines, amber only when memory is slow on most replies; the contract passes it through twice the same', () => {
  const body = { process: {}, recent: { turns: 50 }, budget: {}, speed: { replies: 50, memoryMs: { usual: 20, slowest: 850 }, firstWordMs: { usual: 1400, slow: 3200 }, modelStarted: 3, modelKnown: 50, backgroundDuringReply: 0, slow: false } };
  const m = memoryRecallResponse('/api/memory/cache/metrics', 200, body);
  assert.deepEqual(memoryRecallResponse('/api/memory/cache/metrics', 200, m), m);
  const html = renderToStaticMarkup(React.createElement(ReplySpeedCard, { m }));
  assert.match(html, /Memory ready \(usual · slowest\)<\/span><span>0\.02 s · 0\.85 s/);
  assert.match(html, /3 of 50/);
  assert.match(html, /never/);
  assert.doesNotMatch(html, /data-attention/);
  const slow = memoryRecallResponse('/api/memory/cache/metrics', 200, { ...body, speed: { ...body.speed, slow: true } });
  assert.match(renderToStaticMarkup(React.createElement(ReplySpeedCard, { m: slow })), /data-attention="true"[\s\S]*more than 0\.25 s on most replies/);
  const none = memoryRecallResponse('/api/memory/cache/metrics', 200, { process: {}, recent: {}, budget: {} });
  assert.equal(none.speed, null);
  assert.match(renderToStaticMarkup(React.createElement(ReplySpeedCard, { m: none })), /No reply has times yet/);
});
