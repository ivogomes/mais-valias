import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checklist } from '../js/checklist.js';

const sale = (f = {}) => ({ id: 's1', symbol: 'NET', broker: 'Degiro', currency: 'EUR', buyDate: '2022-05-05', sellDate: '2026-04-16', buyTotal: 75436, sellTotal: 169750, fees: 873, ...f });
const base = (f = {}) => ({ sales: [], dividends: [], transactions: [], brokers: {}, brokerCountry: {}, titles: {}, accounts: [], rates: {}, sim: {}, brackets: {}, ...f });
const find = (groups, title) => groups.find((g) => g.title === title);
const levels = (g) => g.items.map((i) => i.level);

test('checklist: a complete foreign-broker year is all OK, with the deadline', () => {
  const state = base({
    sales: [sale({ isin: 'US18915M1071' })],
    titles: { NET: { isin: 'US18915M1071', kind: 'acao', code: '', country: '' } },
    brokerCountry: { Degiro: 'DE' },
    accounts: [{ institution: 'Degiro', bic: 'BICX', account: 'DE00', country: 'DE', holder: 'Titular' }],
  });
  const g = checklist(state, 2026, { Degiro: 'J' }, '2027-05-01');
  assert.deepEqual(levels(find(g, 'Vendas e dividendos')), ['ok']);
  assert.deepEqual(levels(find(g, 'Corretoras')), ['ok']);
  assert.deepEqual(levels(find(g, 'Anexo J · quadro 9.2 A')), ['ok']);
  assert.deepEqual(levels(find(g, 'Anexo J · quadro 11')), ['ok']);
  assert.equal(find(g, 'Anexo G · quadro 9'), undefined);
  assert.match(find(g, 'Prazo').items[0].text, /faltam 60 dias/);
  assert.deepEqual(levels(find(g, 'Englobamento')), ['warn']); // simulator not filled in
});

test('checklist: missing annex, counterparty, country, account and a guessed kind', () => {
  const state = base({ sales: [sale(), sale({ id: 's2', symbol: 'ABC', broker: 'Banco' })] });
  const g = checklist(state, 2026, { Degiro: 'J', Banco: '' }, '2027-01-10');
  assert.match(find(g, 'Corretoras').items[0].text, /Banco/);
  const j = find(g, 'Anexo J · quadro 9.2 A').items.map((i) => i.text).join(' ');
  assert.match(j, /país da fonte de NET/);
  assert.match(j, /palpite/);
  assert.match(j, /contraparte de Degiro/);
  assert.match(find(g, 'Anexo J · quadro 11').items[0].text, /conta de Degiro/);
  assert.match(find(g, 'Prazo').items[0].text, /abre a 1 de abril de 2027 \(daqui a 81 dias\)/);
});

test('checklist: sale errors, unchecked rates and dividends without country', () => {
  const state = base({
    sales: [sale({ buyTotal: null }), sale({ id: 's2', currency: 'USD', buyPrice: 79.72, sellPrice: 200 })],
    dividends: [{ id: 'd1', date: '2026-03-01', gross: 1000, foreignTax: 150, ptTax: 0, country: '' }],
  });
  const g = checklist(state, 2026, { Degiro: 'J' }, '2027-06-25');
  const data = find(g, 'Vendas e dividendos').items;
  assert.equal(data[0].level, 'error');
  assert.match(data.map((i) => i.text).join(' '), /câmbio por conferir/);
  assert.ok(!data.some((i) => /país/.test(i.text)), 'the missing country is under quadro 8 A, not twice');
  assert.match(find(g, 'Anexo J · quadro 8 A').items[0].text, /1 dividendo sem país/);
  assert.equal(find(g, 'Prazo').items[0].level, 'warn');
});

test('checklist: with the simulator filled in, says which is cheaper', () => {
  const state = base({ sales: [sale()], sim: { 2026: { base: 10000, joint: false } } });
  const g = checklist(state, 2026, { Degiro: 'J' }, '2027-04-02');
  const e = find(g, 'Englobamento').items[0];
  assert.equal(e.level, 'info');
  assert.match(e.text, /poupa/);
  assert.equal(e.tab, 'simulador');
});

test('checklist: past the deadline', () => {
  const g = checklist(base({ sales: [sale()] }), 2025, { Degiro: 'J' }, '2026-12-30');
  assert.match(find(g, 'Prazo').items[0].text, /terminou a 30 de junho de 2026/);
});
