import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseNumber, toCents, parseDate, importSales, exportCsv, gainOf, daysHeld, isShortTerm, summary, problems, eurFrom,
} from '../js/model.js';

// The spreadsheet's layout, as copied from Google Sheets (tabs, "1 697,50 €", "$79,72", a blank filler row and the totals row).
const SHEET = [
  'SIMBOLO\tC: DATA\tC: Unidades\tC: Valor $\tC: Total €\tV: Data\tV: Unidades\tV: Valor $\tV: Total €\tComissões €\tMAIS VALIAS\tBroker\t\t',
  'NET\t2022/05/05\t10,00\t$79,72\t754,36 €\t2026/04/16\t10,00\t$200,00\t1 697,50 €\t8,73 €\t934,41 €\tDegiro\t\t',
  'VUSA\t2025/02/10\t25,00\t\t2 784,23 €\t2026/03/30\t25,00\t\t2 637,55 €\t\t-146,68 €\tAB\t\t',
  'BGF World Mining\t2026/02/27\t\t\t12 000,00 €\t2026/05/07\t\t\t11 109,35 €\t\t-890,65 €\tBBVA\t\t',
  'MSTR\t2026/01/29\t10,00\t$143,05\t1 195,27 €\t2025/04/16\t10,00\t$143,83\t1 266,67 €\t5,00 €\t66,40 €\tAB\t\t',
  '\t\t\t\t0,00 €\t\t\t\t0,00 €\t\t0,00 €\t\t\t',
  '\t\t\t\t\t\t\t\t\t95,93 €\t14 854,28 €\t\t4 159,20 €\t28% IRS a pagar',
].join('\n');

test('numbers in Portuguese and English formats', () => {
  assert.equal(parseNumber('1 697,50 €'), 1697.5);
  assert.equal(parseNumber('$79,72'), 79.72);
  assert.equal(parseNumber('-146,68 €'), -146.68);
  assert.equal(parseNumber('1,234.56'), 1234.56);
  assert.equal(parseNumber('1.234,56'), 1234.56);
  assert.equal(parseNumber('12.5'), 12.5);
  assert.equal(parseNumber(''), null);
  assert.equal(toCents('20 000,00 €'), 2000000);
});

test('dates', () => {
  assert.equal(parseDate('2022/05/05'), '2022-05-05');
  assert.equal(parseDate('05/05/2022'), '2022-05-05');
  assert.equal(parseDate('2026-02-30'), '');
});

test('imports the spreadsheet, skipping blank and totals rows', () => {
  const sales = importSales(SHEET);
  assert.equal(sales.length, 4);
  const [net, vusa, bgf] = sales;
  assert.equal(net.currency, 'USD');
  assert.equal(net.buyPrice, 79.72);
  assert.equal(net.buyTotal, 75436);
  assert.equal(net.fees, 873);
  assert.equal(gainOf(net), 93441);
  assert.equal(vusa.currency, 'EUR');
  assert.equal(gainOf(vusa), -14668);
  assert.equal(bgf.buyUnits, null);
  assert.equal(bgf.broker, 'BBVA');
});

test('export reads back the same', () => {
  const sales = importSales(SHEET);
  const strip = (list) => list.map(({ id, ...rest }) => rest);
  assert.deepEqual(strip(importSales(exportCsv(sales))), strip(sales));
});

test('holding period and the 365-day line', () => {
  const [net, vusa, bgf, mstr] = importSales(SHEET);
  assert.equal(isShortTerm(net), false);
  assert.equal(daysHeld(vusa), 413);
  assert.equal(isShortTerm(vusa), false);
  assert.equal(isShortTerm(bgf), true);
  assert.equal(isShortTerm(mstr), false); // negative: a date error, not a short holding
});

test('summary by year: balance, 28% and the short-term part', () => {
  const sales = importSales(SHEET);
  const s = summary(sales, 2026, { Degiro: 'J', AB: 'J', BBVA: 'G' });
  assert.equal(s.total.count, 3); // MSTR's sale is dated 2025
  assert.equal(s.total.gains, 93441);
  assert.equal(s.total.losses, -14668 - 89065);
  assert.equal(s.total.balance, 93441 - 14668 - 89065);
  assert.equal(s.total.tax, 0); // negative balance
  assert.equal(s.shortTerm.balance, -89065);
  assert.deepEqual(s.byAnnex.map((g) => g.key), ['G', 'J']);
  const pos = summary(sales.slice(0, 1), 2026);
  assert.equal(pos.total.tax, Math.round(93441 * 0.28));
});

test('problems: a sale before its purchase, a sheet gain that does not add up, a rate off the ECB', () => {
  const [net, , , mstr] = importSales(SHEET);
  assert.match(problems(mstr)[0].text, /anterior à compra/);
  assert.equal(problems(net).length, 0);
  assert.match(problems({ ...net, sheetGain: 90000 })[0].text, /folha dizia/);
  const rates = { 'USD:2022-05-05': 0.9479, 'USD:2026-04-16': 0.8486 };
  assert.equal(problems(net, { rates }).length, 0);
  assert.match(problems(net, { rates: { ...rates, 'USD:2026-04-16': 0.80 } })[0].text, /câmbio/);
  assert.equal(eurFrom(10, 200, 0.84875), 169750);
});
