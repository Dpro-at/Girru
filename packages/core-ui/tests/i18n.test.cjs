require('./load.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const i18n = require('../src/i18n.tsx');
const { checkLocales, checkKeys, hardCoded, hardCodedPage, run, PARTS } = require('../scripts/i18n-check.cjs');

const lang = (code, dir = 'ltr', status = 'reviewed') => ({ code, name: code, nativeName: code, dir, status });

test('English comes from locales/en, falls back per key, fills placeholders and picks plural forms', () => {
  assert.equal(i18n.ENGLISH['signin.signInTitle'], 'Sign in');
  assert.equal(i18n.ENGLISH['setup.stepAccount'], 'Account');
  const ar = { 'signin.signInTitle': 'تسجيل الدخول', 'setup.foldersDenied_few': ' · {count} مجلدات', 'setup.foldersDenied_other': ' · {count} مجلد' };
  assert.equal(i18n.translate(ar, 'ar', 'signin.signInTitle'), 'تسجيل الدخول');
  assert.equal(i18n.translate(ar, 'ar', 'signin.cancel'), 'Cancel', 'a missing translation shows English');
  assert.equal(i18n.translate(ar, 'ar', 'nowhere.atAll'), 'nowhere.atAll', 'a missing English key shows the key');
  assert.equal(i18n.translate({}, 'en', 'setup.terminalLabel', { name: 'Ollama' }), 'Terminal · Ollama');
  assert.equal(i18n.translate({}, 'en', 'setup.terminalLabel'), 'Terminal · {name}', 'an unfilled placeholder stays visible');
  assert.equal(i18n.translate({}, 'en', 'setup.foldersDenied', { count: 1 }), ' · 1 folder denied access');
  assert.equal(i18n.translate({}, 'en', 'setup.foldersDenied', { count: 2 }), ' · 2 folders denied access');
  assert.equal(i18n.translate(ar, 'ar', 'setup.foldersDenied', { count: 3 }), ' · 3 مجلدات', 'Arabic plural rule (few)');
  assert.equal(i18n.translate({}, 'en', 'setup.scanProgress', { files: 1234, projects: '5', notes: '6' }), '1,234 files looked at · 5 projects · 6 notes');
});

test('German loads by explicit choice and renders localized counts and controls', async () => {
  const language = i18n.pickLanguage('de', ['en'], i18n.availableLanguages());
  assert.equal(language.nativeName, 'Deutsch');
  const messages = await i18n.loadLanguage(language.code);
  const t = (key, vars) => i18n.translate(messages, language.code, key, vars);
  assert.equal(t('signin.signInTitle'), 'Anmelden');
  assert.equal(t('files.proposedChange', { count: 1 }), '1 vorgeschlagene Änderung');
  assert.equal(t('files.proposedChange', { count: 2 }), '2 vorgeschlagene Änderungen');
  assert.equal(t('memory.usedIn', { count: 0 }), ' · in 0 Antworten verwendet');
  assert.equal(t('memory.usedIn', { count: 1 }), ' · in 1 Antwort verwendet');
  assert.equal(t('runs.theDetailsI', { value: t('runs.hideTheDetails') }), 'Details ausblenden (⌥⌘I)');
  assert.equal(t('board-task-links.agentsRemember', { count: 3 }), '3 Einträge im Gedächtnis der Agenten');
});

test('withNodes puts links and code into translated text without HTML', () => {
  const html = renderToStaticMarkup(React.createElement('p', null, i18n.withNodes('Run {command} there, not {other}.', { command: React.createElement('code', null, 'girru setup') })));
  assert.equal(html, '<p>Run <code>girru setup</code> there, not {other}.</p>');
  assert.equal(renderToStaticMarkup(React.createElement('p', null, i18n.withNodes('<b>x</b> {a}', { a: 'y' }))), '<p>&lt;b&gt;x&lt;/b&gt; y</p>', 'translated text is never HTML');
});

test('system languages select reviewed Arabic and German while explicit choices take precedence', () => {
  const metas = Object.fromEntries(fs.readdirSync(path.resolve(__dirname, '../../../locales')).filter(d => fs.existsSync(path.resolve(__dirname, '../../../locales', d, 'meta.json')))
    .map(d => [`../../../locales/${d}/meta.json`, JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../locales', d, 'meta.json'), 'utf8'))]));
  const list = i18n.availableLanguages(metas);
  for (const tag of ['de', 'de-DE', 'de-AT', 'de-CH']) assert.equal(i18n.pickLanguage('system', [tag, 'en-US'], list).code, 'de', tag);
  assert.equal(i18n.pickLanguage('en', ['de-AT'], list).code, 'en', 'a chosen language stays');
  for (const tag of ['ar', 'ar-IQ', 'ar-SA', 'ar-EG']) {
    const language = i18n.pickLanguage('system', [tag, 'en-US'], list);
    assert.equal(language.code, 'ar', tag);
    assert.equal(language.dir, 'rtl');
    assert.equal(i18n.pickLanguage('en', [tag], list).code, 'en');
  }
  for (const tag of ['fr-FR', 'zh-TW']) assert.equal(i18n.pickLanguage('system', [tag], list).code, 'en', `${tag} is not finished yet`);
});

test('language choice: a chosen language wins; "system" follows the computer only to reviewed translations', () => {
  const list = [lang('en'), lang('ar', 'rtl', 'draft'), lang('de'), lang('pt-BR'), lang('zh-Hant')];
  assert.equal(i18n.pickLanguage('system', ['ar-SA', 'en-US'], list).code, 'en', 'a draft is not chosen automatically');
  assert.equal(i18n.pickLanguage('ar', ['en-US'], list).code, 'ar', 'the owner may choose a draft');
  assert.equal(i18n.pickLanguage('system', ['de-AT'], list).code, 'de');
  assert.equal(i18n.pickLanguage('system', ['pt'], list).code, 'pt-BR');
  assert.equal(i18n.pickLanguage('system', ['zh-TW'], list).code, 'zh-Hant');
  assert.equal(i18n.pickLanguage('system', ['zh-CN'], list).code, 'en', 'no Simplified Chinese yet');
  assert.equal(i18n.pickLanguage('fr', [], list).code, 'en', 'an unknown choice falls back to English');
  assert.equal(i18n.pickLanguage('system', [], []).code, 'en');
});

test('meta files: invalid ones are ignored, English first', () => {
  const list = i18n.availableLanguages({
    '../../../locales/en/meta.json': { name: 'English', nativeName: 'English', dir: 'ltr', status: 'reviewed' },
    '../../../locales/ar/meta.json': { name: 'Arabic', nativeName: 'العربية', dir: 'rtl', status: 'draft' },
    '../../../locales/xx/meta.json': { name: 'Broken', nativeName: 'x', dir: 'up', status: 'draft' },
    '../../../locales/Bad Code/meta.json': { name: 'Bad', nativeName: 'b', dir: 'ltr', status: 'draft' },
  });
  assert.deepEqual(list.map(l => l.code), ['en', 'ar']);
  assert.equal(list[1].dir, 'rtl');
});

test('a language loads only its own files', async () => {
  const files = {
    '../../../locales/ar/signin.json': async () => ({ signInTitle: 'دخول', bad: 7 }),
    '../../../locales/de/signin.json': async () => ({ signInTitle: 'Anmelden' }),
  };
  assert.deepEqual(await i18n.loadLanguage('ar', files), { 'signin.signInTitle': 'دخول' });
  assert.equal(await i18n.loadLanguage('en', files), i18n.ENGLISH);
});

test('the preference is stored only as "system" or a language code', () => {
  const store = new Map();
  const saved = globalThis.localStorage;
  globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  try {
    assert.equal(i18n.readLanguagePreference(), 'system');
    i18n.writeLanguagePreference('ar'); assert.equal(i18n.readLanguagePreference(), 'ar');
    i18n.writeLanguagePreference('<script>'); assert.equal(store.get('girru.language'), 'ar');
    store.set('girru.language', 'javascript:alert(1)'); assert.equal(i18n.readLanguagePreference(), 'system');
  } finally { globalThis.localStorage = saved; }
});

test('without a provider every screen is English and the shell says lang="en" dir="ltr"', () => {
  const Probe = () => { const { t, lang: code, dir } = i18n.useI18n(); return React.createElement('p', { lang: code, dir }, t('signin.signInTitle')); };
  assert.equal(renderToStaticMarkup(React.createElement(Probe)), '<p lang="en" dir="ltr">Sign in</p>');
});

test('check script: the repository language files and moved screens pass', () => {
  assert.deepEqual(run(), []);
});

test('check script: catches wrong placeholders, unknown keys, HTML, bad meta and hard-coded text', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'locales-'));
  const write = (file, data) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), JSON.stringify(data)); };
  write('en/meta.json', { name: 'English', nativeName: 'English', dir: 'ltr', status: 'reviewed' });
  write('en/chat.json', { hello: 'Hello {name}', files_one: '{count} file', files_other: '{count} files' });
  write('ar/meta.json', { name: 'Arabic', nativeName: 'العربية', dir: 'sideways', status: 'draft' });
  write('ar/chat.json', { hello: 'مرحبا {nom}', files_few: '{count} ملفات', extra: 'x', files_many: '<b>{count}</b>' });
  write('ar/nothing.json', { a: 'b' });
  const { problems } = checkLocales(root);
  const text = problems.join('\n');
  assert.match(text, /ar\/meta\.json: needs/);
  assert.match(text, /"hello" must keep the placeholders \{name\}/);
  assert.match(text, /"extra" is not in English/);
  assert.match(text, /"files_many" contains HTML/);
  assert.match(text, /English has no nothing\.json/);
  assert.doesNotMatch(text, /files_few/, 'a plural form English does not have is fine');

  const src = path.join(root, 'App.tsx');
  fs.writeFileSync(src, "const a = t('chat.hello'); const b = t('chat.missing'); const c = t('chat.files', { count: 2 });\n"
    + "export const X = () => <div title=\"Close it\"><b>Girru</b>Plain words{busy ? 'Wait…' : t('chat.hello')}<span lang=\"en\">Developer only</span><i aria-label={t('chat.hello')}/></div>;\n");
  assert.deepEqual(checkKeys({ chat: { hello: 'Hello', files_one: '', files_other: '', unused: 'x' } }, [src]).sort(), [
    '"chat.missing" is used in the app but missing from locales/en/chat.json',
    'locales/en/chat.json: "unused" is not used anywhere',
  ]);
  assert.deepEqual(hardCoded(src).map(h => h.replace(/^App\.tsx:\d+: /, '')), ['"Close it"', '"Plain words"', '"Wait…"']);
  fs.rmSync(root, { recursive: true, force: true });
});

test('check script: each part owns its files, and desktop pages need a data-t key for every word', () => {
  const part = area => PARTS.find(p => p.owns(area)).name;
  assert.deepEqual(['server', 'server-trading', 'desktop', 'phone', 'signin', 'trading'].map(part), ['server', 'server', 'desktop', 'phone', 'interface', 'interface']);
  assert.equal(Object.keys(i18n.ENGLISH).some(k => /^(?:server|server-[a-z0-9-]+|desktop|phone|cli)\./.test(k)), false, 'server and desktop words are not in the interface bundle');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-'));
  try {
    const html = path.join(root, 'page.html');
    fs.writeFileSync(html, '<title>Girru</title><h1 data-t="desktop.a">Fine</h1><p>Plain words</p><input placeholder="Find it" aria-label="Find it" data-t-attr="aria-label:desktop.b"><img alt="Girru"><script>const x = "ignored";</script>');
    assert.deepEqual(hardCodedPage(html), ['page.html: "Plain words"', 'page.html: placeholder="Find it"']);
    const js = path.join(root, 'page.js');
    fs.writeFileSync(js, "a.textContent = t('desktop.a'); b.textContent += ` ${t('desktop.b')}`; c.textContent = 'Loose words';");
    assert.deepEqual(hardCodedPage(js), ['page.js: "Loose words"']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
  const keysDir = fs.mkdtempSync(path.join(os.tmpdir(), 'keys-'));
  const src = path.join(keysDir, 'page.html');
  fs.writeFileSync(src, '<b data-t="desktop.a"></b><i data-t-attr="title:desktop.b;aria-label:desktop.c"></i>');
  try { assert.deepEqual(checkKeys({ desktop: { a: '', b: '', c: '', d: '' } }, [src]), ['locales/en/desktop.json: "d" is not used anywhere']); }
  finally { fs.rmSync(keysDir, { recursive: true, force: true }); }
});
