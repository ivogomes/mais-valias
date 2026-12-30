// Mais-valias: the page. State lives in localStorage; the rules are in model.js.
import {
  importSales, exportCsv, newSale, summary, problems, years, yearOf, gainOf, daysHeld, isShortTerm,
  annexOf, parseNumber, toCents, eurFrom, impliedRate, fmtEur, fmtSigned, fmtNum, fmtDate, TAX_RATE,
} from './model.js';

const KEY = 'mais-valias:v1';
const FX = 'https://api.frankfurter.dev/v2/rates';
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Brokers known to be abroad. Anything else waits for the user to pick G or J.
const DEFAULT_BROKERS = { Degiro: 'J', DEGIRO: 'J', 'Interactive Brokers': 'J', IBKR: 'J', Trading212: 'J', 'Trading 212': 'J', eToro: 'J', Revolut: 'J', XTB: 'J' };

const state = load();
let year = Number(new URLSearchParams(location.search).get('ano')) || pickYear();
let filter = '';

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (raw && Array.isArray(raw.sales)) return { sales: raw.sales, brokers: raw.brokers || {}, rates: raw.rates || {} };
  } catch { /* start empty */ }
  return { sales: [], brokers: {}, rates: {} };
}
function save() {
  localStorage.setItem(KEY, JSON.stringify(state));
}
function pickYear() {
  const ys = years(state.sales);
  const withSales = ys.find((y) => state.sales.some((s) => yearOf(s) === y));
  return withSales ?? ys[0];
}
const brokers = () => {
  const out = {};
  for (const s of state.sales) if (s.broker) out[s.broker] = state.brokers[s.broker] ?? DEFAULT_BROKERS[s.broker] ?? '';
  return out;
};

// ── Render ────────────────────────────────────────────────

function render() {
  const has = state.sales.length > 0;
  $('#empty').hidden = has;
  $('#content').hidden = !has;
  $('#export').disabled = !has;
  renderYears();
  $('#broker-list').innerHTML = [...new Set(state.sales.map((s) => s.broker).filter(Boolean))].map((b) => `<option value="${esc(b)}">`).join('');
  if (!has) return;

  const b = brokers();
  const sum = summary(state.sales, year, b);
  const t = sum.total;
  $('#summary-year').textContent = year;
  $('#summary-meta').textContent = t.count
    ? `${t.count} ${t.count === 1 ? 'venda' : 'vendas'} em ${year}, a declarar no IRS entregue em ${year + 1}.`
    : `Não há vendas com data de ${year}.`;

  const stat = (label, value, cls = '', note = '') => `<div class="${cls}"><dt>${label}</dt><dd>${value}</dd>${note ? `<p class="mv-stat-note">${note}</p>` : ''}</div>`;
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
      esse saldo é obrigatoriamente englobado e tributado às taxas gerais em vez de 28%. Estão marcadas com "&lt; 1 ano" na tabela.</p>`;
  }

  renderProblems();
  renderBrokers(sum, b);
  renderSymbols(sum);
  renderSales(b);
  renderDeclaration(b);
}

function renderYears() {
  const ys = years(state.sales);
  if (!ys.includes(year)) ys.push(year);
  ys.sort((a, c) => c - a);
  $('#year').innerHTML = ys.map((y) => `<option value="${y}" ${y === year ? 'selected' : ''}>${y}</option>`).join('');
}

function renderProblems() {
  const list = state.sales.flatMap((s) => problems(s, { rates: state.rates }).map((p) => ({ ...p, sale: s })));
  $('#problems').hidden = list.length === 0;
  $('#problem-list').innerHTML = list.map(({ level, text, sale }) => `
    <li class="mv-problem is-${level}">
      <span class="mv-problem-tag">${level === 'error' ? 'Erro' : 'Atenção'}</span>
      <span><strong>${esc(sale.symbol)}</strong> · ${esc(sale.broker || 'sem corretora')} · venda ${fmtDate(sale.sellDate)}: ${esc(text)}</span>
      <button type="button" class="mv-link" data-edit="${esc(sale.id)}">Corrigir</button>
    </li>`).join('');
}

const annexLabel = { G: 'Anexo G', J: 'Anexo J', '': 'Por escolher' };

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
    <caption class="mv-visually-hidden">Saldo por corretora em ${year}</caption>
    <thead><tr><th scope="col">Corretora</th><th scope="col">Declarar no</th><th scope="col" class="num">Vendas</th><th scope="col" class="num">Saldo</th><th scope="col" class="num">28%</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td colspan="5"><ul class="mv-annex-totals">${byAnnex}</ul></td></tr></tfoot>`;
}

function renderSymbols(sum) {
  const rows = [...sum.bySymbol].sort((a, c) => c.balance - a.balance).map((r) => `
    <tr><th scope="row">${esc(r.key)}</th><td class="num">${r.count}</td><td class="num">${fmtEur(r.sales)}</td><td class="num ${tone(r.balance)}">${fmtSigned(r.balance)}</td></tr>`).join('');
  $('#symbols').innerHTML = `
    <caption class="mv-visually-hidden">Saldo por título em ${year}</caption>
    <thead><tr><th scope="col">Título</th><th scope="col" class="num">Vendas</th><th scope="col" class="num">Realização</th><th scope="col" class="num">Saldo</th></tr></thead>
    <tbody>${rows}</tbody>`;
}

const tone = (cents) => (cents > 0 ? 'is-pos' : cents < 0 ? 'is-neg' : '');

function renderSales(b) {
  const q = filter.trim().toLowerCase();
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
    return `<tr class="${flagged.has(s.id) ? 'is-flagged' : ''}">
      <th scope="row"><span class="mv-symbol">${esc(s.symbol)}</span><span class="mv-sub">${esc(s.broker)}${s.broker ? ` · ${annexLabel[annexOf(s, b)]}` : ''}</span></th>
      <td>${fmtDate(s.buyDate)}${s.buyUnits != null && s.buyPrice == null ? `<span class="mv-sub">${fmtNum(s.buyUnits)} un.</span>` : ''}</td>
      <td class="num">${fmtEur(s.buyTotal)}${price(s, 'buy')}</td>
      <td>${fmtDate(s.sellDate)}</td>
      <td class="num">${fmtEur(s.sellTotal)}${price(s, 'sell')}</td>
      <td class="num">${s.fees ? fmtEur(s.fees) : '—'}</td>
      <td class="num">${d == null ? '—' : fmtNum(d, 0)}${isShortTerm(s) ? '<span class="mv-pill">&lt; 1 ano</span>' : ''}</td>
      <td class="num ${tone(g)}"><strong>${fmtSigned(g)}</strong></td>
      <td class="mv-row-actions">
        <button type="button" class="mv-icon-btn" data-edit="${esc(s.id)}" aria-label="Editar ${esc(s.symbol)} vendido a ${fmtDate(s.sellDate)}" title="Editar">
          <svg class="mv-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg></button>
        <button type="button" class="mv-icon-btn mv-icon-btn--danger" data-delete="${esc(s.id)}" aria-label="Apagar ${esc(s.symbol)} vendido a ${fmtDate(s.sellDate)}" title="Apagar">
          <svg class="mv-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/></svg></button>
      </td>
    </tr>`;
  }).join('');
  $('#sales').innerHTML = `
    <caption class="mv-visually-hidden">Vendas de ${year}</caption>
    <thead><tr><th scope="col">Título</th><th scope="col">Compra</th><th scope="col" class="num">Custo</th><th scope="col">Venda</th><th scope="col" class="num">Realização</th><th scope="col" class="num">Despesas</th><th scope="col" class="num">Dias</th><th scope="col" class="num">Mais-valia</th><th scope="col"><span class="mv-visually-hidden">Ações</span></th></tr></thead>
    <tbody>${rows || `<tr><td colspan="9" class="mv-none">Nenhuma venda ${q ? 'corresponde ao filtro' : `em ${year}`}.</td></tr>`}</tbody>`;
}

function renderDeclaration(b) {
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

const amount = (cents) => (cents == null ? '' : (cents / 100).toFixed(2).replace('.', ','));
const number = (n) => (n == null ? '' : String(n).replace('.', ','));

function openSale(id) {
  editing = id ? state.sales.find((s) => s.id === id) : null;
  const s = editing || newSale({ broker: state.sales.at(-1)?.broker || '', currency: 'EUR', sellDate: '' });
  $('#sale-title').textContent = editing ? `Editar ${editing.symbol}` : 'Adicionar venda';
  const f = form.elements;
  f.symbol.value = s.symbol; f.broker.value = s.broker; f.currency.value = s.currency;
  f.buyDate.value = s.buyDate; f.buyUnits.value = number(s.buyUnits); f.buyPrice.value = number(s.buyPrice); f.buyTotal.value = amount(s.buyTotal);
  f.sellDate.value = s.sellDate; f.sellUnits.value = number(s.sellUnits); f.sellPrice.value = number(s.sellPrice); f.sellTotal.value = amount(s.sellTotal);
  f.fees.value = s.fees ? amount(s.fees) : ''; f.notes.value = s.notes;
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
  document.querySelectorAll('.mv-cur').forEach((el) => { el.textContent = `(${s.currency})`; });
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
  if (editing) Object.assign(editing, fields);
  else state.sales.push(newSale(fields));
  save();
  year = yearOf(editing || state.sales.at(-1)) || year;
  saleDialog.close();
  render();
  toast(editing ? 'Venda guardada.' : 'Venda adicionada.');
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
    f.buyTotal.value = amount(eurFrom(s.buyUnits, s.buyPrice, buyRate));
    f.sellTotal.value = amount(eurFrom(s.sellUnits, s.sellPrice, sellRate));
    save();
    updatePreview();
  } catch (err) {
    $('#sale-error').textContent = err.message;
  }
});

// ── Exchange rates (ECB, via Frankfurter) ─────────────────

// EUR per 1 unit of `currency` on `date` (weekends and holidays: the last published rate). Cached.
async function rateOn(currency, date) {
  const key = `${currency}:${date}`;
  if (state.rates[key]) return state.rates[key];
  const res = await fetch(`${FX}?date=${date}&base=EUR&quotes=${encodeURIComponent(currency)}`);
  if (!res.ok) throw new Error(`Câmbio indisponível (${res.status}).`);
  const rate = (await res.json())[0]?.rate;
  if (!rate) throw new Error(`Sem câmbio ${currency} para ${date}.`);
  state.rates[key] = 1 / rate;
  return state.rates[key];
}

$('#check-fx').addEventListener('click', async () => {
  const status = $('#fx-status');
  const foreign = state.sales.filter((s) => s.currency !== 'EUR' && (s.buyPrice != null || s.sellPrice != null));
  if (!foreign.length) { status.textContent = 'Não há vendas com preços noutra moeda.'; return; }
  const btn = $('#check-fx');
  btn.disabled = true;
  status.textContent = 'A obter câmbios do BCE…';
  try {
    // One request per currency for the whole period, then pick each date's last published rate.
    const byCur = new Map();
    for (const s of foreign) for (const d of [s.buyDate, s.sellDate].filter(Boolean)) {
      if (!byCur.has(s.currency)) byCur.set(s.currency, new Set());
      byCur.get(s.currency).add(d);
    }
    for (const [cur, dates] of byCur) {
      const sorted = [...dates].sort();
      const from = new Date(Date.parse(`${sorted[0]}T00:00:00Z`) - 10 * 86400000).toISOString().slice(0, 10);
      const res = await fetch(`${FX}?from=${from}&to=${sorted.at(-1)}&base=EUR&quotes=${encodeURIComponent(cur)}`);
      if (!res.ok) throw new Error(`Câmbio indisponível (${res.status}).`);
      const days = (await res.json()).map((r) => [r.date, 1 / r.rate]);
      for (const d of sorted) {
        let rate = null;
        for (const [day, r] of days) { if (day <= d) rate = r; else break; }
        if (rate) state.rates[`${cur}:${d}`] = rate;
      }
    }
    save();
    const off = foreign.filter((s) => problems(s, { rates: state.rates }).some((p) => p.text.includes('câmbio')));
    status.textContent = off.length
      ? `${off.length} ${off.length === 1 ? 'venda tem' : 'vendas têm'} um câmbio a mais de 1% do BCE. Veja "A rever antes de declarar".`
      : `Os ${foreign.length} lotes em moeda estrangeira batem certo com o câmbio do BCE (diferença inferior a 1%).`;
    render();
  } catch (err) {
    status.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

// ── Import and export ─────────────────────────────────────

const importDialog = $('#import-dialog');
let pending = null;

function openImport() {
  $('#import-text').value = '';
  $('#import-file').value = '';
  $('#import-preview').textContent = '';
  $('#import-error').textContent = '';
  $('#import-go').disabled = true;
  pending = null;
  importDialog.showModal();
  $('#import-text').focus();
}

function previewImport(text) {
  $('#import-error').textContent = '';
  $('#import-preview').textContent = '';
  pending = null;
  $('#import-go').disabled = true;
  if (!text.trim()) return;
  try {
    const sales = importSales(text);
    if (!sales.length) throw new Error('Não encontrei vendas (linhas com título) neste conteúdo.');
    pending = sales;
    const ys = [...new Set(sales.map(yearOf).filter(Boolean))].sort().join(', ');
    const total = sales.reduce((a, s) => a + (gainOf(s) ?? 0), 0);
    $('#import-preview').textContent = `${sales.length} vendas (anos: ${ys}), saldo ${fmtSigned(total)}.`;
    $('#import-go').disabled = false;
  } catch (err) {
    $('#import-error').textContent = err.message;
  }
}

$('#import-text').addEventListener('input', (e) => previewImport(e.target.value));
$('#import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  $('#import-text').value = text;
  previewImport(text);
});

$('#import-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!pending) return;
  const mode = new FormData(e.target).get('mode');
  const before = structuredClone(state.sales);
  state.sales = mode === 'append' ? [...state.sales, ...pending] : pending;
  save();
  year = pickYear();
  importDialog.close();
  render();
  toast(`${pending.length} vendas importadas.`, () => { state.sales = before; save(); year = pickYear(); render(); });
});

$('#export').addEventListener('click', () => {
  const blob = new Blob([exportCsv(state.sales)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `mais-valias-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// ── Toast with undo ───────────────────────────────────────

let toastTimer;
function toast(text, undo) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(text)}</span>${undo ? '<button type="button" class="mv-link">Desfazer</button>' : ''}`;
  el.hidden = false;
  if (undo) el.querySelector('button').addEventListener('click', () => { undo(); el.hidden = true; });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, undo ? 8000 : 3000);
}

// ── Wiring ────────────────────────────────────────────────

document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.edit) openSale(t.dataset.edit);
  else if (t.dataset.delete) {
    const i = state.sales.findIndex((s) => s.id === t.dataset.delete);
    if (i === -1) return;
    const [gone] = state.sales.splice(i, 1);
    save(); render();
    toast(`${gone.symbol} apagado.`, () => { state.sales.splice(i, 0, gone); save(); render(); });
  } else if (t.dataset.close != null) t.closest('dialog').close();
  else if (t.dataset.action === 'import') openImport();
  else if (t.dataset.action === 'add') openSale();
});

document.addEventListener('change', (e) => {
  if (e.target.dataset.annex != null) {
    state.brokers[e.target.dataset.annex] = e.target.value;
    save(); render();
  }
});

$('#add').addEventListener('click', () => openSale());
$('#open-import').addEventListener('click', openImport);
$('#year').addEventListener('change', (e) => {
  year = Number(e.target.value);
  history.replaceState(null, '', `?ano=${year}`);
  render();
});
$('#filter').addEventListener('input', (e) => { filter = e.target.value; renderSales(brokers()); });

render();
