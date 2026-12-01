// BROWSER-01: the URL guard (used by web_fetch) allows only public http(s) (and
// data:/about:/blob:), never 127.0.0.1 services, the private network or cloud metadata.
// Browser pages themselves are guarded in the desktop app (packages/desktop/src/browser-guard.cjs).
// Run: node --import tsx --test test/browser-guard.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const backendDir = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'ap-browser-guard-'));
process.chdir(dir);
process.env.HOME = dir;
process.env.AGENT_PLAYER_DATA_DIR = join(dir, 'data');
process.env.DATABASE_PATH = join(dir, 'data', 'agent-player.db');

const quiet = { log: console.log, info: console.info, warn: console.warn };
console.log = () => {}; console.info = () => {}; console.warn = () => {};
const { checkBrowserUrl } = await import(join(backendDir, 'src/browser/url-guard.ts'));

test.after(async () => {
  Object.assign(console, quiet);
  process.chdir(backendDir);
  rmSync(dir, { recursive: true, force: true });
});

test('URL verdicts: private, loopback, link-local and non-http schemes are refused', async () => {
  const refused = [
    'http://127.0.0.1:41521/api/agents', 'http://localhost:41521/', 'http://10.0.0.1/', 'http://192.168.1.1/',
    'http://172.16.0.1/', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]:8080/', 'http://[::ffff:127.0.0.1]/',
    'http://0.0.0.0/', 'file:///etc/passwd', 'ftp://example.com/', 'chrome://settings', 'javascript:alert(1)',
    'https://user:pass@1.1.1.1/', 'not a url',
  ];
  for (const url of refused) assert.equal((await checkBrowserUrl(url)).ok, false, url);
  for (const url of ['https://1.1.1.1/', 'http://8.8.8.8/x', 'data:text/html,hi', 'about:blank']) {
    assert.equal((await checkBrowserUrl(url)).ok, true, url);
  }
  // A host that resolves to a private address is refused (lookup injected, no DNS).
  const lookup = async () => [{ address: '10.1.2.3', family: 4 }];
  assert.equal((await checkBrowserUrl('https://intranet.example/', lookup)).ok, false);
  const publicLookup = async () => [{ address: '93.184.215.14', family: 4 }];
  assert.equal((await checkBrowserUrl('https://public.example/', publicLookup)).ok, true);
});
