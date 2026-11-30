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
    const b = v6Bytes(ip);
    if (!b) return true;
    const zero = (from, to) => b.slice(from, to).every(n => n === 0);
    const v4 = at => privateIp(b.slice(at, at + 4).join('.'));
    if (zero(0, 16)) return true; // ::
    if (zero(0, 15) && b[15] === 1) return true; // ::1
    if (zero(0, 10) && b[10] === 0xff && b[11] === 0xff) return v4(12); // ::ffff:a.b.c.d, any spelling
    if (zero(0, 12)) return v4(12); // ::a.b.c.d (old compatible form)
    if (b[0] === 0 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) return v4(12); // NAT64 64:ff9b::/32
    if (b[0] === 0x20 && b[1] === 0x02) return v4(2); // 6to4 2002::/16
    if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0 && b[3] === 0) return true; // Teredo hides the address
    return (b[0] & 0xfe) === 0xfc || (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) || (b[0] === 0xfe && (b[1] & 0xc0) === 0xc0) || b[0] === 0xff;
  }
  return true;
}

/** The 16 bytes of an IPv6 address (any spelling, with or without a dotted IPv4 tail), or null. */
function v6Bytes(ip) {
  let x = ip.toLowerCase().replace(/%.*$/, '');
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(x);
  if (tail) {
    if (net.isIP(tail[1]) !== 4) return null;
    const [a, b, c, d] = tail[1].split('.').map(Number);
    x = x.slice(0, -tail[1].length) + ((a << 8) | b).toString(16) + ':' + ((c << 8) | d).toString(16);
  }
  const halves = x.split('::');
  if (halves.length > 2) return null;
  const part = h => (h ? h.split(':') : []);
  const head = part(halves[0]), rest = halves.length === 2 ? part(halves[1]) : [];
  const fill = 8 - head.length - rest.length;
  if (halves.length === 1 ? fill !== 0 : fill < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? fill : 0).fill('0'), ...rest];
  const out = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    const n = parseInt(g, 16);
    out.push(n >> 8, n & 0xff);
  }
  return out;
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
