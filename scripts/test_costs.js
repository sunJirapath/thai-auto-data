const test = require('node:test');
const assert = require('node:assert/strict');
const costs = require('../site/costs.js');

test('flat interest applies only to financed balance', () => {
  const result = costs.loan(800000, 20, 3, 60, false);
  assert.equal(Math.round(result.monthly), 12267);
  assert.equal(Math.round(result.interest), 96000);
  assert.equal(Math.round(result.total), 896000);
});

test('amortized payment clears the outstanding balance', () => {
  const loan = costs.loan(700000, 15, 6, 48, true);
  let balance = 595000;
  for (let month = 0; month < 48; month++) balance = balance * 1.005 - loan.monthly;
  assert.ok(Math.abs(balance) < 0.0001);
  assert.equal(costs.loan(600000, 0, 0, 60, true).monthly, 10000);
  assert.equal(costs.loan(600000, 100, 5, 60, true).monthly, 0);
});

test('ownership deducts resale and includes contract interest once', () => {
  assert.equal(costs.ownership(800000, 96000, 5, 15000, 2.5, 20000, 50), 783500);
});

test('EV premium payback covers zero distance and no savings', () => {
  assert.deepEqual(costs.energy(10000, 20, 5, 10, 30, 900000, 800000),
    { ev: 10000, ice: 30000, saving: 20000, years: 5 });
  assert.equal(costs.energy(0, 20, 5, 10, 30, 900000, 800000).years, null);
  assert.equal(costs.energy(10000, 20, 15, 10, 30, 900000, 800000).years, null);
  assert.equal(costs.energy(10000, 20, 5, 10, 30, 800000, 800000).years, 0);
});
