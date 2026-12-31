# Mais-valias

Gathers a year's investment income for the Portuguese IRS, in six views:

- **Vendas** (capital gains, category G): the balance, the 28% estimate, the part held under 365 days,
  totals per broker split into annex G (brokers in Portugal) and annex J (brokers abroad), and a table
  laid out like the declaration's lines.
- **Dividendos** (category E): gross, tax withheld abroad and in Portugal, the double-taxation credit
  (capped at 28%), what's left to pay, and annex J quadro 8 A totals per source country.
- **Cripto**: crypto sales from Revolut's consolidated crypto statement (the "Transaction statement (only
  sales)" table, pasted from the sheet or as CSV/TSV). Splits each lot by holding time: 365 days or more is
  exempt (art. 10.º CIRS, declared in anexo G1 quadro 7), less pays 28% (anexo J quadro 9.4 A for platforms
  abroad, anexo G quadro 18 in Portugal). Lots join into declaration lines by acquisition day (exact), month,
  or one per asset and sale day (approximate dates; exempt and taxed never mixed). Checks the sum of the
  lots against the statement's Total row. The short-term balance joins the sales' in the simulator.
- **Transações**: the full buy/sell history (Degiro Transactions.csv or Account.csv, or this tool's
  CSV for other brokers). Rebuilds the year's sold lots by FIFO per broker and ISIN, compares them with
  the sales entered (and links hand-typed tickers to ISINs by date and units), can replace them, and
  lists the lots still held with the days left until 365. Transactions can be added, edited and
  deleted by hand; sales whose purchase is missing show as "Falta a compra". Sales are not updated
  from the transactions until "Usar as vendas do FIFO" is pressed.
- **Definições** (gear in the header, every view): "Exportar tudo" saves the whole state as one JSON file;
  "Importar tudo" replaces it from such a file (asks first, can be undone).
- **Simulador IRS**: the IRS these incomes add to the rest of the return, with and without
  englobamento, including crypto held under 365 days and the obligatory englobamento of the short-term balance in the top bracket,
  PT dividends at 50% when englobados, the solidarity surcharge and joint filing. Brackets per year
  are editable (defaults: 2025 and OE2026).
- **Declaração**: a checklist before submitting (what is missing per annex and table, whether
  englobamento pays, the deadline), then title settings (ISIN, kind → code, source country from the ISIN) and broker
  settings (annex, counterparty country), then anexo J quadro 9.2 A, quadro 8 A and quadro 11
  (foreign accounts) and anexo G quadro 9, with ISO numeric country codes and "Copiar linhas" (TSV).
  The dividend credit is capped at the treaty rate where one is known (US 15%, art. 81.º CIRS).

Static page, no build, no server: the sales stay in the browser's `localStorage` (`mais-valias:v1`).
Export the CSV to keep a copy.

| File | Role |
| --- | --- |
| `index.html` | The page, its six views and dialogs (sale, dividend, import) |
| `js/model.js` | Sales: parsing (spreadsheet TSV/CSV, this tool's CSV), gains, holding days, summary, problems. No DOM |
| `js/dividends.js` | Dividends: Degiro account statement and own CSV import, summary, problems. No DOM |
| `js/crypto.js` | Crypto: Revolut statement import, exempt/taxed split, declaration lines, problems. No DOM |
| `js/tax.js` | Brackets, progressive IRS, the two englobamento scenarios. No DOM |
| `js/fifo.js` | Transactions import (Degiro Transactions.csv and Account.csv, own CSV), FIFO, comparison. No DOM |
| `js/annex.js` | Country codes, kinds and codes, title settings, TSV. No DOM |
| `js/state.js` | Saved state (localStorage), view (year, tab in the URL), ECB rates (Frankfurter), toast |
| `js/app.js` | The shell: header tabs, year, one render |
| `js/sales-view.js`, `js/dividends-view.js`, `js/crypto-view.js`, `js/transactions-view.js`, `js/sim-view.js`, `js/declaration-view.js`, `js/importer.js` | One module per view, plus the shared import dialog |
| `css/mais-valias.css` | Fin's look, with an `mv-` prefix |
| `shared/` | Copies of the site's `src/tokens.css` and `src/tools.css` |

**Import.** Paste the spreadsheet rows (with the header) or pick a .tsv/.csv. Columns are found by name:
`SIMBOLO`, `C: Data`, `C: Unidades`, `C: Valor $`, `C: Total €`, `V: …`, `Comissões €`, `MAIS VALIAS`,
`Broker`, or this tool's own export headers. Rows without a symbol (filler, totals) are skipped. A `$`
in the price makes the row USD.

**Dividends import.** Degiro's account statement (CSV, Portuguese or English): "Dividendo"/"Dividend"
rows are the gross, "Imposto sobre dividendo"/"Dividend Tax" the tax withheld, grouped by date and
ISIN; the source country comes from the ISIN; foreign currencies convert at the ECB rate of the date.
Checked against a real Account.csv (2026): "Mudança" column, reversed dividend postings netted.

**Checks.** Sale before purchase, missing values, units that differ between buy and sale, the sheet's
gain not matching sale − cost − fees, and (after "Conferir câmbios") a euro total more than 1% off the
ECB rate on that day.

**Tests.** `node --test test/*.mjs` (Node 22; with mise: `MISE_NODE_VERSION=22.19.0 node --test test/*.mjs`).

Not tax advice: confirm codes, countries and amounts on the Portal das Finanças.
