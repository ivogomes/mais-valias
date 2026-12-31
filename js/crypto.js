// Criptoativos: the rules, with no DOM. Money in cents. A lot is one row of a platform's sales statement:
// what was sold, when it was acquired (bought, staking, Learn & Earn) and for how much.
// Since 2023 (art. 10.º CIRS, Lei 24-D/2022): held 365 days or more → exempt, declared in anexo G1
// quadro 7; held less → taxed at 28% (anexo G quadro 18 in Portugal, anexo J quadro 9.4 A abroad).

import { parseDelimited, parseNumber, newId, daysHeld, isShortTerm, TAX_RATE } from './model.js';

export function newCryptoLot(fields = {}) {
  return {
    id: newId(), asset: '', platform: '', country: '',
    buyDate: '', sellDate: '', units: null,
    buyTotal: null, sellTotal: null, fees: 0, // cents
    ...fields,
  };
}

export const yearOfCrypto = (l) => (l.sellDate ? Number(l.sellDate.slice(0, 4)) : null);
export const cryptoGain = (l) => (l.sellTotal == null || l.buyTotal == null ? null : l.sellTotal - l.buyTotal - (l.fees || 0));
export const isExempt = (l) => !isShortTerm(l) && daysHeld(l) != null;

// Platforms in Portugal declare short holdings in anexo G; anywhere else in anexo J.
export const cryptoAnnex = (l) => (l.country === 'PT' ? 'G' : 'J');

// "07.05.26", "07.05.2026", "2026-05-07" → "2026-05-07".
function cryptoDate(value) {
  const s = String(value ?? '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return s;
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/);
  if (!m) return '';
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

// "+ €106.02", "- €487.56", "€0.00" → 10602, 48756, 0 (always positive: the column says which side).
const absCents = (value) => {
  const n = parseNumber(String(value ?? '').replace(/^[+-]\s*/, ''));
  return n == null ? null : Math.round(Math.abs(n) * 100);
};

const COUNTRY_NAMES = { cyprus: 'CY', chipre: 'CY', portugal: 'PT', lithuania: 'LT', lituania: 'LT', malta: 'MT', ireland: 'IE', irlanda: 'IE', germany: 'DE', alemanha: 'DE', netherlands: 'NL', luxembourg: 'LU', france: 'FR', spain: 'ES', austria: 'AT', 'united states': 'US' };
const cell0 = (r) => String(r[0] ?? '').trim();

// Revolut's consolidated crypto statement ("consolidated-statement", pasted from the sheet or as CSV/TSV):
// the "Transaction statement (only sales)" table, one row per lot, euro columns first. The platform and
// its country come from "Financial institution information". Returns { lots, platform, country, total }
// where total is the statement's own Total row, to compare with the sum of the lots.
export function importCrypto(text) {
  const rows = parseDelimited(String(text).replace(/^\uFEFF/, ''));
  const start = rows.findIndex((r) => /^transaction statement \(only sales\)/i.test(cell0(r)));
  if (start === -1) throw new Error('Não encontrei a tabela "Transaction statement (only sales)". Use o extrato consolidado de cripto da Revolut.');

  let platform = '';
  let country = '';
  for (const r of rows) {
    const i = r.findIndex((c) => /^financial institution name$/i.test(String(c).trim()));
    if (i !== -1) platform = String(r[i + 1] ?? '').trim();
    const j = r.findIndex((c) => /^address and country$/i.test(String(c).trim()));
    if (j !== -1) {
      const last = String(r[j + 1] ?? '').split(',').pop().trim().toLowerCase();
      country = COUNTRY_NAMES[last] || '';
    }
  }
  const short = /revolut/i.test(platform) ? 'Revolut' : platform || 'Revolut';

  // Header, then lots until the Total row. Columns (euro side): 0 sale date, 1 purchase date, 2 symbol,
  // 4 units, 9 sale value €, 10 purchase value €, 13 gain €, 15 fees €.
  const lots = [];
  let total = null;
  for (const r of rows.slice(start + 2)) {
    const first = cell0(r);
    if (/^total$/i.test(first)) {
      const nums = r.slice(1).map((c) => String(c).trim()).filter(Boolean);
      // Total row: sale €, purchase €, sale $, purchase $, gain €, gain $, fees €, fees $.
      total = { sellTotal: absCents(nums[0]), buyTotal: absCents(nums[1]), fees: absCents(nums[6]) };
      break;
    }
    if (!first) break;
    const sellDate = cryptoDate(r[0]);
    if (!sellDate) continue;
    lots.push(newCryptoLot({
      asset: String(r[2] ?? '').trim().toUpperCase(),
      platform: short, country,
      buyDate: cryptoDate(r[1]), sellDate,
      units: parseNumber(r[4]),
      sellTotal: absCents(r[9]), buyTotal: absCents(r[10]), fees: absCents(r[15]) ?? 0,
    }));
  }
  if (!lots.length) throw new Error('A tabela de vendas da Revolut está vazia.');
  return { lots, platform: short, country, total };
}

// ── Summary ───────────────────────────────────────────────

function sum(list) {
  let gains = 0; let losses = 0; let sellTotal = 0; let buyTotal = 0; let fees = 0;
  for (const l of list) {
    const g = cryptoGain(l);
    if (g == null) continue;
    if (g >= 0) gains += g; else losses += g;
    sellTotal += l.sellTotal; buyTotal += l.buyTotal; fees += l.fees || 0;
  }
  const balance = gains + losses;
  return { count: list.length, gains, losses, balance, sellTotal, buyTotal, fees };
}

// Everything the Cripto view shows for one year. The tax is 28% of a positive short-term balance; the
// exempt part pays nothing, and its losses don't count either.
export function cryptoSummary(lots, year) {
  const ofYear = lots.filter((l) => yearOfCrypto(l) === year);
  const short = sum(ofYear.filter((l) => isShortTerm(l)));
  const exempt = sum(ofYear.filter(isExempt));
  const byAsset = new Map();
  for (const l of ofYear) {
    const a = byAsset.get(l.asset) || { asset: l.asset, short: [], exempt: [] };
    (isShortTerm(l) ? a.short : a.exempt).push(l);
    byAsset.set(l.asset, a);
  }
  return {
    year,
    total: sum(ofYear),
    short,
    exempt,
    tax: short.balance > 0 ? Math.round(short.balance * TAX_RATE) : 0,
    byAsset: [...byAsset.values()].map((a) => ({ asset: a.asset, short: sum(a.short), exempt: sum(a.exempt) })).sort((a, b) => a.asset.localeCompare(b.asset)),
  };
}

// Declaration lines, grouped by `by`:
//   'day'   — same asset, sale date and acquisition date (exact: nothing is lost);
//   'month' — same asset, sale date and month of acquisition;
//   'asset' — same asset and sale date: one line per asset and sale day.
// Exempt and taxed lots never share a line. A line that joins several acquisition dates carries the
// latest one (the shortest holding, so the exempt/taxed split it shows stays true) and `buyFrom`, the
// earliest. Staking leaves hundreds of tiny lots: 'day' already keeps them to one per day.
export const GROUPINGS = {
  day: 'Por dia de aquisição (exato)',
  month: 'Por mês de aquisição',
  asset: 'Uma linha por ativo e dia de venda',
};

export function cryptoLines(lots, by = 'day') {
  const map = new Map();
  for (const l of lots) {
    const when = by === 'asset' ? '' : by === 'month' ? (l.buyDate || '').slice(0, 7) : l.buyDate;
    const k = [l.asset, l.platform, l.country, l.sellDate, isExempt(l) ? 'x' : 's', when].join('|');
    const g = map.get(k) || { asset: l.asset, platform: l.platform, country: l.country, sellDate: l.sellDate, buyDate: l.buyDate, buyFrom: l.buyDate, units: 0, sellTotal: 0, buyTotal: 0, fees: 0, lots: 0 };
    if (l.buyDate > g.buyDate) g.buyDate = l.buyDate;
    if (l.buyDate < g.buyFrom) g.buyFrom = l.buyDate;
    g.units += l.units || 0; g.sellTotal += l.sellTotal || 0; g.buyTotal += l.buyTotal || 0; g.fees += l.fees || 0; g.lots++;
    map.set(k, g);
  }
  return [...map.values()].sort((a, b) => a.sellDate.localeCompare(b.sellDate) || a.buyDate.localeCompare(b.buyDate) || a.asset.localeCompare(b.asset));
}

// The balances the simulator adds to the sales': only the part held under 365 days is taxed, and it
// joins the same category G balance (art. 72.º, n.º 1, al. c), which lists al. k), crypto). It also
// counts as short-term for the obligatory englobamento in the top bracket.
export function withCrypto(gains, crypto) {
  const s = crypto?.short?.balance || 0;
  return { total: gains.total + s, short: gains.short + s, long: gains.long };
}

export function cryptoProblems(l) {
  const out = [];
  const add = (level, text) => out.push({ id: l.id, level, text });
  if (!l.buyDate) add('error', 'Falta a data de aquisição.');
  if (l.sellTotal == null || l.buyTotal == null) add('error', 'Falta o valor de realização ou de aquisição.');
  const d = daysHeld(l);
  if (d != null && d < 0) add('error', `A venda (${l.sellDate}) é anterior à aquisição (${l.buyDate}).`);
  return out;
}
