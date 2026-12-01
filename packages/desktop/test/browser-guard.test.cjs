'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { webAddress, privateIp, agentMayLoad } = require('../src/browser-guard.cjs');
const { userAgent } = require('../src/browser-view.cjs');

test('Browser tabs load web pages only', () => {
  for (const ok of ['https://example.com/', 'http://example.com/a?b=1', 'about:blank']) assert.ok(webAddress(ok), ok);
  for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'chrome://settings', 'data:text/html,x', 'https://user:pw@example.com/', 'not a url']) assert.equal(webAddress(bad), null, bad);
});

test('private and loopback addresses are recognised', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) assert.equal(privateIp(ip), true, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(privateIp(ip), false, ip);
});

test('agent tabs never reach this computer or the private network', async () => {
  const lookup = async host => host === 'public.example' ? [{ address: '93.184.216.34' }] : host === 'rebind.example' ? [{ address: '93.184.216.34' }, { address: '127.0.0.1' }] : [];
  assert.equal(await agentMayLoad('https://public.example/', lookup), true);
  assert.equal(await agentMayLoad('https://rebind.example/', lookup), false);
  assert.equal(await agentMayLoad('http://127.0.0.1:41521/api', lookup), false);
  assert.equal(await agentMayLoad('http://localhost:3000/', lookup), false);
  assert.equal(await agentMayLoad('http://printer.local/', lookup), false);
  assert.equal(await agentMayLoad('http://intranet/', lookup), false);
  assert.equal(await agentMayLoad('http://169.254.169.254/latest/meta-data', lookup), false);
  assert.equal(await agentMayLoad('file:///etc/hosts', lookup), false);
  assert.equal(await agentMayLoad('about:blank', lookup), true);
});

test('sites see a plain Chrome user agent', () => {
  assert.equal(userAgent('Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/140.0 Girru/1.4.5 Electron/44.9.3 Safari/537.36'), 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/140.0 Safari/537.36');
});

test('agent tabs see through every IPv6 spelling of a private IPv4 address', async () => {
  const none = async () => { throw new Error('no lookup for literals'); };
  for (const url of ['http://[::ffff:127.0.0.1]/', 'http://[::ffff:7f00:1]/', 'http://[0:0:0:0:0:ffff:a00:1]/', 'http://[::7f00:1]/', 'http://[64:ff9b::a9fe:a9fe]/', 'http://[2002:c0a8:1::1]/', 'http://[2001:0:4136:e378::1]/', 'http://[fec0::1]/', 'http://[fe80::1]/', 'http://[fd00::1]/', 'http://[::1]/', 'http://[::]/'])
    assert.equal(await agentMayLoad(url, none), false, url);
  for (const url of ['http://[::ffff:808:808]/', 'http://[2606:4700::1111]/', 'http://[64:ff9b::808:808]/'])
    assert.equal(await agentMayLoad(url, none), true, url);
});

test('a finished download never replaces a file with the same name', async () => {
  const { keepDownload } = require('../src/browser-view.cjs');
  const fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'girru-dl-'));
  await fsp.writeFile(path.join(dir, 'report.pdf'), 'old');
  await fsp.writeFile(path.join(dir, '.a.part'), 'new');
  assert.equal(await keepDownload(path.join(dir, '.a.part'), dir, 'report.pdf'), path.join(dir, 'report (1).pdf'));
  assert.equal(await fsp.readFile(path.join(dir, 'report.pdf'), 'utf8'), 'old');
  assert.equal(await fsp.readFile(path.join(dir, 'report (1).pdf'), 'utf8'), 'new');
});
