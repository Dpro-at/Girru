// APPS-06 step 1: the Store reads the Girru Store repository's index.json (github.com/Dpro-at/girru-store),
// keeps the last good copy, and shows it with its date when there is no internet. Reading never installs.
// No network: GitHub is a fake. Run: node --import tsx --test test/store-repo.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-store-repo-'));
process.env.AGENT_PLAYER_DATA_DIR = join(dir, '.data');
process.env.HOME = dir;
process.env.GIRRU_GENVR_BUNDLED = '0'; delete process.env.GIRRU_APP_RUNTIMES_DIR;
process.env.DATABASE_PATH = join(dir, '.data', 'agent-player.db');
process.env.JWT_SECRET = 'x'.repeat(64); // throwaway, test only
process.env.NODE_ENV = 'test';
mkdirSync(join(dir, '.data'), { recursive: true });
globalThis.fetch = async (url) => { throw new Error(`unexpected network call in test: ${url}`); };
const quiet = () => {}; console.log = quiet; console.warn = quiet; console.error = quiet;

const { getDatabase } = await import(join(backendDir, 'src/db/database.ts'));
await getDatabase().initialize();
const saved = () => getDatabase().prepare("SELECT value FROM app_settings WHERE key = 'store.girru-store'").get()?.value ?? '';
const { readStoreRepo, fromRepo, STORE_INDEX_URL } = await import(join(backendDir, 'src/services/store-repo.ts'));
const { localCatalogue, readStore, installFromStore } = await import(join(backendDir, 'src/services/store-catalogue.ts'));

const item = (id, extra = {}) => ({ id, kind: 'app', source: 'girru', name: id[0].toUpperCase() + id.slice(1), summary: `${id} summary`, description: `${id} from the repository`, icon: null, maker: 'Girru', verified: true, version: null, updated: '2026-10-29', category: 'developer', permissions: [`${id} permission`], worksWith: [], languages: ['English'], pricing: { model: 'free' }, ...extra });
const REPO = { schema: 1, featured: 'genvr', collections: [{ id: 'new', title: 'New in the store', items: ['notes', '../bad'] }], items: [item('genvr', { category: 'worlds', description: 'GenVR as the repository says it' }), item('notes', { maker: 'Someone' })] };
let calls = 0;
// setups.json (SETUPS-01) is answered apart and not counted: these tests are about index.json.
// index.sig.json (QSL-01 Q2) is answered 404: these tests are not about signatures (see qsl-store-signature.test.mjs).
const github = (body, ok = true, setups = null) => async (url, init) => { if (url.endsWith('/index.sig.json')) return { ok: false, status: 404, text: async () => '' }; if (url.endsWith('/setups.json')) return { ok: !!setups, status: setups ? 200 : 404, text: async () => JSON.stringify(setups) }; calls++; assert.equal(url, STORE_INDEX_URL); assert.ok(init.signal); return { ok, status: ok ? 200 : 500, text: async () => JSON.stringify(body) }; };
const down = async () => { calls++; throw new Error('offline'); };

test('the repository index becomes Girru catalogue items: girru: ids, free adds no price, bad ids refused', () => {
  const x = fromRepo(REPO);
  assert.deepEqual(x.items.map((i) => i.id), ['girru:genvr', 'girru:notes']);
  assert.equal(x.featured, 'girru:genvr');
  assert.deepEqual(x.collections[0].items, ['girru:notes'], 'ids that are not items are dropped');
  assert.ok(!('pricing' in x.items[0]), 'a free item keeps its old shape');
  assert.throws(() => fromRepo({ ...REPO, items: [item('Bad Id')] }));
  assert.throws(() => fromRepo({ ...REPO, items: [item('x', { kind: 'virus' })] }));
});

test('reads at most every six hours, keeps the last good copy, and shows it with its date when offline', async () => {
  const t0 = new Date('2026-10-29T10:00:00Z');
  calls = 0;
  let r = await readStoreRepo({ now: t0, fetch: github(REPO) });
  assert.equal(r.fresh, true); assert.equal(r.asOf, t0.toISOString()); assert.equal(r.index.items.length, 2); assert.equal(calls, 1);
  assert.match(saved(), /girru:genvr/, 'the checked copy is kept in the database');
  assert.doesNotMatch(saved(), /pricing/, 'never the raw answer');
  r = await readStoreRepo({ now: new Date(t0.getTime() + 3_600_000), fetch: github(REPO) });
  assert.equal(calls, 1, 'young copy: GitHub is not asked again');
  r = await readStoreRepo({ now: new Date(t0.getTime() + 7 * 3_600_000), fetch: down });
  assert.equal(calls, 2); assert.equal(r.fresh, false); assert.equal(r.asOf, t0.toISOString(), 'offline: the copy from 10:00'); assert.equal(r.index.items.length, 2);
  r = await readStoreRepo({ now: new Date(t0.getTime() + 8 * 3_600_000), fetch: github({ schema: 2, items: [], collections: [] }) });
  assert.equal(r.fresh, false, 'a broken index is never shown'); assert.equal(r.index.items.length, 2);
  assert.doesNotMatch(saved(), /schema":2/, 'nor saved');
  process.env.GIRRU_STORE_REPO = 'off';
  calls = 0; r = await readStoreRepo({ now: new Date(t0.getTime() + 20 * 3_600_000), fetch: github(REPO) });
  assert.equal(calls, 0); assert.equal(r.index, null);
  delete process.env.GIRRU_STORE_REPO;
});

test('the Store window: the repository words for Girru apps; an item without a package is listed but cannot be added', async () => {
  const repo = async () => ({ index: fromRepo(REPO), asOf: '2026-10-29T10:00:00.000Z', fresh: true });
  const store = await readStore('owner-1', localCatalogue({ home: dir, repo }));
  const genvr = store.items.find((x) => x.id === 'girru:genvr');
  assert.equal(genvr.description, 'GenVR as the repository says it'); assert.equal(genvr.state, 'elsewhere');
  const notes = store.items.find((x) => x.id === 'store:notes');
  assert.equal(notes.state, 'elsewhere', 'no package: nothing to add'); assert.equal(notes.present, false);
  assert.ok(store.collections.find((c) => c.id === 'new').items.includes('store:notes'));
  assert.equal(store.storeAsOf, '2026-10-29T10:00:00.000Z'); assert.ok(!store.limited.includes('store'));
  const r = await installFromStore('owner-1', 'store:notes', notes.hash);
  assert.equal(r.ok, false); assert.equal(r.code, 'not_found');
  const offline = await readStore('owner-1', localCatalogue({ home: dir, repo: async () => ({ index: null, asOf: null, fresh: false }) }));
  assert.ok(offline.limited.includes('store')); assert.ok(offline.items.some((x) => x.id === 'girru:genvr'), 'the built-in app cards remain visible even when the runtime is missing');
});

test('skills and specialties that come with Girru show as installed; others wait for a package', async () => {
  const kind = (id, k) => ({ ...item(id), kind: k, name: id });
  const raw = { schema: 1, featured: null, collections: [], items: [kind('data-analysis', 'skill'), kind('frontend-developer', 'specialty'), kind('not-in-girru', 'skill')] };
  const store = await readStore('owner-1', localCatalogue({ home: dir, repo: async () => ({ index: fromRepo(raw), asOf: null, fresh: true }) }));
  const by = (id) => store.items.find((x) => x.id === id);
  assert.equal(by('girru:data-analysis')?.state, 'included');
  assert.equal(by('girru:frontend-developer')?.state, 'included');
  assert.equal(by('store:not-in-girru')?.state, 'elsewhere');
});

test('a cached GenVR for another version than Girru pins is looked up again at once, at most every two minutes', async () => {
  const { PIN } = await import(join(backendDir, 'src/config/genvr-runtime-path.cjs'));
  const runtime = (version) => ({ version, protocolVersion: 1, archives: { 'darwin-arm64': { url: `https://github.com/Dpro-at/genvr-world-sdk/releases/download/v${version}/3d-world-sdk-${version}.tgz`, sha256: 'a'.repeat(64), size: 1000 } } });
  const repo = (version) => ({ ...REPO, items: [item('genvr', { category: 'worlds', runtime: runtime(version) })] });
  const t0 = new Date('2026-11-12T08:00:00Z');
  calls = 0; await readStoreRepo({ now: t0, fetch: github(repo('0.3.0-preview.1')), fresh: true });
  const later = (min) => new Date(t0.getTime() + min * 60_000);
  const r = await readStoreRepo({ now: later(10), fetch: github(repo(PIN.version)) });
  assert.equal(calls, 2, 'the old GenVR entry is read again although the copy is young');
  assert.equal(r.runtimes['girru:genvr'].version, PIN.version);
  const same = await readStoreRepo({ now: later(11), fetch: github(repo(PIN.version)) });
  assert.equal(calls, 2, 'a matching entry stays cached');assert.equal(same.runtimes['girru:genvr'].version, PIN.version);
  await readStoreRepo({ now: later(12), fetch: github(repo('0.3.0-preview.2')), fresh: true });
  await readStoreRepo({ now: later(13), fetch: github(repo('0.3.0-preview.2')) });
  assert.equal(calls, 4, 'a store that still lists another version is asked again after two minutes');
  await readStoreRepo({ now: later(13.5), fetch: github(repo('0.3.0-preview.2')) });
  assert.equal(calls, 4, 'but not more often');
});

test('setups come from setups.json, never from index.json; a missing or broken file leaves the Store working', async () => {
  const setup = { id: 'clinic', kind: 'setup', source: 'girru', name: 'Clinic', summary: 'A front desk.', description: '', icon: 'heart', maker: 'Girru', verified: true, version: '1.0.0', updated: '2026-12-05', category: REPO.items[0].category, permissions: [], worksWith: [], languages: [],
    setup: { team: [{ id: 'fay', name: 'Fay', role: 'Front desk', specialty: 'customer-support-specialist', skills: [], job: 'Answers.' }], apps: [], work: [{ id: 'remind', title: 'Reminders', by: 'fay', when: { repeat: 'daily', time: '17:00' }, ask: 'Remind.' }], needs: [], about: '{company} is the owner’s clinic.' } };
  const t = new Date('2027-03-01T10:00:00Z');
  let r = await readStoreRepo({ now: t, fresh: true, fetch: github(REPO, true, { schema: 1, items: [setup, item('sneaky')] }) });
  assert.deepEqual(r.index.items.filter((x) => x.kind === 'setup').map((x) => x.id), ['girru:clinic']);
  assert.equal(r.index.items.some((x) => x.id === 'girru:sneaky'), false, 'setups.json adds setups only');
  r = await readStoreRepo({ now: t, fresh: true, fetch: github(REPO, true, { schema: 1, items: 'broken' }) });
  assert.deepEqual(r.index.items.filter((x) => x.kind === 'setup').map((x) => x.id), ['girru:clinic'], 'a broken file keeps the setups of the last good copy');
  r = await readStoreRepo({ now: t, fresh: true, fetch: github(REPO) });
  assert.equal(r.index.items.some((x) => x.kind === 'setup'), false, 'no setups.json (404): no setups');
  assert.equal(r.index.items.length, REPO.items.length);
});

// STORE-SIGN-01: a refused refresh says why in the log (reason code or a short error), once per
// reason within ten minutes, and keeps the saved copy.
test('a refused refresh logs its reason once, then again only after ten minutes', async () => {
  const { storeRefusalReason } = await import(join(backendDir, 'src/services/store-repo.ts'));
  const { StoreSignatureError } = await import(join(backendDir, 'src/security/qsl/store-signature.ts'));
  assert.equal(storeRefusalReason(new StoreSignatureError('revoked_key')), 'signature revoked_key');
  assert.match(storeRefusalReason(new StoreSignatureError('no_post_quantum')), /no ML-DSA-65.*OpenSSL 3\.5/);
  assert.equal(storeRefusalReason(new Error('status 503')), 'status 503');
  assert.equal(storeRefusalReason(new Error('x'.repeat(500))).length, 160);
  const lines = []; console.warn = (m) => lines.push(String(m));
  try {
    const t0 = new Date('2026-11-02T10:00:00Z');
    const failing = async () => { throw new Error('offline'); };
    await readStoreRepo({ now: t0, fetch: failing, fresh: true });
    await readStoreRepo({ now: new Date(t0.getTime() + 60_000), fetch: failing, fresh: true });
    assert.equal(lines.length, 1, 'the same reason is not repeated within ten minutes');
    assert.match(lines[0], /\[Store\] index refresh refused \(offline\); keeping the copy from /);
    await readStoreRepo({ now: new Date(t0.getTime() + 11 * 60_000), fetch: failing, fresh: true });
    assert.equal(lines.length, 2, 'said again after ten minutes');
  } finally { console.warn = quiet; }
});

// STORE-PRICING-01: the repository's { model, billedBy } becomes Girru's price word; Girru billing waits for STORE-PAID-01.
test('repository pricing: free, free plan and pay as you go billed by the maker; anything else says See details', () => {
  const one = (pricing) => fromRepo({ ...REPO, items: [item('x', { pricing })] }).items[0];
  assert.ok(!('pricing' in one({ model: 'free' })));
  assert.ok(!('pricing' in one(undefined)));
  assert.deepEqual([one({ model: 'usage' }).pricing, one({ model: 'usage' }).billedBy], ['usage', 'provider']);
  assert.deepEqual([one({ model: 'free_plan', billedBy: 'provider' }).pricing, one({ model: 'paid', billedBy: 'provider' }).pricing], ['free_plan', 'paid']);
  assert.equal(one({ model: 'paid', billedBy: 'girru' }).pricing, 'other', 'Girru billing is not open yet');
  assert.ok(!('billedBy' in one({ model: 'paid', billedBy: 'girru' })));
  assert.equal(one({ model: 'tokens' }).pricing, 'other', 'a later kind');
  assert.equal(one('free').pricing, 'other', 'not the object shape');
});
