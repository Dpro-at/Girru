// Agent avatars (AVATAR-01, AV8–AV9): pictures, layer sets and 3D models checked by their bytes,
// every upload a version, use / remove / forget / bring back, pictures read back, owner-only routes.
// Throwaway data folder, no network. Run: node --import tsx --test test/agent-avatar.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'agent-avatar-')));
process.env.AGENT_PLAYER_DATA_DIR = root;
process.env.HOME = root;
process.env.DATABASE_PATH = join(root, 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
const av = await import('../src/services/agent-avatar.ts');
test.after(() => fs.rm(root, { recursive: true, force: true }));

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake png body')]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fake jpeg')]);
const glb = (extra = 0) => { const b = Buffer.alloc(20 + extra); b.write('glTF', 0, 'latin1'); b.writeUInt32LE(2, 4); b.writeUInt32LE(b.length, 8); return b; };
const b64 = b => b.toString('base64');

test('bytes decide what a file is, never its name', () => {
  assert.equal(av.sniffAvatarImage(PNG), 'image/png');
  assert.equal(av.sniffAvatarImage(JPG), 'image/jpeg');
  assert.equal(av.sniffAvatarImage(Buffer.from('<svg></svg>')), null);
  assert.equal(av.isBinaryGltf(glb(8)), true);
  const wrongLength = glb(8); wrongLength.writeUInt32LE(5, 8);
  assert.equal(av.isBinaryGltf(wrongLength), false);
  assert.equal(av.layerPart('Eye-Open.png'), 'eyes_open');
  assert.equal(av.layerPart('folder/Mouth_O.webp'), 'mouth_round');
  assert.equal(av.layerPart('blink.png'), 'eyes_closed');
  assert.equal(av.layerPart('../../etc/passwd'), null);
  assert.equal(av.layerPart('hat.png'), null);
});

test('a picture becomes version 1 and is in use; a second upload replaces it and says which one it replaced', async () => {
  const empty = await av.avatarStatus('mira');
  assert.equal(empty.current, null);
  const one = await av.addAvatar('mira', { kind: 'picture', name: 'mira.png', data: b64(PNG) });
  assert.equal(one.previous, null);
  assert.equal(one.version.kind, 'picture');
  assert.equal(one.version.label, 'mira.png');
  assert.equal(one.status.current.id, one.version.id);
  const pic = await av.avatarPicture('mira');
  assert.equal(pic.type, 'image/png');
  assert.deepEqual(Buffer.from(pic.data, 'base64'), PNG);
  const two = await av.addAvatar('mira', { kind: 'picture', label: 'Shorter hair', data: b64(JPG) });
  assert.equal(two.previous, one.version.id);
  assert.equal(two.status.versions.length, 2);
  assert.equal(two.status.versions[0].id, two.version.id, 'newest first');
  // Undo = use the previous one again
  const back = await av.useAvatarVersion('mira', two.previous);
  assert.equal(back.previous, two.version.id);
  assert.equal(back.status.current.id, one.version.id);
  assert.equal((await av.avatarPicture('mira', two.version.id)).type, 'image/jpeg');
});

test('wrong files are refused with a plain reason', async () => {
  await assert.rejects(av.addAvatar('mira', { kind: 'picture', data: b64(Buffer.from('<svg onload=x>')) }), e => e.code === 'not_a_picture' && e.status === 415);
  await assert.rejects(av.addAvatar('mira', { kind: 'picture', data: 'not base64!' }), e => e.code === 'invalid_data');
  await assert.rejects(av.addAvatar('mira', { kind: 'picture', data: 'A'.repeat(Math.ceil(av.MAX_PICTURE_BYTES / 3) * 4 + 4) }), e => e.code === 'too_large' && e.status === 413);
  await assert.rejects(av.addAvatar('mira', { kind: 'model', name: 'x.glb', data: b64(PNG) }), e => e.code === 'not_a_model');
  await assert.rejects(av.addAvatar('mira', { kind: 'video', data: b64(PNG) }), e => e.code === 'invalid_kind');
  await assert.rejects(av.addAvatar('../x', { kind: 'picture', data: b64(PNG) }), e => e.code === 'invalid_agent');
});

test('a 3D model is kept (GLB or VRM) and has no picture', async () => {
  const r = await av.addAvatar('dex', { kind: 'model', name: 'Dex.vrm', data: b64(glb(64)) });
  assert.equal(r.version.format, 'VRM');
  assert.equal(r.version.file, 'model.vrm');
  await assert.rejects(av.avatarPicture('dex'), e => e.code === 'no_picture');
});

test('a full character model above the old 20 MB cap is kept and read back; the cap is 250 MB', async () => {
  assert.equal(av.MAX_MODEL_BYTES, 250 * 1024 * 1024);
  const big = glb(30 * 1024 * 1024);
  const r = await av.addAvatar('rio', { kind: 'model', name: 'Rio.glb', data: b64(big) });
  assert.equal(r.version.format, 'GLB');
  const back = await av.avatarModel('rio');
  assert.equal(Buffer.from(back.data, 'base64').length, big.length);
});

test('a layer set: parts named by the kit, what is missing, unknown files left out, cover picture', async () => {
  const layers = [
    { name: 'Face.png', data: b64(PNG) }, { name: 'body.png', data: b64(PNG) }, { name: 'eyes_open.png', data: b64(PNG) },
    { name: 'blink.png', data: b64(PNG) }, { name: 'mouth_closed.png', data: b64(PNG) }, { name: 'hat.png', data: b64(PNG) },
  ];
  const r = await av.addAvatar('tara', { kind: 'layers', label: 'tara-layers', layers });
  assert.deepEqual(r.version.parts, ['body', 'face', 'eyes_open', 'eyes_closed', 'mouth_closed']);
  assert.deepEqual(r.version.missing, ['mouth_half', 'mouth_open']);
  assert.equal(r.version.file, 'face.png');
  assert.equal((await av.avatarPicture('tara', undefined, 'eyes_closed')).type, 'image/png');
  await assert.rejects(av.avatarPicture('tara', undefined, 'mouth_open'), e => e.code === 'no_part');
  await assert.rejects(av.avatarPicture('tara', undefined, '../face'), e => e.code === 'invalid_part');
  await assert.rejects(av.addAvatar('tara', { kind: 'layers', layers: [{ name: 'face.jpg', data: b64(JPG) }] }), e => e.code === 'no_known_layers', 'a .jpg name is not a layer');
  await assert.rejects(av.addAvatar('tara', { kind: 'layers', layers: [{ name: 'face.png', data: b64(JPG) }] }), e => e.code === 'layer_not_transparent');
  await assert.rejects(av.addAvatar('tara', { kind: 'layers', layers: [{ name: 'face.png', data: b64(PNG) }, { name: 'head.png', data: b64(PNG) }] }), e => e.code === 'duplicate_part');
  await assert.rejects(av.addAvatar('tara', { kind: 'layers', layers: [{ name: 'face.png', data: b64(PNG), path: '/etc' }] }), e => e.code === 'invalid_layer');
});

// AVATAR-TALK-RUNTIME-01: a talking take: the pause frame, the mouth and eye cells and talk.json.
const TALK = { version: 1, fps: 24, size: [640, 1280], frames: 2, rest: 0, scale: 10, hold: 140, open: 300,
  costs: Object.fromEntries(['closed', 'mbp', 'fv', 'l', 'half', 'wide', 'round', 'open'].map(s => [s, [0, 5]])), openOf: [0, 50],
  jumpScale: 2, jump: Buffer.from([255, 0, 10, 255]).toString('base64'), at: [250, 136], cell: [140, 68], cols: 16,
  eyes: { at: [272, 98], cell: [96, 24], frames: 4, firstSeconds: 1.2, everySeconds: [2.5, 5] } };
const json = x => b64(Buffer.from(JSON.stringify(x)));
test('a talking take: its parts and talk.json are kept, talk.json is checked and saved clean', async () => {
  const layers = [{ name: 'talk_rest.webp', data: b64(PNG) }, { name: 'talk_mouths.png', data: b64(PNG) }, { name: 'talk_eyes.png', data: b64(PNG) }, { name: 'talk.json', data: json({ ...TALK, extra: 'dropped' }) }];
  const r = await av.addAvatar('tala', { kind: 'layers', label: 'take', layers });
  assert.deepEqual(r.version.parts.filter(p => p.startsWith('talk')), ['talk_rest', 'talk_mouths', 'talk_eyes', 'talk']);
  assert.equal(r.version.file, 'talk_rest.png', 'the cover is a picture, never talk.json');
  const got = await av.avatarPicture('tala', undefined, 'talk');
  assert.equal(got.type, 'application/json');
  const saved = JSON.parse(Buffer.from(got.data, 'base64').toString('utf8'));
  assert.equal(saved.extra, undefined, 'unknown fields are dropped');
  assert.deepEqual(saved.eyes, TALK.eyes);
  assert.equal(av.layerPart('talk.json'), 'talk');
  assert.equal(av.layerPart('face.json'), null, 'only talk may be JSON');
  assert.equal(av.layerPart('talk.png'), null, 'talk is never a picture');
  for (const bad of [{ ...TALK, fps: 30 }, { ...TALK, openOf: [0] }, { ...TALK, jump: 'AAAA' }, { ...TALK, at: [600, 0] }, { ...TALK, rest: 2 }, { ...TALK, eyes: { ...TALK.eyes, everySeconds: [5, 2] } }]) {
    await assert.rejects(av.addAvatar('tala', { kind: 'layers', layers: [layers[0], { name: 'talk.json', data: json(bad) }] }), e => e.code === 'invalid_talk');
  }
  await assert.rejects(av.addAvatar('tala', { kind: 'layers', layers: [{ name: 'talk.json', data: json(TALK) }] }), e => e.code === 'no_known_layers', 'talk.json alone is no avatar');
  await assert.rejects(av.addAvatar('tala', { kind: 'layers', layers: [layers[0], { name: 'talk.json', data: b64(Buffer.from('{')) }] }), e => e.code === 'invalid_talk');
});

test('remove keeps every version; forget hides one for 30 days and bring back returns it', async () => {
  const s = await av.avatarStatus('mira');
  const inUse = s.current.id;
  const removed = await av.removeAvatar('mira');
  assert.equal(removed.previous, inUse);
  assert.equal(removed.status.current, null);
  assert.equal(removed.status.versions.length, 2);
  await av.useAvatarVersion('mira', inUse);
  const f = await av.forgetAvatarVersion('mira', inUse);
  assert.equal(f.wasInUse, true);
  assert.equal(f.status.current, null);
  assert.equal(f.status.versions.length, 1);
  assert.equal(f.status.forgotten[0].id, inUse);
  await assert.rejects(av.useAvatarVersion('mira', inUse), e => e.code === 'no_version');
  const b = await av.bringBackAvatarVersion('mira', inUse);
  assert.equal(b.status.versions.length, 2);
  assert.equal(b.status.forgotten.length, 0);
  assert.equal(b.status.current, null, 'bringing back does not put it in use');
  await assert.rejects(av.useAvatarVersion('mira', '../../x'), e => e.code === 'invalid_version');
});

test('AV14: the view is saved per agent, half by default, with the previous view for undo', async () => {
  assert.equal((await av.avatarStatus('viewer')).view, 'half');
  const r = await av.setAvatarView('viewer', 'full');
  assert.equal(r.previousView, 'half');
  assert.equal(r.status.view, 'full');
  assert.equal((await av.avatarStatus('viewer')).view, 'full');
  assert.equal((await av.avatarStatus('other-agent')).view, 'half');
  await assert.rejects(() => av.setAvatarView('viewer', 'legs'), e => e.code === 'invalid_view');
});

test('AV17 (D4): the voice is saved per agent, cleared with an empty id, with the previous one for undo', async () => {
  assert.equal((await av.avatarStatus('speaker')).voice, null);
  const r = await av.setAvatarVoice('speaker', 'voice-ar_1');
  assert.equal(r.previousVoice, null);
  assert.equal((await av.avatarStatus('speaker')).voice, 'voice-ar_1');
  assert.equal((await av.avatarStatus('other-agent')).voice, null);
  assert.equal((await av.setAvatarVoice('speaker', '')).previousVoice, 'voice-ar_1');
  assert.equal((await av.avatarStatus('speaker')).voice, null);
  for (const bad of ['../x', 'a b', 42, null, 'x'.repeat(81)]) await assert.rejects(() => av.setAvatarVoice('speaker', bad), e => e.code === 'invalid_voice');
});

test('AV7 (D1): the language it speaks in is saved with the voice, kept when not given, cleared with an empty one', async () => {
  assert.equal((await av.avatarStatus('linguist')).voiceLanguage, null);
  const r = await av.setAvatarVoice('linguist', 'voice-ar_1', 'ar');
  assert.equal(r.previousLanguage, null);
  assert.equal((await av.avatarStatus('linguist')).voiceLanguage, 'ar');
  await av.setAvatarVoice('linguist', 'voice-en_2');
  assert.deepEqual([(await av.avatarStatus('linguist')).voice, (await av.avatarStatus('linguist')).voiceLanguage], ['voice-en_2', 'ar']);
  assert.equal((await av.setAvatarVoice('linguist', 'voice-en_2', 'en-GB')).previousLanguage, 'ar');
  assert.equal((await av.setAvatarVoice('linguist', 'voice-en_2', '')).previousLanguage, 'en-GB');
  assert.equal((await av.avatarStatus('linguist')).voiceLanguage, null);
  for (const bad of ['Arabic', 'a', 'ar_EG', 42, null]) await assert.rejects(() => av.setAvatarVoice('linguist', 'voice-en_2', bad), e => e.code === 'invalid_language');
});

test('AV13: hand poses are kit parts; a pose shows for a while and goes back to rest', () => {
  assert.equal(av.layerPart('wave_arm_right.webp'), 'wave_arm_right');
  assert.equal(av.layerPart('legs.webp'), 'legs');
  assert.equal(av.layerPart('think_arm_right_17.webp'), 'think_arm_right_17');
  assert.equal(av.layerPart('think_arm_right_25.webp'), null);
  assert.equal(av.layerPart('ready_arm_right.webp'), 'ready_arm_right');
  assert.equal(av.layerPart('mouth_mbp.webp'), 'mouth_mbp'); assert.equal(av.layerPart('mouth_a.webp'), 'mouth_open');
  assert.deepEqual(av.gesturesOf(['wave_arm_right', 'think_arm_left', 'body']), ['think', 'wave']);
  assert.equal(av.layerPart('wave_clip.webp'), 'wave_clip');
  assert.deepEqual(av.gesturesOf(['wave_clip', 'body']), ['wave'], 'a motion clip alone makes the gesture');
  assert.deepEqual(av.gesturesOf(['clap_clip', 'ok_clip', 'body']), ['clap', 'ok']);
  assert.equal(av.showGesture('mira', 'clap', 4).gesture, 'clap');
  assert.equal(av.showGesture('mira', 'ok', 4).gesture, 'ok');
  assert.equal(av.showGesture('mira', 'rest').gesture, null);
  assert.equal(av.showGesture('mira', 'wave', 5).gesture, 'wave');
  assert.equal(av.gestureNow('mira').gesture, 'wave');
  assert.equal(av.showGesture('mira', 'rest').gesture, null);
  assert.equal(av.gestureNow('mira').gesture, null);
  assert.throws(() => av.showGesture('mira', 'salute'), e => e.code === 'invalid_gesture');
});

test('a link planted as the avatar folder is refused', async () => {
  const agentDir = join(root, 'agents', 'linky');
  await fs.mkdir(agentDir, { recursive: true, mode: 0o700 });
  await fs.symlink(tmpdir(), join(agentDir, 'avatar'));
  await assert.rejects(av.avatarStatus('linky'), e => e.code === 'avatar_unavailable');
});

test('routes: owner only, exact bodies', async () => {
  const quiet = { log: console.log, warn: console.warn, info: console.info };
  console.log = () => {}; console.warn = () => {}; console.info = () => {};
  const { getDatabase, closeDatabase } = await import('../src/db/database.ts');
  const db = getDatabase(); await db.initialize();
  for (const [id, role] of [['av-owner', 'owner'], ['av-admin', 'admin']]) db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, ?, ?, 'x', ?, 'active')`).run(id, `${id}@example.test`, id, role);
  const { registerAuthGate } = await import('../src/auth/auth-gate.ts');
  const { agentAvatarRoutes } = await import('../src/api/routes/agent-avatar.ts');
  const { generateToken } = await import('../src/auth/jwt.ts');
  const { default: Fastify } = await import('fastify');
  const app = Fastify(); registerAuthGate(app); await app.register(agentAvatarRoutes); await app.ready();
  console.log = quiet.log; console.warn = quiet.warn; console.info = quiet.info;
  const call = (method, url, who, payload) => app.inject({ method, url, headers: who ? { authorization: `Bearer ${generateToken(who, 1)}` } : {}, ...(payload === undefined ? {} : { payload }) });
  try {
    assert.equal((await call('GET', '/api/agents/kai/avatar')).statusCode, 401);
    assert.equal((await call('GET', '/api/agents/kai/avatar', 'av-admin')).statusCode, 403);
    assert.equal((await call('GET', '/api/agents/kai/avatar', 'av-owner')).json().current, null);
    assert.equal((await call('POST', '/api/agents/kai/avatar', 'av-owner', { action: 'add', kind: 'picture', data: b64(PNG), extra: 1 })).statusCode, 400);
    assert.equal((await call('POST', '/api/agents/kai/avatar', 'av-owner', { action: 'delete_all' })).statusCode, 400);
    const added = await call('POST', '/api/agents/kai/avatar', 'av-owner', { action: 'add', kind: 'picture', name: 'kai.png', data: b64(PNG) });
    assert.equal(added.statusCode, 201, added.body);
    const bad = await call('POST', '/api/agents/kai/avatar', 'av-owner', { action: 'add', kind: 'picture', data: b64(Buffer.from('nope')) });
    assert.equal(bad.statusCode, 415);
    assert.match(bad.json().message, /PNG, JPEG and WebP/);
    const pic = await call('GET', `/api/agents/kai/avatar/picture?version=${added.json().version.id}`, 'av-owner');
    assert.equal(pic.statusCode, 200);
    assert.equal(pic.json().type, 'image/png');
    assert.equal((await call('GET', '/api/agents/kai/avatar/picture?path=/etc/passwd', 'av-owner')).statusCode, 400);
    assert.equal((await call('POST', '/api/agents/kai/avatar', 'av-admin', { action: 'remove' })).statusCode, 403);
    assert.equal((await call('POST', '/api/agents/kai/avatar', 'av-owner', { action: 'remove' })).json().status.current, null);
  } finally { await app.close(); closeDatabase(); }
});
