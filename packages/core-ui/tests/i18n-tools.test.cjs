require('./load.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const repo = path.resolve(__dirname, '..', '..', '..');
const finder = require(path.join(repo, 'scripts', 'i18n', 'find-hardcoded.cjs'));
const mover = require(path.join(repo, 'scripts', 'i18n', 'move-text.cjs'));
const checker = require(path.join(repo, 'scripts', 'i18n', 'check.cjs'));
const pseudo = require('../src/pseudo-locales.ts');
const i18n = require('../src/i18n.tsx');

const temp = (name, text) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-tools-')); const file = path.join(dir, name); fs.writeFileSync(file, text); return file; };

test('finder: reads JSX text, text attributes, user fields and messages with their line; skips code, lang="en", <code> and i18n-ignore', () => {
  const file = temp('Screen.tsx', [
    "export function Screen({ n }: { n: number }) {",
    "  const [e, setError] = useState('');",
    "  const tabs = [{ id: 'chat', label: 'Chat window' }];",
    "  const go = () => setError('Could not save.');",
    "  return <div className=\"flex gap-2 px-3\" title=\"Open the board\">",
    "    Save changes",
    "    <span aria-label={n > 1 ? 'Many files' : 'One file'}>{`${n} files`}</span>",
    "    <code>npm run build</code>",
    "    <small lang=\"en\">Developer note</small>",
    "    {/* i18n-ignore */}",
    "    <b>Ignored words</b>",
    "    <i>{'agent-player.db'}</i>",
    "  </div>;",
    "}",
  ].join('\n'));
  const hits = finder.scanFile(file, 'interface').map(h => `${h.line}:${h.text}`);
  assert.deepEqual(hits.sort(), ['3:Chat window', '4:Could not save.', '5:Open the board', '6:Save changes', '7:Many files', '7:One file', '7:{…} files'].sort());
  assert.equal(finder.words('px-3 flex gap-2'), null);
  assert.equal(finder.words('agent_player.db'), null);
  assert.equal(finder.words('Done.'), 'Done.');
  assert.equal(finder.words('Girru'), null, 'product names stay');
});

test('finder: server replies, CLI output and desktop menus are their own parts', () => {
  const server = temp('route.ts', "app.get('/x', async (req, reply) => reply.code(404).send({ error: 'Card not found', code: 'card_missing' }));\nconst log = { message: 'not shown' };");
  assert.deepEqual(finder.scanFile(server, 'server').map(h => h.text), ['Card not found']);
  const cli = temp('cmd.ts', "console.log(chalk.green('Girru started'));\nprogram.option('-f, --force', 'Stop a running Girru first');");
  assert.deepEqual(finder.scanFile(cli, 'cli').map(h => h.text), ['Girru started', 'Stop a running Girru first']);
  const desktop = temp('menu.cjs', "Menu.buildFromTemplate([{ label: 'Quit Girru', role: 'quit' }]);\ndialog.showMessageBox(w, { message: 'Update now?', buttons: ['Cancel', 'Update'] });");
  assert.deepEqual(finder.scanFile(desktop, 'desktop').map(h => h.text).sort(), ['Cancel', 'Quit Girru', 'Update', 'Update now?']);
});

test('CI gate: a file may not have more hard-coded text than the baseline, and the repository is within it', () => {
  const result = { 'a.tsx': { part: 'interface', hits: [{ line: 1, text: 'A' }, { line: 2, text: 'B' }] }, 'b.tsx': { part: 'interface', hits: [{ line: 1, text: 'C' }] } };
  assert.deepEqual(finder.overBaseline(result, { 'a.tsx': 2 }).map(o => o.file), ['b.tsx']);
  assert.deepEqual(finder.overBaseline(result, { 'a.tsx': 1, 'b.tsx': 1 }).map(o => `${o.file}:${o.now}>${o.allowed}`), ['a.tsx:2>1']);
  const over = finder.overBaseline(finder.scan());
  assert.deepEqual(over.map(o => `${o.file}: ${o.hits.slice(0, 3).map(h => `${h.line} "${h.text}"`).join(', ')}`), [], 'new hard-coded text: move it to locales/en (docs/contributing/translations.md)');
});

test('mover: JSX whitespace is kept exactly as React shows it', () => {
  assert.equal(mover.cleanJsx('\n    Save\n    changes\n  '), 'Save changes');
  assert.equal(mover.cleanJsx(' Hello '), ' Hello ');
  assert.equal(mover.cleanJsx('Fish &amp; chips&nbsp;now'), 'Fish & chips now');
});

test('mover: moves text into the area file, one sentence with values and inline elements, and the English on screen stays the same', () => {
  const source = [
    "export function Box({ name, count }: { name: string; count: number }) {",
    "  return <section title=\"Your files\">",
    "    <h2>Files</h2>",
    "    <p>Hello <b>{name}</b>, you have {count} new files.</p>",
    "    <input placeholder={`Search ${name}`}/>",
    "    <button type=\"button\">Save</button>{' '}<button type=\"button\">Save</button>",
    "    <code>npm test</code>",
    "    <p>Allow {count === 1 ? name : `${count} agents`} to {name.toLowerCase()} without asking you?</p>",
    "    <p>Use <b>Keep it</b> to stay.</p>",
    "  </section>;",
    "}",
  ].join('\n');
  const file = temp('Box.tsx', source);
  const table = {};
  const { moved, text } = mover.moveFile(file, 'demo', table, { dry: true });
  assert.ok(moved >= 5);
  for (const v of ['Files', 'Hello {b}, you have {count} new files.', 'Save', 'Search {name}', 'Your files', 'Keep it']) assert.ok(Object.values(table).includes(v), v);
  assert.doesNotMatch(text, /[A-Za-z]\{(?:tr|trn)\('/, 'no letter is left in front of a moved text');
  assert.match(text, /trn\('demo\.helloYouHaveNewFiles', \{ b: <b>\{name\}<\/b>, count: count \}\)/);
  assert.match(text, /placeholder=\{tr\('demo\.search', \{ name: String\(name\) \}\)\}/);
  assert.match(text, /<code>npm test<\/code>/, 'commands stay');
  assert.match(text, /^import \{ tr, trn \} from '[^']*i18n';$/m);
  // Rendered with English, the moved screen shows exactly what the original showed.
  const english = Object.fromEntries(Object.entries(table).map(([k, v]) => [`demo.${k}`, v]));
  const t = (key, vars) => i18n.translate(english, 'en', key, vars);
  const tn = (key, nodes, vars) => i18n.withNodes(t(key, vars), nodes);
  const compile = code => {
    const ts = require('../node_modules/typescript');
    const js = ts.transpileModule(code.replace(/^import .*$/m, ''), { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
    const m = { exports: {} };
    require('node:vm').runInNewContext(js, { module: m, exports: m.exports, React, tr: t, trn: tn, String });
    return m.exports.Box;
  };
  const props = { name: 'Mira', count: 3 };
  assert.equal(renderToStaticMarkup(React.createElement(compile(text), props)), renderToStaticMarkup(React.createElement(compile(source), props)));
});

test('mover: module-level fields become getters; compared strings stay in the code', () => {
  const file = temp('tabs.ts', "export const TABS = [{ id: 'a', label: 'All chats' }, { id: 'b', label: 'Done' }];\nexport const isDone = (t: { label: string }) => t.label === 'Done';\n");
  const table = {};
  const { text } = mover.moveFile(file, 'demo', table, { dry: true });
  assert.match(text, /get label\(\) \{ return tr\('demo\.allChats'\); \}/);
  assert.match(text, /label: 'Done'/, 'compared in code: a person moves it');
});

test('pseudo languages: accents and +40% keep placeholders and are offered but never picked automatically', () => {
  assert.equal(pseudo.accented('Save {name}'), '[!! Šáṽé {name} !!]');
  const long = pseudo.lengthened('Settings for {name}');
  assert.ok(long.replace('{name}', '').length >= Math.ceil('Settings for '.length * 1.4) - 1, long);
  assert.match(long, /\{name\}/);
  const list = i18n.availableLanguages();
  assert.ok(list.some(l => l.code === 'en-XA') && list.some(l => l.code === 'en-XL'));
  assert.equal(i18n.pickLanguage('system', ['en-XA'], list).code, 'en', 'a computer never gets the test language');
  assert.equal(i18n.pickLanguage('en-XA', [], list).code, 'en-XA');
});

test('tr/trn: read the language on screen; without a provider they are English', () => {
  assert.equal(i18n.tr('signin.signInTitle'), 'Sign in');
  assert.equal(renderToStaticMarkup(React.createElement('p', null, i18n.trn('setup.terminalLabel', { name: React.createElement('b', null, 'Ollama') }))), '<p>Terminal · <b>Ollama</b></p>');
});

test('check: coverage per language and file, same-as-English listed, a file is accepted only when complete', () => {
  const c = checker.coverage({ a: 'Save', b: 'Open', n_one: '{count} file', n_other: '{count} files' }, { a: 'Speichern', b: 'Open', n_other: '{count} Dateien' });
  assert.equal(c.total, 3);
  assert.equal(c.done, 3);
  assert.deepEqual(c.same, ['b']);
  assert.deepEqual(checker.coverage({ a: 'Save', b: 'Open' }, { a: 'x' }).missing, ['b']);
  const result = checker.run();
  assert.deepEqual(result.problems, [], 'the repository language files pass');
  assert.ok(result.english.chat > 0 && result.english.cli > 0 && result.english.desktop > 0);
  assert.match(checker.markdown(result), /\| chat\.json \| Chat \|/);
});

test('check: a Store app i18n folder is checked the same way (third-party apps ship their own)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-i18n-'));
  fs.writeFileSync(path.join(dir, 'en.json'), JSON.stringify({ title: 'Prices', nested: { hello: 'Hi {{name}}' } }));
  fs.writeFileSync(path.join(dir, 'de.json'), JSON.stringify({ title: 'Preise', nested: { hello: 'Hallo' }, extra: 'x' }));
  const r = checker.checkAppFolder(dir);
  assert.equal(r.languages.de.percent, 100);
  assert.equal(r.problems.length, 2, r.problems.join('\n'));
});

test('phone: Swift literals with values become {argN}, language folders follow each platform', () => {
  const phone = require(path.join(repo, 'scripts', 'i18n', 'phone.cjs'));
  const src = 'Text("Hidden for safety: \\(fields.joined(separator: ", "))") + more';
  const lit = phone.readSwiftLiteral(src, src.indexOf('"') + 1);
  assert.equal(lit.text, 'Hidden for safety: {arg1}');
  assert.equal(src.slice(lit.end), ') + more');
  assert.equal(phone.androidFolder('de'), 'values-de');
  assert.equal(phone.androidFolder('pt-BR'), 'values-pt-rBR');
  assert.equal(phone.androidFolder('zh-Hant'), 'values-b+zh+Hant');
  const en = phone.english();
  assert.ok(Object.keys(en).some(k => k.startsWith('ios')) && Object.keys(en).some(k => !k.startsWith('ios')), 'both apps are read');
});

test('a language change redraws the page below the session: the session layer is never remounted', () => {
  const read = f => fs.readFileSync(path.join(repo, 'packages', 'core-ui', 'src', f), 'utf8');
  // AuthBoundary cancels the session when it unmounts, so the provider must not key its children.
  assert.doesNotMatch(read('i18n.tsx'), /<I18nContext\.Provider[^\n]*key=/);
  assert.match(read('SignedInShell.tsx'), /return <LanguageScope><AgentFacesProvider/);
  assert.match(read('PublicShell.tsx'), /<LanguageScope>\{children\}<\/LanguageScope>/);
});
