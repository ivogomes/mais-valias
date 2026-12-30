// The englobamento simulator: IRS on investment income with and without englobamento. No DOM.
// Works in euros (floats) and returns cents. What it compares is the IRS these incomes ADD to the
// rest of the return: deductions à coleta are the same in every scenario, so they cancel out.

import { TAX_RATE } from './model.js';

// Escalões (art. 68.º CIRS): upper limit of each bracket in euros (null = no limit) and its rate.
// 2025: Lei 55-A/2025. 2026: OE2026 (limits +3,51%, rates of the 2nd–5th brackets −0,3 p.p.).
// Editable in the page: confirm them on the Portal das Finanças before relying on the result.
export const DEFAULT_BRACKETS = {
  2025: [
    [8059, 12.5], [12160, 16], [17233, 21.5], [22306, 24.4], [28400, 31.4],
    [41629, 34.9], [44987, 43.1], [83696, 44.6], [null, 48],
  ],
  2026: [
    [8342, 12.5], [12587, 15.7], [17838, 21.2], [23089, 24.1], [29397, 31.1],
    [43090, 34.9], [46566, 43.1], [86634, 44.6], [null, 48],
  ],
};

// The table for a year: the user's own, else the default for that year, else the latest default.
export function bracketsFor(year, saved = {}) {
  if (saved[year]) return saved[year];
  if (DEFAULT_BRACKETS[year]) return DEFAULT_BRACKETS[year];
  const latest = Math.max(...Object.keys(DEFAULT_BRACKETS).map(Number));
  return DEFAULT_BRACKETS[latest];
}

export const isDefaultBrackets = (year, saved = {}) => !saved[year] && Boolean(DEFAULT_BRACKETS[year]);

// Progressive tax on one quotient of income (euros).
export function progressive(income, brackets) {
  let tax = 0;
  let from = 0;
  for (const [upTo, rate] of brackets) {
    const top = upTo == null ? Infinity : upTo;
    if (income > from) tax += (Math.min(income, top) - from) * (rate / 100);
    from = top;
  }
  return tax;
}

// Taxa adicional de solidariedade (art. 68.º-A): 2,5% from 80 000 € to 250 000 €, 5% above.
export const solidarity = (income) => 0.025 * Math.min(Math.max(income - 80000, 0), 170000) + 0.05 * Math.max(income - 250000, 0);

// IRS on a rendimento coletável (euros), with the quociente conjugal when filing jointly.
export function irs(colectavel, { brackets, joint = false }) {
  const q = joint ? 2 : 1;
  const per = Math.max(colectavel, 0) / q;
  return q * (progressive(per, brackets) + solidarity(per));
}

export const marginalRate = (colectavel, opts) => (irs(colectavel + 100, opts) - irs(colectavel, opts)) / 100;

export const topThreshold = (brackets) => brackets.at(-2)[0];

// Rendimento coletável from category A: gross minus the specific deduction, which is the larger of
// the social security paid and the legal minimum (8,54 × IAS).
export const colectavelFromWork = ({ gross = 0, socialSecurity = 0, minDeduction = 0 }) => Math.max(gross - Math.max(socialSecurity, minDeduction), 0);

const c = (euros) => Math.round(euros * 100);
const e = (cents) => (cents || 0) / 100;

// The two scenarios.
//   base: rendimento coletável without these incomes (euros)
//   gains: { total, short, long } balances in cents (from summary())
//   dividends: [{ gross, foreignTax, ptTax, half, creditable? }] in cents; half = only 50% englobado
//   (art. 40.º-A); creditable = the foreign tax Portugal accepts (treaty cap), foreignTax when absent
export function simulate({ base, joint = false, brackets, gains, dividends = [] }) {
  const opts = { brackets, joint };
  const q = joint ? 2 : 1;
  const added = (extra) => irs(base + extra, opts) - irs(base, opts);
  const total = e(gains.total);
  const short = e(gains.short);
  const long = e(gains.long);
  const divGross = dividends.reduce((a, d) => a + e(d.gross), 0);
  const ptWithheld = dividends.reduce((a, d) => a + e(d.ptTax), 0);
  const foreignPaid = dividends.reduce((a, d) => a + e(d.foreignTax), 0);
  const threshold = topThreshold(brackets);

  // Without englobamento: 28%, except the short-term balance in the top bracket.
  const obligatory = short > 0 && (base + short) / q >= threshold;
  const sepGainsSpecial = obligatory ? Math.max(long, 0) * TAX_RATE : Math.max(total, 0) * TAX_RATE;
  const sepGainsGeneral = obligatory ? added(short) : 0;
  let sepDivTax = 0;
  let sepCredit = 0;
  for (const d of dividends) {
    const tax = e(d.gross) * TAX_RATE;
    sepDivTax += tax;
    sepCredit += Math.min(e(d.creditable ?? d.foreignTax), tax);
  }
  const sepTotal = sepGainsSpecial + sepGainsGeneral + sepDivTax - sepCredit;

  // With englobamento: everything into the coletável; dividends from PT companies at 50%.
  const inclGains = Math.max(total, 0);
  const incl = dividends.map((d) => e(d.gross) * (d.half ? 0.5 : 1));
  const inclDiv = incl.reduce((a, x) => a + x, 0);
  const allTax = added(inclGains + inclDiv);
  const allBase = inclGains + inclDiv;
  // The credit is capped at the part of the IRS that falls on each foreign income (shared pro rata).
  let allCredit = 0;
  dividends.forEach((d, i) => {
    allCredit += Math.min(e(d.creditable ?? d.foreignTax), allBase ? (allTax * incl[i]) / allBase : 0);
  });
  const allTotal = allTax - allCredit;

  const scenario = (t) => ({ ...t, total: c(t.total), due: c(t.total - ptWithheld) });
  const separate = scenario({
    gainsSpecial: c(sepGainsSpecial), gainsGeneral: c(sepGainsGeneral), gains: c(sepGainsSpecial + sepGainsGeneral),
    dividends: c(sepDivTax), credit: c(sepCredit), total: sepTotal,
  });
  const all = scenario({
    gainsIncluded: c(inclGains), dividendsIncluded: c(inclDiv),
    gains: c(allBase ? (allTax * inclGains) / allBase : 0), dividends: c(allBase ? (allTax * inclDiv) / allBase : 0),
    credit: c(allCredit), total: allTotal,
  });
  return {
    threshold, obligatory, joint,
    marginal: marginalRate(base, opts),
    marginalAfter: marginalRate(base + allBase, opts),
    base: c(base), gains: { total: gains.total, short: gains.short, long: gains.long },
    dividendsGross: c(divGross), foreignPaid: c(foreignPaid), ptWithheld: c(ptWithheld),
    separate, all,
    best: all.total < separate.total ? 'all' : 'separate',
    saving: Math.abs(separate.total - all.total),
    carryLoss: total < 0 ? c(-total) : 0,
  };
}
