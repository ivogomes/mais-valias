import { test } from 'node:test';
import assert from 'node:assert/strict';

// state.js reads the page's storage and URL when loaded: stand-ins for both, and for fetch.
let saved = null;
globalThis.localStorage = { getItem: () => saved, setItem: (k, v) => { saved = v; } };
globalThis.location = { search: '' };
const calls = [];
let reply = () => [];
globalThis.fetch = async (url) => {
  calls.push(url);
  const body = reply(new URL(url).searchParams);
  if (body instanceof Error) throw body;
  return { ok: true, status: 200, json: async () => body };
};
const { state, rateOn, loadRates } = await import('../js/state.js');

test('rates: pence (GBX) go through GBP and are divided by 100', async () => {
  reply = (p) => (p.get('quotes') === 'GBP' ? [{ date: '2026-03-02', rate: 0.8 }] : []);
  const r = await rateOn('GBX', '2026-03-04');
  assert.ok(Math.abs(r - 1 / 0.8 / 100) < 1e-12);
  assert.match(calls.at(-1), /quotes=GBP/);
});

test('rates: a weekend date takes the last rate published before it', async () => {
  reply = () => [{ date: '2026-03-05', rate: 1.1 }, { date: '2026-03-06', rate: 1.2 }];
  assert.ok(Math.abs((await rateOn('USD', '2026-03-08')) - 1 / 1.2) < 1e-12);
});

test('loadRates: a currency the ECB lacks is reported, the others still convert', async () => {
  reply = (p) => (p.get('quotes') === 'USD' ? [{ date: '2026-04-15', rate: 1.25 }] : []);
  const { failed } = await loadRates([{ currency: 'USD', date: '2026-04-16' }, { currency: 'XYZ', date: '2026-04-16' }]);
  assert.ok(state.rates['USD:2026-04-16']);
  assert.deepEqual(failed.map((f) => f.currency), ['XYZ']);
});

test('loadRates: no network → a readable error', async () => {
  reply = () => new TypeError('Failed to fetch');
  await assert.rejects(loadRates([{ currency: 'CHF', date: '2026-04-16' }]), /serviço de câmbios/);
});

test('backup: export and import everything round-trips; bad files are refused', async () => {
  const { exportAll, parseBackup, replaceAll } = await import('../js/state.js');
  state.sales = [{ id: 'a', symbol: 'ACME' }];
  state.titles = { ACME: { isin: 'IE0000000001' } };
  const text = exportAll();
  const data = parseBackup(text);
  assert.deepEqual(data.sales, [{ id: 'a', symbol: 'ACME' }]);
  assert.deepEqual(data.dividends, []);
  state.sales = [];
  replaceAll(data);
  assert.equal(state.sales[0].symbol, 'ACME');
  assert.equal(state.titles.ACME.isin, 'IE0000000001');
  assert.throws(() => parseBackup('not json'), /cópia de segurança/);
  assert.throws(() => parseBackup('{"foo":1}'), /cópia de segurança/);
});
