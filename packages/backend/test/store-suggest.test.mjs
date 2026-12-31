// STORE-SUGGEST-01: a missing tool becomes a Store card; the tool only reads the Store and never adds anything.
import test from 'node:test';
import assert from 'node:assert/strict';
import { matchStore, storeSuggestTool, setStoreReader, cardLine } from '../src/tools/store-suggest.ts';
import { ASK_TOOLS } from '../src/tools/on-demand.ts';

const items = [
  { id: 'store:browser', kind: 'app', name: 'Browser', summary: 'Open and check web pages', description: 'A real browser agents can drive', icon: 'globe', state: 'installed', category: 'tools' },
  { id: 'store:pdf', kind: 'skill', name: 'PDF', summary: 'Read and fill PDF files', description: '', icon: null, state: 'available', category: 'documents' },
  { id: 'claude-code:web', kind: 'skill', name: 'Web browser', summary: 'Browser add-on', description: '', icon: null, state: 'elsewhere', category: 'tools' },
  { id: 'store:hiring', kind: 'setup', name: 'Browser team', summary: 'A setup', description: '', icon: null, state: 'available', category: 'tools' },
];

test('matchStore finds apps and skills by name first and leaves out items only elsewhere and setups', () => {
  const found = matchStore(items, 'check the site in a browser');
  assert.deepEqual(found.map(x => x.id), ['store:browser']);
  assert.equal(matchStore(items, 'pdf').at(0)?.id, 'store:pdf');
  assert.deepEqual(matchStore(items, 'browser', 'skill'), []);
  assert.deepEqual(matchStore(items, ''), []);
});

test('matchStore leaves out an item that only shares everyday words with the need', () => {
  const store = [
    { id: 'girru:genvr-world-builder', kind: 'skill', name: 'Local GenVR space builder', summary: 'Build and verify local GenVR spaces through explicitly granted authoring tools', description: '', icon: null, state: 'included', category: 'creative' },
    { id: 'girru:genvr', kind: 'app', name: 'GenVR', summary: '3D worlds for your agents.', description: 'Build a world in Girru', icon: null, state: 'installed', category: 'creative' },
    { id: 'store:agent-connect', kind: 'app', name: 'Agent Connect', summary: 'Your messaging channels, added when you need them.', description: 'Connect Girru by adding a channel and answer in the existing chat', icon: null, state: 'available', category: 'messages' },
  ];
  const found = matchStore(store, 'GenVR world editor Inspect and edit the existing GenVR world in Girru by placing blocks and verifying their positions').map(x => x.id);
  assert.deepEqual(found, ['girru:genvr-world-builder', 'girru:genvr']);
  assert.equal(matchStore(store, 'a messaging channel for the agent')[0].id, 'store:agent-connect');
});

test('store_suggest shows cards in the chat, one line each, and asks the agent to stop', async () => {
  setStoreReader(async () => ({ items }));
  try {
    const r = await storeSuggestTool.execute({ need: 'open the pages in a browser' }, { userId: 'owner-1' });
    assert.equal(r.error, undefined);
    assert.equal(r.details.status, 'store_suggestion');
    assert.equal(r.details.items[0].id, 'store:browser');
    assert.match(r.content[0].text, /^- \[store:browser\] Browser · app · installed — Open and check web pages$/m);
    assert.match(r.content[0].text, /Stop here/);
    const none = await storeSuggestTool.execute({ need: 'fly a drone' }, { userId: 'owner-1' });
    assert.deepEqual(none.details.items, []);
    assert.match(none.content[0].text, /Nothing in the Girru Store/);
    assert.ok((await storeSuggestTool.execute({}, {})).error);
  } finally { setStoreReader(null); }
});

test('a Store that cannot be read says so instead of failing the turn', async () => {
  setStoreReader(async () => { throw new Error('offline'); });
  try { const r = await storeSuggestTool.execute({ need: 'browser' }, { userId: 'o' }); assert.equal(r.error, 'store_unavailable'); }
  finally { setStoreReader(null); }
});

test('store_suggest is always at hand and is self-only', () => {
  assert.ok(ASK_TOOLS.includes('store_suggest'));
  assert.equal(storeSuggestTool.selfOnly, true);
  assert.equal(cardLine({ id: 'store:x', kind: 'app', name: 'A · B', summary: 's', icon: null, state: 'available' }), '- [store:x] A   B · app · available — s');
});

test('CHAT-TIDY-01: the plan tool is always at hand, so the step card can show', async () => {
  const { PLAN_TOOLS, OnDemandTools } = await import('../src/tools/on-demand.ts');
  assert.ok(PLAN_TOOLS.includes('plan_steps'));
  const def = (name) => ({ name, description: name, input_schema: { type: 'object', properties: {} } });
  const tools = new OnDemandTools([def('memory_search'), def('plan_steps'), def('web_fetch')], 'small');
  assert.ok(tools.always().includes('plan_steps'));
  assert.ok(!tools.always().includes('web_fetch'));
});

// CHAT-STORE-01: MCP servers and specialties are found too; setups and other kinds still are not.
test('matchStore also finds MCP servers and specialties, never setups or avatars', async () => {
  const { matchStore: m } = await import('../src/tools/store-suggest.ts');
  const more = [
    { id: 'store:stripe', kind: 'mcp', name: 'Stripe', summary: 'Read payments and send invoice links', description: '', icon: null, state: 'available', category: 'money' },
    { id: 'store:accountant', kind: 'specialty', name: 'Accountant', summary: 'Keeps the books and makes each invoice', description: '', icon: null, state: 'available', category: 'money' },
    { id: 'store:invoice-team', kind: 'setup', name: 'Invoice team', summary: 'A setup', description: '', icon: null, state: 'available', category: 'money' },
    { id: 'avatar:inv', kind: 'avatar', name: 'Invoice', summary: '', description: '', icon: null, state: 'available', category: 'money' },
  ];
  assert.deepEqual(m(more, 'invoice').map(x => x.id).sort(), ['store:accountant', 'store:stripe']);
  assert.deepEqual(m(more, 'invoice', 'mcp').map(x => x.kind), ['mcp']);
});
