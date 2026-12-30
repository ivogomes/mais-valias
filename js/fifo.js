// Transactions and FIFO (art. 43.º, n.º 6 CIRS: the units sold are the ones bought longest ago). No DOM.
// A transaction is one buy (qty > 0) or sell (qty < 0) with its euro value and fees in cents.

import { parseDelimited, parseNumber, parseDate, toCents, newId, newSale, gainOf, yearOf } from './model.js';

const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function newTx(fields = {}) {
  return {
    id: newId(), date: '', time: '', symbol: '', isin: '', broker: '',
    qty: 0, price: null, currency: 'EUR',
    valueOrig: null, // in `currency`, when the euro value still has to be worked out
    value: null, // cents, euros, always positive: what was paid (buy) or received (sell)
    fees: 0, // cents
    ...fields,
  };
}

// ── Import ────────────────────────────────────────────────

const OWN = {
  date: ['data', 'date'], time: ['hora', 'time'], symbol: ['titulo', 'simbolo', 'produto', 'product'], isin: ['isin'],
  broker: ['corretora', 'broker'], qty: ['quantidade', 'quantity'], price: ['preco', 'precos', 'price'],
  currency: ['moeda', 'currency'], value: ['valor', 'valor€', 'value'], fees: ['despesas', 'fees'],
};

export const TX_LABELS = {
  date: 'Data', time: 'Hora', symbol: 'Título', isin: 'ISIN', broker: 'Corretora', qty: 'Quantidade',
  price: 'Preço', currency: 'Moeda', value: 'Valor €', fees: 'Despesas €',
};

// Degiro's Transactions.csv (Portuguese or English), or this tool's CSV. Degiro: the column after
// "Preços"/"Price" holds the currency; "Valor"/"Value" is in the account currency (euros) with the
// currency in the next column; fees are negative. Quantity is negative for sales.
export function importTransactions(text) {
  const rows = parseDelimited(text.replace(/^\uFEFF/, ''));
  const header = (rows[0] || []).map(norm);
  const at = (...names) => header.findIndex((h) => names.includes(h));
  const isDegiro = header.includes('isin') && (header.includes('valorlocal') || header.includes('localvalue'));
  if (isDegiro) {
    const iDate = at('data', 'date');
    const iTime = at('hora', 'time');
    const iProduct = at('produto', 'product');
    const iIsin = at('isin');
    const iQty = at('quantidade', 'quantity');
    const iPrice = at('precos', 'preco', 'price');
    // "Valor" (older files, currency in the next column) or "Valor EUR" / "Value EUR" (newer ones).
    const iValue = at('valor', 'value', 'valoreur', 'valueeur', 'waardeeur');
    const iLocal = at('valorlocal', 'localvalue', 'lokalewaarde');
    const iFees = header.findIndex((h) => h.startsWith('custos') || h.startsWith('transactionandor') || h.startsWith('transactioncosts'));
    const out = [];
    for (const r of rows.slice(1)) {
      const qty = parseNumber(r[iQty]);
      const date = parseDate(r[iDate]);
      if (!qty || !date) continue;
      const value = iValue === -1 ? null : parseNumber(r[iValue]);
      const local = iLocal === -1 ? null : parseNumber(r[iLocal]);
      out.push(withEuroValue(newTx({
        date, time: (r[iTime] || '').trim(), symbol: (r[iProduct] || '').trim(), isin: (r[iIsin] || '').trim().toUpperCase(),
        broker: 'Degiro', qty, price: parseNumber(r[iPrice]), currency: (r[iPrice + 1] || 'EUR').trim().toUpperCase() || 'EUR',
        value: value == null ? null : Math.abs(Math.round(value * 100)),
        valueOrig: local == null ? null : Math.abs(local),
        fees: iFees === -1 ? 0 : Math.abs(toCents(r[iFees]) ?? 0),
      })));
    }
    return { source: 'degiro', transactions: sortTx(out) };
  }
  if (header.includes('isin') && (header.includes('descricao') || header.includes('description'))) {
    return { source: 'degiro-account', transactions: sortTx(fromDegiroAccount(rows)) };
  }
  const col = {};
  for (const [key, names] of Object.entries(OWN)) {
    const i = header.findIndex((h) => names.includes(h));
    if (i !== -1) col[key] = i;
  }
  if (col.date == null || col.qty == null || col.value == null) {
    throw new Error('Não reconheci o ficheiro. Use o "Transações" da Degiro (CSV) ou o CSV de transações desta ferramenta.');
  }
  const get = (r, k) => (col[k] == null ? '' : (r[col[k]] ?? '').trim());
  const out = rows.slice(1).filter((r) => parseNumber(get(r, 'qty'))).map((r) => newTx({
    date: parseDate(get(r, 'date')), time: get(r, 'time'), symbol: get(r, 'symbol'), isin: get(r, 'isin').toUpperCase(),
    broker: get(r, 'broker'), qty: parseNumber(get(r, 'qty')), price: parseNumber(get(r, 'price')),
    currency: (get(r, 'currency') || 'EUR').toUpperCase(),
    value: (() => { const v = toCents(get(r, 'value')); return v == null ? null : Math.abs(v); })(),
    fees: Math.abs(toCents(get(r, 'fees')) ?? 0),
  }));
  return { source: 'csv', transactions: sortTx(out.map(withEuroValue)) };
}

// Degiro's account statement (Extrato de conta / Account.csv): trades are rows like
// "Venda 10 Apple Inc.@280 USD (US0378331005)" in the trade's currency; the commission is a separate
// row with the same order ID. An order filled in parts has several trade rows: the commission is shared
// by units. Foreign-currency trades come without a euro value: the page converts them at the ECB rate.
const TRADE = /^(compra|venda|buy|sell)\s+([\d.,]+)\s+.*@([\d.,]+)\s+([A-Z]{3})\s*\(([A-Z0-9]{12})\)\s*$/i;
function fromDegiroAccount(rows) {
  const header = rows[0].map(norm);
  const at = (...names) => header.findIndex((h) => names.includes(h));
  const iDate = at('data', 'date');
  const iTime = at('hora', 'time');
  const iProduct = at('produto', 'product');
  const iDesc = at('descricao', 'description');
  const iCur = at('mudanca', 'variacao', 'change', 'mutatie');
  const iOrder = header.findIndex((h) => h.startsWith('iddaordem') || h.startsWith('orderid'));
  const trades = [];
  const fees = new Map();
  for (const r of rows.slice(1)) {
    const desc = (r[iDesc] || '').trim();
    const order = iOrder === -1 ? '' : (r[iOrder] || '').trim();
    const amount = parseNumber(r[iCur + 1]);
    const m = desc.match(TRADE);
    if (m) {
      const sell = /^(venda|sell)$/i.test(m[1]);
      const units = /^\d{1,3}(\.\d{3})+$/.test(m[2]) ? Number(m[2].replace(/\./g, '')) : parseNumber(m[2]);
      const currency = m[4].toUpperCase();
      trades.push({
        order,
        tx: newTx({
          date: parseDate(r[iDate]), time: (r[iTime] || '').trim(), symbol: (r[iProduct] || '').trim(), isin: m[5].toUpperCase(),
          broker: 'Degiro', qty: sell ? -units : units, price: parseNumber(m[3]), currency,
          value: currency === 'EUR' && amount != null ? Math.abs(Math.round(amount * 100)) : null,
          valueOrig: amount == null ? null : Math.abs(amount),
        }),
      });
    } else if (order && /comiss|commission|fee|custo/i.test(desc) && amount != null) {
      fees.set(order, (fees.get(order) || 0) + Math.abs(Math.round(amount * 100)));
    }
  }
  const unitsByOrder = new Map();
  for (const { order, tx } of trades) unitsByOrder.set(order, (unitsByOrder.get(order) || 0) + Math.abs(tx.qty));
  return trades.map(({ order, tx }) => ({
    ...tx,
    fees: order && fees.has(order) ? Math.round((fees.get(order) * Math.abs(tx.qty)) / unitsByOrder.get(order)) : 0,
  }));
}

// A euro trade needs no rate: its value is the one in its own currency, or units × price.
export function withEuroValue(t) {
  if (t.value != null || String(t.currency || 'EUR').toUpperCase() !== 'EUR') return t;
  const v = t.valueOrig ?? (t.price != null && t.qty ? Math.abs(t.qty) * t.price : null);
  return v == null ? t : { ...t, currency: 'EUR', value: Math.abs(Math.round(v * 100)), valueOrig: null };
}

// Euro value of a foreign-currency trade at `rate` (EUR per unit of its currency).
export const txInEuros = (t, rate) => (t.value != null || t.valueOrig == null ? t : { ...t, value: Math.round(t.valueOrig * rate * 100) });

export const sortTx = (list) => list.sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '') || (b.qty - a.qty));

export function exportTransactionsCsv(list) {
  const keys = Object.keys(TX_LABELS);
  const cell = (t, k) => {
    const v = t[k];
    if (k === 'value' || k === 'fees') return v == null ? '' : (v / 100).toFixed(2).replace('.', ',');
    if (k === 'qty' || k === 'price') return v == null ? '' : String(v).replace('.', ',');
    return v ?? '';
  };
  const quote = (v) => (/[;"\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = [keys.map((k) => TX_LABELS[k]), ...list.map((t) => keys.map((k) => cell(t, k)))];
  return `\uFEFF${lines.map((l) => l.map(quote).join(';')).join('\r\n')}\r\n`;
}

// ── FIFO ──────────────────────────────────────────────────

// Positions are kept per broker and ISIN (or title when there's no ISIN). `nameOf(isin, symbol)` lets
// the page show the ticker the user uses instead of Degiro's product name.
export const positionKey = (t) => `${(t.broker || '').toLowerCase()}|${t.isin || t.symbol.toLowerCase()}`;

const EPS = 1e-9;

// → { sales: [sale lots], open: [open lots], problems: [{ tx, text }] }
// Each sale of N units consumes the oldest open lots; a lot used in part keeps the rest. Cost and
// buy fees are split in proportion to units, and so are the sale's value and fees across lots.
export function fifo(transactions, { nameOf = (isin, symbol) => symbol } = {}) {
  const lots = new Map(); // key → [{ tx, qty, value, fees }]
  const sales = [];
  const problems = [];
  for (const t of sortTx([...transactions])) {
    const key = positionKey(t);
    if (!lots.has(key)) lots.set(key, []);
    const queue = lots.get(key);
    if (t.qty > 0) {
      queue.push({ tx: t, qty: t.qty, value: t.value ?? 0, fees: t.fees || 0 });
      continue;
    }
    let left = -t.qty;
    const total = -t.qty;
    while (left > EPS && queue.length) {
      const lot = queue[0];
      const take = Math.min(lot.qty, left);
      const share = take / lot.qty;
      const cost = Math.round(lot.value * share);
      const buyFees = Math.round(lot.fees * share);
      const part = take / total;
      sales.push(newSale({
        symbol: nameOf(t.isin, t.symbol), isin: t.isin, broker: t.broker, currency: t.currency,
        buyDate: lot.tx.date, buyUnits: round(take), buyPrice: lot.tx.price, buyTotal: cost,
        sellDate: t.date, sellUnits: round(take), sellPrice: t.price, sellTotal: Math.round((t.value ?? 0) * part),
        fees: buyFees + Math.round((t.fees || 0) * part), notes: 'FIFO',
      }));
      lot.qty = round(lot.qty - take);
      lot.value -= cost;
      lot.fees -= buyFees;
      left = round(left - take);
      if (lot.qty <= EPS) queue.shift();
    }
    if (left > EPS) {
      problems.push({ tx: t, text: `Venda de ${round(total)} unidades de ${nameOf(t.isin, t.symbol)} em ${t.date}, mas só havia ${round(total - left)} compradas antes. Falta o histórico das compras (ou uma transferência de outra corretora).` });
      sales.push(newSale({
        symbol: nameOf(t.isin, t.symbol), isin: t.isin, broker: t.broker, currency: t.currency,
        sellDate: t.date, sellUnits: round(left), sellPrice: t.price, sellTotal: Math.round((t.value ?? 0) * (left / total)),
        fees: Math.round((t.fees || 0) * (left / total)), notes: 'FIFO: compra em falta',
      }));
    }
  }
  const open = [...lots.values()].flat().filter((l) => l.qty > EPS).map((l) => ({
    symbol: nameOf(l.tx.isin, l.tx.symbol), isin: l.tx.isin, broker: l.tx.broker, buyDate: l.tx.date,
    qty: l.qty, price: l.tx.price, currency: l.tx.currency, cost: l.value + l.fees,
  }));
  return { sales, open, problems };
}
const round = (n) => Math.round(n * 1e6) / 1e6;

// Days until a lot bought on `buyDate` has been held 365 days, from `today` (0 = already).
export function daysTo365(buyDate, today) {
  const held = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${buyDate}T00:00:00Z`)) / 86400000);
  return Math.max(365 - held, 0);
}

// ── Compare with the sales already entered ────────────────

// Groups both lists by broker, ISIN (or title) and sale date for one year, and reports each group
// where units, cost, proceeds or the gain differ by more than `tolerance` cents.
// isinOf(sale) gives the ISIN of a sale typed by hand (from the titles table).
export function compareSales(current, computed, year, { isinOf = (s) => s.isin, tolerance = 100 } = {}) {
  const key = (s) => `${(s.broker || '').toLowerCase()}|${isinOf(s) || s.symbol.toLowerCase()}|${s.sellDate}`;
  const group = (list) => {
    const map = new Map();
    for (const s of list.filter((x) => yearOf(x) === year)) {
      const k = key(s);
      const g = map.get(k) || { key: k, symbol: s.symbol, isin: isinOf(s) || '', broker: s.broker, sellDate: s.sellDate, units: 0, cost: 0, proceeds: 0, fees: 0, gain: 0, lots: 0, noBuy: false };
      g.units = round(g.units + (s.sellUnits || 0));
      if (s.buyTotal == null) g.noBuy = true;
      g.cost += s.buyTotal || 0; g.proceeds += s.sellTotal || 0; g.fees += s.fees || 0; g.gain += gainOf(s) || 0; g.lots++;
      map.set(k, g);
    }
    return map;
  };
  const a = group(current);
  const b = group(computed);
  // Statuses: same (within `tolerance` cents), diff (units, cost, value or gain differ), no-buy (the
  // FIFO couldn't find the purchase, so its cost is unknown), only-current, only-fifo.
  const statusOf = (x, y) => (!x ? (y.noBuy ? 'no-buy' : 'only-fifo') : !y ? 'only-current'
    : y.noBuy ? 'no-buy'
    : Math.abs(x.units - y.units) > 1e-6 || Math.abs(x.cost - y.cost) > tolerance || Math.abs(x.proceeds - y.proceeds) > tolerance || Math.abs(x.gain - y.gain) > tolerance ? 'diff' : 'same');
  const rows = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(k);
    const y = b.get(k);
    rows.push({ key: k, status: statusOf(x, y), current: x || null, fifo: y || null, symbol: (x || y).symbol, broker: (x || y).broker, sellDate: (x || y).sellDate });
  }
  // Titles typed by hand without an ISIN ("NET") against the broker's ("US18915M1071"): pair a group
  // found only on one side with the only group on the other side with the same broker, date and units.
  // The pair is proposed as a link (title → ISIN) for the page to save.
  const sameSale = (x, y) => x.broker.toLowerCase() === y.broker.toLowerCase() && x.sellDate === y.sellDate && Math.abs(x.units - y.units) < 1e-6;
  for (const r of rows.filter((q) => q.status === 'only-current' && !q.current.isin)) {
    const unmatched = (q) => !q.current && q.fifo;
    const candidates = rows.filter((q) => unmatched(q) && q.status !== 'merged' && sameSale(r.current, q.fifo));
    const back = rows.filter((q) => q.status === 'only-current' && !q.current.isin && candidates[0] && sameSale(q.current, candidates[0].fifo));
    if (candidates.length !== 1 || back.length !== 1) continue;
    const other = candidates[0];
    r.fifo = other.fifo;
    r.status = statusOf(r.current, r.fifo);
    r.link = { symbol: r.current.symbol, isin: other.fifo.isin };
    other.status = 'merged';
  }
  return rows.filter((r) => r.status !== 'merged').sort((p, q) => p.sellDate.localeCompare(q.sellDate) || p.symbol.localeCompare(q.symbol));
}
