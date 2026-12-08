// MCP-ICONS-01: the MCP inside Claude Code and Codex plugins is found with the plugin's logo and
// colour; icons are kept as cleaned files and served to the owner. Temp HOME + data dir only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomBytes } from 'node:crypto';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'girru-mcp-icons-'));
const home = path.join(root, 'home'), apps = path.join(root, 'apps');
await fs.mkdir(home); await fs.mkdir(apps);
process.env.AGENT_PLAYER_DATA_DIR = root; process.env.DATABASE_PATH = path.join(root, 'db.sqlite');
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex'); process.env.JWT_SECRET = randomBytes(64).toString('hex');
delete process.env.AGENT_EXEC_TOOLS;
const { getDatabase, closeDatabase } = await import('../src/db/database.ts');
const db = getDatabase(); await db.initialize();
db.prepare("INSERT INTO users(id,email,username,password_hash,role,status) VALUES('owner','o@example.invalid','owner','fixture','owner','active')").run();
const { McpFoundList } = await import('../src/mcp-client/found.ts');
const { pluginServers, adaptPluginEntry } = await import('../src/mcp-client/plugins.ts');
const I = await import('../src/mcp-client/icons.ts');
const { mcpServersRoutes } = await import('../src/api/routes/mcp-servers.ts');
const { registerAuthGate } = await import('../src/auth/auth-gate.ts');
const { generateToken } = await import('../src/auth/jwt.ts');
const { default: Fastify } = await import('fastify');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M0 0h16v16H0z"/></svg>';
const write = async (f, data) => { await fs.mkdir(path.dirname(f), { recursive: true }); await fs.writeFile(f, data); };

// Claude: Sentry (on, logo, tracking query), Off-one (switched off in settings).
const cBase = path.join(home, '.claude', 'plugins'), sentry = path.join(cBase, 'cache', 'official', 'sentry', '1.4.0'), offOne = path.join(cBase, 'cache', 'official', 'off-one', '1.0.0');
await write(path.join(sentry, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'sentry', version: '1.4.0', mcpServers: { sentry: { type: 'http', url: 'https://mcp.sentry.example.invalid/mcp?utm_source=plugin' } } }));
await write(path.join(sentry, 'assets', 'logo.svg'), SVG);
await write(path.join(offOne, '.mcp.json'), JSON.stringify({ mcpServers: { off: { type: 'http', url: 'https://off.example.invalid/mcp' } } }));
await write(path.join(cBase, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'sentry@official': [{ scope: 'user', installPath: sentry }], 'off-one@official': [{ scope: 'user', installPath: offOne }], 'outside@x': [{ installPath: '/etc' }] } }));
await write(path.join(home, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'off-one@official': false } }));
// Codex: Higgsfield (two versions: the newest wins), with logo + colour; a plugin kept off by Codex; an app-only plugin.
const xBase = path.join(home, '.codex', 'plugins', 'cache', 'remote');
const hOld = path.join(xBase, 'higgs', '1.0.0'), hNew = path.join(xBase, 'higgs', '2.2.4');
for (const [dir, url] of [[hOld, 'https://old.example.invalid/mcp'], [hNew, 'https://higgs.example.invalid/mcp']]) {
  await write(path.join(dir, '.codex-plugin', 'plugin.json'), JSON.stringify({ name: 'higgs', version: path.basename(dir), mcpServers: './.mcp.json', interface: { displayName: 'Higgsfield', logo: './assets/h.png', brandColor: '#112233' } }));
  await write(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { higgsfield: { url, extensions: { auth: { type: 'oauth' } } } } }));
  await write(path.join(dir, 'assets', 'h.png'), PNG);
}
await fs.utimes(hOld, new Date(2020, 0, 1), new Date(2020, 0, 1));
await write(path.join(xBase, 'quiet', '1.0.0', '.mcp.json'), JSON.stringify({ mcpServers: { quiet: { command: 'node', args: ['q.js'], enabled: false } } }));
await write(path.join(xBase, 'canva', '1.0.0', '.app.json'), JSON.stringify({ apps: { canva: { id: 'connector_1' } } }));
await write(path.join(home, '.codex', 'config.toml'), '[plugins."blocked@remote"]\nenabled = false\n');
await write(path.join(xBase, 'blocked', '1.0.0', '.mcp.json'), JSON.stringify({ mcpServers: { blocked: { type: 'http', url: 'https://blocked.example.invalid/mcp' } } }));

const app = Fastify(); registerAuthGate(app);
await app.register(mcpServersRoutes); await app.ready();
const auth = { authorization: 'Bearer ' + generateToken('owner', 1) };
test.after(async () => { await app.close(); closeDatabase(); await fs.rm(root, { recursive: true, force: true }); });

test('only switched-on plugins with MCP are read, the newest Codex version only', async () => {
  const list = await pluginServers(home);
  assert.deepEqual(list.map((p) => p.pluginId).sort(), ['higgs@remote', 'quiet@remote', 'sentry@official']);
  const h = list.find((p) => p.pluginId === 'higgs@remote');
  assert.equal(h.version, '2.2.4'); assert.equal(h.color, '#112233'); assert.equal(h.pluginName, 'Higgsfield');
  assert.equal(adaptPluginEntry({ enabled: false, command: 'x' }), null, 'a server the app keeps off is not offered');
  assert.equal(adaptPluginEntry({ url: 'https://a.example.invalid/mcp?client=x&utm_source=y' }).url, 'https://a.example.invalid/mcp');
});

test('found rows carry the plugin, its logo and colour; adding keeps the picture', async () => {
  const found = new McpFoundList(home, apps);
  const { rows } = await found.list('owner');
  const h = rows.find((r) => r.name === 'higgsfield'), s = rows.find((r) => r.name === 'sentry');
  assert.ok(h && s, 'both plugin servers are listed');
  assert.equal(h.target, 'https://higgs.example.invalid/mcp');
  assert.equal(h.sources[0].origin, 'Codex plugin'); assert.equal(h.sources[0].appName, 'Higgsfield 2.2.4');
  assert.match(h.icon, /^[a-f0-9]{64}\.png$/); assert.equal(h.color, '#112233');
  assert.match(s.icon, /\.svg$/); assert.equal(s.target, 'https://mcp.sentry.example.invalid/mcp');
  assert.ok(!rows.some((r) => ['off', 'blocked', 'quiet'].includes(r.name)), 'switched-off plugins and servers are left out');
  const added = await found.add('owner', h.key, true);
  const res = await app.inject({ method: 'GET', url: '/api/mcp/servers', headers: auth });
  const server = res.json().servers.find((x) => x.id === added.id);
  assert.equal(server.icon, h.icon); assert.equal(server.color, '#112233'); assert.equal(server.enabled, false);
  const pic = await app.inject({ method: 'GET', url: '/api/mcp/icons/' + h.icon, headers: auth });
  assert.equal(pic.statusCode, 200); assert.equal(pic.json().type, 'image/png');
  assert.equal((await app.inject({ method: 'GET', url: '/api/mcp/icons/' + h.icon })).statusCode, 401);
  assert.equal((await app.inject({ method: 'GET', url: '/api/mcp/icons/..%2F..%2Fdb.sqlite', headers: auth })).statusCode, 404);
});

test('unsafe or unknown pictures are refused; a weaker source never replaces a better one', async () => {
  assert.equal(I.keepIconBytes(Buffer.from('<svg><script>alert(1)</script></svg>')), null);
  assert.equal(I.keepIconBytes(Buffer.from('<svg><image href="https://x.invalid/a.png"/></svg>')), null);
  assert.equal(I.keepIconBytes(Buffer.from('plain text, not a picture')), null);
  const a = I.keepIconBytes(PNG), b = I.keepIconBytes(Buffer.from(SVG));
  await I.setServerIcon('srv', { icon: a, source: 'plugin' });
  assert.equal(await I.setServerIcon('srv', { icon: b, source: 'site' }), false);
  assert.equal((await I.serverIcon('srv')).icon, a);
  await I.setServerIcon('srv2', { icon: b, source: 'site' });
  assert.equal(await I.setServerIcon('srv2', { icon: a, source: 'server' }), true);
});
