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
