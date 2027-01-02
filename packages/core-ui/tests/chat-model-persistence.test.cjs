require('./load.cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ConversationsController}=require('../src/conversations.ts');
const {allowedConversation,conversationResponse}=require('../src/conversation-contract.js');
const id='11111111-1111-4111-8111-111111111111';
function fixture(t){
 const rows=new Map([[id,{id,title:'Trial',agentId:null,projectId:null,pinned:false,preview:'',createdAt:'',updatedAt:''}]]),calls=[];let fail=false;
 const client={getSnapshot:()=>({phase:'authenticated',epoch:1,user:{role:'owner'}}),subscribe:()=>()=>{},request:async r=>{calls.push(r);
 if(r.path==='/api/chat/last')return {status:200,body:{last:r.body?.last??null}};
 if(r.path==='/api/models')return {status:200,body:{models:[{id:'subscription:codex',provider:'subscription',label:'Codex',size:''},{id:'qwen',provider:'ollama',label:'Qwen',size:''}]}};
 if(/\/messages(\?|$)/.test(r.path))return {status:200,body:{conversation:{...rows.get(id)},messages:[],activeRunId:null}};
 if(r.method==='PUT'){if(fail)return {status:503};await Promise.resolve();const row=rows.get(id);if(r.body.model)row.model=r.body.model;else delete row.model;return {status:200,body:{conversation:{...row}}};}
 if(r.path==='/api/chat/conversations')return {status:200,body:{conversations:[...rows.values()].map(r=>({...r}))}};
 return {status:200,body:{projects:[],agents:[]}};}};
 const make=()=>{const c=new ConversationsController(client);t.after(()=>c.dispose());return c;};return {make,rows,calls,setFail:()=>{fail=true;}};
}
test('per-conversation selection survives controller recreation and rapid changes preserve last choice',async t=>{
 const f=fixture(t),a=f.make();await a.load();await a.loadModels();await a.open(id);
 a.selectModel('qwen');a.selectModel('subscription:codex');await a.open(id);
 assert.equal(f.rows.get(id).model,'subscription:codex');
 const b=f.make();await b.load();await b.open(id);assert.equal(b.getSnapshot().model,'subscription:codex');
 b.newChat();assert.equal(b.getSnapshot().model,'subscription:codex','CHAT-LIVE-01 (LW6): a new chat keeps the model of the chat it came from');assert.equal(f.rows.get(id).model,'subscription:codex');
 await b.open(id);b.selectModel('');await b.open(id);assert.equal(b.getSnapshot().model,'');assert.equal(f.rows.get(id).model,undefined);
});
test('failed model persistence blocks sending instead of silently using another provider',async t=>{
 const f=fixture(t),c=f.make();await c.load();await c.loadModels();await c.open(id);f.setFail();c.selectModel('subscription:codex');await c.send('fictional trial');
 assert.match(c.getSnapshot().notice,/not saved/);assert.equal(f.calls.some(r=>r.path.endsWith('/runs')),false);
});
test('model wire contract accepts bounded ids/default reset and strips unreviewed fields',()=>{
 assert.equal(allowedConversation('PUT',`/api/chat/conversations/${id}`,{model:'subscription:codex'}),true);
 assert.equal(allowedConversation('PUT',`/api/chat/conversations/${id}`,{model:''}),true);
 for(const model of [null,{},'x\nsecret','x'.repeat(161)])assert.equal(allowedConversation('PUT',`/api/chat/conversations/${id}`,{model}),false);
 const conversation={id,title:'Trial',agentId:null,projectId:null,pinned:false,preview:'',createdAt:'',updatedAt:'',model:'subscription:codex',private:'hidden'};
 const out=conversationResponse('/api/chat/conversations',200,{conversations:[conversation]});assert.equal(out.conversations[0].model,'subscription:codex');assert.equal(out.conversations[0].private,undefined);
});

test('resumed coding sessions inherit thinking only from an available backend descriptor', async t => {
  const { canThink } = require('../src/conversations.ts');
  for (const think of [true, false]) {
    const client = { getSnapshot: () => ({ phase: 'authenticated', epoch: 1, user: { role: 'owner' } }), subscribe: () => () => {}, request: async r => {
      if (r.path === '/api/models') return { status: 200, body: { models: [{ id: 'subscription:codex', provider: 'subscription', label: 'Codex', size: '', think, sessionPrefix: 'subscription:codex:' }] } };
      if (r.path === '/api/chat/projects') return { status: 200, body: { projects: [{ id, name: 'Fixture', folder: '/tmp/fixture-project' }] } };
      return { status: 200, body: {} };
    } };
    const c = new ConversationsController(client); t.after(() => c.dispose());
    await c.loadProjects(); await c.loadModels(); c.filterProject(id);
    c.resumeCodingSession('a'.repeat(32), 'codex');
    assert.equal(c.getSnapshot().model, 'subscription:codex:' + 'a'.repeat(32));
    assert.equal(canThink(c.getSnapshot().model, c.getSnapshot().models), think);
    await c.loadModels();
    assert.equal(canThink(c.getSnapshot().model, c.getSnapshot().models), think, 'catalogue reload retains advertised session binding capability');
  }
});

test('a copy of an outside session opens in the named project, whatever chat is open; a refusal changes nothing', async t => {
  const A = id, B = '22222222-2222-4222-8222-222222222222', chatA = 'chat-in-a', free = 'chat-free';
  const conv = (cid, projectId) => ({ id: cid, title: cid, agentId: null, projectId, pinned: false, preview: '', createdAt: '', updatedAt: '' });
  const client = { getSnapshot: () => ({ phase: 'authenticated', epoch: 1, user: { role: 'owner' } }), subscribe: () => () => {}, request: async r => {
    if (r.path === '/api/models') return { status: 200, body: { models: [{ id: 'subscription:codex', provider: 'subscription', label: 'Codex', size: '' }] } };
    if (r.path === '/api/chat/projects') return { status: 200, body: { projects: [{ id: A, name: 'A', folder: '/tmp/a' }, { id: B, name: 'B', folder: '/tmp/b' }] } };
    if (r.path === '/api/chat/conversations') return { status: 200, body: { conversations: [conv(chatA, A), conv(free, null)] } };
    const open = /\/conversations\/([^/]+)\/messages/.exec(r.path);
    if (open) return { status: 200, body: { conversation: conv(open[1], open[1] === chatA ? A : null), messages: [], activeRunId: null } };
    return { status: 200, body: {} };
  } };
  const model = 'subscription:codex:' + 'a'.repeat(32), sid = 'a'.repeat(32);
  for (const openChat of [chatA, free, null]) {
    const c = new ConversationsController(client); t.after(() => c.dispose());
    await c.load(); await c.loadProjects(); await c.loadModels(); if (openChat) await c.open(openChat);
    c.edit('not sent yet'); const before = c.getSnapshot();
    for (const target of [{ projectId: 'gone', folder: '/tmp/b' }, { projectId: B, folder: '/tmp/moved' }]) {
      assert.equal(c.resumeCodingSession(sid, 'codex', target), false);
      const now = c.getSnapshot(); assert.deepEqual([now.activeId, now.draft, now.model, now.projectFilter], [before.activeId, 'not sent yet', before.model, before.projectFilter]);
    }
    assert.equal(c.resumeCodingSession(sid, 'codex', { projectId: B, folder: '/tmp/b' }), true);
    assert.deepEqual([c.getSnapshot().activeId, c.activeProject().id, c.getSnapshot().model], [null, B, model], `open chat: ${openChat}`);
  }
});
