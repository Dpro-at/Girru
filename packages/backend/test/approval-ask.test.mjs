// APPROVAL-CALM-01 (CH16): each request carries plain words (who wants what, one question), made only from the tool and
// its category; the waiting result tells the agent not to repeat the question.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { approvalAsk } from '../src/tools/approval-ask.ts';

test('known tools, categories and unknown tools each get two plain sentences and one question', () => {
  assert.deepEqual(approvalAsk('run_command_owner', 'other', 'Main Agent'), { summary: 'Main Agent wants to run a command on this computer. Nothing runs until you answer.', question: 'Run this command now?' });
  assert.deepEqual(approvalAsk('storage_delete', 'delete'), { summary: 'An agent wants to delete a stored file. It cannot be undone.', question: 'Delete this file?' });
  assert.equal(approvalAsk('mcp__github__create_issue', 'network').question, 'Allow this once?');
  assert.equal(approvalAsk('mcp__github__create_issue', 'network').summary, 'An agent wants to reach the internet. Nothing runs until you answer.');
  assert.equal(approvalAsk('mcp__x__do_thing', null).summary, 'An agent wants to use “do thing”. Nothing runs until you answer.');
  for (const a of [approvalAsk('telegram_send', 'message'), approvalAsk('x', 'money')]) assert.match(a.question, /\?$/);
});

test('the API returns the words with every request; the waiting result asks for one sentence and no repeat', () => {
  const route = readFileSync(new URL('../src/api/routes/approvals.ts', import.meta.url), 'utf8');
  assert.match(route, /ask: approvalAsk\(r\.toolName, r\.category\)/);
  const tool = readFileSync(new URL('../src/tools/approvals.ts', import.meta.url), 'utf8');
  assert.match(tool, /tell the owner in one plain sentence why you need it/);
  assert.match(tool, /do not repeat the question, the command or the details/);
  const runs = readFileSync(new URL('../src/services/chat-runs.ts', import.meta.url), 'utf8');
  assert.match(runs, /Waiting for owner approval: "\(\[\^"\]\{1,128\}\)" was NOT run\\\.\s*Approval request/, 'the chat still finds the request id');
});
