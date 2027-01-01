// A coding app that writes the tool's own name as the type still makes a call, but only for an offered tool.
import test from 'node:test';
import assert from 'node:assert/strict';
import { subscriptionToolLoop } from '../src/services/subscription-tool-loop.ts';

const tools = [{ name: 'plan_steps', description: 'plan', input_schema: { type: 'object', properties: {} } }];
async function loop(first) {
  const calls = []; let n = 0;
  const answer = await subscriptionToolLoop({ prompt: 'p', signal: new AbortController().signal, tools,
    reply: async () => (n++ === 0 ? first : JSON.stringify({ type: 'answer', text: 'done' })),
    execute: async (name, args) => { calls.push([name, args]); return { content: [{ type: 'text', text: 'ok' }] }; } });
  return { answer, calls };
}

test('{"type":"<tool name>","name":"<tool name>"} runs the offered tool', async () => {
  const r = await loop(JSON.stringify({ type: 'plan_steps', name: 'plan_steps', arguments: { steps: [] } }));
  assert.deepEqual(r.calls, [['plan_steps', { steps: [] }]]);
  assert.equal(r.answer, 'done');
});

test('a name that is not offered, or a type that differs from the name, stays plain text', async () => {
  for (const row of [{ type: 'exec', name: 'exec', arguments: {} }, { type: 'plan', name: 'plan_steps', arguments: {} }]) {
    const r = await loop(JSON.stringify(row));
    assert.deepEqual(r.calls, []);
    assert.equal(r.answer, JSON.stringify(row));
  }
});

test('a tool request written as <invoke> is asked again once as JSON, then runs; it never shows as the reply', async () => {
  const xml = '<invoke name="plan_steps">\n<parameter name="steps">[]</parameter>\n</invoke>';
  const replies = [xml, JSON.stringify({ type: 'tool', name: 'plan_steps', arguments: { steps: [] } }), JSON.stringify({ type: 'answer', text: 'done' })];
  const prompts = []; const calls = [];
  const answer = await subscriptionToolLoop({ prompt: 'p', signal: new AbortController().signal, tools,
    reply: async (p) => { prompts.push(p); return replies.shift(); },
    execute: async (name, args) => { calls.push([name, args]); return { content: [{ type: 'text', text: 'ok' }] }; } });
  assert.equal(answer, 'done');
  assert.deepEqual(calls, [['plan_steps', { steps: [] }]]);
  assert.match(prompts[1], /Your last reply was not one JSON object/);
});

test('the ask-again happens once; tool-call markup (offered or not) is never the reply, plain prose stays', async () => {
  const dropped = 'The coding app tried to call a tool in a format Girru does not run, so nothing was run.';
  const xml = '<invoke name="plan_steps"></invoke>';
  let n = 0;
  const twice = await subscriptionToolLoop({ prompt: 'p', signal: new AbortController().signal, tools, reply: async () => { n++; return xml; }, execute: async () => ({ content: [] }) });
  assert.equal(twice, dropped); assert.equal(n, 2);
  for (const [text, shown, asks] of [['<invoke name="exec"></invoke>', dropped, 2], ['Here is the report.', 'Here is the report.', 1]]) {
    let k = 0;
    const r = await subscriptionToolLoop({ prompt: 'p', signal: new AbortController().signal, tools, reply: async () => { k++; return text; }, execute: async () => ({ content: [] }) });
    assert.equal(r, shown); assert.equal(k, asks);
  }
});

// Steer now in a coding-app reply: the owner's message reaches the next step, once, and is never lost.
test('a steer sent while the coding app works goes into its next step, once', async () => {
  const steers = [];
  const prompts = []; let n = 0;
  const answer = await subscriptionToolLoop({ prompt: 'p', signal: new AbortController().signal, tools,
    reply: async (prompt) => { prompts.push(prompt); return n++ === 0 ? JSON.stringify({ type: 'tool', name: 'plan_steps', arguments: {} }) : JSON.stringify({ type: 'answer', text: 'done' }); },
    execute: async () => { steers.push('also check the README'); return { content: [{ type: 'text', text: 'ok' }] }; },
    takeSteers: () => steers.splice(0), peekSteers: () => steers.length > 0 });
  assert.equal(answer, 'done');
  assert.ok(!prompts[0].includes('README'));
  assert.equal(prompts[1].split('also check the README').length - 1, 1, 'in the next step exactly once');
  assert.equal(steers.length, 0);
});

test('a steer that arrives while the answer is written is answered in the same reply', async () => {
  const steers = [];
  const prompts = []; let n = 0;
  const answer = await subscriptionToolLoop({ prompt: 'p', signal: new AbortController().signal, tools,
    reply: async (prompt) => { prompts.push(prompt); if (n++ === 0) { steers.push('and in Arabic'); return JSON.stringify({ type: 'answer', text: 'first' }); } return JSON.stringify({ type: 'answer', text: 'both' }); },
    execute: async () => ({ content: [{ type: 'text', text: 'ok' }] }),
    takeSteers: () => steers.splice(0), peekSteers: () => steers.length > 0 });
  assert.equal(answer, 'both');
  assert.equal(prompts.length, 2);
  assert.ok(prompts[1].includes('and in Arabic') && prompts[1].includes('first'));
});

test('a pending approval ends the reply unless the owner wrote meanwhile; then the message is answered first', async () => {
  const pending = { content: [{ type: 'text', text: 'waits' }], details: { status: 'pending_approval' } };
  const ended = await subscriptionToolLoop({ prompt: 'p', signal: new AbortController().signal, tools,
    reply: async () => JSON.stringify({ type: 'tool', name: 'plan_steps', arguments: {} }), execute: async () => pending,
    takeSteers: () => [], peekSteers: () => false });
  assert.equal(ended, 'Sent for your OK (the card above).');
  const steers = []; let n = 0; const prompts = [];
  const answered = await subscriptionToolLoop({ prompt: 'p', signal: new AbortController().signal, tools,
    reply: async (prompt) => { prompts.push(prompt); return n++ === 0 ? JSON.stringify({ type: 'tool', name: 'plan_steps', arguments: {} }) : JSON.stringify({ type: 'answer', text: 'waiting for your OK; README noted' }); },
    execute: async () => { steers.push('note the README'); return pending; },
    takeSteers: () => steers.splice(0), peekSteers: () => steers.length > 0 });
  assert.equal(answered, 'waiting for your OK; README noted');
  assert.ok(prompts[1].includes('note the README'));
});

// M44 live finding: a tool call wrapped in a ```json fence was shown to the owner as raw JSON.
test('a tool request in a ```json fence runs; an unreadable one after the retry is never shown as raw JSON', async () => {
  const fenced = '```json\n' + JSON.stringify({ type: 'tool', name: 'plan_steps', arguments: { steps: [] } }) + '\n```';
  const r = await loop(fenced);
  assert.deepEqual(r.calls, [['plan_steps', { steps: [] }]]);
  assert.equal(r.answer, 'done');
  const broken = '```json\n{"type":"tool","name":"plan_steps","arguments":{"steps":[\n```';
  const replies = [broken, broken];
  const answer = await subscriptionToolLoop({ prompt: 'p', signal: new AbortController().signal, tools,
    reply: async () => replies.shift(), execute: async () => ({ content: [{ type: 'text', text: 'ok' }] }) });
  assert.doesNotMatch(answer, /"type"/);
  assert.match(answer, /could not be read, so nothing was done/);
});

// M44 live finding: options asked in text ("1. … 2. … write 1 or 2") get ask_choice buttons; the text stays.
test('a reply ending with numbered options under a question also shows ask_choice buttons', async () => {
  const { textChoice } = await import('../src/services/text-choice.ts');
  const text = 'Bailey finished the build.\n\n**The next step needs your decision:** who reviews it in a browser?\n1. **Cameron 18** (`subscription:codex`). I recommend it, another model reviews.\n2. **Jordan 31**, but first switch it to `subscription:claude`.\n\nWrite 1 or 2.';
  assert.deepEqual(textChoice(text), { question: 'The next step needs your decision: who reviews it in a browser?', options: ['Cameron 18 (subscription:codex)', 'Jordan 31, but first switch it to subscription:claude'] });
  assert.equal(textChoice('Done.\n1. styles.css\n2. index.html'), null, 'a plain list is not a question');
  assert.equal(textChoice('Which one?\n1. Only one'), null);
  assert.equal(textChoice('I made notes.md. Its two lines are:\n1. This is a small room.\n2. It has a desk.\n\nThe size comes from the summary, which I read just before.'), null, 'two lines told, nothing asked');
  const withChoice = [...tools, { name: 'ask_choice', description: 'c', input_schema: { type: 'object', properties: {} } }];
  const calls = [];
  const answer = await subscriptionToolLoop({ prompt: 'p', signal: new AbortController().signal, tools: withChoice,
    reply: async () => JSON.stringify({ type: 'answer', text }),
    execute: async (name, args) => { calls.push([name, args]); return { content: [{ type: 'text', text: 'ok' }], details: { status: 'waiting_choice' } }; } });
  assert.equal(answer, text);
  assert.deepEqual(calls.map((c) => c[0]), ['ask_choice']);
  assert.equal(calls[0][1].options.length, 2);
});

test('a tool request quoted inside other text never runs (only the whole reply or one fence counts)', async () => {
  const { protocolObject } = await import('../src/agent/execution/subscription-turn.ts');
  assert.equal(protocolObject('See this example: {"type":"tool","name":"plan_steps","arguments":{}} — do not run it.'), undefined);
  assert.equal(protocolObject('```json\n{"type":"tool","name":"plan_steps","arguments":{}}\n```').name, 'plan_steps');
});

test('Log lines: an agent\'s "UTC (approx.)" still reads; the rules ask for the clock time', async () => {
  const { readLog } = await import('../src/services/task-file-format.ts');
  assert.deepEqual(readLog('2026-12-10 09:30 UTC (approx.) · Bailey 35 · Created styles.css'), { at: '2026-12-10 09:30', app: 'Bailey 35', what: 'Created styles.css' });
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('../src/memory/bridge/brief.ts', import.meta.url), 'utf8'), /real time from the clock \(`date -u[\s\S]*Girru adds it/);
});
