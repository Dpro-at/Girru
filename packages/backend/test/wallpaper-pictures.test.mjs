// Pictures for a live wallpaper: cutting, layers in the frame of the scene, sheets, and who may ask for them. Throwaway DB, no Codex, no network.
// Run: node --import tsx --test test/wallpaper-pictures.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const backendDir = process.cwd();
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ap-wallpaper-pictures-')));
mkdirSync(join(dir, '.data'), { recursive: true });
process.chdir(dir);
process.env.HOME = dir;
process.env.GIRRU_LIVE_WALLPAPERS = 'on'; process.env.GIRRU_WALLPAPER_PICTURES = 'on';
process.env.DPRO_CHAT_WORKSPACES = join(dir, 'chats');
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = randomBytes(64).toString('hex'); // throwaway, test only
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); // throwaway, test only
const load = file => import(join(backendDir, file));
const { getDatabase, closeDatabase } = await load('src/db/database.ts');
const db = getDatabase(); const quiet = console.log; console.log = () => {}; await db.initialize(); console.log = quiet;
test.after(() => { closeDatabase(); rmSync(dir, { recursive: true, force: true }); });
db.prepare("INSERT INTO users (id, email, username, password_hash, role, status) VALUES ('wp-owner', 'o@example.test', 'o', 'x', 'owner', 'active')").run();
db.prepare("INSERT INTO user_prefs(user_id,key,value) VALUES('wp-owner','wallpapers','{\"enabled\":true}')").run(); // the preview is on
db.prepare("INSERT INTO agents_config(id,name) VALUES('wp-agent','Builder')").run();
await db.exec('CREATE TABLE IF NOT EXISTS genvr_worlds (user_id TEXT NOT NULL, project_id TEXT NOT NULL, folder TEXT NOT NULL, chat_project_id TEXT, agent_id TEXT, updated_at TEXT, chat_conversation_id TEXT, PRIMARY KEY(user_id,project_id))');
const worlds = await load('src/services/wallpaper-worlds.ts'); await worlds.wallpaperWorlds('wp-owner');
const world = join(dir, 'world'); mkdirSync(world);
db.prepare("INSERT INTO genvr_wallpapers(user_id,project_id,what) VALUES('wp-owner','w','room')").run();
for (const [id, project] of [['chat-wall', 'w'], ['chat-game', 'g']]) { db.prepare("INSERT INTO chat_sessions(id,user_id,title,model,agent_id) VALUES(?,'wp-owner','x','m','wp-agent')").run(id); db.prepare("INSERT INTO genvr_worlds(user_id,project_id,folder,chat_conversation_id) VALUES('wp-owner',?,?,?)").run(project, world, id); }
const cutter = await load('src/services/picture-cut.ts'), pictures = await load('src/services/wallpaper-pictures.ts');
const { readPng, writePng, keyFor, removeKey, clearShine, clearRim, clearPatches, resized, extent, sheet, smaller } = cutter, { makeWallpaperPicture, drawingsSheet, pictureOrder, pictureLine } = pictures;

const W = 160, H = 90, at = { userId: 'wp-owner', projectId: 'w', sessionId: 'chat-wall' }, signal = new AbortController().signal;
/** A flat picture with boxes [left, top, width, height, colour] in points. */
const draw = (ground, boxes = [], w = W, h = H) => { const data = Buffer.alloc(w * h * 4); const put = (x, y, c) => data.set([...c, 255], (y * w + x) * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) put(x, y, ground); for (const [l, t, bw, bh, c] of boxes) for (let y = t; y < t + bh; y++) for (let x = l; x < l + bw; x++) put(x, y, c); return { width: w, height: h, data }; };
const MAGENTA = [255, 0, 255], GREEN = [0, 255, 0], WOOD = [120, 80, 40];

test('PNG comes back as it was, with and without transparent points; other files are refused', () => {
  const noise = { width: 37, height: 23, data: randomBytes(37 * 23 * 4) }; for (let i = 3; i < noise.data.length; i += 4) noise.data[i] = Math.max(1, noise.data[i]);
  assert.ok(readPng(writePng(noise)).data.equals(noise.data)); const flat = draw(WOOD); const file = writePng(flat); assert.equal(file[25], 2); assert.ok(readPng(file).data.equals(flat.data));
  assert.throws(() => readPng(Buffer.from('not a picture, not a picture, not a picture')), /not a PNG/); assert.throws(() => readPng(file.subarray(0, 60)));
  const wide = Buffer.from(file); wide.writeUInt32BE(90000, 16); assert.throws(() => readPng(wide), /at most/);
});
test('the flat colour goes, the thing stays; a purple scene is cut with green', () => {
  assert.equal(keyFor(draw([90, 20, 140])), 'green'); assert.equal(keyFor(draw([20, 90, 80])), 'magenta');
  for (const [name, colour] of [['magenta', MAGENTA], ['green', GREEN]]) { const p = draw(colour, [[40, 30, 20, 30, WOOD]]); assert.ok(Math.abs(removeKey(p, name) - (1 - 600 / (W * H))) < 1e-9); assert.deepEqual(extent(p), [40 / W, 30 / H, 20 / W, 30 / H]); assert.deepEqual([...p.data.subarray((40 * W + 45) * 4, (40 * W + 45) * 4 + 4)], [...WOOD, 255]); }
  const small = smaller(draw(WOOD), 0.5); assert.deepEqual([small.width, small.height, ...small.data.subarray(0, 4)], [80, 45, ...WOOD, 255]);
});
test('wood that turned wine red beside an opening gets its own colour back; wood far away and other colours stay', () => {
  const p = draw(WOOD, [[60, 30, 40, 30, MAGENTA], [56, 30, 4, 30, [150, 80, 70]], [100, 30, 4, 30, [70, 90, 150]]]); removeKey(p, 'magenta'); const point = (x, y) => [...p.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)];
  const blue = point(102, 45); clearShine(p); const [r, g, b] = point(57, 45); assert.equal(g, 80); assert.ok(Math.abs((g - b) / (r - g) - 1) < 0.1, `${r} ${g} ${b}`);
  assert.deepEqual(point(5, 5), WOOD); assert.deepEqual(point(102, 45), blue); assert.equal(p.data[(45 * W + 80) * 4 + 3], 0, 'the opening stays empty');
});
test('the rim of a loose thing is not pinker than the thing itself; a pink thing stays pink', () => {
  const p = draw(MAGENTA, [[20, 20, 40, 40, [190, 110, 90]], [23, 23, 34, 34, WOOD], [90, 20, 40, 40, [230, 120, 150]]]); removeKey(p, 'magenta'); const point = (x, y) => [...p.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)], pink = point(110, 40), before = point(91, 40);
  clearRim(p); const [r, g, b] = point(21, 40); assert.ok((r + b) / 2 - g <= 3, `${r} ${g} ${b}`); assert.deepEqual(point(40, 40), WOOD); assert.deepEqual(point(110, 40), pink); point(91, 40).forEach((n, k) => assert.ok(Math.abs(n - before[k]) <= 12, `${before} became ${point(91, 40)}`));
});
test('a thin lock that is pink all the way through takes the colour of the figure; a pink cushion stays', () => {
  const brown = [96, 60, 35], lock = [184, 86, 79], cushion = [210, 105, 95], p = draw(MAGENTA, [[50, 10, 50, 70, brown], [44, 40, 6, 3, lock], [110, 20, 48, 48, cushion]]);
  removeKey(p, 'magenta'); const at = (x, y) => [...p.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)], middle = at(134, 44), hair = at(75, 40); clearPatches(p);
  const [r, g, b] = at(47, 41); assert.ok(b < g * 0.72, `${r} ${g} ${b}`); assert.deepEqual(at(134, 44), middle); assert.deepEqual(at(113, 44).map(n => n > 60), [true, true, true]); assert.deepEqual(at(75, 40), hair);
});
test('a drawing that came back one point smaller still fits the sheet', () => { const p = resized(draw(WOOD, [], 159, 89), W, H); assert.equal(p.width, W); assert.equal(p.data.length, W * H * 4); assert.deepEqual([...p.data.subarray(0, 4)], [...WOOD, 255]); assert.deepEqual([...p.data.subarray(-4)], [...WOOD, 255]); });
test('a sheet cuts every drawing at the same place', () => {
  const list = [10, 14, 18].map(x => { const p = draw(MAGENTA, [[x, 20, 10, 40, WOOD]]); removeKey(p, 'magenta'); return p; });
  const made = sheet(list, [10 / W, 20 / H, 18 / W, 40 / H]); assert.equal(made.columns * made.rows >= 3, true); assert.equal(made.picture.width, made.columns * 18); assert.equal(made.picture.height, made.rows * 40);
  assert.throws(() => sheet([draw(WOOD), draw(WOOD, [], 80, 45)], [0, 0, 1, 1]), /same size/);
});

let next, asked;
const make = async (prompt, files) => { asked = { prompt, files }; return writePng(next); };
const order = (kind, name, picture, like) => { next = picture; return makeWallpaperPicture(at, { kind, name, words: 'a quiet attic', like }, signal, make); };
test('scene first, then its layers: each keeps its spot of the scene', async () => {
  await assert.rejects(order('room', 'room', draw(WOOD)), /scene first/); await assert.rejects(order('room', 'room', draw(WOOD), ['nothing']), /There are: none yet/);
  const scene = await order('scene', 'attic', draw([20, 90, 80])); assert.equal(asked.files.length, 1); assert.match(asked.prompt, /only the guide for the camera/); assert.equal(scene.file, join(world, 'pictures', 'attic.png')); assert.ok(existsSync(scene.file));
  await assert.rejects(order('room', 'room', draw(WOOD), ['attic']), /window did not come back empty/);
  const room = await order('room', 'room', draw(WOOD, [[60, 10, 40, 30, MAGENTA]]), ['attic']); assert.deepEqual(room.window, [60 / W, 10 / H, 40 / W, 30 / H]); assert.match(asked.prompt, /#FF00FF/); assert.equal(readPng(readFileSync(room.file)).data[(20 * W + 70) * 4 + 3], 0); assert.match(pictureLine(room), /as "room"/);
  const view = await order('view', 'town', draw([30, 40, 90]), ['attic']); const [l, t, w, h] = view.box; assert.ok(l < 60 / W && t < 10 / H && l + w > 100 / W && t + h > 40 / H); const size = readPng(readFileSync(view.file)); assert.ok(Math.abs(size.width / size.height - w * 16 / (h * 9)) < 0.06); assert.match(pictureLine(view), /depth: 7/);
  const pet = await order('piece', 'rabbit', draw(MAGENTA, [[100, 60, 20, 20, WOOD]]), ['attic']); assert.ok(pet.box[0] <= 100 / W && pet.box[0] + pet.box[2] >= 120 / W && pet.box[1] + pet.box[3] >= 80 / H && pet.box[2] < 0.2);
  await assert.rejects(order('piece', 'all', draw(WOOD), ['attic']), /ground around it/); await assert.rejects(order('scene', 'tall', draw(WOOD, [], 90, 90)), /not 16:9/);
  for (const [name, x] of [['girl-1', 20], ['girl-2', 24]]) await order('drawing', name, draw(MAGENTA, [[x, 30, 20, 50, WOOD]]), [name === 'girl-1' ? 'attic' : 'girl-1']);
  const girl = await drawingsSheet(at, 'girl', ['girl-1', 'girl-2']); assert.equal(girl.drawings, 2); assert.ok(girl.box[0] <= 20 / W && girl.box[0] + girl.box[2] >= 44 / W); assert.match(pictureLine(girl), /columns: \d+, rows: \d+/);
  await assert.rejects(drawingsSheet(at, 'x', ['attic']), /not a drawing/);
  assert.deepEqual((await pictures.wallpaperPictures(at)).map(p => p.name), ['attic', 'room', 'town', 'rabbit', 'girl-1', 'girl-2', 'girl']);
});
test('names and folders stay inside the world', async () => {
  for (const name of ['../x', 'A', 'a/b', '', '-a']) await assert.rejects(order('scene', name, draw(WOOD)), /small letters/);
  await assert.rejects(makeWallpaperPicture(at, { kind: 'photo', name: 'a', words: 'x' }, signal, make), /kind must be/);
  const other = join(dir, 'other'), out = join(dir, 'outside'); mkdirSync(other); mkdirSync(out); symlinkSync(out, join(other, 'pictures')); db.prepare("INSERT INTO genvr_worlds(user_id,project_id,folder) VALUES('wp-owner','link',?)").run(other);
  await assert.rejects(pictures.picturesFolder('wp-owner', 'link'), /leads out/); await assert.rejects(pictures.picturesFolder('someone', 'w'), /no folder/);
  assert.match(pictureOrder('drawing', 'x', 'green', false, 1), /#00FF00/);
});
test('only the agent of the wallpaper chat is offered the tools, and every picture waits for the owner', async () => {
  const { createAgentToolsRegistry } = await load('src/tools/index.ts'), { approvalCategory } = await load('src/tools/approvals.ts'), { withChatRun } = await load('src/services/chat-run-context.ts');
  const { wallpaperPictureMakeTool: maker, wallpaperPicturesTool: shower } = await load('src/tools/wallpaper-pictures.ts');
  const ctx = (sessionId, more = {}) => ({ userId: 'wp-owner', agentId: 'wp-agent', sessionId, chatPlan: true, ...more });
  const has = async c => (await createAgentToolsRegistry(c)).getAll().map(t => t.name).filter(n => n.startsWith('wallpaper_picture')).sort();
  assert.deepEqual(await has(ctx('chat-wall')), ['wallpaper_picture_make', 'wallpaper_pictures']);
  for (const c of [ctx('chat-game'), ctx('chat-wall', { agentId: 'other' }), ctx('chat-wall', { taskId: 't' })]) { assert.deepEqual(await has(c), []); assert.equal((await maker.execute({ kind: 'scene', name: 'a', words: 'x' }, c)).error, 'not here'); assert.equal((await shower.execute({ operation: 'list' }, c)).error, 'not here'); }
  assert.equal(approvalCategory(maker), 'other'); assert.equal(approvalCategory(shower), null);
  const shown = [], r = await withChatRun({ reviewTools: false, images: l => shown.push(...l) }, () => shower.execute({ operation: 'show', pictures: ['attic', 'room'] }, ctx('chat-wall'))); assert.ok(!r.error, r.content[0].text); assert.deepEqual(shown.map(i => i.name), ['attic.png', 'room.png']);
  assert.equal((await shower.execute({ operation: 'show', pictures: ['nope'] }, ctx('chat-wall'))).error, 'no reply');
});

test('a session started from the wallpaper chat gets the pictures themselves; other chats and unknown names are refused', async () => {
  const before = globalThis.fetch; process.env.OLLAMA_URL = 'http://127.0.0.1:11434';
  globalThis.fetch = async url => String(url).startsWith('http://127.0.0.1:11434') ? new Response(JSON.stringify({ message: { role: 'assistant', content: 'A plan.' }, done: true })) : new Response('{}', { status: 404 });
  try {
    db.prepare('UPDATE agents_config SET is_primary=0').run(); db.prepare("UPDATE agents_config SET is_primary=1 WHERE id='wp-agent'").run();
    db.prepare("INSERT INTO agents_config(id,name,is_primary,provider,model) VALUES('wp-painter','Painter',0,'ollama','qwen3:4b')").run();
    const { sessionStartTool: start } = await load('src/tools/tasks/sessions.ts'), { chatRuns } = await load('src/services/chat-runs.ts');
    const ctx = sessionId => ({ workspaceDir: dir, agentId: 'wp-agent', userId: 'wp-owner', sessionId, chatPlan: true, memoryDrawers: [] });
    const name = (await pictures.wallpaperPictures(at))[0].name, ask = (list, chat = 'chat-wall') => start.execute({ agent_id: 'wp-painter', task: 'Plan the layers', pictures: list }, ctx(chat));
    const chats = () => db.prepare("SELECT COUNT(*) AS n FROM chat_sessions WHERE agent_id='wp-painter'").get().n;
    for (const bad of [['nothing-here'], ['../secret'], 'x', Array(5).fill(name)]) assert.equal((await ask(bad)).error, 'session_refused', JSON.stringify(bad));
    assert.equal((await ask([name], 'chat-game')).error, 'session_refused'); assert.equal(chats(), 0, 'nothing starts when a picture is refused');
    const made = await ask([name]); assert.equal(made.error, undefined, made.content[0].text);
    const row = db.prepare("SELECT parts FROM chat_messages WHERE session_id=? AND role='user'").get(made.details.session.id);
    assert.match(row.parts, /image\/png/); for (let i = 0; i < 200 && chatRuns.runningCount('wp-owner') > 0; i++) await new Promise(r => setTimeout(r, 25));
  } finally { globalThis.fetch = before; }
});
test('for people the picture tools are not there at all, and a session takes no pictures', async () => {
  const { createAgentToolsRegistry } = await load('src/tools/index.ts'), { wallpaperPicturesOn } = await load('src/services/wallpaper-switch.ts');
  process.env.GIRRU_WALLPAPER_PICTURES = '';
  try {
    assert.equal(wallpaperPicturesOn(), false);
    const names = (await createAgentToolsRegistry({ userId: 'wp-owner', agentId: 'wp-agent', sessionId: 'chat-wall', chatPlan: true })).getAll().map(t => t.name);
    assert.deepEqual(names.filter(n => n.startsWith('wallpaper_')), ['wallpaper_step']);
  } finally { process.env.GIRRU_WALLPAPER_PICTURES = 'on'; }
});
