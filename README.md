# Mais-valias

Gathers a year's investment income for the Portuguese IRS, in three views:

- **Vendas** (capital gains, category G): the balance, the 28% estimate, the part held under 365 days,
  totals per broker split into annex G (brokers in Portugal) and annex J (brokers abroad), and a table
  laid out like the declaration's lines.
- **Dividendos** (category E): gross, tax withheld abroad and in Portugal, the double-taxation credit
  (capped at 28%), what's left to pay, and annex J quadro 8 A totals per source country.
- **Simulador IRS**: the IRS these incomes add to the rest of the return, with and without
  englobamento, including the obligatory englobamento of the short-term balance in the top bracket,
  PT dividends at 50% when englobados, the solidarity surcharge and joint filing. Brackets per year
  are editable (defaults: 2025 and OE2026).

Static page, no build, no server: the sales stay in the browser's `localStorage` (`mais-valias:v1`).
Export the CSV to keep a copy.

| File | Role |
| --- | --- |
| `index.html` | The page, its three views and dialogs (sale, dividend, import) |
| `js/model.js` | Sales: parsing (spreadsheet TSV/CSV, this tool's CSV), gains, holding days, summary, problems. No DOM |
| `js/dividends.js` | Dividends: Degiro account statement and own CSV import, summary, problems. No DOM |
| `js/tax.js` | Brackets, progressive IRS, the two englobamento scenarios. No DOM |
| `js/state.js` | Saved state (localStorage), view (year, tab in the URL), ECB rates (Frankfurter), toast |
| `js/app.js` | The shell: header tabs, year, one render |
| `js/sales-view.js`, `js/dividends-view.js`, `js/sim-view.js`, `js/importer.js` | One module per view, plus the shared import dialog |
| `css/mais-valias.css` | Fin's look, with an `mv-` prefix |
| `shared/` | Copies of the site's `src/tokens.css` and `src/tools.css` |

**Import.** Paste the spreadsheet rows (with the header) or pick a .tsv/.csv. Columns are found by name:
`SIMBOLO`, `C: Data`, `C: Unidades`, `C: Valor $`, `C: Total €`, `V: …`, `Comissões €`, `MAIS VALIAS`,
`Broker`, or this tool's own export headers. Rows without a symbol (filler, totals) are skipped. A `$`
in the price makes the row USD.

**Dividends import.** Degiro's account statement (CSV, Portuguese or English): "Dividendo"/"Dividend"
rows are the gross, "Imposto sobre dividendo"/"Dividend Tax" the tax withheld, grouped by date and
ISIN; the source country comes from the ISIN; foreign currencies convert at the ECB rate of the date.
Written from the documented layout, not yet checked against a real file.

**Checks.** Sale before purchase, missing values, units that differ between buy and sale, the sheet's
gain not matching sale − cost − fees, and (after "Conferir câmbios") a euro total more than 1% off the
ECB rate on that day.

**Tests.** `node --test test/*.mjs` (Node 22; with mise: `MISE_NODE_VERSION=22.19.0 node --test test/*.mjs`).

Not tax advice: confirm codes, countries and amounts on the Portal das Finanças.
