// The phone demo in a browser at phone size, for working on the sample company without Xcode:
//   node packages/mobile/demo/prepare.mjs && node packages/mobile/demo/preview.mjs [en|de]
// then open http://127.0.0.1:41554/. The page thinks it runs inside the phone app.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoScript } from './prepare.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../ios/DemoPage');
const port = Number(process.env.PORT ?? 41554), language = process.argv[2] === 'de' ? 'de' : 'en';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.gif': 'image/gif', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8' };

createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  const send = (type, body) => { res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
  if (path === '/demo.js') return send(types['.js'], `window.girruShell = Object.freeze({ platform: 'ios', bridge: 1, language: '${language}', demo: true });\nwindow.girruDemoMisses = [];\n${demoScript()}`);
  if (path.startsWith('/api/')) { res.writeHead(500); return res.end(); }
  const file = normalize(path === '/' ? '/index.html' : path);
  let data;
  try { data = readFileSync(join(root, file)); } catch { res.writeHead(404); return res.end(); }
  if (file === '/index.html') data = data.toString('utf8').replace('<head>', '<head><script src="/demo.js"></script>');
  // The page only accepts the phone app's own origin; here that is this server.
  if (extname(file) === '.js') data = data.toString('utf8').replaceAll('girru-app://computer', `http://127.0.0.1:${port}`);
  send(types[extname(file)] ?? 'application/octet-stream', data);
}).listen(port, '127.0.0.1', () => console.log(`Phone demo (${language}): http://127.0.0.1:${port}/`));
