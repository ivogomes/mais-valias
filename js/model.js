// Mais-valias: the rules, with no DOM. Money is in cents (integers); prices and units are numbers.
// A sale ("venda") is one matched lot: what was bought, when and for how much, and what it was sold for.
// Tests: node --test test/*.mjs

export const TAX_RATE = 0.28; // taxa especial (art. 72.º CIRS)
export const SHORT_TERM_DAYS = 365; // held for less than this: englobamento obrigatório in the top bracket

// ── Parsing ───────────────────────────────────────────────

// "1 697,50 €", "$79,72", "1697.50", "-146,68 €" → number (or null when empty).
// A comma is the decimal separator unless a dot comes after it ("1,234.56").
export function parseNumber(value) {
  if (value == null) return null;
  let s = String(value).replace(/[€$£\s\u00a0\u202f]/g, '').replace(/[A-Za-z]/g, '');
  if (!s || s === '-') return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
  else if (lastDot > lastComma && lastComma !== -1) s = s.replace(/,/g, '');
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, ''); // "1.234.567"
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export const toCents = (value) => {
  const n = parseNumber(value);
  return n == null ? null : Math.round(n * 100);
};

// "2022/05/05", "2022-05-05", "05/05/2022" → "2022-05-05" (or '' when not a date).
export function parseDate(value) {
  const s = String(value ?? '').trim();
  let m = s.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (m) return iso(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return iso(m[3], m[2], m[1]);
  return '';
}
const iso = (y, mo, d) => {
  const out = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const t = new Date(`${out}T00:00:00Z`);
  return Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== out ? '' : out;
};

// Delimited text (tab, ; or ,) with "quoted" fields → array of rows.
export function parseDelimited(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const delim = firstLine.includes('\t') ? '\t' : firstLine.includes(';') ? ';' : ',';
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Column names this tool understands: its own export, and the spreadsheet's ("C: Data", "V: Total €"…).
const COLUMNS = {
  symbol: ['simbolo', 'symbol', 'ticker', 'ativo', 'activo'],
  isin: ['isin'],
  broker: ['corretora', 'broker'],
  currency: ['moeda', 'currency'],
  buyDate: ['datacompra', 'cdata'],
  buyUnits: ['unidadescompra', 'cunidades'],
  buyPrice: ['precocompra', 'cvalor'],
  buyTotal: ['totalcompra', 'ctotal'],
  sellDate: ['datavenda', 'vdata'],
  sellUnits: ['unidadesvenda', 'vunidades'],
  sellPrice: ['precovenda', 'vvalor'],
  sellTotal: ['totalvenda', 'vtotal'],
  fees: ['despesas', 'comissoes', 'comissao', 'fees'],
  sheetGain: ['maisvaliafolha', 'maisvalias', 'maisvalia'],
  notes: ['notas', 'notes'],
};

// Text from the spreadsheet (pasted or a .tsv/.csv file) or from this tool's export → sales.
// Rows without a symbol (blank filler rows, the totals row) are skipped.
export function importSales(text) {
  const rows = parseDelimited(text.replace(/^\uFEFF/, ''));
  const headerAt = rows.findIndex((r) => r.some((c) => COLUMNS.symbol.includes(norm(c))));
  if (headerAt === -1) throw new Error('Não encontrei a linha de cabeçalho (com a coluna "Símbolo").');
  const header = rows[headerAt].map(norm);
  const col = {};
  for (const [key, names] of Object.entries(COLUMNS)) {
    const i = header.findIndex((h) => names.includes(h));
    if (i !== -1) col[key] = i;
  }
  for (const need of ['buyDate', 'buyTotal', 'sellDate', 'sellTotal']) {
    if (col[need] == null) throw new Error(`Falta a coluna "${LABELS[need]}".`);
  }
  const get = (r, key) => (col[key] == null ? '' : (r[col[key]] ?? '').trim());
  const sales = [];
  for (const r of rows.slice(headerAt + 1)) {
    const symbol = get(r, 'symbol');
    if (!symbol) continue;
    const rawPrice = get(r, 'buyPrice') + get(r, 'sellPrice');
    const currency = (get(r, 'currency') || (rawPrice.includes('$') ? 'USD' : rawPrice.includes('£') ? 'GBP' : 'EUR')).toUpperCase();
    sales.push(newSale({
      symbol,
      isin: get(r, 'isin').toUpperCase(),
      broker: get(r, 'broker'),
      currency,
      buyDate: parseDate(get(r, 'buyDate')),
      buyUnits: parseNumber(get(r, 'buyUnits')),
      buyPrice: parseNumber(get(r, 'buyPrice')),
      buyTotal: toCents(get(r, 'buyTotal')),
      sellDate: parseDate(get(r, 'sellDate')),
      sellUnits: parseNumber(get(r, 'sellUnits')),
      sellPrice: parseNumber(get(r, 'sellPrice')),
      sellTotal: toCents(get(r, 'sellTotal')),
      fees: toCents(get(r, 'fees')) ?? 0,
      sheetGain: toCents(get(r, 'sheetGain')),
      notes: get(r, 'notes'),
    }));
  }
  return sales;
}

export const LABELS = {
  symbol: 'Símbolo', isin: 'ISIN', broker: 'Corretora', currency: 'Moeda',
  buyDate: 'Data compra', buyUnits: 'Unidades compra', buyPrice: 'Preço compra', buyTotal: 'Total compra €',
  sellDate: 'Data venda', sellUnits: 'Unidades venda', sellPrice: 'Preço venda', sellTotal: 'Total venda €',
  fees: 'Despesas €', sheetGain: 'Mais-valia (folha) €', notes: 'Notas',
};

let seq = 0;
export const newId = () => `s${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function newSale(fields = {}) {
  return {
    id: newId(), symbol: '', isin: '', broker: '', currency: 'EUR',
    buyDate: '', buyUnits: null, buyPrice: null, buyTotal: null,
    sellDate: '', sellUnits: null, sellPrice: null, sellTotal: null,
    fees: 0, sheetGain: null, notes: '',
    ...fields,
  };
}

// ── Export ────────────────────────────────────────────────

// Semicolons and decimal commas, so Excel and Numbers in Portuguese open it as columns; importSales reads it back.
export function exportCsv(sales) {
  const keys = Object.keys(LABELS);
  const num = (n, dp) => (n == null ? '' : dp == null ? String(n).replace('.', ',') : n.toFixed(dp).replace('.', ','));
  const cell = (s, key) => {
    const v = s[key];
    if (['buyTotal', 'sellTotal', 'fees', 'sheetGain'].includes(key)) return v == null ? '' : num(v / 100, 2);
    if (['buyUnits', 'sellUnits', 'buyPrice', 'sellPrice'].includes(key)) return num(v);
    return v ?? '';
  };
  const quote = (v) => (/[;"\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = [keys.map((k) => LABELS[k]), ...sales.map((s) => keys.map((k) => cell(s, k)))];
  return `\uFEFF${lines.map((l) => l.map(quote).join(';')).join('\r\n')}\r\n`;
}

// ── Calculations ──────────────────────────────────────────

const DAY = 86400000;
export const daysHeld = (s) => (s.buyDate && s.sellDate
  ? Math.round((Date.parse(`${s.sellDate}T00:00:00Z`) - Date.parse(`${s.buyDate}T00:00:00Z`)) / DAY)
  : null);

export const gainOf = (s) => (s.sellTotal == null || s.buyTotal == null ? null : s.sellTotal - s.buyTotal - (s.fees || 0));

export const isShortTerm = (s) => {
  const d = daysHeld(s);
  return d != null && d >= 0 && d < SHORT_TERM_DAYS;
};

export const yearOf = (s) => (s.sellDate ? Number(s.sellDate.slice(0, 4)) : null);

// The years that have sales, newest first; the current year is always there.
export function years(sales, now = new Date()) {
  const set = new Set(sales.map(yearOf).filter(Boolean));
  set.add(now.getFullYear());
  return [...set].sort((a, b) => b - a);
}

// The euro amount a foreign-currency total should be: units × price × EUR per unit.
export const eurFrom = (units, price, rate) => (units == null || price == null || !rate ? null : Math.round(units * price * rate * 100));

// The rate a total implies (EUR per 1 unit of the currency), to compare with the official one.
export const impliedRate = (totalCents, units, price) => (totalCents == null || !units || !price ? null : totalCents / 100 / (units * price));

function sum(list) {
  let gains = 0; let losses = 0; let sales = 0; let cost = 0; let fees = 0;
  for (const s of list) {
    const g = gainOf(s);
    if (g == null) continue;
    if (g >= 0) gains += g; else losses += g;
    sales += s.sellTotal; cost += s.buyTotal; fees += s.fees || 0;
  }
  const balance = gains + losses;
  return { count: list.length, gains, losses, balance, sales, cost, fees, tax: balance > 0 ? Math.round(balance * TAX_RATE) : 0 };
}

// Annex for a broker: 'G' (in Portugal), 'J' (abroad) or '' (not set yet).
export const annexOf = (s, brokers) => brokers[s.broker] ?? '';

// Everything the summary shows for one year.
export function summary(sales, year, brokers = {}) {
  const ofYear = sales.filter((s) => yearOf(s) === year);
  const groupBy = (keyFn) => {
    const map = new Map();
    for (const s of ofYear) {
      const k = keyFn(s);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(s);
    }
    return [...map].map(([key, list]) => ({ key, ...sum(list) })).sort((a, b) => String(a.key).localeCompare(String(b.key), 'pt'));
  };
  return {
    year,
    total: sum(ofYear),
    shortTerm: sum(ofYear.filter(isShortTerm)),
    longTerm: sum(ofYear.filter((s) => !isShortTerm(s))),
    byBroker: groupBy((s) => s.broker || ''),
    byAnnex: groupBy((s) => annexOf(s, brokers)),
    bySymbol: groupBy((s) => s.symbol),
  };
}

// Things to look at before filling the declaration. Each: { id, level: 'error'|'warn', text }.
export function problems(sale, { rates } = {}) {
  const out = [];
  const add = (level, text) => out.push({ id: sale.id, level, text });
  if (!sale.buyDate) add('error', 'Falta a data de compra.');
  if (!sale.sellDate) add('error', 'Falta a data de venda.');
  if (sale.buyTotal == null) add('error', 'Falta o total da compra em euros.');
  if (sale.sellTotal == null) add('error', 'Falta o total da venda em euros.');
  const d = daysHeld(sale);
  if (d != null && d < 0) add('error', `A venda (${sale.sellDate}) é anterior à compra (${sale.buyDate}). Uma das datas está errada.`);
  if (sale.buyUnits != null && sale.sellUnits != null && sale.buyUnits !== sale.sellUnits) {
    add('warn', `Unidades diferentes na compra (${sale.buyUnits}) e na venda (${sale.sellUnits}). Cada linha deve ser um lote vendido por inteiro.`);
  }
  const g = gainOf(sale);
  if (g != null && sale.sheetGain != null && Math.abs(g - sale.sheetGain) > 2) {
    add('warn', `A folha dizia ${fmtEur(sale.sheetGain)} de mais-valia, mas venda − compra − despesas dá ${fmtEur(g)}.`);
  }
  for (const side of ['buy', 'sell']) {
    const official = rates?.[`${sale.currency}:${sale[`${side}Date`]}`];
    const implied = impliedRate(sale[`${side}Total`], sale[`${side}Units`], sale[`${side}Price`]);
    if (official && implied && Math.abs(implied / official - 1) > 0.01) {
      const want = eurFrom(sale[`${side}Units`], sale[`${side}Price`], official);
      add('warn', `O total da ${side === 'buy' ? 'compra' : 'venda'} (${fmtEur(sale[`${side}Total`])}) usa um câmbio de ${implied.toFixed(4)} €/${sale.currency}; o do BCE em ${sale[`${side}Date`]} é ${official.toFixed(4)} (daria ${fmtEur(want)}).`);
    }
  }
  return out;
}

// ── Formatting ────────────────────────────────────────────

const eur = new Intl.NumberFormat('pt-PT', { style: 'currency', currency: 'EUR' });
export const fmtEur = (cents) => (cents == null ? '—' : eur.format(cents / 100));
export const fmtSigned = (cents) => (cents == null ? '—' : `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${eur.format(Math.abs(cents) / 100)}`);
export const fmtNum = (n, max = 4) => (n == null ? '—' : new Intl.NumberFormat('pt-PT', { maximumFractionDigits: max }).format(n));
export const fmtDate = (isoDate) => (isoDate ? isoDate.split('-').reverse().join('/') : '—');
