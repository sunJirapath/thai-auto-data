// Run: node --test scripts/test_variants.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const file = path.join(__dirname, '..', 'site', 'variants.js');
const { list, coverage } = require(file);

const price = (variant, thb, extra) => ({ model_id: 'm', variant, price_thb: String(thb), price_type: 'list',
  effective_from: '', published_on: '', observed_on: '2026-10-13', status: 'verified', ...extra });
const spec = (variant, extra) => ({ model_id: 'm', variant, power_kw: '', ...extra });
const alias = (spec_variant, price_variant, model_id = 'm') => ({ model_id, spec_variant, price_variant });

test('matches on case and whitespace only and returns the original rows', () => {
  const p = price('MAX  2WD', 459990), s = spec(' Max 2wd ');
  const out = list([p], [s], []);
  assert.equal(out.length, 1);
  assert.equal(out[0].price, p);
  assert.equal(out[0].spec, s);
  assert.equal(out[0].spec.power_kw, '');
});

test('near names stay separate; unpriced specs are kept last', () => {
  const out = list([price('MAX', 2), price('PRO', 1)], [spec('EX2 Max')], []);
  assert.deepEqual(out.map(o => [o.variant, !!o.price, !!o.spec]),
    [['PRO', true, false], ['MAX', true, false], ['EX2 Max', false, true]]);
});

test('alias links only its own model, only to a recorded price', () => {
  const prices = [price('MAX', 2)], specs = [spec('EX2 Max')];
  assert.equal(list(prices, specs, [alias('ex2  max', 'max')])[0].price, prices[0]);
  assert.equal(list(prices, specs, [alias('ex2  max', 'max')]).length, 1);
  assert.equal(list(prices, specs, [alias('EX2 Max', 'MAX', 'other')]).length, 2);
  assert.equal(list(prices, specs, [alias('EX2 Max', 'Ultra')]).at(-1).price, null);
});

test('exact trim wins over an alias; one price can serve several specs', () => {
  const prices = [price('A', 1), price('B', 2)];
  assert.equal(list(prices, [spec('A')], [alias('A', 'B')])[0].price, prices[0]);
  const shared = list([prices[0]], [spec('X'), spec('Y')], [alias('X', 'A'), alias('Y', 'A')]);
  assert.deepEqual(shared.map(o => [o.variant, o.price.variant]), [['X', 'A'], ['Y', 'A']]);
});

test('latest list price follows the site rule and ignores promos', () => {
  const rows = [
    price('SV', 729000, { published_on: '2024-08-01', observed_on: '2026-12-01' }),
    price('SV', 719000),
    price('sv', 709000, { published_on: '2026-10-13', observed_on: '2026-11-01' }),
    price('SV', 1, { price_type: 'promo', effective_from: '2026-12-01' }),
  ];
  for (const order of [rows, rows.slice().reverse()]) {
    const out = list(order, [], []);
    assert.equal(out.length, 1);
    assert.equal(out[0].price, rows[2]);
  }
});

test('blank names never match and inputs are not changed', () => {
  const prices = [price('', 2), price('B', 1)], specs = [spec('')], before = JSON.stringify([prices, specs]);
  assert.equal(list(prices, specs, [alias('', 'B')]).filter(o => o.price && o.spec).length, 0);
  assert.equal(JSON.stringify([prices, specs]), before);
  assert.deepEqual(list([], [], []), []);
});

test('coverage counts models, linked specs and all options', () => {
  const models = ['m', 'n', 'o', 'empty'].map(model_id => ({ model_id }));
  const prices = [price('A', 1), price('B', 2), price('A', 3, { model_id: 'n', status: 'unverified' }),
    price('A', 4, { model_id: 'not-in-catalog' })];
  const specs = [spec('a'), spec('Long B'), spec('Z', { model_id: 'o' })];
  assert.deepEqual(coverage(models, prices, specs, [alias('Long B', 'B')]),
    { total: 4, priced: 2, verified: 1, withSpecs: 2, linked: 2, variants: 4 });
});

test('history-only rows are never current, in trims or in site/app.js', () => {
  const old = price('A', 1, { note: 'brochure [history-only]', status: 'unverified', observed_on: '2026-12-01' });
  const now = price('A', 2), gone = price('B', 3, { note: '[history-only]' });
  assert.deepEqual(list([old, now, gone], [], []).map(o => o.price), [now]);
  assert.equal(coverage([{ model_id: 'm' }], [old, gone], [], []).priced, 0);
  // app.js has no exports, so run just its current-price functions
  const app = fs.readFileSync(path.join(__dirname, '..', 'site', 'app.js'), 'utf8');
  const code = app.slice(app.indexOf('function priceDate('), app.indexOf('function priceCaveat('));
  const site = { CarVariants: require(file), D: { pricesBy: { m: [old, now, gone], past: [old, gone] } } };
  vm.runInNewContext(code, site);
  assert.equal(site.currentPrices('m').length, 1);
  assert.equal(site.currentPrices('m')[0], now);
  assert.equal(site.priceRange('m').join(), '2,2,1,false');
  assert.equal(site.priceRange('past'), null);
});

test('browser script sets window.CarVariants', () => {
  const window = {};
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), { window });
  assert.equal(typeof window.CarVariants.list, 'function');
  assert.equal(typeof window.CarVariants.coverage, 'function');
});
