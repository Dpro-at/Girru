// TEAM-ACCESS-01 (board ST2u, step 7): in a company workspace a Read-only project is never written in; the agents'
// company tools are owner-only, invite and cancel wait for the owner's Allow, and the invite link never enters the chat.
// Throwaway data folder, no network. Run: node --import tsx --test test/team-company-gates.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtempSync, realpathSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'team-gates-')));
process.env.AGENT_PLAYER_DATA_DIR = root;
process.env.HOME = root;
process.env.DATABASE_PATH = join(root, 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const { getDatabase } = await import('../src/db/index.ts');
const R = await import('../src/team/runtime.ts');

test('a company workspace refuses writes in a Read-only project, and only there', async () => {
  const db = getDatabase().getDb();
  const hasSessions = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'chat_sessions'").get();
  if (!hasSessions) db.exec('CREATE TABLE chat_sessions (id TEXT PRIMARY KEY, project_id TEXT)');
  db.prepare('INSERT INTO chat_sessions (id, project_id) VALUES (?, ?)').run('s-blog', 'blog');
  db.prepare('INSERT INTO chat_sessions (id, project_id) VALUES (?, ?)').run('s-shop', 'shop');
  db.exec('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)');
  db.prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)').run('team.company_levels', JSON.stringify({ blog: 'read', shop: 'write' }), Date.now());
  // An ordinary workspace: nothing is refused.
  assert.equal(R.readOnlyRefusal('POST', '/api/chat/conversations/s-blog/runs', {}), null);
  fs.writeFileSync(join(root, 'team-company.json'), JSON.stringify({ v: 1, kind: 'girru-team-company', inviteId: 'inv-12345678', ownerId: null, ownerFingerprint: 'a'.repeat(64), ownerName: 'Mohamed', accountId: 'acc', memberFingerprint: 'b'.repeat(64), sealed: 'x', sig: 'y' }));
  assert.equal(R.isCompanyWorkspace(), true);
  assert.equal(R.readOnlyRefusal('POST', '/api/chat/conversations/s-blog/runs', {}), 'team_read_only');
  assert.equal(R.readOnlyRefusal('DELETE', '/api/chat/conversations/s-blog', {}), 'team_read_only');
  assert.equal(R.readOnlyRefusal('POST', '/api/chat/conversations', { projectId: 'blog' }), 'team_read_only');
  assert.equal(R.readOnlyRefusal('POST', '/api/chat/conversations/s-shop/runs', {}), null, 'Read and write stays open');
  assert.equal(R.readOnlyRefusal('GET', '/api/chat/conversations/s-blog/messages', undefined), null, 'reading stays open');
  fs.rmSync(join(root, 'team-company.json'));
});

test('agents: read only for anyone but the owner’s own chat; invite and cancel wait for the Allow; no link in the chat', async () => {
  const { companyPeopleTool, companyInviteTool } = await import('../src/tools/company.ts');
  const r = await companyPeopleTool.execute({}, { workspaceDir: root, userId: 'nobody', sessionId: 's' });
  assert.equal(r.error, 'not_owner');
  const sub = await companyInviteTool.execute({ name: 'Sara', all: 'read' }, { workspaceDir: root, userId: 'nobody', sessionId: 's', taskId: 't' });
  assert.equal(sub.error, 'not_owner');
  const { APPROVAL_REQUIRED_TOOLS } = await import('../src/tools/approvals.ts');
  const { AUTO_HARD_TOOLS } = await import('../src/tools/registry.ts');
  for (const t of ['company_invite', 'company_invite_cancel']) { assert.equal(APPROVAL_REQUIRED_TOOLS[t], 'other', `${t}: no permission mode may lift it`); assert.ok(AUTO_HARD_TOOLS.has(t), t); }
  assert.ok(!APPROVAL_REQUIRED_TOOLS.company_people);
  const src = readFileSync(new URL('../src/tools/company.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\.link\b/, 'the invite link (a secret) is never put in the tool result');
  assert.doesNotMatch(src, /password:/, 'agents never pass the Girru password');
});
