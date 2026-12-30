import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BRACKETS, bracketsFor, progressive, solidarity, irs, simulate, colectavelFromWork, topThreshold } from '../js/tax.js';

const B = DEFAULT_BRACKETS[2026];
const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test('progressive brackets, slice by slice', () => {
  near(progressive(8342, B), 1042.75);
  // 1042,75 + 666,465 + 1113,212 + 1265,491 + 1961,788 + 603 × 34,9%
  near(progressive(30000, B), 6260.153);
  assert.equal(topThreshold(B), 86634);
});

test('solidarity surcharge and the quociente conjugal', () => {
  assert.equal(solidarity(80000), 0);
  near(solidarity(100000), 500);
  near(solidarity(300000), 0.025 * 170000 + 0.05 * 50000);
  near(irs(60000, { brackets: B, joint: true }), 2 * progressive(30000, B));
});

test('brackets: saved beat defaults; unknown years use the latest', () => {
  assert.equal(bracketsFor(2026), B);
  assert.equal(bracketsFor(2031), B);
  const mine = [[10000, 10], [null, 50]];
  assert.equal(bracketsFor(2026, { 2026: mine }), mine);
});

test('category A: gross minus the larger of social security and the minimum', () => {
  assert.equal(colectavelFromWork({ gross: 50000, socialSecurity: 5500, minDeduction: 4587 }), 44500);
  assert.equal(colectavelFromWork({ gross: 20000, socialSecurity: 0, minDeduction: 4587 }), 15413);
});

test('below the top bracket: everything at 28%, dividends net of the foreign credit', () => {
  const r = simulate({
    base: 40000, brackets: B,
    gains: { total: 1000000, short: 20000, long: 980000 },
    dividends: [{ gross: 10000, foreignTax: 1500, ptTax: 0, half: false }],
  });
  assert.equal(r.obligatory, false);
  assert.equal(r.separate.gains, 280000);
  assert.equal(r.separate.dividends, 2800);
  assert.equal(r.separate.credit, 1500);
  assert.equal(r.separate.total, 280000 + 2800 - 1500);
  // englobando 10 100 € on top of 40 000 €: 3 090 € at 34,9%, 3 476 € at 43,1%, 3 534 € at 44,6%, minus the 15 € credit
  near(r.all.total / 100, 3090 * 0.349 + 3476 * 0.431 + 3534 * 0.446 - 15, 0.02);
  assert.equal(r.best, 'separate');
});

test('top bracket: the short-term balance is englobado at the marginal rate (48% + 2,5%)', () => {
  const r = simulate({ base: 90000, brackets: B, gains: { total: 1485430, short: 20719, long: 1464711 } });
  assert.equal(r.obligatory, true);
  assert.equal(r.separate.gainsSpecial, Math.round(14647.11 * 0.28 * 100));
  near(r.separate.gainsGeneral / 100, 207.19 * 0.505);
});

test('obligatory englobamento looks at the coletável including the short-term balance', () => {
  const r = simulate({ base: 86500, brackets: B, gains: { total: 30000, short: 30000, long: 0 } });
  assert.equal(r.obligatory, true); // 86 500 + 300 ≥ 86 634
  const joint = simulate({ base: 86500, joint: true, brackets: B, gains: { total: 30000, short: 30000, long: 0 } });
  assert.equal(joint.obligatory, false); // per quotient: 43 400
});

test('englobamento pays off on a low income; PT dividends count at 50%; losses carry forward', () => {
  const r = simulate({
    base: 5000, brackets: B, gains: { total: -50000, short: 0, long: -50000 },
    dividends: [{ gross: 100000, foreignTax: 0, ptTax: 28000, half: true }],
  });
  assert.equal(r.carryLoss, 50000);
  assert.equal(r.all.dividendsIncluded, 50000);
  near(r.all.total / 100, 500 * 0.125);
  assert.equal(r.best, 'all');
  assert.equal(r.separate.due, 0); // 28% already withheld in Portugal
  assert.equal(r.all.due, r.all.total - 28000); // refund
});
