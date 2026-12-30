// Dividendos: summary, problems, the table, the annex J lines per country, the dividend dialog.
import { parseNumber, toCents, fmtEur, fmtSigned, fmtNum, fmtDate, TAX_RATE } from './model.js';
import {
  newDividend, importDividends, exportDividendsCsv, dividendSummary, dividendProblems, applyRate,
  countryOfIsin, countryName, yearOfDividend, creditable,
} from './dividends.js';
import { $, esc, state, save, view, rateOn, loadRates, toast, download, amountField, numberField } from './state.js';
import { openImport } from './importer.js';
import { rowActions } from './sales-view.js';

let rerender = () => {};
export function initDividends(renderAll) { rerender = renderAll; }

const stat = (label, value, cls = '', note = '') => `<div class="${cls}"><dt>${label}</dt><dd>${value}</dd>${note ? `<p class="mv-stat-note">${note}</p>` : ''}</div>`;

export function renderDividends() {
  const { year } = view;
  const has = state.dividends.length > 0;
  $('#div-empty').hidden = has;
  $('#div-content').hidden = !has;
  $('#div-export').disabled = !has;
  if (!has) return;

  const s = dividendSummary(state.dividends, year);
  $('#div-year').textContent = year;
  $('#div-meta').textContent = s.count
    ? `${s.count} ${s.count === 1 ? 'pagamento' : 'pagamentos'} em ${year}.`
    : `Não há dividendos com data de ${year}.`;
  $('#div-stats').innerHTML = [
    stat('Dividendos brutos', fmtEur(s.gross), '', 'Antes de qualquer imposto'),
    stat('Retido no estrangeiro', fmtEur(s.foreignTax)),
    stat('Crédito em Portugal', fmtEur(s.credit), '', 'Até à taxa da convenção e aos 28%'),
    stat('Retido em Portugal', fmtEur(s.ptTax), '', 'Retenção na fonte'),
    stat(`IRS a ${Math.round(TAX_RATE * 100)}%`, fmtEur(s.tax), 'mv-stat-strong', '28% do bruto menos o crédito'),
    stat('Falta pagar', fmtEur(s.due), 'mv-stat-hero', 'Sem englobamento'),
  ].join('');

  const lost = $('#div-lost');
  lost.hidden = s.lost <= 0;
  if (s.lost > 0) {
    lost.innerHTML = `<p><strong>${fmtEur(s.lost)} retidos no estrangeiro acima do que Portugal aceita como crédito.</strong>
      ${s.overTreaty > 0 ? `Destes, ${fmtEur(s.overTreaty)} são retenção acima da taxa da convenção (15% nos EUA): Portugal só credita essa taxa. Retenções de 30% nos EUA costumam querer dizer que a corretora não tem o formulário W-8BEN válido.` : 'Isso acontece quando a retenção passa dos 28%.'}
      O excesso não se recupera no IRS: só no país de origem.</p>`;
  }

  const problems = state.dividends.flatMap((d) => dividendProblems(d).map((p) => ({ ...p, d })));
  $('#div-problems').hidden = problems.length === 0;
  $('#div-problem-list').innerHTML = problems.map(({ level, text, d }) => `
    <li class="mv-problem is-${level}">
      <span class="mv-problem-tag">${level === 'error' ? 'Erro' : 'Atenção'}</span>
      <span><strong>${esc(d.symbol || d.isin || 'Dividendo')}</strong> · ${fmtDate(d.date)}: ${esc(text)}</span>
      <button type="button" class="mv-link" data-edit-div="${esc(d.id)}">Corrigir</button>
    </li>`).join('');
  $('#div-convert').hidden = !state.dividends.some((d) => d.gross == null && d.grossOrig != null);

  renderTable();
  renderCountries(s);
}

function renderTable() {
  const { year } = view;
  const list = state.dividends
    .filter((d) => yearOfDividend(d) === year || !d.date)
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.symbol.localeCompare(b.symbol));
  $('#div-count').textContent = list.length;
  const orig = (amount, cur) => (amount == null || cur === 'EUR' ? '' : `<span class="mv-sub">${fmtNum(amount)} ${esc(cur)}</span>`);
  const rows = list.map((d) => {
    const flagged = dividendProblems(d).length > 0;
    const what = `dividendo de ${esc(d.symbol || d.isin)} a ${fmtDate(d.date)}`;
    return `<tr class="${flagged ? 'is-flagged' : ''}">
      <td>${fmtDate(d.date)}</td>
      <th scope="row"><span class="mv-symbol">${esc(d.symbol || '—')}</span><span class="mv-sub">${esc(d.isin)}${d.broker ? ` · ${esc(d.broker)}` : ''}</span></th>
      <td>${esc(countryName(d.country))}${d.half ? '<span class="mv-pill mv-pill--info" title="Englobado a 50%">50%</span>' : ''}</td>
      <td class="num">${fmtEur(d.gross)}${orig(d.grossOrig, d.currency)}</td>
      <td class="num">${d.foreignTax ? fmtEur(d.foreignTax) : '—'}${d.foreignTax ? orig(d.taxOrig, d.currency) : ''}</td>
      <td class="num">${d.ptTax ? fmtEur(d.ptTax) : '—'}</td>
      <td class="num">${d.gross == null ? '—' : fmtEur(d.gross - (d.foreignTax || 0) - (d.ptTax || 0))}</td>
      <td class="mv-row-actions">${rowActions('div', d.id, what)}</td>
    </tr>`;
  }).join('');
  $('#div-table').innerHTML = `
    <caption class="mv-visually-hidden">Dividendos de ${year}</caption>
    <thead><tr><th scope="col">Data</th><th scope="col">Título</th><th scope="col">País da fonte</th><th scope="col" class="num">Bruto</th><th scope="col" class="num">Retido no estrangeiro</th><th scope="col" class="num">Retido em Portugal</th><th scope="col" class="num">Líquido</th><th scope="col"><span class="mv-visually-hidden">Ações</span></th></tr></thead>
    <tbody>${rows || `<tr><td colspan="8" class="mv-none">Nenhum dividendo em ${year}.</td></tr>`}</tbody>`;
}

function renderCountries(s) {
  const plain = (cents) => (cents / 100).toFixed(2).replace('.', ',');
  const foreign = s.byCountry.filter((g) => g.country !== 'PT');
  const pt = s.byCountry.find((g) => g.country === 'PT');
  $('#div-declaration').innerHTML = `
    ${foreign.length ? `<h3 class="mv-sublabel">Anexo J · quadro 8 A (rendimentos de fonte estrangeira)</h3>
    <div class="mv-table-wrap"><table class="mv-table">
      <caption class="mv-visually-hidden">Dividendos de fonte estrangeira por país</caption>
      <thead><tr><th scope="col">País da fonte</th><th scope="col" class="num">Pagamentos</th><th scope="col" class="num">Rendimento bruto</th><th scope="col" class="num">Imposto pago no estrangeiro</th><th scope="col" class="num">Crédito estimado</th></tr></thead>
      <tbody>${foreign.map((g) => `<tr><th scope="row">${esc(countryName(g.country))}${g.country ? ` <span class="mv-sub">${esc(g.country)}</span>` : ''}</th><td class="num">${g.count}</td><td class="num">${plain(g.gross)}</td><td class="num">${plain(g.foreignTax)}</td><td class="num">${plain(g.credit)}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="mv-hint">Uma linha por pagamento no Portal, ou agrupado por país, conforme o que o formulário pedir. Com corretora em Portugal, os dividendos estrangeiros podem já ter retenção portuguesa: confirme no extrato.</p>` : ''}
    ${pt ? `<h3 class="mv-sublabel">Portugal</h3>
    <p class="mv-hint">${pt.count} ${pt.count === 1 ? 'pagamento' : 'pagamentos'}, ${fmtEur(pt.gross)} brutos e ${fmtEur(pt.ptTax)} retidos. Com a retenção de 28% na fonte, não precisa de os declarar, a não ser que opte pelo englobamento (anexo E), e aí contam a 50%.</p>` : ''}
    ${!s.count ? `<p class="mv-none">Nenhum dividendo em ${view.year}.</p>` : ''}`;
}

// ── Dividend dialog ───────────────────────────────────────

const dialog = $('#div-dialog');
const form = $('#div-form');
let editing = null;

export function openDividend(id) {
  editing = id ? state.dividends.find((d) => d.id === id) : null;
  const d = editing || newDividend({ broker: state.dividends.at(-1)?.broker || '' });
  $('#div-title').textContent = editing ? 'Editar dividendo' : 'Adicionar dividendo';
  const f = form.elements;
  f.date.value = d.date; f.symbol.value = d.symbol; f.isin.value = d.isin; f.country.value = d.country; f.broker.value = d.broker;
  f.currency.value = d.currency; f.grossOrig.value = numberField(d.grossOrig); f.taxOrig.value = numberField(d.taxOrig);
  f.gross.value = amountField(d.gross); f.foreignTax.value = d.foreignTax ? amountField(d.foreignTax) : ''; f.ptTax.value = d.ptTax ? amountField(d.ptTax) : '';
  f.half.checked = Boolean(d.half); f.notes.value = d.notes;
  $('#div-error').textContent = '';
  updateForm();
  dialog.showModal();
  f.date.focus();
}

function readForm() {
  const f = form.elements;
  const isin = f.isin.value.trim().toUpperCase();
  return {
    date: f.date.value, symbol: f.symbol.value.trim(), isin,
    country: (f.country.value.trim() || countryOfIsin(isin)).toUpperCase(), broker: f.broker.value.trim(),
    currency: (f.currency.value.trim() || 'EUR').toUpperCase(),
    grossOrig: parseNumber(f.grossOrig.value), taxOrig: parseNumber(f.taxOrig.value),
    gross: toCents(f.gross.value), foreignTax: toCents(f.foreignTax.value) ?? 0, ptTax: toCents(f.ptTax.value) ?? 0,
    half: f.half.checked, notes: f.notes.value.trim(),
  };
}

function updateForm() {
  const d = readForm();
  const foreign = d.currency !== 'EUR';
  $('#div-orig').hidden = !foreign;
  form.querySelectorAll('.mv-cur').forEach((el) => { el.textContent = `(${d.currency})`; });
  const f = form.elements;
  if (!f.country.value && d.country) f.country.placeholder = d.country;
  const parts = [];
  if (d.gross != null) {
    const tax28 = Math.round(d.gross * TAX_RATE);
    const credit = Math.min(creditable(d), tax28);
    parts.push(`28%: ${fmtEur(tax28)}`, `crédito: ${fmtEur(credit)}`, `falta pagar: ${fmtSigned(tax28 - credit - d.ptTax)}`);
    if (d.gross && d.foreignTax) parts.push(`retenção no estrangeiro: ${fmtNum((d.foreignTax / d.gross) * 100, 1)}%`);
  }
  $('#div-preview').textContent = parts.join(' · ');
}

form.addEventListener('input', updateForm);

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const fields = readForm();
  if (!fields.date || fields.gross == null) {
    $('#div-error').textContent = 'Preencha a data e o valor bruto em euros (ou converta com o câmbio do BCE).';
    return;
  }
  const wasEditing = Boolean(editing);
  if (editing) Object.assign(editing, fields);
  else state.dividends.push(newDividend(fields));
  save();
  view.year = yearOfDividend(editing || state.dividends.at(-1)) || view.year;
  dialog.close();
  rerender();
  toast(wasEditing ? 'Dividendo guardado.' : 'Dividendo adicionado.');
});

$('#div-fx-fill').addEventListener('click', async () => {
  const d = readForm();
  const f = form.elements;
  $('#div-error').textContent = '';
  try {
    if (!d.date || d.grossOrig == null) throw new Error(`Para converter, preencha a data e o bruto em ${d.currency}.`);
    const out = applyRate(d, await rateOn(d.currency, d.date));
    f.gross.value = amountField(out.gross);
    f.foreignTax.value = out.foreignTax ? amountField(out.foreignTax) : '';
    save();
    updateForm();
  } catch (err) {
    $('#div-error').textContent = err.message;
  }
});

// ── Actions ───────────────────────────────────────────────

async function convertAll() {
  const todo = state.dividends.filter((d) => d.gross == null && d.grossOrig != null && d.date);
  if (!todo.length) return 0;
  await loadRates(todo.map((d) => ({ currency: d.currency, date: d.date })));
  let n = 0;
  for (const d of todo) {
    const rate = state.rates[`${d.currency}:${d.date}`];
    if (rate) { Object.assign(d, applyRate(d, rate)); n++; }
  }
  save();
  return n;
}

$('#div-convert').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const n = await convertAll();
    rerender();
    toast(`${n} ${n === 1 ? 'dividendo convertido' : 'dividendos convertidos'} com o câmbio do BCE.`);
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});

function importDialog() {
  openImport({
    title: 'Importar dividendos',
    hint: 'Escolha o extrato de conta da Degiro em CSV (Atividade → Extrato de conta → Exportar, ficheiro Account.csv), ou o CSV de dividendos desta ferramenta. Os valores em dólares são convertidos ao câmbio do BCE do dia de cada pagamento.',
    parse: (text) => {
      const { dividends, source } = importDividends(text);
      const gross = dividends.reduce((a, d) => a + (d.gross ?? 0), 0);
      const toConvert = dividends.filter((d) => d.gross == null).length;
      return {
        items: dividends,
        summary: `${dividends.length} pagamentos de dividendos${source === 'degiro' ? ' no extrato da Degiro' : ''}${toConvert ? `, ${toConvert} em moeda estrangeira a converter` : ''}${gross ? `, ${fmtEur(gross)} brutos em euros` : ''}.`,
      };
    },
    apply: async (items, mode) => {
      const before = structuredClone(state.dividends);
      state.dividends = mode === 'append' ? [...state.dividends, ...items] : items;
      save();
      view.year = null;
      rerender();
      const undo = () => { state.dividends = before; save(); rerender(); };
      try {
        await convertAll();
        rerender();
        toast(`${items.length} dividendos importados.`, undo);
      } catch (err) {
        toast(`${items.length} dividendos importados, mas sem câmbios: ${err.message}`, undo);
      }
    },
  });
}

$('#div-import').addEventListener('click', importDialog);
$('#div-add').addEventListener('click', () => openDividend());
$('#div-export').addEventListener('click', () => download(exportDividendsCsv(state.dividends), `mais-valias-dividendos-${new Date().toISOString().slice(0, 10)}.csv`));

document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.editDiv) openDividend(t.dataset.editDiv);
  else if (t.dataset.deleteDiv) {
    const i = state.dividends.findIndex((d) => d.id === t.dataset.deleteDiv);
    if (i === -1) return;
    const [gone] = state.dividends.splice(i, 1);
    save(); rerender();
    toast('Dividendo apagado.', () => { state.dividends.splice(i, 0, gone); save(); rerender(); });
  } else if (t.dataset.action === 'div-import') importDialog();
  else if (t.dataset.action === 'div-add') openDividend();
});
