import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importTransactions, exportTransactionsCsv, fifo, compareSales, txInEuros, daysTo365, newTx } from '../js/fifo.js';
import { newSale } from '../js/model.js';

const tx = (date, qty, value, fees = 0, extra = {}) => newTx({ date, qty, value, fees, symbol: 'ACME', isin: 'IE0000000001', broker: 'Degiro', price: Math.abs(value / 100 / qty), ...extra });

test('FIFO: oldest lots first, a lot split in two keeps the rest', () => {
  const { sales, open, problems } = fifo([
    tx('2024-01-10', 10, 100000, 200), // 100 €/unit
    tx('2024-06-10', 10, 150000, 200), // 150 €/unit
    tx('2026-03-30', -15, 300000, 300), // 200 €/unit
  ]);
  assert.equal(problems.length, 0);
  assert.equal(sales.length, 2);
  const [a, b] = sales;
  assert.deepEqual([a.buyDate, a.sellUnits, a.buyTotal, a.sellTotal, a.fees], ['2024-01-10', 10, 100000, 200000, 200 + 200]);
  assert.deepEqual([b.buyDate, b.sellUnits, b.buyTotal, b.sellTotal, b.fees], ['2024-06-10', 5, 75000, 100000, 100 + 100]);
  assert.equal(open.length, 1);
  assert.equal(open[0].qty, 5);
  assert.equal(open[0].cost, 75000 + 100);
});

test('FIFO keeps brokers apart, and flags a sale with no purchase before it', () => {
  const { sales, problems } = fifo([
    tx('2024-01-10', 5, 50000, 0, { broker: 'AB' }),
    tx('2026-01-10', -5, 60000, 0),
  ]);
  assert.equal(problems.length, 1);
  assert.match(problems[0].text, /Falta o histórico/);
  assert.equal(sales[0].buyTotal, null);
});

test('FIFO uses the name the user gives an ISIN', () => {
  const { sales } = fifo([tx('2024-01-10', 1, 100), tx('2026-01-10', -1, 200)], { nameOf: (isin) => (isin === 'IE0000000001' ? 'ACM' : '?') });
  assert.equal(sales[0].symbol, 'ACM');
});

// Degiro's account statement: trades with the commission on its own row (same order ID), an order
// filled in two parts, and a USD trade with no euro value yet.
const ACCOUNT = [
  'Data,Hora,Data Valor,Produto,ISIN,Descrição,T.,Mudança,,Saldo,,ID da Ordem',
  '01-05-2026,15:30,01-05-2026,EXAMPLE INC.,US0000000001,Levantamento de divisa,"1,1783",USD,"-2800,00",USD,"0,00",o1',
  '01-05-2026,15:30,01-05-2026,EXAMPLE INC.,US0000000001,Crédito de divisa,,EUR,"2376,23",EUR,"2383,61",o1',
  '01-05-2026,15:30,01-05-2026,EXAMPLE INC.,US0000000001,Comissões de transação DEGIRO e/ou taxas de terceiros,,EUR,"-2,00",EUR,"7,38",o1',
  '01-05-2026,15:30,01-05-2026,EXAMPLE INC.,US0000000001,Venda 10 Example Inc.@280 USD (US0000000001),,USD,"2800,00",USD,"2800,00",o1',
  '02-04-2026,09:00,02-04-2026,"BANCO EXEMPLO, SA",PT0000000002,Comissões de transação DEGIRO e/ou taxas de terceiros,,EUR,"-2,00",EUR,"206,97",o2',
  '02-04-2026,09:00,02-04-2026,"BANCO EXEMPLO, SA",PT0000000002,"Venda 150 Banco Exemplo, SA@0,86 EUR (PT0000000002)",,EUR,"129,00",EUR,"208,97",o2',
  '02-04-2026,09:00,02-04-2026,"BANCO EXEMPLO, SA",PT0000000002,"Venda 50 Banco Exemplo, SA@0,86 EUR (PT0000000002)",,EUR,"43,00",EUR,"62,77",o2',
  '10-01-2023,10:00,10-01-2023,"BANCO EXEMPLO, SA",PT0000000002,"Compra 1.000 Banco Exemplo, SA@0,15 EUR (PT0000000002)",,EUR,"-150,00",EUR,"0,00",o3',
  '17-03-2026,07:27,16-03-2026,EXAMPLE INC.,US0000000001,Dividendo,,USD,"1,00",USD,"0,70",',
].join('\n');

test('Degiro account statement: trades, shared commissions, foreign values left to convert', () => {
  const { source, transactions } = importTransactions(ACCOUNT);
  assert.equal(source, 'degiro-account');
  assert.equal(transactions.length, 4);
  const [buy, s50, s150, usd] = transactions;
  assert.deepEqual([buy.qty, buy.value, buy.price], [1000, 15000, 0.15]);
  assert.equal(s150.qty + s50.qty, -200);
  assert.equal(s150.fees + s50.fees, 200);
  assert.equal(s150.fees, 150);
  assert.deepEqual([usd.qty, usd.currency, usd.value, usd.valueOrig, usd.fees], [-10, 'USD', null, 2800, 200]);
  assert.equal(txInEuros(usd, 0.85).value, 238000);
});

test("Degiro Transactions.csv and this tool's CSV", () => {
  const degiro = [
    'Data,Hora,Produto,ISIN,Bolsa de referência,Bolsa,Quantidade,Preços,,Valor local,,Valor,,Taxa de Câmbio,Custos de transação e/ou taxas de terceiros,,Total,,ID da Ordem',
    '15-01-2024,09:10,ISHARES CORE MSCI WORLD,IE00B4L5Y983,EAM,XAMS,43,"85,61",EUR,"-3681,23",EUR,"-3681,23",EUR,,"-1,60",EUR,"-3682,83",EUR,abc',
    '30-03-2026,13:08,ISHARES CORE MSCI WORLD,IE00B4L5Y983,EAM,XAMS,-43,"107,735",EUR,"4632,61",EUR,"4632,61",EUR,,"-3,00",EUR,"4629,61",EUR,def',
  ].join('\n');
  const { source, transactions } = importTransactions(degiro);
  assert.equal(source, 'degiro');
  assert.deepEqual(transactions.map((t) => [t.qty, t.value, t.fees]), [[43, 368123, 160], [-43, 463261, 300]]);
  const strip = (l) => l.map(({ id, valueOrig, ...r }) => r);
  assert.deepEqual(strip(importTransactions(exportTransactionsCsv(transactions)).transactions), strip(transactions));
});

test('compare: same lots, a different cost, and sales only on one side', () => {
  const current = [
    newSale({ symbol: 'IWDA', broker: 'Degiro', buyDate: '2024-01-15', sellDate: '2026-03-30', sellUnits: 43, buyTotal: 368123, sellTotal: 463261, fees: 160 }),
    newSale({ symbol: 'VUSA', broker: 'Degiro', buyDate: '2023-09-15', sellDate: '2026-03-30', sellUnits: 2, buyTotal: 15847, sellTotal: 21109, fees: 150 }),
    newSale({ symbol: 'NET', broker: 'Degiro', buyDate: '2022-05-05', sellDate: '2026-04-16', sellUnits: 10, buyTotal: 75436, sellTotal: 169750 }),
  ];
  const computed = [
    newSale({ symbol: 'IWDA', isin: 'IE00B4L5Y983', broker: 'Degiro', sellDate: '2026-03-30', sellUnits: 43, buyTotal: 368123, sellTotal: 463261, fees: 160 }),
    newSale({ symbol: 'VUSA', isin: 'IE00B3XXRP09', broker: 'Degiro', sellDate: '2026-03-30', sellUnits: 2, buyTotal: 20000, sellTotal: 21109, fees: 150 }),
    newSale({ symbol: 'AAPL', isin: 'US0378331005', broker: 'Degiro', sellDate: '2026-05-01', sellUnits: 10, buyTotal: 157383, sellTotal: 239275 }),
  ];
  const isins = { IWDA: 'IE00B4L5Y983', VUSA: 'IE00B3XXRP09' };
  const rows = compareSales(current, computed, 2026, { isinOf: (s) => s.isin || isins[s.symbol] });
  const by = Object.fromEntries(rows.map((r) => [r.symbol, r.status]));
  assert.deepEqual(by, { IWDA: 'same', VUSA: 'diff', NET: 'only-current', AAPL: 'only-fifo' });
});

test('days until 365', () => {
  assert.equal(daysTo365('2026-01-01', '2026-12-31'), 1);
  assert.equal(daysTo365('2025-01-01', '2026-12-31'), 0);
});

test('compare: proposes linking a hand-typed title to the ISIN of the same sale', () => {
  const current = [newSale({ symbol: 'NET', broker: 'Degiro', sellDate: '2026-04-16', sellUnits: 10, buyTotal: 75436, sellTotal: 169750 })];
  const computed = [newSale({ symbol: 'CLOUDFLARE', isin: 'US18915M1071', broker: 'Degiro', sellDate: '2026-04-16', sellUnits: 10, buyTotal: 75436, sellTotal: 169707 })];
  const [row, ...rest] = compareSales(current, computed, 2026);
  assert.equal(rest.length, 0);
  assert.equal(row.status, 'same');
  assert.deepEqual(row.link, { symbol: 'NET', isin: 'US18915M1071' });
});

test('compare: a sale whose purchase is missing from the transactions is "no-buy", not "diff"', () => {
  const computed = fifo([tx('2026-04-16', -5, 50000, 100)]).sales;
  const current = [newSale({ symbol: 'ACME', isin: 'IE0000000001', broker: 'Degiro', buyDate: '2023-01-02', buyUnits: 5, buyTotal: 30000, sellDate: '2026-04-16', sellUnits: 5, sellTotal: 50000, fees: 100 })];
  const [row] = compareSales(current, computed, 2026);
  assert.equal(row.status, 'no-buy');
  const [alone] = compareSales([], computed, 2026);
  assert.equal(alone.status, 'no-buy');
});

test('Degiro Transactions.csv, newer layout: "Valor EUR" without a currency column; euro trades get their value', () => {
  const degiro = [
    'Data,Hora,Produto,ISIN,Bolsa de referência,Bolsa,Quantidade,Preços,,Valor local,,Valor EUR,Taxa de Câmbio,Custo de câmbio,Custos de transação e/ou taxas de terceiros EUR,Total EUR,ID da Ordem',
    '15-01-2024,09:10,ISHARES CORE MSCI WORLD,IE00B4L5Y983,EAM,XAMS,43,"85,61",EUR,"-3681,23",EUR,"-3681,23",,,"-1,60","-3682,83",abc',
    '16-04-2026,15:30,NET,US18915M1071,NSY,XNYS,-10,"200,00",USD,"2000,00",USD,"1697,07","1,1785",,"-2,00","1695,07",def',
  ].join('\n');
  const { transactions } = importTransactions(degiro);
  assert.deepEqual(transactions.map((t) => [t.currency, t.value, t.fees]), [['EUR', 368123, 160], ['USD', 169707, 200]]);
});

test('a euro transaction saved without a value takes units × price', async () => {
  const { withEuroValue } = await import('../js/fifo.js');
  assert.equal(withEuroValue(newTx({ currency: 'EUR', qty: -170, price: 0.86 })).value, 14620);
  assert.equal(withEuroValue(newTx({ currency: 'USD', qty: 5, price: 10 })).value, null);
});
