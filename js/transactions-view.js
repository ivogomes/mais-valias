// Transações: the buy and sell history, the year's sales rebuilt by FIFO and compared with the ones
// entered, and the positions still held.
import { yearOf, fmtEur, fmtSigned, fmtNum, fmtDate } from './model.js';
import { importTransactions, exportTransactionsCsv, fifo, compareSales, txInEuros, daysTo365 } from './fifo.js';
import { titleInfo, nameForIsin } from './annex.js';
import { $, esc, tone, state, save, view, loadRates, toast, download } from './state.js';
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

  const unconverted = state.transactions.filter((t) => t.value == null);
  $('#tx-convert').hidden = !unconverted.length;
  const result = run();
  const ofYear = result.sales.filter((s) => yearOf(s) === year);
  $('#tx-year').textContent = year;
  $('#tx-meta').textContent = `${state.transactions.length} transações de ${state.transactions[0].date.slice(0, 4)} a ${state.transactions.at(-1).date.slice(0, 4)}. Em ${year}, o FIFO dá ${ofYear.length} ${ofYear.length === 1 ? 'lote vendido' : 'lotes vendidos'}.`;

  const issues = [
    ...(unconverted.length ? [{ level: 'error', text: `${unconverted.length} transações em moeda estrangeira sem valor em euros. Use "Converter com o câmbio do BCE".` }] : []),
    ...result.problems.filter((p) => yearOf({ sellDate: p.tx.date }) === year).map((p) => ({ level: 'error', text: p.text })),
  ];
  $('#tx-problems').hidden = !issues.length;
  $('#tx-problem-list').innerHTML = issues.map((p) => `<li class="mv-problem is-${p.level}"><span class="mv-problem-tag">Erro</span><span>${esc(p.text)}</span></li>`).join('');

  renderCompare(result, year);
  renderOpen(result.open);
  renderList();
}

let lastLinks = [];
let lastFifoSales = [];

function renderCompare(result, year) {
  const rows = compareSales(state.sales, result.sales, year, { isinOf });
  lastFifoSales = result.sales.filter((s) => yearOf(s) === year);
  lastLinks = rows.filter((r) => r.link);
  const brokersInTx = [...new Set(state.transactions.map((t) => (t.broker || '').toLowerCase()))];
  const relevant = rows.filter((r) => r.fifo || brokersInTx.includes((r.broker || '').toLowerCase()));
  const label = { same: 'Igual', diff: 'Diferente', 'only-current': 'Só nas vendas', 'only-fifo': 'Só no FIFO' };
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
      <tr><th scope="col" rowspan="2">Venda</th><th scope="col" rowspan="2">Resultado</th><th scope="colgroup" colspan="2">Custo</th><th scope="colgroup" colspan="2">Mais-valia</th></tr>
      <tr><th scope="col" class="num">Vendas</th><th scope="col" class="num">FIFO</th><th scope="col" class="num">Vendas</th><th scope="col" class="num">FIFO</th></tr>
    </thead>
    <tbody>${relevant.map((r) => `<tr class="${r.status === 'same' ? '' : 'is-flagged'}">
      <th scope="row"><span class="mv-symbol">${esc(r.current?.symbol || r.symbol)}${r.link ? ` <span class="mv-sub mv-inline">= ${esc(r.link.isin)}</span>` : ''}</span><span class="mv-sub">${esc(r.broker)} · ${fmtDate(r.sellDate)} · ${fmtNum((r.current || r.fifo).units)} un.${r.current && r.fifo && r.current.lots !== r.fifo.lots ? ` · ${r.current.lots} vs ${r.fifo.lots} lotes` : ''}</span></th>
      <td><span class="mv-status is-${r.status}">${label[r.status]}</span></td>
      <td class="num">${cell(r.current, 'cost')}</td><td class="num">${cell(r.fifo, 'cost')}</td>
      <td class="num ${tone(r.current?.gain)}">${r.current ? fmtSigned(r.current.gain) : '—'}</td><td class="num ${tone(r.fifo?.gain)}">${r.fifo ? fmtSigned(r.fifo.gain) : '—'}</td>
    </tr>`).join('') || '<tr><td colspan="6" class="mv-none">Nada para comparar.</td></tr>'}</tbody>`;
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
    <thead><tr><th scope="col">Data</th><th scope="col">Título</th><th scope="col">Operação</th><th scope="col" class="num">Unidades</th><th scope="col" class="num">Preço</th><th scope="col" class="num">Valor</th><th scope="col" class="num">Despesas</th></tr></thead>
    <tbody>${list.map((t) => `<tr>
      <td>${fmtDate(t.date)}</td>
      <th scope="row"><span class="mv-symbol">${esc(nameForIsin(t.isin, t.symbol, state.titles))}</span><span class="mv-sub">${esc(t.isin)} · ${esc(t.broker)}</span></th>
      <td>${t.qty > 0 ? 'Compra' : 'Venda'}</td>
      <td class="num">${fmtNum(Math.abs(t.qty))}</td>
      <td class="num">${t.price == null ? '—' : `${fmtNum(t.price)} ${esc(t.currency)}`}</td>
      <td class="num">${t.value == null ? `<span class="mv-missing">${fmtNum(t.valueOrig)} ${esc(t.currency)}</span>` : fmtEur(t.value)}</td>
      <td class="num">${t.fees ? fmtEur(t.fees) : '—'}</td></tr>`).join('')}</tbody>`;
}

// ── Actions ───────────────────────────────────────────────

async function convertAll() {
  const todo = state.transactions.filter((t) => t.value == null && t.valueOrig != null);
  if (!todo.length) return 0;
  await loadRates(todo.map((t) => ({ currency: t.currency, date: t.date })));
  let n = 0;
  state.transactions = state.transactions.map((t) => {
    const rate = t.value == null ? state.rates[`${t.currency}:${t.date}`] : null;
    if (!rate) return t;
    n++;
    return txInEuros(t, rate);
  });
  save();
  return n;
}

$('#tx-convert').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  try {
    const n = await convertAll();
    rerender();
    toast(`${n} transações convertidas com o câmbio do BCE.`);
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
      const foreign = transactions.filter((t) => t.value == null).length;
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
        await convertAll();
        rerender();
        toast(`${items.length} transações importadas.`, undo);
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
