import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importCrypto, cryptoSummary, cryptoLines, cryptoGain, isExempt, cryptoAnnex, cryptoProblems, withCrypto, newCryptoLot } from '../js/crypto.js';

// Revolut's consolidated statement, pasted from the sheet (tabs), cut to a few rows.
const T = '\t';
const row = (...cells) => cells.join(T);
const REVOLUT = [
  row('Crypto Summaries', '', ''),
  row('Financial institution information'),
  row('Financial institution name', 'Revolut Digital Assets Europe Ltd', 'Registration number', 'HE430310'),
  row('Address and country', 'Pikoni 10 Fiat/Office 5, 3075, LIMASSOL, Cyprus'),
  row('---------'),
  row('Transaction statement (only sales)'),
  row('Date (of Sale)', 'Date (of Purchase)', 'Description and symbol', 'Age of units', 'Units sold', 'Unit price (on Sale date)', 'Unit price (on Purchase date)', 'Unit price (on Sale date)', 'Unit price (on Purchase date)', 'Value (of Sale)', 'Value (of Purchase)', 'Value (of Sale)', 'Value (of Purchase)', 'Capital gains', 'Capital gains', 'Fees', 'Fees'),
  row('02.05.23', '22.02.21', 'XLM', '2 years 2 months 10 days', '1,259.8096293', '+ €0.08', '- €0.39', '+ $0.09', '- $0.47', '+ €106.02', '- €487.56', '+ $116.26', '- $591.71', '-€381.54', '-$475.45', '€13.83', '$15.17'),
  row('07.05.26', '02.05.23', 'DOT', '3 years 5 days', '19.95996918', '+ €1.10', '- €5.21', '+ $1.29', '- $5.71', '+ €21.98', '- €103.99', '+ $25.75', '- $114.03', '-€82.00', '-$88.28', '€3.40', '$3.98'),
  row('07.05.26', '07.05.25', 'DOT', '1 year', '0.0051886', '+ €1.10', '- €3.53', '+ $1.29', '- $4.00', '+ €0.01', '- €0.02', '+ $0.01', '- $0.02', '-€0.01', '-$0.01', '€0.00', '$0.00'),
  row('07.05.26', '07.05.25', 'DOT', '1 year', '0.00523416', '+ €1.10', '- €3.54', '+ $1.29', '- $4.03', '+ €0.01', '- €0.02', '+ $0.01', '- $0.02', '-€0.01', '-$0.01', '€0.00', '$0.00'),
  row('07.05.26', '09.04.26', 'DOT', '28 days', '0.0001951', '+ €1.10', '- €1.16', '+ $1.29', '- $1.35', '+ €1.45', '- €0.00', '+ $1.70', '- $0.00', '€1.45', '$1.70', '€0.50', '$0.58'),
  row('07.05.26', '05.05.26', 'ADA', '2 days', '0.088452', '+ €0.22', '- €0.22', '+ $0.26', '- $0.25', '+ €0.03', '- €0.02', '+ $0.04', '- $0.02', '€0.01', '$0.02', '€0.12', '$0.14'),
  row('Total', '', '', '', '', '', '', '', '', '+ €129.50', '- €591.61', '+ $145.01', '- $707.83', '-€462.11', '-$562.82', '€17.85', '$20.87'),
  row(''),
  row('Transaction statement (only acquisitions)'),
].join('\n');

test('Revolut statement: lots, platform, country and the Total row', () => {
  const { lots, platform, country, total } = importCrypto(REVOLUT);
  assert.equal(platform, 'Revolut');
  assert.equal(country, 'CY');
  assert.equal(lots.length, 6);
  const [xlm, dot] = lots;
  assert.deepEqual([xlm.asset, xlm.sellDate, xlm.buyDate, xlm.units, xlm.sellTotal, xlm.buyTotal, xlm.fees], ['XLM', '2023-05-02', '2021-02-22', 1259.8096293, 10602, 48756, 1383]);
  assert.equal(cryptoGain(dot), 2198 - 10399 - 340);
  assert.deepEqual(total, { sellTotal: 12950, buyTotal: 59161, fees: 1785 });
  assert.equal(cryptoAnnex(dot), 'J');
});

test('365 days or more is exempt; exactly a year counts', () => {
  const { lots } = importCrypto(REVOLUT);
  assert.deepEqual(lots.map(isExempt), [true, true, true, true, false, false]);
});

test('summary: only the short-term balance is taxed', () => {
  const { lots } = importCrypto(REVOLUT);
  const s = cryptoSummary(lots, 2026);
  assert.equal(s.total.count, 5);
  assert.equal(s.exempt.count, 3);
  assert.equal(s.short.balance, (145 - 0 - 50) + (3 - 2 - 12)); // 95 − 11 = 84
  assert.equal(s.tax, Math.round(84 * 0.28));
  assert.deepEqual(s.byAsset.map((a) => a.asset), ['ADA', 'DOT']);
  assert.equal(cryptoSummary(lots, 2023).exempt.balance, 10602 - 48756 - 1383);
});

test('declaration lines: same asset and dates become one line', () => {
  const { lots } = importCrypto(REVOLUT);
  const lines = cryptoLines(lots.filter((l) => l.sellDate.startsWith('2026')));
  assert.equal(lines.length, 4);
  const merged = lines.find((l) => l.buyDate === '2025-05-07');
  assert.deepEqual([merged.lots, merged.sellTotal, merged.buyTotal], [2, 2, 4]);
});

test('problems and a file that is not the statement', () => {
  assert.equal(cryptoProblems({ id: 'x', buyDate: '', sellDate: '2026-01-01', sellTotal: 1, buyTotal: 1 }).length, 1);
  assert.throws(() => importCrypto('a\tb\n1\t2'), /only sales/);
});

test('grouping by month or by asset: fewer lines, exempt and taxed never mixed', () => {
  const lot = (buyDate, sell, buy) => newCryptoLot({ asset: 'DOT', platform: 'Revolut', country: 'CY', sellDate: '2026-05-07', buyDate, sellTotal: sell, buyTotal: buy, fees: 0 });
  const lots = [lot('2025-05-06', 10, 20), lot('2025-05-07', 10, 20), lot('2025-05-08', 10, 30), lot('2025-05-20', 10, 30), lot('2025-06-02', 10, 30), lot('2023-05-02', 100, 500)];
  assert.equal(cryptoLines(lots, 'day').length, 6);
  const byMonth = cryptoLines(lots, 'month');
  assert.equal(byMonth.length, 4); // 2023-05 · 2025-05 exempt (6th, 7th) · 2025-05 taxed (8th, 20th) · 2025-06
  const may = byMonth.find((l) => l.buyFrom === '2025-05-08');
  assert.deepEqual([may.buyDate, may.lots, may.buyTotal], ['2025-05-20', 2, 60]);
  const byAsset = cryptoLines(lots, 'asset');
  assert.equal(byAsset.length, 2);
  const exempt = byAsset.find((l) => l.buyFrom === '2023-05-02');
  assert.deepEqual([exempt.buyDate, exempt.lots, exempt.sellTotal], ['2025-05-07', 3, 120]);
  assert.ok(byAsset.every((l) => isExempt(l) === (l.buyFrom === '2023-05-02')));
});

test('simulator: only the short-term crypto balance joins the gains, as short-term', () => {
  const { lots } = importCrypto(REVOLUT);
  const g = withCrypto({ total: 10000, short: 2000, long: 8000 }, cryptoSummary(lots, 2026));
  assert.deepEqual(g, { total: 10084, short: 2084, long: 8000 });
  assert.deepEqual(withCrypto({ total: 1, short: 0, long: 1 }, null), { total: 1, short: 0, long: 1 });
});
