// STORE-LABELS-01: an app with a paid plan never says "Free"; an unfinished app says "In development".
require('./load.cjs');const {test}=require('node:test'),assert=require('node:assert/strict');
const {priceWord,billedLine}=require('../src/StoreView.tsx');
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

// STORE-PRICING-01: pay as you go names who bills; a kind this Girru does not know never says Free.
test('pay as you go, See details, and the billed-by line', () => {
  assert.equal(priceWord({pricing:'usage'}),'Pay as you go');
  assert.equal(priceWord({pricing:'other'}),'See details');
  assert.equal(billedLine({pricing:'usage',billedBy:'provider',maker:'AI/ML API'}),'Billed by AI/ML API to your own account');
  assert.equal(billedLine({pricing:'free',billedBy:'provider',maker:'X'}),null);
  assert.equal(billedLine({pricing:'other',billedBy:'provider',maker:'X'}),null);
  assert.equal(billedLine({pricing:'paid',billedBy:'girru',maker:'X'}),null);
});
