// Puts the phone demo together for the app: the built core-ui page, plus one script with the
// sample company, its faces and the answers. Run it before generating the Xcode project:
//   (cd packages/core-ui && npm run build -- --candidate --live-entry)
//   node packages/mobile/demo/prepare.mjs
// Output: packages/mobile/ios/DemoPage (never committed). An app built without it has no demo button.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const coreUi = join(here, '../../core-ui');
const require = createRequire(import.meta.url);

export function demoScript() {
  const faces = Object.fromEntries(readdirSync(join(here, 'faces')).map(name => [name, Object.fromEntries(readdirSync(join(here, 'faces', name)).filter(f => f.endsWith('.webp')).map(f => [f.slice(0, -5), readFileSync(join(here, 'faces', name, f)).toString('base64')]))]));
  return ['story.cjs', 'answers.cjs'].map(f => readFileSync(join(here, f), 'utf8')).join(`\nglobalThis.girruDemoFaces = ${JSON.stringify(faces)};\n`);
}

export function prepare(out = join(here, '../ios/DemoPage')) {
  const { manifest, files } = require(join(coreUi, 'scripts/build-artifacts.cjs')).readCurrent(coreUi, 'candidate');
  if (manifest.entryMode !== 'live-candidate') throw new Error('Build the page first: npm run build -- --candidate --live-entry (in packages/core-ui)');
  // A test build carries test accounts; it must never reach an app.
  if (!files.get('index.html').toString('utf8').includes('name="core-ui-dev-quick-login" content="disabled"')) throw new Error('This is a local test build of the page (dev quick login); build it again without that flag');
  rmSync(out, { recursive: true, force: true });
  for (const [name, data] of files) {
    if (name.startsWith('.')) continue;
    mkdirSync(dirname(join(out, name)), { recursive: true });
    writeFileSync(join(out, name), data);
  }
  writeFileSync(join(out, 'demo.js'), demoScript());
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(`Demo page: ${prepare()}`);
