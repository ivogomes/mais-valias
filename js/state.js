// Shared page state: what's saved in localStorage, the view (year, tab), ECB rates and small DOM helpers.

const KEY = 'mais-valias:v1';
const FX = 'https://api.frankfurter.dev/v2/rates';

export const $ = (sel) => document.querySelector(sel);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const tone = (cents) => (cents > 0 ? 'is-pos' : cents < 0 ? 'is-neg' : '');

// Saved: sales, dividends, transactions, crypto lots, broker annexes and countries, title settings (ISIN, kind, code,
// country), foreign accounts, cached ECB rates, the simulator's inputs and custom brackets per year, and
// small preferences (prefs.cryptoGroup: how crypto lots join into declaration lines).
export const state = load();
function load() {
  const empty = { sales: [], dividends: [], transactions: [], crypto: [], brokers: {}, brokerCountry: {}, titles: {}, accounts: [], rates: {}, sim: {}, brackets: {}, prefs: {} };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (raw && Array.isArray(raw.sales)) return { ...empty, ...raw };
  } catch { /* start empty */ }
  return empty;
}
export const save = () => localStorage.setItem(KEY, JSON.stringify(state));

// Everything at once (backup): the saved state as a file, and back. Unknown keys are dropped and missing
// ones start empty, so a backup from an older version still loads.
const EMPTY_KEYS = ['sales', 'dividends', 'transactions', 'crypto', 'brokers', 'brokerCountry', 'titles', 'accounts', 'rates', 'sim', 'brackets', 'prefs'];
export function exportAll() {
  return JSON.stringify({ app: 'mais-valias', version: 1, exported: new Date().toISOString(), data: state }, null, 2);
}
export function parseBackup(text) {
  let raw;
  try { raw = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch { throw new Error('O ficheiro não é uma cópia de segurança desta ferramenta (JSON inválido).'); }
  const data = raw?.app === 'mais-valias' ? raw.data : raw;
  if (!data || !Array.isArray(data.sales)) throw new Error('O ficheiro não é uma cópia de segurança desta ferramenta.');
  const out = {};
  for (const k of EMPTY_KEYS) {
    const empty = ['sales', 'dividends', 'transactions', 'crypto', 'accounts'].includes(k) ? [] : {};
    const v = data[k];
    out[k] = Array.isArray(empty) ? (Array.isArray(v) ? v : []) : (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  }
  return out;
}
export function replaceAll(data) {
  for (const k of EMPTY_KEYS) state[k] = data[k];
  save();
}

// Not saved: the year and view on screen (in the URL), and the sales filter.
const params = new URLSearchParams(location.search);
export const view = {
  year: Number(params.get('ano')) || null,
  tab: ['vendas', 'dividendos', 'cripto', 'transacoes', 'simulador', 'declaracao'].includes(params.get('vista')) ? params.get('vista') : 'vendas',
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

// Quotes in hundredths of a currency (London in pence, Johannesburg in cents, Tel Aviv in agorot)
// are converted through the main currency.
const MINOR = { GBX: ['GBP', 100], ZAC: ['ZAR', 100], ILA: ['ILS', 100] };
const quoteOf = (currency) => {
  const c = String(currency || '').trim();
  const m = MINOR[c.toUpperCase()] || (c === 'GBp' ? MINOR.GBX : null);
  return m ? { quote: m[0], divisor: m[1] } : { quote: c.toUpperCase(), divisor: 1 };
};

async function fxGet(query) {
  let res;
  try {
    res = await fetch(`${FX}?${query}`);
  } catch {
    throw new Error('Não foi possível contactar o serviço de câmbios (api.frankfurter.dev). Verifique a ligação à internet ou se um bloqueador de anúncios o está a impedir.');
  }
  if (!res.ok) throw new Error(`O serviço de câmbios respondeu com erro ${res.status}. Tente daqui a pouco.`);
  const data = await res.json().catch(() => null);
  if (!Array.isArray(data)) throw new Error('O serviço de câmbios devolveu uma resposta inesperada.');
  return data;
}

export async function rateOn(currency, date) {
  const key = `${currency}:${date}`;
  if (state.rates[key]) return state.rates[key];
  if (!date) throw new Error('Falta a data para procurar o câmbio.');
  const { quote, divisor } = quoteOf(currency);
  if (!/^[A-Z]{3}$/.test(quote)) throw new Error(`Moeda "${currency}" desconhecida.`);
  // A week back covers weekends and holidays: the rate is the last one published on or before the date.
  const from = new Date(Date.parse(`${date}T00:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10);
  const days = await fxGet(`from=${from}&to=${date}&base=EUR&quotes=${quote}`);
  const last = days.filter((r) => r.date <= date && r.rate).at(-1);
  if (!last) throw new Error(`O BCE não publica câmbio de ${currency} para ${date}.`);
  state.rates[key] = 1 / last.rate / divisor;
  return state.rates[key];
}

// Rates for many dates: one request per currency for the whole period, then each date takes the last
// published rate on or before it (weekends and holidays). pairs: [{ currency, date }].
// → { failed: [{ currency, reason }] }: a currency that fails doesn't stop the others.
export async function loadRates(pairs) {
  const byCur = new Map();
  for (const { currency, date } of pairs) {
    if (!date || !currency || currency === 'EUR' || state.rates[`${currency}:${date}`]) continue;
    if (!byCur.has(currency)) byCur.set(currency, new Set());
    byCur.get(currency).add(date);
  }
  const failed = [];
  let network = null;
  for (const [cur, dates] of byCur) {
    const { quote, divisor } = quoteOf(cur);
    if (!/^[A-Z]{3}$/.test(quote)) { failed.push({ currency: cur, reason: 'moeda desconhecida' }); continue; }
    const sorted = [...dates].sort();
    const from = new Date(Date.parse(`${sorted[0]}T00:00:00Z`) - 10 * 86400000).toISOString().slice(0, 10);
    let days;
    try {
      days = await fxGet(`from=${from}&to=${sorted.at(-1)}&base=EUR&quotes=${quote}`);
    } catch (err) {
      network = err;
      failed.push({ currency: cur, reason: err.message });
      continue;
    }
    const list = days.map((r) => [r.date, r.rate]).filter(([, r]) => r).sort(([a], [b]) => a.localeCompare(b));
    let missing = 0;
    for (const d of sorted) {
      let rate = null;
      for (const [day, r] of list) { if (day <= d) rate = r; else break; }
      if (rate) state.rates[`${cur}:${d}`] = 1 / rate / divisor;
      else missing++;
    }
    if (missing) failed.push({ currency: cur, reason: list.length ? `sem câmbio em ${missing} ${missing === 1 ? 'data' : 'datas'}` : 'o BCE não publica esta moeda' });
  }
  save();
  // Nothing at all came back: say why instead of a partial result.
  if (network && failed.length === byCur.size) throw network;
  return { failed };
}

export const describeFailed = (failed) => failed.map((f) => `${f.currency}: ${f.reason}`).join('; ');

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

export function download(text, name, type = 'text/csv;charset=utf-8') {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Amounts in form fields: "1234,50" (decimal comma, no thousands separator) so they read back cleanly.
export const amountField = (cents) => (cents == null ? '' : (cents / 100).toFixed(2).replace('.', ','));
export const numberField = (n) => (n == null ? '' : String(n).replace('.', ','));
