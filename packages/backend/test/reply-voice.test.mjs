import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// VOICE-STATUS-01: the voice folders point at a temporary place, never the computer's real voice settings.
const root = await mkdtemp(join(tmpdir(), 'girru-voice-status-'));
process.env.DPRO_GENVR_VOICES = join(root, 'voices');
process.env.DPRO_GENVR_VOICE_MODELS = join(root, 'models');
process.env.DPRO_PORTABLE_VOICES = join(root, 'portable');
test.after(() => rm(root, { recursive: true, force: true }));

test('the agent always has its voice tool at hand, self-only and free of the chat mode', async () => {
  const { VOICE_TOOLS, OnDemandTools } = await import('../src/tools/on-demand.ts');
  const { replyWithVoiceTool, REPLY_WITH_VOICE } = await import('../src/tools/reply-voice.ts');
  assert.deepEqual([...VOICE_TOOLS], [REPLY_WITH_VOICE, 'voice_status', 'voice_setup']);
  assert.equal(replyWithVoiceTool.selfOnly, true);
  assert.match(replyWithVoiceTool.description, /Never say you cannot speak/);
  const out = await replyWithVoiceTool.execute({}, { workspaceDir: root, userId: 'nobody' });
  assert.match(out.content[0].text, /^Not spoken: No voice engine is chosen/);
  const defs = [{ name: 'memory_search', description: 'x', input_schema: { type: 'object' } }, { name: REPLY_WITH_VOICE, description: replyWithVoiceTool.description, input_schema: replyWithVoiceTool.input_schema }];
  assert.ok(new OnDemandTools(defs, 'medium').always().includes(REPLY_WITH_VOICE));
  const fs = await import('node:fs');
  const registry = fs.readFileSync(new URL('../src/tools/registry.ts', import.meta.url), 'utf8');
  assert.match(registry, /SELF_ONLY_TOOLS = new Set\(\['plan_steps', 'reply_with_voice'/);
  assert.match(registry, /MODE_FREE = new Set\(\[[^\]]*'reply_with_voice'/);
});

test('voice_status tells the truth: chosen engine missing, what is installed, and a ready voice', async () => {
  const { replyWithVoiceTool, voiceStatusTool } = await import('../src/tools/reply-voice.ts');
  const owner = 'owner-1', ctx = { workspaceDir: root, userId: owner };
  await mkdir(join(root, 'voices'), { recursive: true });
  await writeFile(join(root, 'voices', 'girru-settings.json'), JSON.stringify({ [owner]: { engineId: 'chatterbox-multilingual-v3', voiceId: 'v1' } }));
  await writeFile(join(root, 'voices', 'library.json'), JSON.stringify({ voices: [{ id: 'v1', name: 'Warm voice', language: 'ar', model: 'chatterbox-multilingual-v3' }] }));
  // The marker alone (files removed) is not installed.
  await writeFile(join(root, 'voices', 'chatterbox-multilingual-v3.installed.json'), '{"installed":true}');
  const piper = join(root, 'portable', 'piper-voices');
  await mkdir(join(piper, 'runtime', 'bin'), { recursive: true });
  for (const f of ['model-ready.json', 'runtime-ready.json', 'runtime/bin/python']) await writeFile(join(piper, f), '{}');
  let said = (await voiceStatusTool.execute({}, ctx)).content[0].text;
  if (process.platform === 'darwin' && process.arch === 'arm64') {
    assert.match(said, /cannot speak now: the chosen engine Multilingual Voice is not downloaded on this computer \(about 3\.2 GB/);
    assert.match((await replyWithVoiceTool.execute({}, ctx)).content[0].text, /^Not spoken:/);
    const snap = join(root, 'models', 'models--mlx-community--chatterbox-multilingual-v3', 'snapshots', 'r1');
    await mkdir(snap, { recursive: true }); await writeFile(join(snap, 'config.json'), '{}');
    said = (await voiceStatusTool.execute({}, ctx)).content[0].text;
    assert.match(said, /^Your voice is ready: Warm voice on Multilingual Voice\./);
    assert.match((await replyWithVoiceTool.execute({}, ctx)).content[0].text, /spoken with your voice/);
  }
  assert.match(said, /Installed and usable here: .*Piper · Arabic and English \[speaks Arabic\]/);
});

test('the backend engine list matches the portable engines the voice host offers', async () => {
  const { PORTABLE_ENGINES } = await import('../src/services/voice-status.ts');
  const host = JSON.parse(await readFile(new URL('../../core-ui/scripts/portable-voice-models.json', import.meta.url), 'utf8'));
  assert.deepEqual(PORTABLE_ENGINES.map((e) => [e.id, e.name, [...e.languages], [...e.platforms]]), host.map((m) => [m.id, m.name, m.languages, m.platforms]));
});

test('voice_setup offers one change as a card line and refuses what cannot work', async () => {
  const { voiceSetupTool, VOICE_SETUP } = await import('../src/tools/reply-voice.ts');
  const { VOICE_TOOLS } = await import('../src/tools/on-demand.ts');
  assert.ok(VOICE_TOOLS.includes(VOICE_SETUP));
  assert.equal(voiceSetupTool.selfOnly, true);
  const ctx = { workspaceDir: root, userId: 'owner-1' };
  const run = async (p) => voiceSetupTool.execute(p, ctx);
  let out = await run({ change: 'use_voice', voiceId: 'v1' });
  assert.match(out.content[0].text, /^Card shown:.*Warm voice/m);
  assert.match(out.content[0].text, /^- \[voice:v1\] use$/m);
  assert.equal((await run({ change: 'use_voice', voiceId: 'nope' })).isError, true);
  assert.equal((await run({ change: 'download_engine', engine: 'nope' })).isError, true);
  out = await run({ change: 'use_engine', engine: 'piper-voices' });
  assert.match(out.content[0].text, /^- \[engine:piper-voices\] use$/m);
  out = await run({ change: 'download_engine', engine: 'piper-voices' });
  assert.match(out.content[0].text, /already downloaded/);
  assert.doesNotMatch(out.content[0].text, /\[engine:/);
  out = await run({ change: 'download_engine', engine: 'supertonic-3' });
  assert.match(out.content[0].text, /^- \[engine:supertonic-3\] download$/m);
  assert.match((await run({ change: 'use_engine', engine: 'supertonic-3' })).content[0].text, /not downloaded yet/);
  const fs = await import('node:fs');
  const registry = fs.readFileSync(new URL('../src/tools/registry.ts', import.meta.url), 'utf8');
  assert.match(registry, /SELF_ONLY_TOOLS = new Set\(\[[^\]]*'voice_setup'/);
});
