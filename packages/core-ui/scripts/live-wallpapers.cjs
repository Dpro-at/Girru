'use strict';
/**
 * The files of the wallpapers in <data folder>/wallpapers/<id>/, for this window and the desktop window only,
 * and the weather of a city for them. Nothing else in the data folder can be reached from here.
 */
const fs = require('node:fs'), path = require('node:path');
const { worldPage, WORLD_CSP } = require('./genvr-assets.cjs');
const { WALLPAPER_CITIES, wallpaperId } = require('../src/wallpapers-contract.js');
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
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
    const base = path.join(fs.realpathSync(dataDir), 'wallpapers', id), file = path.join(base, ...parts);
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

function createLiveWallpapers({ dataDir, weather = createWeather() } = {}) {
  return async function serve(req, res, raw, send) {
    if (!raw.startsWith('/live-wallpapers/')) return false;
    if (!previewOn(dataDir)) { send(404); return true; }
    if (!['GET', 'HEAD'].includes(req.method)) { send(405); return true; }
    if (req.headers.authorization || req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0)) { send(400); return true; }
    const url = new URL(raw, 'http://127.0.0.1'), [id, ...parts] = url.pathname.slice('/live-wallpapers/'.length).split('/');
    res.setHeader('Content-Security-Policy', CSP); res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    if (parts.length === 1 && parts[0] === 'weather') {
      const city = url.searchParams.get('city');
      if (!wallpaperId(id) || !city || !Object.hasOwn(WALLPAPER_CITIES, city)) { send(404); return true; }
      try { send(200, await weather(city)); } catch { send(503, { code: 'weather_unavailable' }); }
      return true;
    }
    // A world made in GenVR has no page of its own: the world player of the GenVR on this computer shows it.
    if (parts.length === 1 && parts[0] === 'index.html' && wallpaperAsset(dataDir, id, ['world.json'])) {
      const page = Buffer.from(worldPage(wallpaperAsset(dataDir, id, ['cover.jpg']) ? 'cover.jpg' : ''));
      res.setHeader('Content-Security-Policy', WORLD_CSP);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': page.length, 'Cache-Control': 'no-cache' }); res.end(req.method === 'HEAD' ? undefined : page);
      return true;
    }
    const asset = parts[0] === 'people' ? wallpaperId(id) && characterAsset(dataDir, parts) : wallpaperAsset(dataDir, id, parts);
    if (!asset) { send(404); return true; }
    res.writeHead(200, { 'Content-Type': asset.type, 'Content-Length': asset.size, 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') res.end();
    else fs.createReadStream(asset.file).on('error', () => res.destroy()).pipe(res);
    return true;
  };
}
module.exports = { createLiveWallpapers, createWeather, wallpaperAsset, characterAsset };
