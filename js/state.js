// Shared page state: what's saved in localStorage, the view (year, tab), ECB rates and small DOM helpers.

const KEY = 'mais-valias:v1';
const FX = 'https://api.frankfurter.dev/v2/rates';

export const $ = (sel) => document.querySelector(sel);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const tone = (cents) => (cents > 0 ? 'is-pos' : cents < 0 ? 'is-neg' : '');

// Saved: sales, dividends, transactions, broker annexes and countries, title settings (ISIN, kind, code,
// country), foreign accounts, cached ECB rates, the simulator's inputs and custom brackets per year.
export const state = load();
function load() {
  const empty = { sales: [], dividends: [], transactions: [], brokers: {}, brokerCountry: {}, titles: {}, accounts: [], rates: {}, sim: {}, brackets: {} };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (raw && Array.isArray(raw.sales)) return { ...empty, ...raw };
  } catch { /* start empty */ }
  return empty;
}
export const save = () => localStorage.setItem(KEY, JSON.stringify(state));

// Not saved: the year and view on screen (in the URL), and the sales filter.
const params = new URLSearchParams(location.search);
export const view = {
  year: Number(params.get('ano')) || null,
  tab: ['vendas', 'dividendos', 'transacoes', 'simulador', 'declaracao'].includes(params.get('vista')) ? params.get('vista') : 'vendas',
  filter: '',
};
export function syncUrl() {
  const p = new URLSearchParams({ ano: view.year });
  if (view.tab !== 'vendas') p.set('vista', view.tab);
  history.replaceState(null, '', `?${p}`);
}

// Brokers known to be abroad. Anything else waits for the user to pick G or J.
const DEFAULT_BROKERS = { Degiro: 'J', DEGIRO: 'J', 'Interactive Brokers': 'J', IBKR: 'J', Trading212: 'J', 'Trading 212': 'J', eToro: 'J', Revolut: 'J', XTB: 'J' };
export function brokers() {
  const out = {};
  for (const s of state.sales) if (s.broker) out[s.broker] = state.brokers[s.broker] ?? DEFAULT_BROKERS[s.broker] ?? '';
  return out;
}

// ── ECB rates (Frankfurter): EUR per 1 unit of a currency, cached as "USD:2026-04-16" ──

export async function rateOn(currency, date) {
  const key = `${currency}:${date}`;
  if (state.rates[key]) return state.rates[key];
  const res = await fetch(`${FX}?date=${date}&base=EUR&quotes=${encodeURIComponent(currency)}`);
  if (!res.ok) throw new Error(`Câmbio indisponível (${res.status}).`);
  const rate = (await res.json())[0]?.rate;
  if (!rate) throw new Error(`Sem câmbio ${currency} para ${date}.`);
  state.rates[key] = 1 / rate;
  return state.rates[key];
}

// Rates for many dates: one request per currency for the whole period, then each date takes the last
// published rate on or before it (weekends and holidays). pairs: [{ currency, date }].
export async function loadRates(pairs) {
  const byCur = new Map();
  for (const { currency, date } of pairs) {
    if (!date || currency === 'EUR' || state.rates[`${currency}:${date}`]) continue;
    if (!byCur.has(currency)) byCur.set(currency, new Set());
    byCur.get(currency).add(date);
  }
  for (const [cur, dates] of byCur) {
    const sorted = [...dates].sort();
    const from = new Date(Date.parse(`${sorted[0]}T00:00:00Z`) - 10 * 86400000).toISOString().slice(0, 10);
    const res = await fetch(`${FX}?from=${from}&to=${sorted.at(-1)}&base=EUR&quotes=${encodeURIComponent(cur)}`);
    if (!res.ok) throw new Error(`Câmbio indisponível (${res.status}).`);
    const days = (await res.json()).map((r) => [r.date, 1 / r.rate]);
    for (const d of sorted) {
      let rate = null;
      for (const [day, r] of days) { if (day <= d) rate = r; else break; }
      if (rate) state.rates[`${cur}:${d}`] = rate;
    }
  }
  save();
}

// ── Toast with undo ──

let toastTimer;
export function toast(text, undo) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(text)}</span>${undo ? '<button type="button" class="mv-link">Desfazer</button>' : ''}`;
  el.hidden = false;
  if (undo) el.querySelector('button').addEventListener('click', () => { undo(); el.hidden = true; });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, undo ? 8000 : 3000);
}

export function download(text, name) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Amounts in form fields: "1234,50" (decimal comma, no thousands separator) so they read back cleanly.
export const amountField = (cents) => (cents == null ? '' : (cents / 100).toFixed(2).replace('.', ','));
export const numberField = (n) => (n == null ? '' : String(n).replace('.', ','));
