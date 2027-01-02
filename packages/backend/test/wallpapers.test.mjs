// Live Wallpapers: installed ones, the running one and its settings. Throwaway DB, test-only secrets, no network.
// Run: node --import tsx --test test/wallpapers.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-wallpapers-'));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.GIRRU_STORE_REPO = 'off'; // no network
process.env.GIRRU_LIVE_WALLPAPERS = 'on'; // the tests also run on Windows and Linux
process.env.GIRRU_WALLPAPER_PICTURES = 'on';
process.env.DPRO_CHAT_WORKSPACES = join(dir, 'chats');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
const quiet = { log: console.log, warn: console.warn };
console.log = () => {}; console.warn = () => {};

const { getDatabase, closeDatabase } = await import(join(backendDir, 'src/db/database.ts'));
const db = getDatabase();
await db.initialize();
const addUser = (id, role) => db.prepare(`INSERT INTO users (id, email, username, password_hash, role, status) VALUES (?, ?, ?, 'x', ?, 'active')`).run(id, `${id}@example.test`, id, role);
addUser('wp-owner', 'owner');
addUser('wp-user', 'user');
const { registerAuthGate } = await import(join(backendDir, 'src/auth/auth-gate.ts'));
const { wallpapersRoutes } = await import(join(backendDir, 'src/api/routes/wallpapers.ts'));
const { generateToken } = await import(join(backendDir, 'src/auth/jwt.ts'));
const { default: Fastify } = await import('fastify');
const app = Fastify();
registerAuthGate(app);
await app.register(wallpapersRoutes);
await app.ready();
console.log = quiet.log; console.warn = quiet.warn;
test.after(async () => { await app.close(); closeDatabase(); rmSync(dir, { recursive: true, force: true }); });
const call = (method, who, payload) => app.inject({ method, url: '/api/wallpapers', headers: who ? { authorization: `Bearer ${generateToken(who, 1)}` } : {}, payload });
const { WALLPAPER_CITY_NAMES, installedWallpapers } = await import(join(backendDir, 'src/api/routes/wallpapers.ts'));
const { WALLPAPER_CITIES } = await import(join(backendDir, '../core-ui/src/wallpapers-contract.js'));
const { dataPath } = await import(join(backendDir, 'src/config/data-root.ts'));
const add = (id, value) => { mkdirSync(join(dataPath('wallpapers'), id), { recursive: true }); writeFileSync(join(dataPath('wallpapers'), id, 'wallpaper.json'), typeof value === 'string' ? value : JSON.stringify(value)); };

test('a preview: shown at first with nothing running, off closes everything and clears the desktop, and only a Mac has it', async () => {
  assert.deepEqual((await call('GET', 'wp-owner')).json(), { wallpapers: [], worlds: [], ready: [], state: { available: true, enabled: true, on: null, settings: {} } });
  assert.equal((await call('PUT', 'wp-owner', { enabled: false })).statusCode, 200);
  const off = { wallpapers: [], worlds: [], ready: [], state: { available: true, enabled: false, on: null, settings: {} } };
  assert.deepEqual((await call('GET', 'wp-owner')).json(), off);
  for (const body of [{ on: 'a-room' }, { id: 'a-room', settings: { cat: false } }, { resume: true }]) { const r = await call('PUT', 'wp-owner', body); assert.equal(r.statusCode, 409); assert.equal(r.json().code, 'preview_off'); }
  for (const [method, url, payload] of [['POST', '/api/wallpapers/worlds', { title: 'X', style: 'voxel', room: 6 }], ['PUT', `/api/wallpapers/worlds/${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}`, { use: true }], ['PUT', '/api/wallpapers/worlds/x/step', { step: 'plan' }]])
    assert.equal((await app.inject({ method, url, payload, headers: { authorization: `Bearer ${generateToken('wp-owner', 1)}` } })).json().code, 'preview_off', url);
  assert.equal((await call('PUT', 'wp-user', { enabled: true })).statusCode, 403);
  assert.equal((await call('PUT', 'wp-owner', { enabled: 1 })).statusCode, 400);
  assert.equal((await call('PUT', 'wp-owner', { enabled: true, on: null })).statusCode, 400);
  // An agent (the MCP server marks its calls) can switch it off, never on.
  const agent = enabled => app.inject({ method: 'PUT', url: '/api/wallpapers', payload: { enabled }, headers: { authorization: `Bearer ${generateToken('wp-owner', 1)}`, 'x-girru-memory-reader': 'coding-app' } });
  const mark = join(dataPath('wallpapers'), '.on'), refused = await agent(true);
  assert.deepEqual([refused.statusCode, refused.json().code, existsSync(mark)], [403, 'owner_only', false]);
  assert.deepEqual((await call('GET', 'wp-owner')).json(), off);
  add('switch-room', { format: 1, id: 'switch-room', name: 'Switch', settings: ['cat'] });
  assert.equal((await call('PUT', 'wp-owner', { enabled: true })).json().state.enabled, true);
  assert.equal(existsSync(mark), true, 'the file server may answer');
  await call('PUT', 'wp-owner', { id: 'switch-room', settings: { cat: false } });
  assert.equal((await call('PUT', 'wp-owner', { on: 'switch-room' })).json().state.on, 'switch-room');
  assert.deepEqual((await agent(false)).json(), off); assert.equal(existsSync(mark), false);
  const again = (await call('PUT', 'wp-owner', { enabled: true })).json().state;
  assert.deepEqual([again.on, again.settings['switch-room']], [null, { cat: false }]);
  process.env.GIRRU_LIVE_WALLPAPERS = 'off';
  try {
    assert.deepEqual((await call('GET', 'wp-owner')).json(), { ...off, state: { ...off.state, available: false } });
    for (const body of [{ enabled: true }, { on: 'switch-room' }]) assert.equal((await call('PUT', 'wp-owner', body)).statusCode, 404);
    const { bundledSkillFolder } = await import(join(backendDir, 'src/services/avatar-design.ts'));
    assert.equal(await bundledSkillFolder('live-wallpaper-maker'), null); assert.ok(await bundledSkillFolder('dpro-workspace'));
  } finally { process.env.GIRRU_LIVE_WALLPAPERS = 'on'; }
  rmSync(join(dataPath('wallpapers'), 'switch-room'), { recursive: true });
  db.prepare("UPDATE user_prefs SET value='{\"enabled\":true}' WHERE user_id='wp-owner' AND key='wallpapers'").run();
});

test('wallpapers: the owner sees the good ones, runs one and changes its settings', async () => {
  assert.equal((await call('GET')).statusCode, 401);
  assert.equal((await call('GET', 'wp-user')).statusCode, 403);
  assert.deepEqual((await call('GET', 'wp-owner')).json(), { wallpapers: [], worlds: [], ready: [], state: { available: true, enabled: true, on: null, settings: {} } });
  add('a-room', { format: 1, id: 'a-room', name: 'A room', by: 'Someone', settings: ['cat', 'weather', 'other'], features: [
    { id: 'rain', group: 'window', name: 'Rain', text: 'It rains.', shot: 'shots/rain.jpg', alt: 'Rain', setting: 'weather', extra: 1 }, { id: 'sleep', group: 'pet', name: 'Cat sleeps', shot: 'shots/sleep.webp', setting: 'papers' },
    { id: 'rain', group: 'pet', name: 'Twice', shot: 'shots/a.jpg' }, { id: 'out', group: 'pet', name: 'Out', shot: '../secret.jpg' }, { id: 'bad', group: 'other', name: 'Bad', shot: 'shots/a.jpg' }] });
  add('broken', '{'); add('wrong-name', { format: 1, id: 'other', name: 'X' });
  assert.deepEqual(await installedWallpapers(), [{ id: 'a-room', name: 'A room', by: 'Someone', settings: ['weather', 'cat'], features: [
    { id: 'sleep', group: 'pet', name: 'Cat sleeps', text: '', shot: 'shots/sleep.webp', alt: '' }, { id: 'rain', group: 'window', name: 'Rain', text: 'It rains.', shot: 'shots/rain.jpg', alt: 'Rain', setting: 'weather' }], cover: false }]);
  assert.equal((await call('PUT', 'wp-user', { on: 'a-room' })).statusCode, 403);
  assert.equal((await call('PUT', 'wp-owner', { on: 'not-here' })).statusCode, 404);
  for (const bad of [{}, { on: '../x' }, { place: 'girru' }, { id: 'a-room' }, { id: 'a-room', settings: { city: 'Atlantis' } }, { id: 'a-room', settings: { cat: 1 } }, { extra: 1 }]) assert.equal((await call('PUT', 'wp-owner', bad)).statusCode, 400, JSON.stringify(bad));
  assert.equal((await call('PUT', 'wp-owner', { on: 'a-room' })).json().state.on, 'a-room');
  await call('PUT', 'wp-owner', { id: 'a-room', settings: { real: false } });
  await call('PUT', 'wp-owner', { id: 'a-room', settings: { time: 'day' } });
  assert.deepEqual((await call('GET', 'wp-owner')).json().state, { available: true, enabled: true, on: 'a-room', settings: { 'a-room': { real: false, time: 'day' } } });
  assert.equal((await call('PUT', 'wp-owner', { on: null })).json().state.on, null);
});
test('the page and the server know the same cities', () => assert.deepEqual([...WALLPAPER_CITY_NAMES].sort(), Object.keys(WALLPAPER_CITIES).sort()));

const ONE = '01234567-89ab-4cde-8f01-23456789abcd', TWO = '11234567-89ab-4cde-8f01-23456789abcd';
const send = (method, path, who, payload) => app.inject({ method, url: `/api/wallpapers/worlds${path}`, headers: { authorization: `Bearer ${generateToken(who, 1)}` }, payload });
const JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64'), view = { position: [0, 2, 8], target: [0, 1, 0] };
const contract = await import(join(backendDir, '../core-ui/src/wallpapers-contract.js'));

test('a new one needs the owner, known words and GenVR on this computer', async () => {
  const spec = { title: 'Hills', style: 'realistic', sizeTier: 'compact' };
  assert.equal((await send('POST', '', 'wp-user', spec)).statusCode, 403);
  for (const bad of [{}, { ...spec, title: ' ' }, { ...spec, style: '' }, { ...spec, sizeTier: 1 }, { title: 'x', style: 'realistic', starter: 'valley' }, { ...spec, from: ONE }, { ...spec, room: 6 }, { title: 'x', style: 'voxel', room: 2 }, { title: 'x', style: 'voxel', room: 4.5 }, { title: 'x', from: '../x' }, { ...spec, settings: { me: 1 } }, { ...spec, extra: 1 }]) assert.equal((await send('POST', '', 'wp-owner', bad)).statusCode, 400, JSON.stringify(bad));
  const none = await send('POST', '', 'wp-owner', spec); assert.equal(none.statusCode, 409); assert.equal(none.json().code, 'genvr_unavailable');
});

test('Use it copies the saved world with its view and picture; only its owner sees and changes it', async () => {
  await db.exec('CREATE TABLE IF NOT EXISTS genvr_projects (user_id TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, document TEXT NOT NULL, revision INTEGER NOT NULL, updated_at TEXT, PRIMARY KEY(user_id,id))');
  const doc = JSON.stringify({ world: { style: { base: 'realistic' }, secretless: true }, terrainChunks: [1], assets: [], history: ['private'] });
  const work = db.prepare('INSERT INTO genvr_projects(user_id,id,title,document,revision) VALUES(?,?,?,?,1)'); work.run('wp-owner', ONE, 'Quiet hills', doc); work.run('wp-owner', TWO, 'A game', doc);
  db.prepare("INSERT INTO genvr_wallpapers(user_id,project_id,what) VALUES('wp-owner',?,'world')").run(ONE);
  assert.deepEqual((await call('GET', 'wp-owner')).json().worlds, [{ id: ONE, title: 'Quiet hills', what: 'world', style: 'realistic', updatedAt: null, ready: false, steps: { now: 'plan', done: [] }, places: [] }]);
  // Its settings can be chosen before it was used; it still cannot run.
  const early = await call('PUT', 'wp-owner', { id: ONE, settings: { time: 'built', real: false } }); assert.equal(early.statusCode, 200); assert.deepEqual(early.json().state.settings[ONE], { time: 'built', real: false });
  assert.equal((await call('PUT', 'wp-owner', { on: ONE })).statusCode, 404); assert.equal((await call('PUT', 'wp-owner', { id: TWO, settings: { me: true } })).statusCode, 404);
  await call('PUT', 'wp-owner', { id: ONE, settings: { time: 'night', real: true } });
  assert.equal((await send('PUT', `/${ONE}`, 'wp-user', { use: true })).statusCode, 403);
  assert.equal((await send('PUT', `/${TWO}`, 'wp-owner', { use: true })).statusCode, 404, 'a game is not a wallpaper');
  for (const bad of [{}, { use: false }, { use: true, view: { position: [0, 0, 0] } }, { use: true, view: { position: [0, 0, 0], target: [0, 0, 0] } }, { use: true, view: { ...view, fov: 200 } }, { use: true, settings: { view: 'spins' } }, { use: true, extra: 1 }]) assert.equal((await send('PUT', `/${ONE}`, 'wp-owner', bad)).statusCode, 400, JSON.stringify(bad));
  assert.equal((await send('PUT', `/${ONE}`, 'wp-owner', { use: true, view, picture: 'data:image/jpeg;base64,aGVsbG8=' })).statusCode, 415);
  const used = await send('PUT', `/${ONE}`, 'wp-owner', { use: true, view, picture: JPEG, settings: { view: 'turns', me: true, depth: 'pointer', frame: true } }), v = used.json();
  assert.equal(used.statusCode, 200); assert.equal(v.state.on, ONE); assert.deepEqual(v.state.settings[ONE], { time: 'night', real: true, view: 'turns', me: true, depth: 'pointer', frame: true });
  for (const settings of [{ depth: 'head' }, { frame: 'yes' }]) assert.equal((await send('PUT', `/${ONE}`, 'wp-owner', { use: true, settings })).statusCode, 400);
  const paper = v.wallpapers.find(w => w.id === ONE); assert.equal(paper.world, true); assert.equal(paper.cover, true); assert.equal(paper.name, 'Quiet hills'); assert.equal(v.worlds[0].ready, true);
  const kept = JSON.parse(readFileSync(join(dataPath('wallpapers'), ONE, 'world.json'), 'utf8')); assert.deepEqual(kept.view, view); assert.deepEqual(kept.terrainChunks, [1]); assert.ok(!('history' in kept));
  const again = (await send('PUT', `/${ONE}`, 'wp-owner', { use: true })).json(); assert.notEqual(again.wallpapers.find(w => w.id === ONE).version, paper.version, 'the desktop loads the new copy');
  assert.deepEqual(JSON.parse(readFileSync(join(dataPath('wallpapers'), ONE, 'world.json'), 'utf8')).view, view, 'without a view the last one stays');
  for (const bad of [{}, { step: 'paint' }, { step: 'build', use: true }]) assert.equal((await send('PUT', `/${ONE}/step`, 'wp-owner', bad)).statusCode, 400);
  assert.equal((await send('PUT', `/${ONE}/step`, 'wp-user', { step: 'build' })).statusCode, 403);
  assert.equal((await send('PUT', `/${TWO}/step`, 'wp-owner', { step: 'build' })).statusCode, 404, 'a game has no steps');
  const stepped = async step => (await send('PUT', `/${ONE}/step`, 'wp-owner', { step })).json().worlds[0].steps;
  assert.deepEqual(await stepped('build'), { now: 'build', done: ['plan'] });
  assert.deepEqual(await stepped('agents'), { now: 'agents', done: ['plan', 'build'] }, 'movement was jumped over, so it is not done');
  assert.deepEqual(await stepped('plan'), { now: 'plan', done: ['plan', 'build'] }, 'going back loses nothing');
  const shown = contract.wallpapersResponse(200, again); assert.equal(shown.wallpapers.find(w => w.id === ONE).world, true); assert.equal(shown.state.settings[ONE].view, 'turns'); assert.equal(shown.worlds.length, 1);
  db.prepare("UPDATE genvr_wallpapers SET user_id='someone' WHERE project_id=?").run(ONE);
  const gone = (await call('GET', 'wp-owner')).json(); assert.ok(!gone.wallpapers.some(w => w.id === ONE)); assert.equal(gone.state.on, null);
});

test('an own world itself becomes a wallpaper; nothing in it changes and only its owner can do it', async () => {
  const GAME = '51234567-89ab-4cde-8f01-23456789abcd', FILM = '61234567-89ab-4cde-8f01-23456789abcd', doc = JSON.stringify({ kind: 'game', world: { style: { base: 'voxel' } } });
  const insert = db.prepare('INSERT INTO genvr_projects(user_id,id,title,document,revision) VALUES(?,?,?,?,4)'); insert.run('wp-owner', GAME, 'Harbour', doc); insert.run('wp-owner', FILM, 'Film', JSON.stringify({ kind: 'film', world: { style: { base: 'voxel' } } }));
  for (const [who, body, code] of [['wp-user', { world: GAME }, 403], ['wp-owner', { world: FILM }, 404], ['wp-owner', { world: '../x' }, 400], ['wp-owner', { world: '71234567-89ab-4cde-8f01-23456789abcd' }, 404]]) assert.equal((await send('POST', '', who, body)).statusCode, code, JSON.stringify(body));
  for (let i = 0; i < 2; i++) { const made = await send('POST', '', 'wp-owner', { world: GAME }); assert.equal(made.statusCode, 201); assert.deepEqual([made.json().world.id, made.json().world.steps, made.json().world.places], [GAME, { now: 'build', done: ['plan'] }, []]); }
  assert.deepEqual({ ...db.prepare('SELECT document,revision FROM genvr_projects WHERE id=?').get(GAME) }, { document: doc, revision: 4 });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM genvr_wallpapers WHERE project_id=?').get(GAME).n, 1);
  db.prepare('DELETE FROM genvr_wallpapers WHERE project_id=?').run(GAME); db.prepare('DELETE FROM genvr_projects WHERE id IN (?,?)').run(GAME, FILM);
});

test('a copy of an own world is a new world; the first one stays as it was', async () => {
  const { createWallpaperWorld, wallpaperWorlds } = await import(join(backendDir, 'src/services/wallpaper-worlds.ts'));
  const NEW = '21234567-89ab-4cde-8f01-23456789abcd', FILM = '31234567-89ab-4cde-8f01-23456789abcd', asked = [];
  // Stands in for GenVR, which is not part of the tests: an empty work with its own id.
  const maker = async () => ({ FILM_LOOKS: [], createWork: input => { asked.push(input); return { id: NEW, title: input.title, kind: input.kind, world: { experienceId: 'exp-new', sizeTier: input.sizeTier, style: { base: input.style } }, terrainChunks: [], assets: [] }; } });
  const insert = db.prepare('INSERT INTO genvr_projects(user_id,id,title,document,revision) VALUES(?,?,?,?,3)'), SOURCE = '41234567-89ab-4cde-8f01-23456789abcd';
  const source = JSON.stringify({ kind: 'game', world: { experienceId: 'exp-old', sizeTier: 'medium', style: { base: 'voxel' }, weather: 'rain' }, terrainChunks: [7, 8], assets: [{ id: 'tree' }], madeMoves: ['wave'], history: ['private'] });
  insert.run('wp-owner', SOURCE, 'My game', source); insert.run('wp-owner', FILM, 'My film', JSON.stringify({ kind: 'film', world: { style: { base: 'voxel' } } }));
  const missing = from => createWallpaperWorld('wp-owner', { title: 'x', from }, maker);
  await assert.rejects(missing(FILM), { status: 404 }); await assert.rejects(missing(NEW), { status: 404 });
  await assert.rejects(createWallpaperWorld('wp-user', { title: 'x', from: SOURCE }, maker), { status: 404 }, 'nobody copies the world of another person');
  assert.equal(asked.length, 0);
  const made = await createWallpaperWorld('wp-owner', { title: 'My wallpaper', from: SOURCE }, maker);
  assert.deepEqual([made.id, made.title, made.style, made.ready], [NEW, 'My wallpaper', 'voxel', false]);
  assert.deepEqual(made.steps, { now: 'build', done: ['plan'] }, 'a copy is built already');
  assert.ok(!('room' in asked[0]));
  assert.deepEqual([asked[0].style, asked[0].sizeTier, asked[0].starter], ['voxel', 'medium', 'empty']);
  const read = id => db.prepare('SELECT title,document,revision FROM genvr_projects WHERE id=?').get(id), copy = JSON.parse(read(NEW).document);
  assert.equal(copy.world.experienceId, 'exp-new', 'its own identity'); assert.equal(copy.world.weather, 'rain');
  assert.deepEqual([copy.terrainChunks, copy.assets, copy.madeMoves], [[7, 8], [{ id: 'tree' }], ['wave']]); assert.ok(!('history' in copy));
  assert.deepEqual({ ...read(SOURCE) }, { title: 'My game', document: source, revision: 3 });
  const marked = (await wallpaperWorlds('wp-owner')).map(w => w.id); assert.ok(marked.includes(NEW)); assert.ok(!marked.includes(SOURCE));
});

test('a room asks GenVR for an empty world with a white room of this size', async () => {
  const { createWallpaperWorld, wallpaperWorlds } = await import(join(backendDir, 'src/services/wallpaper-worlds.ts')), ROOM = '51234567-89ab-4cde-8f01-23456789abcd'; let asked;
  const maker = async () => ({ FILM_LOOKS: [], createWork: input => { asked = input; return { id: ROOM, title: input.title, kind: 'game', world: { style: { base: input.style } } }; } });
  const made = await createWallpaperWorld('wp-owner', { title: 'Den', style: 'voxel', room: 6 }, maker);
  assert.deepEqual([asked.style, asked.starter, asked.sizeTier, asked.room], ['voxel', 'empty', 'compact', { size: 6 }]);
  assert.equal(made.what, 'room'); assert.equal((await wallpaperWorlds('wp-owner')).find(w => w.id === ROOM).what, 'room');
});

test('Girru remembers to go on with a new wallpaper after its restart', async () => {
  assert.equal((await call('PUT', 'wp-owner', { resume: 'yes' })).statusCode, 400);
  assert.equal((await call('PUT', 'wp-owner', { resume: true })).json().state.resume, true);
  assert.equal(contract.wallpapersResponse(200, (await call('GET', 'wp-owner')).json()).state.resume, true);
  assert.ok(!('resume' in (await call('PUT', 'wp-owner', { resume: false })).json().state));
});

test('wallpaper_step is offered only to the agent of the owner\'s chat beside a wallpaper, and moves the row', async () => {
  const { wallpaperOfChat, wallpaperMakerSync } = await import(join(backendDir, 'src/services/wallpaper-worlds.ts'));
  const { wallpaperStepTool } = await import(join(backendDir, 'src/tools/wallpaper-step.ts'));
  const { createAgentToolsRegistry } = await import(join(backendDir, 'src/tools/index.ts'));
  await db.exec('CREATE TABLE IF NOT EXISTS genvr_worlds (user_id TEXT NOT NULL, project_id TEXT NOT NULL, folder TEXT NOT NULL, chat_project_id TEXT, agent_id TEXT, updated_at TEXT, chat_conversation_id TEXT, PRIMARY KEY(user_id,project_id))');
  db.prepare("INSERT OR IGNORE INTO genvr_wallpapers(user_id,project_id,what) VALUES('wp-owner','step-world','room')").run();
  db.prepare("INSERT INTO agents_config(id,name) VALUES('wp-agent','Builder')").run();
  const chat = (id, project) => { db.prepare("INSERT INTO chat_sessions(id,user_id,title,model,agent_id) VALUES(?,'wp-owner','x','m','wp-agent')").run(id); db.prepare("INSERT INTO genvr_worlds(user_id,project_id,folder,chat_conversation_id) VALUES('wp-owner',?,?,?)").run(project, project, id); };
  chat('chat-wall', 'step-world'); chat('chat-game', 'a-game');
  const ctx = (sessionId, more = {}) => ({ userId: 'wp-owner', agentId: 'wp-agent', sessionId, chatPlan: true, ...more });
  assert.equal(await wallpaperOfChat(ctx('chat-wall')), 'step-world'); assert.equal(wallpaperMakerSync(ctx('chat-wall')), true);
  for (const c of [ctx('chat-game'), ctx('chat-wall', { agentId: 'other' }), ctx('chat-wall', { userId: 'wp-user' }), ctx('chat-wall', { taskId: 't' }), ctx('chat-wall', { chatPlan: false })]) {
    assert.equal(await wallpaperOfChat(c), null); assert.equal((await wallpaperStepTool.execute({ step: 'build' }, c)).error, 'not here');
  }
  const has = async c => (await createAgentToolsRegistry(c)).getAll().some(t => t.name === 'wallpaper_step');
  assert.equal(await has(ctx('chat-wall')), true); assert.equal(await has(ctx('chat-game')), false);
  assert.match((await wallpaperStepTool.execute({}, ctx('chat-wall'))).content[0].text, /Open step: plan\. Done: none/);
  assert.match((await wallpaperStepTool.execute({ step: 'build' }, ctx('chat-wall'))).content[0].text, /Open step: build\. Done: plan/);
  assert.equal((await wallpaperStepTool.execute({ step: 'paint' }, ctx('chat-wall'))).error, 'bad step');
});

test('wallpaper_places keeps the places of the agents, only from the chat beside the wallpaper', async () => {
  const { wallpaperPlacesTool: tool } = await import(join(backendDir, 'src/tools/wallpaper-places.ts'));
  const { createAgentToolsRegistry } = await import(join(backendDir, 'src/tools/index.ts'));
  const { wallpaperPlaces } = await import(join(backendDir, 'src/services/wallpaper-worlds.ts'));
  const ctx = sessionId => ({ userId: 'wp-owner', agentId: 'wp-agent', sessionId, chatPlan: true });
  const has = async c => (await createAgentToolsRegistry(c)).getAll().some(t => t.name === 'wallpaper_places');
  assert.equal(await has(ctx('chat-wall')), true); assert.equal(await has(ctx('chat-game')), false);
  const home = { kind: 'home', at: [0.5, 0.6], depth: 3.6, high: 0.2 }, sit = { kind: 'sit', at: [0.8, 0.7], depth: 0 };
  assert.equal((await tool.execute({ places: [sit] }, ctx('chat-game'))).error, 'not here');
  assert.match((await tool.execute({}, ctx('chat-wall'))).content[0].text, /No places yet/);
  assert.match((await tool.execute({ places: [home, sit] }, ctx('chat-wall'))).content[0].text, /1\. home at 0\.5, 0\.6, depth 3\.6, free height 0\.2\n2\. sit/);
  for (const places of ['x', [{ ...sit, kind: 'fly' }], [{ ...sit, at: [2, 0] }], [{ ...sit, at: [0.1] }], [{ ...sit, depth: 9 }], [{ ...sit, high: 0.2 }], [{ kind: 'bin', at: [0, 0], depth: 1 }, { kind: 'bin', at: [0, 0], depth: 1 }], Array(13).fill(sit)])
    assert.equal((await tool.execute({ places }, ctx('chat-wall'))).error, 'invalid_places', JSON.stringify(places));
  assert.deepEqual(await wallpaperPlaces('wp-owner', 'step-world'), [home, sit]);
  await assert.rejects(wallpaperPlaces('wp-user', 'step-world'));
});

test('the chat beside a wallpaper loads its skill with guide_read, not from a file in the world\'s folder', async () => {
  const { wallpaperChat, MAKER_SKILL } = await import(join(backendDir, 'src/services/wallpaper-worlds.ts'));
  const { chatSkillNote } = await import(join(backendDir, 'src/services/avatar-design.ts'));
  const { createAgentToolsRegistry } = await import(join(backendDir, 'src/tools/index.ts'));
  await wallpaperChat('wp-owner', 'step-world', 'chat-wall');
  assert.equal(db.prepare("SELECT skill FROM chat_sessions WHERE id='chat-wall'").get().skill, MAKER_SKILL);
  const note = chatSkillNote({ skill: MAKER_SKILL, title: 'x', projectId: 'p' });
  assert.match(note, /guide_read/); assert.doesNotMatch(note, /SKILL\.md/);
  const ctx = (sessionId, more = {}) => ({ userId: 'wp-owner', agentId: 'wp-agent', sessionId, chatPlan: true, ...more });
  const tool = (await createAgentToolsRegistry(ctx('chat-wall'))).getAll().find(t => t.name === 'guide_read'); assert.ok(tool);
  const own = await tool.execute({ name: MAKER_SKILL }, ctx('chat-wall'));
  assert.ok(!own.error); assert.match(own.content[0].text, /wallpaper_step/); assert.doesNotMatch(own.content[0].text, /^---$/m);
  for (const [name, c] of [[MAKER_SKILL, ctx('chat-game')], ['avatar-designer', ctx('chat-wall')], ['../avatar-designer', ctx('chat-wall')], [MAKER_SKILL, ctx('chat-wall', { userId: 'wp-user' })], [MAKER_SKILL, ctx('chat-wall', { agentId: 'other' })]]) assert.ok((await tool.execute({ name }, c)).error, name);
});

test('the small people are dark characters: the one an agent wears, else one nobody else has', async () => {
  const { castCharacters } = await import(join(backendDir, 'src/services/wallpaper-worlds.ts'));
  const { agents, me } = castCharacters([null, 'dark-wardrobe/c88', null, 'midnight/c7']);
  assert.equal(agents[1], 'dark-wardrobe/c88'); assert.equal(agents[3], 'midnight/c7');
  assert.equal(new Set([...agents, me]).size, 5); assert.ok([...agents, me].every(c => /^(dark-wardrobe|midnight)\/c\d{1,2}$/.test(c)));
  const kept = JSON.parse(readFileSync(join(dataPath('wallpapers'), ONE, 'world.json'), 'utf8'));
  assert.match(kept.me.character, /^dark-wardrobe\/c\d\d$/); assert.ok(kept.people.every(p => p.character));
});
