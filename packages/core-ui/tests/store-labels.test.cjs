// STORE-LABELS-01: an app with a paid plan never says "Free"; an unfinished app says "In development".
require('./load.cjs');const {test}=require('node:test'),assert=require('node:assert/strict');
const {priceWord}=require('../src/StoreView.tsx');
const fs=require('node:fs'),path=require('node:path');

test('the price word follows the item, and missing means Free', () => {
  assert.equal(priceWord({pricing:'free_plan'}),'Free plan');
  assert.equal(priceWord({pricing:'paid'}),'Paid');
  assert.equal(priceWord({pricing:'free'}),'Free');
  assert.equal(priceWord({}),'Free');
});

test('the App Store shows the price word and the In development chip, never a fixed Free', () => {
  const src=fs.readFileSync(path.join(__dirname,'../src/StoreView.tsx'),'utf8');
  assert.ok(!/<span>Free<\/span>|className="st-chip">Free</.test(src),'no hard-coded Free label');
  assert.match(src,/In development/);
  assert.match(src,/st-plans/);
});
