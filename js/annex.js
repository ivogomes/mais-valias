// Annex lines for the declaration: titles, countries and codes. No DOM.

import { countryOfIsin } from './dividends.js';

// ISO 3166 numeric codes, which the Portal's country lists use.
export const COUNTRY_CODES = {
  PT: '620', US: '840', IE: '372', NL: '528', DE: '276', FR: '250', ES: '724', LU: '442', GB: '826',
  CH: '756', BE: '056', IT: '380', CA: '124', DK: '208', SE: '752', FI: '246', NO: '578', JP: '392',
  AU: '036', AT: '040', KY: '136', BM: '060', JE: '832', GG: '831', IL: '376', HK: '344', SG: '702',
  CN: '156', TW: '158', KR: '410', BR: '076', MX: '484', IN: '356', ZA: '710', PL: '616', CZ: '203',
  GR: '300', MT: '470', CY: '196', EE: '233', LT: '440', LV: '428',
};
export const countryCode = (alpha2) => COUNTRY_CODES[(alpha2 || '').toUpperCase()] || '';

// Kinds of title and the code each usually takes in quadro 9 (anexo G) and 9.2 A (anexo J).
// G01 for shares is settled; for ETF and fund units practice varies (G20 or G01): confirm.
export const KINDS = {
  acao: { label: 'Ação', code: 'G01' },
  etf: { label: 'ETF', code: 'G20' },
  fundo: { label: 'Fundo', code: 'G20' },
  obrigacao: { label: 'Obrigação', code: 'G01' },
  outro: { label: 'Outro', code: '' },
};

// Code for dividends ("lucros") in quadro 8 A of anexo J. Confirm on the Portal.
export const DIVIDEND_CODE = 'E11';

// A guess from the name or ISIN, for titles not set yet: IE/LU ISINs and "ETF"/"UCITS" are ETFs.
export function guessKind(symbol, isin = '') {
  if (/\b(ETF|UCITS)\b/i.test(symbol)) return 'etf';
  if (/\b(fund|fundo|BGF|JPM|BBVA|multi-asset)\b/i.test(symbol)) return 'fundo';
  if (/^(IE|LU)/.test(isin)) return 'etf';
  return 'acao';
}

// The settings of one title: what the user saved, else what can be guessed.
//   titles: { [symbol]: { isin, kind, code, country } }
export function titleInfo(symbol, titles = {}, isin = '') {
  const saved = titles[symbol] || {};
  const theIsin = saved.isin || isin || '';
  const kind = saved.kind || guessKind(symbol, theIsin);
  return {
    isin: theIsin,
    kind,
    code: saved.code || KINDS[kind]?.code || '',
    country: (saved.country || countryOfIsin(theIsin) || '').toUpperCase(),
    guessed: !titles[symbol]?.kind,
  };
}

// The ticker the user calls an ISIN by (from the titles table), for lots built from transactions.
export function nameForIsin(isin, fallback, titles = {}) {
  const hit = Object.entries(titles).find(([, t]) => t.isin && t.isin === isin);
  return hit ? hit[0] : fallback;
}

// Text for the clipboard: tab-separated rows, decimal commas, so it pastes into a spreadsheet.
export const toTsv = (rows) => rows.map((r) => r.map((c) => String(c ?? '').replace(/[\t\n]/g, ' ')).join('\t')).join('\n');
