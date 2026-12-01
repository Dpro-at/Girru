'use strict';
// BROWSER-IN-01 part 2 (boards BR7–BR9): the owner's start page — shortcuts, search engine, and the
// site icons for shortcuts the owner adds. Kept in the Browser profile (start.json). The eight
// suggested shortcuts carry a built-in icon key; core-ui draws those icons from files inside Girru.
// A site the owner adds gets its own icon, fetched once from that site with the owner's session.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const MAX_SHORTCUTS = 20;
const MAX_ICON_BYTES = 48 * 1024;
const MAX_PAGE_BYTES = 512 * 1024;
const ENGINES = ['google', 'duckduckgo', 'bing', 'brave'];
const SUGGESTED = [
  ['Gmail', 'https://mail.google.com/', 'gmail'],
  ['Google Ads', 'https://ads.google.com/', 'google-ads'],
  ['GitHub', 'https://github.com/', 'github'],
  ['Notion', 'https://www.notion.so/', 'notion'],
  ['Stripe', 'https://dashboard.stripe.com/', 'stripe'],
  ['LinkedIn', 'https://www.linkedin.com/', 'linkedin'],
  ['YouTube Studio', 'https://studio.youtube.com/', 'youtube-studio'],
  ['Girru', 'https://girru.dev/', 'girru'],
];
const BUILTIN = new Set(SUGGESTED.map(s => s[2]));

function webUrl(raw) {
  try {
    const u = new URL(String(raw));
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || u.href.length > 2048) return null;
    return u.href;
  } catch { return null; }
}
const cleanName = (name, url) => {
  const text = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60);
  if (text) return text;
  const host = new URL(url).hostname.replace(/^www\./, '');
  const word = host.split('.').slice(-2, -1)[0] || host;
  return word.charAt(0).toUpperCase() + word.slice(1);
};
const ICON_TYPES = /^image\/(png|x-icon|vnd\.microsoft\.icon|svg\+xml|jpeg|webp|gif)$/;
const validIcon = v => typeof v === 'string' && v.length <= MAX_ICON_BYTES * 1.4 + 64 && /^data:image\/(png|x-icon|vnd\.microsoft\.icon|svg\+xml|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(v);

function defaults() {
  return { shortcuts: SUGGESTED.map(([name, url, builtin]) => ({ id: randomUUID(), name, url, builtin })), searchEngine: 'google', showShortcuts: true };
}

/** The search address for words typed in the address field or the start page. */
function searchUrl(engine, words) {
  const q = encodeURIComponent(String(words).slice(0, 2048));
  return ({ duckduckgo: `https://duckduckgo.com/?q=${q}`, bing: `https://www.bing.com/search?q=${q}`, brave: `https://search.brave.com/search?q=${q}` })[engine] || `https://www.google.com/search?q=${q}`;
}

/** The icon address a page names in <link rel="icon">, else /favicon.ico on the same site. */
function iconAddress(html, pageUrl) {
  const links = String(html).slice(0, MAX_PAGE_BYTES).match(/<link\b[^>]*>/gi) || [];
  for (const tag of links) {
    const rel = /\brel\s*=\s*["']?([^"'>]+)/i.exec(tag)?.[1]?.toLowerCase() || '';
    if (!/(^|\s)(icon|shortcut icon|apple-touch-icon)(\s|$)/.test(rel)) continue;
    const href = /\bhref\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1];
    if (!href) continue;
    try { const u = new URL(href.replace(/&amp;/g, '&'), pageUrl); if (u.protocol === 'https:' || u.protocol === 'http:') return u.href; } catch { /* next */ }
  }
  return new URL('/favicon.ico', pageUrl).href;
}

const ICON_TIMEOUT_MS = 8000;

/**
 * Reads one address for the start page with a separate session (no owner sign-ins), public addresses only:
 * every redirect hop is checked with mayLoad, the body is read in pieces and dropped past `limit`, and the
 * whole read stops after ICON_TIMEOUT_MS. fetch(url, { signal }) must not follow redirects by itself.
 */
async function guardedRead(fetch, mayLoad, url, limit) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ICON_TIMEOUT_MS);
  try {
    let where = url;
    for (let hop = 0; hop < 4; hop++) {
      if (!webUrl(where) || !(await mayLoad(where))) return null;
      const r = await fetch(where, { signal: stop.signal });
      if (r.status >= 300 && r.status < 400) {
        const next = r.headers.get('location');
        if (!next) return null;
        where = new URL(next, where).href;
        continue;
      }
      if (!r.ok) return null;
      if (Number(r.headers.get('content-length') || 0) > limit) return null;
      const type = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const chunks = []; let size = 0;
      if (r.body && typeof r.body.getReader === 'function') {
        const reader = r.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > limit) { stop.abort(); return null; }
          chunks.push(Buffer.from(value));
        }
      } else {
        const all = Buffer.from(await r.arrayBuffer());
        if (all.length > limit) return null;
        chunks.push(all); size = all.length;
      }
      return { bytes: Buffer.concat(chunks, size), type, url: where };
    }
    return null;
  } catch { return null; } finally { clearTimeout(timer); }
}

function iconData(icon, where) {
  if (!icon || !icon.bytes.length) return null;
  // Some sites send .ico files without a type, or as octet-stream; anything else must say it is an image.
  const type = icon.type === 'image/vnd.microsoft.icon' || (where.endsWith('.ico') && ['', 'application/octet-stream'].includes(icon.type)) ? 'image/x-icon' : icon.type;
  if (!ICON_TYPES.test(type)) return null;
  const url = `data:${type};base64,${icon.bytes.toString('base64')}`;
  return validIcon(url) ? url : null;
}

/** A site's own icon as a data URL, or null. Never throws. */
async function fetchIcon(fetch, siteUrl, mayLoad = async () => true) {
  try {
    const page = await guardedRead(fetch, mayLoad, siteUrl, MAX_PAGE_BYTES);
    const where = page && page.type === 'text/html' ? iconAddress(page.bytes.toString('utf8'), page.url) : new URL('/favicon.ico', siteUrl).href;
    return iconData(await guardedRead(fetch, mayLoad, where, MAX_ICON_BYTES), where);
  } catch { return null; }
}

function createStartStore({ profileDir, fetch, mayLoad = async () => true }) {
  const file = path.join(profileDir, 'start.json');
  let data = null, loading = null;
  const pending = new Set();
  async function load() {
    if (data) return data;
    loading ??= fs.readFile(file, 'utf8').then(raw => {
      const v = JSON.parse(raw);
      const shortcuts = (Array.isArray(v.shortcuts) ? v.shortcuts : []).slice(0, MAX_SHORTCUTS).flatMap(s => {
        const url = webUrl(s?.url);
        if (!url) return [];
        return [{ id: typeof s.id === 'string' && /^[a-f0-9-]{36}$/.test(s.id) ? s.id : randomUUID(), name: cleanName(s.name, url), url, ...(BUILTIN.has(s.builtin) ? { builtin: s.builtin } : {}), ...(validIcon(s.icon) ? { icon: s.icon } : {}) }];
      });
      return { shortcuts, searchEngine: ENGINES.includes(v.searchEngine) ? v.searchEngine : 'google', showShortcuts: v.showShortcuts !== false };
    }).catch(() => defaults());
    data = await loading;
    return data;
  }
  async function save() {
    await fs.mkdir(profileDir, { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data), { mode: 0o600 });
    await fs.rename(tmp, file);
  }
  // Each new site's icon is fetched once, in the background; the tile shows a letter until then.
  function fillIcons() {
    for (const s of data.shortcuts) {
      if (s.builtin || s.icon || pending.has(s.url) || !fetch) continue;
      pending.add(s.url);
      void fetchIcon(fetch, s.url, mayLoad).then(async icon => {
        pending.delete(s.url);
        const now = data.shortcuts.find(x => x.url === s.url && !x.builtin);
        if (icon && now) { now.icon = icon; await save().catch(() => {}); }
      });
    }
  }
  return {
    async view() { const d = await load(); return { shortcuts: d.shortcuts.map(s => ({ ...s })), searchEngine: d.searchEngine, showShortcuts: d.showShortcuts }; },
    /** Replace the list (order, names, adds, removes). Known addresses keep their icon. */
    async setShortcuts(list) {
      const d = await load();
      if (!Array.isArray(list) || list.length > MAX_SHORTCUTS) throw Error('Too many shortcuts');
      const next = list.map(s => {
        const url = webUrl(s?.url);
        if (!url) throw Error('Web addresses only');
        const before = d.shortcuts.find(x => x.id === s.id) || d.shortcuts.find(x => x.url === url);
        const keep = before && before.url === url;
        return { id: before?.id || randomUUID(), name: cleanName(s.name, url), url, ...(keep && before.builtin ? { builtin: before.builtin } : {}), ...(keep && before.icon ? { icon: before.icon } : {}) };
      });
      d.shortcuts = next;
      await save();
      fillIcons();
      return this.view();
    },
    async setSettings({ searchEngine, showShortcuts }) {
      const d = await load();
      if (searchEngine !== undefined) { if (!ENGINES.includes(searchEngine)) throw Error('Unknown search engine'); d.searchEngine = searchEngine; }
      if (showShortcuts !== undefined) d.showShortcuts = showShortcuts === true;
      await save();
    },
    /** The owner opened a page whose site is a shortcut without an icon: keep the page's own icon. */
    async pageIcon(pageUrl, iconUrls) {
      const d = await load();
      let origin; try { origin = new URL(pageUrl).origin; } catch { return; }
      const s = d.shortcuts.find(x => !x.builtin && !x.icon && (() => { try { return new URL(x.url).origin === origin; } catch { return false; } })());
      const where = (iconUrls || []).map(webUrl).find(Boolean);
      if (!s || !where || !fetch || pending.has(s.url)) return;
      pending.add(s.url);
      try {
        const icon = iconData(await guardedRead(fetch, mayLoad, where, MAX_ICON_BYTES), where);
        if (icon) { s.icon = icon; await save(); }
      } catch { /* keep the letter */ } finally { pending.delete(s.url); }
    },
    searchUrl: words => searchUrl(data?.searchEngine || 'google', words),
  };
}

module.exports = { createStartStore, fetchIcon, iconAddress, searchUrl, webUrl, validIcon, SUGGESTED, ENGINES, MAX_SHORTCUTS };
