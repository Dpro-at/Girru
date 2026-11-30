'use strict';
// BROWSER-IN-01: which addresses a Browser tab may load.
// Every tab: web pages only (http, https) plus about:blank. Agent tabs additionally never reach this
// computer or the private network (loopback, private ranges, link-local, cloud metadata), by name or
// after DNS. Limits: a DNS answer can change between this check and Chromium's own lookup.
const net = require('node:net');
const dns = require('node:dns').promises;

function webAddress(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  if (u.href === 'about:blank') return u;
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  return u;
}

function privateIp(ip) {
  const v = net.isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    if (x === '::' || x === '::1') return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x);
    if (mapped) return privateIp(mapped[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(x);
  }
  return true;
}

function localName(host) {
  return host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || !host.includes('.');
}

/** Whether an agent tab may load `raw` (async: resolves names). Never throws. */
async function agentMayLoad(raw, lookup = dns.lookup) {
  const u = webAddress(raw);
  if (!u) return false;
  if (u.href === 'about:blank') return true;
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  if (net.isIP(host)) return !privateIp(host);
  if (localName(host)) return false;
  try {
    const all = await lookup(host, { all: true });
    return all.length > 0 && all.every(a => !privateIp(a.address));
  } catch { return false; }
}

module.exports = { webAddress, privateIp, agentMayLoad };
