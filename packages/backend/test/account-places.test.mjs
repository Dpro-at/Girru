// NEWPC-PLACES-01: the owner's place list travels with the account sealed by a key only the Girru password opens;
// place sign-ins never go in it, and a new computer reads it only with that key. No network, no data folder.
// Run: node --import tsx --test test/account-places.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const P = await import('../src/accounts/girru-password.ts');
const { readPlaces, sealedPlaces } = await import('../src/services/account-places.ts');
const { describePlace } = await import('../src/services/backup-destinations.ts');

const accountKey = randomBytes(32), id = 'acct-1';
const list = { v: 1, online: 'p1', at: 1, places: [
  { id: 'p1', type: 'sftp', label: 'My server', config: { host: 'vps.example.test', port: '22', username: 'girru-online', path: '/srv/girru', hostKey: 'SHA256:abc' } },
  { id: 'p2', type: 'gdrive', label: 'Google Drive', config: { folder: 'Girru' } },
] };

test('the sealed list opens only with the key from this account’s password', () => {
  const key = P.placesKeyFrom(accountKey, id);
  const box = sealedPlaces(key, id, list);
  assert.ok(!box.includes('vps.example.test') && !Buffer.from(box, 'base64url').toString('latin1').includes('girru-online'), 'nothing readable in the box');
  assert.deepEqual(readPlaces(key, id, box), list);
  assert.throws(() => readPlaces(P.placesKeyFrom(randomBytes(32), id), id, box), /account_places_invalid/, 'another key cannot open it');
  assert.throws(() => readPlaces(key, 'acct-2', box), /account_places_invalid/, 'bound to its account');
  assert.notDeepEqual(P.placesKeyFrom(accountKey, id), P.workKeyFrom(accountKey, id), 'not the key of the work itself');
});

test('anything that looks like a sign-in is dropped when read', () => {
  const key = P.placesKeyFrom(accountKey, id);
  const box = sealedPlaces(key, id, { ...list, places: [{ ...list.places[0], config: { ...list.places[0].config, password: 'x', privateKey: 'y', refresh_token: 'z' } }] });
  assert.deepEqual(Object.keys(readPlaces(key, id, box).places[0].config).sort(), ['host', 'hostKey', 'path', 'port', 'username']);
});

test('a place in words shows the address, never a sign-in', () => {
  assert.equal(describePlace(list.places[0]), 'girru-online@vps.example.test');
  assert.equal(describePlace({ type: 'sftp', label: '', config: { host: 'h', port: '2222', username: 'u' } }), 'u@h:2222');
});

test('source: the list holds only non-secret settings; the new computer signs in itself; routes are this-computer only', () => {
  const dest = readFileSync(new URL('../src/services/backup-destinations.ts', import.meta.url), 'utf8');
  assert.match(dest, /placesForAccount[\s\S]{0,200}config: \{ \.\.\.d\.config \}/, 'only config (non-secret by contract), never credentialId');
  assert.match(dest, /DEST_KEY, JSON\.stringify\(list\), Date\.now\(\)\);\n  void import\('\.\/account-places\.js'\)\.then\(\(m\) => m\.placesChanged\(\)\)/, 'every change reseals');
  const routes = readFileSync(new URL('../src/api/routes/backups.ts', import.meta.url), 'utf8');
  for (const r of ['account-places/open', 'account-places/adopt']) assert.match(routes, new RegExp(`'/api/backups/${r}'[\\s\\S]{0,400}isLoopbackPeer`), r);
  assert.match(routes, /checkOnlinePlace\(id\); \} catch \(e\) \{ await removeDestination\(id\)/, 'a place that does not answer is not kept');
  const runtime = readFileSync(new URL('../src/accounts/runtime.ts', import.meta.url), 'utf8');
  assert.match(runtime, /places\.set/); assert.match(runtime, /places\.get/);
});
