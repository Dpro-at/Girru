'use strict';
// I18N-01: the desktop window's own pages take their words from locales/<code>/desktop.json.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pageText, pickLanguage } = require('../src/page-text.cjs');
const { wordsFor, LOCALES } = require('./page-words.cjs');

const pages = path.join(__dirname, '..', 'src', 'pages');
const english = JSON.parse(fs.readFileSync(path.join(LOCALES, 'en', 'desktop.json'), 'utf8'));

function tempLocales(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-locales-'));
  for (const [file, data] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), JSON.stringify(data)); }
  return root;
}

test('Arabic system locales load the real right-to-left desktop catalogue', () => {
  for (const tag of ['ar-IQ', 'ar-EG', 'ar-SA']) {
    const page = pageText(LOCALES, [tag, 'en-US']);
    assert.equal(page.lang, 'ar');
    assert.equal(page.dir, 'rtl');
    assert.equal(page.messages['desktop.cancel'], 'إلغاء');
  }
});

test('the computer language is used only for a reviewed translation; English stays underneath', () => {
  const root = tempLocales({
    'en/meta.json': { name: 'English', nativeName: 'English', dir: 'ltr', status: 'reviewed' }, 'en/desktop.json': { cancel: 'Cancel', next: 'Next' },
    'de/meta.json': { name: 'German', nativeName: 'Deutsch', dir: 'ltr', status: 'reviewed' }, 'de/desktop.json': { cancel: 'Abbrechen', bad: '<b>x</b>' },
    'ar/meta.json': { name: 'Arabic', nativeName: 'العربية', dir: 'rtl', status: 'draft' }, 'ar/desktop.json': { cancel: 'إلغاء' },
  });
  try {
    const de = pageText(root, ['de-AT', 'en-US']);
    assert.equal(de.lang, 'de'); assert.equal(de.dir, 'ltr');
    assert.equal(de.messages['desktop.cancel'], 'Abbrechen');
    assert.equal(de.messages['desktop.next'], 'Next', 'a missing translation is English');
    assert.equal('desktop.bad' in de.messages, false, 'HTML is never passed on');
    assert.equal(pageText(root, ['ar-SA']).lang, 'en', 'a draft is not chosen by the computer language');
    assert.equal(pageText(path.join(root, 'nowhere'), ['de']).lang, 'en');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
  const list = [{ code: 'en', dir: 'ltr', status: 'reviewed' }, { code: 'zh-Hant', dir: 'ltr', status: 'reviewed' }, { code: 'pt-BR', dir: 'ltr', status: 'reviewed' }];
  assert.equal(pickLanguage(['zh-TW'], list).code, 'zh-Hant');
  assert.equal(pickLanguage(['zh-CN'], list).code, 'en');
  assert.equal(pickLanguage(['pt'], list).code, 'pt-BR');
});

test('page-text.js fills {placeholders}, plural forms and falls back to the key', () => {
  const t = wordsFor(['en']);
  assert.equal(t('desktop.screenRange', { from: 1, to: 24, total: 1200 }), '1–24 of 1,200');
  assert.equal(t('desktop.uninstallWarnOwnerAgents', { owner: 'A', count: 1 }), english.uninstallWarnOwnerAgents_one.replace('{owner}', 'A').replace('{count}', '1'));
  assert.equal(t('desktop.uninstallWarnOwnerAgents', { owner: 'A', count: 3 }), english.uninstallWarnOwnerAgents_other.replace('{owner}', 'A').replace('{count}', '3'));
  assert.equal(t('desktop.nothingHere'), 'desktop.nothingHere');
});

test('every page loads page-text.js first, and its English matches desktop.json', () => {
  for (const file of fs.readdirSync(pages).filter(f => f.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(pages, file), 'utf8');
    const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
    assert.equal(scripts[0], 'page-text.js', `${file} loads page-text.js before its own script`);
    for (const m of html.matchAll(/<(\w+)[^>]*\bdata-t="desktop\.([A-Za-z0-9]+)"([^>]*)>([^<]*)</g)) {
      const vars = Object.fromEntries([...m[0].matchAll(/data-t-var-([a-z]+)="([^"]*)"/g)].map(v => [v[1], v[2]]));
      const want = english[m[2]].replace(/\{([a-z]+)\}/gi, (w, n) => vars[n] ?? w);
      assert.equal(m[4], want, `${file}: data-t="desktop.${m[2]}"`);
    }
    for (const m of html.matchAll(/data-t-attr="([^"]+)"/g)) for (const pair of m[1].split(';')) assert.ok(pair.split(':')[1].slice('desktop.'.length) in english, `${file}: ${pair}`);
  }
});

test('the main process answers only its own file pages, and the preloads pass the words on', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.cjs'), 'utf8');
  assert.match(main, /ipcMain\.on\('girru:page-text', event => \{[\s\S]{0,400}event\.senderFrame\.url\.startsWith\(PAGES_URL\)[\s\S]{0,300}event\.returnValue = own \? pageWords : null;/);
  for (const preload of ['preload.cjs', 'meeting-screen-preload.cjs']) assert.match(fs.readFileSync(path.join(__dirname, '..', 'src', preload), 'utf8'), /exposeInMainWorld\('girruPageText', ipcRenderer\.sendSync\('girru:page-text'\)\)/);
  const preload = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload.cjs'), 'utf8');
  assert.ok(preload.indexOf("girruPageText") > preload.indexOf("window.location.protocol === 'file:'"), 'only local file pages get it');
});

test('staging copies only the runtime language files', () => {
  const { stageLocales } = require('../scripts/stage-payload.cjs');
  const from = tempLocales({ 'en/meta.json': {}, 'en/desktop.json': {}, 'en/server.json': {}, 'en/chat.json': {}, 'de/meta.json': {}, 'de/server-trading.json': {}, 'Bad/desktop.json': {} });
  const to = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-staged-'));
  try {
    stageLocales(from, to);
    const list = dir => fs.readdirSync(path.join(to, dir)).sort();
    assert.deepEqual(fs.readdirSync(to).sort(), ['de', 'en']);
    assert.deepEqual(list('en'), ['desktop.json', 'meta.json', 'server.json']);
    assert.deepEqual(list('de'), ['meta.json', 'server-trading.json']);
  } finally { fs.rmSync(from, { recursive: true, force: true }); fs.rmSync(to, { recursive: true, force: true }); }
});
