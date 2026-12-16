import test from 'node:test';
import assert from 'node:assert/strict';

test('the agent always has its voice tool at hand, self-only and free of the chat mode', async () => {
  const { VOICE_TOOLS, OnDemandTools } = await import('../src/tools/on-demand.ts');
  const { replyWithVoiceTool, REPLY_WITH_VOICE } = await import('../src/tools/reply-voice.ts');
  assert.deepEqual([...VOICE_TOOLS], [REPLY_WITH_VOICE]);
  assert.equal(replyWithVoiceTool.selfOnly, true);
  assert.match(replyWithVoiceTool.description, /Never say you cannot speak/);
  const out = await replyWithVoiceTool.execute({});
  assert.match(out.content[0].text, /spoken with your voice/);
  const defs = [{ name: 'memory_search', description: 'x', input_schema: { type: 'object' } }, { name: REPLY_WITH_VOICE, description: replyWithVoiceTool.description, input_schema: replyWithVoiceTool.input_schema }];
  assert.ok(new OnDemandTools(defs, 'medium').always().includes(REPLY_WITH_VOICE));
  const fs = await import('node:fs');
  const registry = fs.readFileSync(new URL('../src/tools/registry.ts', import.meta.url), 'utf8');
  assert.match(registry, /SELF_ONLY_TOOLS = new Set\(\['plan_steps', 'reply_with_voice'/);
  assert.match(registry, /MODE_FREE = new Set\(\[[^\]]*'reply_with_voice'/);
});
