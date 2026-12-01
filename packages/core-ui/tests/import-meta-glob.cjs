/* The bundler's import.meta.glob for tests: same keys (paths as written) and the same
   eager / lazy shapes, for the plain `dir/*` and `dir/*\/*.json` patterns the source uses. */
const fs = require('node:fs');
const path = require('node:path');
function toRegExp(pattern) {
  const escape = p => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  // `**/` matches any folders (as in the bundler's negative patterns), `*` one name part.
  return new RegExp('^' + pattern.split('**/').map(part => part.split('*').map(escape).join('[^/]+')).join('(?:.*/)?') + '$');
}
function walk(dir, depth, prefix, out) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const rel = prefix + e.name;
    if (e.isDirectory() && depth > 0) walk(path.join(dir, e.name), depth - 1, rel + '/', out);
    else if (e.isFile()) out.push(rel);
  }
}
function glob(fromDir, patterns, options = {}) {
  const list = Array.isArray(patterns) ? patterns : [patterns];
  const keep = list.filter(p => !p.startsWith('!')), drop = list.filter(p => p.startsWith('!')).map(p => toRegExp(p.slice(1)));
  const result = {};
  for (const pattern of keep) {
    const fixed = pattern.slice(0, pattern.indexOf('*')).replace(/[^/]*$/, '');
    const depth = pattern.slice(fixed.length).split('/').length - 1;
    const found = [];
    walk(path.resolve(fromDir, fixed), depth, fixed, found);
    const want = toRegExp(pattern);
    for (const key of found.sort()) {
      if (!want.test(key) || drop.some(d => d.test(key))) continue;
      const read = () => { const value = JSON.parse(fs.readFileSync(path.resolve(fromDir, key), 'utf8')); return options.import === 'default' ? value : { default: value }; };
      result[key] = options.eager ? read() : () => Promise.resolve().then(read);
    }
  }
  return result;
}
module.exports = { glob };
