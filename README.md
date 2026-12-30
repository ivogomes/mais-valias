# Mais-valias

Gathers a year's share and fund sales for the Portuguese IRS (capital gains, category G): the balance,
the 28% estimate, the part held under 365 days, totals per broker split into annex G (brokers in
Portugal) and annex J (brokers abroad), and a table laid out like the declaration's lines.

Static page, no build, no server: the sales stay in the browser's `localStorage` (`mais-valias:v1`).
Export the CSV to keep a copy.

| File | Role |
| --- | --- |
| `index.html` | The page and its two dialogs (sale, import) |
| `js/model.js` | Parsing (spreadsheet TSV/CSV, this tool's CSV), gains, holding days, summary, problems. No DOM |
| `js/app.js` | Rendering, storage, ECB rates (Frankfurter), import/export |
| `css/mais-valias.css` | Fin's look, with an `mv-` prefix |
| `shared/` | Copies of the site's `src/tokens.css` and `src/tools.css` |

**Import.** Paste the spreadsheet rows (with the header) or pick a .tsv/.csv. Columns are found by name:
`SIMBOLO`, `C: Data`, `C: Unidades`, `C: Valor $`, `C: Total €`, `V: …`, `Comissões €`, `MAIS VALIAS`,
`Broker`, or this tool's own export headers. Rows without a symbol (filler, totals) are skipped. A `$`
in the price makes the row USD.

**Checks.** Sale before purchase, missing values, units that differ between buy and sale, the sheet's
gain not matching sale − cost − fees, and (after "Conferir câmbios") a euro total more than 1% off the
ECB rate on that day.

**Tests.** `node --test test/*.mjs` (Node 22; with mise: `MISE_NODE_VERSION=22.19.0 node --test test/*.mjs`).

Not tax advice: confirm codes, countries and amounts on the Portal das Finanças.
