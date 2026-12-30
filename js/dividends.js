// Dividends (categoria E): the rules, with no DOM. Money in cents; amounts in the original currency
// are kept as numbers so the euro values can be recomputed at the ECB rate of the payment day.

import { parseDelimited, parseNumber, parseDate, toCents, newId, TAX_RATE } from './model.js';

const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function newDividend(fields = {}) {
  return {
    id: newId(), date: '', symbol: '', isin: '', country: '', broker: '', currency: 'EUR',
    grossOrig: null, taxOrig: null, // in `currency`
    gross: null, foreignTax: 0, ptTax: 0, // cents, in euros
    half: false, notes: '',
    ...fields,
  };
}

// The issuer's country from the ISIN ("US0378331005" → "US").
export const countryOfIsin = (isin) => (/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin || '') ? isin.slice(0, 2) : '');

export const yearOfDividend = (d) => (d.date ? Number(d.date.slice(0, 4)) : null);

// Euros from the original currency at `rate` (EUR per unit).
export function applyRate(d, rate) {
  return {
    ...d,
    gross: d.grossOrig == null ? d.gross : Math.round(d.grossOrig * rate * 100),
    foreignTax: d.taxOrig == null ? d.foreignTax : Math.round(d.taxOrig * rate * 100),
  };
}

// ── Import ────────────────────────────────────────────────

const OWN = {
  date: ['data'], symbol: ['titulo', 'simbolo'], isin: ['isin'], country: ['pais'], broker: ['corretora'],
  currency: ['moeda'], grossOrig: ['brutomoeda'], taxOrig: ['impostoestrangeiromoeda'],
  gross: ['bruto'], foreignTax: ['impostoestrangeiro'], ptTax: ['retidoemportugal'],
  half: ['englobara50'], notes: ['notas'],
};

export const DIV_LABELS = {
  date: 'Data', symbol: 'Título', isin: 'ISIN', country: 'País', broker: 'Corretora', currency: 'Moeda',
  grossOrig: 'Bruto (moeda)', taxOrig: 'Imposto estrangeiro (moeda)', gross: 'Bruto €', foreignTax: 'Imposto estrangeiro €',
  ptTax: 'Retido em Portugal €', half: 'Englobar a 50%', notes: 'Notas',
};

// This tool's CSV, or Degiro's account statement (Extrato de conta / Account statement, CSV).
// Returns { dividends, source }. Degiro rows come in the original currency, without euro values:
// the page converts them at the ECB rate of each date.
export function importDividends(text) {
  const rows = parseDelimited(text.replace(/^\uFEFF/, ''));
  const header = (rows[0] || []).map(norm);
  if (header.includes('isin') && (header.includes('descricao') || header.includes('description'))) {
    return { source: 'degiro', dividends: fromDegiro(rows) };
  }
  const col = {};
  for (const [key, names] of Object.entries(OWN)) {
    const i = header.findIndex((h) => names.includes(h));
    if (i !== -1) col[key] = i;
  }
  if (col.date == null || (col.gross == null && col.grossOrig == null)) {
    throw new Error('Não reconheci o ficheiro. Use o CSV desta ferramenta ou o extrato de conta da Degiro (CSV).');
  }
  const get = (r, k) => (col[k] == null ? '' : (r[col[k]] ?? '').trim());
  const dividends = rows.slice(1).filter((r) => get(r, 'date')).map((r) => {
    const isin = get(r, 'isin').toUpperCase();
    return newDividend({
      date: parseDate(get(r, 'date')), symbol: get(r, 'symbol'), isin,
      country: (get(r, 'country') || countryOfIsin(isin)).toUpperCase(), broker: get(r, 'broker'),
      currency: (get(r, 'currency') || 'EUR').toUpperCase(),
      grossOrig: parseNumber(get(r, 'grossOrig')), taxOrig: parseNumber(get(r, 'taxOrig')),
      gross: toCents(get(r, 'gross')), foreignTax: toCents(get(r, 'foreignTax')) ?? 0, ptTax: toCents(get(r, 'ptTax')) ?? 0,
      half: /^(sim|s|yes|y|true|1|x)$/i.test(get(r, 'half')), notes: get(r, 'notes'),
    });
  });
  return { source: 'csv', dividends };
}

// Degiro: one row per movement. "Dividendo"/"Dividend" is the gross, "Imposto sobre dividendo"/
// "Dividend Tax" the tax withheld abroad (negative). The currency sits in the "Mudança"/"Variação"/
// "Change" column and the amount in the unnamed column after it. Rows of one payment share date and
// ISIN; Degiro sometimes posts a dividend and reverses it a few times (+1,05 / −1,05…), so the rows
// are summed, not taken one by one.
function fromDegiro(rows) {
  const header = rows[0].map(norm);
  const at = (names) => header.findIndex((h) => names.includes(h));
  const iDate = at(['data', 'date']);
  const iProduct = at(['produto', 'product']);
  const iIsin = at(['isin']);
  const iDesc = at(['descricao', 'description']);
  const iCur = at(['mudanca', 'variacao', 'change', 'mutatie']);
  const groups = new Map();
  for (const r of rows.slice(1)) {
    const desc = (r[iDesc] || '').toLowerCase();
    if (!/dividend/.test(desc)) continue;
    const isTax = /imposto|tax|belasting|steuer/.test(desc);
    const amount = parseNumber(r[iCur + 1]);
    const date = parseDate(r[iDate]);
    if (amount == null || !date) continue;
    const isin = (r[iIsin] || '').trim().toUpperCase();
    const currency = (r[iCur] || 'EUR').trim().toUpperCase();
    const key = `${date}|${isin}|${currency}`;
    if (!groups.has(key)) {
      groups.set(key, newDividend({
        date, isin, currency, symbol: (r[iProduct] || '').trim(), country: countryOfIsin(isin),
        broker: 'Degiro', grossOrig: 0, taxOrig: 0, half: countryOfIsin(isin) === 'PT',
      }));
    }
    const d = groups.get(key);
    if (isTax) d.taxOrig = round4(d.taxOrig - amount);
    else d.grossOrig = round4(d.grossOrig + amount);
  }
  return [...groups.values()]
    .filter((d) => d.grossOrig > 0)
    .map((d) => (d.currency === 'EUR' ? applyRate(d, 1) : d))
    .sort((a, b) => a.date.localeCompare(b.date));
}
const round4 = (n) => Math.round(n * 10000) / 10000;

export function exportDividendsCsv(dividends) {
  const keys = Object.keys(DIV_LABELS);
  const cell = (d, k) => {
    const v = d[k];
    if (['gross', 'foreignTax', 'ptTax'].includes(k)) return v == null ? '' : (v / 100).toFixed(2).replace('.', ',');
    if (['grossOrig', 'taxOrig'].includes(k)) return v == null ? '' : String(v).replace('.', ',');
    if (k === 'half') return v ? 'sim' : '';
    return v ?? '';
  };
  const quote = (v) => (/[;"\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = [keys.map((k) => DIV_LABELS[k]), ...dividends.map((d) => keys.map((k) => cell(d, k)))];
  return `\uFEFF${lines.map((l) => l.map(quote).join(';')).join('\r\n')}\r\n`;
}

// ── Double-taxation credit ────────────────────────────────

// Where Portugal has a tax treaty, the credit can't exceed the tax the treaty lets the source country
// charge (art. 81.º, n.º 2 CIRS), even if more was withheld. Rates for portfolio dividends, in %.
// Only the ones I'm sure of; other countries get no cap here (check the treaty).
export const TREATY_RATES = { US: 15 };

// The part of the tax withheld abroad that Portugal can credit, before the 28% (or englobamento) cap.
export function creditable(d) {
  const rate = TREATY_RATES[d.country];
  const paid = d.foreignTax || 0;
  return rate == null || d.gross == null ? paid : Math.min(paid, Math.round(d.gross * rate / 100));
}

// ── Summary ───────────────────────────────────────────────

export function dividendSummary(dividends, year) {
  const list = dividends.filter((d) => yearOfDividend(d) === year && d.gross != null);
  const byCountry = new Map();
  let gross = 0; let foreignTax = 0; let ptTax = 0; let credit = 0;
  for (const d of list) {
    const tax28 = Math.round(d.gross * TAX_RATE);
    const cr = Math.min(creditable(d), tax28);
    gross += d.gross; foreignTax += d.foreignTax || 0; ptTax += d.ptTax || 0; credit += cr;
    const k = d.country || '';
    const g = byCountry.get(k) || { country: k, count: 0, gross: 0, foreignTax: 0, ptTax: 0, credit: 0 };
    g.count++; g.gross += d.gross; g.foreignTax += d.foreignTax || 0; g.ptTax += d.ptTax || 0; g.credit += cr;
    byCountry.set(k, g);
  }
  const tax = Math.round(gross * TAX_RATE) - credit;
  return {
    count: list.length, gross, foreignTax, ptTax, credit,
    tax, // 28% minus the credit for tax paid abroad
    due: tax - ptTax,
    lost: foreignTax - credit, // withheld abroad above what Portugal credits (reclaim it there)
    overTreaty: list.reduce((a, d) => a + (d.foreignTax || 0) - creditable(d), 0), // above the treaty rate
    byCountry: [...byCountry.values()].sort((a, b) => b.gross - a.gross),
  };
}

export function dividendProblems(d) {
  const out = [];
  const add = (level, text) => out.push({ id: d.id, level, text });
  if (!d.date) add('error', 'Falta a data.');
  if (d.gross == null) add('error', d.grossOrig != null ? `Falta converter para euros (${d.currency}). Use "Converter com o câmbio do BCE".` : 'Falta o valor bruto.');
  if (!d.country) add('warn', 'Falta o país da fonte (é pedido no anexo J).');
  if (d.gross && d.foreignTax > d.gross * 0.35) add('warn', 'O imposto retido no estrangeiro passa de 35% do bruto. Confirme os valores.');
  const rate = TREATY_RATES[d.country];
  if (rate != null && d.gross && d.foreignTax > Math.round(d.gross * rate / 100) + 1) {
    add('warn', `Retenção de ${Math.round((d.foreignTax / d.gross) * 100)}% em ${countryName(d.country)}, acima dos ${rate}% da convenção: Portugal só aceita ${rate}% como crédito. Confirme o formulário W-8BEN na corretora; o excesso só se recupera no país de origem.`);
  }
  return out;
}

// Common country names, for the table (codes otherwise).
export const COUNTRY_NAMES = {
  PT: 'Portugal', US: 'Estados Unidos', IE: 'Irlanda', NL: 'Países Baixos', DE: 'Alemanha', FR: 'França',
  ES: 'Espanha', LU: 'Luxemburgo', GB: 'Reino Unido', CH: 'Suíça', BE: 'Bélgica', IT: 'Itália', CA: 'Canadá',
  DK: 'Dinamarca', SE: 'Suécia', FI: 'Finlândia', NO: 'Noruega', JP: 'Japão', AU: 'Austrália',
};
export const countryName = (code) => (code ? COUNTRY_NAMES[code] || code : 'Sem país');
