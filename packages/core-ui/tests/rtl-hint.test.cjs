const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('in a right-to-left window, the hint of an empty field starts on the right, and typed text still decides for itself', t => {
  const { JSDOM } = require('../../backend/node_modules/jsdom');
  const css = fs.readFileSync(path.join(__dirname, '../src/styles.css'), 'utf8'), rule = css.split('\n').filter(x => x.includes(':placeholder-shown'));
  assert.equal(rule.length, 1);
  for (const dir of ['rtl', 'ltr']) for (const tag of ['input', 'textarea']) for (const text of ['', 'Hello']) {
    const { window } = new JSDOM(`<html dir="${dir}"><style>${rule[0]}</style><${tag} dir="auto" placeholder="Hint"></${tag}>`);
    t.after(() => window.close());
    const field = window.document.querySelector(tag); field.value = text;
    assert.equal(window.getComputedStyle(field).direction === 'rtl', dir === 'rtl' && !text, `${tag} in a ${dir} window, text: "${text}"`);
  }
});
