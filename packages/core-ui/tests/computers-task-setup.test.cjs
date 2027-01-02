require('./load.cjs');
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../src/ComputersSection.tsx'), 'utf8');
const words = lang => JSON.parse(fs.readFileSync(path.join(__dirname, `../../../locales/${lang}/computers-section.json`), 'utf8'));

test('the folder picker opens only from Task setup, on this computer, in the task area', () => {
  assert.equal(source.split('setWorksOn(true)').length - 1, 1);
  const tasks = source.slice(source.indexOf('{working.length ?'), source.indexOf('{/* CP3b'));
  assert.match(tasks, /\{isSelf && <p><button[^\n]*setWorksOn\(true\)/);
  assert.match(source, /\{worksOn && <ComputerWorksOn /);
});

test('the status line, the menu and About this computer say nothing about projects', () => {
  const about = source.slice(source.indexOf('const inspectorPane'), source.indexOf('return <section className="computers"'));
  assert.ok(about.length > 0);
  assert.doesNotMatch(about, /dispatchOptions|setWorksOn|name="folder"/);
  const menu = source.slice(source.indexOf('const menuFor ='), source.indexOf('const menuForSelf'));
  assert.ok(menu.length > 0);
  assert.doesNotMatch(menu, /setInspector|project/i);
  assert.doesNotMatch(source.slice(source.indexOf('const status ='), source.indexOf('main = <div className="computers-main">', source.indexOf('const status ='))), /project|dispatchOptions/i);
});

test('Task setup has its words in every language', () => {
  for (const lang of ['en', 'de', 'ar']) {
    const all = words(lang);
    assert.ok(all.taskSetup, lang);
    for (const gone of ['project', 'project2', 'noneYet', 'noneYetChooseItsFolder', 'change', 'chooseAFolder', 'statusWorksOn', 'statusNoProject']) assert.equal(gone in all, false, `${lang}: ${gone}`);
  }
});
