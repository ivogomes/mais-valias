// Transações: the buy and sell history, the year's sales rebuilt by FIFO and compared with the ones
// entered, and the positions still held.
import { yearOf, fmtEur, fmtSigned, fmtNum, fmtDate, parseNumber, toCents } from './model.js';
import { importTransactions, exportTransactionsCsv, fifo, compareSales, txInEuros, daysTo365, newTx, sortTx, withEuroValue } from './fifo.js';
import { titleInfo, nameForIsin } from './annex.js';
import { $, esc, tone, state, save, view, rateOn, loadRates, describeFailed, toast, download, amountField, numberField } from './state.js';
import { rowActions } from './sales-view.js';
import { openImport } from './importer.js';

let rerender = () => {};
export function initTransactions(renderAll) { rerender = renderAll; }

const today = () => new Date().toISOString().slice(0, 10);
const isinOf = (s) => s.isin || titleInfo(s.symbol, state.titles).isin;
const run = () => fifo(state.transactions, { nameOf: (isin, name) => nameForIsin(isin, name, state.titles) });

export function renderTransactions() {
  const { year } = view;
  const has = state.transactions.length > 0;
  $('#tx-empty').hidden = has;
  $('#tx-content').hidden = !has;
  $('#tx-export').disabled = !has;
  $('#tx-clear').disabled = !has;
  if (!has) return;

  // Euro trades saved without a value (imported before "Valor EUR" was recognised): fill them in.
  if (state.transactions.some((t) => t.value == null && withEuroValue(t) !== t)) {
    state.transactions = state.transactions.map(withEuroValue);
    save();
  }
  const unconverted = state.transactions.filter((t) => t.value == null && t.currency !== 'EUR');
  const noValue = state.transactions.filter((t) => t.value == null && t.currency === 'EUR');
  $('#tx-convert').hidden = !unconverted.length;
  const result = run();
  const ofYear = result.sales.filter((s) => yearOf(s) === year);
  $('#tx-year').textContent = year;
  $('#tx-meta').textContent = `${state.transactions.length} transações de ${state.transactions[0].date.slice(0, 4)} a ${state.transactions.at(-1).date.slice(0, 4)}. Em ${year}, o FIFO dá ${ofYear.length} ${ofYear.length === 1 ? 'lote vendido' : 'lotes vendidos'}.`;

  const issues = [
    ...(unconverted.length ? [{ level: 'error', text: `${unconverted.length} ${unconverted.length === 1 ? 'transação' : 'transações'} em moeda estrangeira sem valor em euros. Use "Converter com o câmbio do BCE", ou edite-as e escreva o valor em euros.` }] : []),
    ...(noValue.length ? [{ level: 'error', text: `${noValue.length} ${noValue.length === 1 ? 'transação em euros não tem' : 'transações em euros não têm'} valor. Edite-as e escreva o valor, ou volte a importar o ficheiro.` }] : []),
    ...result.problems.filter((p) => yearOf({ sellDate: p.tx.date }) === year).map((p) => ({ level: 'error', text: p.text })),
  ];
  $('#tx-problems').hidden = !issues.length;
  $('#tx-problem-list').innerHTML = issues.map((p) => `<li class="mv-problem is-${p.level}"><span class="mv-problem-tag">Erro</span><span>${esc(p.text)}</span></li>`).join('');

  renderCompare(result, year);
  renderOpen(result.open);
  renderList();
}

let lastLinks = [];
let lastRows = [];
let lastFifoSales = [];

function renderCompare(result, year) {
  const rows = compareSales(state.sales, result.sales, year, { isinOf });
  lastFifoSales = result.sales.filter((s) => yearOf(s) === year);
  lastLinks = rows.filter((r) => r.link);
  lastRows = rows;
  const brokersInTx = [...new Set(state.transactions.map((t) => (t.broker || '').toLowerCase()))];
  const relevant = rows.filter((r) => r.fifo || brokersInTx.includes((r.broker || '').toLowerCase()));
  const label = { same: 'Igual', diff: 'Diferente', 'no-buy': 'Falta a compra', 'only-current': 'Só nas vendas', 'only-fifo': 'Só no FIFO' };
  const counts = relevant.reduce((a, r) => ({ ...a, [r.status]: (a[r.status] || 0) + 1 }), {});
  $('#tx-compare-summary').textContent = relevant.length
    ? Object.entries(label).filter(([k]) => counts[k]).map(([k, l]) => `${l}: ${counts[k]}`).join(' · ')
    : `Não há vendas em ${year} nas corretoras destas transações.`;
  $('#tx-link').hidden = !lastLinks.length;
  $('#tx-link').textContent = `Guardar ${lastLinks.length} ${lastLinks.length === 1 ? 'correspondência' : 'correspondências'} título → ISIN`;
  $('#tx-use').disabled = !lastFifoSales.length || result.problems.some((p) => yearOf({ sellDate: p.tx.date }) === year) || state.transactions.some((t) => t.value == null);
  const cell = (g, key) => (g ? fmtEur(g[key]) : '—');
  $('#tx-compare').innerHTML = `
    <caption class="mv-visually-hidden">Vendas de ${year}: as que estão nas Vendas contra o FIFO</caption>
    <thead>
      <tr><th scope="col" rowspan="2">Venda</th><th scope="col" rowspan="2">Resultado</th><th scope="colgroup" colspan="2">Custo</th><th scope="colgroup" colspan="2">Mais-valia</th><th scope="col" rowspan="2"><span class="mv-visually-hidden">Ações</span></th></tr>
      <tr><th scope="col" class="num">Vendas</th><th scope="col" class="num">FIFO</th><th scope="col" class="num">Vendas</th><th scope="col" class="num">FIFO</th></tr>
    </thead>
    <tbody>${relevant.map((r) => `<tr class="${r.status === 'same' ? '' : 'is-flagged'}">
      <th scope="row"><span class="mv-symbol">${esc(r.current?.symbol || r.symbol)}${r.link ? ` <span class="mv-sub mv-inline">= ${esc(r.link.isin)}</span>` : ''}</span><span class="mv-sub">${esc(r.broker)} · ${fmtDate(r.sellDate)} · ${fmtNum((r.current || r.fifo).units)} un.${r.current && r.fifo && r.current.lots !== r.fifo.lots ? ` · ${r.current.lots} vs ${r.fifo.lots} lotes` : ''}</span></th>
      <td><span class="mv-status is-${r.status}">${label[r.status]}</span></td>
      <td class="num">${cell(r.current, 'cost')}</td><td class="num">${r.status === 'no-buy' ? '<span class="mv-missing">?</span>' : cell(r.fifo, 'cost')}</td>
      <td class="num ${tone(r.current?.gain)}">${r.current ? fmtSigned(r.current.gain) : '—'}</td><td class="num ${r.status === 'no-buy' ? '' : tone(r.fifo?.gain)}">${r.status === 'no-buy' ? '<span class="mv-missing">?</span>' : r.fifo ? fmtSigned(r.fifo.gain) : '—'}</td>
      <td class="mv-row-actions">${r.status === 'no-buy' ? `<button type="button" class="mv-link" data-add-buy="${esc(r.key)}">Adicionar compra</button>` : ''}</td>
    </tr>`).join('') || '<tr><td colspan="7" class="mv-none">Nada para comparar.</td></tr>'}</tbody>`;
}

function renderOpen(open) {
  const now = today();
  const rows = [...open].sort((a, b) => a.buyDate.localeCompare(b.buyDate));
  $('#tx-open-count').textContent = rows.length;
  $('#tx-open').innerHTML = `
    <caption class="mv-visually-hidden">Lotes ainda em carteira</caption>
    <thead><tr><th scope="col">Título</th><th scope="col">Compra</th><th scope="col" class="num">Unidades</th><th scope="col" class="num">Custo</th><th scope="col" class="num">Faltam para 365 dias</th></tr></thead>
    <tbody>${rows.map((l) => {
      const left = daysTo365(l.buyDate, now);
      return `<tr><th scope="row"><span class="mv-symbol">${esc(l.symbol)}</span><span class="mv-sub">${esc(l.broker)}</span></th><td>${fmtDate(l.buyDate)}</td><td class="num">${fmtNum(l.qty)}</td><td class="num">${fmtEur(l.cost)}</td>
        <td class="num">${left ? `${left} dias<span class="mv-pill">&lt; 1 ano</span>` : 'Mais de 1 ano'}</td></tr>`;
    }).join('') || '<tr><td colspan="5" class="mv-none">Tudo vendido: não há lotes em carteira.</td></tr>'}</tbody>`;
}

function renderList() {
  const list = [...state.transactions].reverse();
  $('#tx-count').textContent = list.length;
  $('#tx-table').innerHTML = `
    <caption class="mv-visually-hidden">Transações</caption>
    <thead><tr><th scope="col">Data</th><th scope="col">Título</th><th scope="col">Operação</th><th scope="col" class="num">Unidades</th><th scope="col" class="num">Preço</th><th scope="col" class="num">Valor</th><th scope="col" class="num">Despesas</th><th scope="col"><span class="mv-visually-hidden">Ações</span></th></tr></thead>
    <tbody>${list.map((t) => `<tr>
      <td>${fmtDate(t.date)}</td>
      <th scope="row"><span class="mv-symbol">${esc(nameForIsin(t.isin, t.symbol, state.titles))}</span><span class="mv-sub">${esc(t.isin)} · ${esc(t.broker)}</span></th>
      <td>${t.qty > 0 ? 'Compra' : 'Venda'}</td>
      <td class="num">${fmtNum(Math.abs(t.qty))}</td>
      <td class="num">${t.price == null ? '—' : `${fmtNum(t.price)} ${esc(t.currency)}`}</td>
      <td class="num">${t.value == null ? `<span class="mv-missing">${fmtNum(t.valueOrig)} ${esc(t.currency)}</span>` : fmtEur(t.value)}</td>
      <td class="num">${t.fees ? fmtEur(t.fees) : '—'}</td>
      <td class="mv-row-actions">${rowActions('tx', t.id, `${t.qty > 0 ? 'compra' : 'venda'} de ${nameForIsin(t.isin, t.symbol, state.titles)} em ${fmtDate(t.date)}`)}</td></tr>`).join('')}</tbody>`;
}

// ── Actions ───────────────────────────────────────────────

// → { n: converted, failed: [{ currency, reason }] }. Throws only when no rate could be fetched at all.
async function convertAll() {
  const todo = state.transactions.filter((t) => t.value == null && t.valueOrig != null);
  if (!todo.length) return { n: 0, failed: [] };
  const { failed } = await loadRates(todo.map((t) => ({ currency: t.currency, date: t.date })));
  let n = 0;
  state.transactions = state.transactions.map((t) => {
    const rate = t.value == null ? state.rates[`${t.currency}:${t.date}`] : null;
    if (!rate) return t;
    n++;
    return txInEuros(t, rate);
  });
  save();
  return { n, failed };
}

const convertedText = ({ n, failed }) => [
  n ? `${n} ${n === 1 ? 'transação convertida' : 'transações convertidas'} com o câmbio do BCE.` : '',
  failed.length ? `Sem câmbio para ${describeFailed(failed)}. Edite essas transações e escreva o valor em euros.` : '',
].filter(Boolean).join(' ') || 'Nada para converter.';

$('#tx-convert').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const out = await convertAll();
    rerender();
    toast(convertedText(out));
  } catch (err) {
    toast(err.message);
  } finally {
    btn.disabled = false;
  }
});

$('#tx-link').addEventListener('click', () => {
  for (const { symbol, isin } of lastLinks) {
    const current = titleInfo(symbol, state.titles);
    state.titles[symbol] = { ...(state.titles[symbol] || { kind: current.kind, code: '', country: '' }), isin };
  }
  const n = lastLinks.length;
  save(); rerender();
  toast(`${n} ${n === 1 ? 'título associado' : 'títulos associados'} ao ISIN.`);
});

// Replace the year's sales at the brokers these transactions cover by the FIFO lots; other brokers'
// sales stay as they are.
$('#tx-use').addEventListener('click', () => {
  const { year } = view;
  const brokersInTx = new Set(state.transactions.map((t) => (t.broker || '').toLowerCase()));
  const before = structuredClone(state.sales);
  const kept = state.sales.filter((s) => yearOf(s) !== year || !brokersInTx.has((s.broker || '').toLowerCase()));
  const removed = state.sales.length - kept.length;
  state.sales = [...kept, ...lastFifoSales.map((s) => structuredClone(s))];
  save(); rerender();
  toast(`${removed} vendas de ${year} trocadas por ${lastFifoSales.length} lotes do FIFO.`, () => { state.sales = before; save(); rerender(); });
});

function importDialog() {
  openImport({
    title: 'Importar transações',
    hint: 'O ficheiro "Transações" da Degiro (Atividade → Transações → Exportar CSV) ou o extrato de conta (Account.csv), desde a abertura da conta: o FIFO precisa de todas as compras das ações vendidas. Para outras corretoras, use o CSV de transações desta ferramenta (exporte um vazio para ter as colunas).',
    parse: (text) => {
      const { transactions, source } = importTransactions(text);
      const buys = transactions.filter((t) => t.qty > 0).length;
      const foreign = transactions.filter((t) => t.value == null && t.currency !== 'EUR').length;
      const span = transactions.length ? `${transactions[0].date.slice(0, 4)}–${transactions.at(-1).date.slice(0, 4)}` : '';
      return {
        items: transactions,
        summary: `${transactions.length} transações (${buys} compras, ${transactions.length - buys} vendas, ${span})${source === 'degiro-account' ? ' no extrato de conta da Degiro' : source === 'degiro' ? ' da Degiro' : ''}${foreign ? `; ${foreign} em moeda estrangeira, convertidas ao câmbio do BCE` : ''}.${buys === 0 ? ' Não há compras: o FIFO vai precisar do histórico desde a abertura da conta.' : ''}`,
      };
    },
    apply: async (items, mode) => {
      const before = structuredClone(state.transactions);
      state.transactions = mode === 'append' ? [...state.transactions, ...items] : items;
      save(); rerender();
      const undo = () => { state.transactions = before; save(); rerender(); };
      try {
        const out = await convertAll();
        rerender();
        toast(`${items.length} transações importadas.${out.failed.length ? ` ${convertedText(out)}` : ''}`, undo);
      } catch (err) {
        toast(`${items.length} transações importadas, mas sem câmbios: ${err.message}`, undo);
      }
    },
  });
}

$('#tx-import').addEventListener('click', importDialog);
$('#tx-export').addEventListener('click', () => download(exportTransactionsCsv(state.transactions), `mais-valias-transacoes-${today()}.csv`));
$('#tx-template').addEventListener('click', () => download(exportTransactionsCsv([]), 'mais-valias-transacoes-modelo.csv'));
$('#tx-clear').addEventListener('click', () => {
  const before = state.transactions;
  state.transactions = [];
  save(); rerender();
  toast('Transações apagadas.', () => { state.transactions = before; save(); rerender(); });
});
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-action="tx-import"]')) importDialog();
});

// ── Edit one transaction ──────────────────────────────────

const dialog = $('#tx-dialog');
const form = $('#tx-form');
let editing = null;

// `prefill`: fields for a new transaction (a missing purchase).
export function openTx(id, prefill) {
  editing = id ? state.transactions.find((t) => t.id === id) : null;
  const t = editing || newTx({ broker: state.transactions.at(-1)?.broker || '', qty: 1, ...prefill });
  $('#tx-title').textContent = editing ? 'Editar transação' : 'Adicionar transação';
  const f = form.elements;
  f.date.value = t.date; f.kind.value = t.qty < 0 ? 'sell' : 'buy'; f.symbol.value = t.symbol; f.isin.value = t.isin;
  f.broker.value = t.broker; f.qty.value = numberField(Math.abs(t.qty) || null); f.price.value = numberField(t.price);
  f.currency.value = t.currency || 'EUR'; f.valueOrig.value = numberField(t.valueOrig);
  f.value.value = amountField(t.value); f.fees.value = t.fees ? amountField(t.fees) : '';
  $('#tx-error').textContent = '';
  updateForm();
  dialog.showModal();
  f.date.focus();
}

function readForm() {
  const f = form.elements;
  const units = parseNumber(f.qty.value);
  return {
    date: f.date.value, symbol: f.symbol.value.trim(), isin: f.isin.value.trim().toUpperCase(), broker: f.broker.value.trim(),
    qty: units == null ? null : Math.abs(units) * (f.kind.value === 'sell' ? -1 : 1),
    price: parseNumber(f.price.value), currency: (f.currency.value.trim() || 'EUR').toUpperCase(),
    valueOrig: parseNumber(f.valueOrig.value), value: toCents(f.value.value), fees: toCents(f.fees.value) ?? 0,
  };
}

function updateForm() {
  const t = readForm();
  $('#tx-orig').hidden = t.currency === 'EUR';
  form.querySelectorAll('.mv-cur').forEach((el) => { el.textContent = `(${t.currency})`; });
}
form.addEventListener('input', updateForm);

// The value in the original currency: as typed, or units × price.
const origOf = (t) => t.valueOrig ?? (t.qty != null && t.price != null ? Math.round(Math.abs(t.qty) * t.price * 100) / 100 : null);

$('#tx-fx-fill').addEventListener('click', async () => {
  const t = readForm();
  $('#tx-error').textContent = '';
  try {
    const orig = origOf(t);
    if (!t.date || orig == null) throw new Error(`Para converter, preencha a data e o valor (ou as unidades e o preço) em ${t.currency}.`);
    const rate = await rateOn(t.currency, t.date);
    form.elements.valueOrig.value = numberField(orig);
    form.elements.value.value = amountField(Math.round(orig * rate * 100));
    save();
  } catch (err) {
    $('#tx-error').textContent = err.message;
  }
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const t = readForm();
  const missing = [!t.date && 'a data', !(t.symbol || t.isin) && 'o título ou o ISIN', !t.qty && 'as unidades'].filter(Boolean);
  if (missing.length) { $('#tx-error').textContent = `Falta ${missing.join(', ')}.`; return; }
  const fields = { ...t, valueOrig: t.currency === 'EUR' ? null : origOf(t) };
  if (fields.value == null && t.currency === 'EUR' && t.price != null) fields.value = Math.round(Math.abs(t.qty) * t.price * 100);
  if (fields.value == null && t.currency === 'EUR') { $('#tx-error').textContent = 'Preencha o valor em euros (ou o preço).'; return; }
  const wasEditing = Boolean(editing);
  if (editing) Object.assign(editing, fields);
  else state.transactions.push(newTx(fields));
  sortTx(state.transactions);
  save();
  dialog.close();
  rerender();
  toast(wasEditing ? 'Transação guardada.' : 'Transação adicionada.');
});

$('#tx-add').addEventListener('click', () => openTx());

// A purchase the FIFO is missing: the sale's title, ISIN, broker, currency and the units still uncovered.
function addMissingBuy(key) {
  const r = lastRows.find((x) => x.key === key);
  if (!r?.fifo) return;
  const lots = lastFifoSales.filter((s) => s.buyTotal == null && s.broker === r.fifo.broker && s.sellDate === r.sellDate && (s.isin || s.symbol) === (r.fifo.isin || r.fifo.symbol));
  const units = lots.reduce((n, s) => n + (s.sellUnits || 0), 0) || r.fifo.units;
  const tx = state.transactions.find((t) => t.qty < 0 && t.date === r.sellDate && t.broker === r.fifo.broker && (t.isin || t.symbol) === (r.fifo.isin || r.fifo.symbol));
  openTx(null, { symbol: tx?.symbol || r.symbol, isin: r.fifo.isin, broker: r.fifo.broker, currency: tx?.currency || 'EUR', qty: units, date: '' });
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.editTx) openTx(b.dataset.editTx);
  else if (b.dataset.addBuy) addMissingBuy(b.dataset.addBuy);
  else if (b.dataset.action === 'tx-add') openTx();
  else if (b.dataset.deleteTx) {
    const i = state.transactions.findIndex((t) => t.id === b.dataset.deleteTx);
    if (i === -1) return;
    const [gone] = state.transactions.splice(i, 1);
    save(); rerender();
    toast('Transação apagada.', () => { state.transactions.splice(i, 0, gone); save(); rerender(); });
  }
});
