// Vendas: summary, problems, per broker and title, the sales table, the declaration lines, the sale dialog.
import {
  importSales, exportCsv, newSale, summary, problems, yearOf, gainOf, daysHeld, isShortTerm,
  annexOf, parseNumber, toCents, eurFrom, impliedRate, fmtEur, fmtSigned, fmtNum, fmtDate, TAX_RATE,
} from './model.js';
import { $, esc, tone, state, save, view, brokers, rateOn, loadRates, toast, download, amountField, numberField } from './state.js';
import { openImport } from './importer.js';

let rerender = () => {};
export function initSales(renderAll) { rerender = renderAll; }

const annexLabel = { G: 'Anexo G', J: 'Anexo J', '': 'Por escolher' };
const stat = (label, value, cls = '', note = '') => `<div class="${cls}"><dt>${label}</dt><dd>${value}</dd>${note ? `<p class="mv-stat-note">${note}</p>` : ''}</div>`;

export function renderSales() {
  const { year } = view;
  const has = state.sales.length > 0;
  $('#sales-empty').hidden = has;
  $('#sales-content').hidden = !has;
  $('#sales-export').disabled = !has;
  $('#broker-list').innerHTML = [...new Set([...state.sales, ...state.dividends].map((s) => s.broker).filter(Boolean))].map((b) => `<option value="${esc(b)}">`).join('');
  if (!has) return;

  const b = brokers();
  const sum = summary(state.sales, year, b);
  const t = sum.total;
  $('#summary-year').textContent = year;
  $('#summary-meta').textContent = t.count
    ? `${t.count} ${t.count === 1 ? 'venda' : 'vendas'} em ${year}, a declarar no IRS entregue em ${year + 1}.`
    : `Não há vendas com data de ${year}.`;
  $('#stats').innerHTML = [
    stat('Valor de realização', fmtEur(t.sales), '', 'O total das vendas'),
    stat('Valor de aquisição', fmtEur(t.cost), '', 'O que essas unidades custaram'),
    stat('Despesas', fmtEur(t.fees), '', 'Comissões'),
    stat('Mais-valias', fmtSigned(t.gains), 'is-pos'),
    stat('Menos-valias', fmtSigned(t.losses), 'is-neg'),
    stat('Saldo', fmtSigned(t.balance), t.balance >= 0 ? 'is-pos mv-stat-strong' : 'is-neg mv-stat-strong'),
    stat(`IRS a ${Math.round(TAX_RATE * 100)}%`, fmtEur(t.tax), 'mv-stat-hero', 'Estimativa, sem englobamento'),
  ].join('');

  const st = sum.shortTerm;
  const short = $('#short-term');
  short.hidden = st.count === 0;
  if (st.count) {
    short.innerHTML = `<p><strong>${st.count} ${st.count === 1 ? 'venda' : 'vendas'} de títulos detidos menos de 365 dias</strong>, com saldo de <strong>${fmtSigned(st.balance)}</strong>
      (o resto: ${fmtSigned(sum.longTerm.balance)}). Se o seu rendimento coletável, somado a esse saldo, chegar ao último escalão do IRS,
      esse saldo é obrigatoriamente englobado e tributado às taxas gerais em vez de 28%. Veja quanto isso custa no <a href="?ano=${year}&amp;vista=simulador" data-tab="simulador">simulador</a>.</p>`;
  }

  renderProblems();
  renderBrokers(sum, b);
  renderSymbols(sum);
  renderTable(b);
  renderDeclaration(b);
}

function renderProblems() {
  const list = state.sales.flatMap((s) => problems(s, { rates: state.rates }).map((p) => ({ ...p, sale: s })));
  $('#problems').hidden = list.length === 0;
  $('#problem-list').innerHTML = list.map(({ level, text, sale }) => `
    <li class="mv-problem is-${level}">
      <span class="mv-problem-tag">${level === 'error' ? 'Erro' : 'Atenção'}</span>
      <span><strong>${esc(sale.symbol)}</strong> · ${esc(sale.broker || 'sem corretora')} · venda ${fmtDate(sale.sellDate)}: ${esc(text)}</span>
      <button type="button" class="mv-link" data-edit-sale="${esc(sale.id)}">Corrigir</button>
    </li>`).join('');
}

function renderBrokers(sum, b) {
  const rows = sum.byBroker.map((r) => `
    <tr>
      <th scope="row">${esc(r.key || 'Sem corretora')}</th>
      <td>${r.key ? `<label class="mv-visually-hidden" for="annex-${esc(r.key)}">Anexo para ${esc(r.key)}</label>
        <select id="annex-${esc(r.key)}" class="mv-input mv-input-sm" data-annex="${esc(r.key)}">
          ${['', 'G', 'J'].map((a) => `<option value="${a}" ${b[r.key] === a ? 'selected' : ''}>${annexLabel[a]}</option>`).join('')}
        </select>` : '—'}</td>
      <td class="num">${r.count}</td>
      <td class="num ${tone(r.balance)}">${fmtSigned(r.balance)}</td>
      <td class="num">${fmtEur(r.tax)}</td>
    </tr>`).join('');
  const byAnnex = sum.byAnnex.map((r) => `<li><span>${annexLabel[r.key]}</span> <span class="${tone(r.balance)}">${fmtSigned(r.balance)}</span></li>`).join('');
  $('#brokers').innerHTML = `
    <caption class="mv-visually-hidden">Saldo por corretora em ${view.year}</caption>
    <thead><tr><th scope="col">Corretora</th><th scope="col">Declarar no</th><th scope="col" class="num">Vendas</th><th scope="col" class="num">Saldo</th><th scope="col" class="num">28%</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td colspan="5"><ul class="mv-annex-totals">${byAnnex}</ul></td></tr></tfoot>`;
}

function renderSymbols(sum) {
  const rows = [...sum.bySymbol].sort((a, c) => c.balance - a.balance).map((r) => `
    <tr><th scope="row">${esc(r.key)}</th><td class="num">${r.count}</td><td class="num">${fmtEur(r.sales)}</td><td class="num ${tone(r.balance)}">${fmtSigned(r.balance)}</td></tr>`).join('');
  $('#symbols').innerHTML = `
    <caption class="mv-visually-hidden">Saldo por título em ${view.year}</caption>
    <thead><tr><th scope="col">Título</th><th scope="col" class="num">Vendas</th><th scope="col" class="num">Realização</th><th scope="col" class="num">Saldo</th></tr></thead>
    <tbody>${rows}</tbody>`;
}

export function renderTable(b = brokers()) {
  const { year } = view;
  const q = view.filter.trim().toLowerCase();
  const list = state.sales
    .filter((s) => yearOf(s) === year || !s.sellDate) // undated sales show in every year, to be fixed
    .filter((s) => !q || `${s.symbol} ${s.broker} ${s.notes}`.toLowerCase().includes(q))
    .sort((a, c) => (a.sellDate || '').localeCompare(c.sellDate || '') || a.symbol.localeCompare(c.symbol));
  $('#sales-count').textContent = list.length;
  const flagged = new Set(state.sales.flatMap((s) => problems(s, { rates: state.rates })).map((p) => p.id));
  const price = (s, side) => (s[`${side}Price`] == null ? '' : `<span class="mv-sub">${fmtNum(s[`${side}Units`])} × ${fmtNum(s[`${side}Price`])} ${esc(s.currency)}</span>`);
  const rows = list.map((s) => {
    const g = gainOf(s);
    const d = daysHeld(s);
    const what = `${esc(s.symbol)} vendido a ${fmtDate(s.sellDate)}`;
    return `<tr class="${flagged.has(s.id) ? 'is-flagged' : ''}">
      <th scope="row"><span class="mv-symbol">${esc(s.symbol)}</span><span class="mv-sub">${esc(s.broker)}${s.broker ? ` · ${annexLabel[annexOf(s, b)]}` : ''}</span></th>
      <td>${fmtDate(s.buyDate)}${s.buyUnits != null && s.buyPrice == null ? `<span class="mv-sub">${fmtNum(s.buyUnits)} un.</span>` : ''}</td>
      <td class="num">${fmtEur(s.buyTotal)}${price(s, 'buy')}</td>
      <td>${fmtDate(s.sellDate)}</td>
      <td class="num">${fmtEur(s.sellTotal)}${price(s, 'sell')}</td>
      <td class="num">${s.fees ? fmtEur(s.fees) : '—'}</td>
      <td class="num">${d == null ? '—' : fmtNum(d, 0)}${isShortTerm(s) ? '<span class="mv-pill">&lt; 1 ano</span>' : ''}</td>
      <td class="num ${tone(g)}"><strong>${fmtSigned(g)}</strong></td>
      <td class="mv-row-actions">${rowActions('sale', s.id, what)}</td>
    </tr>`;
  }).join('');
  $('#sales').innerHTML = `
    <caption class="mv-visually-hidden">Vendas de ${year}</caption>
    <thead><tr><th scope="col">Título</th><th scope="col">Compra</th><th scope="col" class="num">Custo</th><th scope="col">Venda</th><th scope="col" class="num">Realização</th><th scope="col" class="num">Despesas</th><th scope="col" class="num">Dias</th><th scope="col" class="num">Mais-valia</th><th scope="col"><span class="mv-visually-hidden">Ações</span></th></tr></thead>
    <tbody>${rows || `<tr><td colspan="9" class="mv-none">Nenhuma venda ${q ? 'corresponde ao filtro' : `em ${year}`}.</td></tr>`}</tbody>`;
}

export const rowActions = (kind, id, what) => `
  <button type="button" class="mv-icon-btn" data-edit-${kind}="${esc(id)}" aria-label="Editar ${what}" title="Editar">
    <svg class="mv-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg></button>
  <button type="button" class="mv-icon-btn mv-icon-btn--danger" data-delete-${kind}="${esc(id)}" aria-label="Apagar ${what}" title="Apagar">
    <svg class="mv-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/></svg></button>`;

function renderDeclaration(b) {
  const { year } = view;
  const ofYear = state.sales.filter((s) => yearOf(s) === year).sort((a, c) => a.sellDate.localeCompare(c.sellDate));
  const groups = { J: [], G: [], '': [] };
  for (const s of ofYear) groups[annexOf(s, b)].push(s);
  const ymd = (iso) => (iso ? iso.split('-').map((p) => `<td class="num">${Number(p)}</td>`).join('') : '<td></td><td></td><td></td>');
  const plain = (cents) => (cents == null ? '' : (cents / 100).toFixed(2).replace('.', ','));
  const titles = { J: 'Anexo J · quadro 9.2 A (corretoras no estrangeiro)', G: 'Anexo G · quadro 9 (corretoras em Portugal)', '': 'Corretora sem anexo escolhido' };
  $('#declaration').innerHTML = Object.entries(groups).filter(([, list]) => list.length).map(([annex, list]) => {
    const tot = list.reduce((a, s) => ({ sell: a.sell + s.sellTotal, buy: a.buy + s.buyTotal, fees: a.fees + (s.fees || 0) }), { sell: 0, buy: 0, fees: 0 });
    return `<h3 class="mv-sublabel">${titles[annex]}</h3>
    ${annex === '' ? '<p class="mv-hint">Escolha o anexo de cada corretora em "Por corretora".</p>' : ''}
    <div class="mv-table-wrap"><table class="mv-table mv-decl">
      <caption class="mv-visually-hidden">${titles[annex]}</caption>
      <thead>
        <tr><th scope="col" rowspan="2">Título</th><th scope="colgroup" colspan="4">Realização</th><th scope="colgroup" colspan="4">Aquisição</th><th scope="col" rowspan="2" class="num">Despesas</th></tr>
        <tr><th scope="col" class="num">Ano</th><th scope="col" class="num">Mês</th><th scope="col" class="num">Dia</th><th scope="col" class="num">Valor</th><th scope="col" class="num">Ano</th><th scope="col" class="num">Mês</th><th scope="col" class="num">Dia</th><th scope="col" class="num">Valor</th></tr>
      </thead>
      <tbody>${list.map((s) => `<tr><th scope="row">${esc(s.symbol)}</th>${ymd(s.sellDate)}<td class="num">${plain(s.sellTotal)}</td>${ymd(s.buyDate)}<td class="num">${plain(s.buyTotal)}</td><td class="num">${plain(s.fees || 0)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><th scope="row">Total</th><td colspan="3"></td><td class="num">${plain(tot.sell)}</td><td colspan="3"></td><td class="num">${plain(tot.buy)}</td><td class="num">${plain(tot.fees)}</td></tr></tfoot>
    </table></div>`;
  }).join('') || `<p class="mv-none">Nenhuma venda em ${year}.</p>`;
}

// ── Sale dialog ───────────────────────────────────────────

const saleDialog = $('#sale-dialog');
const form = $('#sale-form');
let editing = null;

export function openSale(id) {
  editing = id ? state.sales.find((s) => s.id === id) : null;
  const s = editing || newSale({ broker: state.sales.at(-1)?.broker || '' });
  $('#sale-title').textContent = editing ? `Editar ${editing.symbol}` : 'Adicionar venda';
  const f = form.elements;
  f.symbol.value = s.symbol; f.broker.value = s.broker; f.currency.value = s.currency;
  f.buyDate.value = s.buyDate; f.buyUnits.value = numberField(s.buyUnits); f.buyPrice.value = numberField(s.buyPrice); f.buyTotal.value = amountField(s.buyTotal);
  f.sellDate.value = s.sellDate; f.sellUnits.value = numberField(s.sellUnits); f.sellPrice.value = numberField(s.sellPrice); f.sellTotal.value = amountField(s.sellTotal);
  f.fees.value = s.fees ? amountField(s.fees) : ''; f.notes.value = s.notes;
  $('#sale-error').textContent = '';
  updatePreview();
  saleDialog.showModal();
  f.symbol.focus();
}

function readForm() {
  const f = form.elements;
  return {
    symbol: f.symbol.value.trim(), broker: f.broker.value.trim(), currency: (f.currency.value.trim() || 'EUR').toUpperCase(),
    buyDate: f.buyDate.value, buyUnits: parseNumber(f.buyUnits.value), buyPrice: parseNumber(f.buyPrice.value), buyTotal: toCents(f.buyTotal.value),
    sellDate: f.sellDate.value, sellUnits: parseNumber(f.sellUnits.value), sellPrice: parseNumber(f.sellPrice.value), sellTotal: toCents(f.sellTotal.value),
    fees: toCents(f.fees.value) ?? 0, notes: f.notes.value.trim(),
  };
}

function updatePreview() {
  const s = readForm();
  const foreign = s.currency !== 'EUR';
  form.querySelectorAll('.mv-cur').forEach((el) => { el.textContent = `(${s.currency})`; });
  $('#fx-fill').hidden = !foreign;
  const g = gainOf(s);
  const d = daysHeld(s);
  const parts = [];
  if (g != null) parts.push(`Mais-valia: ${fmtSigned(g)}`);
  if (d != null) parts.push(d < 0 ? 'A venda é anterior à compra.' : `${d} dias${isShortTerm(s) ? ' (menos de 1 ano)' : ''}`);
  if (foreign) {
    for (const [side, label] of [['buy', 'compra'], ['sell', 'venda']]) {
      const r = impliedRate(s[`${side}Total`], s[`${side}Units`], s[`${side}Price`]);
      if (r) parts.push(`câmbio da ${label}: ${r.toFixed(4)} €/${s.currency}`);
    }
  }
  $('#sale-preview').textContent = parts.join(' · ');
}

form.addEventListener('input', updatePreview);

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const fields = readForm();
  if (!fields.symbol || !fields.buyDate || !fields.sellDate || fields.buyTotal == null || fields.sellTotal == null) {
    $('#sale-error').textContent = 'Preencha o título, as duas datas e os dois totais em euros.';
    return;
  }
  const wasEditing = Boolean(editing);
  if (editing) Object.assign(editing, fields);
  else state.sales.push(newSale(fields));
  save();
  view.year = yearOf(editing || state.sales.at(-1)) || view.year;
  saleDialog.close();
  rerender();
  toast(wasEditing ? 'Venda guardada.' : 'Venda adicionada.');
});

$('#fx-fill').addEventListener('click', async () => {
  const s = readForm();
  const f = form.elements;
  $('#sale-error').textContent = '';
  try {
    for (const side of ['buy', 'sell']) {
      if (!s[`${side}Date`] || s[`${side}Units`] == null || s[`${side}Price`] == null) {
        throw new Error('Para calcular, preencha data, unidades e preço da compra e da venda.');
      }
    }
    const [buyRate, sellRate] = await Promise.all([rateOn(s.currency, s.buyDate), rateOn(s.currency, s.sellDate)]);
    f.buyTotal.value = amountField(eurFrom(s.buyUnits, s.buyPrice, buyRate));
    f.sellTotal.value = amountField(eurFrom(s.sellUnits, s.sellPrice, sellRate));
    save();
    updatePreview();
  } catch (err) {
    $('#sale-error').textContent = err.message;
  }
});

// ── Actions ───────────────────────────────────────────────

$('#check-fx').addEventListener('click', async () => {
  const status = $('#fx-status');
  const foreign = state.sales.filter((s) => s.currency !== 'EUR' && (s.buyPrice != null || s.sellPrice != null));
  if (!foreign.length) { status.textContent = 'Não há vendas com preços noutra moeda.'; return; }
  const btn = $('#check-fx');
  btn.disabled = true;
  status.textContent = 'A obter câmbios do BCE…';
  try {
    await loadRates(foreign.flatMap((s) => [{ currency: s.currency, date: s.buyDate }, { currency: s.currency, date: s.sellDate }]));
    const off = foreign.filter((s) => problems(s, { rates: state.rates }).some((p) => p.text.includes('câmbio')));
    status.textContent = off.length
      ? `${off.length} ${off.length === 1 ? 'venda tem' : 'vendas têm'} um câmbio a mais de 1% do BCE. Veja "A rever antes de declarar".`
      : `Os ${foreign.length} lotes em moeda estrangeira batem certo com o câmbio do BCE (diferença inferior a 1%).`;
    rerender();
  } catch (err) {
    status.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

export function importSalesDialog() {
  openImport({
    title: 'Importar vendas',
    hint: 'Copie as linhas da folha de cálculo (com o cabeçalho) e cole aqui, ou escolha o ficheiro exportado (.tsv ou .csv). Aceita as colunas da sua folha ("C: Data", "V: Total €", "Comissões €", "Broker"…) e as do CSV desta ferramenta.',
    parse: (text) => {
      const items = importSales(text);
      const ys = [...new Set(items.map(yearOf).filter(Boolean))].sort().join(', ');
      const total = items.reduce((a, s) => a + (gainOf(s) ?? 0), 0);
      return { items, summary: `${items.length} vendas (anos: ${ys}), saldo ${fmtSigned(total)}.` };
    },
    apply: (items, mode) => {
      const before = structuredClone(state.sales);
      state.sales = mode === 'append' ? [...state.sales, ...items] : items;
      save();
      view.year = null;
      rerender();
      toast(`${items.length} vendas importadas.`, () => { state.sales = before; save(); rerender(); });
    },
  });
}

$('#sales-import').addEventListener('click', importSalesDialog);
$('#sales-add').addEventListener('click', () => openSale());
$('#sales-export').addEventListener('click', () => download(exportCsv(state.sales), `mais-valias-vendas-${new Date().toISOString().slice(0, 10)}.csv`));
$('#filter').addEventListener('input', (e) => { view.filter = e.target.value; renderTable(); });

document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.editSale) openSale(t.dataset.editSale);
  else if (t.dataset.deleteSale) {
    const i = state.sales.findIndex((s) => s.id === t.dataset.deleteSale);
    if (i === -1) return;
    const [gone] = state.sales.splice(i, 1);
    save(); rerender();
    toast(`${gone.symbol} apagado.`, () => { state.sales.splice(i, 0, gone); save(); rerender(); });
  }
});

document.addEventListener('change', (e) => {
  if (e.target.dataset.annex != null) {
    state.brokers[e.target.dataset.annex] = e.target.value;
    save(); rerender();
  }
});
