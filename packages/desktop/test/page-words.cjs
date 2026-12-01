'use strict';
// I18N-01 test helper: the real English page words (locales/en/desktop.json) through the
// same path the app uses: page-text.cjs in main, pages/page-text.js in the page.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pageText } = require('../src/page-text.cjs');

const LOCALES = path.join(__dirname, '..', '..', '..', 'locales');
function wordsFor(system = ['en-US'], localesDir = LOCALES) {
  const window = { girruPageText: pageText(localesDir, system) };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'pages', 'page-text.js'), 'utf8'), { window, Intl });
  return window.girruT;
}
module.exports = { englishT: wordsFor(), wordsFor, LOCALES };
