const fs = require('node:fs');
const path = require('node:path');
const ts = require('../node_modules/typescript');
const { bindConsumerReact } = require('../scripts/react-runtime.cjs');
// A copy of this loader in another folder (react-resolution test) has no repo scripts nearby.
let englishSource = text => text;
try { ({ englishSource } = require('../../../scripts/i18n/english-source.cjs')); } catch { /* copied loader */ }
/*
 * I18N-ALL-01: the screens' words live in locales/en and the code says tr('<file>.<key>').
 * A test that reads a screen's source to look for its words (packages/core-ui/src, the desktop
 * or the CLI) gets the source with the English put back in place (scripts/i18n/english-source.cjs,
 * the exact inverse of the mover), so it keeps checking what people see. Only reads made by a
 * file in tests/ get this; compiling, the i18n tools and everything else read the real file.
 */
const realReadFileSync = fs.readFileSync;
const SOURCE_DIRS = ['core-ui/src', 'desktop/src', 'cli/src'].map(d => path.join(path.resolve(__dirname, '..', '..'), ...d.split('/')) + path.sep);
fs.readFileSync = function readFileSync(file, options) {
  const out = realReadFileSync.apply(this, arguments);
  if (typeof out !== 'string' || typeof file !== 'string' && !(file instanceof URL)) return out;
  const full = path.resolve(file instanceof URL ? file.pathname : file);
  if (!SOURCE_DIRS.some(d => full.startsWith(d)) || !/\.(?:tsx?|c?js)$/.test(full)) return out;
  const caller = (new Error().stack || '').split('\n')[2] || '';
  if (!/[\\/]tests[\\/](?!load\.cjs)[^\\/]+\.c?js:\d+:\d+\)?$/.test(caller.trim())) return out;
  return englishSource(out, full);
};
/* Pictures imported by the page: their bundled URL in the build, the file name in tests. */
for (const extension of ['.png', '.webp']) {
  require.extensions[extension] = (module, filename) => { module.exports = { __esModule: true, default: '/assets/' + path.basename(filename) }; };
}
for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, filename) => {
    bindConsumerReact(module, path.resolve(__dirname, '..'));
    const source = realReadFileSync(filename, 'utf8').replace(/import\.meta\.glob(?:<[^()\n]*?>)?\(/g, `require(${JSON.stringify(path.join(__dirname, 'import-meta-glob.cjs'))}).glob(${JSON.stringify(path.dirname(filename))}, `);
    const result = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } });
    module._compile(result.outputText, filename);
  };
}
