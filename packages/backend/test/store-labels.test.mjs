// STORE-LABELS-01: price, plans and stage are read from the store index, with safe defaults.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStoreIndex } from '../src/services/store-index.ts';

const item = (extra) => ({ id: 'girru:x', kind: 'app', source: 'girru', name: 'X', category: 'developer', ...extra });
const parse = (extra) => parseStoreIndex({ schema: 1, featured: null, collections: [], items: [item(extra)] }).items[0];

test('missing fields add nothing (free and ready)', () => {
  const x = parse({});
  assert.ok(!('pricing' in x) && !('stage' in x) && !('plans' in x), 'a plain item keeps its old shape');
});
test('a free plan with its lines, and a preview stage', () => {
  const x = parse({ pricing: 'free_plan', plans: ['Free: one website.'], stage: 'preview' });
  assert.equal(x.pricing, 'free_plan'); assert.equal(x.stage, 'preview'); assert.deepEqual(x.plans, ['Free: one website.']);
});
test('unknown values fall back to free and ready', () => {
  const x = parse({ pricing: 'cheap', stage: 'soon' });
  assert.ok(!('pricing' in x) && !('stage' in x));
});
// STORE-PRICING-01: pay as you go, who bills, and a kind this Girru does not know yet.
test('usage keeps who bills; billedBy alone on a free item is dropped', () => {
  const x = parse({ pricing: 'usage', billedBy: 'provider' });
  assert.equal(x.pricing, 'usage'); assert.equal(x.billedBy, 'provider');
  const y = parse({ pricing: 'free', billedBy: 'provider' });
  assert.ok(!('pricing' in y) && !('billedBy' in y));
  const z = parse({ pricing: 'other', billedBy: 'someone' });
  assert.equal(z.pricing, 'other'); assert.ok(!('billedBy' in z));
});
