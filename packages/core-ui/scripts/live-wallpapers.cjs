'use strict';
/**
 * The files of the wallpapers in <data folder>/wallpapers/<id>/, for this window and the desktop window only,
 * and the weather of a city for them. Nothing else in the data folder can be reached from here.
 */
const fs = require('node:fs'), path = require('node:path'), { createHmac, randomBytes } = require('node:crypto');
const { worldPage, WORLD_CSP } = require('./genvr-assets.cjs');
const { WALLPAPER_CITIES, wallpaperId } = require('../src/wallpapers-contract.js');
/**
 * A painted room brings its own code, maybe from somebody else, so it runs in a closed box: `sandbox` gives the page an
 * origin of its own (no app page, no cookies, no storage, every /api request is refused as a foreign one), and it may load
 * only from its own folder. The way to that folder has a key made new at every start, so no other page can use it.
 */
const roomCsp = base => `sandbox allow-scripts; default-src 'none'; script-src ${base}; style-src ${base} 'unsafe-inline'; img-src ${base} data: blob:; media-src ${base} blob:; font-src ${base} data:; connect-src ${base} blob: data:; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri ${base}; form-action 'none'; frame-ancestors 'self'`;
/** Our page around the room's player.js and player.css; the room's own index.html is never used. The app tells the room only where the pointer stands. */
const roomPage = base => `<!doctype html><html lang="en"><meta charset="utf-8"><base href="${base}"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Live wallpaper</title><link rel="stylesheet" href="player.css"><body><script src="girru-room.js"></script><script type="module" crossorigin src="player.js"></script></body></html>`;
const ROOM_JS = "addEventListener('message',e=>{const x=e.source===parent&&e.data?.girruPointer;if(typeof x==='number'&&Number.isFinite(x))window.girruPointer?.(Math.max(-1,Math.min(1,x)));});";
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg' };
const MAX = 32 * 1024 * 1024, MAX_WORLD = 80 * 1024 * 1024, PART = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}(?:\.[a-z0-9]{2,5})?$/;
const API = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';

/** Real weather from MET Norway, asked by this computer for the city only; kept until the time they name. */
function createWeather({ fetcher = fetch, now = Date.now } = {}) {
  const kept = {};
  async function load(name) {
    const k = kept[name] ??= { until: 0, wait: 0 };
    if (k.steps && now() < k.until) return k;
    if (k.busy) return k.busy;
    if (now() < k.wait) { if (k.steps) return k; throw Error('waits'); }
    return k.busy = (async () => {
      try {
        const [, lat, lon] = WALLPAPER_CITIES[name];
        const a = await fetcher(`${API}?lat=${lat}&lon=${lon}`, { headers: { 'User-Agent': 'Girru/1 https://girru.dev', ...(k.since ? { 'If-Modified-Since': k.since } : {}) }, redirect: 'error', signal: AbortSignal.timeout(8000) });
        if (a.status !== 304) { if (!a.ok) throw Error('MET ' + a.status); const steps = (await a.json()).properties.timeseries.slice(0, 48); if (!steps.length) throw Error('empty'); k.steps = steps; k.since = a.headers.get('last-modified'); }
        k.until = Math.max(now() + 60000, Date.parse(a.headers.get('expires')) || 0) + Math.random() * 60000;
        return k;
      } catch (e) { k.wait = now() + 5 * 60000; if (k.steps) return k; throw e; } finally { k.busy = null; }
    })();
  }
  return async name => {
    const k = await load(name), t = now(), step = k.steps.findLast(v => Date.parse(v.time) <= t) ?? k.steps[0], i = step.data.instant.details, n = step.data.next_1_hours ?? step.data.next_6_hours;
    return { symbol: n?.summary.symbol_code ?? 'cloudy', cloud: i.cloud_area_fraction, wind: i.wind_speed, temperature: i.air_temperature, until: Math.min(k.until, Date.parse(step.time) + 3600000) };
  };
}

function wallpaperAsset(dataDir, id, parts) {
  const type = TYPES[path.extname(parts.at(-1) ?? '')];
  if (!dataDir || !wallpaperId(id) || !type || parts.length > 3 || !parts.every(p => PART.test(p))) return null;
  try {
    // An own one first, then one from the Store (Downloads keeps it). A room from the Store is never a world: that page would be ours.
    const root = fs.realpathSync(dataDir), own = path.join(root, 'wallpapers', id), store = !fs.existsSync(own);
    if (store && parts.join() === 'world.json') return null;
    const file = path.join(store ? path.join(root, 'downloads', `wallpaper-${id}`, 'files') : own, ...parts);
    if (fs.realpathSync(file) !== file) return null;
    const stat = fs.statSync(file);
    return stat.isFile() && stat.size <= (parts.join() === 'world.json' ? MAX_WORLD : MAX) ? { type, size: stat.size, file } : null;
  } catch { return null; }
}

/** The small people of a painted room are characters of Girru's own sets: read where they were downloaded, never copied. */
function characterAsset(dataDir, parts) {
  if (!dataDir || parts.length !== 3 || parts[0] !== 'people' || !/^(?:dark-wardrobe|midnight)$/.test(parts[1]) || !/^c\d{1,2}\.glb$/.test(parts[2])) return null;
  try {
    const file = path.join(fs.realpathSync(dataDir), 'downloads', 'girru-characters-2d', 'files', 'sets', parts[1], 'options', parts[2]);
    if (fs.realpathSync(file) !== file) return null;
    const stat = fs.statSync(file);
    return stat.isFile() && stat.size <= MAX ? { type: TYPES['.glb'], size: stat.size, file } : null;
  } catch { return null; }
}

/** The backend keeps wallpapers/.on while the owner has the preview switched on (services/wallpaper-switch.ts); asked on every request. */
function previewOn(dataDir) {
  try { return !!dataDir && fs.lstatSync(path.join(dataDir, 'wallpapers', '.on')).isFile(); } catch { return false; }
}

function createLiveWallpapers({ dataDir, weather = createWeather(), key = randomBytes(16).toString('hex') } = {}) {
  /** Each room has a key of its own: one room cannot ask for the files of another. */
  const roomKey = id => `~${createHmac('sha256', key).update(id).digest('hex').slice(0, 32)}`;
  return async function serve(req, res, raw, send) {
    if (!raw.startsWith('/live-wallpapers/')) return false;
    if (!previewOn(dataDir)) { send(404); return true; }
    if (!['GET', 'HEAD'].includes(req.method)) { send(405); return true; }
    if (req.headers.authorization || req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0)) { send(400); return true; }
    const url = new URL(raw, 'http://127.0.0.1'), [id, ...parts] = url.pathname.slice('/live-wallpapers/'.length).split('/'), ROOM = roomKey(id);
    const room = parts[0] === ROOM, foreign = req.headers.origin !== undefined || !['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site']);
    // The closed room asks as "null"; only with the key of this start. Everybody else must be this window.
    if (room) { parts.shift(); if (req.headers.origin !== undefined && req.headers.origin !== 'null') { send(403); return true; } res.setHeader('Access-Control-Allow-Origin', 'null'); res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'); }
    else if (foreign) { send(403); return true; }
    const text = (type, body, csp) => { const b = Buffer.from(body); res.setHeader('Content-Security-Policy', csp); res.writeHead(200, { 'Content-Type': type, 'Content-Length': b.length, 'Cache-Control': 'no-cache' }); res.end(req.method === 'HEAD' ? undefined : b); return true; };
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'"); res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    if (parts.length === 1 && parts[0] === 'weather') {
      const city = url.searchParams.get('city');
      if (!wallpaperId(id) || !city || !Object.hasOwn(WALLPAPER_CITIES, city)) { send(404); return true; }
      try { send(200, await weather(city)); } catch { send(503, { code: 'weather_unavailable' }); }
      return true;
    }
    // A world made in GenVR has no page of its own: the world player of the GenVR on this computer shows it.
    if (!room && parts.length === 1 && parts[0] === 'index.html') {
      if (wallpaperAsset(dataDir, id, ['world.json'])) return text('text/html; charset=utf-8', worldPage(wallpaperAsset(dataDir, id, ['cover.jpg']) ? 'cover.jpg' : ''), WORLD_CSP);
      if (!wallpaperAsset(dataDir, id, ['player.js']) || !/^127\.0\.0\.1:\d{1,5}$/.test(req.headers.host ?? '')) { send(404); return true; }
      const base = `http://${req.headers.host}/live-wallpapers/${id}/${ROOM}/`;
      return text('text/html; charset=utf-8', roomPage(base), roomCsp(base));
    }
    if (room && parts.length === 1 && parts[0] === 'girru-room.js') return text('text/javascript; charset=utf-8', ROOM_JS, "default-src 'none'");
    // Code and pages of a room are given only to its box, never to a page of this origin.
    if (!room && !wallpaperAsset(dataDir, id, ['world.json']) && !/\.(?:jpg|png|webp)$/.test(parts.at(-1) ?? '')) { send(404); return true; }
    if (room && /\.html$/.test(parts.at(-1) ?? '')) { send(404); return true; }
    const asset = parts[0] === 'people' ? wallpaperId(id) && characterAsset(dataDir, parts) : wallpaperAsset(dataDir, id, parts);
    if (!asset) { send(404); return true; }
    res.writeHead(200, { 'Content-Type': asset.type, 'Content-Length': asset.size, 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') res.end();
    else fs.createReadStream(asset.file).on('error', () => res.destroy()).pipe(res);
    return true;
  };
}
module.exports = { createLiveWallpapers, createWeather, wallpaperAsset, characterAsset };
