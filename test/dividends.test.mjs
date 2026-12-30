import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importDividends, exportDividendsCsv, dividendSummary, applyRate, countryOfIsin, dividendProblems } from '../js/dividends.js';

// Degiro's account statement in Portuguese (quoted fields, decimal commas, an unnamed amount column).
const DEGIRO = [
  'Data,Hora,Data Valor,Produto,ISIN,Descrição,Taxa de Câmbio,Variação,,Saldo,,ID da Ordem',
  '"14-03-2026","07:15","13-03-2026","MICROSOFT CORP","US5949181045","Dividendo",,"USD","4,15","USD","4,15",',
  '"14-03-2026","07:15","13-03-2026","MICROSOFT CORP","US5949181045","Imposto sobre dividendo",,"USD","-0,62","USD","3,53",',
  '"02-04-2026","08:00","01-04-2026","VANGUARD S&P500","IE00B3XXRP09","Dividendo",,"EUR","12,40","EUR","20,00",',
  '"20-05-2026","07:00","19-05-2026","BCP","PTBCP0AM0015","Dividendo",,"EUR","5,00","EUR","25,00",',
  '"21-05-2026","07:00","21-05-2026","","","Depósito",,"EUR","100,00","EUR","125,00",',
].join('\n');

test('ISIN country', () => {
  assert.equal(countryOfIsin('US5949181045'), 'US');
  assert.equal(countryOfIsin('nope'), '');
});

test('Degiro statement: groups gross and tax per payment, keeps the original currency', () => {
  const { source, dividends } = importDividends(DEGIRO);
  assert.equal(source, 'degiro');
  assert.equal(dividends.length, 3);
  const [msft, vusa, bcp] = dividends;
  assert.deepEqual([msft.date, msft.currency, msft.grossOrig, msft.taxOrig, msft.country, msft.gross], ['2026-03-14', 'USD', 4.15, 0.62, 'US', null]);
  assert.equal(vusa.gross, 1240); // EUR: no conversion needed
  assert.equal(vusa.foreignTax, 0);
  assert.equal(bcp.half, true); // Portuguese company: 50% if englobado
  assert.match(dividendProblems(msft)[0].text, /converter/);
  const eur = applyRate(msft, 0.85);
  assert.equal(eur.gross, 353);
  assert.equal(eur.foreignTax, 53);
});

test('own CSV reads back the same', () => {
  const { dividends } = importDividends(DEGIRO);
  const strip = (l) => l.map(({ id, ...r }) => r);
  const back = importDividends(exportDividendsCsv(dividends));
  assert.equal(back.source, 'csv');
  assert.deepEqual(strip(back.dividends), strip(dividends));
});

test('summary: 28% minus the credit, capped at 28% of the gross', () => {
  const list = [
    { id: 'a', date: '2026-03-14', gross: 10000, foreignTax: 1500, ptTax: 0, country: 'US' },
    { id: 'b', date: '2026-04-01', gross: 10000, foreignTax: 3500, ptTax: 0, country: 'CH' },
    { id: 'c', date: '2026-05-20', gross: 1000, foreignTax: 0, ptTax: 280, country: 'PT' },
    { id: 'd', date: '2025-05-20', gross: 99999, foreignTax: 0, ptTax: 0, country: 'PT' },
  ];
  const s = dividendSummary(list, 2026);
  assert.equal(s.count, 3);
  assert.equal(s.gross, 21000);
  assert.equal(s.credit, 1500 + 2800);
  assert.equal(s.tax, 5880 - 4300);
  assert.equal(s.due, 1580 - 280);
  assert.equal(s.lost, 700); // Swiss 35% above the 28% Portugal credits
  assert.equal(s.byCountry[0].country, 'US');
});
