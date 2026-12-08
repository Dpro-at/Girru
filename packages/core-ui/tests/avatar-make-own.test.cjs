// AVATAR-MAKE-01 (board AV15): "Make your own…" in the gallery footer and the ⋯ menu, its request through all
// three gates, the reply pictures the agent shows, and the line that brings the usual Undo notice.
require('./load.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const c = require('../src/agent-avatar-contract.js');
const { allowed } = require('../scripts/application-server.cjs');
const { allowedRequest } = require('../src/session.ts');
const { projectRunEvent } = require('../src/conversation-contract.js');
const { applyEvent, liveTurn, splitWork, fromWire } = require('../src/turns.ts');
const { avatarApplied } = require('../src/avatar-applied.ts');

const both = (m, p, b) => { const r = [c.allowedAvatar(m, p, b), allowed(m, p, b), allowedRequest(m, p, b)]; assert.equal(new Set(r).size, 1, `gates agree for ${JSON.stringify(b)}`); return r[0]; };
const IMG = 'a'.repeat(32);

test('the design request passes every gate with nothing else in it', () => {
  const p = c.avatarPath('mira');
  assert.equal(both('POST', p, { action: 'design' }), true);
  assert.equal(both('POST', p, { action: 'design', photo: 'x' }), false);
  assert.equal(both('POST', p, { action: 'design', agentId: 'other' }), false);
});

test('the design answer keeps only the chat id and title', () => {
  const p = c.avatarPath('mira');
  assert.deepEqual(c.avatarResponse(p, 201, { conversation: { id: 'conv-0123456789', title: 'Avatar for Mira', model: 'subscription:codex', extra: 1 } }), { conversation: { id: 'conv-0123456789', title: 'Avatar for Mira' } });
  assert.throws(() => c.avatarResponse(p, 201, { conversation: { id: '../x' } }), /protocol/);
  assert.deepEqual(c.avatarResponse(p, 404, { code: 'no_agent', message: 'No agent' }), { code: 'no_agent', message: 'No agent' });
  assert.equal(c.avatarResponse(p, 503, { code: 'skill_missing' }).code, 'skill_missing');
});

test('pictures the agent shows arrive as a normal images part in the answer', () => {
  const e = projectRunEvent({ seq: 3, type: 'images', images: [{ id: IMG, type: 'image/png', name: 'Realistic' }, { id: 'bad', type: 'image/png', name: 'x' }, { id: IMG, type: 'text/html', name: 'x' }] });
  assert.deepEqual(e, { seq: 3, type: 'images', images: [{ id: IMG, type: 'image/png', name: 'Realistic' }] });
  assert.equal(projectRunEvent({ seq: 4, type: 'images', images: Array(9).fill({ id: IMG, type: 'image/png', name: 'x' }) }), undefined, 'at most 8 a message');
  const t = applyEvent(liveTurn('run-0123456789ab', 0), e, 1);
  const part = t.parts.find(p => p.kind === 'images');
  assert.equal(part.images[0].name, 'Realistic');
  const { work, answer } = splitWork([{ kind: 'tools', calls: [] }, part, { kind: 'text', text: 'Which style?' }]);
  assert.ok(answer.includes(part) && !work.includes(part));
  const saved = fromWire({ id: 'm1', role: 'assistant', content: 'Send me one full-body photo', parts: [{ kind: 'text', text: 'Send me one full-body photo' }, { kind: 'images', images: [{ id: IMG, type: 'image/png', name: 'Like this' }] }], createdAt: '2026-12-07T10:00:00Z' });
  assert.ok(saved.parts.some(p => p.kind === 'images' && p.images[0].name === 'Like this'), 'the first message keeps its example picture');
});

test('the applied line gives agent, new version and the one before; anything else is not a change', () => {
  const V = '1765100000000-abcdef12', B = '1765000000000-12345678';
  assert.deepEqual(avatarApplied(`Avatar changed for Mira (agent mira-agent, version ${V}; before: ${B}). It is in use now.`), { agentId: 'mira-agent', version: V, previous: B });
  assert.deepEqual(avatarApplied(`Avatar changed for Mira (agent mira-agent, version ${V}; before: none). x`), { agentId: 'mira-agent', version: V, previous: null });
  assert.equal(avatarApplied('Not done: the kit is not finished'), null);
  assert.equal(avatarApplied(`Avatar changed for Mira (agent ../x, version ${V}; before: none).`), null);
  assert.equal(avatarApplied(`Shown: Avatar changed for Mira (agent mira-agent, version ${V}; before: none).`), null);
});

test('the gallery footer and the ⋯ menu both say "Make your own…"', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/AvatarSettings.tsx'), 'utf8');
  assert.match(src, /className="link-button avg-make"[^>]*title="Make your own avatar from a photo, in chat"/);
  assert.ok(src.indexOf('Make your own…</button>') < src.indexOf('Upload…</button>', src.indexOf('Make your own…</button>')), 'left of "Upload…" (AV17)');
  assert.match(src, /label:'Make your own…',icon:'sparkle'/);
});
