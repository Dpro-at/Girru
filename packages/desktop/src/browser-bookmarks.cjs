'use strict';
// BROWSER-IN-01 (boards BR13–BR18): the owner's bookmarks — the bookmarks bar and Other bookmarks, with
// folders two levels deep. Kept in the Browser profile (bookmarks.json). Each site's own icon is fetched
// once, the same safe way as start-page icons (separate session, public addresses only).
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { fetchIcon, webUrl, validIcon } = require('./browser-start.cjs');

const MAX_LINKS = 500;
const MAX_FOLDERS = 100;
const MAX_DEPTH = 2; // a folder may hold folders; those hold links only
const ID = /^[a-f0-9-]{36}$/;
const cleanName = v => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80);

/**
 * Checks and cleans a whole tree as the owner sent it. Known ids and addresses keep their saved icon.
 * Throws on anything outside the shape (web addresses only, depth, counts).
 */
function cleanTree(input, before) {
  const icons = new Map();
  const remember = list => { for (const x of list || []) { if (x.type === 'folder') remember(x.children); else if (x.icon) icons.set(x.url, x.icon); } };
  remember(before?.bar); remember(before?.other);
  let links = 0, folders = 0;
  const walk = (list, depth) => {
    if (!Array.isArray(list)) throw Error('Bookmarks must be a list');
    return list.map(x => {
      if (!x || typeof x !== 'object') throw Error('Bad bookmark');
      const id = typeof x.id === 'string' && ID.test(x.id) ? x.id : randomUUID();
      if (x.type === 'folder') {
        if (depth >= MAX_DEPTH) throw Error('Folders go two levels deep');
        if (++folders > MAX_FOLDERS) throw Error('Too many folders');
        return { id, type: 'folder', name: cleanName(x.name) || 'Folder', children: walk(x.children || [], depth + 1) };
      }
      const url = webUrl(x.url);
      if (!url) throw Error('Web addresses only');
      if (++links > MAX_LINKS) throw Error('Too many bookmarks');
      const name = cleanName(x.name) || new URL(url).hostname.replace(/^www\./, '');
      const icon = icons.get(url);
      return { id, type: 'link', name, url, ...(icon ? { icon } : {}) };
    });
  };
  return { bar: walk(input?.bar ?? [], 0), other: walk(input?.other ?? [], 0) };
}

function createBookmarkStore({ profileDir, fetch, mayLoad = async () => true }) {
  const file = path.join(profileDir, 'bookmarks.json');
  let data = null, loading = null;
  const pending = new Set();
  async function load() {
    if (data) return data;
    loading ??= fs.readFile(file, 'utf8').then(raw => {
      const v = JSON.parse(raw);
      const tree = cleanTree(v, v);
      // Icons saved earlier are kept only when they are images.
      const keep = list => list.forEach(x => { if (x.type === 'folder') keep(x.children); else if (x.icon && !validIcon(x.icon)) delete x.icon; });
      keep(tree.bar); keep(tree.other);
      return { ...tree, showBar: v.showBar !== false };
    }).catch(() => ({ bar: [], other: [], showBar: true }));
    data = await loading;
    return data;
  }
  async function save() {
    await fs.mkdir(profileDir, { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data), { mode: 0o600 });
    await fs.rename(tmp, file);
  }
  const eachLink = (fn) => { const go = list => list.forEach(x => (x.type === 'folder' ? go(x.children) : fn(x))); go(data.bar); go(data.other); };
  function fillIcons() {
    if (!fetch) return;
    eachLink(link => {
      if (link.icon || pending.has(link.url)) return;
      pending.add(link.url);
      void fetchIcon(fetch, link.url, mayLoad).then(async icon => {
        pending.delete(link.url);
        if (!icon) return;
        let changed = false;
        eachLink(x => { if (x.url === link.url && !x.icon) { x.icon = icon; changed = true; } });
        if (changed) await save().catch(() => {});
      });
    });
  }
  return {
    async view() { const d = await load(); return JSON.parse(JSON.stringify({ bar: d.bar, other: d.other, showBar: d.showBar })); },
    /** Replace the whole tree (order, folders, names, adds, removes). */
    async setTree(input) {
      const d = await load();
      const tree = cleanTree(input, d);
      d.bar = tree.bar; d.other = tree.other;
      await save();
      fillIcons();
      return this.view();
    },
    async setShowBar(on) { const d = await load(); d.showBar = on === true; await save(); },
    /** For agents: every link with its folder path, newest last. */
    async list() {
      const d = await load(); const out = [];
      const go = (list, where) => list.forEach(x => (x.type === 'folder' ? go(x.children, [...where, x.name]) : out.push({ name: x.name, url: x.url, where: where.join(' › ') })));
      go(d.bar, ['Bookmarks bar']); go(d.other, ['Other bookmarks']);
      return out;
    },
  };
}

module.exports = { createBookmarkStore, cleanTree, MAX_LINKS };
