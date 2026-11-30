'use strict';
// MEM-IMPORT-SELF follow-up (Mac live check): every night-work reader the UI makes is disposed,
// so closed pages stop asking for the night status every 2 seconds while night work runs.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const src = join(__dirname, '..', 'src');
test('each NightWorkController made in the UI is disposed', () => {
  for (const f of readdirSync(src).filter(n => /\.tsx?$/.test(n))) {
    const text = readFileSync(join(src, f), 'utf8');
    for (const m of text.matchAll(/(?:const|let)\s+(\w+)\s*=\s*(?:useMemo\(\(\)\s*=>\s*)?(?:[^;\n]*\?\s*)?new NightWorkController\(/g)) {
      assert.match(text, new RegExp(`\\b${m[1]}\\??\\.dispose\\(\\)`), `${f}: ${m[1]} is never disposed`);
    }
  }
});
